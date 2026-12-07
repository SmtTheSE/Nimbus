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
  const option = 'flex w-full items-center gap-3 rounded-xl px-2 py-2 text-left text-[14px] text-fg transition hover:bg-hover disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent cursor-pointer';
  const letter = 'flex h-6 w-6 shrink-0 items-center justify-center rounded-md border border-hairline text-[11px] font-medium text-fg-muted';
  return (
    <div className="mt-3 space-y-2.5 animate-nimbus-msg-in">
      {list.map((o) => (
        <div key={o.id} role="group" aria-label={o.title} className="rounded-2xl border border-hairline bg-surface p-3">
          <div className="px-2 pb-1.5 text-[14px] font-medium text-fg">{o.title}</div>
          {o.status === 'open' ? (
            <>
              <button type="button" className={option} disabled={busy === o.id} onClick={() => void decide(o.id, true)}>
                <span className={letter}>A</span>
                <span>Yes, do it</span>
              </button>
              <button type="button" className={option} disabled={busy === o.id} onClick={() => void decide(o.id, false)}>
                <span className={letter}>B</span>
                <span>Not now</span>
              </button>
            </>
          ) : (
            <div className="px-2 text-[13px] text-fg-muted">{o.status === 'accepted' ? 'You said yes. On it.' : 'Skipped for now.'}</div>
          )}
        </div>
      ))}
      {error && <p className="px-1 text-[12px] text-danger-text">{error}</p>}
    </div>
  );
}
