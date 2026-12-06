import React, { useState } from 'react';
import { Play, Trash2, FlaskConical, ChevronDown, ChevronRight, Copy, Check } from 'lucide-react';
import type { Routine, RoutineRun, RoutineRunStatus } from '../types';
import { describeSchedule } from '../../shared/schedule.ts';

const STATUS: Record<RoutineRunStatus, { label: string; cls: string }> = {
  running: { label: 'Running', cls: 'bg-accent-tint text-accent-text' },
  succeeded: { label: 'Done', cls: 'bg-success-tint text-success-text' },
  quiet: { label: 'Nothing new', cls: 'bg-subtle text-fg-muted' },
  needs_approval: { label: 'Needs your OK', cls: 'bg-warning-tint text-warning-text' },
  failed: { label: 'Failed', cls: 'bg-danger-tint text-danger-text' },
};

const when = (iso: string | null) => {
  if (!iso) return '';
  const d = new Date(iso);
  const sameDay = d.toDateString() === new Date().toDateString();
  return sameDay ? d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : d.toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
};

function StatusBadge({ status }: { status: RoutineRunStatus | string | null }) {
  const s = STATUS[status as RoutineRunStatus];
  if (!s) return null;
  return <span className={`rounded-full px-1.5 py-0.5 text-[10px] font-medium ${s.cls}`}>{s.label}</span>;
}

function RunRow({ run }: { run: RoutineRun }) {
  return (
    <div className="flex flex-col gap-0.5 border-t border-hairline pt-1 first:border-t-0 first:pt-0">
      <div className="flex items-center gap-1.5 text-[10.5px] text-fg-muted">
        <StatusBadge status={run.status} />
        <span>{when(run.startedAt)}</span>
        {run.source === 'test' && <span className="text-fg-faint">· test</span>}
        {run.tokens > 0 && <span className="text-fg-faint">· {run.tokens.toLocaleString()} tokens</span>}
      </div>
      {run.reason && <div className="text-[10.5px] leading-snug text-fg-muted">{run.reason}</div>}
    </div>
  );
}

interface Props {
  routine: Routine;
  onRun: (id: string) => void;
  onTest: (id: string) => void;
  onToggle: (id: string, enabled: boolean) => void;
  onRemove: (id: string) => void;
}

