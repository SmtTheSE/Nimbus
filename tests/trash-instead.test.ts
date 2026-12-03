/**
 * Deletes through Antigravity's own shell tool: the hook never lets them remove files for good.
 */
import { test } from 'node:test';
import path from 'node:path';
import assert from 'node:assert/strict';
import { hookVerdict } from '../backend/antigravity-bot/approvals.ts';
import type { HookState } from '../backend/antigravity-bot/approvals.ts';
import { DEFAULT_MODES, PERMISSION_KEYS, classifyCommand } from '../mcp-server/permissions.mjs';
import type { PermissionModes } from '../mcp-server/permissions.mjs';
import { trashCommand, planShellDelete } from '../mcp-server/safe-delete.mjs';

const state: HookState = { sessions: { t: { conversationId: 'c1' } }, approvalRules: {} };
const run = (line: string, opts: { modes?: PermissionModes; platform?: string; cwd?: string } = {}) =>
  hookVerdict({ conversationId: 'c1', cwd: opts.cwd ?? '/Users/me', toolCall: { name: 'run_command', args: { CommandLine: line } } }, state, opts.modes ?? DEFAULT_MODES, {
    home: '/Users/me',
    platform: opts.platform ?? 'darwin',
  })!;

test('rm in Antigravity\'s shell is refused, and the model is handed the exact move-to-Trash command', () => {
  const v = run('rm -rf ~/Downloads/old "Draft 2.pdf"');
  assert.equal(v.decision, 'deny');
  assert.equal(v.code, 'trash');
  assert.match(v.agentReason, /Move the same files to the Trash with exactly this command/);
  // Paths resolve with the host's path rules (the hook always runs on the user's own machine)
  const plan = planShellDelete('rm -rf ~/Downloads/old "Draft 2.pdf"', { platform: 'darwin', cwd: '/Users/me', home: '/Users/me' });
  assert.equal(plan.kind, 'trash');
  assert.ok(v.agentReason.includes(trashCommand((plan as { paths: string[] }).paths, { platform: 'darwin' })));
});

test('the handed-over Trash command passes the hook, and is still a file change the settings can stop', () => {
  const cmd = trashCommand([path.resolve('/Users/me/Downloads/old')], { platform: 'darwin' });
  assert.equal(planShellDelete(cmd, { platform: 'darwin' }).kind, 'none', 'not mistaken for another delete');
  assert.equal(run(cmd).decision, 'allow');
  assert.ok(classifyCommand(cmd).some((a) => a.key === 'files.change' && /Downloads[\\/]old/.test(a.target)));
  const noChanges = { ...DEFAULT_MODES, 'files.change': 'never' } as PermissionModes;
  assert.equal(run(cmd, { modes: noChanges }).decision, 'deny', 'Files > change: Never still blocks it');
});

test('permanent-only deletes are refused with the reason; a delete the settings refuse stays refused', () => {
  const shred = run('shred -u secrets.txt');
  assert.equal(shred.decision, 'deny');
  assert.match(shred.agentReason, /destroys files for good/);
  const chained = run('ls && rm a.txt');
  assert.equal(chained.decision, 'deny');
  const never = Object.fromEntries(PERMISSION_KEYS.map((k) => [k, 'never'])) as PermissionModes;
  const v = run('rm a.txt', { modes: never });
  assert.equal(v.decision, 'deny');
  assert.notEqual(v.code, 'trash', 'the original refusal and its reason are kept');
});

test('Windows: Remove-Item becomes a Recycle Bin move', () => {
  const v = run('Remove-Item C:\\Users\\me\\old.txt', { platform: 'win32', cwd: 'C:\\Users\\me' });
  assert.equal(v.decision, 'deny');
  assert.match(v.agentReason, /SendToRecycleBin/);
});

test('commands that are not deletes are untouched', () => {
  assert.equal(run('ls -la ~/Downloads').decision, 'allow');
  assert.equal(run('echo "rm is a word"').decision, 'allow');
});
