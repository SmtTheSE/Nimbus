import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Check, Loader2, Mic, X } from 'lucide-react';
import { encodePcm16Wav, formatVoiceDuration, normalizeMicLevels } from '../../shared/prompt-voice.ts';

interface Props {
  inputRef: React.RefObject<HTMLTextAreaElement | HTMLInputElement | null>;
  className: string;
  /** Called when speech is transcribed so the prompt box inserts it cleanly. */
  onTranscript?: (text: string) => void;
  /** Compact variant for the Floating Cloud quick prompt pill. */
  compact?: boolean;
  /** Full-width message-box recorder presentation for Studio Composer. */
  fullWidth?: boolean;
  /** Notifies the parent composer when recording or transcribing starts/ends. */
  onPhaseChange?: (phase: 'idle' | 'recording' | 'transcribing') => void;
  disabled?: boolean;
}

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

const CAPTURE_WORKLET = `
class NimbusPromptCapture extends AudioWorkletProcessor {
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
registerProcessor('nimbus-prompt-capture', NimbusPromptCapture);
`;

/**
 * Antigravity-style inline voice control for Studio's Composer and the Floating Cloud HUD:
 * - Click Mic -> live reactive waveform pill + elapsed timer + Cancel (Esc) / Insert (Enter or ✓).
 * - Captures raw mono PCM via Web Audio AudioWorklet (zero codec fragility) and encodes 16 kHz WAV.
 * - Transcribes via Gemini when a free Google AI Studio key is connected in Settings > Phone > Voice,
 *   or via on-device macOS Speech Recognition / Windows System.Speech when no key is configured.
 */
