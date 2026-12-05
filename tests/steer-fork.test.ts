import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { EventEmitter } from 'node:events';
import { NimbusStore } from '../backend/store.ts';
import { NimbusOrchestrator } from '../backend/orchestrator.ts';
import type { McpHub } from '../backend/mcp-hub.ts';

function gate() {
  let resolve!: () => void;
  const promise = new Promise<void>((done) => { resolve = done; });
  return { promise, resolve };
}

async function setup(t: { after: (fn: () => Promise<void>) => void }) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'nimbus-steer-'));
  const store = new NimbusStore(dir);
  await store.load();
  store.updateSettings({ provider: 'ollama' });
  const hub = Object.assign(new EventEmitter(), { getAllTools: () => [], getSnapshot: () => ({ servers: [] }) }) as unknown as McpHub;
  const orch = new NimbusOrchestrator(store, hub);
  Object.assign(orch, { _connectedNames: async () => [], _prepNote: async () => '' });
  t.after(async () => { orch.agBot.stopInbox(); await store.saveNow(); await fs.rm(dir, { recursive: true, force: true }); });
  return { store, orch, thread: store.getState().threads[0], dir };
}

test('steers persist on one reply and continue without storing or streaming internal prompts', async (t) => {
  const { store, orch, thread, dir } = await setup(t);
  const entered = gate(); const release = gate();
  const prompts: string[] = []; const streams: string[] = [];
  orch.on('orchestrator:event', (event) => { if (event.type === 'stream') streams.push(event.text); });
  orch._runAutonomousLlmLoop = async ({ prompt, onPartialText }) => {
    prompts.push(prompt);
    if (prompts.length === 1) { onPartialText('First part.'); entered.resolve(); await release.promise; return 'First part.'; }
    assert.match(prompt, /tech only/); assert.match(prompt, /keep it short/);
    onPartialText('Only the relevant details.'); return 'Only the relevant details.';
  };
  const run = orch.runPrompt({ threadId: thread.id, prompt: 'Write a brief.', source: 'test' });
  await entered.promise;
  const a = orch.steerTurn(thread.id, ' also tech only ', { clientId: 'note-a' });
  const b = orch.steerTurn(thread.id, 'and keep it short', { clientId: 'note-b' });
  assert.equal(a.ok, true); assert.equal(b.ok, true);
  if (!a.ok || !b.ok) assert.fail('notes should be accepted');
  assert.equal(a.messageId, b.messageId);
  assert.equal(thread.messages.at(-1)!.id, a.messageId);
  assert.deepEqual(thread.messages.at(-1)!.steers?.map((note) => note.text), ['also tech only', 'and keep it short']);
  assert.equal(a.steer.clientId, 'note-a');
  assert.equal(a.steer.kind, 'add');
  assert.equal(a.steer.offset, 'First part.'.length);
  assert.ok(Date.parse(a.steer.at));
  await store.saveNow();
  assert.equal(JSON.parse(await fs.readFile(path.join(dir, 'nimbus-state.json'), 'utf8')).threads.find((item: { id: string }) => item.id === thread.id).messages.at(-1).steers.length, 2);
  release.resolve();
  const result = await run;
  assert.equal(result.ok, true);
  assert.equal(result.assistantMsg?.id, a.messageId);
  assert.equal(thread.messages.filter((message) => message.role === 'assistant' && message.id === a.messageId).length, 1);
  assert.equal(result.assistantMsg?.content, 'First part.\n\nOnly the relevant details.');
  assert.equal(prompts.length, 2);
  assert.ok(!thread.messages.some((message) => message.content.includes('The user added:')));
  assert.ok(streams.every((text) => !text.includes('The user added:')));
  assert.deepEqual(orch.steerTurn(thread.id, 'late'), { ok: false, reason: 'not_running' });
});

