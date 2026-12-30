import { ImagePreview } from './ImagePreview';
import React, { useEffect, useState } from 'react';
import { Check, ChevronRight, X } from 'lucide-react';
import type { MascotMood, OrchestrationTrace, TraceStep } from '../types';
import type { MascotLook } from '../mascot/looks';
import { describeToolStep, isBareCloudAck } from '../../shared/humanize-tool';
import { liveProgressLine } from '../../shared/progress-line';
import { Reveal } from './Reveal';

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
}> = ({ trace, statusText, startedAt, compact = false, visible = true, prompt = '' }) => {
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

  // Acknowledge immediately with action-oriented phrasing (never bare filler):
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
      className={`inline-flex max-w-full items-center gap-2 min-h-[28px] min-w-0 text-[14px] text-fg-muted transition-opacity duration-150 motion-reduce:transition-none ${
        shown ? 'opacity-100' : 'opacity-0'
      }`}
      data-thinking-mode={isWorking ? 'working' : 'thinking'}
    >
      <span className={`nimbus-shimmer-text ${compact ? 'text-[12.5px]' : 'text-[14px]'} min-w-0 font-medium truncate leading-snug`}>
        {label}
      </span>
      {stepBadge && (
        <span className="rounded-full border border-hairline bg-surface px-1.5 py-px text-[10.5px] font-medium tabular-nums text-fg-muted shrink-0">
          {stepBadge}
        </span>
      )}
      {elapsedLabel && (
        <span className="min-w-[2.2ch] text-[12px] font-mono tabular-nums text-fg-faint shrink-0">{elapsedLabel}</span>
      )}
    </div>
  );
};

function formatTotalDuration(steps: TraceStep[]): string {
  const totalMs = steps.reduce((sum, s) => sum + (Number.isFinite(s.durationMs) && s.durationMs > 0 ? s.durationMs : 0), 0);
  if (totalMs <= 0) return '';
  if (totalMs < 1000) return '<1s';
  const sec = Math.round(totalMs / 1000);
  if (sec < 60) return `${sec}s`;
  const m = Math.floor(sec / 60);
  const rem = sec % 60;
  return rem ? `${m}m ${rem}s` : `${m}m`;
}

function plainFailureReason(step: TraceStep): string {
  const raw = (step.outputPreview || '').replace(/\s+/g, ' ').trim();
  if (raw) {
    const firstLine = raw.split(/\r?\n/)[0].trim();
    return firstLine.length > 90 ? `${firstLine.slice(0, 89)}…` : firstLine;
  }
  return step.status === 'denied' ? 'Not approved' : 'Could not finish this step';
}

/**
 * Section 62A item 2: Quiet "N steps · Xs ›" chip under finished assistant replies
 * that have trace.steps. Collapsed by default; expands to plain-word steps with ✓ / ✕ + reason.
 * Never rendered when a reply has no steps.
 */
export const FinishedStepsChip: React.FC<{ trace?: OrchestrationTrace | null }> = ({ trace }) => {
  const [open, setOpen] = useState(false);
  const steps = trace?.steps || [];
  if (steps.length === 0) return null;

  const duration = formatTotalDuration(steps);
  const countLabel = steps.length === 1 ? '1 step' : `${steps.length} steps`;
  const chipLabel = duration ? `${countLabel} · ${duration}` : countLabel;

  return (
    <div className="mt-1.5" data-what-it-did="true">
      <button
        type="button"
        aria-expanded={open}
        data-what-it-did-chip="true"
        onClick={() => setOpen((v) => !v)}
        className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[12px] font-medium text-fg-muted transition hover:bg-hover hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent cursor-pointer"
      >
        <span>{chipLabel}</span>
        <ChevronRight
          aria-hidden
          className={`h-3 w-3 shrink-0 transition-transform duration-150 motion-reduce:transition-none ${open ? 'rotate-90' : ''}`}
        />
      </button>
      <Reveal open={open}>
        <ul
          data-what-it-did-list="true"
          aria-label="Steps taken"
          className="mt-1.5 space-y-1 rounded-xl border border-hairline bg-surface px-3 py-2 text-[12.5px] leading-snug text-fg"
        >
          {steps.map((step, idx) => {
            const failed = step.status === 'error' || step.status === 'denied';
            const text = step.label?.trim() || humanizeToolAction(step.toolName, false, step.args);
            const reason = failed ? plainFailureReason(step) : '';
            return (
              <li key={step.id || idx} className="flex items-start gap-2">
                {failed ? (
                  <X aria-label="Failed" className="mt-0.5 h-3.5 w-3.5 shrink-0 stroke-[2.25] text-danger-text" />
                ) : (
                  <Check aria-label="Done" className="mt-0.5 h-3.5 w-3.5 shrink-0 stroke-[2.25] text-success-text" />
                )}
                <div className="min-w-0 flex-1">
                  <span className={failed ? 'text-fg' : 'text-fg-muted'}>{text}</span>
                  {reason && (
                    <span className="mt-0.5 block text-[11.5px] text-danger-text">
                      {reason}
                    </span>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      </Reveal>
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
        <ImagePreview path={shot.filePath} name="Screenshot" fallback={null} />
      </div>
    ))}
  </div>
);
