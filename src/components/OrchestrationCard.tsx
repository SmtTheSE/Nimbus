import React, { useEffect, useState } from 'react';
import type { MascotMood, OrchestrationTrace } from '../types';
import type { MascotLook } from '../mascot/looks';
import { CloudMascotAvatar } from './CloudMascotAvatar';
import { describeToolStep, isBareCloudAck } from '../../shared/humanize-tool';

/** Converts raw tool names (+ optional args) into warm, human phrases. */
export function humanizeToolAction(toolName: string, running = false, args?: Record<string, unknown>): string {
  return describeToolStep(toolName, args, running);
}

function formatElapsed(sec: number): string {
  if (sec < 1) return '';
  if (sec < 60) return `${sec}s`;
  return `${Math.floor(sec / 60)}m ${sec % 60}s`;
}

/** Organic 3-dot wave used in live thinking indicators. */
export const ThinkingDots: React.FC<{ className?: string }> = ({ className = '' }) => (
  <span className={`inline-flex items-center gap-[3px] ${className}`} aria-hidden>
    <span className="h-1.5 w-1.5 rounded-full bg-fg-faint animate-nimbus-dot" style={{ animationDelay: '0ms' }} />
    <span className="h-1.5 w-1.5 rounded-full bg-fg-faint animate-nimbus-dot" style={{ animationDelay: '160ms' }} />
    <span className="h-1.5 w-1.5 rounded-full bg-fg-faint animate-nimbus-dot" style={{ animationDelay: '320ms' }} />
  </span>
);

export type ReplyAvatarState = 'idle' | 'thinking' | 'working' | 'streaming';

/**
 * Unified 36px mascot avatar for both live and finished bot replies:
 * - `thinking`: 6px squash-stretch bob + left/right glancing eyes (with quick blink) + 3 rising accent thought puffs + pulsing blue radial halo
 * - `working` (tool running / active checklist): fast 2px bob + eyes down + 4 accent rain drops (3×9px) + pulsing green radial halo
 * - `streaming`: settles to idle with one quick blink
 * - `idle` (finished reply): newest reply floats gently (-2px, 3s) & blinks periodically; older replies are still; hover bounces (-4px, 250ms) + blinks once; `justFinished` plays a 300ms success pop + warning sparkle
 */