test('native redirect interrupts immediately and replaces old text in the same conversation and reply', async (t) => {
  const { store, orch, thread } = await setup(t);
  store.updateSettings({ provider: 'antigravity-pro' });
  const entered = gate(); const release = gate();
  let calls = 0; let interrupted = false;
  orch.agBot.runTurn = async (options) => {
    calls++;
    if (calls === 1) {
      options.registerCancel?.(() => { interrupted = true; });
      options.onText?.('Checked the first item.');
      options.onToolCall?.({ id: 'read-1', step: 1, name: 'read_file', args: { Path: 'example' } });
      entered.resolve(); await release.promise;
      options.onText?.('LATE OLD ANSWER that must not reappear.');
      options.onToolResult?.({ status: 'done', output: 'read', name: 'read_file', args: {}, id: 'tool' } as never);
      assert.equal(interrupted, true);
    } else {
      assert.equal(options.threadKey, thread.id);
      assert.match(options.prompt, /focus on tomorrow/);
    }
    return { text: calls === 1 ? '_Stopped._' : 'Tomorrow is the focus.', conversationId: 'same-conversation', reused: calls > 1, tokens: { input: 0, output: 0, cacheRead: 0 }, pending: false, cancelled: interrupted, checklist: [], approval: null, model: null, routing: null } as never;
  };
  const run = orch.runPrompt({ threadId: thread.id, prompt: 'Check my notes.', source: 'test' });
  await entered.promise;
  const accepted = orch.steerTurn(thread.id, 'focus on tomorrow', { clientId: 'redirect-1' });
  assert.equal(interrupted, true, 'interrupt before any tool completion callback');
  assert.equal(thread.messages.at(-1)?.content, '');
  if (!accepted.ok) assert.fail('redirect was not accepted');
  assert.equal(accepted.steer.kind, 'redirect');
  assert.equal(accepted.steer.offset, 0);
  release.resolve();
  const result = await run;
  assert.equal(calls, 2);
  assert.equal(result.assistantMsg?.id, accepted.ok ? accepted.messageId : 'not accepted');
  assert.match(result.assistantMsg!.content, /Tomorrow is the focus/);
  assert.equal(result.assistantMsg!.content, 'Tomorrow is the focus.');
  assert.doesNotMatch(result.assistantMsg!.content, /Stopped|The user added|Checked the first item|LATE OLD/);
});

test('native add preserves the offset and interrupts even when cancellation registers after the note', async (t) => {
  const { store, orch, thread } = await setup(t);
  store.updateSettings({ provider: 'antigravity-pro' });
  const entered = gate(); const release = gate(); let calls = 0; let interrupted = false;
  orch.agBot.runTurn = async (options) => {
    calls++;
    if (calls === 1) {
      options.onText?.('Already shown.'); entered.resolve(); await release.promise;
      options.registerCancel?.(() => { interrupted = true; });
      assert.equal(interrupted, true);
    } else {
      assert.match(options.prompt, /The user added: also add the year/);
      assert.match(options.prompt, /Already shown/);
    }
    return { text: calls === 1 ? '_Stopped._' : 'The year is 1965.', conversationId: 'same', tokens: { input: 0, output: 0, cacheRead: 0 }, pending: false, cancelled: calls === 1, checklist: [], approval: null, model: null } as never;
  };
  const run = orch.runPrompt({ threadId: thread.id, prompt: 'Tell me about Dune.', source: 'test' });
  await entered.promise;
  const note = orch.steerTurn(thread.id, 'also add the year', { clientId: 'year-note' });
  assert.equal(note.ok, true);
  if (!note.ok) assert.fail('add was not accepted');
  assert.equal(note.steer.offset, 'Already shown.'.length);
  assert.equal(note.steer.kind, 'add');
  assert.equal(note.steer.clientId, 'year-note');
  release.resolve(); const result = await run;
  assert.equal(result.assistantMsg?.id, note.messageId);
  assert.equal(result.assistantMsg?.content, 'Already shown.\n\nThe year is 1965.');
});

test('a note during resumed native startup still reaches the new cancellation callback', async (t) => {
  const { store, orch, thread } = await setup(t);
  store.updateSettings({ provider: 'antigravity-pro' });
  const firstEntered = gate(); const firstRelease = gate();
  const resumedEntered = gate(); const resumedRelease = gate();
  let calls = 0; let firstCancelled = false; let resumedCancelled = false;
  orch.agBot.runTurn = async (options) => {
    calls++;
    if (calls === 1) {
      options.registerCancel?.(() => { firstCancelled = true; }); firstEntered.resolve(); await firstRelease.promise;
    } else if (calls === 2) {
      resumedEntered.resolve(); await resumedRelease.promise;
      options.registerCancel?.(() => { resumedCancelled = true; });
    }
    return { text: calls < 3 ? '_Stopped._' : 'Only the final answer.', conversationId: 'same', tokens: { input: 0, output: 0, cacheRead: 0 }, pending: false, cancelled: calls < 3, checklist: [], approval: null, model: null } as never;
  };
  const run = orch.runPrompt({ threadId: thread.id, prompt: 'First topic.', source: 'test' });
  await firstEntered.promise;
  orch.steerTurn(thread.id, 'actually second topic');
  assert.equal(firstCancelled, true);
  firstRelease.resolve(); await resumedEntered.promise;
  orch.steerTurn(thread.id, 'actually final topic');
  resumedRelease.resolve(); const result = await run;
  assert.equal(resumedCancelled, true);
  assert.equal(calls, 3);
  assert.equal(result.assistantMsg?.content, 'Only the final answer.');
});

