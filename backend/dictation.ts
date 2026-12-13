/**
 * Live voice dictation engine, the way Antigravity's voice input works: the page streams microphone
 * audio here while you talk, a speech engine turns it into a live draft that grows in the message box,
 * and finishing returns the final transcript. Nothing is sent to a bot.
 *
 * Engines, all on the computer, no key needed:
 * - macOS: the `nimbus-dictation` helper (native/mac-dictation.swift), Apple's speech recognition,
 *   on-device where the Mac supports it. It ships compiled inside the app; macOS asks Nimbus once for
 *   Speech Recognition.
 * - Windows: the built-in System.Speech engine through Windows PowerShell, fed the same audio.
 * With a free Gemini key (Settings, Phone, Voice), the finished clip is also sent to Gemini, and its
 * transcript, which is usually better punctuated, replaces the local one. If Gemini fails, the local
 * transcript stays.
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { EventEmitter } from 'node:events';
import { execFile, spawn, type ChildProcess } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { MAX_PROMPT_AUDIO_BYTES } from '../shared/prompt-voice.ts';
import { DICTATION_SAMPLE_RATE, cleanSpoken, dictationMessage, parseDictationLine, pcm16Wav } from '../shared/voice-dictation.ts';
import { renameRetryingSync } from './durable-file.ts';

const execFileAsync = promisify(execFile);

export type HelperCommand = { cmd: string; args: string[]; env?: Record<string, string> };
export type DictationFailure = { ok: false; code: string; message: string };
export type DictationResult = { ok: true; text: string } | DictationFailure;
type SpawnLike = (cmd: string, args: string[], opts: Parameters<typeof spawn>[2]) => ChildProcess;

/** Silence sent before the end of the audio, so the engine finishes the last words instead of cutting them. */
const TAIL_SILENCE_MS = 600;

/**
 * Windows: System.Speech fed from stdin, reporting what it hears as it goes. Run with -EncodedCommand,
 * so no quoting can break it.
 */
export const WIN_DICTATION_SCRIPT = String.raw`
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
function Emit($o) { [Console]::Out.WriteLine(($o | ConvertTo-Json -Compress)); [Console]::Out.Flush() }
try {
  Add-Type -AssemblyName System.Speech
  $installed = [System.Speech.Recognition.SpeechRecognitionEngine]::InstalledRecognizers()
  if ($installed.Count -eq 0) { Emit @{ type = 'error'; code = 'unavailable'; message = 'No speech recognizer is installed.' }; exit 2 }
  $pick = $null
  if ($env:NIMBUS_DICTATION_LOCALE) { $pick = $installed | Where-Object { $_.Culture.Name -eq $env:NIMBUS_DICTATION_LOCALE } | Select-Object -First 1 }
  if (-not $pick) { $ui = [System.Globalization.CultureInfo]::CurrentUICulture.Name; $pick = $installed | Where-Object { $_.Culture.Name -eq $ui } | Select-Object -First 1 }
  if (-not $pick) { $pick = $installed[0] }
  $engine = New-Object System.Speech.Recognition.SpeechRecognitionEngine($pick)
  $engine.LoadGrammar((New-Object System.Speech.Recognition.DictationGrammar))
  $fmt = New-Object System.Speech.AudioFormat.SpeechAudioFormatInfo(16000, [System.Speech.AudioFormat.AudioBitsPerSample]::Sixteen, [System.Speech.AudioFormat.AudioChannel]::Mono)
  $engine.SetInputToAudioStream([Console]::OpenStandardInput(), $fmt)
  Register-ObjectEvent -InputObject $engine -EventName SpeechHypothesized -SourceIdentifier 'nd.hyp' | Out-Null
  Register-ObjectEvent -InputObject $engine -EventName SpeechRecognized -SourceIdentifier 'nd.rec' | Out-Null
  Register-ObjectEvent -InputObject $engine -EventName RecognizeCompleted -SourceIdentifier 'nd.done' | Out-Null
  $parts = New-Object System.Collections.Generic.List[string]
  $engine.RecognizeAsync([System.Speech.Recognition.RecognizeMode]::Multiple)
  Emit @{ type = 'ready'; onDevice = $true }
  $running = $true
  while ($running) {
    $ev = Wait-Event -Timeout 1
    if ($null -eq $ev) { continue }
    Remove-Event -EventIdentifier $ev.EventIdentifier
    $e = $ev.SourceEventArgs
    switch ($ev.SourceIdentifier) {
      'nd.hyp' { Emit @{ type = 'partial'; text = ((@($parts) + @($e.Result.Text)) -join ' ').Trim() } }
      'nd.rec' { if ($e.Result -and $e.Result.Text) { $parts.Add($e.Result.Text) }; Emit @{ type = 'partial'; text = ($parts -join ' ').Trim() } }
      'nd.done' { $running = $false }
    }
  }
  Emit @{ type = 'final'; text = ($parts -join ' ').Trim() }
} catch {
  Emit @{ type = 'error'; code = 'unavailable'; message = ('{0}: {1}' -f $_.Exception.GetType().FullName, $_.Exception.Message) }
  exit 2
}
`;

