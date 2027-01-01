import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { moveQueueItem, sortFifo, type QueueItem } from '../shared/message-queue.ts';
import { MESSAGE_QUEUE_FILE, MessageQueueStore } from '../backend/message-queue.ts';
import { NimbusOrchestrator } from '../backend/orchestrator.ts';
import { NimbusStore } from '../backend/store.ts';

function makeDir(t: { after: (fn: () => void) => void }): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nimbus-msg-queue-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

test('pure helpers: sortFifo and moveQueueItem preserve FIFO and pin running items', () => {
  const base: QueueItem[] = [
    { id: 'q3', clientId: 'c3', threadId: 't1', projectId: 'p1', text: 'third', seq: 3, state: 'queued', createdAt: '2026-12-30T00:00:03Z' },
    { id: 'q1', clientId: 'c1', threadId: 't1', projectId: 'p1', text: 'first', seq: 1, state: 'running', createdAt: '2026-12-30T00:00:01Z' },
    { id: 'q2', clientId: 'c2', threadId: 't1', projectId: 'p1', text: 'second', seq: 2, state: 'queued', createdAt: '2026-12-30T00:00:02Z' },
  ];

  assert.deepEqual(sortFifo(base).map((i) => i.id), ['q1', 'q2', 'q3']);

  // Moving q3 up swaps it with q2
  const movedUp = moveQueueItem(base, 'q3', 'up');
  assert.deepEqual(movedUp.map((i) => i.id), ['q1', 'q3', 'q2']);
  assert.ok(movedUp[1].seq < movedUp[2].seq);

  // Moving q3 up again cannot pass the running item q1
  const blockedByRunning = moveQueueItem(movedUp, 'q3', 'up');
  assert.deepEqual(blockedByRunning.map((i) => i.id), ['q1', 'q3', 'q2']);

  // Moving q3 down restores original order
  const movedDown = moveQueueItem(movedUp, 'q3', 'down');
  assert.deepEqual(movedDown.map((i) => i.id), ['q1', 'q2', 'q3']);
});

test('MessageQueueStore: FIFO ordering, duplicate clientId dedupe, pause/resume, and reorder persist durably', async (t) => {
  const dir = makeDir(t);
  const queue = new MessageQueueStore(dir);
  await queue.load();

  const a = await queue.enqueue({ clientId: 'cid-1', threadId: 'thr_1', projectId: 'proj_1', text: 'First message' });
  const dup = await queue.enqueue({ clientId: 'cid-1', threadId: 'thr_1', projectId: 'proj_1', text: 'Duplicate ignored' });
  assert.equal(dup.id, a.id);
  assert.equal(dup.text, 'First message');

  const b = await queue.enqueue({ clientId: 'cid-2', threadId: 'thr_1', projectId: 'proj_1', text: 'Second message', files: ['/tmp/a.txt'] });
  const c = await queue.enqueue({ clientId: 'cid-3', threadId: 'thr_1', projectId: 'proj_1', text: 'Third message' });

  assert.deepEqual(queue.snapshot('thr_1').items.map((i) => i.id), [a.id, b.id, c.id]);
  assert.equal(queue.peek('thr_1')?.id, a.id);

  // Reorder: move c up above b
  const reordered = await queue.reorder('thr_1', c.id, 'up');
  assert.deepEqual(reordered.items.map((i) => i.id), [a.id, c.id, b.id]);

  // Pause hides items from peek()
  const pausedSnap = await queue.setPaused('thr_1', true);
  assert.equal(pausedSnap.paused, true);
  assert.equal(queue.peek('thr_1'), null);

  // Verify persistence across a fresh store instance
  const reloaded = new MessageQueueStore(dir);
  await reloaded.load();
  assert.equal(reloaded.snapshot('thr_1').paused, true);
  assert.deepEqual(reloaded.snapshot('thr_1').items.map((i) => i.id), [a.id, c.id, b.id]);
  assert.deepEqual(reloaded.snapshot('thr_1').items[2].files, ['/tmp/a.txt']);

  // Resume restores peek()
  const resumedSnap = await reloaded.setPaused('thr_1', false);
  assert.equal(resumedSnap.paused, false);
  assert.equal(reloaded.peek('thr_1')?.id, a.id);
  assert.equal(fs.existsSync(path.join(dir, MESSAGE_QUEUE_FILE)), true);
});