for (const kind of ['redirect', 'add'] as const) {
  test(`API ${kind} aborts in-flight streaming promptly and keeps only the intended text`, async (t) => {
    const { orch, thread } = await setup(t);
    const entered = gate(); let calls = 0; let aborted = false;
    const oldText = 'OLD DUNE ANSWER.';
    orch.on('orchestrator:event', (event) => { if (event.type === 'stream' && event.text === oldText) entered.resolve(); });
    t.mock.method(globalThis, 'fetch', async (_url: Parameters<typeof fetch>[0], init?: Parameters<typeof fetch>[1]) => {
      calls++;
      if (calls === 1) {
        return new Response(new ReadableStream({ start(controller) {
          controller.enqueue(new TextEncoder().encode(`data: ${JSON.stringify({ choices: [{ delta: { content: oldText } }] })}\n\n`));
          init?.signal?.addEventListener('abort', () => { aborted = true; controller.error(new DOMException('Cancelled', 'AbortError')); }, { once: true });
        } }), { headers: { 'content-type': 'text/event-stream' } });
      }
      const body = JSON.parse(String(init?.body));
      const instruction = body.messages.at(-1).content;
      if (kind === 'redirect') {
        assert.match(instruction, /^The user changed their request to: scratch that tell me Star Wars instead\. Answer only the new request\. Do not include the earlier answer\./);
        assert.doesNotMatch(instruction, /OLD DUNE ANSWER/);
        assert.equal(body.messages.filter((message: { role: string }) => message.role === 'user').length, 1);
      } else assert.match(instruction, /The user added: also add the year/);
      const text = kind === 'redirect' ? 'Star Wars is the new topic.' : 'The year is 1965.';
      return new Response(`data: ${JSON.stringify({ choices: [{ delta: { content: text } }] })}\n\ndata: [DONE]\n\n`, { headers: { 'content-type': 'text/event-stream' } });
    });
    const run = orch.runPrompt({ threadId: thread.id, prompt: 'tell me the origins of Dune', source: 'test' });
    await entered.promise;
    const note = orch.steerTurn(thread.id, kind === 'redirect' ? 'scratch that tell me Star Wars instead' : 'also add the year');
    assert.equal(aborted, true);
    if (!note.ok) assert.fail('steer was not accepted');
    assert.equal(note.steer.kind, kind);
    assert.equal(note.steer.offset, kind === 'redirect' ? 0 : oldText.length);
    assert.ok(note.steer.clientId, 'two-argument callers get a generated ID');
    assert.equal(thread.messages.at(-1)?.content, kind === 'redirect' ? '' : oldText);
    const result = await run;
    assert.equal(calls, 2);
    assert.equal(result.assistantMsg?.id, note.messageId);
    assert.equal(result.assistantMsg?.content, kind === 'redirect' ? 'Star Wars is the new topic.' : `${oldText}\n\nThe year is 1965.`);
    assert.ok(thread.messages.every((message) => !message.content.includes('The user changed their request to:')));
  });
}

test('stop keeps saved notes but never starts a steering continuation', async (t) => {
  const { orch, thread } = await setup(t);
  const entered = gate(); const release = gate(); let calls = 0;
  orch._runAutonomousLlmLoop = async () => { calls++; entered.resolve(); await release.promise; return 'Stopped.'; };
  const run = orch.runPrompt({ threadId: thread.id, prompt: 'Plan the trip.', source: 'test' });
  await entered.promise;
  assert.equal(orch.steerTurn(thread.id, 'shorter').ok, true);
  assert.equal(orch.cancelActiveRun(thread.id).stopped, true);
  assert.deepEqual(orch.steerTurn(thread.id, 'after stop'), { ok: false, reason: 'not_running' });
  release.resolve(); await run;
  assert.equal(calls, 1);
  assert.equal(thread.messages.at(-1)!.steers?.[0].text, 'shorter');
});

test('stop during native startup is delivered when its cancel callback becomes available', async (t) => {
  const { store, orch, thread } = await setup(t);
  store.updateSettings({ provider: 'antigravity-pro' });
  const entered = gate(); const release = gate(); let cancelled = false;
  orch.agBot.runTurn = async (options) => {
    entered.resolve(); await release.promise;
    options.registerCancel?.(() => { cancelled = true; });
    assert.equal(cancelled, true);
    return { text: 'Stopped.', conversationId: 'startup', tokens: { input: 0, output: 0, cacheRead: 0 }, pending: false, cancelled: true, checklist: [], approval: null, model: null } as never;
  };
  const run = orch.runPrompt({ threadId: thread.id, prompt: 'Plan the trip.', source: 'test' });
  await entered.promise;
  assert.equal(orch.cancelActiveRun(thread.id).stopped, true);
  release.resolve(); await run;
  assert.equal(cancelled, true);
});

