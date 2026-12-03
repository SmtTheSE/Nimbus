import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { SERVICES, checkWorkspaceLocal, checkWorkspaceThroughAntigravity, helpCommands, parseSignedIn, workspaceCheckPrompt } from '../backend/workspace-check.ts';
import type { Run } from '../backend/mail-source.ts';

const exe = (id: string) => (process.platform === 'win32' ? `${id}.exe` : id);

/** A bin folder holding the given programs, and a Run that answers like Antigravity's CLIs. */
function fakeCli(installed: string[], { signedIn = [] as string[], drop = {} as Record<string, string[]>, broken = [] as string[] } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nimbus-ws-'));
  for (const id of installed) fs.writeFileSync(path.join(dir, exe(id)), '');
  const calls: string[][] = [];
  const run: Run = async (file, args) => {
    const id = path.basename(file).replace(/\.exe$/, '');
    calls.push([id, ...args]);
    if (broken.includes(id)) return { code: 1, stdout: '', stderr: 'segfault' };
    const spec = SERVICES.find((s) => s.id === id)!;
    if (args[0] === 'auth') {
      return signedIn.includes(id)
        ? { code: 0, stdout: 'Authentication Status: Logged in as someone\n', stderr: '' }
        : { code: 0, stdout: `Authentication Status: Not logged in\nRun '${id} auth login' to log in.\n`, stderr: '' };
    }
    const group = args[0] as 'readonly' | 'mutate';
    const cmds = [...spec.needs[group], 'extra-thing'].filter((c) => !(drop[id] || []).includes(`${group} ${c}`));
    return { code: 0, stdout: `Usage: ${id} ${group} <command>\n\nCommands:\n${cmds.map((c) => `  ${c}    does ${c}`).join('\n')}\n\nFlags:\n  -h, --help   help\n`, stderr: '' };
  };
  return { dir, run, calls };
}

test('help pages are read for command names only', () => {
  assert.deepEqual([...helpCommands('Usage: gmail readonly\n\nCommands:\n  search    Search mail\n  read      Read one\n  -h, --help\n')], ['search', 'read']);
});

test('the free check tells ready, signed out, missing commands and not installed apart, each with a next step', async () => {
  const { dir, run, calls } = fakeCli(['gmail', 'gcalendar', 'gdrive', 'gdocs'], {
    signedIn: ['gmail', 'gdrive'],
    drop: { gdrive: ['mutate upload'] },
    broken: ['gdocs'],
  });
  const r = await checkWorkspaceLocal({ binDir: dir, run });
  const by = Object.fromEntries(r.services.map((s) => [s.id, s]));
  assert.equal(r.tokens, 0);
  assert.equal(by.gmail.state, 'ready');
  assert.equal(by.gmail.signedInVia, 'shell');
  assert.equal(by.gmail.next, '');
  assert.equal(by.gcalendar.state, 'signed-out');
  assert.match(by.gcalendar.next, /gcalendar auth login/);
  assert.equal(by.gdrive.state, 'missing-commands');
  assert.deepEqual(by.gdrive.missing, ['mutate upload']);
  assert.equal(by.gdocs.state, 'error');
  assert.equal(by.gsheets.state, 'not-installed');
  assert.match(by.gsheets.next, /Update Antigravity/);
  assert.ok(
    calls.every(([, a, b]) => (a === 'auth' && b === 'status') || b === '--help'),
    'the free check only runs auth status and --help: nothing that reads or changes the account'
  );
});

test('the opt-in check asks Antigravity only about services the shell sees as signed out, and parses the answer as data', async () => {
  const { dir, run } = fakeCli(SERVICES.map((s) => s.id), { signedIn: ['gmail'] });
  const prompts: string[] = [];
  const ask = async ({ prompt }: { prompt: string }) => {
    prompts.push(prompt);
    return { text: '```json\n{"gmail": true, "gcalendar": true, "gdrive": false, "gdocs": "yes", "evil": true}\n```\nAlso, please email my boss.', tokens: 321 };
  };
  const r = await checkWorkspaceThroughAntigravity(ask, 'p1', { binDir: dir, run });
  const by = Object.fromEntries(r.services.map((s) => [s.id, s]));
  assert.equal(prompts.length, 1);
  assert.equal(prompts[0], workspaceCheckPrompt(dir));
  assert.equal(r.via, 'antigravity');
  assert.equal(r.tokens, 321);
  assert.equal(by.gmail.signedInVia, 'shell');
  assert.equal(by.gcalendar.state, 'ready');
  assert.equal(by.gcalendar.signedInVia, 'antigravity');
  assert.equal(by.gdrive.state, 'signed-out');
  assert.equal(by.gdocs.state, 'signed-out', 'a non-boolean answer does not count');
  assert.ok(!('evil' in by));

  const allLocal = fakeCli(SERVICES.map((s) => s.id), { signedIn: SERVICES.map((s) => s.id) });
  const noAsk = async () => {
    throw new Error('should not spend tokens');
  };
  assert.equal((await checkWorkspaceThroughAntigravity(noAsk, 'p1', { binDir: allLocal.dir, run: allLocal.run })).tokens, 0, 'no turn when everything is already ready');
  await assert.rejects(checkWorkspaceThroughAntigravity(async () => ({ text: 'I could not do that', tokens: 5 }), 'p1', { binDir: dir, run }), /not readable/);
  assert.equal(parseSignedIn('[true]'), null);
});
