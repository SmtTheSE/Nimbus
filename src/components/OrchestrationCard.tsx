import React, { useState } from 'react';
import { ChevronDown, ChevronRight, Loader2 } from 'lucide-react';
import type { OrchestrationTrace } from '../types';

/**
 * Human-first activity indicator (GrokBot style):
 * - Completely hidden on plain conversational replies (0 steps) so the chat feels like talking to a person
 * - Shows a subtle, quiet disclosure ("Handled 2 actions") only when OS/MCP steps actually ran
 * - Renders desktop screenshots cleanly inline
 */
export const OrchestrationCard: React.FC<{ trace: OrchestrationTrace; live?: boolean }> = ({ trace, live }) => {
  const [expanded, setExpanded] = useState(false);
  const hasSteps = trace.steps.length > 0;
  const hasShots = Boolean(trace.screenshots && trace.screenshots.length > 0);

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

      {hasShots && (
        <div className="space-y-1.5">
          {trace.screenshots.map((shot, idx) => (
            <div key={idx} className="overflow-hidden rounded-2xl border border-zinc-200 bg-zinc-50">
              <img
                src={shot.dataUrl}
                alt="Desktop capture"
                className="w-full max-h-80 object-contain bg-zinc-100"
              />
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
