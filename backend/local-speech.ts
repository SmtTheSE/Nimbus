import { dictationMessage, wavPcm16 } from '../shared/voice-dictation.ts';
import { DictationSession, resolveDictationHelper, type HelperCommand } from './dictation.ts';

export type LocalSpeechResult = { ok: true; text: string } | { ok: false; error: string };

/**
 * On-device speech-to-text for a finished 16 kHz mono WAV clip (Teach narration, or any recording made
 * without a Gemini key). Runs the same speech engine as live dictation (backend/dictation.ts) and feeds
 * it the clip, so nothing is written to disk and no developer tools are needed.
 */
export async function transcribeWavLocally(
  wavBytes: Buffer,
  opts: { dataDir: string; platform?: string; helper?: HelperCommand | null } = { dataDir: '' },
): Promise<LocalSpeechResult> {
  const platform = opts.platform ?? process.platform;
  const pcm = wavPcm16(wavBytes);
  if (!pcm) return { ok: false, error: 'Recording format not supported.' };
  if (pcm.length < 3200) return { ok: false, error: 'Recording was too short. Speak a bit longer.' };
  const helper = opts.helper !== undefined ? opts.helper : await resolveDictationHelper({ platform, dataDir: opts.dataDir });
  if (!helper) return { ok: false, error: dictationMessage('no-engine', platform) };
  const session = new DictationSession(helper, { platform });
  session.start();
  // Feed in slices, as a microphone would, so the engine never sees one huge write.
  for (let at = 0; at < pcm.length; at += 32_000) session.write(pcm.subarray(at, at + 32_000));
  const res = await session.finish(30_000);
  if (!res.ok) {
    console.warn('[voice] local speech recognition failed:', res.code, res.message);
    return { ok: false, error: dictationMessage(res.code, platform) };
  }
  const text = res.text.trim();
  return text ? { ok: true, text } : { ok: false, error: dictationMessage('nothing-heard', platform) };
}
