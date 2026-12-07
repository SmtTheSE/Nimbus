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
