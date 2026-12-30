import type { Offer, Thread, ThreadMessage } from '../types.ts';
import { lastTurnMessage, replyNeedsUser } from './botStatus.ts';

/** Something a bot cannot go on with until the user acts. */
export interface WaitingItem {
  threadId: string;
  messageId: string;
  projectId: string;
  /** "Needs your approval", "Needs you to sign in", "Needs your reply". */
  need: string;
  /** The last thing you asked for there. */
  about: string;
  at: string;
}

const ORDER = ['Needs your approval', 'Needs you to sign in', 'Needs your reply'];
const oneLine = (m?: ThreadMessage): string => (m?.content ?? '').replace(/^\[Attached files:[^\]]*\]\s*/, '').replace(/[*_`#>]/g, '').replace(/\s+/g, ' ').trim().slice(0, 140);

/** Every bot that waits for the user, approvals first, then the one waiting longest. */
export function waitingItems(threads: readonly Thread[], busy: ReadonlySet<string> = new Set()): WaitingItem[] {
  const out: WaitingItem[] = [];
  for (const t of threads) {
    if (busy.has(t.id)) continue;
    const last = lastTurnMessage(t);
    const need = replyNeedsUser(last);
    if (!last || !need) continue;
    const asked = t.messages.findLast((m) => m.role === 'user' && !m.aside && Boolean(oneLine(m)));
    out.push({ threadId: t.id, messageId: last.id, projectId: t.projectId, need, about: oneLine(asked) || t.title, at: last.createdAt });
  }
  return out.sort((a, b) => ORDER.indexOf(a.need) - ORDER.indexOf(b.need) || Date.parse(a.at) - Date.parse(b.at));
}

/** Ideas still open, newest first, for bots that still exist. */
export function openIdeas(offers: readonly Offer[], botIds: ReadonlySet<string>): Offer[] {
  return offers.filter((o) => o.status === 'open' && botIds.has(o.projectId)).sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
}
