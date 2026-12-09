import { test } from 'node:test';
import assert from 'node:assert/strict';
import { matchSlashSuggestions, parseSlashSkill } from '../shared/skill-slash.ts';

const SKILLS = [
  { name: 'nimbus-weekly-invoice-report', description: 'Compile weekly invoice report from Sheets' },
  { name: 'nimbus-triage-inbox', description: 'Group unread emails and draft quick replies' },
];

test('parseSlashSkill matches bare or nimbus-prefixed skill names with optional args', () => {
  const m1 = parseSlashSkill('/weekly-invoice-report for November', SKILLS);
  assert.ok(m1);
  assert.equal(m1.skill.name, 'nimbus-weekly-invoice-report');
  assert.equal(m1.command, '/weekly-invoice-report');
  assert.equal(m1.args, 'for November');
  assert.match(m1.expandedPrompt, /Use your "nimbus-weekly-invoice-report" skill for this request:\nfor November/);

  const m2 = parseSlashSkill('/nimbus-triage-inbox', SKILLS);
  assert.ok(m2);
  assert.equal(m2.expandedPrompt, 'Use your "nimbus-triage-inbox" skill now.');
});

test('parseSlashSkill never shadows reserved built-in slash commands', () => {
  const withCollision = [...SKILLS, { name: 'nimbus-fast', description: 'Should not shadow /fast' }];
  assert.equal(parseSlashSkill('/fast what time is it?', withCollision), null);
  assert.equal(parseSlashSkill('/deep analyze this', withCollision), null);
  assert.equal(parseSlashSkill('/fanout check auth and db', withCollision), null);
  assert.equal(parseSlashSkill('/unknown-skill', withCollision), null);
  assert.equal(parseSlashSkill('not a slash command', withCollision), null);
});

test('matchSlashSuggestions lists saved skills and /fanout as the user types /', () => {
  const all = matchSlashSuggestions('/', SKILLS);
  assert.deepEqual(
    all.map((s) => s.command),
    ['/weekly-invoice-report', '/triage-inbox', '/fanout', '/follow-ups', '/watch-pr', '/unwatch-pr', '/pr-watches', '/pr-brief'],
  );

  const filtered = matchSlashSuggestions('/week', SKILLS);
  assert.equal(filtered.length, 1);
  assert.equal(filtered[0].command, '/weekly-invoice-report');

  const fan = matchSlashSuggestions('/fan', SKILLS);
  assert.equal(fan.length, 1);
  assert.equal(fan[0].command, '/fanout');

  assert.deepEqual(matchSlashSuggestions('/weekly-invoice-report extra', SKILLS), []);
});

test('follow-up commands are discoverable and cannot be shadowed by skills', () => {
  const saved = [{ name: 'nimbus-pr-brief', description: 'Not a built-in' }];
  assert.deepEqual(matchSlashSuggestions('/pr-brief', saved).map(({ command, kind }) => [command, kind]), [['/pr-brief', 'command']]);
  assert.equal(parseSlashSkill('/pr-brief example', saved), null);
});


test('PR readiness watch is discoverable and not shadowed by a saved skill', () => {
  const skills = [{ name: 'nimbus-watch-pr-ready', description: 'A saved skill' }];
  assert.deepEqual(matchSlashSuggestions('/watch-pr-ready', skills).map(({ command, kind }) => [command, kind]), [['/watch-pr-ready', 'command']]);
  assert.equal(parseSlashSkill('/watch-pr-ready example', skills), null);
});
