import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Check, Loader2, Mic, X } from 'lucide-react';
import { formatVoiceDuration, normalizeMicLevels } from '../../shared/prompt-voice.ts';

interface Props {
  inputRef: React.RefObject<HTMLTextAreaElement | HTMLInputElement | null>;
  className: string;
  /** Called when speech is transcribed so the prompt box inserts it cleanly. */
  onTranscript?: (text: string) => void;
  /** Compact variant for the Floating Cloud quick prompt pill. */
  compact?: boolean;
  disabled?: boolean;
}

interface SpeechRecognitionResultLike {
  isFinal: boolean;
  0: { transcript: string };
}

interface SpeechRecognitionLike {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onresult: ((ev: { results: ArrayLike<SpeechRecognitionResultLike> }) => void) | null;
  onerror: ((ev: { error?: string }) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
}

function getWebSpeechCtor(): (new () => SpeechRecognitionLike) | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as {
    SpeechRecognition?: new () => SpeechRecognitionLike;
    webkitSpeechRecognition?: new () => SpeechRecognitionLike;
  };
  return w.SpeechRecognition || w.webkitSpeechRecognition || null;
}

function pickRecorderMime(): string {
  if (typeof MediaRecorder === 'undefined') return '';
  for (const cand of ['audio/webm;codecs=opus', 'audio/webm', 'audio/ogg;codecs=opus', 'audio/mp4']) {
    if (MediaRecorder.isTypeSupported(cand)) return cand;
  }
  return '';
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const res = String(reader.result || '');
      const idx = res.indexOf(',');
      resolve(idx >= 0 ? res.slice(idx + 1) : res);
    };
    reader.onerror = () => reject(reader.error || new Error('Could not read audio'));
    reader.readAsDataURL(blob);
  });
}

/**
 * In-box voice control for Studio's Composer and the Floating Cloud HUD:
 * - Tap Mic -> inline live waveform + elapsed timer + Cancel / Done controls right in the prompt box.
 * - Uses Gemini audio transcription when a free Google AI Studio key is connected in Settings > Phone > Voice.
 * - Falls back smoothly to Web Speech API or native OS dictation when no key is configured.
 */