test('API steering is injected after the current tool and skips stale remaining tool calls', async (t) => {
  const { orch, thread } = await setup(t);
  Object.assign(orch.mcpHub, { getAllTools: () => [
    { fullName: 'read-first', name: 'os_fs_read', serverId: 'nimbus-os-control', risk: 'safe' },
    { fullName: 'write-second', name: 'os_fs_write', serverId: 'nimbus-os-control', risk: 'write' },
  ] });
  const executed: string[] = [];
  orch._executeTracedTool = async ({ toolName }) => {
    executed.push(toolName);
    assert.equal(orch.steerTurn(thread.id, 'also keep all files unchanged and keep the word API').ok, true);
    return { text: 'Read the file.' };
  };
  let calls = 0;
  t.mock.method(globalThis, 'fetch', async (_url: Parameters<typeof fetch>[0], init?: Parameters<typeof fetch>[1]) => {
    calls++;
    const body = JSON.parse(String(init?.body));
    if (calls > 1) {
      assert.ok(body.messages.some((message: { role: string; content: string }) => message.role === 'user' && message.content.includes('also keep all files unchanged')));
      assert.ok(body.messages.some((message: { role: string; content: string }) => message.role === 'tool' && message.content.startsWith('Not executed:')));
    }
    const delta = calls === 1
      ? { tool_calls: [
          { index: 0, id: 'first', function: { name: 'read-first', arguments: '{}' } },
          { index: 1, id: 'second', function: { name: 'write-second', arguments: '{}' } },
        ] }
      : { content: 'The API stays unchanged.' };
    return new Response(`data: ${JSON.stringify({ choices: [{ delta }] })}\n\ndata: [DONE]\n\n`, { headers: { 'content-type': 'text/event-stream' } });
  });
  const result = await orch.runPrompt({ threadId: thread.id, prompt: 'Review my notes.', source: 'test' });
  assert.equal(result.ok, true);
  assert.deepEqual(executed, ['os_fs_read']);
  assert.equal(calls, 2);
  assert.equal(result.assistantMsg?.content, 'The API stays unchanged.');
  assert.equal(result.assistantMsg?.steers?.[0].text, 'also keep all files unchanged and keep the word API');
});

test('steering never supplies an answer to a held permission request', async (t) => {
  const { store, orch, thread } = await setup(t);
  store.updateSettings({ provider: 'antigravity-pro' });
  const entered = gate(); const release = gate(); let calls = 0;
  orch.agBot.runTurn = async () => {
    calls++; entered.resolve(); await release.promise;
    return { text: 'May I send this?', conversationId: 'permission', tokens: { input: 0, output: 0, cacheRead: 0 }, pending: false, cancelled: false, checklist: [], approval: { id: 'held' }, question: null, model: null } as never;
  };
  const run = orch.runPrompt({ threadId: thread.id, prompt: 'Prepare a note.', source: 'test' });
  await entered.promise;
  assert.equal(orch.steerTurn(thread.id, 'shorter wording').ok, true);
  release.resolve(); const result = await run;
  assert.equal(calls, 1, 'a nudge is not permission to resume');
  assert.equal(result.trace.antigravity?.approval?.id, 'held');
  assert.equal(result.assistantMsg?.steers?.[0].text, 'shorter wording');
});

test('immediate queued send from completion cannot lose the new run or its cancel callback', async (t) => {
  const { orch, thread } = await setup(t);
  const secondEntered = gate(); const releaseSecond = gate();
  let calls = 0; let queued: ReturnType<typeof orch.runPrompt> | undefined;
  orch._runAutonomousLlmLoop = async () => { calls++; if (calls === 2) { secondEntered.resolve(); await releaseSecond.promise; } return 'Finished.'; };
  orch.on('orchestrator:event', (event) => {
    if (event.type === 'run_complete' && !queued) queued = orch.runPrompt({ threadId: thread.id, prompt: 'Queued follow-up.', source: 'test' });
  });
  const first = await orch.runPrompt({ threadId: thread.id, prompt: 'First task.', source: 'test' });
  await secondEntered.promise;
  assert.notEqual(orch.activeRuns.get(thread.id)?.runId, first.trace.runId);
  assert.equal(orch._cancelByThread.has(thread.id), true);
  await assert.rejects(orch.runPrompt({ threadId: thread.id, prompt: 'Overlapping task.', source: 'test' }), /already running/);
  assert.equal(orch.cancelActiveRun(thread.id).stopped, true);
  releaseSecond.resolve(); await queued;
  assert.equal(orch.activeRuns.has(thread.id), false);
});

