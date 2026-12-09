import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { followUpsReply } from '../backend/follow-ups.ts';
import { NimbusStore, type AppState } from '../backend/store.ts';
import { NimbusOrchestrator } from '../backend/orchestrator.ts';
import type { Handoff } from '../backend/handoffs.ts';
import { RoutineScheduler } from '../backend/routines.ts';
import type { TurnResult } from '../backend/antigravity-bot/bot.ts';

test('follow-ups prioritize blockers, dedupe grouped work and omit unrelated chats', () => {
  const now = 1_000;
  const handoff = (id: string, task: string, fromThreadId: string = 'here', status: Handoff['status'] = 'running'): Handoff => ({
    id, task, fromThreadId, status, key: id, initiator: 'user', fromProjectId: 'p', toProjectId: 'p2', toThreadId: 'child', chain: [], reason: null, result: null, jobId: null, createdAt: '', finishedAt: null,
  });
  const state: Pick<AppState, 'prWatches' | 'routines' | 'handoffs' | 'jobs'> = {
    routines: [
      { id: 'mail', name: 'Mailbox scan', prompt: '', projectId: 'p', schedule: { kind: 'every', minutes: 15 }, enabled: false, pausedReason: 'Access', threadId: 'here', lastRunAt: null, lastStatus: 'failed', runCount: 1, createdAt: '' },
      { id: 'other', name: 'Unrelated routine', prompt: '', projectId: 'p', schedule: { kind: 'every', minutes: 15 }, enabled: true, threadId: 'other', lastRunAt: null, lastStatus: null, runCount: 0, createdAt: '' },
    ],
    handoffs: [handoff('member', 'Duplicate subtask'), handoff('private', 'Private other chat', 'other'), handoff('direct', 'Review screenshots'), handoff('waiting', 'Confirm scope', 'here', 'waiting')],
    jobs: [{ id: 'team', leadProjectId: 'p', leadThreadId: 'here', goal: 'Prepare release', status: 'for_review', update: '', createdAt: '', finishedAt: null, handoffIds: ['member'] }],
    prWatches: [{ id: 'watch', threadId: 'here', url: 'https://github.com/org/repo/pull/2', nextAt: now + 1, expiresAt: now + 1000, errors: 3 }],
  };
  const text = followUpsReply('/follow-ups', state, 'here', now) || '';
  assert.match(text, /Needs attention[^]*Prepare release[^]*Confirm scope[^]*GitHub unavailable[^]*Mailbox scan \(paused\)[^]*Running or scheduled[^]*Review screenshots/);
  assert.doesNotMatch(text, /Private other chat|Duplicate subtask|Unrelated routine/);
  assert.equal(followUpsReply('please follow up', state, 'here'), null);
  assert.match(followUpsReply('/follow-ups', state, 'absent') || '', /no open follow-ups/);
});

test('phone and Studio follow-up command use no Antigravity turn', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'nimbus-followups-'));
  const store = new NimbusStore(dir);
  await store.load();
  t.after(async () => { await store.saveNow(); await rm(dir, { recursive: true, force: true }); });
  const orchestrator = new NimbusOrchestrator(store, new EventEmitter() as never);
  const runTurn = t.mock.method(orchestrator.agBot, 'runTurn', async () => { throw new Error('no model expected'); });
  for (const source of ['studio', 'remote']) {
    const result = await orchestrator.runPrompt({ prompt: '/follow-ups', source });
    assert.equal(result.ok, true);
    assert.match(result.assistantMsg?.content || '', /no open follow-ups/);
  }
  assert.equal(runTurn.mock.callCount(), 0);
});

test('an inbox result and the linked routine history survive a restart together', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'nimbus-routine-result-'));
  const store = new NimbusStore(dir);
  await store.load();
  t.after(async () => { await store.saveNow(); await rm(dir, { recursive: true, force: true }); });
  store.getState().settings.provider = 'antigravity-pro';
  const hub = Object.assign(new EventEmitter(), { getAllTools: () => [] });
  const orchestrator = new NimbusOrchestrator(store, hub as never);
  const scheduler = new RoutineScheduler(store, orchestrator);
  const tokens = { input: 1, output: 2, cacheRead: 0 };
  const pending: TurnResult = {
    text: 'Still working.', conversationId: 'routine-conversation', reused: false, tokens,
    model: null, cancelled: false, pending: true, question: null, approval: null,
    silent: false, checklist: [], next: [], sources: [],
  };
  const provider = t.mock.method(orchestrator.agBot, 'runTurn', async () => pending);
  const routine = scheduler.create({ name: 'Invoice summary', prompt: 'Summarize the invoice folder.' });
  await scheduler.runNow(routine.id);
  const run = routine.history![0];
  assert.equal(run.status, 'background');
  assert.equal(provider.mock.calls[0].arguments[0]?.routineRunId, run.id);

  const secondStore = new NimbusStore(dir);
  await secondStore.load();
  const afterRestart = new NimbusOrchestrator(secondStore, hub as never);
  const restarted = new RoutineScheduler(secondStore, afterRestart);
  restarted._recoverInterrupted();
  let messages = 0;
  afterRestart.on('orchestrator:event', (event) => { if (event.type === 'proactive_message') messages++; });
  const event = {
    threadKey: routine.threadId!, routineRunId: run.id, conversationId: pending.conversationId,
    transcriptStep: 4, botName: 'Nimbus', text: 'Summarized 3 invoices.', tokens,
  };
  await afterRestart._onRoutineWorkLanded(event);
  await afterRestart._onRoutineWorkLanded(event);
  assert.equal(messages, 1);

  const recovered = new NimbusStore(dir);
  await recovered.load();
  const savedRun = recovered.getState().routines.find((candidate) => candidate.id === routine.id)!.history![0];
  const savedThread = recovered.getState().threads.find((thread) => thread.id === routine.threadId)!;
  assert.equal(savedRun.status, 'succeeded');
  assert.equal(savedRun.tokens, 6, 'initial and final usage are counted once each');
  assert.equal(savedThread.messages.filter((message) => message.id === savedRun.resultMessageId && message.content === event.text).length, 1);
});
