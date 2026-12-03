import React, { useEffect, useState } from 'react';
import { Check, ChevronDown, ChevronRight, Sparkles, Square } from 'lucide-react';
import type { ChecklistItem, ChecklistStatus, MascotMood, OrchestrationTrace, TraceStep } from '../types';
import type { MascotLook } from '../mascot/looks';
import { CloudMascotAvatar } from './CloudMascotAvatar';

const STATUS_LABEL: Record<ChecklistStatus, string> = {
  pending: 'Waiting',
  in_progress: 'Doing this now',
  completed: 'Done',
  cancelled: 'Dropped',
};

/** Converts raw tool names into warm, human phrases. */
export function humanizeToolAction(toolName: string, running = false): string {
  const raw = (toolName || '').trim();
  const lower = raw.toLowerCase();

  const known: Record<string, [string, string]> = {
    os_screenshot: ['Taking a look at your screen', 'Checked your screen'],
    os_system_info: ['Checking system status', 'Checked system status'],
    os_list_apps: ['Checking open apps', 'Checked open apps'],
    os_open_app: ['Opening app', 'Opened app'],
    os_quit_app: ['Closing app', 'Closed app'],
    os_list_windows: ['Checking open windows', 'Checked open windows'],
    os_window_manage: ['Arranging window', 'Arranged window'],
    os_clipboard_read: ['Reading clipboard', 'Read clipboard'],
    os_clipboard_write: ['Updating clipboard', 'Updated clipboard'],
    os_notify: ['Sending notification', 'Sent notification'],
    os_speak: ['Speaking response', 'Spoke response'],
    os_volume_set: ['Adjusting volume', 'Adjusted volume'],
    os_dark_mode: ['Switching appearance', 'Switched appearance'],
    os_open_url: ['Opening link', 'Opened link'],
    os_browser_active_tab: ['Checking active browser tab', 'Checked browser tab'],
    os_search_files: ['Searching your files', 'Searched files'],
    os_fs_list: ['Browsing folder', 'Browsed folder'],
    os_fs_read: ['Reading file', 'Read file'],
    os_fs_write: ['Writing file', 'Wrote file'],
    os_fs_search: ['Searching inside files', 'Searched files'],
    os_reveal_file: ['Revealing in Finder', 'Revealed file'],
    os_run_automation_script: ['Running automation', 'Ran automation'],
    os_ui_type: ['Typing into app', 'Typed into app'],
    os_shell_exec: ['Running command', 'Ran command'],
    run_command: ['Running command', 'Ran command'],
    search_web: ['Searching the web', 'Searched the web'],
    read_file: ['Reading file', 'Read file'],
    write_file: ['Writing file', 'Wrote file'],
    edit_file: ['Editing file', 'Edited file'],
    invoke_subagent: ['Working on a subtask', 'Completed subtask'],
  };

  if (known[lower]) {
    return running ? known[lower][0] : known[lower][1];
  }
  if (lower.includes('gdoc') || lower.includes('google_doc')) {
    return running ? 'Working in Google Docs' : 'Updated Google Docs';
  }
  if (lower.includes('gsheet') || lower.includes('spreadsheet')) {
    return running ? 'Working in Google Sheets' : 'Updated Google Sheets';
  }
  if (lower.includes('gmail') || lower.includes('email')) {
    return running ? 'Checking Gmail' : 'Checked Gmail';
  }
  if (lower.includes('gcal') || lower.includes('calendar')) {
    return running ? 'Checking Google Calendar' : 'Checked Calendar';
  }
  if (lower.includes('gdrive') || lower.includes('drive')) {
    return running ? 'Checking Google Drive' : 'Checked Google Drive';
  }

  const pretty = raw
    .replace(/^os_/, '')
    .replace(/[_-]+/g, ' ')
    .trim();
  if (!pretty) return running ? 'Working on it' : 'Action completed';
  const titled = pretty.charAt(0).toUpperCase() + pretty.slice(1);
  return running ? `${titled}…` : titled;
}

