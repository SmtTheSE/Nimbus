/**
 * Pure, deterministic helpers for prompt-box voice input (Studio Composer & Floating Cloud HUD).
 */

/** Maximum recorded audio buffer accepted by the local transcription IPC (15 MB raw). */
export const MAX_PROMPT_AUDIO_BYTES = 15 * 1024 * 1024;

/** Appends a spoken transcript cleanly onto existing prompt text. */
export function appendTranscript(current: string, spoken: string): string {
  const clean = String(spoken || '')
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!clean) return current;
  if (!current.trim()) return clean;
  const endsWithSpace = /\s$/.test(current);
  return endsWithSpace ? `${current}${clean}` : `${current} ${clean}`;
}

/** Formats elapsed recording milliseconds as M:SS (e.g. "0:04", "1:12"). */
export function formatVoiceDuration(ms: number): string {
  const sec = Math.max(0, Math.floor(ms / 1000));
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

/**
 * Downsamples byte-level Web Audio time-domain or frequency bins (0..255) into `barCount`
 * normalized waveform heights in [0.14, 1].
 */
export function normalizeMicLevels(samples: ArrayLike<number>, barCount = 10): number[] {
  const count = Math.max(1, Math.min(32, Math.floor(barCount)));
  const len = samples.length || 0;
  if (len === 0) return Array.from({ length: count }, () => 0.16);
  const out: number[] = [];
  const step = Math.max(1, Math.floor(len / count));
  for (let i = 0; i < count; i++) {
    const start = Math.min(len - 1, i * step);
    const end = Math.min(len, start + step);
    let peak = 0;
    for (let j = start; j < end; j++) {
      const v = Math.abs((Number(samples[j]) || 128) - 128) / 128;
      if (v > peak) peak = v;
    }
    // Gentle gain curve so conversational speech visibly animates the bars
    const boosted = Math.min(1, Math.pow(peak * 2.4, 0.85));
    out.push(Number(Math.max(0.14, boosted).toFixed(3)));
  }
  return out;
}

/**
 * Downsamples mono float PCM (-1..1) to 16-bit signed little-endian WAV at `targetRate` (default 16 kHz).
 * Accepted natively by Gemini audio transcription, macOS SFSpeechRecognizer, and Windows System.Speech.
 */
export function encodePcm16Wav(samples: Float32Array, sourceRate: number, targetRate = 16000): Uint8Array {
  const safeSrc = Number.isFinite(sourceRate) && sourceRate > 0 ? sourceRate : targetRate;
  const ratio = safeSrc / targetRate;
  const outLength = Math.max(0, Math.floor(samples.length / ratio));
  const dataBytes = outLength * 2;
  const buf = new ArrayBuffer(44 + dataBytes);
  const view = new DataView(buf);

  const writeStr = (offset: number, s: string) => {
    for (let i = 0; i < s.length; i++) view.setUint8(offset + i, s.charCodeAt(i));
  };

  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + dataBytes, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true); // PCM chunk size
  view.setUint16(20, 1, true); // PCM format
  view.setUint16(22, 1, true); // mono
  view.setUint32(24, targetRate, true);
  view.setUint32(28, targetRate * 2, true); // byte rate
  view.setUint16(32, 2, true); // block align
  view.setUint16(34, 16, true); // bits per sample
  writeStr(36, 'data');
  view.setUint32(40, dataBytes, true);

  let offset = 44;
  for (let i = 0; i < outLength; i++) {
    const start = Math.floor(i * ratio);
    const end = Math.min(samples.length, Math.max(start + 1, Math.floor((i + 1) * ratio)));
    let acc = 0;
    for (let j = start; j < end; j++) acc += samples[j];
    const avg = acc / (end - start);
    const clamped = Math.max(-1, Math.min(1, avg));
    view.setInt16(offset, clamped < 0 ? Math.round(clamped * 0x8000) : Math.round(clamped * 0x7fff), true);
    offset += 2;
  }

  return new Uint8Array(buf);
}
