import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  applyChecklist,
  foldChecklist,
  formatChecklist,
  milestoneLine,
  stripChecklist,
} from '../backend/antigravity-bot/checklist.ts';
import * as checklistModule from '../backend/antigravity-bot/checklist.ts';

const PLAN = `<checklist>
- [>] mail | Read today's unread mail
- [ ] calendar | Check the calendar
- [ ] draft | Draft the reply
</checklist>`;

test('a checklist block becomes the job list, and the reply loses the block', () => {
  const items = foldChecklist([PLAN]);
  assert.deepEqual(
    items.map((item) => [item.id, item.status, item.content]),
    [
      ['mail', 'in_progress', "Read today's unread mail"],
      ['calendar', 'pending', 'Check the calendar'],
      ['draft', 'pending', 'Draft the reply'],
    ]
  );
  const reply = stripChecklist(`${PLAN}\n\nYou have 2 unread emails.`);
  assert.equal(reply, 'You have 2 unread emails.');
  assert.equal(milestoneLine(items), "Read today's unread mail");
});

test('a status-only update keeps the sentences', () => {
  const first = foldChecklist([PLAN]);
  const next = foldChecklist([PLAN, '<checklist>\n- [x] mail\n- [>] calendar\n- [ ] draft\n</checklist>']);
  assert.equal(next[0].content, "Read today's unread mail");
  assert.equal(next[0].status, 'completed');
  assert.equal(next[1].status, 'in_progress');
  assert.equal(next[1].content, 'Check the calendar');
  assert.equal(next[2].content, first[2].content);
  assert.equal(milestoneLine(next), 'Check the calendar');
});

test('a status-only update still merges when the block says to replace', () => {
  // The model restates the ids and marks, and forgets both the sentences and merge.
  const next = applyChecklist(foldChecklist([PLAN]), '', '- [x] mail\n- [x] calendar\n- [>] draft');
  assert.equal(next[0].content, "Read today's unread mail");
  assert.equal(next[2].status, 'in_progress');
  assert.equal(next[2].content, 'Draft the reply');
});

test('a block that names the parts again replaces the list', () => {
  const next = foldChecklist([
    PLAN,
    '<checklist>\n- [x] mail | Read today\'s unread mail\n- [>] calendar | Check the calendar\n</checklist>',
  ]);
  assert.deepEqual(next.map((item) => item.id), ['mail', 'calendar']);
});

test('a duplicate id leaves the previous list alone', () => {
  const first = foldChecklist([PLAN]);
  const next = foldChecklist([PLAN, '<checklist>\n- [x] mail | One\n- [x] mail | Two\n</checklist>']);
  assert.deepEqual(next, first);
});

test('a line written as a sentence still becomes a part', () => {
  const items = foldChecklist(['<checklist>\n- [ ] Read the mail\n- [>] Check the calendar\n- [ ] Draft the reply\n</checklist>']);
  assert.equal(items[0].content, 'Read the mail');
  assert.equal(items[1].status, 'in_progress');
  assert.equal(milestoneLine(items), 'Check the calendar');
});

test('a dropped part stays on the list, struck off', () => {
  const items = foldChecklist([PLAN, '<checklist>\n- [x] mail\n- [x] calendar\n- [-] draft\n</checklist>']);
  assert.equal(items[2].status, 'cancelled');
  assert.equal(items[2].content, 'Draft the reply');
  assert.equal(milestoneLine(items), null);
});

test('an empty list and a finished list have no milestone line', () => {
  assert.equal(milestoneLine([]), null);
  const done = foldChecklist(['<checklist>\n- [x] mail | Read the mail\n</checklist>']);
  assert.equal(milestoneLine(done), null);
  assert.match(formatChecklist(done), /✓ Read the mail/);
});

test('a garbled block and an unclosed block do not invent tasks or leak markup', () => {
  const first = foldChecklist([PLAN]);
  const next = foldChecklist([PLAN, '<checklist>\nhello there\n</checklist>']);
  assert.deepEqual(next, first);
  assert.equal(stripChecklist('The result is ready.\n<checklist>\n- [ ] mail | Read'), 'The result is ready.');
});

test('a later fold can continue a list it did not see written', () => {
  const carried = foldChecklist([PLAN]);
  const next = foldChecklist(['<checklist>\n- [x] mail\n- [>] calendar\n</checklist>'], carried);
  assert.equal(next[0].status, 'completed');
  assert.equal(next[0].content, "Read today's unread mail");
  assert.equal(next[2].id, 'draft');
});