export function DictateButton({
  inputRef,
  className,
  onTranscript,
  compact = false,
  fullWidth = false,
  onPhaseChange,
  disabled = false,
}: Props) {
  const barCount = fullWidth ? 32 : compact ? 6 : 10;
  const [phase, setPhase] = useState<'idle' | 'recording' | 'transcribing'>('idle');

  useEffect(() => {
    onPhaseChange?.(phase);
  }, [phase, onPhaseChange]);
  const [elapsedMs, setElapsedMs] = useState(0);
  const [bars, setBars] = useState<number[]>(() => Array.from({ length: barCount }, () => 0.14));
  const [waveWidth, setWaveWidth] = useState(320);
  const waveHostRef = useRef<HTMLDivElement | null>(null);
  const [hint, setHint] = useState('');

  useEffect(() => {
    if (!fullWidth || phase !== 'recording') return;
    const host = waveHostRef.current;
    if (!host) return;
    const measure = () => {
      const w = Math.round(host.clientWidth);
      if (w > 0) setWaveWidth(w);
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(measure);
    ro.observe(host);
    return () => ro.disconnect();
  }, [fullWidth, phase]);

  const streamRef = useRef<MediaStream | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const workletNodeRef = useRef<AudioWorkletNode | null>(null);
  const pcmChunksRef = useRef<Float32Array[]>([]);
  const sampleRateRef = useRef<number>(48000);
  const rafRef = useRef<number | null>(null);
  const timerRef = useRef<number | null>(null);
  const startedAtRef = useRef(0);
  const hintTimerRef = useRef<number | null>(null);

  const flashHint = useCallback((text: string, ms = 6000) => {
    if (hintTimerRef.current) window.clearTimeout(hintTimerRef.current);
    setHint(text);
    if (text) {
      hintTimerRef.current = window.setTimeout(() => setHint(''), ms);
    }
  }, []);

  const cleanupMedia = useCallback(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (workletNodeRef.current) {
      try {
        workletNodeRef.current.port.onmessage = null;
        workletNodeRef.current.disconnect();
      } catch {
        /* ignore */
      }
      workletNodeRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (audioCtxRef.current) {
      audioCtxRef.current.close().catch(() => {});
      audioCtxRef.current = null;
    }
    setBars(Array.from({ length: barCount }, () => 0.16));
  }, [barCount]);

  useEffect(() => {
    return () => {
      cleanupMedia();
      if (hintTimerRef.current) window.clearTimeout(hintTimerRef.current);
    };
  }, [cleanupMedia]);

  const cancelRecording = useCallback(() => {
    pcmChunksRef.current = [];
    cleanupMedia();
    setPhase('idle');
    setElapsedMs(0);
    inputRef.current?.focus();
  }, [cleanupMedia, inputRef]);

  const finishRecording = useCallback(async () => {
    if (phase !== 'recording') return;
    const chunks = pcmChunksRef.current;
    const rate = sampleRateRef.current;
    pcmChunksRef.current = [];
    cleanupMedia();
    setElapsedMs(0);

    const merged = concatFloat32(chunks);
    if (merged.length < rate * 0.15) {
      setPhase('idle');
      flashHint('Hold and speak a bit longer before finishing.');
      inputRef.current?.focus();
      return;
    }

    if (!window.nimbus?.transcribeVoice) {
      setPhase('idle');
      flashHint('Voice transcription is available in the Nimbus desktop app.');
      return;
    }

    setPhase('transcribing');
    try {
      const wav = encodePcm16Wav(merged, rate, 16000);
      const audioBase64 = uint8ToBase64(wav);
      const res = await window.nimbus.transcribeVoice({ audioBase64, mimeType: 'audio/wav' });
      if (res.ok && res.text) {
        onTranscript?.(res.text);
        requestAnimationFrame(() => inputRef.current?.focus());
      } else {
        flashHint(res.error || 'Could not hear speech clearly. Try again.', 7000);
      }
    } catch {
      flashHint('Could not transcribe voice input right now.');
    } finally {
      setPhase('idle');
    }
  }, [phase, cleanupMedia, flashHint, onTranscript, inputRef]);

  useEffect(() => {
    if (phase !== 'recording') return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        cancelRecording();
      } else if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        e.stopPropagation();
        void finishRecording();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [phase, cancelRecording, finishRecording]);

  const startRecording = async () => {
    if (disabled || phase !== 'idle') return;
    setHint('');

    // Request macOS native Microphone permission before getUserMedia
    if (window.nimbus?.askMicPermission) {
      const granted = await window.nimbus.askMicPermission().catch(() => false);
      if (!granted) {
        flashHint('Allow Microphone for Nimbus in System Settings → Privacy & Security → Microphone.', 7500);
        return;
      }
    }

    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 },
      });
    } catch {
      flashHint('Microphone access was blocked. Allow Microphone for Nimbus in System Settings.', 7500);
      return;
    }

    try {
      const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      const ctx = new AC();
      if (ctx.state === 'suspended') await ctx.resume();
      audioCtxRef.current = ctx;
      streamRef.current = stream;
      sampleRateRef.current = ctx.sampleRate || 48000;
      pcmChunksRef.current = [];

      const blob = new Blob([CAPTURE_WORKLET], { type: 'application/javascript' });
      const workletUrl = URL.createObjectURL(blob);
      try {
        await ctx.audioWorklet.addModule(workletUrl);
      } finally {
        URL.revokeObjectURL(workletUrl);
      }

      const source = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 128;
      analyser.smoothingTimeConstant = 0.72;

      const capture = new AudioWorkletNode(ctx, 'nimbus-prompt-capture');
      workletNodeRef.current = capture;
      capture.port.onmessage = (ev: MessageEvent<ArrayBuffer>) => {
        if (ev.data && pcmChunksRef.current.length < 4000) {
          pcmChunksRef.current.push(new Float32Array(ev.data));
        }
      };

      // Route mic -> analyser & capture (never to destination so there is zero feedback echo)
      source.connect(analyser);
      source.connect(capture);

      startedAtRef.current = Date.now();
      setElapsedMs(0);
      setPhase('recording');

      const bins = new Uint8Array(analyser.fftSize);
      const tick = () => {
        if (!audioCtxRef.current) return;
        analyser.getByteTimeDomainData(bins);
        setBars(normalizeMicLevels(bins, barCount));
        rafRef.current = requestAnimationFrame(tick);
      };
      rafRef.current = requestAnimationFrame(tick);

      timerRef.current = window.setInterval(() => {
        setElapsedMs(Date.now() - startedAtRef.current);
      }, 250);
    } catch {
      cleanupMedia();
      flashHint('Could not start microphone capture. Check your default input device in System Settings.', 7000);
    }
  };

  if (phase === 'recording' && fullWidth) {
    // 2px wide bars with 2px gaps (4px pitch), filling the full width from left edge to timer
    const slotCount = Math.max(16, Math.floor((waveWidth + 2) / 4));
    const displayAmps: number[] = [];
    const srcLen = bars.length;
    for (let i = 0; i < slotCount; i += 1) {
      const pos = srcLen > 1 ? (i / Math.max(1, slotCount - 1)) * (srcLen - 1) : 0;
      const lo = Math.floor(pos);
      const hi = Math.min(srcLen - 1, lo + 1);
      const frac = pos - lo;
      const raw = (bars[lo] ?? 0.14) * (1 - frac) + (bars[hi] ?? 0.14) * frac;
      // normalizeMicLevels floors silence at 0.14; map [0.16..1] -> [0..1]
      const amp = Math.max(0, Math.min(1, (raw - 0.16) / 0.84));
      displayAmps.push(amp);
    }

    return (
      <div
        role="status"
        aria-label="Recording voice prompt"
        data-voice-recording-bar="true"
        className="flex h-[var(--d-row-h)] w-full items-center gap-3 text-fg"
      >
        <div
          ref={waveHostRef}
          data-voice-waveform="true"
          className="relative flex h-6 min-w-0 flex-1 items-center"
          aria-hidden
        >
          {/* Thin flat centre line visible during silence; bars grow symmetrically up & down from it */}
          <span className="pointer-events-none absolute inset-x-0 top-1/2 h-[1px] -translate-y-1/2 rounded-full bg-fg-muted/35" />
          <span className="relative flex h-full w-full items-center justify-start gap-[2px] overflow-hidden">
            {displayAmps.map((amp, i) => {
              const isSilent = amp < 0.025;
              const px = isSilent ? 1 : Math.max(3, Math.round(2 + amp * 22));
              return (
                <span
                  key={i}
                  style={{
                    height: `${px}px`,
                    opacity: isSilent ? 0.35 : 0.78,
                  }}
                  className="w-[2px] shrink-0 rounded-full bg-fg-muted transition-[height,opacity] duration-75 motion-reduce:transition-none"
                />
              );
            })}
          </span>
        </div>

        <span className="shrink-0 font-mono text-xs font-medium tabular-nums text-fg-muted">
          {formatVoiceDuration(elapsedMs)}
        </span>

        <div className="flex shrink-0 items-center gap-1.5">
          <button
            type="button"
            onClick={cancelRecording}
            aria-label="Cancel recording"
            title="Cancel (Esc)"
            className="flex h-[var(--d-row-h)] w-[var(--d-row-h)] items-center justify-center rounded-full border border-hairline bg-surface text-fg-muted hover:bg-hover hover:text-fg transition cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          >
            <X className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => void finishRecording()}
            aria-label="Done recording"
            title="Done (Enter)"
            className="flex h-[var(--d-row-h)] w-[var(--d-row-h)] items-center justify-center rounded-full bg-fg text-surface hover:opacity-90 active:scale-95 transition cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          >
            <Check className="h-4 w-4 stroke-[2.25]" />
          </button>
        </div>
      </div>
    );
  }

  if (phase === 'recording') {
    return (
      <div
        role="status"
        aria-label="Recording voice prompt"
        className={`inline-flex items-center gap-1.5 rounded-full border border-accent/40 bg-raised ${
          compact ? 'h-7 px-2' : 'h-[var(--d-row-h)] px-2.5'
        } text-fg shadow-xs`}
      >
        <span className="h-2 w-2 shrink-0 rounded-full bg-danger animate-pulse" aria-hidden />
        <span className="flex items-center gap-[2px] h-4" aria-hidden>
          {bars.map((h, i) => (
            <span
              key={i}
              style={{ height: `${Math.round(h * 14)}px` }}
              className="w-[2px] rounded-full bg-accent transition-[height] duration-75"
            />
          ))}
        </span>
        {!compact && (
          <span className="font-mono text-[11px] tabular-nums text-fg-muted pl-0.5">
            {formatVoiceDuration(elapsedMs)}
          </span>
        )}
        <button
          type="button"
          onClick={cancelRecording}
          aria-label="Cancel recording"
          title="Cancel (Esc)"
          className="flex h-5 w-5 items-center justify-center rounded-full text-fg-muted hover:bg-hover hover:text-fg transition cursor-pointer"
        >
          <X className="h-3 w-3" />
        </button>
        <button
          type="button"
          onClick={() => void finishRecording()}
          aria-label="Finish and transcribe"
          title="Insert voice prompt (Enter)"
          className="flex h-5 w-5 items-center justify-center rounded-full bg-accent text-on-accent hover:opacity-90 transition cursor-pointer"
        >
          <Check className="h-3 w-3 stroke-[2.25]" />
        </button>
      </div>
    );
  }

  if (phase === 'transcribing' && fullWidth) {
    return (
      <div
        role="status"
        aria-label="Transcribing voice prompt"
        className="flex min-h-[44px] w-full items-center justify-center gap-2 py-1 text-sm text-fg-muted"
      >
        <Loader2 className="h-4 w-4 animate-spin text-accent motion-reduce:animate-none" />
        <span>Transcribing…</span>
      </div>
    );
  }

  if (phase === 'transcribing') {
    return (
      <div
        role="status"
        aria-label="Transcribing voice prompt"
        className={`inline-flex items-center gap-1.5 rounded-full border border-hairline bg-raised ${
          compact ? 'h-7 px-2.5 text-[11px]' : 'h-[var(--d-row-h)] px-3 text-xs'
        } text-fg-muted`}
      >
        <Loader2 className="h-3.5 w-3.5 animate-spin text-accent" />
        <span>{compact ? 'Hearing…' : 'Transcribing…'}</span>
      </div>
    );
  }

  return (
    <>
      <button
        type="button"
        disabled={disabled}
        onMouseDown={(e) => {
          e.preventDefault();
        }}
        onClick={() => void startRecording()}
        aria-label="Voice input"
        title="Speak your prompt"
        className={`${className} cursor-pointer disabled:opacity-45 disabled:cursor-default`}
      >
        <Mic aria-hidden className={compact ? 'h-3.5 w-3.5 stroke-[1.9]' : 'h-4 w-4 stroke-[1.75]'} />
      </button>
      {hint && (
        <span
          role="status"
          className="absolute -top-10 right-0 z-30 max-w-[340px] rounded-2xl border border-hairline bg-surface px-3 py-1.5 text-[11px] leading-snug text-fg-muted shadow-md"
        >
          {hint}
        </span>
      )}
    </>
  );
}
