import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Check, Loader2, Mic, X } from 'lucide-react';
import { formatVoiceDuration, normalizeMicLevels } from '../../shared/prompt-voice.ts';
import {
  DICTATION_CHUNK_MS,
  DICTATION_MAX_MS,
  Pcm16Downsampler,
  dictationMessage,
  insertDictation,
  isDictationHotkey,
} from '../../shared/voice-dictation.ts';

export type VoicePhase = 'idle' | 'starting' | 'recording' | 'finishing';

interface Props {
  inputRef: React.RefObject<HTMLTextAreaElement | HTMLInputElement | null>;
  className: string;
  /** Sets the whole text of the prompt box: the live draft while you talk, then the final words. */
  onText: (value: string) => void;
  /** Small pill for the floating mascot's quick prompt. */
  compact?: boolean;
  /** Inline waveform strip for the Studio composer. */
  composer?: boolean;
  /** Tells the host when voice starts and stops, so it can lock the box and hide other controls. */
  onPhaseChange?: (phase: VoicePhase) => void;
  disabled?: boolean;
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

const platform = (): string => window.nimbus?.platform || (/Windows/i.test(navigator.userAgent) ? 'win32' : 'darwin');

/**
 * Voice input for the prompt box, as in Antigravity: click the mic (or press Ctrl+M in the box) and
 * talk. Your words stream into the box as a live draft at the cursor; Enter or ✓ finishes and puts in
 * the final transcript, Esc or ✕ puts the box back as it was. Nothing is sent until you press Enter
 * again. Recording finishes on its own after 3 minutes 30 seconds.
 *
 * Audio is captured here (Web Audio, 16 kHz PCM) and streamed to the main process, which runs the
 * computer's own speech engine (backend/dictation.ts).
 */
export function DictateButton({ inputRef, className, onText, compact = false, composer = false, onPhaseChange, disabled = false }: Props) {
  const barCount = composer ? 32 : compact ? 6 : 10;
  const [phase, setPhaseState] = useState<VoicePhase>('idle');
  const phaseRef = useRef<VoicePhase>('idle');
  const setPhase = useCallback(
    (p: VoicePhase) => {
      phaseRef.current = p;
      setPhaseState(p);
    },
    [],
  );
  useEffect(() => {
    onPhaseChange?.(phase);
  }, [phase, onPhaseChange]);

  const [elapsedMs, setElapsedMs] = useState(0);
  const [bars, setBars] = useState<number[]>(() => Array.from({ length: barCount }, () => 0.14));
  const [waveWidth, setWaveWidth] = useState(120);
  const waveHostRef = useRef<HTMLDivElement | null>(null);
  const [hint, setHint] = useState('');

  const onTextRef = useRef(onText);
  onTextRef.current = onText;

  const streamRef = useRef<MediaStream | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const workletNodeRef = useRef<AudioWorkletNode | null>(null);
  const rafRef = useRef<number | null>(null);
  const timerRef = useRef<number | null>(null);
  const flushRef = useRef<number | null>(null);
  const startedAtRef = useRef(0);
  const hintTimerRef = useRef<number | null>(null);
  const sessionRef = useRef<string | null>(null);
  const pendingRef = useRef<Int16Array[]>([]);
  const downsamplerRef = useRef<Pcm16Downsampler | null>(null);
  const anchorRef = useRef<{ base: string; start: number; end: number } | null>(null);
  const draftShownRef = useRef(false);
  const unsubscribeRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    if (!composer || phase === 'idle' || phase === 'finishing') return;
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
  }, [composer, phase]);

  const flashHint = useCallback((text: string, ms = 8000) => {
    if (hintTimerRef.current) window.clearTimeout(hintTimerRef.current);
    setHint(text);
    if (text) hintTimerRef.current = window.setTimeout(() => setHint(''), ms);
  }, []);

  /** Writes text into the box and keeps the cursor (and the scroll) where the words end. */
  const showText = useCallback(
    (value: string, caret: number) => {
      onTextRef.current(value);
      requestAnimationFrame(() => {
        const el = inputRef.current;
        if (!el) return;
        try {
          el.setSelectionRange(caret, caret);
        } catch {
          /* not focusable right now */
        }
        if (el instanceof HTMLTextAreaElement && caret >= value.length) el.scrollTop = el.scrollHeight;
      });
    },
    [inputRef],
  );

  const sendPending = useCallback(() => {
    const id = sessionRef.current;
    const chunks = pendingRef.current;
    if (!id || !chunks.length) return;
    pendingRef.current = [];
    let total = 0;
    for (const c of chunks) total += c.length;
    const merged = new Int16Array(total);
    let at = 0;
    for (const c of chunks) {
      merged.set(c, at);
      at += c.length;
    }
    window.nimbus?.voiceAudio?.(id, new Uint8Array(merged.buffer));
  }, []);

  /** Lets go of the microphone and everything that reads it. */
  const releaseMic = useCallback(() => {
    for (const r of [rafRef]) {
      if (r.current !== null) cancelAnimationFrame(r.current);
      r.current = null;
    }
    for (const t of [timerRef, flushRef]) {
      if (t.current !== null) window.clearInterval(t.current);
      t.current = null;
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
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    audioCtxRef.current?.close().catch(() => {});
    audioCtxRef.current = null;
    setBars(Array.from({ length: barCount }, () => 0.16));
    setElapsedMs(0);
  }, [barCount]);

  const endSession = useCallback(() => {
    unsubscribeRef.current?.();
    unsubscribeRef.current = null;
    sessionRef.current = null;
    pendingRef.current = [];
    downsamplerRef.current = null;
  }, []);

  const cancelRecording = useCallback(() => {
    const id = sessionRef.current;
    if (id) void window.nimbus?.voiceCancel?.(id);
    releaseMic();
    endSession();
    const a = anchorRef.current;
    anchorRef.current = null;
    if (a && draftShownRef.current) showText(a.base, a.end);
    draftShownRef.current = false;
    setPhase('idle');
    inputRef.current?.focus();
  }, [releaseMic, endSession, showText, setPhase, inputRef]);

  const finishRecording = useCallback(async () => {
    if (phaseRef.current !== 'recording') return;
    const id = sessionRef.current;
    if (!id) return;
    setPhase('finishing');
    // Send the last words before letting go of the mic, so they are not cut off.
    sendPending();
    releaseMic();
    const res = await window.nimbus!.voiceFinish!(id).catch(() => ({ ok: false as const, code: 'engine', message: dictationMessage('engine', platform()) }));
    endSession();
    const a = anchorRef.current;
    anchorRef.current = null;
    if (a && res.ok) {
      const next = insertDictation(a.base, a.start, a.end, res.text);
      showText(next.value, next.caret);
    } else if (!res.ok && res.code !== 'canceled') {
      // Keep a draft the engine already showed (it is what it heard); otherwise put the box back.
      if (a && draftShownRef.current && res.code === 'nothing-heard') showText(a.base, a.end);
      flashHint(res.message);
    }
    draftShownRef.current = false;
    setPhase('idle');
    requestAnimationFrame(() => inputRef.current?.focus());
  }, [setPhase, sendPending, releaseMic, endSession, showText, flashHint, inputRef]);

  useEffect(
    () => () => {
      // The box went away mid-sentence (another chat, the HUD closed): stop listening.
      const id = sessionRef.current;
      if (id) void window.nimbus?.voiceCancel?.(id);
      releaseMic();
      endSession();
      if (hintTimerRef.current) window.clearTimeout(hintTimerRef.current);
    },
    [releaseMic, endSession],
  );

  const startRecording = useCallback(async () => {
    if (disabled || phaseRef.current !== 'idle') return;
    setHint('');
    const api = window.nimbus;
    if (!api?.voiceStart || !api.voiceAudio || !api.voiceFinish) {
      flashHint('Voice input works in the Nimbus desktop app.');
      return;
    }
    setPhase('starting');
    // Esc or ✕ while the mic or the engine is still starting cancels it.
    const stillStarting = () => phaseRef.current === 'starting';
    const fail = (code: string, message?: string) => {
      releaseMic();
      endSession();
      setPhase('idle');
      flashHint(message || dictationMessage(code, platform()));
    };

    if (api.askMicPermission && !(await api.askMicPermission().catch(() => false))) return fail('mic-denied');

    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 },
      });
    } catch (err) {
      const name = err instanceof DOMException ? err.name : '';
      return fail(name === 'NotAllowedError' || name === 'SecurityError' ? 'mic-denied' : 'mic-failed');
    }
    streamRef.current = stream;
    if (!stillStarting()) return releaseMic();

    const started = await api.voiceStart().catch(() => ({ ok: false as const, code: 'engine', message: '' }));
    if (!started.ok) return fail(started.code, started.message);
    if (!stillStarting()) {
      void api.voiceCancel?.(started.id);
      return releaseMic();
    }
    const id = started.id;
    sessionRef.current = id;

    const el = inputRef.current;
    const base = el?.value ?? '';
    anchorRef.current = {
      base,
      start: el?.selectionStart ?? base.length,
      end: el?.selectionEnd ?? base.length,
    };
    draftShownRef.current = false;
    unsubscribeRef.current =
      api.onVoiceEvent?.((ev) => {
        if (ev.id !== sessionRef.current) return;
        if (ev.type === 'partial') {
          const a = anchorRef.current;
          if (!a) return;
          const next = insertDictation(a.base, a.start, a.end, ev.text);
          draftShownRef.current = true;
          showText(next.value, next.caret);
        } else if (ev.type === 'error') {
          releaseMic();
          endSession();
          anchorRef.current = null;
          draftShownRef.current = false;
          setPhase('idle');
          flashHint(ev.message);
        }
      }) ?? null;

    try {
      const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      const ctx = new AC();
      if (ctx.state === 'suspended') await ctx.resume();
      audioCtxRef.current = ctx;
      downsamplerRef.current = new Pcm16Downsampler(ctx.sampleRate || 48000);
      pendingRef.current = [];

      const workletUrl = URL.createObjectURL(new Blob([CAPTURE_WORKLET], { type: 'application/javascript' }));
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
        const ds = downsamplerRef.current;
        if (ev.data && ds) {
          const pcm = ds.push(new Float32Array(ev.data));
          if (pcm.length) pendingRef.current.push(pcm);
        }
      };
      // Mic to the level meter and the capture only, never to the speakers, so there is no echo.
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
      flushRef.current = window.setInterval(sendPending, DICTATION_CHUNK_MS);
      timerRef.current = window.setInterval(() => {
        const ms = Date.now() - startedAtRef.current;
        setElapsedMs(ms);
        if (ms >= DICTATION_MAX_MS) void finishRecording();
      }, 250);
    } catch {
      void api.voiceCancel?.(id);
      fail('mic-failed');
    }
  }, [disabled, setPhase, flashHint, releaseMic, endSession, inputRef, showText, barCount, sendPending, finishRecording]);

  // Keys: Ctrl+M in the box starts and finishes; while listening, Enter finishes and Esc cancels.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const p = phaseRef.current;
      if (isDictationHotkey(e)) {
        if (p === 'idle' && !disabled && document.activeElement === inputRef.current && inputRef.current) {
          e.preventDefault();
          void startRecording();
        } else if (p === 'recording') {
          e.preventDefault();
          void finishRecording();
        }
        return;
      }
      if (p === 'starting' || p === 'recording') {
        if (e.key === 'Escape') {
          e.preventDefault();
          e.stopPropagation();
          cancelRecording();
        } else if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
          e.preventDefault();
          e.stopPropagation();
          void finishRecording();
        }
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [disabled, inputRef, startRecording, finishRecording, cancelRecording]);

  const hintBubble = hint ? (
    <span
      role="alert"
      className="absolute -top-2 right-0 z-30 flex max-w-[360px] -translate-y-full items-start gap-2 rounded-2xl border border-hairline bg-surface py-1.5 pl-3 pr-1.5 text-[11.5px] leading-snug text-fg-muted shadow-md"
    >
      <span className="py-0.5">{hint}</span>
      <button
        type="button"
        onClick={() => setHint('')}
        aria-label="Dismiss"
        className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-fg-muted transition hover:bg-hover hover:text-fg cursor-pointer"
      >
        <X aria-hidden className="h-3 w-3" />
      </button>
    </span>
  ) : null;

  const listening = phase === 'starting' || phase === 'recording';

  if (listening && composer) {
    // 2px bars with 2px gaps, drawn across the strip from the left edge to the timer.
    const slotCount = Math.max(12, Math.floor((waveWidth + 2) / 4));
    const srcLen = bars.length;
    const amps: number[] = [];
    for (let i = 0; i < slotCount; i += 1) {
      const pos = srcLen > 1 ? (i / Math.max(1, slotCount - 1)) * (srcLen - 1) : 0;
      const lo = Math.floor(pos);
      const hi = Math.min(srcLen - 1, lo + 1);
      const frac = pos - lo;
      const raw = (bars[lo] ?? 0.14) * (1 - frac) + (bars[hi] ?? 0.14) * frac;
      amps.push(Math.max(0, Math.min(1, (raw - 0.16) / 0.84)));
    }
    return (
      <div role="status" aria-label="Listening" data-voice-recording-bar="true" className="flex h-[var(--d-row-h)] items-center gap-2.5 text-fg">
        <div ref={waveHostRef} data-voice-waveform="true" className="relative flex h-6 w-24 items-center sm:w-36" aria-hidden>
          <span className="pointer-events-none absolute inset-x-0 top-1/2 h-[1px] -translate-y-1/2 rounded-full bg-fg-muted/35" />
          <span className="relative flex h-full w-full items-center justify-start gap-[2px] overflow-hidden">
            {amps.map((amp, i) => {
              const silent = amp < 0.025;
              return (
                <span
                  key={i}
                  style={{ height: `${silent ? 1 : Math.max(3, Math.round(2 + amp * 22))}px`, opacity: silent ? 0.35 : 0.78 }}
                  className="w-[2px] shrink-0 rounded-full bg-fg-muted transition-[height,opacity] duration-75 motion-reduce:transition-none"
                />
              );
            })}
          </span>
        </div>
        <span className="shrink-0 font-mono text-xs font-medium tabular-nums text-fg-muted">{formatVoiceDuration(elapsedMs)}</span>
        <div className="flex shrink-0 items-center gap-1.5">
          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={cancelRecording}
            aria-label="Cancel voice input"
            title="Cancel (Esc)"
            className="flex h-[var(--d-row-h)] w-[var(--d-row-h)] items-center justify-center rounded-full border border-hairline bg-surface text-fg-muted transition hover:bg-hover hover:text-fg cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          >
            <X className="h-4 w-4" />
          </button>
          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => void finishRecording()}
            disabled={phase !== 'recording'}
            aria-label="Done speaking"
            title="Done (Enter)"
            className="flex h-[var(--d-row-h)] w-[var(--d-row-h)] items-center justify-center rounded-full bg-fg text-surface transition hover:opacity-90 active:scale-95 disabled:opacity-45 cursor-pointer disabled:cursor-default focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          >
            {phase === 'starting' ? <Loader2 className="h-4 w-4 animate-spin motion-reduce:animate-none" /> : <Check className="h-4 w-4 stroke-[2.25]" />}
          </button>
        </div>
      </div>
    );
  }

  if (listening) {
    return (
      <div
        role="status"
        aria-label="Listening"
        className={`inline-flex items-center gap-1.5 rounded-full border border-accent/40 bg-raised ${compact ? 'h-7 px-2' : 'h-[var(--d-row-h)] px-2.5'} text-fg shadow-xs`}
      >
        <span className="h-2 w-2 shrink-0 rounded-full bg-danger animate-pulse motion-reduce:animate-none" aria-hidden />
        <span className="flex h-4 items-center gap-[2px]" aria-hidden>
          {bars.map((h, i) => (
            <span key={i} style={{ height: `${Math.round(h * 14)}px` }} className="w-[2px] rounded-full bg-accent transition-[height] duration-75" />
          ))}
        </span>
        {!compact && <span className="pl-0.5 font-mono text-[11px] tabular-nums text-fg-muted">{formatVoiceDuration(elapsedMs)}</span>}
        <button
          type="button"
          onMouseDown={(e) => e.preventDefault()}
          onClick={cancelRecording}
          aria-label="Cancel voice input"
          title="Cancel (Esc)"
          className="flex h-5 w-5 items-center justify-center rounded-full text-fg-muted transition hover:bg-hover hover:text-fg cursor-pointer"
        >
          <X className="h-3 w-3" />
        </button>
        <button
          type="button"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => void finishRecording()}
          disabled={phase !== 'recording'}
          aria-label="Done speaking"
          title="Done (Enter)"
          className="flex h-5 w-5 items-center justify-center rounded-full bg-accent text-on-accent transition hover:opacity-90 disabled:opacity-45 cursor-pointer disabled:cursor-default"
        >
          {phase === 'starting' ? <Loader2 className="h-3 w-3 animate-spin motion-reduce:animate-none" /> : <Check className="h-3 w-3 stroke-[2.25]" />}
        </button>
      </div>
    );
  }

  if (phase === 'finishing') {
    return (
      <div
        role="status"
        aria-label="Finishing voice input"
        className={`inline-flex items-center gap-1.5 rounded-full border border-hairline bg-raised ${
          compact ? 'h-7 px-2.5 text-[11px]' : 'h-[var(--d-row-h)] px-3 text-xs'
        } text-fg-muted`}
      >
        <Loader2 className="h-3.5 w-3.5 animate-spin text-accent motion-reduce:animate-none" />
        <span>Finishing…</span>
      </div>
    );
  }

  return (
    <>
      <button
        type="button"
        disabled={disabled}
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => void startRecording()}
        aria-label="Voice input"
        title="Speak your prompt (Ctrl+M)"
        className={`${className} cursor-pointer disabled:opacity-45 disabled:cursor-default`}
      >
        <Mic aria-hidden className={compact ? 'h-3.5 w-3.5 stroke-[1.9]' : 'h-4 w-4 stroke-[1.75]'} />
      </button>
      {hintBubble}
    </>
  );
}
