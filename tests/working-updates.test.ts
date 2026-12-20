import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { splitUpdates, UPDATE_RULE } from '../shared/updates.ts';
import { buildFollowUpMessage, buildPersonaPreamble } from '../backend/antigravity-bot/persona.ts';
import { NimbusStore } from '../backend/store.ts';
import { NimbusOrchestrator } from '../backend/orchestrator.ts';

test('updates are split from the answer, and the newest one counts', () => {
  assert.deepEqual(splitUpdates('<update>Looking.</update>\n<update>Found it,\nfixing.</update>\nAll fixed.'), { text: 'All fixed.', update: 'Found it, fixing.' });
  assert.deepEqual(splitUpdates('Plain answer with a < b.'), { text: 'Plain answer with a < b.', update: '' });
  assert.deepEqual(splitUpdates('<update></update>Hi'), { text: 'Hi', update: '' });
});

test('a half-written or unclosed update shows its words, and never hides the answer below it', () => {
  assert.deepEqual(splitUpdates('<update>Looking at the ru'), { text: '', update: 'Looking at the ru' });
  assert.deepEqual(splitUpdates('<update>Looking.</upd'), { text: '', update: 'Looking.' });
  assert.deepEqual(splitUpdates('<update>Looking.\n\nThe answer.'), { text: 'The answer.', update: 'Looking.' });
});

test('every engine is told to speak first, in new chats and old ones', () => {
  for (const engine of ['antigravity', 'cli'] as const) assert.ok(buildPersonaPreamble({ engine }).includes(UPDATE_RULE));
  assert.ok(buildFollowUpMessage({ prompt: 'Hi' }).includes(UPDATE_RULE));
});

test('a ChatGPT bot speaks first too, and an update alone is asked for its answer', { skip: process.platform === 'win32' }, async (t) => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'nimbus-updates-'));
  const bin = path.join(dir, '.local', 'bin');
  await fs.mkdir(bin, { recursive: true });
  // A stand-in for the codex program: an update and nothing else first, the answer when asked again
  await fs.writeFile(path.join(bin, 'codex'), `#!${process.execPath}
const fs = require('node:fs');
const text = fs.readFileSync(0, 'utf8');
const say = (o) => console.log(JSON.stringify(o));
say({ type: 'thread.started', thread_id: 's1' });
say({ type: 'item.completed', item: { id: '1', type: 'agent_message', text: /seen no answer to it/.test(text) ? 'A setting is missing.' : "<update>I'll look at the failed runs first.</update>" } });
say({ type: 'turn.completed' });
`, { mode: 0o755 });
  const home = process.env.HOME;
  process.env.HOME = dir;
  const store = new NimbusStore(path.join(dir, 'data'));
  await store.load();
  store.updateSettings({ provider: 'cli-codex' });
  const hub = Object.assign(new EventEmitter(), { getAllTools: () => [], getSnapshot: () => ({ servers: [] }), getBuiltinMcpPath: () => path.join(dir, 'none.mjs') });
  const orch = new NimbusOrchestrator(store, hub as never);
  t.after(async () => {
    process.env.HOME = home;
    orch.agBot.stopInbox();
    await store.saveNow();
    await fs.rm(dir, { recursive: true, force: true });
  });
  const shown: string[] = [];
  orch.on('orchestrator:event', (ev: { type: string; text?: string }) => { if (ev.type === 'stream' && ev.text) shown.push(ev.text); });
  const thread = store.getState().threads[0];
  const answer = () => thread.messages.filter((m) => m.role === 'assistant').at(-1)?.content;
  const before = answer();
  await orch.runPrompt({ threadId: thread.id, prompt: 'Summarize why the nightly checks on my project keep failing.', source: 'studio' });
  // The main bot works in the background: wait for what it saves in the chat
  for (let i = 0; i < 400 && answer() === before; i += 1) await new Promise((r) => setTimeout(r, 25));
  assert.equal(shown[0], "I'll look at the failed runs first.");
  assert.equal(answer(), 'A setting is missing.');
});
