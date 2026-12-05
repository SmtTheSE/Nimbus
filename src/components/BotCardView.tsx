import type { BotCard } from '../../shared/bot-card.ts';
import { describeCardRoutine } from '../../shared/bot-card.ts';

/**
 * A shared bot, as people see it before they add it. Minimal: who it is, one line, then what it is
 * told to do (in full, so nothing is hidden), what its job covers, and its routines, as quiet text.
 */
export function BotCardView({ card, instructionsOpen = false, header = true }: { card: BotCard; instructionsOpen?: boolean; header?: boolean }) {
  return (
    <div className="space-y-4">
      {header && (
      <div className="flex items-center gap-3">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-subtle text-[20px]" aria-hidden>
          {card.emoji}
        </span>
        <div className="min-w-0">
          <div className="truncate text-[15px] font-semibold tracking-tight text-fg">{card.name}</div>
          {card.tagline && <div className="text-[13px] leading-snug text-fg-muted">{card.tagline}</div>}
        </div>
      </div>
      )}

      <details open={instructionsOpen} className="group">
        <summary className="cursor-pointer list-none text-[12.5px] font-medium text-fg-muted transition hover:text-fg">
          <span className="group-open:hidden">Show instructions</span>
          <span className="hidden group-open:inline">Instructions</span>
        </summary>
        <pre className="mt-2 max-h-60 overflow-y-auto whitespace-pre-wrap break-words rounded-xl bg-subtle px-3.5 py-3 font-sans text-[12.5px] leading-relaxed text-fg">
          {card.instructions}
        </pre>
      </details>

      {(card.scope.length > 0 || card.routines.length > 0) && (
        <dl className="space-y-1.5 text-[12.5px]">
          {card.routines.map((r, i) => (
            <div key={i} className="flex gap-3">
              <dt className="w-16 shrink-0 text-fg-muted">{i === 0 ? 'Runs' : ''}</dt>
              <dd className="min-w-0 text-fg">
                {r.name} <span className="text-fg-muted">· {describeCardRoutine(r)}</span>
              </dd>
            </div>
          ))}
          {card.scope.length > 0 && (
            <div className="flex gap-3">
              <dt className="w-16 shrink-0 text-fg-muted">Can use</dt>
              <dd className="min-w-0 text-fg">{card.scope.map((x) => x.replace(/^command\((.+)\)$/, '$1')).join(', ')}</dd>
            </div>
          )}
        </dl>
      )}
    </div>
  );
}
