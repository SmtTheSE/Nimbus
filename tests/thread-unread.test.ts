import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test, type TestContext } from 'node:test';
import { NimbusStore } from '../backend/store.ts';

async function setup(t: TestContext) {
  const dir = await mkdtemp(join(tmpdir(), 'nimbus-unread-'));
  const store = new NimbusStore(dir);
  await store.load();
  t.after(async () => {
    await store.saveNow();
    await rm(dir, { recursive: true, force: true });
  });
  return { dir, store };
}

test('background replies stay unread across a restart, independently of the active chat', async (t) => {
  const { dir, store } = await setup(t);
  const { project, thread: open } = store.createProject({ name: 'Research' });
  const background = store.createThread(project.id, 'Background', { activate: false });
  store.appendMessage(open.id, { role: 'user', content: 'Look at the notes.' });
  store.appendMessage(background.id, { role: 'assistant', content: '   ' });
  assert.equal(open.unread, undefined);
  assert.equal(background.unread, undefined);

  const result = store.appendMessage(background.id, { role: 'assistant', content: 'Review ready.', proactive: true })!;
  await store.saveNow();
  const reopened = new NimbusStore(dir);
  const state = await reopened.load();
  assert.equal(state.activeThreadId, open.id);
  assert.deepEqual(state.threads.find((thread) => thread.id === background.id)?.unread, { kind: 'reply', messageId: result.id, firstId: result.id });
});

test('an acknowledgement for an older reply cannot clear a newer unread result', async (t) => {
  const { store } = await setup(t);
  const { thread } = store.createProject({ name: 'Research' });
  const first = store.appendMessage(thread.id, { role: 'assistant', content: 'First result.' })!;
  const second = store.appendMessage(thread.id, { role: 'assistant', content: 'New result.' })!;
  assert.equal(store.setThreadUnread(thread.id, false, first.id), false);
  assert.deepEqual(thread.unread, { kind: 'reply', messageId: second.id, firstId: first.id });
  assert.equal(store.setThreadUnread(thread.id, false, second.id), true);
  assert.equal(thread.unread, undefined);
  assert.equal(store.setThreadUnread(thread.id, false, second.id), false);
});

test('manual unread survives automatic acknowledgements, replies, and restarts', async (t) => {
  const { dir, store } = await setup(t);
  const { thread } = store.createProject({ name: 'Research' });
  const first = store.appendMessage(thread.id, { role: 'assistant', content: 'First result.' })!;
  assert.equal(store.setThreadUnread(thread.id, true), true);
  assert.equal(store.setThreadUnread(thread.id, false, first.id), false);
  store.appendMessage(thread.id, { role: 'assistant', content: 'New result.' });
  const branchId = store.forkThread(thread.id, first.id);
  assert.equal(store.getState().threads.find((item) => item.id === branchId)?.unread, undefined);
  await store.saveNow();

  const reopened = new NimbusStore(dir);
  const state = await reopened.load();
  const restored = state.threads.find((item) => item.id === thread.id)!;
  assert.deepEqual(restored.unread, { kind: 'manual' });
  assert.equal(reopened.setThreadUnread(thread.id, false), true);
  assert.equal(restored.unread, undefined);
  await reopened.saveNow();
});
