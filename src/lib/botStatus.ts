import type { MascotMood, Thread } from '../types.ts';

/** What a bot is doing right now, at a glance. */
export type BotStatus = 'waiting' | 'working' | 'idle';

export interface BotStatusSummary {
  status: BotStatus;
  /** Short line for the switcher: "Waiting for you", "Working", "Idle". */
  label: string;
  /** The thread to open when the user clicks the status (the one that needs them, else the busiest). */
  threadId: string | null;
  /** How many threads are waiting on the user. */
  waiting: number;
}

/** How long a reply still marked as working in the background counts as working. */
export const STALE_PENDING_MS = 6 * 60 * 60 * 1000;

/** A thread's state from its own messages, plus whether a turn is running in it now. */
export function threadStatus(thread: Thread, running: boolean): BotStatus {
  const last = thread.messages.at(-1);
  const ag = last?.role === 'assistant' ? last.orchestration?.antigravity : undefined;
  // An approval or question is only open while it is the thread's last word.
  if (!running && ag && (ag.approval || ag.question)) return 'waiting';
  // Background work that has not come back in hours is not shown as working for good
  const fresh = !last?.createdAt || Date.now() - Date.parse(last.createdAt) < STALE_PENDING_MS;
  if (running || (ag?.pending && fresh)) return 'working';
  return 'idle';
}

/** One bot's status across all its threads: waiting beats working beats idle. */
export function botStatus(projectId: string, threads: Thread[], runningThreadIds: ReadonlySet<string>): BotStatusSummary {
  let working: string | null = null;
  let waitingFirst: string | null = null;
  let waiting = 0;
  for (const t of threads) {
    if (t.projectId !== projectId) continue;
    const s = threadStatus(t, runningThreadIds.has(t.id));
    if (s === 'waiting') {
      waiting += 1;
      waitingFirst ??= t.id;
    } else if (s === 'working') working ??= t.id;
  }
  if (waiting) return { status: 'waiting', label: waiting > 1 ? `Waiting for you (${waiting})` : 'Waiting for you', threadId: waitingFirst, waiting };
  if (working) return { status: 'working', label: 'Working', threadId: working, waiting: 0 };
  return { status: 'idle', label: 'Idle', threadId: null, waiting: 0 };
}

/** The mascot's face for a status, so every bot reads the same way. */
export function moodFor(status: BotStatus): MascotMood {
  return status === 'waiting' ? 'approval' : status === 'working' ? 'thinking' : 'idle';
}
