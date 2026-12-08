/**
 * Live voice dictation into the prompt box (Studio composer and the floating mascot), done the way
 * Antigravity's own voice input works: you talk, the words stream into the message box as a live draft
 * at the cursor, and when you finish, the final transcript replaces the draft. Nothing is sent until you
 * press Enter again. Pure, deterministic rules only; the audio and the speech engines live elsewhere.
 */

/** Audio sent to the speech engine: 16 kHz, mono, 16-bit little-endian PCM. */
export const DICTATION_SAMPLE_RATE = 16000;
/** Recording stops and finalizes on its own after 3 minutes 30 seconds, as in Antigravity. */
export const DICTATION_MAX_MS = 210_000;
/** How often the page sends audio to the engine while you speak. */
export const DICTATION_CHUNK_MS = 100;

export type DictationEvent =
  | { type: 'ready'; onDevice: boolean }
  | { type: 'partial'; text: string }
  | { type: 'final'; text: string }
  | { type: 'error'; code: string; message: string }
  | { type: 'status'; speech: string; onDevice: boolean };

/** One line of the speech helper's output. Anything that is not a known event is ignored. */
export function parseDictationLine(line: string): DictationEvent | null {
  const trimmed = String(line || '').trim();
  if (!trimmed.startsWith('{')) return null;
  let raw: Record<string, unknown>;
  try {
    raw = JSON.parse(trimmed) as Record<string, unknown>;
  } catch {
    return null;
  }
  if (!raw || typeof raw !== 'object') return null;
  const text = typeof raw.text === 'string' ? raw.text : '';
  switch (raw.type) {
    case 'ready':
      return { type: 'ready', onDevice: raw.onDevice === true };
    case 'partial':
      return { type: 'partial', text };
    case 'final':
      return { type: 'final', text };
    case 'error':
      return {
        type: 'error',
        code: typeof raw.code === 'string' && raw.code ? raw.code : 'engine',
        message: typeof raw.message === 'string' ? raw.message : '',
      };
    case 'status':
      return { type: 'status', speech: typeof raw.speech === 'string' ? raw.speech : 'unknown', onDevice: raw.onDevice === true };
    default:
      return null;
  }
}

/** Spoken text as it should land in the box: no control characters, single spaces. */
export function cleanSpoken(spoken: string): string {
  return String(spoken || '')
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Puts the spoken words into the text that was in the box when recording started. They go at the end
 * of the selection, so highlighted text is kept, never overwritten. Spaces are added only where words
 * would otherwise run together. `caret` is where the cursor belongs afterwards.
 */
export function insertDictation(base: string, selStart: number, selEnd: number, spoken: string): { value: string; caret: number } {
  const text = String(base ?? '');
  const clamp = (n: number) => (Number.isFinite(n) ? Math.max(0, Math.min(text.length, Math.floor(n))) : text.length);
  const at = Math.max(clamp(selStart), clamp(selEnd));
  const words = cleanSpoken(spoken);
  if (!words) return { value: text, caret: at };
  const before = text.slice(0, at);
  const after = text.slice(at);
  const lead = before && !/\s$/.test(before) ? ' ' : '';
  const trail = after && !/^[\s.,!?;:)\]}]/.test(after) ? ' ' : '';
  const value = `${before}${lead}${words}${trail}${after}`;
  return { value, caret: before.length + lead.length + words.length };
}

/**
 * Turns microphone audio (float samples at the sound card's rate) into 16 kHz 16-bit samples, one chunk
 * at a time, averaging the samples that fall into each output step. Fed the same audio in any chunk sizes,
 * it gives the same result as `encodePcm16Wav` does for the whole clip.
 */
export class Pcm16Downsampler {
  private readonly ratio: number;
  private carry: Float32Array = new Float32Array(0);
  private pos = 0;

  constructor(sourceRate: number, targetRate = DICTATION_SAMPLE_RATE) {
    const src = Number.isFinite(sourceRate) && sourceRate > 0 ? sourceRate : targetRate;
    this.ratio = src / targetRate;
  }

  push(samples: Float32Array): Int16Array {
    const buf = new Float32Array(this.carry.length + samples.length);
    buf.set(this.carry, 0);
    buf.set(samples, this.carry.length);
    const out: number[] = [];
    let t = this.pos;
    for (;;) {
      const start = Math.floor(t);
      const end = Math.max(start + 1, Math.floor(t + this.ratio));
      if (end > buf.length) break;
      let acc = 0;
      for (let j = start; j < end; j += 1) acc += buf[j];
      const v = Math.max(-1, Math.min(1, acc / (end - start)));
      out.push(v < 0 ? Math.round(v * 0x8000) : Math.round(v * 0x7fff));
      t += this.ratio;
    }
    const used = Math.min(buf.length, Math.floor(t));
    this.carry = buf.slice(used);
    this.pos = t - used;
    return Int16Array.from(out);
  }
}

