import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { SkillStore, extractSkillFromReply, skillSlug, buildSkillCaptureMessage } from '../backend/antigravity-bot/skills.ts';

const SKILL = `Here it is:

\`\`\`markdown
---
name: weekly-invoice-report
description: >-
  Use this skill when the user asks for the weekly invoice report
  from the Invoices sheet.
---
# Weekly invoice report
## Steps
1. Read Invoices!A2:F with gsheets readonly read.
## Check before finishing
- Totals match the sheet's SUM row.
\`\`\``;

test('a skill is pulled out of the bot reply, including folded descriptions', () => {
  const s = extractSkillFromReply(SKILL)!;
  assert.equal(s.name, 'weekly-invoice-report');
  assert.match(s.description, /^Use this skill when the user asks for the weekly invoice report from the Invoices sheet\.$/);
  assert.match(s.body, /## Check before finishing/);
  assert.equal(extractSkillFromReply('Sorry, I cannot do that.'), null);
});

test('skills are saved where Antigravity discovers them, prefixed and listable', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'skills-'));
  const store = new SkillStore(root);
  const saved = await store.save(extractSkillFromReply(SKILL)!);
  assert.equal(saved.name, 'nimbus-weekly-invoice-report');
  const text = await fs.readFile(path.join(root, 'nimbus-weekly-invoice-report', 'SKILL.md'), 'utf8');
  assert.match(text, /^---\nname: nimbus-weekly-invoice-report\ndescription: >-\n {2}Use this skill/);
  await fs.mkdir(path.join(root, 'someone-elses-skill'));
  assert.deepEqual((await store.list()).map((s) => s.name), ['nimbus-weekly-invoice-report'], 'only Nimbus-owned skills are managed');
  await store.remove('weekly-invoice-report');
  assert.equal((await store.list()).length, 0);
});

test('bad skills are refused with a reason', async () => {
  const store = new SkillStore(await fs.mkdtemp(path.join(os.tmpdir(), 'skills-')));
  await assert.rejects(store.save({ name: '', description: 'Use when x happens.', body: 'x' }), /needs a name/);
  await assert.rejects(store.save({ name: 'a', description: 'short', body: 'x' }), /description/);
  await assert.rejects(store.save({ name: 'a', description: 'Use when x happens.', body: 'api_key: sk-1234567890abcdef' }), /secret/);
  assert.equal(skillSlug('My Fancy Skill!'), 'nimbus-my-fancy-skill');
});

test('the capture message asks for corrections and checks, and forbids writing files', () => {
  const m = buildSkillCaptureMessage({ hint: 'invoices' });
  assert.match(m, /every correction/);
  assert.match(m, /Check before finishing/);
  assert.match(m, /Do not create any files/);
});
