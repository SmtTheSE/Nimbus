import { REACTIONS } from '../../shared/reactions.ts';

/** The row at the top of a reply's menu. Pressing the one already given takes it back. */
export function ReactionRow({ value, onReact }: { value?: string; onReact: (reaction: string | null) => void }) {
  return (
    <div role="group" aria-label="React" className="nimbus-reactions flex items-center justify-between gap-0.5 px-1 pb-1 pt-0.5">
      {REACTIONS.map((r, i) => (
        <button
          key={r.emoji}
          type="button"
          role="menuitemcheckbox"
          aria-checked={value === r.emoji}
          aria-label={r.name}
          title={r.name}
          style={{ animationDelay: `${i * 28}ms` }}
          onClick={() => onReact(value === r.emoji ? null : r.emoji)}
          className={`flex h-8 w-8 cursor-pointer items-center justify-center rounded-full text-[17px] leading-none hover:bg-hover hover:scale-115 active:scale-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent ${value === r.emoji ? 'bg-accent-tint' : ''}`}
        >
          {r.emoji}
        </button>
      ))}
    </div>
  );
}

/** The reaction on the corner of the bubble. Click to take it back. */
export function ReactionBadge({ value, onRemove }: { value: string; onRemove: () => void }) {
  const name = REACTIONS.find((r) => r.emoji === value)?.name ?? 'Reaction';
  return (
    <button key={value} type="button" title="Take back" aria-label={`Your reaction: ${name}. Take it back`} onClick={onRemove} className="nimbus-reaction-badge">
      {value}
    </button>
  );
}
