import React, { useEffect, useId, useRef, useState } from 'react';
import {
  formatReset,
  formatUsagePercent,
  usageTone,
  type PlanUsage,
  type PlanWindow,
  type UsageTone,
} from '../../shared/plan-usage.ts';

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
  const tone = usageTone(window.remainingPercent);
  const used = formatUsagePercent(window.usedPercent);
  const left = formatUsagePercent(window.remainingPercent);
  const reset = formatReset(window.resetTime);
  return (
    <div className="space-y-1">
      <div className="flex items-baseline justify-between gap-2">
        <span className="text-xs font-medium text-fg">{window.label}</span>
        {window.disabled ? (
          <span className="text-[11px] text-fg-muted">Paused</span>
        ) : (
          <span className={`text-[11px] tabular-nums ${TONE_TEXT[tone]}`}>{used} used</span>
        )}
      </div>
      {window.usedPercent != null && (
        <div className="h-1.5 overflow-hidden rounded-full bg-subtle" aria-hidden>
          <div
            className={`h-full rounded-full ${TONE_BAR[tone]}`}
            style={{ width: `${Math.max(0, Math.min(100, window.usedPercent))}%` }}
          />
        </div>
      )}
      <p className="text-[11px] text-fg-muted">
        {window.disabled ? 'Not counting right now' : `${left} left · resets ${reset}`}
      </p>
      {window.detail && <p className="text-[11px] leading-snug text-fg-muted">{window.detail}</p>}
    </div>
  );
}

export const PlanUsagePanel: React.FC<{
  usage: PlanUsage | null;
  connected: boolean | null;
}> = ({ usage, connected }) => {
  const tone = usageTone(usage?.remainingPercent ?? null);
  const plan = usage?.plan ? `Antigravity ${usage.plan}` : 'Antigravity';
  return (
    <div className="space-y-3">
      <div>
        <div className="text-xs font-semibold uppercase tracking-wider text-fg-muted">Plan usage</div>
        <p className="mt-0.5 text-[11px] text-fg-muted">{plan}</p>
      </div>
      {connected === null && <p className="text-xs text-fg-muted">Checking your plan…</p>}
      {connected === false && (
        <p className="text-xs text-fg-muted">Open Antigravity to see how much of your plan is used.</p>
      )}
      {connected && !usage && (
        <p className="text-xs text-fg-muted">Usage isn’t available on this account yet.</p>
      )}
      {connected && usage && (
        <>
          <div className="flex items-baseline gap-2">
            <span className={`text-2xl font-semibold tabular-nums leading-none ${TONE_TEXT[tone]}`}>
              {formatUsagePercent(usage.usedPercent)}
            </span>
            <span className="text-xs text-fg-muted">used</span>
          </div>
          <p className="text-xs text-fg-muted">
            {formatUsagePercent(usage.remainingPercent)} left
            {usage.resetTime ? ` · resets ${formatReset(usage.resetTime)}` : ''}
          </p>
          <div className="space-y-3">
            {usage.pools.map((pool) => (
              <section key={pool.id} className="space-y-2 rounded-xl border border-hairline bg-canvas px-3 py-2.5">
                <h3 className="text-xs font-semibold text-fg">{pool.label}</h3>
                {pool.windows.map((window) => (
                  <WindowRow key={window.id} window={window} />
                ))}
              </section>
            ))}
          </div>
          <p className="text-[11px] leading-snug text-fg-muted">
            Shared pool for each model group. The number is how full the busiest window is.
          </p>
        </>
      )}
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
  const tone = usageTone(usage?.remainingPercent ?? null);
  const used = formatUsagePercent(usage?.usedPercent ?? null);
  const left = formatUsagePercent(usage?.remainingPercent ?? null);
  const label =
    connected === null
      ? 'Checking Antigravity plan usage'
      : usage?.usedPercent == null
        ? connected
          ? 'Antigravity plan usage unavailable'
          : 'Antigravity plan usage, not connected'
        : `Antigravity plan usage, ${used} used, ${left} left`;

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
        className="h-9 inline-flex items-center gap-1.5 rounded-full border-[0.8px] border-hairline bg-transparent px-3 text-[13px] font-medium tabular-nums transition-[background-color,border-color,color] duration-150 hover:bg-hover hover:border-fg-faint focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-canvas cursor-pointer"
      >
        <span className={TONE_TEXT[tone]}>{connected === null ? '…' : used}</span>
        {connected !== null && <span className="text-fg-muted">used</span>}
      </button>
      {open && (
        <div
          id={panelId}
          role="dialog"
          aria-label="Plan usage"
          className="absolute right-0 top-full z-50 mt-2 w-[300px] rounded-2xl border border-hairline bg-surface p-3.5 shadow-2xl"
        >
          <PlanUsagePanel usage={usage} connected={connected} />
        </div>
      )}
    </div>
  );
};
