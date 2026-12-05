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