export function DictateButton({ inputRef, className, onTranscript, compact = false, disabled = false }: Props) {
  const barCount = compact ? 6 : 10;
  const [phase, setPhase] = useState<'idle' | 'recording' | 'transcribing'>('idle');
  const [elapsedMs, setElapsedMs] = useState(0);
  const [bars, setBars] = useState<number[]>(() => Array.from({ length: barCount }, () => 0.16));
  const [hint, setHint] = useState('');

  const streamRef = useRef<MediaStream | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const speechRef = useRef<SpeechRecognitionLike | null>(null);
  const speechTextRef = useRef('');
  const rafRef = useRef<number | null>(null);
  const timerRef = useRef<number | null>(null);
  const startedAtRef = useRef(0);
  const hintTimerRef = useRef<number | null>(null);
  const cancelFlagRef = useRef(false);

  const flashHint = useCallback((text: string, ms = 5000) => {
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
      cancelFlagRef.current = true;
      try {
        recorderRef.current?.stop();
      } catch {
        /* ignore */
      }
      try {
        speechRef.current?.abort();
      } catch {
        /* ignore */
      }
      cleanupMedia();
      if (hintTimerRef.current) window.clearTimeout(hintTimerRef.current);
    };
  }, [cleanupMedia]);

  const cancelRecording = useCallback(() => {
    cancelFlagRef.current = true;
    try {
      if (recorderRef.current && recorderRef.current.state !== 'inactive') {
        recorderRef.current.stop();
      }
    } catch {
      /* ignore */
    }
    recorderRef.current = null;
    chunksRef.current = [];
    try {
      speechRef.current?.abort();
    } catch {
      /* ignore */
    }
    speechRef.current = null;
    speechTextRef.current = '';
    cleanupMedia();
    setPhase('idle');
    setElapsedMs(0);
    inputRef.current?.focus();
  }, [cleanupMedia, inputRef]);

  const finishRecording = useCallback(() => {
    if (phase !== 'recording') return;
    cancelFlagRef.current = false;
    if (recorderRef.current && recorderRef.current.state !== 'inactive') {
      setPhase('transcribing');
      try {
        recorderRef.current.stop();
      } catch {
        cleanupMedia();
        setPhase('idle');
      }
      return;
    }
    if (speechRef.current) {
      const spoken = speechTextRef.current.trim();
      try {
        speechRef.current.stop();
      } catch {
        /* ignore */
      }
      speechRef.current = null;
      cleanupMedia();
      setPhase('idle');
      setElapsedMs(0);
      if (spoken && onTranscript) onTranscript(spoken);
      inputRef.current?.focus();
    }
  }, [phase, cleanupMedia, onTranscript, inputRef]);

  useEffect(() => {
    if (phase !== 'recording') return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        cancelRecording();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [phase, cancelRecording]);

  const startWaveform = useCallback(
    (stream: MediaStream) => {
      try {
        const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        const ctx = new AC();
        audioCtxRef.current = ctx;
        const source = ctx.createMediaStreamSource(stream);
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 128;
        analyser.smoothingTimeConstant = 0.72;
        source.connect(analyser);
        const data = new Uint8Array(analyser.fftSize);
        const tick = () => {
          if (!audioCtxRef.current) return;
          analyser.getByteTimeDomainData(data);
          setBars(normalizeMicLevels(data, barCount));
          rafRef.current = requestAnimationFrame(tick);
        };
        rafRef.current = requestAnimationFrame(tick);
      } catch {
        /* waveform is decorative; recording continues without it */
      }
    },
    [barCount],
  );

  const startRecording = async () => {
    if (disabled || phase !== 'idle') return;
    setHint('');

    // Check if Gemini voice transcription is available via Settings > Phone > Voice
    let hasGeminiVoice = false;
    if (window.nimbus?.remoteStatus && window.nimbus?.transcribeVoice) {
      try {
        const st = await window.nimbus.remoteStatus();
        hasGeminiVoice = Boolean(st?.voice?.on);
      } catch {
        hasGeminiVoice = false;
      }
    }

    // Inside Electron, Chromium does not ship Google's proprietary Web Speech API key,
    // so webkitSpeechRecognition always fails with a network/service error.
    // Only use Web Speech API in a regular browser; in Electron use Gemini (when key is set)
    // or native OS dictation (macOS on-device dictation / Windows Win+H hint).
    const isElectron = Boolean(window.nimbus);
    const SpeechCtor = isElectron ? null : getWebSpeechCtor();

    // If neither Gemini voice nor browser Web Speech API is available, use native OS dictation cleanly
    if (!hasGeminiVoice && !SpeechCtor) {
      inputRef.current?.focus();
      if (window.nimbus?.startDictation) {
        try {
          const res = await window.nimbus.startDictation();
          if (res.hint) flashHint(`${res.hint} — or add a free Gemini key in Settings → Phone → Voice`, 7000);
        } catch (err) {
          flashHint((err as Error).message);
        }
      } else {
        flashHint('Add a free Google AI Studio key in Settings → Phone → Voice for voice input.');
      }
      return;
    }

    // Request macOS microphone permission cleanly before getUserMedia
    if (window.nimbus?.askMicPermission) {
      const granted = await window.nimbus.askMicPermission().catch(() => false);
      if (!granted) {
        flashHint('Allow Microphone for Nimbus in System Settings → Privacy & Security.');
        return;
      }
    }

    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 },
      });
    } catch {
      flashHint('Microphone access was denied.');
      return;
    }

    streamRef.current = stream;
    cancelFlagRef.current = false;
    startedAtRef.current = Date.now();
    setElapsedMs(0);
    setPhase('recording');
    startWaveform(stream);
    timerRef.current = window.setInterval(() => {
      setElapsedMs(Date.now() - startedAtRef.current);
    }, 250);

    // Path 1: Gemini transcription via MediaRecorder (works reliably across macOS & Windows and all languages)
    if (hasGeminiVoice && typeof MediaRecorder !== 'undefined' && window.nimbus?.transcribeVoice) {
      const mimeType = pickRecorderMime();
      const recorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
      recorderRef.current = recorder;
      chunksRef.current = [];
      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) chunksRef.current.push(ev.data);
      };
      recorder.onstop = async () => {
        const wasCancelled = cancelFlagRef.current;
        const mime = recorder.mimeType || mimeType || 'audio/webm';
        const blob = new Blob(chunksRef.current, { type: mime });
        chunksRef.current = [];
        recorderRef.current = null;
        cleanupMedia();
        setElapsedMs(0);

        if (wasCancelled || blob.size === 0) {
          setPhase('idle');
          return;
        }
        try {
          const audioBase64 = await blobToBase64(blob);
          const res = await window.nimbus!.transcribeVoice!({ audioBase64, mimeType: mime });
          if (res.ok && res.text) {
            onTranscript?.(res.text);
            requestAnimationFrame(() => inputRef.current?.focus());
          } else {
            flashHint(res.error || 'Could not hear speech. Try again.');
          }
        } catch {
          flashHint('Could not transcribe voice input.');
        } finally {
          setPhase('idle');
        }
      };
      recorder.start(250);
      return;
    }

    // Path 2: Browser Web Speech API fallback when no Gemini key is configured yet
    if (SpeechCtor) {
      const rec = new SpeechCtor();
      rec.continuous = true;
      rec.interimResults = true;
      rec.lang = navigator.language || 'en-US';
      speechRef.current = rec;
      speechTextRef.current = '';
      rec.onresult = (ev) => {
        const parts: string[] = [];
        for (let i = 0; i < ev.results.length; i++) {
          const item = ev.results[i];
          if (item?.[0]?.transcript) parts.push(item[0].transcript);
        }
        speechTextRef.current = parts.join(' ').trim();
      };
      rec.onerror = (ev) => {
        const code = ev?.error || '';
        cleanupMedia();
        speechRef.current = null;
        setPhase('idle');
        setElapsedMs(0);
        if (code === 'network' || code === 'service-not-allowed') {
          // Electron builds without Google Speech keys hit 'network': fall back to macOS dictation cleanly
          if (window.nimbus?.startDictation) {
            inputRef.current?.focus();
            void window.nimbus.startDictation().then((r) => {
              if (r.hint) flashHint('Add a free Gemini key in Settings → Phone → Voice for in-box voice.', 6500);
            });
          } else {
            flashHint('Add a free Gemini key in Settings → Phone → Voice for in-box voice.', 6500);
          }
        } else if (code && code !== 'aborted') {
          flashHint('Voice capture stopped. Try again or add a Gemini key in Settings → Phone → Voice.');
        }
      };
      rec.onend = () => {
        if (cancelFlagRef.current) return;
        const spoken = speechTextRef.current.trim();
        speechRef.current = null;
        cleanupMedia();
        setPhase('idle');
        setElapsedMs(0);
        if (spoken) {
          onTranscript?.(spoken);
          requestAnimationFrame(() => inputRef.current?.focus());
        }
      };
      try {
        rec.start();
      } catch {
        cancelRecording();
        flashHint('Could not start voice capture.');
      }
    }
  };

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
          onClick={finishRecording}
          aria-label="Finish and transcribe"
          title="Insert voice prompt"
          className="flex h-5 w-5 items-center justify-center rounded-full bg-accent text-on-accent hover:opacity-90 transition cursor-pointer"
        >
          <Check className="h-3 w-3 stroke-[2.25]" />
        </button>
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
          // Keep focus inside the prompt textarea/input so macOS native Dictation attaches immediately.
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
          className="absolute -top-9 right-0 z-30 max-w-[340px] rounded-2xl border border-hairline bg-surface px-3 py-1.5 text-[11px] leading-snug text-fg-muted shadow-md"
        >
          {hint}
        </span>
      )}
    </>
  );
}
