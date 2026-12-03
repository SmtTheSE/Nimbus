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
    <div className="mt-2.5 rounded-2xl border-[0.8px] border-hairline bg-canvas px-3 py-2">
      <div className="mb-1.5 text-[11px] text-fg-muted">{done} of {items.length}</div>
      <ul className="space-y-1" aria-label="Job checklist">
        {items.map((item) => {
          const current = item.status === 'in_progress';
          const dropped = item.status === 'cancelled';
          const finished = item.status === 'completed';
          return (
            <li key={item.id} className="flex items-start gap-2 text-[12.5px] leading-snug">
              <span
                className={`mt-[3px] inline-block h-3 w-3 shrink-0 rounded-[3px] border ${
                  current ? 'border-accent bg-accent animate-pulse' : finished ? 'border-success bg-success' : dropped ? 'border-fg-faint bg-transparent' : 'border-fg-faint bg-transparent'
                }`}
                aria-hidden
              />
              <span className="sr-only">{STATUS_LABEL[item.status]}: </span>
              <span className={dropped || finished ? 'text-fg-muted' : current ? 'font-medium text-fg' : 'text-fg'}>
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
          className="inline-flex items-center gap-1.5 text-[11.5px] text-fg-muted hover:text-fg transition"
        >
          {live ? (
            <>
              <Loader2 className="w-3 h-3 animate-spin text-accent" />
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
        <div className="rounded-2xl border-[0.8px] border-hairline bg-canvas p-2.5 space-y-1.5">
          {trace.steps.map((step) => (
            <div key={step.id} className="rounded-xl bg-raised border-[0.8px] border-hairline px-3 py-2 text-xs space-y-1">
              <div className="flex items-center justify-between gap-2">
                <span className="font-medium text-fg truncate">{step.toolName.replace(/^os_/, '').replace(/_/g, ' ')}</span>
                <span
                  className={`text-[11px] font-medium shrink-0 ${
                    step.status === 'done' ? 'text-success-text' : step.status === 'running' ? 'text-accent-text' : 'text-danger-text'
                  }`}
                >
                  {step.status === 'done' ? 'Done' : step.status === 'running' ? 'Running' : 'Issue'}
                </span>
              </div>
              {step.outputPreview && (
                <pre className="max-h-28 overflow-auto rounded-lg bg-subtle px-2 py-1.5 font-mono text-[10.5px] text-fg-muted">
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
      <div key={idx} className="overflow-hidden rounded-2xl border-[0.8px] border-hairline bg-raised">
        <img src={shot.dataUrl} alt="Desktop capture" className="w-full max-h-80 object-contain bg-subtle" />
      </div>
    ))}
  </div>
);
