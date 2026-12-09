import { watchStatus } from './pr-follow-through.ts';
import type { AppState } from './store.ts';
import { isOpenRoutineRun, routineNeedsAttention } from '../shared/routine-run.ts';

type State = Pick<AppState, 'prWatches' | 'handoffs' | 'jobs' | 'routines'>;
type Entry = { label: string; attention: boolean };
const LIST_LIMIT = 12;

function literalLabel(text: string, fallback: string): string {
  const clean = Array.from(text.replace(/[^\p{L}\p{M}\p{N} _/.,:-]/gu, ' ').replace(/\s+/g, ' ').trim()).slice(0, 100).join('');
  return clean || fallback;
}

/** Deterministic overview of work scoped to the same chat. No provider, history scan, or tool call. */
export function followUpsReply(prompt: string, state: State, threadId: string, now = Date.now()): string | null {
  if (!/^\/follow-ups(?:\s|$)/i.test(prompt.trim())) return null;
  if (!/^\/follow-ups$/i.test(prompt.trim())) return 'Use `/follow-ups` without arguments.';
  const entries: Entry[] = [];
  const activeJobs = (state.jobs ?? []).filter((job) => job.leadThreadId === threadId && (job.status === 'for_review' || job.status === 'in_progress'));
  for (const job of activeJobs) {
    const attention = job.status === 'for_review';
    entries.push({
      attention,
      label: `Bot team: ${literalLabel(job.goal, 'delegated work')} (${attention ? 'waiting for your review' : 'in progress'})`,
    });
  }
  const inGroups = new Set(activeJobs.flatMap((job) => job.handoffIds));
  for (const handoff of state.handoffs ?? []) {
    if (handoff.fromThreadId !== threadId || inGroups.has(handoff.id) || (handoff.status !== 'waiting' && handoff.status !== 'running')) continue;
    const attention = handoff.status === 'waiting';
    entries.push({
      attention,
      label: `Handoff: ${literalLabel(handoff.task, 'delegated work')} (${attention ? 'waiting for a decision or follow-up' : 'in progress'})`,
    });
  }
  for (const watch of state.prWatches ?? []) {
    if (watch.threadId !== threadId) continue;
    entries.push({
      attention: watch.errors >= 3 || (watch.errors === 0 && watch.lastCheck?.status === 'failed'),
      label: `PR watch: ${watchStatus(watch, now)} · ${watch.url}`,
    });
  }
  for (const routine of state.routines) {
    const lastRun = routine.history?.[0];
    if (routine.threadId !== threadId && lastRun?.threadId !== threadId) continue;
    const recentStatus = lastRun?.status ?? routine.lastStatus;
    if (!routine.enabled && !routine.pausedReason && !isOpenRoutineRun(recentStatus) && !routineNeedsAttention(recentStatus)) continue;
    const status = routine.pausedReason && !isOpenRoutineRun(recentStatus) && recentStatus !== 'interrupted' ? 'paused'
      : recentStatus === 'needs_approval' ? 'last run needs approval'
      : recentStatus === 'needs_input' ? 'waiting for your answer'
        : recentStatus === 'failed' ? 'last run failed'
          : recentStatus === 'interrupted' ? 'outcome unknown'
            : recentStatus === 'running' ? 'running'
              : recentStatus === 'background' ? 'working in the background'
                : routine.pausedReason ? 'paused' : 'scheduled';
    entries.push({
      attention: status === 'paused' || routineNeedsAttention(recentStatus),
      label: `Routine: ${literalLabel(routine.name, 'scheduled work')} (${status})`,
    });
  }
  if (!entries.length) return 'There are no open follow-ups linked to this chat.';
  const visible = entries.sort((a, b) => Number(b.attention) - Number(a.attention)).slice(0, LIST_LIMIT);
  const format = (attention: boolean, heading: string) => {
    const group = visible.filter((entry) => entry.attention === attention);
    return group.length ? [heading, ...group.map((entry) => `- ${entry.label}`)].join('\n') : '';
  };
  return [
    format(true, '**Needs attention in this chat**'),
    format(false, '**Running or scheduled**'),
    ...(entries.length > visible.length ? [`${entries.length - visible.length} more open follow-ups not shown.`] : []),
  ].filter(Boolean).join('\n\n');
}
