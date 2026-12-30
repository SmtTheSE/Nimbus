import { useState } from 'react';
import { Check } from 'lucide-react';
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
  const pill = 'shrink-0 rounded-full px-3.5 py-1.5 text-[13px] font-medium transition disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent cursor-pointer';
  return (
    <div className="mt-3 animate-nimbus-msg-in">
      <div role="list" className="max-w-[560px] divide-y divide-hairline rounded-3xl border border-hairline bg-surface pl-4 pr-3">
        {list.map((o) => (
          <div key={o.id} role="listitem" aria-label={o.title} className="flex items-center gap-1.5 py-3">
            <span className={`mr-2 min-w-0 flex-1 text-[14px] leading-snug ${o.status === 'open' ? 'text-fg' : 'text-fg-muted'}`}>{o.title}</span>
            {o.status === 'open' ? (
              <>
                <button type="button" aria-label={`Yes: ${o.title}`} className={`${pill} bg-fg text-canvas hover:opacity-90`} disabled={busy === o.id} onClick={() => void decide(o.id, true)}>
                  Yes
                </button>
                <button type="button" aria-label={`Not now: ${o.title}`} className={`${pill} text-fg-muted hover:bg-hover hover:text-fg`} disabled={busy === o.id} onClick={() => void decide(o.id, false)}>
                  Not now
                </button>
              </>
            ) : (
              <span role="status" className="nimbus-enter-pop inline-flex shrink-0 items-center gap-1.5 px-2 text-[12.5px] text-fg-muted">
                {o.status === 'accepted' && <Check aria-hidden className="h-3.5 w-3.5 text-success-text" />}
                {o.status === 'accepted' ? 'On it' : o.status === 'expired' ? 'Expired' : 'Skipped'}
              </span>
            )}
          </div>
        ))}
      </div>
      {error && <p className="mt-1.5 px-1 text-[12px] text-danger-text">{error}</p>}
    </div>
  );
}