function formatDuration(ms?: number): string {
  if (!ms || ms < 50) return '';
  if (ms < 1000) return `${Math.round(ms)}ms`;
  const s = ms / 1000;
  return s < 60 ? `${s.toFixed(1)}s` : `${Math.floor(s / 60)}m ${Math.round(s % 60)}s`;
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
 * Live thinking pill:
 * - Shimmering dynamic status text (active checklist item -> running tool -> mascot status -> gentle cycle)
 * - Subtle live elapsed counter so long reasoning never feels frozen
 * - Mini reactive mascot mood optional via caller
 */
export const LiveThinkingStatus: React.FC<{
  trace?: OrchestrationTrace | null;
  statusText?: string;
  mood?: MascotMood;
  startedAt?: number;
  compact?: boolean;
  look?: MascotLook;
  accent?: string;
}> = ({ trace, statusText, mood = 'thinking', startedAt, compact = false, look, accent }) => {
  const [elapsedSec, setElapsedSec] = useState(0);

  useEffect(() => {
    const origin = startedAt || Date.now();
    const tick = () => setElapsedSec(Math.max(0, Math.floor((Date.now() - origin) / 1000)));
    tick();
    const id = window.setInterval(tick, 1000);
    return () => window.clearInterval(id);
  }, [startedAt]);

  const activeChecklist = trace?.checklist?.find((i) => i.status === 'in_progress');
  const runningStep = [...(trace?.steps || [])].reverse().find((s) => s.status === 'running');
  const cleanStatus =
    statusText && !/^ready/i.test(statusText) && statusText !== 'Thinking…' ? statusText : '';

  let label = 'Thinking';
  if (activeChecklist) {
    label = activeChecklist.content;
  } else if (runningStep) {
    label = humanizeToolAction(runningStep.toolName, true);
  } else if (cleanStatus) {
    label = cleanStatus;
  } else if (elapsedSec >= 10) {
    label = 'Putting everything together';
  } else if (elapsedSec >= 4) {
    label = 'Working through the details';
  }

  const elapsedLabel = formatElapsed(elapsedSec);

  return (
    <div className="inline-flex items-center gap-2 min-w-0">
      {!compact && (
        <CloudMascotAvatar
          mood={mood === 'idle' ? 'thinking' : mood}
          size={26}
          look={look}
          accent={accent}
          bare
          className="shrink-0 -my-1 -ml-0.5"
        />
      )}
      <span className="nimbus-shimmer-text text-[13.5px] font-medium truncate leading-snug">{label}</span>
      <ThinkingDots className="shrink-0" />
      {elapsedLabel && (
        <span className="text-[11px] font-mono tabular-nums text-fg-faint shrink-0">{elapsedLabel}</span>
      )}
    </div>
  );
};

/**
 * The job, as a short list. One row is the part happening now.
 * Tool calls stay behind this: a person tracks the job, not the tools.
 */
const JobChecklist: React.FC<{ items: ChecklistItem[]; live?: boolean }> = ({ items, live }) => {
  const done = items.filter((item) => item.status === 'completed').length;
  const pct = items.length > 0 ? Math.round((done / items.length) * 100) : 0;

  return (
    <div className="mt-2.5 rounded-2xl border border-hairline bg-surface px-3.5 py-2.5 shadow-2xs">
      <div className="mb-2 flex items-center justify-between gap-3">
        <div className="flex items-center gap-1.5 text-[11px] font-medium text-fg-muted">
          <Sparkles className="w-3 h-3 text-fg-faint" />
          <span>{live ? 'In progress' : 'Plan'}</span>
        </div>
        <span className="text-[11px] tabular-nums text-fg-faint">
          {done} of {items.length}
        </span>
      </div>

      {/* Subtle sleek progress rail */}
      <div className="mb-2.5 h-1 w-full overflow-hidden rounded-full bg-subtle">
        <div
          className="h-full rounded-full bg-accent transition-all duration-500 ease-out"
          style={{ width: `${Math.max(pct, live && done === 0 ? 12 : 0)}%` }}
        />
      </div>

      <ul className="space-y-1.5" aria-label="Job checklist">
        {items.map((item) => {
          const current = item.status === 'in_progress';
          const dropped = item.status === 'cancelled';
          const finished = item.status === 'completed';
          return (
            <li key={item.id} className="flex items-start gap-2.5 text-[12.5px] leading-snug">
              <span
                className={`mt-[2px] inline-flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded-full border transition-all ${
                  current
                    ? 'border-accent bg-accent-tint'
                    : finished
                      ? 'border-success/40 bg-success text-on-accent'
                      : 'border-hairline bg-transparent'
                }`}
                aria-hidden
              >
                {finished ? (
                  <Check className="w-2.5 h-2.5 stroke-[3]" />
                ) : current ? (
                  <span className="h-1.5 w-1.5 rounded-full bg-accent animate-pulse" />
                ) : null}
              </span>
              <span className="sr-only">{STATUS_LABEL[item.status]}: </span>
              <span
                className={
                  dropped || finished
                    ? 'text-fg-faint'
                    : current
                      ? 'font-medium text-fg'
                      : 'text-fg-muted'
                }
              >
                <span className={dropped ? 'line-through' : undefined}>{item.content}</span>
              </span>
            </li>
          );
        })}
      </ul>
    </div>
  );
};

const StepRow: React.FC<{ step: TraceStep; defaultOpen?: boolean }> = ({ step, defaultOpen = false }) => {
  const [open, setOpen] = useState(defaultOpen);
  const isRunning = step.status === 'running';
  const isDone = step.status === 'done';
  const dur = formatDuration(step.durationMs);
  const hasOutput = Boolean(step.outputPreview);

  return (
    <div className="rounded-xl bg-surface border border-hairline text-xs transition overflow-hidden">
      <button
        type="button"
        disabled={!hasOutput}
        onClick={() => hasOutput && setOpen((v) => !v)}
        aria-expanded={hasOutput ? open : undefined}
        className={`flex w-full items-center justify-between gap-2 px-3 py-2 text-left transition ${
          hasOutput ? 'hover:bg-hover cursor-pointer' : 'cursor-default'
        }`}
      >
        <div className="flex items-center gap-2 min-w-0">
          <span
            className={`inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full ${
              isDone
                ? 'bg-success-tint text-success-text'
                : isRunning
                  ? 'bg-accent-tint text-accent-text'
                  : 'bg-danger-tint text-danger-text'
            }`}
          >
            {isDone ? (
              <Check className="w-3 h-3 stroke-[2.25]" />
            ) : (
              <span className={`h-1.5 w-1.5 rounded-full ${isRunning ? 'bg-accent animate-pulse' : 'bg-danger'}`} />
            )}
          </span>
          <span className="font-medium text-fg truncate">{humanizeToolAction(step.toolName, isRunning)}</span>
        </div>
        <span className="inline-flex items-center gap-1 text-xs tabular-nums text-fg-muted shrink-0">
          <span>{isRunning ? 'Working…' : dur || (isDone ? 'Done' : 'Issue')}</span>
          {hasOutput && (open ? <ChevronDown className="w-3.5 h-3.5 stroke-[1.75]" /> : <ChevronRight className="w-3.5 h-3.5 stroke-[1.75]" />)}
        </span>
      </button>
      {hasOutput && open && (
        <pre className="max-h-36 overflow-auto border-t border-hairline bg-raised px-3 py-2 font-mono text-xs text-fg-muted leading-relaxed whitespace-pre-wrap break-words">
          {step.outputPreview}
        </pre>
      )}
    </div>
  );
};

/**
 * Live & completed activity indicator:
 * - While running (`live`): shows steps live in the reply box, each collapsible, with elapsed time and Stop.
 * - When finished: folds into a "Show steps (n)" toggle.
 * - A long job shows its sleek checklist + progress bar.
 */
export const OrchestrationCard: React.FC<{
  trace: OrchestrationTrace;
  live?: boolean;
  startedAt?: number;
  onStop?: () => void;
}> = ({ trace, live, startedAt, onStop }) => {
  const [expanded, setExpanded] = useState(false);
  const [elapsedSec, setElapsedSec] = useState(0);
  const items = trace.checklist || [];
  const hasSteps = trace.steps.length > 0;
  const hasShots = Boolean(trace.screenshots && trace.screenshots.length > 0);

  useEffect(() => {
    if (!live) return;
    const origin = startedAt || Date.now();
    const tick = () => setElapsedSec(Math.max(0, Math.floor((Date.now() - origin) / 1000)));
    tick();
    const id = window.setInterval(tick, 1000);
    return () => window.clearInterval(id);
  }, [live, startedAt]);

  if (items.length > 0) {
    return (
      <div>
        <JobChecklist items={items} live={live} />
        {hasShots && <ScreenshotList shots={trace.screenshots} />}
      </div>
    );
  }

  if (!live && !hasSteps && !hasShots) return null;

  const totalDur = formatDuration(trace.qc?.durationMs);
  const runningStep = [...trace.steps].reverse().find((s) => s.status === 'running');
  const elapsedLabel = formatElapsed(elapsedSec);
  const showStepsList = live ? hasSteps : expanded && hasSteps;

  return (
    <div className="mt-2.5 space-y-2">
      {live ? (
        <div className="flex items-center justify-between gap-2 rounded-2xl border border-hairline bg-raised px-3 py-2">
          <div className="flex min-w-0 items-center gap-2 text-xs">
            <span className="h-2 w-2 shrink-0 rounded-full bg-accent animate-pulse" />
            <span className="truncate font-medium text-fg">
              {runningStep ? humanizeToolAction(runningStep.toolName, true) : 'Working…'}
            </span>
            {elapsedLabel && (
              <span className="shrink-0 font-mono text-xs tabular-nums text-fg-muted">{elapsedLabel}</span>
            )}
          </div>
          {onStop && (
            <button
              type="button"
              onClick={onStop}
              className="inline-flex shrink-0 items-center gap-1 rounded-full bg-danger-tint px-2.5 py-1 text-xs font-semibold text-danger-text hover:opacity-90 transition cursor-pointer"
            >
              <Square className="h-3 w-3 fill-current" /> Stop
            </button>
          )}
        </div>
      ) : (
        hasSteps && (
          <button
            type="button"
            onClick={() => setExpanded((v) => !v)}
            aria-expanded={expanded}
            className="inline-flex items-center gap-1.5 rounded-full border border-hairline bg-surface hover:bg-hover px-3 py-1 text-xs font-medium text-fg-muted hover:text-fg shadow-2xs transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-tint cursor-pointer"
          >
            <span className="h-1.5 w-1.5 rounded-full bg-success" />
            <span>{expanded ? `Hide steps (${trace.steps.length})` : `Show steps (${trace.steps.length})`}</span>
            {totalDur && <span className="text-fg-muted font-normal tabular-nums">· {totalDur}</span>}
            {expanded ? <ChevronDown className="w-3.5 h-3.5 stroke-[1.75]" /> : <ChevronRight className="w-3.5 h-3.5 stroke-[1.75]" />}
          </button>
        )
      )}

      {showStepsList && (
        <div className="rounded-2xl border border-hairline bg-rail p-2 space-y-1.5 animate-nimbus-msg-in">
          {trace.steps.map((step) => (
            <StepRow key={step.id} step={step} />
          ))}
        </div>
      )}

      {hasShots && <ScreenshotList shots={trace.screenshots} />}
    </div>
  );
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
