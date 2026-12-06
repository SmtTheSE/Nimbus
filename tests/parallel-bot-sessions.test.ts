import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {
  applyOrchestratorEventToRuns,
  draftKeyFor,
  getDraft,
  startThreadRun,
  updateDraftFiles,
  updateDraftText,
  type ThreadDraft,
  type ThreadRunState,
} from '../src/lib/threadSessions.ts';
import { NimbusStore } from '../backend/store.ts';
import { NimbusOrchestrator } from '../backend/orchestrator.ts';
import { McpHub } from '../backend/mcp-hub.ts';
import { RoutineScheduler } from '../backend/routines.ts';

test('drafts stay isolated per thread/bot and never bleed across bots', () => {
  let drafts: Record<string, ThreadDraft> = {};
  const botA = draftKeyFor('thr_a', 'proj_a');
  const botB = draftKeyFor('thr_b', 'proj_b');

  drafts = updateDraftText(drafts, botA, 'Hello Bot A');
  drafts = updateDraftFiles(drafts, botA, [{ name: 'notes.txt', path: '/tmp/notes.txt' }]);

  assert.equal(getDraft(drafts, botA).text, 'Hello Bot A');
  assert.equal(getDraft(drafts, botA).files.length, 1);
  assert.equal(getDraft(drafts, botB).text, '');
  assert.equal(getDraft(drafts, botB).files.length, 0);

  drafts = updateDraftText(drafts, botB, 'Message for Bot B');
  assert.equal(getDraft(drafts, botA).text, 'Hello Bot A');
  assert.equal(getDraft(drafts, botB).text, 'Message for Bot B');

  drafts = updateDraftText(drafts, botB, '');
  assert.equal(botB in drafts, false);
  assert.equal(getDraft(drafts, botA).text, 'Hello Bot A');
});

test('live streams, optimistic bubbles, and completion stay isolated per threadId', () => {
  let runs: Record<string, ThreadRunState> = {};

  runs = startThreadRun(runs, 'thr_a', 'Prompt A', 100);
  runs = startThreadRun(runs, 'thr_b', 'Prompt B', 200);

  runs = applyOrchestratorEventToRuns(runs, { type: 'stream', threadId: 'thr_a', text: 'Reply A...' }, 150);
  runs = applyOrchestratorEventToRuns(runs, { type: 'stream', threadId: 'thr_b', text: 'Reply B...' }, 250);

  assert.equal(runs['thr_a']?.optimisticUserText, 'Prompt A');
  assert.equal(runs['thr_a']?.streamText, 'Reply A...');
  assert.equal(runs['thr_b']?.optimisticUserText, 'Prompt B');
  assert.equal(runs['thr_b']?.streamText, 'Reply B...');

  // Completing thr_a must not clear thr_b
  runs = applyOrchestratorEventToRuns(runs, { type: 'run_complete', threadId: 'thr_a' }, 300);
  assert.equal(runs['thr_a'], undefined);
  assert.equal(runs['thr_b']?.running, true);
  assert.equal(runs['thr_b']?.streamText, 'Reply B...');
});

