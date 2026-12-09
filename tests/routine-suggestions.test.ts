import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { TurnResult } from '../backend/antigravity-bot/bot.ts';
import { NimbusOrchestrator } from '../backend/orchestrator.ts';
import { RoutineScheduler } from '../backend/routines.ts';
import { decideRoutineSuggestion } from '../backend/routine-suggestions.ts';
import { NimbusStore } from '../backend/store.ts';

async function setup(t: TestContext) {
  const dir = await mkdtemp(join(tmpdir(), 'nimbus-routine-suggestion-'));
  const store = new NimbusStore(dir);
  await store.load();
  t.after(async () => {
    await store.saveNow();
    await rm(dir, { recursive: true, force: true });
  });
  store.getState().settings.provider = 'antigravity-pro';
  const hub = Object.assign(new EventEmitter(), { getAllTools: () => [] });
  const orchestrator = new NimbusOrchestrator(store, hub as never, { skillsDir: join(dir, 'skills') });
  const routines = new RoutineScheduler(store, orchestrator);
  const { project, thread } = store.createProject({ name: 'Review helper' });
  const { skills } = orchestrator.agBot;
  const saveSkill = (body: string) => skills.save({ name: 'delivery-brief', description: 'Gather notes for a delivery brief.', body });
  const skill = await saveSkill('Read the delivery notes and summarize the new items.');
  const result: TurnResult = {
    text: 'Summarized the new items.', conversationId: 'brief-session', reused: false,
    tokens: { input: 5, output: 3, cacheRead: 0 }, model: null, cancelled: false, pending: false,
    question: null, approval: null, silent: false, checklist: [], next: [], sources: [],
  };
  const provider = t.mock.method(orchestrator.agBot, 'runTurn', async () => ({ ...result }));
  const run = async (threadId = thread.id) => {
    const response = await orchestrator.runPrompt({ prompt: '/delivery-brief', threadId });
    assert.ok(response.ok && response.assistantMsg);
    return response.assistantMsg;
  };
  const getDecision = (messageId: string) => ({ threadId: thread.id, messageId });
  return { store, routines, dir, skills, skill, saveSkill, run, result, provider, project, thread, getDecision };
}

test('two direct replays lead to one disabled draft even when Add is submitted concurrently', async (t) => {
  const env = await setup(t);
  const draftCount = env.routines.list().length;
  const first = await env.run();
  assert.equal(first.routineSuggestion, undefined);
  const message = await env.run();
  assert.equal(message.routineSuggestion?.status, 'offered');
  assert.equal(env.routines.list().length, draftCount);
  const next = await env.run();
  assert.equal(next.routineSuggestion, undefined);

  const forkId = env.store.forkThread(env.thread.id, message.id);
  const fork = env.store.getState().threads.find((thread) => thread.id === forkId)!;
  assert.ok(fork.messages.every((item) => !item.routineSuggestion), 'a chat copy must not carry actionable suggestions');
  const decision = { ...env.getDecision(message.id), action: 'add' as const, schedule: { kind: 'every' as const, minutes: 30 } };
  const [a, b] = await Promise.all([
    decideRoutineSuggestion(env.store, env.routines, env.skills, decision),
    decideRoutineSuggestion(env.store, env.routines, env.skills, decision),
  ]);
  assert.equal(a.status, 'added');
  assert.equal(a.routineId, b.routineId);
  assert.equal(env.routines.list().length, draftCount + 1);
  assert.equal(env.provider.mock.callCount(), 3, 'making a suggestion and saving the draft require no extra model turn');
  const reopened = new NimbusStore(env.dir);
  await reopened.load();
  const routine = reopened.getState().routines.find((item) => item.id === a.routineId);
  assert.ok(routine);
  assert.equal(routine.enabled, false);
  assert.equal(routine.skillTestRequired, true);
  assert.equal(routine.pinnedSkill?.body, env.skill.body);
  const chat = reopened.getState().threads.find((item) => item.id === env.thread.id);
  assert.equal(chat?.messages.find((item) => item.id === message.id)?.routineSuggestion?.status, 'added');
});

test('failed and copied replays do not earn a suggestion, and dismissals persist', async (t) => {
  const env = await setup(t);
  const first = await env.run();
  const forkId = env.store.forkThread(env.thread.id, first.id);
  env.store.deleteThread(env.thread.id);
  assert.equal((await env.run(forkId)).routineSuggestion, undefined, 'historical forks cannot count as replays');
  env.result.failed = true;
  assert.equal((await env.run(forkId)).routineSuggestion, undefined);
  env.result.failed = false;
  assert.equal((await env.run(forkId)).routineSuggestion, undefined, 'a failure breaks the success streak');
  const message = await env.run(forkId);
  assert.equal(message.routineSuggestion?.status, 'offered');
  await decideRoutineSuggestion(env.store, env.routines, env.skills, { threadId: forkId, messageId: message.id, action: 'dismiss' });
  assert.equal((await env.run(forkId)).routineSuggestion, undefined);
  const reopened = new NimbusStore(env.dir);
  await reopened.load();
  const chat = reopened.getState().threads.find((item) => item.id === forkId);
  assert.equal(chat?.messages.find((item) => item.id === message.id)?.routineSuggestion?.status, 'dismissed');
});

test('an older suggestion cannot schedule a skill version the user has not replayed', async (t) => {
  const env = await setup(t);
  const draftCount = env.routines.list().length;
  await env.run();
  const message = await env.run();
  await env.saveSkill('Read the delivery notes and group the new items by project.');
  const result = await decideRoutineSuggestion(env.store, env.routines, env.skills, {
    ...env.getDecision(message.id), action: 'add', schedule: { kind: 'every', minutes: 60 },
  });
  assert.equal(result.status, 'stale');
  assert.equal(env.routines.list().length, draftCount);
  assert.equal((await env.run()).routineSuggestion, undefined);
  assert.equal((await env.run()).routineSuggestion?.status, 'offered');
});