test('fork snapshots the inclusive boundary, independent IDs, links and persisted metadata', async (t) => {
  const { store, thread, dir } = await setup(t);
  thread.title = 'Original';
  const first = store.appendMessage(thread.id, { role: 'user', content: 'First' })!;
  const selected = store.appendMessage(thread.id, { role: 'assistant', content: 'Second', attachments: [{ name: 'a.pdf' }], orchestration: { runId: 'old-run', antigravity: { conversationId: 'old-session', pending: true, question: true, approval: { id: 'old-approval' } } } })!;
  selected.steers = [{ text: 'note', at: '2026-12-05T00:00:00Z' }];
  store.appendMessage(thread.id, { role: 'user', content: 'Excluded' });
  const id = store.forkThread(thread.id, selected.id);
  const branch = store.getState().threads.find((item) => item.id === id)!;
  assert.equal(branch.parentThreadId, thread.id);
  assert.equal(branch.forkedFromMessageId, selected.id);
  assert.equal(branch.title, 'Original (branch)');
  assert.equal(store.getState().activeThreadId, id);
  assert.deepEqual(branch.messages.map((message) => message.content), [first.content, selected.content]);
  assert.ok(branch.messages.every((message) => !thread.messages.some((original) => original.id === message.id)));
  branch.messages[1].steers![0].text = 'changed';
  (branch.messages[1].attachments![0] as { name: string }).name = 'changed';
  assert.equal(selected.steers[0].text, 'note');
  assert.deepEqual(selected.attachments, [{ name: 'a.pdf' }]);
  const trace = branch.messages[1].orchestration as { runId: string; antigravity: Record<string, unknown> };
  assert.notEqual(trace.runId, 'old-run');
  assert.equal(trace.antigravity.conversationId, undefined);
  assert.equal(trace.antigravity.approval, null);
  assert.equal(trace.antigravity.pending, false);
  assert.equal((branch as unknown as { cliSessions?: unknown }).cliSessions, undefined);
  await store.saveNow();
  const reloaded = new NimbusStore(dir); await reloaded.load();
  assert.equal(reloaded.getState().threads.find((item) => item.id === id)?.parentThreadId, thread.id);
  const count = store.getState().threads.length;
  assert.throws(() => store.forkThread(thread.id, 'missing'), /Message not found/);
  assert.throws(() => store.forkThread('missing', selected.id), /Chat not found/);
  assert.equal(store.getState().threads.length, count);
});


test('renderer options object stores canonical client ID, position and classified kind', async (t) => {
  const { orch, thread } = await setup(t);
  const entered = gate(); const release = gate();
  orch._runAutonomousLlmLoop = async ({ onPartialText }) => {
    onPartialText('Already shown.'); entered.resolve(); await release.promise; return 'New answer.';
  };
  const run = orch.runPrompt({ threadId: thread.id, prompt: 'Original request.', source: 'test' });
  await entered.promise;
  try {
    const add = orch.steerTurn(thread.id, 'also add the year', { clientId: 'renderer-add', offset: 3 });
    assert.equal(add.ok, true);
    if (!add.ok) assert.fail('renderer-shaped note must be accepted');
    assert.equal(add.steer.clientId, 'renderer-add');
    assert.equal(add.steer.offset, 3);
    assert.equal(add.steer.kind, 'add');
    const redirect = orch.steerTurn(thread.id, 'scratch that, Star Wars instead', { clientId: 'renderer-redirect', offset: 99 });
    assert.equal(redirect.ok, true);
    if (!redirect.ok) assert.fail('redirect must be accepted');
    assert.equal(redirect.steer.offset, 0);
    assert.equal(redirect.steer.kind, 'redirect');
    assert.deepEqual(thread.messages.at(-1)!.steers, [add.steer, redirect.steer]);
    for (const offset of [-1, 1.5, NaN, Infinity]) {
      assert.throws(() => orch.steerTurn(thread.id, 'also a note', { offset }), /position is invalid/);
    }
    assert.throws(() => orch.steerTurn(thread.id, 'also a note', { clientId: '' }), /note ID is invalid/);
  } finally {
    release.resolve(); await run;
  }
});
