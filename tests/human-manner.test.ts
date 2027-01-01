import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { buildPersonaPreamble } from '../backend/antigravity-bot/persona.ts';
import { MemoryBank } from '../backend/memory-bank.ts';
import { MemoryCare } from '../backend/memory-care.ts';
import { MANNER_RULE } from '../shared/manner.ts';
import { tidy, type Remembered } from '../shared/memory-tidy.ts';
import { peopleIn } from '../shared/people.ts';
import { moodNote, pickUpNote } from '../shared/reading-you.ts';

test('reads the person, and says nothing when nothing stands out', () => {
  assert.match(moodNote('chief is still silent, this sucks', []), /fed up/);
  assert.match(moodNote('I need the slides asap', []), /hurry/);
  assert.match(moodNote('I got the job!!', []), /good news/);
  const hard = moodNote('my dog died, can you cancel my meetings quickly!', []);
  assert.match(hard, /hard time/);
  assert.doesNotMatch(hard, /hurry|good news/);
  for (const t of ['What is the weather in Tokyo today?', 'Summarize this file', 'make the button blue', 'Send a test alert right now', 'ask the others to work faster', 'use everything I told you last week', 'what is connected right now?', 'translate "I am so sad that you died" to French']) assert.equal(moodNote(t, []), '', t);
});

test('the same question again means the answer did not help', () => {
  const before = [{ role: 'user', content: 'why does the export button crash' }, { role: 'assistant', content: 'Fixed.' }];
  assert.match(moodNote('the export button crash again please', before), /ask this again/);
  assert.equal(moodNote('now add an import button', before), '');
  assert.equal(moodNote('set an alarm for 3 minutes', [{ role: 'user', content: 'set an alarm for 3 minutes now' }]), '');
});

test('back after a while: carries on from what was open', () => {
  const now = new Date(2027, 0, 6, 9, 0);
  const at = (h: number) => new Date(now.getTime() - h * 3600_000).toISOString();
  const open = pickUpNote([{ role: 'user', content: 'plan the trip', createdAt: at(50) }, { role: 'assistant', content: 'Here is a plan. Should I book the hotel?', createdAt: at(49) }], now);
  assert.match(open, /2 days ago/);
  assert.match(open, /Should I book the hotel\?/);
  assert.equal(pickUpNote([{ role: 'assistant', content: 'Done.', createdAt: at(1) }], now), '');
  assert.equal(pickUpNote([], now), '');
});

test('people you mention are remembered by who they are', () => {
  assert.deepEqual(peopleIn('Send it to my manager Minh Tran please'), ["Minh Tran is the user's manager."]);
  assert.deepEqual(peopleIn('Anna is my sister'), ["Anna is the user's sister."]);
  for (const t of ['my friend is coming', 'He is my boss', 'my designer Figma file', 'This is my client']) assert.deepEqual(peopleIn(t), [], t);
});

const mem = (id: string, text: string, day: number, more: Partial<Remembered> = {}): Remembered => ({ id, text, origin: 'automatic', userControlled: false, createdAt: new Date(2026, 11, day).toISOString(), updatedAt: new Date(2026, 11, day).toISOString(), ...more });

test('memories are kept true: the newest wins, what passed goes, and yours stays', () => {
  const now = new Date(2027, 0, 20);
  const gone = tidy([
    mem('old', 'User lives in Bangkok.', 1), mem('new', 'User lives in Hanoi.', 9),
    mem('twice', 'User prefers short answers.', 1), mem('more', 'User prefers short answers in chat.', 5),
    mem('flight', "User's flight is on dec 20.", 10), mem('not', 'User does not like emojis.', 3), mem('like', 'User likes emojis.', 2),
    mem('v16', 'Backend uses Postgres 16.', 2), mem('v17', 'Backend uses Postgres 17.', 3),
  ], now).map((g) => `${g.id}:${g.why}`).sort();
  assert.deepEqual(gone, ['flight:passed', 'old:replaced', 'twice:double']);
  // You wrote it yourself: it stays, and the guess that disagrees goes
  assert.deepEqual(tidy([mem('mine', 'User lives in Yangon.', 1, { userControlled: true, origin: 'manual' }), mem('guess', 'User lives in Hanoi.', 9)], now).map((g) => g.id), ['guess']);
});

test('after a turn the bank holds who was mentioned and drops what was replaced', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'nimbus-care-'));
  try {
    const bank = new MemoryBank(dir);
    const add = async (text: string) => bank.applyReviewOperations('b1', await bank.reviewSnapshot('b1'), [{ type: 'add', text, inclusion: 'searchable' }]);
    await add('User lives in Bangkok.');
    await new Promise((r) => setTimeout(r, 5));
    await add('User lives in Hanoi.');
    const care = new MemoryCare(bank);
    await care.afterTurn('b1', 'my manager Minh wants the report');
    assert.deepEqual((await bank.list('b1')).map((e) => e.text).sort(), ["Minh is the user's manager.", 'User lives in Hanoi.']);
    assert.deepEqual(await care.afterTurn('b1', 'thanks'), []);
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test('every engine gets the same manner', () => {
  for (const engine of ['antigravity', 'cli'] as const) assert.ok(buildPersonaPreamble({ engine }).includes(MANNER_RULE));
});
