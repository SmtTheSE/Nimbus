import React, { useEffect, useState } from 'react';
import { Check, ChevronDown, ChevronRight, ShieldCheck, Square } from 'lucide-react';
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
  const cleanStatus =
    statusText && !/^ready/i.test(statusText) && statusText !== 'Thinking…' && statusText !== 'Thinking'
      ? statusText
      : '';

  // GrokBot / Lauren Tan style: acknowledge immediately with action-oriented phrasing (never vague filler)
  let label = 'Looking into it';
  if (activeChecklist) {
    label = activeChecklist.content;
  } else if (runningStep) {
    label = humanizeToolAction(runningStep.toolName, true);
  } else if (cleanStatus) {
    label = cleanStatus;
  } else if (elapsedSec >= 8) {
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
 * The job, as a short list of milestones (GrokBot / Lauren Tan execution loop).
 * One row is active ("doing now"), completed rows show checks, upcoming rows stay muted.
 */
const JobChecklist: React.FC<{ items: ChecklistItem[]; live?: boolean; compact?: boolean }> = ({
  items,
  live,
  compact = false,
}) => {
  const done = items.filter((item) => item.status === 'completed').length;
  const active = items.find((item) => item.status === 'in_progress');
  const pct = items.length > 0 ? Math.round((done / items.length) * 100) : 0;

  return (
    <div className={`${compact ? 'mt-1.5 rounded-xl px-2.5 py-2' : 'mt-2 rounded-2xl px-3.5 py-2.5'} border border-hairline bg-surface shadow-2xs`}>
      <div className="mb-1.5 flex items-center justify-between gap-3">
        <div className="flex items-center gap-1.5 text-[11px] font-medium text-fg-muted min-w-0">
          <span
            className={`h-1.5 w-1.5 shrink-0 rounded-full ${
              live ? 'bg-accent animate-pulse' : 'bg-success'
            }`}
          />
          <span className="truncate">
            {live ? (active ? 'Doing now' : 'In progress') : 'Completed steps'}
          </span>
        </div>
        <span className="text-[11px] font-medium tabular-nums text-fg-faint shrink-0">
          {done} of {items.length}
        </span>
      </div>

      {/* Sleek determinate progress rail */}
      <div className="mb-2 h-1 w-full overflow-hidden rounded-full bg-subtle">
        <div
          className={`h-full rounded-full transition-all duration-500 ease-out ${
            !live && done === items.length ? 'bg-success' : 'bg-accent'
          }`}
          style={{ width: `${Math.max(pct, live && done === 0 ? 14 : 0)}%` }}
        />
      </div>

      <ul className={compact ? 'space-y-1' : 'space-y-1.5'} aria-label="Job checklist">
        {items.map((item) => {
          const current = item.status === 'in_progress';
          const dropped = item.status === 'cancelled';
          const finished = item.status === 'completed';
          return (
            <li
              key={item.id}
              className={`flex items-start gap-2 ${compact ? 'text-[11.5px]' : 'text-[12.5px]'} leading-snug`}
            >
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
 * GrokBot / Lauren Tan live & completed activity indicator:
 * - While running (`live`): shows the live "doing steps" feed right in the stream (checklist milestones
 *   or humanized active tool steps with expandable verification artifacts) so the user always knows
 *   what the bot is doing without needing to click to reveal it; collapsible on demand.
 * - When finished: auto-folds cleanly into a single crisp verified summary pill, expandable on click.
 */
export const OrchestrationCard: React.FC<{
  trace: OrchestrationTrace;
  live?: boolean;
  startedAt?: number;
  compact?: boolean;
  onStop?: () => void;
}> = ({ trace, live, compact = false, onStop }) => {
  const [liveCollapsed, setLiveCollapsed] = useState(false);
  const [showAllLiveSteps, setShowAllLiveSteps] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const items = trace.checklist || [];
  const hasSteps = trace.steps.length > 0;
  const hasShots = Boolean(trace.screenshots && trace.screenshots.length > 0);
  const verified = trace.qc?.status === 'verified' || (items.length > 0 && items.every((i) => i.status === 'completed' || i.status === 'cancelled'));

  if (live) {
    const count = items.length > 0 ? items.length : trace.steps.length;
    if (count === 0 && !hasShots) return null;

    if (items.length > 0) {
      return (
        <div className="mt-1 space-y-1.5">
          {!liveCollapsed ? (
            <JobChecklist items={items} live compact={compact} />
          ) : null}
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setLiveCollapsed((v) => !v)}
              aria-expanded={!liveCollapsed}
              className="inline-flex items-center gap-1 rounded text-[11px] font-medium text-fg-muted hover:text-fg transition cursor-pointer"
            >
              {liveCollapsed ? <ChevronRight className="w-3 h-3 stroke-[1.75]" /> : <ChevronDown className="w-3 h-3 stroke-[1.75]" />}
              <span>{liveCollapsed ? `Show steps (${items.length})` : 'Hide steps'}</span>
            </button>
            {onStop && (
              <button
                type="button"
                onClick={onStop}
                className="inline-flex items-center gap-1 rounded-full border border-hairline bg-surface hover:bg-hover px-2 py-0.5 text-[11px] font-medium text-fg-muted hover:text-fg transition cursor-pointer"
              >
                <Square className="w-2.5 h-2.5 fill-current" />
                <span>Stop</span>
              </button>
            )}
          </div>
          {hasShots && <ScreenshotList shots={trace.screenshots} />}
        </div>
      );
    }

    const doneCount = trace.steps.filter((s) => s.status === 'done').length;
    const activeStep = [...trace.steps].reverse().find((s) => s.status === 'running');
    const maxVisible = compact ? 3 : 4;
    const hiddenCount = !showAllLiveSteps && trace.steps.length > maxVisible ? trace.steps.length - maxVisible : 0;
    const visibleSteps = hiddenCount > 0 ? trace.steps.slice(-maxVisible) : trace.steps;
    const pct = trace.steps.length > 0 ? Math.min(95, Math.max(18, Math.round((doneCount / trace.steps.length) * 100))) : 20;

    return (
      <div className="mt-1.5 space-y-1.5">
        <div className={`${compact ? 'rounded-xl p-2' : 'rounded-2xl p-2.5'} border border-hairline bg-rail/80 space-y-2 animate-nimbus-msg-in`}>
          <div className="flex items-center justify-between gap-2 px-1">
            <button
              type="button"
              onClick={() => setLiveCollapsed((v) => !v)}
              aria-expanded={!liveCollapsed}
              className="inline-flex items-center gap-1.5 min-w-0 text-left text-[11px] font-medium text-fg-muted hover:text-fg transition cursor-pointer"
            >
              <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-accent animate-pulse" />
              <span className="truncate">
                {activeStep ? humanizeToolAction(activeStep.toolName, true) : 'Doing steps'}
              </span>
              <span className="text-fg-faint tabular-nums shrink-0">
                · {doneCount}/{trace.steps.length}
              </span>
              {liveCollapsed ? <ChevronRight className="w-3 h-3 shrink-0 stroke-[1.75]" /> : <ChevronDown className="w-3 h-3 shrink-0 stroke-[1.75]" />}
            </button>
            {onStop && (
              <button
                type="button"
                onClick={onStop}
                className="inline-flex shrink-0 items-center gap-1 rounded-full border border-hairline bg-surface hover:bg-hover px-2 py-0.5 text-[10.5px] font-medium text-fg-muted hover:text-fg transition cursor-pointer"
              >
                <Square className="w-2.5 h-2.5 fill-current" />
                <span>Stop</span>
              </button>
            )}
          </div>

          {/* Slim live progress bar */}
          <div className="h-1 w-full overflow-hidden rounded-full bg-subtle">
            <div
              className="h-full rounded-full bg-accent transition-all duration-300 ease-out"
              style={{ width: `${pct}%` }}
            />
          </div>

          {!liveCollapsed && (
            <div className="space-y-1">
              {hiddenCount > 0 && (
                <button
                  type="button"
                  onClick={() => setShowAllLiveSteps(true)}
                  className="px-2 py-0.5 text-[11px] font-medium text-fg-faint hover:text-fg transition cursor-pointer"
                >
                  Show {hiddenCount} earlier {hiddenCount === 1 ? 'step' : 'steps'}
                </button>
              )}
              {visibleSteps.map((step) => (
                <StepRow key={step.id} step={step} />
              ))}
            </div>
          )}
        </div>
        {hasShots && <ScreenshotList shots={trace.screenshots} />}
      </div>
    );
  }

  if (items.length > 0) {
    return (
      <div>
        <JobChecklist items={items} compact={compact} />
        {hasShots && <ScreenshotList shots={trace.screenshots} />}
      </div>
    );
  }

  if (!hasSteps && !hasShots) return null;

  const totalDur = formatDuration(trace.qc?.durationMs);
  const showStepsList = expanded && hasSteps;

  return (
    <div className="mt-2.5 space-y-2">
      {hasSteps && (
        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          aria-expanded={expanded}
          className="inline-flex items-center gap-1.5 rounded-full border border-hairline bg-surface hover:bg-hover px-3 py-1 text-xs font-medium text-fg-muted hover:text-fg shadow-2xs transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-tint cursor-pointer"
        >
          {verified ? (
            <ShieldCheck className="w-3.5 h-3.5 text-success-text stroke-[2]" />
          ) : (
            <span className="h-1.5 w-1.5 rounded-full bg-success" />
          )}
          <span>
            {expanded
              ? `Hide steps (${trace.steps.length})`
              : `${verified ? 'Verified · ' : ''}${trace.steps.length} ${trace.steps.length === 1 ? 'step' : 'steps'}`}
          </span>
          {totalDur && <span className="text-fg-muted font-normal tabular-nums">· {totalDur}</span>}
          {expanded ? <ChevronDown className="w-3.5 h-3.5 stroke-[1.75]" /> : <ChevronRight className="w-3.5 h-3.5 stroke-[1.75]" />}
        </button>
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
