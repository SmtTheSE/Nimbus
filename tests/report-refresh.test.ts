import assert from 'node:assert/strict';
import { test } from 'node:test';
import { EventEmitter } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { TurnOptions, TurnResult } from '../backend/antigravity-bot/bot.ts';
import { NimbusOrchestrator } from '../backend/orchestrator.ts';
import { RoutineScheduler } from '../backend/routines.ts';
import { NimbusStore } from '../backend/store.ts';

const spec = (text: string) => ({ title: 'Weekly briefing', sources: [], sections: [{ type: 'text' as const, text }] });
const block = (text: string) => 'Here is the updated briefing.\n\n```nimbus-report\n' + JSON.stringify(spec(text)) + '\n```';

test('a scheduled routine refreshes the same report once, keeps history, and leaves it intact on test and failure', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'nimbus-refresh-'));
  const store = new NimbusStore(dir);
  await store.load();
  t.after(async () => { await store.saveNow(); await rm(dir, { recursive: true, force: true }); });
  store.getState().settings.provider = 'antigravity-pro';
  const hub = Object.assign(new EventEmitter(), { getAllTools: () => [] });
  const orchestrator = new NimbusOrchestrator(store, hub as never, { skillsDir: join(dir, 'skills') });
  const routines = new RoutineScheduler(store, orchestrator);
  const { project } = store.createProject({ name: 'Briefings' });
  const report = orchestrator.reports.save(spec('The initial briefing.'), { projectId: project.id });
  const routine = routines.create({ prompt: 'Summarize the current briefing.', projectId: project.id, schedule: { kind: 'every', minutes: 60 } });
  routines.linkReport(report.id, project.id, routine.id);

  const result: TurnResult = {
    text: block('The new briefing.'), conversationId: 'briefing-session', reused: false,
    tokens: { input: 5, output: 3, cacheRead: 0 }, model: null, cancelled: false, pending: false,
    question: null, approval: null, silent: false, checklist: [], next: [], sources: [],
  };
  const engine = t.mock.method(orchestrator.agBot, 'runTurn', async (_options: TurnOptions) => ({ ...result }));
  const preview = await routines.runNow(routine.id, 'test');
  assert.match(preview.assistantMsg!.content!, /Test preview/);
  assert.equal(orchestrator.reports.get(report.id)?.revision, undefined);
  assert.match(engine.mock.calls[0].arguments[0].prompt, /exactly one complete report block/);

  const finished = await routines.runNow(routine.id, 'schedule');
  assert.equal(routine.lastStatus, 'succeeded');
  assert.match(finished.assistantMsg!.content!, new RegExp(report.id));
  assert.match(orchestrator.reports.html(report.id)!, /The new briefing/);
  assert.match(orchestrator.reports.html(report.id, 1)!, /The initial briefing/);
  assert.equal(orchestrator.reports.get(report.id)?.revision, 2);
  assert.equal(orchestrator.reports.list().length, 1);

  const runId = routine.history![0].id;
  orchestrator.reports.refreshFromReply(report.id, project.id, runId, block('Duplicate delivery.'));
  assert.equal(orchestrator.reports.get(report.id)?.revision, 2);
  assert.match(orchestrator.reports.html(report.id)!, /The new briefing/);

  result.text = 'Could not assemble the data.';
  await routines.runNow(routine.id, 'schedule');
  assert.equal(routine.lastStatus, 'failed');
  assert.match(routine.history![0].reason, /did not return one valid report/);
  assert.equal(orchestrator.reports.get(report.id)?.revision, 2);
});

test('a sign-in answer is sent to the saved conversation and forks never inherit a sign-in hold', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'nimbus-reconnect-'));
  const store = new NimbusStore(dir);
  await store.load();
  t.after(async () => { await store.saveNow(); await rm(dir, { recursive: true, force: true }); });
  const { project, thread } = store.createProject({ name: 'Support' });
  store.getState().settings.provider = 'antigravity-pro';
  const hub = Object.assign(new EventEmitter(), { getAllTools: () => [] });
  const orchestrator = new NimbusOrchestrator(store, hub as never, { skillsDir: join(dir, 'skills') });
  const message = store.appendMessage(thread.id, {
    role: 'assistant', content: 'Please sign in to continue.',
    orchestration: { antigravity: { conversationId: 'existing-work', signIn: { site: 'Google', url: 'https://accounts.google.com/' } } },
  })!;
  const branch = store.forkThread(thread.id, message.id);
  assert.ok(!JSON.stringify(store.getState().threads.find((item) => item.id === branch)).includes('signIn'));
  const engine = t.mock.method(orchestrator.agBot, 'runTurn', async (_options: TurnOptions): Promise<TurnResult> => ({
    text: 'Continued the job.', conversationId: 'existing-work', reused: true,
    tokens: { input: 5, output: 3, cacheRead: 0 }, model: null, cancelled: false, pending: false,
    question: null, approval: null, silent: false, checklist: [], next: [], sources: [],
  }));
  const response = await orchestrator.runPrompt({ threadId: thread.id, projectId: project.id, prompt: "I'm signed in. Carry on." });
  assert.equal(response.ok, true);
  assert.equal(engine.mock.calls[0].arguments[0].requiredConversationId, 'existing-work');
});
