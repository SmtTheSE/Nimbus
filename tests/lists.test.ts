import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyListCommand, findItem, listKey, parseListCommand, splitItems, type ListsState } from '../shared/lists.ts';

const NOW = new Date('2026-12-09T10:00:00.000Z');

test('list words: add, show, cross off, clear, all lists', () => {
  assert.deepEqual(parseListCommand('add milk and eggs to my shopping list'), { kind: 'add', list: 'shopping', items: ['milk', 'eggs'] });
  assert.deepEqual(parseListCommand('Please put milk, eggs, and bread on the grocery list.'), { kind: 'add', list: 'shopping', items: ['milk', 'eggs', 'bread'] });
  assert.deepEqual(parseListCommand('can you add call the plumber to my to do list'), { kind: 'add', list: 'to-do', items: ['call the plumber'] });
  assert.deepEqual(parseListCommand('packing list: passport, charger; sunscreen'), { kind: 'add', list: 'packing', items: ['passport', 'charger', 'sunscreen'] });
  assert.deepEqual(parseListCommand("what's on my shopping list?"), { kind: 'show', list: 'shopping' });
  assert.deepEqual(parseListCommand('show me my todo list'), { kind: 'show', list: 'to-do' });
  assert.deepEqual(parseListCommand('cross off milk from my shopping list'), { kind: 'remove', list: 'shopping', items: ['milk'] });
  assert.deepEqual(parseListCommand('take eggs and bread off my grocery list'), { kind: 'remove', list: 'shopping', items: ['eggs', 'bread'] });
  assert.deepEqual(parseListCommand('remove 2 from the packing list'), { kind: 'remove', list: 'packing', items: ['2'] });
  assert.deepEqual(parseListCommand('clear my shopping list'), { kind: 'clear', list: 'shopping' });
  assert.deepEqual(parseListCommand('delete my packing list'), { kind: 'clear', list: 'packing' });
  assert.deepEqual(parseListCommand('what lists do I have?'), { kind: 'lists' });
  for (const t of ['add a test for the parser', 'what is on the agenda today', 'show me the list of files in Downloads', 'make a list of the best laptops', 'remove the background from this photo', 'add this to my calendar']) {
    assert.equal(parseListCommand(t), null, t);
  }
});

test('names and items are tidied', () => {
  assert.equal(listKey('My Groceries'), 'shopping');
  assert.equal(listKey('the to do list'), 'to-do');
  assert.equal(listKey('Christmas gift'), 'christmas gift');
  assert.deepEqual(splitItems('some milk, a dozen eggs and Milk.'), ['milk', 'dozen eggs']);
  assert.deepEqual(splitItems('salt & pepper'), ['salt', 'pepper']);
});

test('adding, showing, crossing off and clearing, answered in words', () => {
  let s: ListsState = { lists: {} };
  const run = (text: string) => {
    const r = applyListCommand(s, parseListCommand(text)!, NOW);
    s = r.state;
    return r.text;
  };
  assert.equal(run('add milk and eggs to my shopping list'), 'Added milk and eggs to your shopping list. 2 items now.');
  assert.equal(run('add bread, Milk to my grocery list'), 'Added bread to your shopping list (Milk was already there). 3 items now.');
  assert.equal(run('add milk to my shopping list'), 'Milk is already on your shopping list.');
  assert.equal(run("what's on my shopping list"), 'Shopping list (3):\n1. milk\n2. eggs\n3. bread');
  assert.equal(run('cross off 2 from my shopping list'), 'Crossed off eggs. 2 left.');
  assert.equal(run('take milk and cheese off my shopping list'), "Crossed off milk. 1 left. Cheese wasn't on it.");
  assert.equal(run('add passport to my packing list'), 'Added passport to your packing list. 1 item now.');
  assert.equal(run('what lists do I have'), 'Your lists:\n- Shopping list (1 item)\n- Packing list (1 item)');
  assert.equal(run('clear my shopping list'), 'Cleared your shopping list (bread).');
  assert.equal(run('show my shopping list'), 'Your shopping list is empty.');
  assert.equal(run('remove bread from my shopping list'), 'Your shopping list is empty.');
  assert.equal(run('remove passport from my packing list'), 'Crossed off passport. Your packing list is empty now.');
  assert.deepEqual(s, { lists: {} });
});

test('an item is found by number, by its text, or by words that pick out only one', () => {
  const items = ['oat milk', 'eggs', 'almond milk', 'sourdough bread'].map((text) => ({ text, addedAt: '' }));
  assert.equal(findItem(items, '3'), 2);
  assert.equal(findItem(items, 'Eggs'), 1);
  assert.equal(findItem(items, 'bread'), 3);
  assert.equal(findItem(items, 'milk'), -1, 'two milks: say which');
  assert.equal(findItem(items, 'oat'), 0);
  assert.equal(findItem(items, '9'), -1);
});

// ---- The store: saved across restarts, shared by chat, the phone and the bot's tool ----
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { ListStore } from '../backend/lists.ts';

test('lists are saved, survive a restart and a broken file, and the bot\'s tool uses the same ones', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nimbus-lists-'));
  try {
    const a = new ListStore(dir, { now: () => NOW.getTime() });
    assert.equal(a.fromWords('add milk and eggs to my shopping list'), 'Added milk and eggs to your shopping list. 2 items now.');
    assert.equal(a.fromWords('summarise my inbox'), null);
    const b = new ListStore(dir);
    assert.equal(b.fromTool({ action: 'add', list: 'groceries', items: ['lasagna sheets', 'ricotta, basil'] }).text, 'Added lasagna sheets, ricotta and basil to your shopping list. 5 items now.');
    assert.equal(b.fromTool({ action: 'show', list: 'shopping' }).text, 'Shopping list (5):\n1. milk\n2. eggs\n3. lasagna sheets\n4. ricotta\n5. basil');
    assert.equal(b.fromTool({ action: 'remove', list: 'shopping', items: ['1'] }).text, 'Crossed off milk. 4 left.');
    assert.equal(b.fromTool({ action: 'lists' }).text, 'Your lists:\n- Shopping list (4 items)');
    assert.equal(b.fromTool({ action: 'add', list: '' , items: ['x'] }).ok, false);
    assert.equal(b.fromTool({ action: 'fly', list: 'shopping' }).ok, false);
    fs.writeFileSync(path.join(dir, 'lists.json'), '{ broken');
    assert.match(new ListStore(dir).fromWords("what's on my shopping list") ?? '', /^Shopping list \(/, 'a broken file falls back to the last good copy');
    // Windows has no Unix file modes; the file is in the user's own profile folder there
    if (process.platform !== 'win32') assert.equal((fs.statSync(path.join(dir, 'lists.json.bak')).mode & 0o777).toString(8), '600');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
