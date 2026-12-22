import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { NimbusOrchestrator } from '../backend/orchestrator.ts';
import { NimbusStore } from '../backend/store.ts';
import { bubbles, pauseBefore, textingNote } from '../shared/texting.ts';

test('paragraphs become bubbles, four at most, and nothing is lost', () => {
  assert.deepEqual(bubbles('Hey!\n\nAll done.'), ['Hey!', 'All done.']);
  assert.deepEqual(bubbles('  '), []);
  assert.deepEqual(bubbles('a\n\nb\n\nc\n\nd\n\ne'), ['a', 'b', 'c', 'd\n\ne']);
});

test('a list stays with its line and code stays whole', () => {
  assert.deepEqual(bubbles('Three things:\n\n- one\n\n- two\n\nOk?'), ['Three things:\n- one\n- two', 'Ok?']);
  assert.equal(bubbles('```\na\n\nb\n```').length, 1);
});

test('the pause grows with the text but never drags', () => {
  assert.ok(pauseBefore('ok') < pauseBefore('x'.repeat(80)));
  assert.equal(pauseBefore('x'.repeat(5000)), 2500);
});

test('the note keeps the two addresses apart and never asks the bot to pass as a human', () => {
  assert.match(textingNote({ addresses: ['bot@example.com'], handle: 'me@example.com' }), /you text from bot@example\.com and I text from me@example\.com/);
  assert.match(textingNote({ addresses: [], self: true }), /texting myself/);
  assert.match(textingNote({ addresses: [] }), /never claim to be a human/);
});

test('the engine gets the texting note for a texted message only, and it is not in the chat', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nimbus-texting-'));
  const store = new NimbusStore(dir);
  await store.load();
  store.getState().settings.provider = 'antigravity-pro' as never;
  const orch = new NimbusOrchestrator(store, Object.assign(new EventEmitter(), { getAllTools: () => [], getSnapshot: () => ({ servers: [] }) }) as never);
  t.after(async () => { orch.agBot.stopInbox(); await store.saveNow(); fs.rmSync(dir, { recursive: true, force: true }); });
  const notes: string[] = [];
  orch.agBot.runTurn = (async (o: { accountsNote?: string }) => { notes.push(o.accountsNote || ''); throw new Error('stop here'); }) as never;
  const thread = store.getState().threads[0];
  const note = textingNote({ addresses: ['bot@example.com'], handle: 'me@example.com' });
  await orch.runPrompt({ prompt: 'sort the files in my downloads folder', threadId: thread.id, source: 'remote', note }).catch(() => {});
  await orch.runPrompt({ prompt: 'sort the files in my pictures folder', threadId: thread.id, source: 'studio' }).catch(() => {});
  assert.equal(notes.length, 2);
  assert.ok(notes[0].includes(note));
  assert.ok(!notes[1].includes('texting you'));
  assert.ok(!JSON.stringify(store.getState().threads).includes('texting you'));
});
