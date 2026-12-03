import React, { useState } from 'react';
import { ChevronDown, ChevronRight, Loader2 } from 'lucide-react';
import type { ChecklistItem, ChecklistStatus, OrchestrationTrace } from '../types';

const STATUS_LABEL: Record<ChecklistStatus, string> = {
  pending: 'Waiting',
  in_progress: 'Doing this now',
  completed: 'Done',
  cancelled: 'Dropped',
};

/**
 * The job, as a short list. One row is the part happening now.
 * Tool calls stay behind this: a person tracks the job, not the tools.
 */
const JobChecklist: React.FC<{ items: ChecklistItem[] }> = ({ items }) => {
  const done = items.filter((item) => item.status === 'completed').length;
  return (
    <div className="mt-2.5 rounded-2xl border border-zinc-200/80 bg-white px-3 py-2">
      <div className="mb-1.5 text-[11px] text-zinc-400">{done} of {items.length}</div>
      <ul className="space-y-1" aria-label="Job checklist">
        {items.map((item) => {
          const current = item.status === 'in_progress';
          const dropped = item.status === 'cancelled';
          const finished = item.status === 'completed';
          return (
            <li key={item.id} className="flex items-start gap-2 text-[12.5px] leading-snug">
              <span
                className={`mt-[3px] inline-block h-3 w-3 shrink-0 rounded-[3px] border ${
                  current ? 'border-zinc-900 bg-zinc-900' : finished ? 'border-zinc-400 bg-zinc-400' : 'border-zinc-300 bg-transparent'
                }`}
                aria-hidden
              />
              <span className="sr-only">{STATUS_LABEL[item.status]}: </span>
              <span className={dropped || finished ? 'text-zinc-400' : current ? 'font-medium text-zinc-900' : 'text-zinc-600'}>
                <span className={dropped ? 'line-through' : undefined}>{item.content}</span>
              </span>
            </li>
          );
        })}
      </ul>
    </div>
  );
};

/**
 * Human-first activity indicator:
 * - A long job shows its checklist. Tool steps stay hidden while that list is present.
 * - Hidden on a plain reply (no checklist, no steps) so the chat feels like talking to a person
 * - A quiet "Handled N actions" disclosure only when a run recorded tool steps and no checklist
 * - Renders desktop screenshots inline
 */
export const OrchestrationCard: React.FC<{ trace: OrchestrationTrace; live?: boolean }> = ({ trace, live }) => {
  const [expanded, setExpanded] = useState(false);
  const items = trace.checklist || [];
  const hasSteps = trace.steps.length > 0;
  const hasShots = Boolean(trace.screenshots && trace.screenshots.length > 0);

  if (items.length > 0) {
    return (
      <div>
        <JobChecklist items={items} />
        {hasShots && <ScreenshotList shots={trace.screenshots} />}
      </div>
    );
  }

  if (!live && !hasSteps && !hasShots) return null;

  return (
    <div className="mt-2.5 space-y-2.5">
      {(live || hasSteps) && (
        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          className="inline-flex items-center gap-1.5 text-[11.5px] text-zinc-400 hover:text-zinc-700 transition"
        >
          {live ? (
            <>
              <Loader2 className="w-3 h-3 animate-spin" />
              <span>Working…</span>
            </>
          ) : (
            <>
              <span>
                Handled {trace.steps.length} action{trace.steps.length === 1 ? '' : 's'}
              </span>
              {expanded ? <ChevronDown className="w-3 h-3" /> : <ChevronRight className="w-3 h-3" />}
            </>
          )}
        </button>
      )}

      {expanded && hasSteps && (
        <div className="rounded-2xl border border-zinc-200/80 bg-[#fafafa] p-2.5 space-y-1.5">
          {trace.steps.map((step) => (
            <div key={step.id} className="rounded-xl bg-white border border-zinc-200/70 px-3 py-2 text-xs space-y-1">
              <div className="flex items-center justify-between gap-2">
                <span className="font-medium text-zinc-800 truncate">{step.toolName.replace(/^os_/, '').replace(/_/g, ' ')}</span>
                <span className="text-[11px] text-zinc-400 shrink-0">
                  {step.status === 'done' ? 'Done' : step.status === 'running' ? 'Running' : 'Issue'}
                </span>
              </div>
              {step.outputPreview && (
                <pre className="max-h-28 overflow-auto rounded-lg bg-zinc-50 px-2 py-1.5 font-mono text-[10.5px] text-zinc-600">
                  {step.outputPreview}
                </pre>
              )}
            </div>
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
      <div key={idx} className="overflow-hidden rounded-2xl border border-zinc-200 bg-zinc-50">
        <img src={shot.dataUrl} alt="Desktop capture" className="w-full max-h-80 object-contain bg-zinc-100" />
      </div>
    ))}
  </div>
);
