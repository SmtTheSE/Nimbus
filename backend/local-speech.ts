import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

export type LocalSpeechResult = { ok: true; text: string } | { ok: false; error: string };

const MAC_SWIFT_TRANSCRIBE = `
import Foundation
import Speech

func emit(_ ok: Bool, _ value: String) {
  let obj: [String: Any] = ok ? ["ok": true, "text": value] : ["ok": false, "error": value]
  if let data = try? JSONSerialization.data(withJSONObject: obj), let s = String(data: data, encoding: .utf8) {
    print(s)
  }
  exit(0)
}

guard let wavPath = ProcessInfo.processInfo.environment["NIMBUS_WAV_PATH"], !wavPath.isEmpty else {
  emit(false, "Missing audio file.")
  exit(0)
}

let url = URL(fileURLWithPath: wavPath)
let authSem = DispatchSemaphore(value: 0)
var authStatus = SFSpeechRecognizer.authorizationStatus()
if authStatus == .notDetermined {
  SFSpeechRecognizer.requestAuthorization { status in
    authStatus = status
    authSem.signal()
  }
  _ = authSem.wait(timeout: .now() + 25)
}

if authStatus != .authorized {
  emit(false, "Allow Speech Recognition for Nimbus in System Settings, Privacy & Security, Speech Recognition.")
}

guard let recognizer = SFSpeechRecognizer(), recognizer.isAvailable else {
  emit(false, "macOS speech recognition is not available right now.")
  exit(0)
}

let req = SFSpeechURLRecognitionRequest(url: url)
req.shouldReportPartialResults = false
if recognizer.supportsOnDeviceRecognition {
  req.requiresOnDeviceRecognition = true
}

let sem = DispatchSemaphore(value: 0)
var transcript = ""
var errMsg: String? = nil

let task = recognizer.recognitionTask(with: req) { result, error in
  if let result = result {
    transcript = result.bestTranscription.formattedString
    if result.isFinal {
      sem.signal()
    }
  }
  if let error = error {
    errMsg = error.localizedDescription
    sem.signal()
  }
}

let waited = sem.wait(timeout: .now() + 25)
task.cancel()

if waited == .timedOut {
  emit(false, "Speech recognition timed out. Try a shorter clip.")
}
let trimmed = transcript.trimmingCharacters(in: .whitespacesAndNewlines)
if !trimmed.isEmpty {
  emit(true, trimmed)
}
if let msg = errMsg, !msg.isEmpty {
  emit(false, msg)
}
emit(false, "No speech detected. Speak clearly and try again.")
`;

const WIN_PS_TRANSCRIBE = `
try {
  $WavPath = $env:NIMBUS_WAV_PATH
  Add-Type -AssemblyName System.Speech
  $rec = New-Object System.Speech.Recognition.SpeechRecognitionEngine
  $rec.LoadGrammar((New-Object System.Speech.Recognition.DictationGrammar))
  $rec.SetInputToWaveFile($WavPath)
  $parts = New-Object System.Collections.Generic.List[string]
  while ($true) {
    # Recognize() throws (instead of returning null) once the file is used up while speech was still
    # going, i.e. the clip ends without trailing silence (normal when people stop right after speaking).
    # Treat that as the end of the clip and keep what was already recognised.
    try { $res = $rec.Recognize() } catch [System.InvalidOperationException] { break } catch { if ($_.Exception.InnerException -is [System.InvalidOperationException]) { break } else { throw } }
    if ($null -eq $res) { break }
    if ($res.Text) { $parts.Add($res.Text) }
  }
  $rec.Dispose()
  $text = ($parts -join ' ').Trim()
  if ($text) {
    @{ ok = $true; text = $text } | ConvertTo-Json -Compress
  } else {
    @{ ok = $false; error = "No speech detected. Speak clearly and try again." } | ConvertTo-Json -Compress
  }
} catch {
  @{ ok = $false; error = "Local Windows speech recognition is unavailable. Press Win + H or add a free Gemini key in Settings, Phone, Voice."; detail = ("{0}: {1}" -f $_.Exception.GetType().FullName, $_.Exception.Message) } | ConvertTo-Json -Compress
}
`;

