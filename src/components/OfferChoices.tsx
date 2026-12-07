import { useState } from 'react';
import type { Offer } from '../types';

/**
 * Yes / Not now for each offer a bot posted in the chat ("Want me to…?"). Nothing runs until Yes.
 * Once decided, the card says what happened instead of showing the buttons.
 */
export function OfferChoices({ ids, offers }: { ids: readonly string[]; offers: readonly Offer[] }) {
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState('');
  const list = ids.map((id) => offers.find((o) => o.id === id)).filter((o): o is Offer => Boolean(o));
  if (!list.length) return null;
  const decide = async (id: string, yes: boolean) => {
    setBusy(id);
    setError('');
    try {
      await (yes ? window.nimbus!.acceptOffer(id) : window.nimbus!.dismissOffer(id));
    } catch (err) {
      setError((err as Error).message || 'That did not go through. Try again.');
    } finally {
      setBusy(null);
    }
  };
  const pill = 'shrink-0 rounded-full px-3 py-1 text-[12.5px] transition disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent cursor-pointer';
  // Titles are questions ("Review open PR #15?"); the row reads as an item with Yes / Not now beside it
  const label = (title: string) => title.replace(/[?？]\s*$/, '');
  return (
    <div className="mt-3 animate-nimbus-msg-in">
      <div role="list" className="max-w-[560px] divide-y divide-hairline rounded-2xl border border-hairline bg-surface px-4">
        {list.map((o) => (
          <div key={o.id} role="listitem" aria-label={o.title} className="flex items-center gap-2 py-2.5">
            <span className={`min-w-0 flex-1 text-[13.5px] leading-snug ${o.status === 'open' ? 'text-fg' : 'text-fg-muted'}`}>{label(o.title)}</span>
            {o.status === 'open' ? (
              <>
                <button type="button" aria-label={`Yes: ${o.title}`} className={`${pill} border border-hairline text-fg hover:bg-hover`} disabled={busy === o.id} onClick={() => void decide(o.id, true)}>
                  Yes
                </button>
                <button type="button" aria-label={`Not now: ${o.title}`} className={`${pill} text-fg-muted hover:bg-hover hover:text-fg`} disabled={busy === o.id} onClick={() => void decide(o.id, false)}>
                  Not now
                </button>
              </>
            ) : (
              <span className="shrink-0 text-[12px] text-fg-faint">{o.status === 'accepted' ? 'On it' : 'Skipped'}</span>
            )}
          </div>
        ))}
      </div>
      {error && <p className="mt-1.5 px-1 text-[12px] text-danger-text">{error}</p>}
    </div>
  );
}
