import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { ensureAgyFast, agyFastMcpConfig, agyFastHooks, newerVersion, AGY_FAST_VERSION, agyFastBundleDir } from '../backend/agy-fast.ts';
import { classifyToolCall } from '../mcp-server/permissions.mjs';

const RT = { execPath: '/Applications/Nimbus.app/Contents/MacOS/Nimbus', electron: true };

async function tmpPlugins(t: { after: (fn: () => Promise<void>) => void }) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'nimbus-agyfast-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const dir = path.join(root, 'config', 'plugins', 'agy-fast');
  await fs.mkdir(path.dirname(dir), { recursive: true });
  return { root, dir };
}

test('the bundle is the published agy-fast, with its licence', async () => {
  const plugin = JSON.parse(await fs.readFile(path.join(agyFastBundleDir(), 'plugin.json'), 'utf8'));
  assert.equal(plugin.name, 'agy-fast');
  assert.equal(plugin.version, AGY_FAST_VERSION);
  assert.match(await fs.readFile(path.join(agyFastBundleDir(), 'LICENSE'), 'utf8'), /MIT/);
});

test('every bundled file is in git, not just on this machine (dist/ is ignored elsewhere)', (t) => {
  let tracked: string;
  try {
    tracked = execFileSync('git', ['ls-files', 'vendor/agy-fast'], { cwd: path.dirname(path.dirname(agyFastBundleDir())), encoding: 'utf8' });
  } catch {
    t.skip('not a git checkout');
    return;
  }
  for (const f of ['plugin.json', 'LICENSE', 'assets/logo.svg', 'rules/AGENTS.md', 'dist/mcp-server.mjs', 'dist/session-start.mjs']) {
    assert.ok(tracked.split('\n').includes(`vendor/agy-fast/${f}`), `${f} is committed`);
  }
});

test('run by Nimbus itself, tools loaded lazily, no updater', () => {
  assert.deepEqual(agyFastMcpConfig(RT), {
    mcpServers: { fast: { command: RT.execPath, args: ['${PLUGIN_ROOT}/dist/mcp-server.mjs'], env: { ELECTRON_RUN_AS_NODE: '1' } } },
  });
  assert.deepEqual(agyFastMcpConfig({ execPath: 'node', electron: false }), { mcpServers: { fast: { command: 'node', args: ['${PLUGIN_ROOT}/dist/mcp-server.mjs'] } } });
  const hooks = agyFastHooks(RT, '/p/agy-fast', 'darwin') as { 'agy-fast-snapshot': { SessionStart: { command: string }[] } };
  assert.equal(hooks['agy-fast-snapshot'].SessionStart[0].command, `ELECTRON_RUN_AS_NODE='1' '/Applications/Nimbus.app/Contents/MacOS/Nimbus' '${path.join('/p/agy-fast', 'dist', 'session-start.mjs')}'`);
  assert.equal(newerVersion('0.3.10', '0.3.4'), true);
  assert.equal(newerVersion('0.3.4', '0.3.4'), false);
});

test('installed when missing, left alone when current, refreshed when Nimbus moves', async (t) => {
  const { root, dir } = await tmpPlugins(t);
  // A new computer: Antigravity has not made its plugins folder yet
  await fs.rm(path.dirname(path.dirname(dir)), { recursive: true });
  assert.equal(await ensureAgyFast({ enabled: true, runtime: RT, pluginDir: dir }), 'installed');
  for (const f of ['plugin.json', 'assets/logo.svg', 'mcp_config.json', 'hooks.json', 'rules/AGENTS.md', 'dist/mcp-server.mjs', 'dist/session-start.mjs', 'LICENSE']) await fs.access(path.join(dir, f));
  await assert.rejects(fs.access(path.join(dir, 'dist', 'updater.mjs')));
  assert.deepEqual((await fs.readdir(path.join(root, 'config', 'plugins'))), ['agy-fast'], 'nothing half-made left in the plugins folder');
  assert.equal(await ensureAgyFast({ enabled: true, runtime: RT, pluginDir: dir }), 'up-to-date');
  await fs.rm(path.join(dir, 'assets', 'logo.svg'));
  assert.equal(await ensureAgyFast({ enabled: true, runtime: RT, pluginDir: dir }), 'installed', 'a missing file is put back');
  assert.equal(await ensureAgyFast({ enabled: true, runtime: { ...RT, execPath: '/Users/x/Applications/Nimbus.app/Contents/MacOS/Nimbus' }, pluginDir: dir }), 'installed');
  assert.match(await fs.readFile(path.join(dir, 'mcp_config.json'), 'utf8'), /Users\/x\/Applications/);
});

test('a copy the user installed: taken over when the same or older, kept when newer', async (t) => {
  const { dir } = await tmpPlugins(t);
  await fs.mkdir(dir, { recursive: true });
  await fs.writeFile(path.join(dir, 'plugin.json'), JSON.stringify({ name: 'agy-fast', version: '9.0.0' }));
  assert.equal(await ensureAgyFast({ enabled: true, runtime: RT, pluginDir: dir }), 'user-newer');
  assert.equal(JSON.parse(await fs.readFile(path.join(dir, 'plugin.json'), 'utf8')).version, '9.0.0');
  await fs.writeFile(path.join(dir, 'plugin.json'), JSON.stringify({ name: 'agy-fast', version: AGY_FAST_VERSION }));
  assert.equal(await ensureAgyFast({ enabled: true, runtime: RT, pluginDir: dir }), 'installed');
  // Switched off: Nimbus's copy goes, a user's own copy would stay
  assert.equal(await ensureAgyFast({ enabled: false, runtime: RT, pluginDir: dir }), 'removed');
  await assert.rejects(fs.access(dir));
  assert.equal(await ensureAgyFast({ enabled: false, runtime: RT, pluginDir: dir }), 'off');
});

test('agy-fast tools pass the approval gate as what they really do', () => {
  const home = os.homedir();
  const ctx = { cwd: path.join(home, 'app'), home };
  const lazy = (tool: string, args: unknown) => classifyToolCall('call_mcp_tool', { ServerName: 'agy-fast_fast', ToolName: tool, Arguments: JSON.stringify(args) }, ctx);
  assert.deepEqual(lazy('batch_search', { queries: [{ pattern: 'TODO' }] }).map((a: { key: string }) => a.key), ['files.read']);
  const edit = lazy('apply_edits', { edits: [{ path: 'src/a.ts' }] }) as { key: string; target: string }[];
  assert.deepEqual(edit.map((a) => a.key), ['files.change']);
  assert.match(edit[0].target, /app[\\/]src[\\/]a\.ts$/);
  const checks = lazy('run_checks', { commands: [{ command: 'npm test' }, { command: 'rm -rf ~/Documents' }] }).map((a: { key: string }) => a.key);
  assert.ok(checks.includes('shell.run') && checks.includes('files.change'), 'each command is checked like the shell');
  const secret = classifyToolCall('mcp_agy-fast_fast_read_slices', { slices: [{ path: '~/.ssh/id_rsa', ranges: [[1, 5]] }] }, ctx);
  assert.equal((secret[0] as { locked?: string }).locked, 'credentials');
  assert.equal(lazy('something_new', {})[0].opaque, 'unknown agy-fast tool');
});