test('MessageQueueStore: crash recovery flips running items to paused with recoveredAfterRestart=true and pauses thread', async (t) => {
  const dir = makeDir(t);
  const beforeCrash = new MessageQueueStore(dir);
  await beforeCrash.load();

  const first = await beforeCrash.enqueue({ clientId: 'crash-1', threadId: 'thr_crash', projectId: 'proj_1', text: 'In flight during crash' });
  const second = await beforeCrash.enqueue({ clientId: 'crash-2', threadId: 'thr_crash', projectId: 'proj_1', text: 'Waiting behind it' });
  await beforeCrash.markRunning(first.id);
  assert.equal(beforeCrash.snapshot('thr_crash').items[0].state, 'running');

  // Simulate process restart with a fresh MessageQueueStore reading message-queue.json
  const afterRestart = new MessageQueueStore(dir);
  const recovery = await afterRestart.load();
  assert.equal(recovery.recoveredCount, 1);
  assert.deepEqual(recovery.recoveredThreads, ['thr_crash']);

  const snap = afterRestart.snapshot('thr_crash');
  assert.equal(snap.paused, true, 'thread with recovered running item must start paused');
  assert.equal(snap.items.length, 2, 'no queued messages are dropped');
  assert.equal(snap.items[0].id, first.id);
  assert.equal(snap.items[0].state, 'paused');
  assert.equal(snap.items[0].recoveredAfterRestart, true);
  assert.equal(snap.items[1].id, second.id);
  assert.equal(snap.items[1].state, 'queued');
  assert.equal(afterRestart.peek('thr_crash'), null, 'must never auto-re-send blindly while paused');

  // Explicit user resume makes the recovered item eligible again at the FIFO head
  const resumed = await afterRestart.setPaused('thr_crash', false);
  assert.equal(resumed.paused, false);
  assert.equal(resumed.items[0].state, 'queued');
  assert.equal(resumed.items[0].recoveredAfterRestart, undefined);
  assert.equal(afterRestart.peek('thr_crash')?.id, first.id);
});

test('NimbusOrchestrator: mid-run follow-up persists invisibly while active, clears on completion, and recovers naturally after restart', async (t) => {
  const dir = makeDir(t);
  const store = new NimbusStore(dir);
  await store.load();
  store.updateSettings({ provider: 'ollama' });
  const hub = Object.assign(new EventEmitter(), { getAllTools: () => [], getSnapshot: () => ({ servers: [] }) });
  const orch = new NimbusOrchestrator(store, hub as never);
  await orch.messageQueue.load();
  t.after(async () => {
    orch.agBot.stopInbox();
    await store.saveNow();
  });

  // 1. Live follow-up persists durably while running, then clears once absorbed
  Object.assign(orch, {
    _connectedNames: async () => [],
    _prepNote: async () => '',
    _quickText: async () => '{"action":"add","reply":"Sure, adding the price."}',
  });
  const thread = store.getState().threads[0];
  let entered!: () => void;
  let release!: () => void;
  const started = new Promise<void>((r) => { entered = r; });
  const hold = new Promise<void>((r) => { release = r; });
  let calls = 0;
  orch._runAutonomousLlmLoop = async () => {
    calls++;
    if (calls === 1) { entered(); await hold; return 'Part one.'; }
    return 'Part two with price.';
  };
  const run = orch.runPrompt({ threadId: thread.id, prompt: 'Write a brief.', source: 'studio' });
  await started;
  await orch.runPrompt({ threadId: thread.id, prompt: 'also add the price', source: 'studio' });
  assert.equal(orch.messageQueue.snapshot(thread.id).items.length, 1, 'persisted durably while turn is active');
  assert.equal(orch.messageQueue.snapshot(thread.id).items[0].state, 'running');

  release();
  await run;
  await new Promise((r) => setTimeout(r, 40));
  assert.equal(orch.messageQueue.snapshot(thread.id).items.length, 0, 'cleared once absorbed by completed turn');

  // 2. Simulated crash while a follow-up is persisted: fresh orchestrator surfaces it naturally in chat
  const stuck = await orch.messageQueue.enqueue({
    clientId: 'crash-followup',
    threadId: thread.id,
    projectId: thread.projectId,
    text: 'send the invoice to finance',
  });
  await orch.messageQueue.markRunning(stuck.id);

  const afterCrash = new NimbusOrchestrator(store, hub as never);
  t.after(() => afterCrash.agBot.stopInbox());
  const loadRes = await afterCrash.messageQueue.load();
  assert.equal(loadRes.recoveredCount, 1);
  const reported = await afterCrash.reportRecoveredFollowUps();
  assert.equal(reported, 1);
  const lastMsg = thread.messages.at(-1);
  assert.equal(lastMsg?.role, 'assistant');
  assert.match(lastMsg?.content || '', /Nimbus restarted before I got to your follow-up: “send the invoice to finance”/);
  assert.equal(afterCrash.messageQueue.snapshot(thread.id).items.length, 0, 'cleared after surfacing so it never repeats');
});

