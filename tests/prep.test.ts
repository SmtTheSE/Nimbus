import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildPrep, checklistFrom, formatPrepReminder } from '../backend/antigravity-bot/prep.ts';

test('an empty turn leaves memory, tools, and the work log open, and verify always open', () => {
  const items = buildPrep();
  const byId = Object.fromEntries(items.map((item) => [item.id, item]));
  assert.equal(byId.memory.state, 'open');
  assert.equal(byId['about-you'].state, 'open');
  assert.equal(byId.tools.state, 'open');
  assert.equal(byId['job-list'].state, 'done');
  assert.equal(byId.hold.state, 'done');
  assert.equal(byId.verify.state, 'open');
  assert.equal(byId['already-done'].state, 'open');
});

test('saved memory, connected tools, and a work log are done, and the bot is told not to redo them', () => {
  const items = buildPrep({
    memory: '## Preferences\n- Short answers\n\n## Work log\n- 2026-12-01 exported the pricing pdf\n- 2026-12-02 tidied Downloads',
    aboutMe: 'Name: Alex',
    integrations: ['gmail', 'gdocs'],
  });
  const byId = Object.fromEntries(items.map((item) => [item.id, item]));
  assert.equal(byId.memory.state, 'done');
  assert.equal(byId['about-you'].state, 'done');
  assert.equal(byId.tools.state, 'done');
  assert.match(byId.tools.detail, /gmail/);
  assert.equal(byId['already-done'].state, 'done');
  assert.match(byId['already-done'].detail, /do not redo/);
  assert.match(byId['already-done'].detail, /pricing pdf/);
});

test('a held send and an unfinished checklist stay open', () => {
  const items = buildPrep({
    pendingApproval: true,
    checklist: [
      { id: 'brief', content: 'Write the brief', status: 'in_progress' },
      { id: 'mail', content: 'Draft the mail', status: 'pending' },
      { id: 'notes', content: 'Read the notes', status: 'completed' },
    ],
  });
  const byId = Object.fromEntries(items.map((item) => [item.id, item]));
  assert.equal(byId.hold.state, 'open');
  assert.match(byId.hold.detail, /waiting on your OK/);
  assert.equal(byId['job-list'].state, 'open');
  assert.match(byId['job-list'].detail, /brief doing/);
  assert.match(byId['job-list'].detail, /mail waiting/);
  assert.doesNotMatch(byId['job-list'].detail, /notes/);
});

test('a stored trace yields its checklist, and anything else yields nothing', () => {
  assert.deepEqual(checklistFrom({ checklist: [{ id: 'brief', content: 'Write it', status: 'pending' }, { id: 1 }] }), [
    { id: 'brief', content: 'Write it', status: 'pending' },
  ]);
  assert.equal(checklistFrom(null), undefined);
  assert.equal(checklistFrom({ checklist: [] }), undefined);
});

test('the note tells the bot the list is for it, and the compact form stays one short line', () => {
  const full = formatPrepReminder(buildPrep(), { continuing: true });
  assert.match(full, /<prep>/);
  assert.match(full, /This thread is continuing/);
  assert.match(full, /verify: open/);
  const compact = formatPrepReminder(buildPrep({ integrations: ['gmail'] }), { compact: true });
  assert.equal(compact.includes('\n'), false);
  assert.match(compact, /do not read this back/);
  assert.ok(compact.length <= 700);
});

test('research is open only when the message asks for outside facts', () => {
  const research = (prompt?: string) => buildPrep({ prompt }).find((item) => item.id === 'research')!;
  assert.equal(research('fix the login bug in app.ts').state, 'done');
  assert.match(research('fix the login bug in app.ts').detail, /do not search the web/);
  assert.equal(research('latest news on Apple').state, 'open');
});
