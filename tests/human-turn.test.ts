import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { FollowThrough } from '../backend/follow-through.ts';
import { NimbusStore } from '../backend/store.ts';
import { NimbusOrchestrator } from '../backend/orchestrator.ts';

test('a whole conversation: it notes what is coming up, asks afterwards, and reads your answer as the answer', { skip: process.platform === 'win32' }, async (t) => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'nimbus-human-'));
  const bin = path.join(dir, '.local', 'bin');
  const seen = path.join(dir, 'seen.txt');
  await fs.mkdir(bin, { recursive: true });
  // A stand-in for the codex program: keeps what it was sent, and promises something when asked about a build
  await fs.writeFile(path.join(bin, 'codex'), `#!${process.execPath}
const fs = require('node:fs');
const text = fs.readFileSync(0, 'utf8');
fs.appendFileSync(${JSON.stringify(seen)}, text + '\\n=====\\n');
const say = (o) => console.log(JSON.stringify(o));
say({ type: 'thread.started', thread_id: 's1' });
say({ type: 'item.completed', item: { id: '1', type: 'agent_message', text: /nightly build/.test(text.slice(-900)) ? "It is still running. I'll check the build again tomorrow at 9am." : 'Noted, good luck.' } });
say({ type: 'turn.completed' });
`, { mode: 0o755 });
  const home = process.env.HOME;
  process.env.HOME = dir;
  const store = new NimbusStore(path.join(dir, 'data'));
  await store.load();
  store.updateSettings({ provider: 'cli-codex' });
  const hub = Object.assign(new EventEmitter(), { getAllTools: () => [], getSnapshot: () => ({ servers: [] }), getBuiltinMcpPath: () => path.join(dir, 'none.mjs') });
  const orch = new NimbusOrchestrator(store, hub as never);
  let clock = Date.now();
  const later: { at: string; threadId: string }[] = [];
  const keeper = new FollowThrough({ store: store as never, say: (f, text) => orch.checkIn(f, text), later: (x) => later.push(x), busy: () => false, now: () => clock });
  orch.followThrough = keeper;
  t.after(async () => {
    process.env.HOME = home;
    orch.agBot.stopInbox();
    await store.saveNow();
    await fs.rm(dir, { recursive: true, force: true });
  });
  const thread = store.getState().threads[0];
  const answers = () => thread.messages.filter((m) => m.role === 'assistant').length;
  const sent = async () => (await fs.readFile(seen, 'utf8')).split('\n=====\n').filter(Boolean);
  const turn = async (prompt: string) => {
    const before = answers();
    await orch.runPrompt({ threadId: thread.id, prompt, source: 'studio' });
    for (let i = 0; i < 400 && (answers() === before || orch.activeRuns.size); i += 1) await new Promise((r) => setTimeout(r, 25));
    assert.ok(answers() > before, `no answer to: ${prompt}`);
  };

  // 1. Something is coming up
  await turn('Please help me plan what to wear. I have a job interview tomorrow at 2pm.');
  assert.equal(keeper.waiting().length, 1);
  assert.match(keeper.waiting()[0].about, /interview/);

  // 2. It says when it will come back to something: that is kept
  await turn('Please look at why the nightly build is slow.');
  assert.equal(later.length, 1);
  assert.equal(later[0].threadId, thread.id);
  assert.equal(new Date(later[0].at).getHours(), 9);

  // 3. Nothing is said before its time; afterwards it asks once, in the same chat
  const count = thread.messages.length;
  keeper.tick();
  assert.equal(thread.messages.length, count);
  clock = Date.parse(keeper.waiting()[0].at) + 60_000;
  keeper.tick();
  keeper.tick();
  assert.equal(thread.messages.length, count + 1);
  const asked = thread.messages.at(-1)!;
  assert.equal(asked.role, 'assistant');
  assert.match(asked.content, /interview/);

  // 4. Your next words are the answer, and how you feel comes first
  await turn("It went badly, I didn't get the job. I'm so sad.");
  const last = (await sent()).at(-1)!;
  assert.match(last, /You (just )?asked[^\n]*interview/i);
  assert.match(last, /hard|feel|kind/i);
});
