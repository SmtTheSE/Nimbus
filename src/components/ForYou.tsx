import { useRef, useState } from 'react';
import { ChevronRight } from 'lucide-react';
import type { Offer, Project } from '../types';
import type { WaitingItem } from '../lib/forYou';
import { BotAvatar } from './BotAvatar';
import { Glide } from './Glide';
import { plainError } from './UpdateCard';

const FIRST = 5;
const FOCUS = 'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent cursor-pointer';
const PILL = `shrink-0 rounded-full px-3 py-1.5 text-[12.5px] font-medium transition active:scale-[0.97] disabled:opacity-50 ${FOCUS}`;

/** Everything that waits for the user, from every bot, in one place. */
export function ForYou({ waiting, ideas, bots, nameOf, onOpen }: {
  waiting: readonly WaitingItem[];
  ideas: readonly Offer[];
  bots: readonly Project[];
  nameOf: (bot: Project) => string;
  onOpen: (threadId: string, messageId?: string) => void;
}) {
  const [all, setAll] = useState(false);
  const ideaList = useRef<HTMLUListElement>(null);
  const [busy, setBusy] = useState<ReadonlySet<string>>(new Set());
  const [error, setError] = useState('');

  const decide = async (ids: string[], yes: boolean) => {
    setBusy(new Set(ids));
    setError('');
    // One that was answered elsewhere meanwhile does not stop the rest
    const done = await Promise.allSettled(ids.map((id) => (yes ? window.nimbus!.acceptOffer(id) : window.nimbus!.dismissOffer(id))));
    const failed = done.find((r) => r.status === 'rejected');
    if (failed && done.every((r) => r.status === 'rejected')) setError(plainError(failed.reason) || 'That did not go through. Try again.');
    setBusy(new Set());
  };
  const botOf = (id: string) => bots.find((b) => b.id === id);
  const face = (id: string) => <BotAvatar botId={id} accent={botOf(id)?.accent} status="idle" size={36} />;
  const name = (id: string) => { const b = botOf(id); return b ? nameOf(b) : 'Nimbus'; };
  const shown = all ? ideas : ideas.slice(0, FIRST);
  const heading = 'px-2 pb-1 text-[12.5px] text-fg-muted';

  return (
    <div className="space-y-5">
      {!waiting.length && !ideas.length && <p className="px-2 py-8 text-center text-[13.5px] text-fg-muted">Nothing needs you right now.</p>}
      {waiting.length > 0 && (
        <section aria-label="Waiting for you">
          <h3 className={heading}>Waiting for you</h3>
          {waiting.map((w) => (
            <button key={w.threadId} type="button" onClick={() => onOpen(w.threadId, w.messageId)} className={`nimbus-press-row flex w-full items-center gap-3 rounded-[13px] px-2 py-2.5 text-left transition hover:bg-hover ${FOCUS}`}>
              {face(w.projectId)}
              <span className="min-w-0 flex-1">
                <span className="block text-[14px] font-medium leading-snug">{name(w.projectId)} <span className="font-normal text-accent-text">{w.need.charAt(0).toLowerCase() + w.need.slice(1)}</span></span>
                <span className="block truncate text-[13px] text-fg-muted">{w.about}</span>
              </span>
              <ChevronRight size={16} aria-hidden className="shrink-0 text-fg-muted" />
            </button>
          ))}
        </section>
      )}
      {ideas.length > 0 && (
        <section aria-label="Ideas">
          <div className="flex items-baseline">
            <h3 className={`${heading} flex-1`}>Ideas from your bots</h3>
            {ideas.length > 1 && <button type="button" disabled={busy.size > 0} onClick={() => void decide(ideas.map((o) => o.id), false)} className={`rounded-full px-2 text-[12.5px] text-fg-muted transition hover:text-fg disabled:opacity-50 ${FOCUS}`}>Clear all</button>}
          </div>
          <ul ref={ideaList}>
            {shown.map((o) => (
              <li key={o.id} className="flex items-start gap-3 px-2 py-3">
                {face(o.projectId)}
                <div className="min-w-0 flex-1">
                  <div className="text-[14px] font-medium leading-snug">{o.title}</div>
                  <p className="mt-0.5 line-clamp-2 text-[13px] leading-snug text-fg-muted">{o.why}</p>
                  <div className="-ml-0.5 mt-2 flex items-center gap-1">
                    <button type="button" aria-label={`Yes: ${o.title}`} disabled={busy.has(o.id)} onClick={() => void decide([o.id], true)} className={`${PILL} bg-fg text-canvas hover:opacity-90`}>Yes</button>
                    <button type="button" aria-label={`Not now: ${o.title}`} disabled={busy.has(o.id)} onClick={() => void decide([o.id], false)} className={`${PILL} text-fg-muted hover:bg-hover hover:text-fg`}>Not now</button>
                  </div>
                </div>
              </li>
            ))}
          </ul>
          {/* The ones below move up when you answer one */}
          <Glide signal={shown.map((o) => o.id).join(' ')} items={() => [...(ideaList.current?.children ?? [])]} />
          {ideas.length > shown.length && <button type="button" onClick={() => setAll(true)} className={`ml-[50px] rounded-full px-2.5 py-1.5 text-[13px] text-fg-muted transition hover:bg-hover hover:text-fg ${FOCUS}`}>Show {ideas.length - shown.length} more</button>}
        </section>
      )}
      {error && <p role="alert" className="px-2 text-[12.5px] text-danger-text">{error}</p>}
    </div>
  );
}
