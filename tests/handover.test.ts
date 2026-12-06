import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const home = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-handover-'));
process.env.NIMBUS_ANTIGRAVITY_HOME = home;
const { handoverMarkdown, writeHandover, clipMiddle } = await import('../backend/antigravity-bot/handover.ts');

const lines = [
  { step_index: 0, source: 'USER_EXPLICIT', type: 'USER_INPUT', content: '<USER_REQUEST>\n<agent_profile>\nYou are yem. LONG PROFILE\n</agent_profile>\n\n<prep>\nprep lines\n</prep>\n\nBuild the teach feature\n</USER_REQUEST>' },
  { step_index: 1, source: 'SYSTEM_SDK', type: 'SYSTEM_MESSAGE', content: 'sdk note' },
  { step_index: 2, source: 'MODEL', type: 'PLANNER_RESPONSE', content: 'Reading the recorder first.', tool_calls: [{ name: 'read_file', args: { Path: '/repo/src/recorder.ts' } }] },
  { step_index: 3, source: 'MODEL', type: 'GENERIC', content: 'x'.repeat(5000) + 'END-OF-FILE' },
  { step_index: 4, source: 'MODEL', type: 'PLANNER_RESPONSE', content: '', tool_calls: [{ name: 'run_command', args: { CommandLine: 'npm test' } }] },
  { step_index: 5, source: 'MODEL', type: 'GENERIC', content: 'ℹ fail 2\nError: expected 3 got 4' },
  { step_index: 6, source: 'MODEL', type: 'PLANNER_RESPONSE', content: 'Two tests fail; fixing.' },
].map((e) => JSON.stringify(e)).join('\n') + '\n{"step_index": 7, "sou';

test('the handover keeps what was asked, said and done, without Nimbus\'s wrapping', () => {
  const md = handoverMarkdown(lines, { title: 'yem · Teach' });
  assert.match(md, /^# yem · Teach/);
  assert.match(md, /## User \(step 0\)\n\nBuild the teach feature/);
  assert.doesNotMatch(md, /LONG PROFILE|prep lines|sdk note/);
  assert.match(md, /tool `read_file`: \{"Path":"\/repo\/src\/recorder.ts"\}/);
  assert.match(md, /tool `run_command`: \{"CommandLine":"npm test"\}/);
  assert.match(md, /Error: expected 3 got 4/, 'errors are kept word for word');
  assert.match(md, /END-OF-FILE/, 'a long result keeps its end');
  assert.match(md, /characters left out/);
  assert.match(md, /Two tests fail; fixing\./);
});

test('clipMiddle keeps the start and the end', () => {
  assert.equal(clipMiddle('short', 10), 'short');
  const c = clipMiddle('a'.repeat(50) + 'b'.repeat(50), 20);
  assert.ok(c.startsWith('a'.repeat(14)) && c.endsWith('b'.repeat(6)));
  assert.match(c, /80 characters left out/);
});

test('written next to Nimbus\'s data, owner-only, from the full transcript when there is one', async () => {
  const id = 'conv-old';
  const dir = path.join(home, 'brain', id, '.system_generated', 'logs');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'transcript.jsonl'), JSON.stringify({ step_index: 0, source: 'USER_EXPLICIT', type: 'USER_INPUT', content: 'cut <truncated>' }) + '\n');
  fs.writeFileSync(path.join(dir, 'transcript_full.jsonl'), JSON.stringify({ step_index: 0, source: 'USER_EXPLICIT', type: 'USER_INPUT', content: 'the whole ask' }) + '\n');
  const data = fs.mkdtempSync(path.join(os.tmpdir(), 'nimbus-data-'));
  const file = await writeHandover(data, 'thr/1', id, 'yem');
  assert.ok(file && file.startsWith(path.join(data, 'handovers')));
  assert.match(fs.readFileSync(file!, 'utf8'), /the whole ask/);
  if (process.platform !== 'win32') assert.equal(fs.statSync(file!).mode & 0o777, 0o600);
  assert.equal(await writeHandover(data, 'thr', 'missing-conv'), null);
});
