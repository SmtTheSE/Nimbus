import React, { useState } from 'react';
import { ChevronDown, ChevronRight, ShieldCheck, AlertTriangle, Loader2, Cpu, Clock } from 'lucide-react';
import type { OrchestrationTrace } from '../types';

export const OrchestrationCard: React.FC<{ trace: OrchestrationTrace; live?: boolean }> = ({ trace, live }) => {
  const [expanded, setExpanded] = useState(Boolean(live));

  const qcOk = trace.qc.status === 'verified';
  const qcRunning = trace.qc.status === 'running' || live;

  return (
    <div className="mt-2.5 rounded-xl border border-slate-700/60 bg-slate-900/75 overflow-hidden">
      <button
        type="button"
        onClick={() => setExpanded((v) => !v)}
        className="w-full flex items-center justify-between gap-2 px-3 py-2 text-left hover:bg-slate-800/50 transition"
      >
        <div className="flex items-center gap-2 min-w-0">
          {expanded ? <ChevronDown className="w-3.5 h-3.5 text-slate-400" /> : <ChevronRight className="w-3.5 h-3.5 text-slate-400" />}
          <Cpu className="w-3.5 h-3.5 text-sky-400 shrink-0" />
          <span className="text-xs font-medium text-slate-200 truncate">
            Orchestration • {trace.steps.length} MCP call{trace.steps.length === 1 ? '' : 's'}
          </span>
          <span className="hidden sm:inline-flex items-center gap-1 rounded-full bg-slate-800 px-2 py-0.5 text-[10px] font-mono text-slate-400">
            {trace.provider}/{trace.model}
          </span>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {trace.qc.durationMs > 0 && (
            <span className="inline-flex items-center gap-1 text-[10px] text-slate-400 font-mono">
              <Clock className="w-3 h-3" />
              {trace.qc.durationMs}ms
            </span>
          )}
          <span
            className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold ${
              qcRunning
                ? 'bg-sky-500/15 text-sky-300 border border-sky-500/30'
                : qcOk
                  ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30'
                  : 'bg-amber-500/15 text-amber-300 border border-amber-500/30'
            }`}
          >
            {qcRunning ? (
              <Loader2 className="w-3 h-3 animate-spin" />
            ) : qcOk ? (
              <ShieldCheck className="w-3 h-3" />
            ) : (
              <AlertTriangle className="w-3 h-3" />
            )}
            {qcRunning ? 'Running…' : `QC ${trace.qc.score}%`}
          </span>
        </div>
      </button>

      {expanded && (
        <div className="border-t border-slate-800/80 px-3 py-2.5 space-y-2">
          {trace.steps.length === 0 ? (
            <div className="text-xs text-slate-400">Direct reasoning step (no OS/MCP tool calls triggered).</div>
          ) : (
            trace.steps.map((step) => (
              <div
                key={step.id}
                className="rounded-lg border border-slate-800 bg-[#080d18] p-2.5 text-xs space-y-1.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span
                      className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[10px] font-semibold"
                      style={{ backgroundColor: `${step.agentColor}22`, color: step.agentColor }}
                    >
                      {step.agentEmoji} {step.agentName}
                    </span>
                    <code className="font-mono text-sky-300 font-medium">{step.toolName}</code>
                    <span
                      className={`rounded px-1.5 py-0.5 text-[10px] font-medium ${
                        step.risk === 'guarded'
                          ? 'bg-amber-500/15 text-amber-300'
                          : 'bg-slate-800 text-slate-400'
                      }`}
                    >
                      {step.risk}
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5 font-mono text-[10px]">
                    {step.durationMs > 0 && <span className="text-slate-500">{step.durationMs}ms</span>}
                    <span
                      className={
                        step.status === 'done'
                          ? 'text-emerald-400'
                          : step.status === 'running'
                            ? 'text-sky-400'
                            : 'text-rose-400'
                      }
                    >
                      {step.status}
                    </span>
                  </div>
                </div>
                {Object.keys(step.args || {}).length > 0 && (
                  <pre className="overflow-x-auto rounded bg-slate-900/90 px-2 py-1 font-mono text-[11px] text-slate-400">
                    {JSON.stringify(step.args)}
                  </pre>
                )}
                {step.outputPreview && (
                  <pre className="max-h-36 overflow-auto rounded bg-slate-950/90 px-2 py-1.5 font-mono text-[11px] text-slate-300">
                    {step.outputPreview}
                  </pre>
                )}
              </div>
            ))
          )}

          {trace.qc.checks.length > 0 && (
            <div className="flex flex-wrap gap-1.5 pt-1">
              {trace.qc.checks.map((c, i) => (
                <span
                  key={i}
                  className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[10px] ${
                    c.ok ? 'bg-emerald-500/10 text-emerald-300' : 'bg-rose-500/10 text-rose-300'
                  }`}
                >
                  {c.ok ? '✓' : '✕'} {c.label}: {c.detail}
                </span>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Inline Desktop Screenshot Preview */}
      {trace.screenshots && trace.screenshots.length > 0 && (
        <div className="border-t border-slate-800/80 p-2.5 bg-[#060a13] space-y-2">
          {trace.screenshots.map((shot, idx) => (
            <div key={idx} className="space-y-1">
              <img
                src={shot.dataUrl}
                alt="Captured desktop screenshot"
                className="w-full max-h-64 object-contain rounded-lg border border-slate-700/70 bg-black"
              />
              <div className="text-[10px] font-mono text-slate-400 truncate">{shot.filePath}</div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
