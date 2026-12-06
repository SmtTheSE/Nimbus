import React, { useEffect, useState } from 'react';
import type { MascotMood, OrchestrationTrace } from '../types';
import type { MascotLook } from '../mascot/looks';
import { describeToolStep, isBareCloudAck } from '../../shared/humanize-tool';
import { liveProgressLine } from '../../shared/progress-line';

/** Placeholder words the backend sends when it has nothing specific: the live line replaces them. */
const GENERIC_STATUS = /^(thinking|working|working on it|working on the next step|looking into it|on it|busy)[.…]*$/i;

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

/**
 * Slim live thinking / working text row:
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
  /** The request this run answers: the line follows it before the first step. */
  prompt?: string;
}> = ({ trace, statusText, startedAt, visible = true, prompt = '' }) => {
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
  // What it is really doing: milestone, running step, a real status (approval, question), the step just
  // finished, then the request itself. Generic words are only the last resort, with no request to go on.
  const realStatus = cleanStatus && !GENERIC_STATUS.test(cleanStatus) ? cleanStatus : '';
  let label: string;
  if (activeChecklist || runningStep || !realStatus) {
    label = liveProgressLine({ checklist: trace?.checklist, steps: trace?.steps, prompt });
    if (label === 'Getting started' && !trace?.steps?.length) label = elapsedSec >= 25 ? 'Still working on this…' : elapsedSec >= 10 ? 'Working through the details' : elapsedSec >= 3 ? 'Planning the steps' : 'Looking into it';
  } else {
    label = realStatus;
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