function parseHelperJson(stdout: string): LocalSpeechResult | null {
  const lines = stdout
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)
    .reverse();
  for (const line of lines) {
    if (!line.startsWith('{')) continue;
    try {
      const parsed = JSON.parse(line) as { ok?: boolean; text?: string; error?: string; detail?: string };
      // The helper keeps its user-facing error plain; the real exception goes to the main-process log.
      if (typeof parsed.detail === 'string' && parsed.detail.trim()) {
        console.warn('[voice] local speech recognition failed:', parsed.detail.trim());
      }
      if (parsed.ok && typeof parsed.text === 'string' && parsed.text.trim()) {
        return { ok: true, text: parsed.text.trim() };
      }
      if (typeof parsed.error === 'string' && parsed.error.trim()) {
        return { ok: false, error: parsed.error.trim() };
      }
    } catch {
      /* ignore non-JSON line */
    }
  }
  return null;
}

/**
 * Offline on-device speech-to-text for a 16 kHz mono WAV buffer (used when no Gemini API key is set).
 * Writes to a temporary 0600 WAV file and always deletes it before returning.
 */
export async function transcribeWavLocally(wavBytes: Buffer): Promise<LocalSpeechResult> {
  if (!wavBytes.length || wavBytes.length < 44) {
    return { ok: false, error: 'Recording was too short. Hold and speak a bit longer.' };
  }

  const tmpFile = path.join(os.tmpdir(), `nimbus-voice-${Date.now()}-${crypto.randomBytes(6).toString('hex')}.wav`);
  try {
    fs.writeFileSync(tmpFile, wavBytes, { mode: 0o600 });

    if (process.platform === 'darwin') {
      const { stdout } = await execFileAsync('/usr/bin/swift', ['-e', MAC_SWIFT_TRANSCRIBE], {
        env: { ...process.env, NIMBUS_WAV_PATH: tmpFile },
        timeout: 35_000,
        maxBuffer: 2 * 1024 * 1024,
      });
      const parsed = parseHelperJson(stdout);
      if (parsed) return parsed;
      return { ok: false, error: 'Could not hear speech clearly. Try again or add a free Gemini key in Settings, Phone, Voice.' };
    }

    if (process.platform === 'win32') {
      const { stdout } = await execFileAsync(
        'powershell.exe',
        ['-NoProfile', '-NonInteractive', '-Command', WIN_PS_TRANSCRIBE],
        {
          env: { ...process.env, NIMBUS_WAV_PATH: tmpFile },
          timeout: 30_000,
          maxBuffer: 2 * 1024 * 1024,
        },
      );
      const parsed = parseHelperJson(stdout);
      if (parsed) return parsed;
      return { ok: false, error: 'Could not transcribe locally. Press Win + H or add a free Gemini key in Settings, Phone, Voice.' };
    }

    return { ok: false, error: 'Add a free Google AI Studio key in Settings, Phone, Voice to transcribe voice prompts.' };
  } catch (err) {
    // Timeout, missing powershell/swift, or too much output: log the real reason, keep the message plain.
    console.warn('[voice] local speech helper failed:', err instanceof Error ? err.message : err);
    return {
      ok: false,
      error:
        process.platform === 'darwin'
          ? 'Could not run macOS speech recognition. Allow Microphone and Speech Recognition for Nimbus in System Settings, or add a free Gemini key in Settings, Phone, Voice.'
          : 'Could not transcribe voice input. Add a free Gemini key in Settings, Phone, Voice.',
    };
  } finally {
    try {
      fs.rmSync(tmpFile, { force: true });
    } catch {
      /* ignore */
    }
  }
}
