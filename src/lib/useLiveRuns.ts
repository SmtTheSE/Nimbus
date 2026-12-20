import { useMemo, useSyncExternalStore } from 'react';
import type { FileAttachment } from '../types';
import { NOTHING_LIVE, applyLiveEvent, joinLiveRuns, liveTextOf, quietLive, type LiveState } from './liveRuns';
import { finishThreadRun, startThreadRun } from './threadSessions';

/** This window's copy of who is working, kept by the rules in liveRuns.ts. */
let state = NOTHING_LIVE;
let quiet = NOTHING_LIVE;
let listening = false;
const readers = new Set<() => void>();
function set(next: LiveState): void {
  if (next === state) return;
  state = next;
  quiet = quietLive(quiet, next);
  for (const read of readers) read();
}
function subscribe(read: () => void): () => void {
  readers.add(read);
  const api = window.nimbus;
  if (!listening && api) {
    listening = true;
    const ended = new Set<string>();
    api.onOrchestratorEvent((ev) => {
      if (ev?.threadId && (ev.type === 'run_complete' || ev.type === 'run_error' || ev.type === 'lead_done')) ended.add(ev.threadId);
      set(applyLiveEvent(state, ev));
    });
    void api.getLiveRuns?.().then((found) => set(joinLiveRuns(state, found.filter((r) => !ended.has(r.threadId))))).catch(() => {});
  }
  return () => { readers.delete(read); };
}

export const useLiveRuns = (): LiveState => useSyncExternalStore(subscribe, () => state);
/** Who is working, without a new drawing for every word. The words themselves: `useLiveText`. */
export const useQuietLiveRuns = (): LiveState => useSyncExternalStore(subscribe, () => quiet);
export const useLiveText = (threadId: string): string => useSyncExternalStore(subscribe, () => liveTextOf(state, threadId));

/** The chats at work: `waiting` hold their chat until the reply is in, `busy` also counts leads in the background. */
export function useWorkingThreads(): { waiting: ReadonlySet<string>; background: ReadonlySet<string>; busy: ReadonlySet<string> } {
  const live = useQuietLiveRuns();
  const a = Object.keys(live.runs).sort().join('|');
  const b = Object.keys(live.background).sort().join('|');
  return useMemo(() => {
    const waiting = new Set(a ? a.split('|') : []);
    const background = new Set(b ? b.split('|') : []);
    return { waiting, background, busy: new Set([...waiting, ...background]) };
  }, [a, b]);
}

/** Shown the moment you press send, before the app has said anything. */
export const showSent = (threadId: string, text: string, files: FileAttachment[] = []): void => set({ ...state, runs: startThreadRun(state.runs, threadId, text, Date.now(), files) });
/** The app answered that call: nothing of it is left on screen. */
export const clearSent = (threadId: string): void => set({ ...state, runs: finishThreadRun(state.runs, threadId) });