export const ReplyMascotAvatar: React.FC<{
  state?: ReplyAvatarState;
  look?: MascotLook;
  accent?: string;
  alive?: boolean;
  justFinished?: boolean;
}> = ({ state = 'idle', look, accent, alive = false, justFinished = false }) => {
  const isThinking = state === 'thinking';
  const isWorking = state === 'working';
  const isStreaming = state === 'streaming';
  const isLive = state !== 'idle';

  const [hoverBounceKey, setHoverBounceKey] = useState(0);
  const [hoverBlink, setHoverBlink] = useState(false);
  const [showPop, setShowPop] = useState(false);

  useEffect(() => {
    if (!justFinished) return;
    setShowPop(true);
    const t = window.setTimeout(() => setShowPop(false), 620);
    return () => window.clearTimeout(t);
  }, [justFinished]);

  const handleMouseEnter = () => {
    setHoverBounceKey((k) => k + 1);
    setHoverBlink(true);
    window.setTimeout(() => setHoverBlink(false), 160);
  };

  const motionClass = isThinking
    ? 'nimbus-thinking-bob'
    : isWorking
      ? 'nimbus-working-bob'
      : showPop
        ? 'nimbus-reply-pop'
        : state === 'idle' && alive
          ? 'nimbus-reply-float'
          : '';

  return (
    <span
      className={`relative -mt-1 inline-flex w-9 shrink-0 items-start justify-center overflow-visible ${
        isLive ? 'min-h-[48px]' : 'h-9'
      }`}
      data-avatar-state={state}
      data-avatar-alive={alive ? 'true' : undefined}
      data-avatar-pop={showPop ? 'true' : undefined}
      onMouseEnter={handleMouseEnter}
    >
      {/* Pulsing radial-gradient halo (1.4x = 50px): blue while thinking, brand green while a tool runs */}
      <span
        aria-hidden
        className={`pointer-events-none absolute -top-[7px] -left-[7px] h-[50px] w-[50px] rounded-full transition-opacity duration-200 nimbus-reply-halo-pulse ${
          isThinking ? 'opacity-100' : 'opacity-0'
        }`}
        style={{
          background:
            'radial-gradient(circle, color-mix(in srgb, var(--accent) 18%, transparent) 0%, color-mix(in srgb, var(--accent) 9%, transparent) 52%, transparent 72%)',
        }}
      />
      <span
        aria-hidden
        className={`pointer-events-none absolute -top-[7px] -left-[7px] h-[50px] w-[50px] rounded-full transition-opacity duration-200 nimbus-reply-halo-pulse ${
          isWorking ? 'opacity-100' : 'opacity-0'
        }`}
        style={{
          background:
            'radial-gradient(circle, color-mix(in srgb, var(--success) 18%, transparent) 0%, color-mix(in srgb, var(--success) 9%, transparent) 52%, transparent 72%)',
        }}
      />

      {/* Hover bounce wrapper (separate from continuous bob/float so hover triggers cleanly) */}
      <span
        key={hoverBounceKey}
        className={`relative inline-flex ${hoverBounceKey > 0 ? 'nimbus-reply-hover-bounce' : ''}`}
      >
        <span className={`inline-flex transition-transform duration-150 ${motionClass}`}>
          <CloudMascotAvatar
            mood={isWorking ? 'orchestrating' : isThinking ? 'thinking' : 'idle'}
            size={36}
            look={look}
            accent={accent}
            bare
            staticBody
            glance={isThinking}
            eyeOffset={isWorking ? { x: 0, y: 3.4 } : undefined}
            blink={isStreaming || hoverBlink}
            noBlink={state === 'idle' && !alive}
          />
        </span>
      </span>

      {/* 3 rising thought puffs (4, 5, 6px) from top-right while thinking */}
      <span
        aria-hidden
        className={`nimbus-puffs-container pointer-events-none absolute -right-1 top-0.5 transition-opacity duration-150 ${
          isThinking ? 'opacity-100' : 'opacity-0'
        }`}
      >
        <span
          className="nimbus-reply-puff absolute right-0 top-0"
          style={{ width: 4, height: 4, animationDelay: '0s' }}
        />
        <span
          className="nimbus-reply-puff absolute -right-1 -top-0.5"
          style={{ width: 5, height: 5, animationDelay: '0.5s' }}
        />
        <span
          className="nimbus-reply-puff absolute -right-1.5 -top-1"
          style={{ width: 6, height: 6, animationDelay: '1s' }}
        />
      </span>

      {/* 4 rain drops (3×9px) falling 14px below the avatar while working */}
      <span
        aria-hidden
        className={`nimbus-rain-container pointer-events-none absolute left-1/2 top-[32px] -translate-x-1/2 flex items-start gap-[4px] transition-opacity duration-150 ${
          isWorking ? 'opacity-100' : 'opacity-0'
        }`}
      >
        <span className="nimbus-rain-drop" style={{ animationDelay: '0s' }} />
        <span className="nimbus-rain-drop" style={{ animationDelay: '0.2s' }} />
        <span className="nimbus-rain-drop" style={{ animationDelay: '0.4s' }} />
        <span className="nimbus-rain-drop" style={{ animationDelay: '0.6s' }} />
      </span>

      {/* One-shot warning sparkle when a reply finishes */}
      {showPop && (
        <svg
          aria-hidden
          width="13"
          height="13"
          viewBox="0 0 16 16"
          fill="none"
          className="nimbus-reply-pop-sparkle pointer-events-none absolute -right-1.5 -top-1.5"
        >
          <path
            d="M8 1L9.6 6.4L15 8L9.6 9.6L8 15L6.4 9.6L1 8L6.4 6.4L8 1Z"
            fill="var(--warning)"
          />
        </svg>
      )}
    </span>
  );
};

/**
 * Slim live thinking / working text row (placed in the reply text column next to ReplyMascotAvatar):
 * - Thinking & working both use high-contrast shimmer at 14px + elapsed seconds at 12px.
 * - Fades out over 150ms when streaming starts.
 */