test('a checklist written as a code block is hidden too; real code blocks stay', () => {
  const reply = stripChecklist('```\n- [x] research\n- [x] verify\n- [x] report\n```\n\nDoopie. Here it is.\n\n```js\nconst a = [1];\n```');
  assert.equal(reply, 'Doopie. Here it is.\n\n```js\nconst a = [1];\n```');
});

// The screenshot: the bot wrote its steps as loose lines, and the chat showed "• [x] setup | …"
const LEAKED =
  '• [x] setup | Set up the landing page project on Desktop • [>] assets | Extract real brand logos and campaign photos from the handbook • [ ] design | Build the Sejong-inspired Dream Education landing page matching every issue rule • [ ] verify | Test the site build, responsive layout, and interactions';

test('steps written outside a checklist block never show as "[x] id | …" in the chat', () => {
  const { looseChecklist } = checklistModule;
  assert.equal(stripChecklist(LEAKED), '');
  assert.equal(stripChecklist(`On it.\n- [x] setup | Set up the project\n- [>] assets | Get the logos\n\nI'll keep going.`), "On it.\n\nI'll keep going.");
  const items = looseChecklist(LEAKED);
  assert.deepEqual(items.map((i) => [i.id, i.status]), [['setup', 'completed'], ['assets', 'in_progress'], ['design', 'pending'], ['verify', 'pending']]);
  assert.equal(items[0].content, 'Set up the landing page project on Desktop');
  // An ordinary to-do list the user asked for is kept: it has no "id |"
  assert.equal(stripChecklist('Your list:\n- [ ] buy milk\n- [x] call Mai'), 'Your list:\n- [ ] buy milk\n- [x] call Mai');
});

test('a long job reports where it stands in plain words', () => {
  const { looseChecklist, progressReport } = checklistModule;
  assert.equal(
    progressReport(looseChecklist(LEAKED)),
    "Done so far: set up the landing page project on Desktop. Now I'm on: extract real brand logos and campaign photos from the handbook. After that: build the Sejong-inspired Dream Education landing page matching every issue rule, then test the site build, responsive layout, and interactions.",
  );
  assert.equal(progressReport([]), null);
  assert.equal(progressReport([{ id: 'a', content: 'Read the mail', status: 'completed' }]), null, 'all done: the reply is the news');
  assert.equal(progressReport([{ id: 'a', content: 'Read the mail', status: 'pending' }]), 'Next: read the mail.');
  // Names and acronyms keep their capital letter
  assert.equal(progressReport([{ id: 'a', content: 'PDF export', status: 'in_progress' }]), "Now I'm on: PDF export.");
});

test('a loose step list with a bare step in it is removed whole', () => {
  assert.equal(stripChecklist('- [x] colors\n- [>] redesign | Rebuild the site\n- [ ] verify | Check it'), '');
  assert.equal(stripChecklist('- [x] milk\n- [ ] eggs'), '- [x] milk\n- [ ] eggs', 'a real to-do list stays');
});

test('status lines written outside a block never show in the chat and still move the list', () => {
  const reply = [
    '- [x] heresy',
    '- [x] fiction',
    '- [>] publications',
    '- [ ] counts',
    'The app announcement covers a digital shop across several Warhammer settings.',
  ].join('\n');
  assert.equal(stripChecklist(reply), 'The app announcement covers a digital shop across several Warhammer settings.');
  const planned = '<checklist>\n- [>] heresy | Check Horus Heresy\n- [ ] publications | Compare publications\n</checklist>';
  const list = foldChecklist([planned, reply]);
  assert.deepEqual(list.map((i) => [i.id, i.status, i.content]), [
    ['heresy', 'completed', 'Check Horus Heresy'],
    ['publications', 'in_progress', 'Compare publications'],
    ['fiction', 'completed', 'Fiction'],
    ['counts', 'pending', 'Counts'],
  ]);
});

test('a step line cut off mid-stream does not flash in the chat', () => {
  assert.equal(stripChecklist('Checking the lists now.\n- [>'), 'Checking the lists now.');
  assert.equal(stripChecklist('Checking the lists now.\n- ['), 'Checking the lists now.');
  // A real to-do list with words stays: it is the answer
  const todo = 'Pack for the trip:\n- [ ] buy sunscreen\n- [x] book the hotel';
  assert.equal(stripChecklist(todo), todo);
});
