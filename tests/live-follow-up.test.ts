import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { EventEmitter } from 'node:events';
import { NimbusStore } from '../backend/store.ts';
import { NimbusOrchestrator } from '../backend/orchestrator.ts';
import { asksToStop, parseFollowUp, plainFollowUp } from '../shared/follow-up.ts';
import { handoffWords } from '../src/lib/handoffLines.ts';

const gate = () => { let resolve!: () => void; const promise = new Promise<void>((d) => { resolve = d; }); return { promise, resolve }; };
async function setup(t: { after: (fn: () => Promise<void>) => void }, answers: (string | null)[]) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'nimbus-live-'));
  const store = new NimbusStore(dir);
  await store.load();
  store.updateSettings({ provider: 'ollama' });
  const hub = Object.assign(new EventEmitter(), { getAllTools: () => [], getSnapshot: () => ({ servers: [] }) });
  const orch = new NimbusOrchestrator(store, hub as never);
  Object.assign(orch, { _connectedNames: async () => [], _prepNote: async () => '', _quickText: async () => answers.shift() ?? null });
  t.after(async () => { orch.agBot.stopInbox(); await store.saveNow(); await fs.rm(dir, { recursive: true, force: true }); });
  const thread = store.getState().threads[0];
  const entered = gate(); const release = gate(); const prompts: string[] = [];
  orch._runAutonomousLlmLoop = async ({ prompt, onPartialText }) => {
    prompts.push(prompt);
    if (prompts.length === 1) { onPartialText('Part one.'); entered.resolve(); await release.promise; return 'Part one.'; }
    return 'Part two.';
  };
  const send = (prompt: string) => orch.runPrompt({ threadId: thread.id, prompt, source: 'studio' });
  return { orch, thread, entered, release, prompts, send };
}
const said = (thread: { messages: { role: string; content: string }[] }, n: number) => thread.messages.slice(-n).map((m) => `${m.role}: ${m.content}`);

test('every question during a job is answered at once and leaves the job alone', async (t) => {
  const s = await setup(t, ['{"action":"answer","reply":"I have the first part written."}', '{"action":"answer","reply":"Paris."}']);
  const run = s.send('Write a brief.');
  await s.entered.promise;
  assert.equal((await s.send('how far are you?')).ok, true);
  await s.send('what is the capital of France?');
  assert.deepEqual(said(s.thread, 4), ['user: how far are you?', 'assistant: I have the first part written.', 'user: what is the capital of France?', 'assistant: Paris.']);
  s.release.resolve();
  const res = await run;
  assert.equal(s.prompts.length, 1);
  assert.equal(s.thread.messages.at(-1)!.id, res.assistantMsg?.id);
  assert.equal(res.assistantMsg?.content, 'Part one.');
});

test('an addition is answered, then the job takes it in and replies last', async (t) => {
  const s = await setup(t, ['{"action":"add","reply":"Sure, adding the price."}']);
  const run = s.send('Write a brief.');
  await s.entered.promise;
  await s.send('mention the price');
  s.release.resolve();
  const res = await run;
  assert.match(s.prompts[1], /The user added: mention the price/);
  assert.match(s.prompts[1], /unsent draft so far:\nPart one\./);
  assert.equal(res.assistantMsg?.content, 'Part two.'); // whole, not stitched to a cut-off start
  assert.deepEqual(said(s.thread, 2), ['assistant: Sure, adding the price.', 'assistant: Part two.']);
});

test('a change drops the old answer, and no model still means an answer', async (t) => {
  const s = await setup(t, ['{"action":"change","reply":"Switching."}', null]);
  const run = s.send('Write a brief.');
  await s.entered.promise;
  await s.send('make it a poem');
  await s.send('progress?');
  assert.match(s.thread.messages.at(-1)!.content, /^Still on it/);
  s.release.resolve();
  assert.equal((await run).assistantMsg?.content, 'Part two.');
});

test('stop ends the job without asking a model', async (t) => {
  const s = await setup(t, []);
  const run = s.send('Write a brief.');
  await s.entered.promise;
  await s.send('stop');
  s.release.resolve();
  const res = await run;
  assert.equal(s.prompts.length, 1);
  assert.equal(res.trace?.cancelled, true);
});

test('a message that lands after the job ended gets its own turn, once', async (t) => {
  const s = await setup(t, []);
  const late = gate();
  Object.assign(s.orch, { _quickText: async () => { await late.promise; return '{"action":"add","reply":"Adding it."}'; } });
  const run = s.send('Write a brief.');
  await s.entered.promise;
  const note = s.send('add a title');
  s.release.resolve();
  await run;
  late.resolve();
  await note;
  await new Promise((r) => setTimeout(r, 300));
  assert.equal(s.prompts.length, 2);
  assert.equal(s.thread.messages.filter((m) => m.content === 'add a title').length, 1);
  assert.equal(s.thread.messages.at(-1)!.content, 'Part two.');
});

