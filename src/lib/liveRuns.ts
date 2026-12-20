import type { LiveRun } from '../../shared/live-run.ts';
import type { OrchestrationTrace } from '../types.ts';
import { applyBackgroundEvent, applyOrchestratorEventToRuns, finishThreadRun, type ThreadRunState } from './threadSessions.ts';

/**
 * Who is working right now, and on what: the one place both windows read it from. The chat and the
 * floating cloud each run this same code on the same events, and ask the app for what is already under
 * way when they open, so they can never say different things about the same bot.
 */
type Runs = Record<string, ThreadRunState>;
export interface LiveState {
  /** Turns their chat waits for. */
  runs: Runs;
  /** Leads at work while their chat stays free to write in. */
  background: Runs;
}
export type LiveEvent = Parameters<typeof applyOrchestratorEventToRuns>[1];

export const NOTHING_LIVE: LiveState = { runs: {}, background: {} };

export function applyLiveEvent(cur: LiveState, ev: LiveEvent, now = Date.now()): LiveState {
  const id = ev?.threadId;
  if (!id) return cur;
  if (ev.type === 'lead_ack') return { runs: finishThreadRun(cur.runs, id), background: applyBackgroundEvent(cur.background, ev, now) };
  if (ev.type === 'lead_done') return { ...cur, background: finishThreadRun(cur.background, id) };
  if (id in cur.background) {
    const background = applyBackgroundEvent(cur.background, ev, now);
    const over = ev.type === 'run_complete' || ev.type === 'run_error';
    return { runs: over ? finishThreadRun(cur.runs, id) : cur.runs, background };
  }
  const runs = applyOrchestratorEventToRuns(cur.runs, ev, now);
  return runs === cur.runs ? cur : { ...cur, runs };
}

const sameButText = (a: ThreadRunState, b: ThreadRunState): boolean =>
  a === b || (a.running === b.running && a.startedAt === b.startedAt && a.trace === b.trace && a.optimisticUserText === b.optimisticUserText && a.optimisticFiles === b.optimisticFiles &&
    (a.streamText === b.streamText || (a.streamText.trim() !== '' && b.streamText.startsWith(a.streamText))));
const onlyGrew = (a: Runs, b: Runs): boolean => a === b || (Object.keys(a).length === Object.keys(b).length && Object.keys(b).every((id) => a[id] !== undefined && sameButText(a[id], b[id])));

/**
 * The same state for a screen that does not show the words: it stays the very same object while a reply
 * only gets longer, so a whole window is not drawn again for every few letters. Its `streamText` is the
 * opening of the reply, enough to know that there is one.
 */
export const quietLive = (shown: LiveState, next: LiveState): LiveState =>
  onlyGrew(shown.runs, next.runs) && onlyGrew(shown.background, next.background) ? shown : next;

/** The words of the reply a chat is getting right now. */
export const liveTextOf = (s: LiveState, threadId: string): string => (s.runs[threadId] ?? s.background[threadId])?.streamText ?? '';

/** What was already under way when this window opened. Anything it has seen itself since is newer. */
export function joinLiveRuns(cur: LiveState, found: readonly LiveRun<OrchestrationTrace>[]): LiveState {
  const next = { runs: { ...cur.runs }, background: { ...cur.background } };
  for (const r of found) {
    if (r.threadId in cur.runs || r.threadId in cur.background) continue;
    next[r.background ? 'background' : 'runs'][r.threadId] = { running: true, startedAt: r.startedAt, trace: r.trace, streamText: r.text, optimisticUserText: null, optimisticFiles: [] };
  }
  return next;
}
