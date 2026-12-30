import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { NimbusStore, createDefaultState } from '../backend/store.ts';
import { recentChat } from '../shared/chat-context.ts';

async function tempDir(): Promise<string> {
  return fs.mkdtemp(path.join(os.tmpdir(), 'nimbus-single-stream-'));
}

test('createDefaultState initializes singleStreamMode and primaryThreadId for every bot', () => {
  const state = createDefaultState();
  assert.equal(state.settings.singleStreamMode, true);
  assert.equal(state.settings.antigravityMaxContextTokens, 250_000);
  for (const proj of state.projects) {
    assert.ok(proj.primaryThreadId, `project ${proj.id} should have primaryThreadId`);
    assert.ok(
      state.threads.some((t) => t.id === proj.primaryThreadId && t.projectId === proj.id),
      `primaryThreadId ${proj.primaryThreadId} should exist for ${proj.id}`,
    );
  }
});

test('NimbusStore.load migrates legacy multi-thread state non-destructively to primaryThreadId', async () => {
  const dir = await tempDir();
  try {
    const legacy = createDefaultState();
    for (const p of legacy.projects) delete p.primaryThreadId;
    legacy.threads = [
      { id: 'thr_old', projectId: 'proj_os_control', title: 'Old Chat', createdAt: '2026-10-01T00:00:00Z', updatedAt: '2026-10-01T00:00:00Z', messages: [{ id: 'm1', role: 'user', content: 'old', createdAt: '2026-10-01T00:00:00Z', orchestration: null }] },
      { id: 'thr_latest', projectId: 'proj_os_control', title: 'Latest Chat', createdAt: '2026-12-01T00:00:00Z', updatedAt: '2026-12-10T00:00:00Z', messages: [{ id: 'm2', role: 'user', content: 'latest', createdAt: '2026-12-10T00:00:00Z', orchestration: null }] },
      { id: 'thr_empty', projectId: 'proj_os_control', title: 'Empty', createdAt: '2026-12-11T00:00:00Z', updatedAt: '2026-12-11T00:00:00Z', messages: [] },
    ];
    await fs.writeFile(path.join(dir, 'nimbus-state.json'), JSON.stringify(legacy, null, 2));

    const store = new NimbusStore(dir);
    const state = await store.load();
    const bot = state.projects.find((p) => p.id === 'proj_os_control')!;
    assert.equal(bot.primaryThreadId, 'thr_latest', 'should pick most recently updated non-empty thread');

    // Legacy thread is preserved in archive (zero data loss)
    const archived = store.getArchivedThreads('proj_os_control');
    assert.deepEqual(archived.map((t) => t.id), ['thr_old']);

    // Switching to bot always activates primary thread
    store.setActive('proj_os_control');
    assert.equal(store.getState().activeThreadId, 'thr_latest');
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test('appendSystemDivider records compaction and topic-break metadata on primary thread', async () => {
  const dir = await tempDir();
  try {
    const store = new NimbusStore(dir);
    await store.load();
    const { project, thread } = store.createProject({ name: 'Atlas' });
    assert.equal(project.primaryThreadId, thread.id);
    assert.equal(store.getOrCreatePrimaryThread(project.id).id, thread.id);

    const comp = store.appendSystemDivider(thread.id, 'Compacted 20 messages', 'compaction', {
      topicSlug: 'auth-refactor',
      topicTitle: 'Auth refactor',
      summary: 'Moved JWT signing to RS256.',
      compactedMessages: 20,
      reason: 'context-full',
    });
    assert.ok(comp);
    assert.equal(comp.kind, 'compaction');
    assert.equal(thread.lastCompactedMessageId, comp.id);

    const brk = store.appendSystemDivider(thread.id, 'New topic started', 'topic-break', {
      topicSlug: 'billing-v2',
      topicTitle: 'Billing v2',
      reason: 'manual',
    });
    assert.ok(brk);
    assert.equal(brk.kind, 'topic-break');
    assert.equal(thread.activeTopic, 'Billing v2');
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test('recentChat enforces hard isolation across topic-break and uses checkpoint across compaction', () => {
  const msgs = [
    { role: 'user', content: 'Project Alpha secret token XYZ' },
    { role: 'assistant', content: 'Done setting up Project Alpha.' },
    { role: 'system', content: 'Topic break', kind: 'topic-break' as const, topicMeta: { topicTitle: 'Project Beta' } },
    { role: 'user', content: 'Start Project Beta database schema' },
    { role: 'assistant', content: 'Created users table.' },
    { role: 'user', content: 'And orders' },
    { role: 'assistant', content: 'Orders is in, with a link to users.' },
    {
      role: 'system',
      content: 'Compacted earlier work',
      kind: 'compaction' as const,
      topicMeta: { summary: 'Project Beta uses Postgres with users and orders tables.' },
    },
    { role: 'user', content: 'Now add the invoices table' },
  ];

  const ctx = recentChat(msgs);
  assert.ok(!ctx.includes('Project Alpha'), 'must never leak Project Alpha across topic-break');
  assert.ok(!ctx.includes('Start Project Beta database schema'), 'pre-compaction raw turns should be replaced by checkpoint');
  assert.ok(ctx.includes('Project Beta uses Postgres with users and orders tables.'), 'must include compaction checkpoint');
  assert.ok(ctx.includes('Orders is in, with a link to users.'), 'the last words before the checkpoint stay, so "it" still points somewhere');
  assert.ok(ctx.includes('Now add the invoices table'), 'must include post-compaction turns');
});
