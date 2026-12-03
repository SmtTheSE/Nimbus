import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { planShellDelete, moveToTrash, runTrashPlan } from '../mcp-server/safe-delete.mjs';

const HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'nimbus-del-home-'));
const opts = { platform: 'darwin' as const, cwd: HOME, home: HOME };

test('plain rm becomes a Trash move with resolved paths', () => {
  const plan = planShellDelete('rm -rf ~/Documents/old "My File.txt"', opts);
  assert.deepEqual(plan, { kind: 'trash', paths: [path.join(HOME, 'Documents/old'), path.join(HOME, 'My File.txt')] });
  assert.equal(planShellDelete('rmdir build', opts).kind, 'trash');
  assert.equal(planShellDelete('rm -- -odd', opts).kind, 'trash');
});

test('non-delete commands pass through', () => {
  assert.equal(planShellDelete('ls -la', opts).kind, 'none');
  assert.equal(planShellDelete('echo "rm is a word"', opts).kind, 'none');
  assert.equal(planShellDelete('cat firmware.txt', opts).kind, 'none');
});

test('permanent-only, chained, globbed and odd-flag deletes are refused', () => {
  for (const c of ['shred -u a.txt', 'srm a.txt', 'find . -name "*.tmp" -delete', 'ls && rm a', 'echo x | xargs rm', 'rm $(ls)', 'rm *.log', 'rm --no-preserve-root -rf x', 'sudo rm a', 'rm']) {
    assert.equal(planShellDelete(c, opts).kind, 'refuse', c);
  }
});

test('refuses to trash the home folder or a top-level folder', () => {
  assert.equal(planShellDelete('rm -rf ~', opts).kind, 'refuse');
  assert.equal(planShellDelete('rm -rf /', opts).kind, 'refuse');
  assert.equal(planShellDelete('rm -rf /usr', opts).kind, 'refuse');
});

test('Windows deletes are planned too', () => {
  const win = { platform: 'win32' as const, cwd: HOME, home: HOME };
  assert.equal(planShellDelete('Remove-Item -Recurse -Force "C:\\Users\\a\\old"', win).kind, 'trash');
  assert.equal(planShellDelete('del report.docx', win).kind, 'trash');
  assert.equal(planShellDelete('Remove-Item *.tmp', win).kind, 'refuse');
});

test('moveToTrash moves files and folders, keeps names unique, and reports missing files', () => {
  const trash = path.join(HOME, 'trash');
  const f = path.join(HOME, 'a.txt');
  fs.writeFileSync(f, 'one');
  moveToTrash(f, { trashDir: trash });
  assert.equal(fs.existsSync(f), false);
  fs.writeFileSync(f, 'two');
  const r = moveToTrash(f, { trashDir: trash });
  assert.equal(path.basename(r.to), 'a 2.txt');
  assert.equal(fs.readFileSync(r.to, 'utf8'), 'two');

  const d = path.join(HOME, 'dir');
  fs.mkdirSync(path.join(d, 'sub'), { recursive: true });
  fs.writeFileSync(path.join(d, 'sub', 'x'), 'x');
  moveToTrash(d, { trashDir: trash });
  assert.ok(fs.existsSync(path.join(trash, 'dir', 'sub', 'x')));

  const res = runTrashPlan({ paths: [path.join(HOME, 'missing')] }, { trashDir: trash });
  assert.equal(res.moved.length, 0);
  assert.equal(res.failed[0].error, 'does not exist');
});

test('Windows uses the Recycle Bin through PowerShell', () => {
  const f = path.join(HOME, 'w.txt');
  fs.writeFileSync(f, 'w');
  const calls: unknown[][] = [];
  const r = moveToTrash(f, { platform: 'win32', runner: (...a: unknown[]) => { calls.push(a); return ''; } });
  assert.equal(r.to, 'Recycle Bin');
  assert.match(String((calls[0][1] as string[]).at(-1)), /SendToRecycleBin/);
});

test('the OS MCP server trashes an rm and refuses shred', async () => {
  const { Client } = await import('@modelcontextprotocol/sdk/client/index.js');
  const { StdioClientTransport } = await import('@modelcontextprotocol/sdk/client/stdio.js');
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'nimbus-del-mcp-'));
  const victim = path.join(home, 'victim.txt');
  fs.writeFileSync(victim, 'keep me');
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [path.join(import.meta.dirname, '..', 'mcp-server', 'os-control-mcp.mjs')],
    env: { ...process.env, HOME: home, USERPROFILE: home, APPDATA: path.join(home, 'AppData'), XDG_DATA_HOME: path.join(home, '.local', 'share') } as Record<string, string>,
  });
  const client = new Client({ name: 'test', version: '1.0.0' });
  await client.connect(transport);
  try {
    const ok = await client.callTool({ name: 'os_shell_exec', arguments: { command: `rm "${victim}"`, cwd: home } });
    assert.ok(!ok.isError, JSON.stringify(ok));
    assert.equal(fs.existsSync(victim), false);
    const trashed = process.platform === 'darwin' ? path.join(home, '.Trash', 'victim.txt') : process.platform === 'win32' ? '' : path.join(home, '.local', 'share', 'Trash', 'files', 'victim.txt');
    if (trashed) assert.equal(fs.readFileSync(trashed, 'utf8'), 'keep me');

    const bad = await client.callTool({ name: 'os_shell_exec', arguments: { command: 'shred -u x.txt', cwd: home } });
    assert.equal(bad.isError, true);
  } finally {
    await client.close();
  }
});
