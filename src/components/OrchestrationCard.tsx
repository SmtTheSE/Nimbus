import React, { useState } from 'react';
import { ChevronDown, ChevronRight, CheckCircle2, AlertCircle, Loader2, Terminal } from 'lucide-react';
import type { OrchestrationTrace } from '../types';

/**
 * Compact Grok-style "Thought / Execution" accordion.
 * Quiet monochrome pill by default; expands cleanly into tool trace + QC checks.
 */
export const OrchestrationCard: React.FC<{ trace: OrchestrationTrace; live?: boolean }> = ({ trace, live }) => {
  const [expanded, setExpanded] = useState(Boolean(live));
  const qcOk = trace.qc.status === 'verified';
  const qcRunning = trace.qc.status === 'running' || live;

  return (
    <div className="mt-3 space-y-2.5">
      <button
        type="button"
        onClick={() => setExpanded((v) => !v)}
        className="inline-flex items-center gap-2 rounded-full border border-white/[0.09] bg-white/[0.03] hover:bg-white/[0.06] px-3 py-1 text-[12px] text-zinc-400 hover:text-zinc-200 transition"
      >
        {qcRunning ? (
          <Loader2 className="w-3.5 h-3.5 text-white animate-spin" />
        ) : qcOk ? (
          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
        ) : (
          <AlertCircle className="w-3.5 h-3.5 text-amber-400" />
        )}
        <span className="font-medium text-zinc-300">
          {qcRunning
            ? `Orchestrating (${trace.steps.length} tool${trace.steps.length === 1 ? '' : 's'})`
            : `${trace.steps.length} MCP tool${trace.steps.length === 1 ? '' : 's'} · QC ${trace.qc.score}%`}
        </span>
        {trace.qc.durationMs > 0 && (
          <span className="font-mono text-[11px] text-zinc-500">{trace.qc.durationMs}ms</span>
        )}
        {expanded ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
      </button>

      {expanded && (
        <div className="rounded-2xl border border-white/[0.08] bg-[#0a0a0c] p-3 space-y-2">
          {trace.steps.length === 0 ? (
            <div className="text-xs text-zinc-500">Direct reasoning turn via {trace.provider}/{trace.model}.</div>
          ) : (
            trace.steps.map((step) => (
              <div
                key={step.id}
                className="rounded-xl border border-white/[0.06] bg-[#111114] p-2.5 text-xs space-y-1.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <Terminal className="w-3.5 h-3.5 text-zinc-500 shrink-0" />
                    <span className="font-mono text-zinc-100 font-medium truncate">{step.toolName}</span>
                    <span className="text-[11px] text-zinc-500">· {step.agentName}</span>
                  </div>
                  <div className="flex items-center gap-2 font-mono text-[11px] shrink-0">
                    {step.durationMs > 0 && <span className="text-zinc-500">{step.durationMs}ms</span>}
                    <span
                      className={
                        step.status === 'done'
                          ? 'text-emerald-400'
                          : step.status === 'running'
                            ? 'text-zinc-300'
                            : 'text-rose-400'
                      }
                    >
                      {step.status}
                    </span>
                  </div>
                </div>
                {Object.keys(step.args || {}).length > 0 && (
                  <pre className="overflow-x-auto rounded-lg bg-black/60 px-2.5 py-1.5 font-mono text-[11px] text-zinc-400">
                    {JSON.stringify(step.args)}
                  </pre>
                )}
                {step.outputPreview && (
                  <pre className="max-h-40 overflow-auto rounded-lg bg-black/80 px-2.5 py-2 font-mono text-[11px] text-zinc-300">
                    {step.outputPreview}
                  </pre>
                )}
              </div>
            ))
          )}
        </div>
      )}

      {/* Clean full-bleed Screenshot Preview */}
      {trace.screenshots && trace.screenshots.length > 0 && (
        <div className="space-y-1.5">
          {trace.screenshots.map((shot, idx) => (
            <div key={idx} className="overflow-hidden rounded-2xl border border-white/[0.1] bg-black">
              <img
                src={shot.dataUrl}
                alt="Desktop capture"
                className="w-full max-h-80 object-contain bg-black"
              />
              <div className="border-t border-white/[0.07] px-3 py-1.5 font-mono text-[11px] text-zinc-500 truncate">
                {shot.filePath}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