/** One routine: schedule, latest outcome, why it paused, and its run history. */
export function RoutineCard({ routine: r, onRun, onTest, onToggle, onRemove }: Props) {
  const [open, setOpen] = useState(false);
  const [copiedHook, setCopiedHook] = useState(false);
  const history = r.history || [];
  const schedule = describeSchedule(r.schedule);
  const webhookPath = r.schedule.kind === 'webhook' ? `/api/webhooks/${r.id}` : null;

  return (
    <div className="space-y-2 rounded-2xl border border-hairline bg-raised p-3">
      <div className="flex items-center justify-between gap-2">
        <span className="truncate text-xs font-semibold text-fg">{r.name}</span>
        <div className="flex shrink-0 items-center gap-1">
          <button
            type="button"
            onClick={() => onTest(r.id)}
            title="Test run (does not count toward auto-pause)"
            className="rounded-full p-1.5 text-fg-muted transition hover:bg-hover hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-tint cursor-pointer"
          >
            <FlaskConical className="h-3 w-3" />
          </button>
          <button
            type="button"
            onClick={() => onRun(r.id)}
            title="Run now"
            className="rounded-full p-1.5 text-fg-muted transition hover:bg-hover hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-tint cursor-pointer"
          >
            <Play className="h-3 w-3" />
          </button>
          <button
            type="button"
            onClick={() => onRemove(r.id)}
            title="Delete routine"
            className="rounded-full p-1.5 text-fg-faint transition hover:bg-danger-tint hover:text-danger-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-tint cursor-pointer"
          >
            <Trash2 className="h-3 w-3" />
          </button>
          <input
            type="checkbox"
            checked={r.enabled && !r.pausedReason}
            onChange={(e) => onToggle(r.id, e.target.checked)}
            title={r.pausedReason ? 'Resume' : 'Run on schedule'}
            className="cursor-pointer accent-accent"
          />
        </div>
      </div>
      <div className="truncate font-mono text-[11px] text-fg-muted">{r.skill ? `skill: ${r.skill}` : r.prompt}</div>
      <div className="flex items-center gap-1.5 text-[10px] text-fg-faint">
        <span>{schedule}</span>
        {r.schedule.kind === 'once' && !r.enabled && r.lastRunAt && <span className="font-semibold text-success-text">· done</span>}
        <span>· {r.runCount} runs</span>
        {r.lastRunAt && <span>· last {when(r.lastRunAt)}</span>}
        <StatusBadge status={r.lastStatus} />
      </div>
      {webhookPath && (
        <div className="flex items-center justify-between gap-2 rounded-lg border border-hairline bg-surface px-2 py-1 text-[10.5px] text-fg-muted">
          <span className="truncate font-mono" title={`POST ${webhookPath}`}>POST {webhookPath}</span>
          <button
            type="button"
            onClick={() => {
              navigator.clipboard?.writeText(webhookPath).catch(() => {});
              setCopiedHook(true);
              setTimeout(() => setCopiedHook(false), 1800);
            }}
            title="Copy webhook path"
            className="flex shrink-0 items-center gap-1 rounded-full px-1.5 py-0.5 text-[10px] font-medium text-fg hover:bg-hover cursor-pointer"
          >
            {copiedHook ? <Check className="h-2.5 w-2.5 text-success-text" /> : <Copy className="h-2.5 w-2.5" />}
            {copiedHook ? 'Copied' : 'Copy'}
          </button>
        </div>
      )}
      {r.schedule.kind === 'page' && (
        <div className="flex items-center gap-1.5 truncate text-[10.5px] text-fg-muted">
          <a
            href={r.schedule.url}
            onClick={(e) => {
              e.preventDefault();
              if (r.schedule.kind === 'page') void window.nimbus?.openExternal(r.schedule.url);
            }}
            className="truncate font-mono underline decoration-hairline hover:text-fg"
            title={r.schedule.url}
          >
            {r.schedule.url.replace(/^https?:\/\//, '')}
          </a>
          {r.pageWatch?.lastCheckAt ? (
            <span className="shrink-0 text-fg-faint">
              {r.pageWatch.snapshot?.amount != null && `· price ${r.pageWatch.snapshot.amount.toLocaleString()} `}· read {when(r.pageWatch.lastCheckAt)}
            </span>
          ) : (
            <span className="shrink-0 text-fg-faint">· not read yet</span>
          )}
        </div>
      )}
      {r.schedule.kind === 'page' && r.pageWatch?.lastError && !r.pausedReason && (
        <div className="text-[10.5px] text-warning-text">Last read failed ({r.pageWatch.failures} in a row): {r.pageWatch.lastError} Trying again later.</div>
      )}
      {r.pausedReason && (
        <div className="flex items-start justify-between gap-2 rounded-lg bg-warning-tint px-2 py-1.5 text-[10.5px] leading-snug text-warning-text">
          <span>{r.pausedReason}</span>
          <button type="button" onClick={() => onToggle(r.id, true)} className="shrink-0 font-semibold underline">
            Resume
          </button>
        </div>
      )}
      {history.length > 0 && (
        <div>
          <button type="button" onClick={() => setOpen(!open)} className="flex items-center gap-0.5 text-[10.5px] text-fg-muted hover:text-fg">
            {open ? <ChevronDown className="h-3 w-3" /> : <ChevronRight className="h-3 w-3" />}
            Run history
          </button>
          {open && (
            <div className="mt-1 space-y-1">
              {history.slice(0, 8).map((run) => (
                <RunRow key={run.id} run={run} />
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
