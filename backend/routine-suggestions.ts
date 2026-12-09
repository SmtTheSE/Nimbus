import { skillRevision, type SkillStore } from './antigravity-bot/skills.ts';
import type { OrchestrationTrace } from './orchestrator.ts';
import type { RoutineScheduler } from './routines.ts';
import type { AppState, Message, NimbusStore, Routine } from './store.ts';
import { parseSchedule, type Schedule } from '../shared/schedule.ts';
import type { RoutineSuggestion, RoutineSuggestionDecision } from '../shared/routine-suggestion.ts';
import type { SkillVersionEntry } from '../shared/teach-types.ts';

const RECENT_MS = 30 * 86400_000;
const INTERACTIVE = new Set(['studio', 'mascot']);

function existingRoutine(routines: Routine[], projectId: string, skillName: string): Routine | undefined {
  return routines.find((routine) => routine.projectId === projectId && (routine.skill === skillName || routine.pinnedSkill?.name === skillName));
}

/** Suggest after two recent interactive successes with the same saved revision. A later failed replay breaks the streak. */
export function suggestRoutine(state: AppState, projectId: string, message: Message, now = Date.now()): RoutineSuggestion | undefined {
  const trace = message.orchestration as OrchestrationTrace | null | undefined;
  const replay = trace?.skillReplay;
  if (!trace || !INTERACTIVE.has(trace.source) || replay?.status !== 'succeeded' || !replay.revision || !replay.directResult) return;
  if (state.settings.initiative?.enabled === false || state.projects.find((project) => project.id === projectId)?.initiativeMuted) return;
  if (existingRoutine(state.routines, projectId, replay.skillName)) return;

  let previous: { at: number; status: string } | undefined;
  for (const thread of state.threads) {
    if (thread.projectId !== projectId) continue;
    for (const earlier of thread.messages) {
      if (earlier.id === message.id || earlier.role !== 'assistant') continue;
      const offer = earlier.routineSuggestion;
      if (offer?.skillName === replay.skillName && offer.revision === replay.revision) return;
      const prior = earlier.orchestration as OrchestrationTrace | null | undefined;
      const priorReplay = prior?.skillReplay;
      if (!prior || prior.runId === trace.runId || !INTERACTIVE.has(prior.source) ||
        priorReplay?.skillName !== replay.skillName || priorReplay.revision !== replay.revision || !priorReplay.status) continue;
      const at = Date.parse(earlier.createdAt);
      if (at >= now - RECENT_MS && at <= now && (!previous || at >= previous.at)) {
        previous = { at, status: priorReplay.directResult ? priorReplay.status : 'unconfirmed' };
      }
    }
  }
  if (previous?.status === 'succeeded') return { skillName: replay.skillName, revision: replay.revision, status: 'offered' };
}

export function createSkillRoutine(
  routines: Pick<RoutineScheduler, 'create'>,
  pinnedSkill: SkillVersionEntry,
  { schedule, title, projectId }: { schedule: Schedule; title?: string; projectId?: string },
): Routine {
  return routines.create({
    name: title || pinnedSkill.name.replace(/^nimbus-/, '').replace(/-/g, ' '),
    prompt: 'Use the saved instructions. Report the result and how you checked it.',
    projectId,
    schedule,
    skill: pinnedSkill.name,
    pinnedSkill,
  });
}

export async function decideRoutineSuggestion(
  store: Pick<NimbusStore, 'getState' | 'saveNow'>,
  routines: Pick<RoutineScheduler, 'create'>,
  skills: Pick<SkillStore, 'snapshot'>,
  decision: RoutineSuggestionDecision,
): Promise<RoutineSuggestion> {
  const locate = () => {
    const state = store.getState();
    const thread = state.threads.find((item) => item.id === decision.threadId);
    const message = thread?.messages.find((item) => item.id === decision.messageId && item.role === 'assistant');
    if (!thread || !message?.routineSuggestion) throw new Error('This routine suggestion is no longer available.');
    return { projectId: thread.projectId, suggestion: message.routineSuggestion };
  };
  if (decision.action !== 'add' && decision.action !== 'dismiss') throw new Error('Choose Add or Dismiss.');
  let { suggestion } = locate();
  if (suggestion.status === 'offered') {
    if (decision.action === 'dismiss') {
      suggestion.status = 'dismissed';
    } else {
      const schedule = parseSchedule(decision.schedule);
      const snapshot = await skills.snapshot(suggestion.skillName);
      const current = locate(); // a parallel click or dismissal may have won while the skill was read
      suggestion = current.suggestion;
      if (suggestion.status === 'offered') {
        if (!snapshot || skillRevision(snapshot) !== suggestion.revision) {
          suggestion.status = 'stale';
        } else {
          const draft = existingRoutine(store.getState().routines, current.projectId, suggestion.skillName) ??
            createSkillRoutine(routines, snapshot, { projectId: current.projectId, schedule });
          suggestion.routineId = draft.id;
          suggestion.status = 'added';
        }
      }
    }
  }
  await store.saveNow();
  return suggestion;
}
