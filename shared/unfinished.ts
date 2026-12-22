/**
 * Work Nimbus started and did not finish, found in the chats themselves: no model, no tokens.
 * Initiative offers to pick it up again. Anything waiting for the user already has its own card.
 */
interface Turn {
  role: string;
  content: string;
  createdAt?: string;
  aside?: boolean;
  proactive?: boolean;
  handoff?: unknown;
  team?: unknown;
  orchestration?: unknown;
}
export interface UnfinishedThread {
  id: string;
  projectId: string;
  parentThreadId?: string | null;
  team?: unknown;
  messages: readonly Turn[];
}
export interface UnfinishedJob {
  key: string;
  threadId: string;
  title: string;
  action: string;
  why: string;
}

const HOUR = 3_600_000;
/** Younger may still be going on or fresh in the user's mind; older is likely settled some other way. */
export const UNFINISHED_AGE = { from: 2 * HOUR, to: 7 * 24 * HOUR };

const quote = (s: string, max: number) => {
  const t = s.replace(/^\[Attached files:[^\]]*\]\s*/, '').replace(/\s+/g, ' ').replace(/"/g, "'").trim();
  return t.length > max ? `${t.slice(0, max - 3).trimEnd()}...` : t;
};

export function unfinishedJob(threads: readonly UnfinishedThread[], projectId: string, now: number): UnfinishedJob | null {
  let best: (UnfinishedJob & { at: number }) | null = null;
  for (const t of threads) {
    if (t.projectId !== projectId || t.team || t.parentThreadId) continue;
    const talk = (t.messages ?? []).filter((m) => !m.aside && (m.role === 'user' || m.role === 'assistant'));
    const last = talk.at(-1);
    if (last?.role !== 'assistant') continue;
    const at = Date.parse(last.createdAt || '') || 0;
    if (now - at < UNFINISHED_AGE.from || now - at > UNFINISHED_AGE.to || (best && best.at >= at)) continue;
    const trace = (last.orchestration || {}) as {
      cancelled?: boolean;
      checklist?: { status?: string; content?: string }[];
      antigravity?: { failed?: boolean; cancelled?: boolean; pending?: boolean; approval?: unknown; question?: unknown; signIn?: unknown };
    };
    const ag = trace.antigravity || {};
    // Stopped by the user on purpose, still going, or waiting for the user: not ours to bring up
    if (trace.cancelled || ag.cancelled || ag.pending || ag.approval || ag.question || ag.signIn) continue;
    const open = (trace.checklist || []).filter((i) => i.status === 'pending' || i.status === 'in_progress');
    const cutOff = last.proactive === true && last.content.startsWith('Nimbus closed before it finished this:');
    if (!ag.failed && !cutOff && !open.length) continue;
    const asked = [...talk].reverse().find((m) => m.role === 'user' && !m.handoff && !m.team);
    if (!asked || !asked.content.trim() || asked.content.trimStart().startsWith('/')) continue;
    const what = quote(asked.content, 70);
    if (!what) continue;
    const left = open.length && !ag.failed && !cutOff ? ` Still open: ${open.slice(0, 3).map((i) => quote(i.content || '', 50)).filter(Boolean).join('; ')}.` : '';
    best = {
      at,
      threadId: t.id,
      key: `unfinished:${`${t.id}-${at}`.toLowerCase().replace(/[^a-z0-9._-]/g, '-').slice(-60)}`,
      title: `Pick up "${what}" again?`,
      why: `${cutOff ? 'Nimbus closed before' : ag.failed ? 'Something went wrong before' : 'I stopped before'} I finished "${what}".${left}`.slice(0, 300),
      action: `Pick up this unfinished job of mine: "${quote(asked.content, 320)}"${left} First check what is already done and do not repeat it, above all anything that was sent, booked or paid. Then finish the rest and tell me the result.`.slice(0, 600),
    };
  }
  if (!best) return null;
  const { at: _at, ...job } = best;
  return job;
}
