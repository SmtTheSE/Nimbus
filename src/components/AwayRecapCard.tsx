import React from 'react';
import { ChevronRight, CircleAlert, CircleX, X } from 'lucide-react';
import { awayWords, type AwayRecap } from '../../shared/away-recap.ts';
import { useLastDefined, usePresence } from '../lib/motion';

/**
 * "While you were away": shown once when you come back to the computer after a while. Built on
 * this computer from the saved chats and routine runs (shared/away-recap.ts), no model, no tokens.
 */
export function AwayRecapCard({
  recap,
  accentOf,
  onOpenThread,
  onDismiss,
}: {
  recap: AwayRecap | null;
  accentOf: (projectId: string) => string | undefined;
  onOpenThread: (threadId: string) => void;
  onDismiss: () => void;
}) {
  const presence = usePresence(Boolean(recap));
  const shown = useLastDefined(recap ?? undefined);
  if (!presence.mounted || !shown) return null;

  const row =
    'group flex w-full cursor-pointer items-start gap-2.5 rounded-xl px-2.5 py-2 text-left transition hover:bg-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent';

  return (
    <section
      aria-label="While you were away"
      data-state={presence.closing ? 'closing' : 'open'}
      className={`absolute inset-x-0 top-[62px] z-40 mx-auto w-[min(560px,calc(100%-32px))] rounded-2xl border border-hairline bg-surface/95 p-2 shadow-xl backdrop-blur-xl ${
        presence.closing ? 'animate-[nimbus-fade-out_var(--motion-exit)_var(--ease-exit)_both] pointer-events-none' : 'nimbus-enter-rise'
      }`}
    >
      <header className="flex items-start gap-2 px-2.5 pb-1 pt-1.5">
        <div className="min-w-0 flex-1">
          <h2 className="text-[13px] font-semibold text-fg">While you were away</h2>
          <p className="truncate text-[11.5px] text-fg-muted">
            {awayWords(shown.awayMs)} away · {shown.headline}
          </p>
        </div>
        <button
          type="button"
          aria-label="Dismiss"
          onClick={onDismiss}
          className="grid h-7 w-7 shrink-0 cursor-pointer place-items-center rounded-lg text-fg-muted transition hover:bg-hover hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
        >
          <X className="h-4 w-4" />
        </button>
      </header>

      <div className="max-h-[min(380px,55vh)] space-y-0.5 overflow-y-auto">
        {shown.needsYou.map((n, i) => (
          <button
            key={`need-${i}`}
            type="button"
            disabled={!n.threadId}
            onClick={() => n.threadId && onOpenThread(n.threadId)}
            className={`${row} disabled:cursor-default disabled:hover:bg-transparent`}
          >
            <CircleAlert aria-hidden className="mt-0.5 h-4 w-4 shrink-0 text-warning-text" />
            <span className="min-w-0 flex-1 text-[12px] font-medium text-fg">{n.label}</span>
            {n.threadId && <ChevronRight aria-hidden className="mt-0.5 h-3.5 w-3.5 shrink-0 text-fg-faint opacity-0 transition group-hover:opacity-100" />}
          </button>
        ))}

        {shown.bots.map((b) => (
          <button key={b.projectId} type="button" onClick={() => onOpenThread(b.threadId)} className={row}>
            <span
              aria-hidden
              className="mt-1 h-2.5 w-2.5 shrink-0 rounded-full"
              style={{ background: accentOf(b.projectId) || 'var(--color-accent)' }}
            />
            <span className="min-w-0 flex-1">
              <span className="flex items-baseline gap-1.5">
                <span className="truncate text-[12px] font-semibold text-fg">{b.name}</span>
                <span className="shrink-0 text-[10.5px] text-fg-faint">
                  {b.replies === 1 ? '1 reply' : `${b.replies} replies`}
                </span>
              </span>
              <span className="line-clamp-2 text-[11.5px] leading-snug text-fg-muted">{b.preview}</span>
            </span>
            <ChevronRight aria-hidden className="mt-1 h-3.5 w-3.5 shrink-0 text-fg-faint opacity-0 transition group-hover:opacity-100" />
          </button>
        ))}

        {shown.failed.map((f) => (
          <button
            key={f.routineId}
            type="button"
            disabled={!f.threadId}
            onClick={() => f.threadId && onOpenThread(f.threadId)}
            className={`${row} disabled:cursor-default disabled:hover:bg-transparent`}
          >
            <CircleX aria-hidden className="mt-0.5 h-4 w-4 shrink-0 text-danger-text" />
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[12px] font-medium text-fg">{f.name} failed</span>
              <span className="line-clamp-2 text-[11.5px] leading-snug text-fg-muted">{f.reason}</span>
            </span>
          </button>
        ))}
      </div>

      {shown.routinesDone > 0 && (
        <p className="px-2.5 pb-1 pt-1.5 text-[10.5px] text-fg-faint">
          {shown.routinesDone === 1 ? '1 routine ran fine.' : `${shown.routinesDone} routines ran fine.`} Made on this computer, no tokens used.
        </p>
      )}
    </section>
  );
}