/** PowerShell's -EncodedCommand form: base64 of UTF-16LE. */
export function encodePowerShell(script: string): string {
  return Buffer.from(script, 'utf16le').toString('base64');
}

export function windowsDictationHelper(locale?: string, systemRoot = process.env.SystemRoot): HelperCommand {
  const ps = systemRoot ? path.join(systemRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe') : 'powershell.exe';
  return {
    cmd: ps,
    args: ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', encodePowerShell(WIN_DICTATION_SCRIPT)],
    env: locale ? { NIMBUS_DICTATION_LOCALE: locale } : undefined,
  };
}

const here = path.dirname(fileURLToPath(import.meta.url));

/** Where the shipped macOS helper may be: next to compiled code (dist-node/bin), or built from source. */
export function macHelperCandidates(base = here): string[] {
  return [path.join(base, '..', 'bin', 'nimbus-dictation'), path.join(base, '..', 'dist-node', 'bin', 'nimbus-dictation')];
}

function macHelperSource(base = here): string | null {
  for (const p of [path.join(base, '..', 'native', 'mac-dictation.swift'), path.join(base, '..', '..', 'native', 'mac-dictation.swift')]) {
    if (fs.existsSync(p)) return p;
  }
  return null;
}

const compiles = new Map<string, Promise<string | null>>();

/** Last resort on a Mac with Xcode tools: compile the helper once into the data folder. */
async function compileMacHelper(dataDir: string): Promise<string | null> {
  const src = macHelperSource();
  if (!src) return null;
  // xcode-select answers without showing the "install developer tools" dialog that swiftc would trigger.
  try {
    await execFileAsync('/usr/bin/xcode-select', ['-p'], { timeout: 5000 });
  } catch {
    return null;
  }
  const hash = crypto.createHash('sha256').update(fs.readFileSync(src)).digest('hex').slice(0, 8);
  const out = path.join(dataDir, 'bin', `nimbus-dictation-${hash}`);
  if (fs.existsSync(out)) return out;
  const running = compiles.get(out);
  if (running) return running;
  const job = (async () => {
    const tmp = `${out}.${process.pid}.tmp`;
    try {
      fs.mkdirSync(path.dirname(out), { recursive: true });
      await execFileAsync('/usr/bin/swiftc', ['-swift-version', '5', '-O', src, '-o', tmp], { timeout: 180_000, maxBuffer: 4 * 1024 * 1024 });
      fs.chmodSync(tmp, 0o755);
      renameRetryingSync(tmp, out);
      return out;
    } catch (err) {
      console.warn('[voice] could not compile the dictation helper:', err instanceof Error ? err.message.split('\n')[0] : err);
      fs.rmSync(tmp, { force: true });
      return null;
    } finally {
      compiles.delete(out);
    }
  })();
  compiles.set(out, job);
  return job;
}

/** The speech engine for this computer, or null when there is none (then only a Gemini key can help). */
export async function resolveDictationHelper(opts: {
  platform?: string;
  dataDir: string;
  locale?: string;
  candidates?: string[];
  compile?: (dataDir: string) => Promise<string | null>;
}): Promise<HelperCommand | null> {
  const platform = opts.platform ?? process.platform;
  if (platform === 'darwin') {
    const args = opts.locale ? ['--locale', opts.locale] : [];
    const found = (opts.candidates ?? macHelperCandidates()).find((p) => {
      try {
        fs.accessSync(p, fs.constants.X_OK);
        return true;
      } catch {
        return false;
      }
    });
    if (found) return { cmd: found, args };
    const built = await (opts.compile ?? compileMacHelper)(opts.dataDir);
    return built ? { cmd: built, args } : null;
  }
  if (platform === 'win32') return windowsDictationHelper(opts.locale);
  return null;
}

/**
 * One run of the speech helper: audio in through `write`, `partial` events out while you talk, and
 * `finish` resolves with the final transcript. A `failed` event means it stopped early.
 */
export class DictationSession extends EventEmitter {
  private child: ChildProcess | null = null;
  private lineBuf = '';
  private lastText = '';
  private ready = false;
  private settled: DictationResult | null = null;
  private waiters: Array<(r: DictationResult) => void> = [];
  private stderrTail = '';
  private readonly helper: HelperCommand;
  private readonly spawnImpl: SpawnLike;
  private readonly platform: string;

  constructor(helper: HelperCommand, opts: { spawnImpl?: SpawnLike; platform?: string } = {}) {
    super();
    this.helper = helper;
    this.spawnImpl = opts.spawnImpl ?? (spawn as unknown as SpawnLike);
    this.platform = opts.platform ?? process.platform;
  }

  get draft(): string {
    return this.lastText;
  }

  start(): void {
    const child = this.spawnImpl(this.helper.cmd, this.helper.args, {
      stdio: ['pipe', 'pipe', 'pipe'],
      windowsHide: true,
      env: { ...process.env, ...(this.helper.env ?? {}) },
    });
    this.child = child;
    child.stdout?.setEncoding('utf8');
    child.stdout?.on('data', (chunk: string) => this.onStdout(chunk));
    child.stderr?.on('data', (chunk: Buffer) => {
      this.stderrTail = (this.stderrTail + String(chunk)).slice(-2000);
    });
    // The helper may exit before reading everything (for example when permission is denied).
    child.stdin?.on('error', () => {});
    child.on('error', (err: NodeJS.ErrnoException) => {
      this.settle({ ok: false, code: err.code === 'ENOENT' ? 'no-engine' : 'engine', message: err.message });
    });
    child.on('exit', (code, signal) => this.onExit(code, signal));
  }

  write(pcm: Uint8Array): void {
    if (this.settled || !this.child?.stdin || this.child.stdin.destroyed) return;
    this.child.stdin.write(pcm);
  }

  /** Ends the audio and waits for the engine's final words (at most `timeoutMs`). */
  finish(timeoutMs = 10_000): Promise<DictationResult> {
    if (this.settled) return Promise.resolve(this.settled);
    const stdin = this.child?.stdin;
    if (stdin && !stdin.destroyed) {
      stdin.write(Buffer.alloc(Math.round((DICTATION_SAMPLE_RATE * 2 * TAIL_SILENCE_MS) / 1000)));
      stdin.end();
    }
    return new Promise<DictationResult>((resolve) => {
      const timer = setTimeout(() => {
        // The engine is slow to wrap up; keep what it already heard.
        this.settle({ ok: true, text: this.lastText });
        this.kill();
      }, timeoutMs);
      this.waiters.push((r) => {
        clearTimeout(timer);
        resolve(r);
      });
    });
  }

  cancel(): void {
    this.settle({ ok: false, code: 'canceled', message: 'Canceled.' });
    this.kill();
  }

  private kill(): void {
    const c = this.child;
    if (c && c.exitCode === null && c.signalCode === null) {
      try {
        c.kill();
      } catch {
        /* already gone */
      }
    }
  }

  private onStdout(chunk: string): void {
    this.lineBuf += chunk;
    let nl = this.lineBuf.indexOf('\n');
    while (nl >= 0) {
      const line = this.lineBuf.slice(0, nl);
      this.lineBuf = this.lineBuf.slice(nl + 1);
      const ev = parseDictationLine(line);
      if (ev?.type === 'ready') {
        this.ready = true;
        this.emit('ready', ev.onDevice);
      } else if (ev?.type === 'partial') {
        this.lastText = ev.text;
        this.emit('partial', ev.text);
      } else if (ev?.type === 'final') {
        this.lastText = ev.text;
        this.settle({ ok: true, text: ev.text });
      } else if (ev?.type === 'error') {
        this.settle({ ok: false, code: ev.code, message: ev.message });
      }
      nl = this.lineBuf.indexOf('\n');
    }
  }

  private onExit(code: number | null, signal: NodeJS.Signals | null): void {
    if (this.settled) return;
    // macOS ends a process that asks for Speech Recognition when the app it belongs to has not said why
    // it needs it (a development build run from a terminal). That shows up as a kill before "ready".
    const killed = signal !== null || code === 134 || code === 137;
    if (killed && !this.ready && this.platform === 'darwin') {
      this.settle({ ok: false, code: 'blocked-by-macos', message: `helper stopped (${signal ?? code})` });
      return;
    }
    if (code === 0 || this.lastText) {
      this.settle({ ok: true, text: this.lastText });
      return;
    }
    this.settle({ ok: false, code: 'engine', message: `helper exited (${signal ?? code}) ${this.stderrTail.trim().slice(-300)}` });
  }

  private settle(r: DictationResult): void {
    if (this.settled) return;
    this.settled = r;
    if (!r.ok && r.code !== 'canceled') this.emit('failed', r);
    const ws = this.waiters;
    this.waiters = [];
    for (const w of ws) w(r);
    this.emit('settled', r);
  }
}

export type DictationEventOut =
  | { id: string; type: 'partial'; text: string }
  | { id: string; type: 'error'; code: string; message: string };

type Active = {
  id: string;
  owner: number;
  session: DictationSession | null;
  pcm: Buffer[];
  pcmBytes: number;
};

/**
 * Owns the one live dictation at a time (one microphone stream, as in Antigravity), routes its events
 * to the window that started it, and adds the optional Gemini pass when the clip is finished.
 */
export class DictationHub {
  private active: Active | null = null;
  private readonly opts: {
    resolveHelper: () => Promise<HelperCommand | null>;
    hasKey: () => boolean;
    transcribeWithKey: (wav: Buffer) => Promise<string>;
    send: (owner: number, ev: DictationEventOut) => void;
    platform?: string;
    makeSession?: (helper: HelperCommand) => DictationSession;
  };

  constructor(opts: DictationHub['opts']) {
    this.opts = opts;
  }

  private fail(code: string, detail = ''): DictationFailure {
    if (detail) console.warn(`[voice] ${code}: ${detail}`);
    return { ok: false, code, message: dictationMessage(code, this.opts.platform ?? process.platform) };
  }

  async start(owner: number): Promise<{ ok: true; id: string; live: boolean } | DictationFailure> {
    if (this.active) {
      if (this.active.owner !== owner) return this.fail('busy');
      this.cancel(this.active.id);
    }
    const id = crypto.randomUUID();
    const entry: Active = { id, owner, session: null, pcm: [], pcmBytes: 0 };
    this.active = entry;
    let helper: HelperCommand | null = null;
    try {
      helper = await this.opts.resolveHelper();
    } catch (err) {
      console.warn('[voice] could not find a speech engine:', err instanceof Error ? err.message : err);
    }
    if (this.active !== entry) return this.fail('canceled');
    if (!helper && !this.opts.hasKey()) {
      this.active = null;
      return this.fail('no-engine');
    }
    if (helper) {
      const session = (this.opts.makeSession ?? ((h) => new DictationSession(h, { platform: this.opts.platform })))(helper);
      entry.session = session;
      session.on('partial', (text: string) => {
        if (this.active === entry) this.opts.send(owner, { id, type: 'partial', text: cleanSpoken(text) });
      });
      session.on('failed', (r: DictationFailure) => {
        // Without a key the live engine was the only way; tell the page to stop.
        if (this.active === entry && !this.opts.hasKey()) {
          const f = this.fail(r.code, r.message);
          this.opts.send(owner, { id, type: 'error', code: f.code, message: f.message });
          this.active = null;
        }
      });
      session.start();
    }
    return { ok: true, id, live: helper !== null };
  }

  audio(id: string, pcm: Uint8Array): void {
    const a = this.active;
    if (!a || a.id !== id || !pcm.length) return;
    a.session?.write(pcm);
    if (this.opts.hasKey() && a.pcmBytes + pcm.length <= MAX_PROMPT_AUDIO_BYTES) {
      a.pcm.push(Buffer.from(pcm));
      a.pcmBytes += pcm.length;
    }
  }

  async finish(id: string): Promise<DictationResult> {
    const a = this.active;
    if (!a || a.id !== id) return this.fail('canceled');
    this.active = null;
    const local = a.session ? await a.session.finish() : null;
    let text = local?.ok ? local.text : '';
    if (this.opts.hasKey() && a.pcmBytes > DICTATION_SAMPLE_RATE / 2) {
      try {
        const better = cleanSpoken(await this.opts.transcribeWithKey(Buffer.from(pcm16Wav(Buffer.concat(a.pcm)))));
        if (better) text = better;
      } catch (err) {
        console.warn('[voice] Gemini transcription failed, keeping the local transcript:', err instanceof Error ? err.message : err);
      }
    }
    text = cleanSpoken(text);
    if (text) return { ok: true, text };
    if (local && !local.ok) return this.fail(local.code, local.message);
    return this.fail('nothing-heard');
  }

  cancel(id: string): void {
    const a = this.active;
    if (!a || a.id !== id) return;
    this.active = null;
    a.session?.cancel();
  }

  /** A window closed or reloaded: drop its dictation and free the microphone engine. */
  cancelOwner(owner: number): void {
    if (this.active?.owner === owner) this.cancel(this.active.id);
  }
}