test('NimbusOrchestrator: a mid-run follow-up survives an approval card and is applied once the user approves', async (t) => {
  const dir = makeDir(t);
  const store = new NimbusStore(dir);
  await store.load();
  store.updateSettings({ provider: 'antigravity-pro' });
  const hub = Object.assign(new EventEmitter(), { getAllTools: () => [], getSnapshot: () => ({ servers: [] }) });
  const orch = new NimbusOrchestrator(store, hub as never);
  await orch.messageQueue.load();
  t.after(async () => {
    orch.agBot.stopInbox();
    await store.saveNow();
  });

  Object.assign(orch, {
    _connectedNames: async () => [],
    _prepNote: async () => '',
    _quickText: async () => '{"action":"add","reply":"Got it, I will format the summary as 3 bullet points."}',
  });
  const thread = store.getState().threads[0];
  let enteredTurn1!: () => void;
  let releaseTurn1!: () => void;
  const turn1Started = new Promise<void>((r) => { enteredTurn1 = r; });
  const turn1Hold = new Promise<void>((r) => { releaseTurn1 = r; });

  const promptsSeen: string[] = [];
  orch.agBot.runTurn = async ({ prompt }) => {
    promptsSeen.push(prompt);
    if (promptsSeen.length === 1) {
      enteredTurn1();
      await turn1Hold;
      // Turn 1 pauses on an approval card before absorbing the follow-up
      return {
        text: 'Needs your OK: MCP Tool github__list_commits. Go ahead?',
        conversationId: 'conv-approval',
        tokens: { input: 10, output: 10, cacheRead: 0 },
        pending: false,
        cancelled: false,
        checklist: [],
        approval: { id: 'appr-1', action: 'mcp', target: 'github__list_commits' },
        question: null,
        model: null,
      } as never;
    }
    if (promptsSeen.length === 2) {
      // Turn 2 resumes after "Always allow" and produces the initial paragraph draft
      return {
        text: 'The Lazy Club, Pat Pet, and KuuKyaMal are your last 3 projects.',
        conversationId: 'conv-approval',
        tokens: { input: 10, output: 10, cacheRead: 0 },
        pending: false,
        cancelled: false,
        checklist: [],
        approval: null,
        question: null,
        model: null,
      } as never;
    }
    // Turn 2 continuation absorbs the parked follow-up ("also make it 3 bullet points")
    return {
      text: '- The Lazy Club\n- Pat Pet\n- KuuKyaMal',
      conversationId: 'conv-approval',
      tokens: { input: 10, output: 10, cacheRead: 0 },
      pending: false,
      cancelled: false,
      checklist: [],
      approval: null,
      question: null,
      model: null,
    } as never;
  };

  // Start Turn 1, send mid-run follow-up, then release Turn 1 into an approval card
  const run1 = orch.runPrompt({ threadId: thread.id, prompt: 'Write a 400-word summary of our last 3 projects', source: 'studio' });
  await turn1Started;
  await orch.runPrompt({ threadId: thread.id, prompt: 'also make it 3 bullet points', source: 'studio' });
  releaseTurn1();
  await run1;
  await new Promise((r) => setTimeout(r, 80));

  // Approval card is up: follow-up MUST NOT have been sent as the approval answer, and MUST still be parked
  assert.equal(promptsSeen.length, 1, 'follow-up must never answer a held approval card');
  const parked = orch.messageQueue.snapshot(thread.id).items;
  assert.equal(parked.length, 1, 'follow-up stays parked across the approval hold');
  assert.equal(parked[0].state, 'queued');
  assert.equal(parked[0].text, 'also make it 3 bullet points');

  // User approves ("Always allow"): Turn 2 resolves approval, then absorbs the parked follow-up in-turn
  const run2 = await orch.runPrompt({ threadId: thread.id, prompt: 'Always allow', source: 'studio' });
  assert.equal(run2.ok, true);
  assert.equal(promptsSeen.length, 3, 'Turn 2 resumed approval and continued with parked follow-up');
  assert.equal(promptsSeen[1], 'Always allow');
  assert.match(promptsSeen[2], /The user added: also make it 3 bullet points/);
  assert.match(promptsSeen[2], /Write a 400-word summary of our last 3 projects/);
  assert.match(promptsSeen[2], /Your unsent draft so far:\nThe Lazy Club, Pat Pet, and KuuKyaMal/);
  assert.equal(run2.assistantMsg?.content, '• The Lazy Club\n• Pat Pet\n• KuuKyaMal');
  await new Promise((r) => setTimeout(r, 40));
  assert.equal(orch.messageQueue.snapshot(thread.id).items.length, 0, 'parked follow-up cleared after being applied');
});