export const LiveThinkingStatus: React.FC<{
  trace?: OrchestrationTrace | null;
  statusText?: string;
  mood?: MascotMood;
  startedAt?: number;
  compact?: boolean;
  look?: MascotLook;
  accent?: string;
  visible?: boolean;
}> = ({ trace, statusText, startedAt, visible = true }) => {
  const [elapsedSec, setElapsedSec] = useState(0);
  const [mounted, setMounted] = useState(visible);
  const [shown, setShown] = useState(visible);

  useEffect(() => {
    if (visible) {
      setMounted(true);
      const id = window.requestAnimationFrame(() => setShown(true));
      return () => window.cancelAnimationFrame(id);
    }
    setShown(false);
    const t = window.setTimeout(() => setMounted(false), 150);
    return () => window.clearTimeout(t);
  }, [visible]);

  useEffect(() => {
    const origin = startedAt || Date.now();
    const tick = () => setElapsedSec(Math.max(0, Math.floor((Date.now() - origin) / 1000)));
    tick();
    const id = window.setInterval(tick, 1000);
    return () => window.clearInterval(id);
  }, [startedAt]);

  if (!mounted) return null;

  const activeChecklist = trace?.checklist?.find((i) => i.status === 'in_progress');
  const runningStep = [...(trace?.steps || [])].reverse().find((s) => s.status === 'running');
  const isWorking = Boolean(runningStep || activeChecklist);
  const checklistItems = trace?.checklist || [];
  const doneChecklist = checklistItems.filter((i) => i.status === 'completed').length;
  const doneSteps = (trace?.steps || []).filter((s) => s.status === 'done').length;
  const cleanStatus = statusText && !isBareCloudAck(statusText) ? statusText : '';

  // GrokBot / Lauren Tan style: acknowledge immediately with action-oriented phrasing (never bare "Yippee")
  let label = 'Looking into it';
  if (activeChecklist) {
    label = activeChecklist.content;
  } else if (runningStep) {
    label = runningStep.label || humanizeToolAction(runningStep.toolName, true, runningStep.args);
  } else if (cleanStatus) {
    label = cleanStatus;
  } else if (elapsedSec >= 25) {
    label = 'Still working on this…';
  } else if (elapsedSec >= 10) {
    label = 'Working through the details';
  } else if (elapsedSec >= 3) {
    label = 'Planning the steps';
  }

  const stepBadge =
    checklistItems.length > 0
      ? `${Math.min(doneChecklist + (activeChecklist ? 1 : 0), checklistItems.length)}/${checklistItems.length}`
      : trace && trace.steps.length > 0
        ? `${doneSteps}/${trace.steps.length}`
        : '';

  const elapsedLabel = formatElapsed(elapsedSec);

  return (
    <div
      className={`inline-flex items-center gap-2 min-h-[28px] min-w-0 text-[14px] text-fg-muted transition-opacity duration-150 ${
        shown ? 'opacity-100' : 'opacity-0'
      }`}
      data-thinking-mode={isWorking ? 'working' : 'thinking'}
    >
      <span className="nimbus-shimmer-text text-[14px] font-medium truncate leading-snug">
        {label}
      </span>
      {stepBadge && (
        <span className="rounded-full border border-hairline bg-surface px-1.5 py-px text-[10.5px] font-medium tabular-nums text-fg-muted shrink-0">
          {stepBadge}
        </span>
      )}
      {elapsedLabel && (
        <span className="text-[12px] font-mono tabular-nums text-fg-faint shrink-0">{elapsedLabel}</span>
      )}
    </div>
  );
};

/**
 * Round 26 (Section 40): Progress card chrome (progress bar, 0/1 counter, step rows, "Working…",
 * and "Verified · N steps · Xs >" pill) removed in favor of the animated mascot + quiet stream.
 * Keeps the exported symbol signature intact and still renders desktop capture screenshots if present.
 */
export const OrchestrationCard: React.FC<{
  trace: OrchestrationTrace;
  live?: boolean;
  startedAt?: number;
  compact?: boolean;
  onStop?: () => void;
}> = ({ trace }) => {
  if (!trace.screenshots || trace.screenshots.length === 0) return null;
  return <ScreenshotList shots={trace.screenshots} />;
};

const ScreenshotList: React.FC<{ shots: OrchestrationTrace['screenshots'] }> = ({ shots }) => (
  <div className="mt-2.5 space-y-1.5">
    {shots.map((shot, idx) => (
      <div key={idx} className="overflow-hidden rounded-2xl border-[0.8px] border-hairline bg-raised">
        <img src={shot.dataUrl} alt="Desktop capture" className="w-full max-h-80 object-contain bg-subtle" />
      </div>
    ))}
  </div>
);
