import React, { useState } from 'react';
import { Play, Trash2, FlaskConical, ChevronDown, ChevronRight } from 'lucide-react';
import type { Routine, RoutineRun, RoutineRunStatus } from '../types';

const STATUS: Record<RoutineRunStatus, { label: string; cls: string }> = {
  running: { label: 'Running', cls: 'bg-sky-100 text-sky-700' },
  succeeded: { label: 'Done', cls: 'bg-emerald-100 text-emerald-700' },
  quiet: { label: 'Nothing new', cls: 'bg-zinc-100 text-zinc-600' },
  needs_approval: { label: 'Needs your OK', cls: 'bg-amber-100 text-amber-800' },
  failed: { label: 'Failed', cls: 'bg-rose-100 text-rose-700' },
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
    <div className="flex flex-col gap-0.5 border-t border-zinc-100 pt-1 first:border-t-0 first:pt-0">
      <div className="flex items-center gap-1.5 text-[10.5px] text-zinc-500">
        <StatusBadge status={run.status} />
        <span>{when(run.startedAt)}</span>
        {run.source === 'test' && <span className="text-zinc-400">· test</span>}
        {run.tokens > 0 && <span className="text-zinc-400">· {run.tokens.toLocaleString()} tokens</span>}
      </div>
      {run.reason && <div className="text-[10.5px] leading-snug text-zinc-600">{run.reason}</div>}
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
  const history = r.history || [];
  const schedule = r.dailyAt ? `Daily at ${r.dailyAt}` : r.intervalMinutes > 0 ? `Every ${r.intervalMinutes}m` : 'Manual';

  return (
    <div className="space-y-1.5 rounded-xl border border-zinc-200/80 bg-zinc-50 p-2.5">
      <div className="flex items-center justify-between gap-2">
        <span className="truncate text-xs font-semibold text-zinc-900">{r.name}</span>
        <div className="flex shrink-0 items-center gap-1">
          <button type="button" onClick={() => onTest(r.id)} title="Test run (does not count toward auto-pause)" className="rounded p-1 text-zinc-700 hover:bg-zinc-200">
            <FlaskConical className="h-3 w-3" />
          </button>
          <button type="button" onClick={() => onRun(r.id)} title="Run now" className="rounded p-1 text-zinc-700 hover:bg-zinc-200">
            <Play className="h-3 w-3" />
          </button>
          <button type="button" onClick={() => onRemove(r.id)} title="Delete routine" className="rounded p-1 text-zinc-400 hover:bg-rose-50 hover:text-rose-600">
            <Trash2 className="h-3 w-3" />
          </button>
          <input
            type="checkbox"
            checked={r.enabled && !r.pausedReason}
            onChange={(e) => onToggle(r.id, e.target.checked)}
            title={r.pausedReason ? 'Resume' : 'Run on schedule'}
            className="cursor-pointer accent-zinc-950"
          />
        </div>
      </div>
      <div className="truncate font-mono text-[11px] text-zinc-500">{r.skill ? `skill: ${r.skill}` : r.prompt}</div>
      <div className="flex items-center gap-1.5 text-[10px] text-zinc-400">
        <span>{schedule}</span>
        <span>· {r.runCount} runs</span>
        {r.lastRunAt && <span>· last {when(r.lastRunAt)}</span>}
        <StatusBadge status={r.lastStatus} />
      </div>
      {r.pausedReason && (
        <div className="flex items-start justify-between gap-2 rounded-lg bg-amber-50 px-2 py-1.5 text-[10.5px] leading-snug text-amber-800">
          <span>{r.pausedReason}</span>
          <button type="button" onClick={() => onToggle(r.id, true)} className="shrink-0 font-semibold underline">
            Resume
          </button>
        </div>
      )}
      {history.length > 0 && (
        <div>
          <button type="button" onClick={() => setOpen(!open)} className="flex items-center gap-0.5 text-[10.5px] text-zinc-500 hover:text-zinc-800">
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
