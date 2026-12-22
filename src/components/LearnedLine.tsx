import { StickyNote } from 'lucide-react';

/** One quiet line per thing the bot really saved to its memory in this turn (never its own claim). */
export function LearnedLine({ lessons }: { lessons?: string[] }) {
  if (!lessons?.length) return null;
  return (
    <ul className="mt-2.5 space-y-1 pl-4 text-[12.5px] leading-snug text-fg-muted animate-nimbus-msg-in" title="Saved in this bot's memory. You can edit it in the bot's panel.">
      {lessons.map((l) => (
        <li key={l} className="flex items-start gap-2">
          <StickyNote className="mt-px h-3.5 w-3.5 shrink-0" aria-hidden />
          <span className="min-w-0 break-words">
            <span className="font-medium text-fg">Learned</span> {l}
          </span>
        </li>
      ))}
    </ul>
  );
}
