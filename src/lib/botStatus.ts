import type { MascotMood, Thread, ThreadMessage } from '../types.ts';

/** What a bot is doing right now, at a glance. */
export type BotStatus = 'waiting' | 'working' | 'idle';

export interface BotStatusSummary {
  status: BotStatus;
  /** Short line for the switcher, with the action needed when one thread is waiting. */
  label: string;
  /** The thread to open when the user clicks the status (the one that needs them, else the busiest). */
  threadId: string | null;
  /** How many threads are waiting on the user. */
  waiting: number;
}

/** How long a reply still marked as working in the background counts as working. */
export const STALE_PENDING_MS = 6 * 60 * 60 * 1000;

export function replyNeedsUser(message?: ThreadMessage): string | undefined {
  const ag = message?.role === 'assistant' ? message.orchestration?.antigravity : undefined;
  if (ag?.cancelled || ag?.failed) return;
  if (ag?.approval) return 'Needs your approval';
  if (ag?.signIn) return 'Needs you to sign in';
  if (ag?.question) return 'Needs your reply';
}

export function lastTurnMessage(thread: Thread): ThreadMessage | undefined {
  return thread.messages.findLast((m) =>
    !m.aside && (m.role === 'user' || (m.role === 'assistant' && !m.handoff && m.kind !== 'compaction')));
}

/** The message of a long job that is still going in the background, if there is one. */
export function backgroundJob(thread: Pick<Thread, 'messages'> | null | undefined, now = Date.now()): ThreadMessage | undefined {
  // Not simply the last message: "still on it" answers come after it
  const m = thread?.messages.findLast((x) => x.role === 'assistant' && Boolean(x.orchestration?.antigravity?.conversationId));
  const ag = m?.orchestration?.antigravity;
  // Background work that has not come back in hours is not shown as working for good
  return m && ag?.pending && !ag.cancelled && !ag.failed && now - Date.parse(m.createdAt) < STALE_PENDING_MS ? m : undefined;
}

/** A thread's state from its own messages, plus whether a turn is running in it now. */
export function threadStatus(thread: Thread, running: boolean): BotStatus {
  const last = lastTurnMessage(thread);
  if (!running && replyNeedsUser(last)) return 'waiting';
  if (running || backgroundJob(thread)) return 'working';
  return 'idle';
}

/** One bot's status across all its threads: waiting beats working beats idle. */
export function botStatus(projectId: string, threads: Thread[], runningThreadIds: ReadonlySet<string>): BotStatusSummary {
  let working: string | null = null;
  let waitingFirst: string | null = null;
  let waitingLabel: string | undefined;
  let waiting = 0;
  for (const t of threads) {
    if (t.projectId !== projectId) continue;
    const s = threadStatus(t, runningThreadIds.has(t.id));
    if (s === 'waiting') {
      waiting += 1;
      if (!waitingFirst) {
        waitingFirst = t.id;
        waitingLabel = replyNeedsUser(lastTurnMessage(t));
      }
    } else if (s === 'working') working ??= t.id;
  }
  if (waiting) return { status: 'waiting', label: waiting > 1 ? `Waiting for you (${waiting})` : waitingLabel ?? 'Waiting for you', threadId: waitingFirst, waiting };
  if (working) return { status: 'working', label: 'Working', threadId: working, waiting: 0 };
  return { status: 'idle', label: 'Idle', threadId: null, waiting: 0 };
}

/** The mascot's face for a status, so every bot reads the same way. */
export function moodFor(status: BotStatus): MascotMood {
  return status === 'waiting' ? 'approval' : status === 'working' ? 'thinking' : 'idle';
}
