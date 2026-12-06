/**
 * Optional microphone narration capture during a "Teach a Task" recording session.
 * Splits speech at short silence gaps into timestamped 16 kHz mono WAV segments so
 * the backend can align spoken hints ("pick whoever's on call") to recorded UI steps.
 */
import { encodePcm16Wav } from '../../shared/prompt-voice.ts';

export interface EncodedTeachAudioSegment {
  tStart: number;
  tEnd: number;
  audioBase64: string;
  mimeType: string;
}

export interface TeachMicController {
  stopAndFlush: () => EncodedTeachAudioSegment[];
  cancel: () => void;
}

const CAPTURE_WORKLET = `
class NimbusTeachAudioCapture extends AudioWorkletProcessor {
  process(inputs) {
    const ch = inputs[0] && inputs[0][0];
    if (ch && ch.length) {
      const copy = new Float32Array(ch.length);
      copy.set(ch);
      this.port.postMessage(copy.buffer, [copy.buffer]);
    }
    return true;
  }
}
registerProcessor('nimbus-teach-capture', NimbusTeachAudioCapture);
`;

function uint8ToBase64(bytes: Uint8Array): string {
  const parts: string[] = [];
  const step = 0x8000;
  for (let i = 0; i < bytes.length; i += step) {
    parts.push(String.fromCharCode(...bytes.subarray(i, i + step)));
  }
  return btoa(parts.join(''));
}

function concatFloat32(chunks: Float32Array[]): Float32Array {
  let total = 0;
  for (const c of chunks) total += c.length;
  const out = new Float32Array(total);
  let offset = 0;
  for (const c of chunks) {
    out.set(c, offset);
    offset += c.length;
  }
  return out;
}

export async function startTeachMicCapture(isPaused: () => boolean): Promise<TeachMicController | null> {
  if (window.nimbus?.askMicPermission) {
    const granted = await window.nimbus.askMicPermission().catch(() => false);
    if (!granted) return null;
  }

  let stream: MediaStream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 },
    });
  } catch {
    return null;
  }

  const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  const ctx = new AC();
  if (ctx.state === 'suspended') await ctx.resume();
  const sampleRate = ctx.sampleRate || 48000;
  const startedAt = Date.now();

  const segments: Array<{ tStart: number; tEnd: number; pcm: Float32Array[] }> = [];
  let curPcm: Float32Array[] = [];
  let curStart = 0;
  let curSamples = 0;
  let lastSpeechAt = 0;
  let hasSpeech = false;

  const commitCurrent = (nowRel: number) => {
    if (!curPcm.length || !hasSpeech || curSamples < sampleRate * 0.35) {
      curPcm = [];
      curSamples = 0;
      hasSpeech = false;
      return;
    }
    segments.push({ tStart: curStart, tEnd: nowRel, pcm: curPcm });
    curPcm = [];
    curSamples = 0;
    hasSpeech = false;
  };

  const blob = new Blob([CAPTURE_WORKLET], { type: 'application/javascript' });
  const workletUrl = URL.createObjectURL(blob);
  try {
    await ctx.audioWorklet.addModule(workletUrl);
  } finally {
    URL.revokeObjectURL(workletUrl);
  }

  const source = ctx.createMediaStreamSource(stream);
  const node = new AudioWorkletNode(ctx, 'nimbus-teach-capture');
  node.port.onmessage = (ev: MessageEvent<ArrayBuffer>) => {
    if (!ev.data || isPaused()) return;
    const frame = new Float32Array(ev.data);
    let sumSq = 0;
    for (let i = 0; i < frame.length; i++) sumSq += frame[i] * frame[i];
    const rms = Math.sqrt(sumSq / frame.length);
    const relMs = Math.max(0, Date.now() - startedAt);

    if (rms > 0.015) {
      if (!curPcm.length) curStart = relMs;
      hasSpeech = true;
      lastSpeechAt = relMs;
    }

    if (curPcm.length || hasSpeech) {
      curPcm.push(frame);
      curSamples += frame.length;
      const silenceGap = hasSpeech && relMs - lastSpeechAt > 1200;
      const maxLen = curSamples >= sampleRate * 20;
      if ((silenceGap || maxLen) && segments.length < 30) {
        commitCurrent(relMs);
      }
    }
  };
  source.connect(node);

  const cleanup = () => {
    try {
      node.port.onmessage = null;
      node.disconnect();
      source.disconnect();
    } catch {
      /* ignore */
    }
    stream.getTracks().forEach((t) => t.stop());
    ctx.close().catch(() => {});
  };

  return {
    stopAndFlush: () => {
      const relMs = Math.max(0, Date.now() - startedAt);
      commitCurrent(relMs);
      cleanup();
      return segments.map((seg) => {
        const merged = concatFloat32(seg.pcm);
        const wav = encodePcm16Wav(merged, sampleRate, 16000);
        return {
          tStart: seg.tStart,
          tEnd: seg.tEnd,
          audioBase64: uint8ToBase64(wav),
          mimeType: 'audio/wav',
        };
      });
    },
    cancel: () => {
      curPcm = [];
      segments.length = 0;
      cleanup();
    },
  };
}
