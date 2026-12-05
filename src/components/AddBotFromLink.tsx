import { useState } from 'react';
import { Link2 } from 'lucide-react';
import { BotCardView } from './BotCardView';
import { readBotCardLink } from '../../shared/bot-card.ts';
import type { BotCard } from '../../shared/bot-card.ts';

/**
 * Paste a bot link, read the bot in full, then add it. A link can come from anyone, so the bot's
 * instructions are shown open before adding, and its routines are added switched off.
 */
export function AddBotFromLink({ onAdd }: { onAdd: (card: BotCard) => Promise<void> }) {
  const [link, setLink] = useState('');
  const [card, setCard] = useState<BotCard | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const read = async (value: string) => {
    setLink(value);
    setCard(null);
    setError('');
    if (!value.trim()) return;
    try {
      setCard(await readBotCardLink(value));
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const add = async () => {
    if (!card) return;
    setBusy(true);
    try {
      await onAdd(card);
      setLink('');
      setCard(null);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <section aria-label="Add a bot from a link" className="space-y-2.5 rounded-2xl border-[0.8px] border-hairline bg-raised p-3.5">
      <label className="flex items-center gap-2 rounded-xl bg-subtle px-2.5 py-1.5 focus-within:ring-2 focus-within:ring-accent">
        <Link2 aria-hidden className="h-3.5 w-3.5 shrink-0 text-fg-muted" />
        <span className="sr-only">Bot link</span>
        <input
          value={link}
          onChange={(e) => void read(e.target.value)}
          placeholder="Paste a bot link someone shared"
          spellCheck={false}
          className="min-w-0 flex-1 bg-transparent text-[13px] text-fg placeholder:text-fg-muted focus:outline-none"
        />
      </label>
      {error && <div className="text-[12px] text-danger-text">{error}</div>}
      {card && (
        <>
          <BotCardView card={card} instructionsOpen />
          <p className="text-[11.5px] leading-snug text-fg-muted">
            Someone else wrote this bot. Read what it is told to do before adding it. Its routines are added switched off.
          </p>
          <button
            type="button"
            disabled={busy}
            onClick={add}
            className="rounded-full bg-accent px-4 py-1.5 text-[13px] font-semibold text-on-accent transition hover:opacity-90 disabled:opacity-50 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          >
            {busy ? 'Adding…' : `Add ${card.name}`}
          </button>
        </>
      )}
    </section>
  );
}
