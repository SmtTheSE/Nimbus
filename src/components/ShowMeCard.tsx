import React from 'react';
import { Check, ChevronLeft, ChevronRight, MousePointerClick, X } from 'lucide-react';
import type { ShowMeState } from '../../shared/show-me.ts';

/**
 * The step card beside the floating cloud while the bot shows you something on screen
 * (shared/show-me.ts). You do the clicking; Next skips ahead, "Do it for me" hands the rest to the bot.
 * Monotone on purpose: the cloud on screen carries the colour.
 */
export function ShowMeCard({ state, style, onControl }: { state: ShowMeState; style: React.CSSProperties; onControl: (a: 'next' | 'back' | 'stop' | 'do') => void }) {
  const base =
    'inline-flex h-7 cursor-pointer items-center justify-center gap-1 rounded-full text-[11px] font-medium transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:cursor-not-allowed disabled:opacity-40';
  const btn = `${base} px-2.5`;
  return (
    <section
      data-mascot-hit
      aria-label="Showing you on screen"
      aria-live="polite"
      style={style}
      className="nimbus-enter-rise pointer-events-auto z-30 w-[300px] max-w-[calc(100vw-24px)] rounded-2xl border border-hairline bg-surface/95 p-3 text-fg shadow-xl backdrop-blur-xl"
    >
      <div className="flex items-start gap-2">
        <span className="mt-0.5 grid h-6 w-6 shrink-0 place-items-center rounded-full bg-fg text-canvas" aria-hidden>
          {state.done ? <Check className="h-3.5 w-3.5" /> : <MousePointerClick className="h-3.5 w-3.5" />}
        </span>
        <div className="min-w-0 flex-1">
          <p className="truncate text-[10.5px] font-medium uppercase tracking-wider text-fg-faint">
            {state.done ? 'All done' : state.count > 1 ? `Step ${state.index + 1} of ${state.count}` : 'Here'}
            <span className="normal-case tracking-normal"> · {state.title}</span>
          </p>
          {!state.done && (
            <>
              <p className="text-[13px] font-semibold leading-snug text-fg">{state.label}</p>
              {state.hint && <p className="text-[11.5px] leading-snug text-fg-muted">{state.hint}</p>}
            </>
          )}
          {state.done && <p className="text-[12.5px] leading-snug text-fg">You got there. Nice.</p>}
        </div>
        <button
          type="button"
          aria-label="Stop showing"
          onClick={() => onControl('stop')}
          className="grid h-6 w-6 shrink-0 cursor-pointer place-items-center rounded-full text-fg-faint transition hover:bg-hover hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>

      {state.count > 1 && !state.done && (
        <div className="mt-2.5 flex gap-1" aria-hidden>
          {Array.from({ length: state.count }, (_, i) => (
            <span key={i} className={`h-1 flex-1 rounded-full transition ${i < state.index ? 'bg-fg' : i === state.index ? 'bg-fg-muted' : 'bg-hairline'}`} />
          ))}
        </div>
      )}

      {!state.done && (
        <div className="mt-2.5 flex items-center gap-1.5">
          {state.count > 1 && (
            <button type="button" aria-label="Back" disabled={state.index === 0} onClick={() => onControl('back')} className={`${base} w-7 shrink-0 border border-hairline bg-surface text-fg hover:bg-hover`}>
              <ChevronLeft className="h-3.5 w-3.5" />
            </button>
          )}
          <button type="button" onClick={() => onControl('next')} className={`${btn} border border-hairline bg-surface text-fg hover:bg-hover`}>
            {state.index + 1 >= state.count ? 'Done' : 'Next'}
            {state.index + 1 < state.count && <ChevronRight className="h-3.5 w-3.5" />}
          </button>
          <span className="flex-1" />
          <button
            type="button"
            onClick={() => onControl('do')}
            title="The bot does the rest itself. Press the take-over key any time to stop it."
            className={`${btn} bg-fg text-canvas hover:opacity-90`}
          >
            Do it for me
          </button>
        </div>
      )}
    </section>
  );
}
