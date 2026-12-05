import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { verifyFileContent, verifyClipboard } from '../mcp-server/write-verify.mjs';
import { findUnverifiedWrites, flagUnverifiedWrites } from '../backend/antigravity-bot/write-check.ts';

const DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'nimbus-wv-'));

test('verifyFileContent passes on a match and reports missing, short and different files', () => {
  const f = path.join(DIR, 'a.txt');
  fs.writeFileSync(f, 'héllo');
  assert.equal(verifyFileContent(f, 'héllo').ok, true);
  assert.match(verifyFileContent(f, 'other!!!').reason ?? '', /differs|bytes/);
  assert.match(verifyFileContent(f, 'hellx').reason ?? '', /differs|bytes/);
  assert.match(verifyFileContent(path.join(DIR, 'nope'), 'x').reason ?? '', /does not exist/);
  assert.match(verifyFileContent(DIR, 'x').reason ?? '', /not a file/);
});

test('verifyClipboard compares trimmed text and survives a failing reader', async () => {
  assert.equal((await verifyClipboard('hi', () => 'hi\r\n')).ok, true);
  assert.equal((await verifyClipboard('hi', () => 'no')).ok, false);
  assert.equal((await verifyClipboard('hi', () => { throw new Error('boom'); })).ok, false);
});

test('tool calls are checked on disk', () => {
  const f = path.join(DIR, 'b.md');
  fs.writeFileSync(f, 'abc');
  assert.deepEqual(findUnverifiedWrites('', [{ name: 'os_fs_write', args: { filePath: f, content: 'abc' } }]), []);
  assert.equal(findUnverifiedWrites('', [{ name: 'os_fs_write', args: { filePath: f, content: 'xyz' } }]).length, 1);
  assert.equal(findUnverifiedWrites('', [{ name: 'write_to_file', args: { TargetFile: path.join(DIR, 'gone.md'), CodeContent: 'x' } }]).length, 1);
  assert.deepEqual(findUnverifiedWrites('', [{ name: 'write_to_file', args: { TargetFile: f, CodeContent: 'x' } }]), []);
});

test('replies that claim a missing file are flagged, true claims are left alone', () => {
  const f = path.join(DIR, 'c.md');
  fs.writeFileSync(f, 'c');
  assert.equal(flagUnverifiedWrites(`Saved the notes to ${f}.`, []), `Saved the notes to ${f}.`);
  const bad = flagUnverifiedWrites(`I saved the report to ${path.join(DIR, 'report.pdf')}.`, []);
  assert.match(bad, /Not verified/);
  assert.match(bad, /report\.pdf/);
  assert.equal(flagUnverifiedWrites(`Your file lives at ${path.join(DIR, 'zzz')}`, []), `Your file lives at ${path.join(DIR, 'zzz')}`); // no write claim
  assert.equal(flagUnverifiedWrites('', []), '');
});

test('slash commands, HTTP routes, glob patterns, and fenced report blocks are not false-flagged', () => {
  const prose = [
    'Added `/skill-name` autocomplete and `/fanout` parallel mode.',
    'Added `POST /api/webhooks/:routineId`, `POST /api/webhooks/<id>`, and redacted `GET /api/routines`.',
    'Saved skills match `~/.gemini/config/skills/nimbus-*` patterns.',
    '```nimbus-report\n{"title":"Demo","sections":[{"type":"text","text":"Added ~/.gemini/config/skills/nimbus-* support"}]}\n```',
  ].join('\n');
  assert.deepEqual(findUnverifiedWrites(prose, []), []);
  assert.equal(flagUnverifiedWrites(prose, []), prose);

  // Real missing files in prose are still flagged
  const missing = path.join(DIR, 'definitely-missing.md');
  assert.equal(findUnverifiedWrites(`Added \`/fanout\` and saved notes to ${missing}.`, []).length, 1);
});