/** A RIFF/WAVE file around raw 16-bit mono PCM. */
export function pcm16Wav(pcm: Uint8Array, rate = DICTATION_SAMPLE_RATE): Uint8Array {
  const bytes = pcm.length - (pcm.length % 2);
  const out = new Uint8Array(44 + bytes);
  const view = new DataView(out.buffer);
  const tag = (at: number, s: string) => {
    for (let i = 0; i < s.length; i += 1) out[at + i] = s.charCodeAt(i);
  };
  tag(0, 'RIFF');
  view.setUint32(4, 36 + bytes, true);
  tag(8, 'WAVE');
  tag(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, rate, true);
  view.setUint32(28, rate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  tag(36, 'data');
  view.setUint32(40, bytes, true);
  out.set(pcm.subarray(0, bytes), 44);
  return out;
}

/** The PCM inside a 16 kHz mono 16-bit WAV file, or null when the file is anything else. */
export function wavPcm16(wav: Uint8Array): Uint8Array | null {
  if (wav.length < 12) return null;
  const str = (at: number) => String.fromCharCode(wav[at], wav[at + 1], wav[at + 2], wav[at + 3]);
  if (str(0) !== 'RIFF' || str(8) !== 'WAVE') return null;
  const view = new DataView(wav.buffer, wav.byteOffset, wav.byteLength);
  let at = 12;
  let fmtOk = false;
  while (at + 8 <= wav.length) {
    const id = str(at);
    const size = view.getUint32(at + 4, true);
    const body = at + 8;
    if (id === 'fmt ' && body + 16 <= wav.length) {
      fmtOk =
        view.getUint16(body, true) === 1 &&
        view.getUint16(body + 2, true) === 1 &&
        view.getUint32(body + 4, true) === DICTATION_SAMPLE_RATE &&
        view.getUint16(body + 14, true) === 16;
    } else if (id === 'data') {
      return fmtOk ? wav.subarray(body, Math.min(wav.length, body + size)) : null;
    }
    at = body + size + (size % 2);
  }
  return null;
}

/** Ctrl+M starts and finishes dictation (Antigravity's shortcut). Cmd+M stays the macOS Minimize. */
export function isDictationHotkey(e: { key: string; ctrlKey: boolean; metaKey: boolean; altKey: boolean; shiftKey: boolean }): boolean {
  return e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey && String(e.key).toLowerCase() === 'm';
}

const GEMINI_HINT = 'or add a free Gemini key in Settings, Phone, Voice';

/** The plain sentence shown for each way voice can fail. */
export function dictationMessage(code: string, platform: string): string {
  const mac = platform === 'darwin';
  const win = platform === 'win32';
  switch (code) {
    case 'mic-denied':
      return mac
        ? 'Allow Microphone for Nimbus in System Settings, Privacy & Security, Microphone.'
        : win
          ? 'Allow the microphone in Windows Settings, Privacy & security, Microphone, including "Let desktop apps access your microphone".'
          : 'Allow microphone access for Nimbus.';
    case 'mic-failed':
      return mac
        ? 'Could not start the microphone. Check the input device in System Settings, Sound.'
        : win
          ? 'Could not start the microphone. Check the input device in Windows Settings, System, Sound.'
          : 'Could not start the microphone.';
    case 'speech-denied':
      return 'Allow Speech Recognition for Nimbus in System Settings, Privacy & Security, Speech Recognition, then try again.';
    case 'speech-restricted':
      return 'Speech Recognition is turned off on this Mac by a device profile or Screen Time.';
    case 'speech-timeout':
      return 'macOS is asking whether Nimbus may use Speech Recognition. Answer the prompt, then try again.';
    case 'unavailable':
      return mac
        ? `Speech recognition is not available for this language right now. Check System Settings, Keyboard, Dictation, ${GEMINI_HINT}.`
        : win
          ? `Windows speech recognition is not set up. Add a speech language in Settings, Time & language, Speech, ${GEMINI_HINT}.`
          : `Voice typing is not available on this system. Add a free Gemini key in Settings, Phone, Voice.`;
    case 'blocked-by-macos':
      return `macOS stopped speech recognition for this copy of Nimbus. Use the installed Nimbus app, ${GEMINI_HINT}.`;
    case 'no-engine':
      return mac
        ? `Voice could not start because its speech helper is missing. Reinstall Nimbus, ${GEMINI_HINT}.`
        : 'Voice typing is not available on this system. Add a free Gemini key in Settings, Phone, Voice.';
    case 'busy':
      return 'Voice is already listening in another Nimbus window. Finish that one first.';
    case 'nothing-heard':
      return 'No speech heard. Try again a little closer to the microphone.';
    default:
      return 'Voice stopped unexpectedly. Try again.';
  }
}