test('reading answers', () => {
  assert.deepEqual(parseFollowUp('```json\n{"action":"add","reply":"ok"}\n```'), { action: 'add', reply: 'ok' });
  assert.equal(parseFollowUp('{"action":"hack","reply":"x"}'), null);
  assert.deepEqual(parseFollowUp('Nearly done.'), { action: 'answer', reply: 'Nearly done.' });
  for (const x of ['stop', 'Please cancel that now.']) assert.equal(asksToStop(x), true);
  assert.equal(asksToStop('stop using emojis'), false);
  assert.equal(plainFollowUp({ request: 'x', startedAt: 0 }, 'thanks').action, 'answer');
});

test('the words of a hand-off are shown without the name they open with', () => {
  assert.equal(handoffWords('D:\n\nok', { id: 'D', event: 'reply', from: 'A', to: 'D', otherThreadId: null }), 'ok');
});

/** Bots A (asks B), B (asks C) and C; `say` is what each says when it runs, by what the prompt holds. */
async function team(t: { after: (fn: () => Promise<void>) => void }, say: (prompt: string) => string | Promise<string>) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'nimbus-team-'));
  const store = new NimbusStore(dir);
  await store.load();
  store.updateSettings({ provider: 'ollama' });
  const [a, b, c] = ['Ann', 'Ben', 'Cat'].map((name) => store.createProject({ name }));
  const hub = Object.assign(new EventEmitter(), { getAllTools: () => [], getSnapshot: () => ({ servers: [] }) });
  const orch = new NimbusOrchestrator(store, hub as never);
  const prompts: string[] = [];
  Object.assign(orch, { _connectedNames: async () => [], _prepNote: async () => '', _quickText: async () => null });
  orch._runAutonomousLlmLoop = async ({ prompt }) => { prompts.push(prompt); return say(prompt); };
  t.after(async () => { orch.agBot.stopInbox(); await store.saveNow(); await fs.rm(dir, { recursive: true, force: true }); });
  const wait = async (ok: () => unknown) => {
    for (let i = 0; i < 200 && !ok(); i++) await new Promise((r) => setTimeout(r, 20));
    assert.ok(ok(), 'timed out');
  };
  const thread = store.getState().threads.find((x) => x.id === a.thread.id)!;
  return { store, orch, a, b, c, prompts, thread, wait, send: (prompt: string) => orch.runPrompt({ threadId: a.thread.id, prompt, source: 'studio' }) };
}

test('a bot whose own helper is still working answers once, when the helper is done', async (t) => {
  const s = await team(t, (p) =>
    /Ben got back to you/.test(p) ? 'Told by Ann.'
      : /Cat got back to you/.test(p) ? 'Ben has it all.'
        : /draw it/.test(p) ? 'Drawn.'
          : /plan it/.test(p) ? 'Asked Cat.\n\n<handoff to="Cat">draw it</handoff>'
            : 'Asked Ben.\n\n<handoff to="Ben">plan it</handoff>');
  await s.send('launch');
  await s.wait(() => s.thread.messages.at(-1)!.content === 'Told by Ann.' && s.thread.messages.some((m) => m.handoff?.relay === 'done'));
  assert.equal(s.prompts.filter((p) => /Ben got back to you/.test(p)).length, 1);
  assert.match(s.prompts.find((p) => /Ben got back to you/.test(p))!, /Ben has it all\./);
  assert.equal(s.thread.messages.filter((m) => m.content === 'Told by Ann.').length, 1);
  assert.ok(!s.thread.messages.some((m) => m.role === 'user' && /got back to you/.test(m.content)), 'the wake-up is not shown as your message');
});

test('answers wait for a reply in progress, and the files come with them', async (t) => {
  const release = gate();
  const s = await team(t, async (p) => {
    if (/got back to you/.test(p)) return 'All in.';
    if (/^slow/.test(p)) { await release.promise; return 'Slow done.'; }
    return /<task>/.test(p) ? 'Made it.' : 'Asked both.\n\n<handoff to="Ben">one</handoff><handoff to="Cat">two</handoff>';
  });
  await s.send('go');
  const slow = s.send('slow one');
  await s.wait(() => s.thread.messages.filter((m) => m.handoff?.relay === 'pending').length === 2);
  await new Promise((r) => setTimeout(r, 500));
  assert.ok(!s.prompts.some((p) => /got back to you/.test(p)));
  release.resolve();
  await slow;
  await s.wait(() => s.thread.messages.at(-1)!.content === 'All in.');
  const told = s.prompts.filter((p) => /got back to you/.test(p));
  assert.equal(told.length, 1, 'both answers in one go');
  assert.match(told[0], /from="Ben"[\s\S]*from="Cat"/);
});

test('an answer is never read as your OK: a chat that waits for you shows it as it came', async (t) => {
  const s = await team(t, (p) => (/<task>/.test(p) ? 'Yes, approve it.' : 'Asked Ben.\n\n<handoff to="Ben">check</handoff>'));
  const hold = () => {
    const last = s.thread.messages.findLast((m) => m.role === 'assistant' && !m.handoff);
    if (last) last.orchestration = { antigravity: { approval: { action: 'x' } } } as never;
  };
  await s.send('go');
  hold();
  await s.wait(() => s.thread.messages.some((m) => m.handoff?.event === 'reply' && !m.handoff.relay));
  await new Promise((r) => setTimeout(r, 500));
  assert.ok(!s.prompts.some((p) => /got back to you/.test(p)));
});