test('store.setActive recovers cleanly when given a stale or cross-bot threadId', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'nimbus-store-test-'));
  try {
    const store = new NimbusStore(dir);
    await store.load();
    const state = store.getState();
    const opsProject = state.projects.find((p) => p.id === 'proj_mcp_hub');
    assert.ok(opsProject);

    // Passing a threadId that belongs to another project (thr_welcome) when switching to ops
    store.setActive('proj_mcp_hub', 'thr_welcome');
    const activeThread = store.getState().threads.find((t) => t.id === store.getState().activeThreadId);
    assert.ok(activeThread);
    assert.equal(activeThread.projectId, 'proj_mcp_hub');
    await store.saveNow();
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test('orchestrator tracks activeRuns and cancels only the requested threadId', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'nimbus-orch-test-'));
  try {
    const store = new NimbusStore(dir);
    await store.load();
    const mcpHub = new McpHub(store);
    const orch = new NimbusOrchestrator(store, mcpHub);

    let cancelledA = false;
    let cancelledB = false;
    orch.activeRuns.set('thr_a', {
      runId: 'r1', source: 'studio', provider: 'local', startedAt: '', agentsUsed: [], steps: [], screenshots: [],
      qc: { status: 'running', score: 100, checks: [], durationMs: 0 },
    });
    orch.activeRuns.set('thr_b', {
      runId: 'r2', source: 'studio', provider: 'local', startedAt: '', agentsUsed: [], steps: [], screenshots: [],
      qc: { status: 'running', score: 100, checks: [], durationMs: 0 },
    });
    orch._cancelByThread.set('thr_a', () => { cancelledA = true; });
    orch._cancelByThread.set('thr_b', () => { cancelledB = true; });

    assert.equal(orch.cancelActiveRun('thr_a').stopped, true);
    assert.equal(cancelledA, true);
    assert.equal(cancelledB, false);
    assert.equal(orch.cancelActiveRun('thr_a').stopped, false);

    // Calling without threadId cancels remaining active runs
    assert.equal(orch.cancelActiveRun().stopped, true);
    assert.equal(cancelledB, true);
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test('background routine thread creation and delayed thread deletion do not hijack active bot/thread', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'nimbus-bg-test-'));
  try {
    const store = new NimbusStore(dir);
    await store.load();
    // User is viewing Bot A (proj_os_control / thr_welcome)
    assert.equal(store.getState().activeProjectId, 'proj_os_control');
    assert.equal(store.getState().activeThreadId, 'thr_welcome');

    // 1. Background routine for Bot B creates its own thread without stealing focus
    const scheduler = new RoutineScheduler(store, {
      runPrompt: async ({ threadId }) => ({ ok: true, threadId: threadId || 'thr_rtn', trace: {} }),
    });
    const routine = scheduler.create({
      name: 'Code sweep',
      prompt: 'Check build',
      projectId: 'proj_code_lab',
      schedule: { kind: 'every', minutes: 60 },
      enabled: true,
    });
    await scheduler.runNow(routine.id, 'schedule');
    assert.equal(store.getState().activeProjectId, 'proj_os_control');
    assert.equal(store.getState().activeThreadId, 'thr_welcome');

    // 2. Deleting Bot B's last thread while user is viewing Bot A does not yank focus back to Bot B
    const botBThreads = store.getState().threads.filter((t) => t.projectId === 'proj_code_lab');
    for (const t of botBThreads) {
      store.deleteThread(t.id);
    }
    assert.equal(store.getState().activeProjectId, 'proj_os_control');
    assert.equal(store.getState().activeThreadId, 'thr_welcome');
    // Bot B still got a replacement thread
    assert.ok(store.getState().threads.some((t) => t.projectId === 'proj_code_lab'));

    // 3. Concurrent saveNow() calls serialize cleanly and leave valid JSON on disk
    await Promise.all([
      store.saveNow(),
      store.saveNow(),
      store.saveNow(),
    ]);
    const saved = JSON.parse(await fs.readFile(store.filePath, 'utf8'));
    assert.equal(saved.activeProjectId, 'proj_os_control');
    assert.equal(saved.activeThreadId, 'thr_welcome');
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test('files sent with a message show with it at once and stay through the live run', () => {
  const files = [{ name: 'Pasted image 2026-12-06 at 10.14.00.png', path: '/tmp/p.png', ext: 'png' }];
  let runs = startThreadRun({}, 't1', 'Inspect the attached file(s).', 1, files);
  assert.deepEqual(runs.t1.optimisticFiles, files);
  runs = applyOrchestratorEventToRuns(runs, { type: 'run_start', threadId: 't1' }, 2);
  runs = applyOrchestratorEventToRuns(runs, { type: 'stream', threadId: 't1', text: 'Looking' }, 3);
  assert.deepEqual(runs.t1.optimisticFiles, files);
  assert.deepEqual(startThreadRun({}, 't2', 'hi').t2.optimisticFiles, []);
});
