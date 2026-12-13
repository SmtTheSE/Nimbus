import React, { useEffect, useId, useRef, useState } from 'react';
import { AlertCircle } from 'lucide-react';
import {
  formatReset,
  formatUsagePercent,
  type PlanUsage,
  type PlanWindow,
  type UsageTone,
} from '../../shared/plan-usage.ts';

export const USAGE_WARN_AT = 0.75;

function windowTone(used: number): UsageTone {
  return used >= 90 ? 'out' : used >= USAGE_WARN_AT * 100 ? 'low' : 'ok';
}

function usageWindows(usage: PlanUsage | null) {
  return (usage?.pools ?? []).flatMap((pool) => pool.windows
    .filter((window) => !window.disabled && window.usedPercent != null && Number.isFinite(window.usedPercent))
    .map((window) => ({
      ...window,
      key: `${pool.id}-${window.id}`,
      label: `${/claude|gpt/i.test(pool.label) && !/chatgpt/i.test(pool.label) ? 'Claude/GPT' : pool.label} · ${window.id === 'weekly' ? 'week' : window.id === 'five_hour' ? '5h' : window.label}`,
    })));
}

function busiestWindow(windows: PlanWindow[]) {
  return windows.reduce<PlanWindow | null>((busiest, window) =>
    !busiest || window.usedPercent! > busiest.usedPercent! ? window : busiest, null);
}

const TONE_TEXT: Record<UsageTone, string> = {
  ok: 'text-success-text',
  low: 'text-warning-text',
  out: 'text-danger-text',
  unknown: 'text-fg-muted',
};

const TONE_BAR: Record<UsageTone, string> = {
  ok: 'bg-success',
  low: 'bg-warning',
  out: 'bg-danger',
  unknown: 'bg-fg-faint',
};

function WindowRow({ window }: { window: PlanWindow }) {
  const tone = windowTone(window.usedPercent!);
  return (
    <div className="space-y-1">
      <div className="flex items-center justify-between gap-2 text-xs">
        <span className="text-fg">{window.label}</span>
        <span className={`tabular-nums ${TONE_TEXT[tone]}`}>{formatUsagePercent(window.usedPercent)}</span>
      </div>
      <div className="h-1 overflow-hidden rounded-full bg-subtle" aria-hidden>
        <div className={`h-full rounded-full ${TONE_BAR[tone]}`} style={{ width: `${Math.max(0, Math.min(100, window.usedPercent!))}%` }} />
      </div>
    </div>
  );
}

export const PlanUsagePanel: React.FC<{
  usage: PlanUsage | null;
  connected: boolean | null;
}> = ({ usage, connected }) => {
  const windows = connected ? usageWindows(usage) : [];
  const busiest = busiestWindow(windows);
  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[13px] font-semibold text-fg">Plan usage</span>
        {usage?.plan && <span className="text-xs text-fg-muted">{usage.plan}</span>}
      </div>
      {connected === null && <p className="text-xs text-fg-muted">Checking your plan…</p>}
      {connected === false && <p className="text-xs text-fg-muted">Not connected</p>}
      {connected && !windows.length && <p className="text-xs text-fg-muted">Usage unavailable</p>}
      {windows.slice(0, 4).map((window) => <WindowRow key={window.key} window={window} />)}
      {busiest && <p className="text-xs text-fg-muted">Resets {formatReset(busiest.resetTime)}</p>}
    </div>
  );
};

export const PlanUsageChip: React.FC<{
  usage: PlanUsage | null;
  connected: boolean | null;
}> = ({ usage, connected }) => {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const panelId = useId();
  const busiest = busiestWindow(usageWindows(usage));
  const used = busiest?.usedPercent ?? 0;
  const tone = windowTone(used);
  const windowLabel = busiest?.id === 'weekly' ? 'weekly' : busiest?.id === 'five_hour' ? '5-hour' : busiest?.label;
  const label = `${formatUsagePercent(used)} of ${windowLabel} limit`;

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [open]);

  if (!connected || !busiest || used < USAGE_WARN_AT * 100) return null;

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        aria-expanded={open}
        aria-haspopup="dialog"
        aria-controls={panelId}
        aria-label={label}
        title={label}
        onClick={() => setOpen((v) => !v)}
        className={`h-9 inline-flex items-center gap-1.5 rounded-full border-[0.8px] ${tone === 'out' ? 'border-danger/40 text-danger-text' : 'border-warning/40 text-warning-text'} bg-transparent px-3 text-[13px] font-medium tabular-nums transition-[background-color,border-color,color] duration-150 hover:bg-hover hover:border-fg-faint focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-canvas cursor-pointer`}
      >
        <AlertCircle size={14} aria-hidden />
        <span>{label}</span>
      </button>
      {open && (
        <div
          id={panelId}
          role="dialog"
          aria-label="Plan usage"
          className="absolute right-0 top-full z-50 mt-2 w-[260px] rounded-xl border border-hairline bg-surface p-3 shadow-2xl"
        >
          <PlanUsagePanel usage={usage} connected={connected} />
        </div>
      )}
    </div>
  );
};
