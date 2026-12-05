import { CalendarClock, ShieldCheck } from 'lucide-react';
import type { BotCard } from '../../shared/bot-card.ts';
import { describeCardRoutine } from '../../shared/bot-card.ts';

/**
 * A shared bot, as people see it before they add it: who it is, what it is told to do (in full,
 * so nothing is hidden), what its job covers, and its routines. Used in Studio and on the web page.
 */
export function BotCardView({ card, instructionsOpen = false }: { card: BotCard; instructionsOpen?: boolean }) {
  return (
    <div className="overflow-hidden rounded-2xl border-[0.8px] border-hairline bg-surface">
      <div className="h-1.5" style={{ background: card.accent }} aria-hidden />
      <div className="space-y-3 p-4">
        <div className="flex items-center gap-3">
          <span
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl text-[22px]"
            style={{ background: `${card.accent}1f` }}
            aria-hidden
          >
            {card.emoji}
          </span>
          <div className="min-w-0">
            <div className="truncate text-[15px] font-semibold text-fg">{card.name}</div>
            {card.tagline && <div className="text-[12.5px] leading-snug text-fg-muted">{card.tagline}</div>}
          </div>
        </div>

        <details open={instructionsOpen} className="group rounded-xl bg-subtle px-3 py-2">
          <summary className="cursor-pointer select-none text-[12px] font-semibold text-fg">What it is told to do</summary>
          <pre className="mt-2 max-h-56 overflow-y-auto whitespace-pre-wrap break-words font-sans text-[12px] leading-relaxed text-fg-muted">{card.instructions}</pre>
        </details>

        {card.scope.length > 0 && (
          <div className="flex items-start gap-2 text-[12px] text-fg-muted">
            <ShieldCheck size={14} className="mt-0.5 shrink-0" aria-hidden />
            <span>
              <span className="font-medium text-fg">Its job covers: </span>
              {card.scope.join(', ')}. It asks before anything else.
            </span>
          </div>
        )}

        {card.routines.length > 0 && (
          <ul className="space-y-1.5" aria-label="Routines">
            {card.routines.map((r, i) => (
              <li key={i} className="flex items-start gap-2 text-[12px]">
                <CalendarClock size={14} className="mt-0.5 shrink-0 text-fg-muted" aria-hidden />
                <span>
                  <span className="font-medium text-fg">{r.name}</span>
                  <span className="text-fg-muted"> · {describeCardRoutine(r)}</span>
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
