import { useState } from 'react';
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
    <section aria-label="Add a bot from a link" className="space-y-4">
      <input
        value={link}
        onChange={(e) => void read(e.target.value)}
        aria-label="Bot link"
        placeholder="Paste a bot link"
        spellCheck={false}
        autoFocus
        className="w-full rounded-full border-[0.8px] border-hairline bg-surface px-4 py-2.5 text-[13px] text-fg placeholder:text-fg-muted focus:outline-none focus:ring-2 focus:ring-accent"
      />
      {error && <p className="px-1 text-[12.5px] text-danger-text">{error}</p>}
      {card && (
        <div className="space-y-4 rounded-2xl bg-raised p-4">
          <BotCardView card={card} instructionsOpen />
          <div className="flex items-center justify-between gap-3">
            <p className="text-[11.5px] leading-snug text-fg-muted">Someone else wrote this bot. Its routines start switched off.</p>
            <button
              type="button"
              disabled={busy}
              onClick={add}
              className="shrink-0 rounded-full bg-fg px-4 py-1.5 text-[13px] font-medium text-canvas transition hover:opacity-90 disabled:opacity-40 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
            >
              {busy ? 'Adding…' : 'Add bot'}
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
