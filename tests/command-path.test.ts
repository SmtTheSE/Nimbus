import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { commonToolDirs, findCommand, isMissingProgramError, mergePath, missingProgramMessage, resolveLaunch, toolEnv } from '../backend/command-path.ts';
import { McpHub } from '../backend/mcp-hub.ts';

const posix = process.platform !== 'win32';

function binDir(...names: string[]): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nimbus-bin-'));
  for (const name of names) {
    const file = path.join(dir, name);
    fs.writeFileSync(file, '#!/bin/sh\nexit 0\n');
    fs.chmodSync(file, 0o755);
  }
  return dir;
}

test('mergePath keeps order and drops repeats and blanks', () => {
  assert.equal(mergePath(['/usr/bin:/bin', null, '/opt/homebrew/bin:/usr/bin', ''], 'darwin'), '/usr/bin:/bin:/opt/homebrew/bin');
  assert.equal(mergePath(['C:\\A;c:\\a', 'C:\\B'], 'win32'), 'C:\\A;C:\\B');
});

test('the usual install folders include Homebrew, Flutter and npm', () => {
  const mac = commonToolDirs('darwin', '/Users/me', {});
  assert.ok(mac.includes('/opt/homebrew/bin'));
  assert.ok(mac.includes('/Users/me/flutter/bin'));
  const win = commonToolDirs('win32', 'C:\\Users\\me', { APPDATA: 'C:\\Users\\me\\AppData\\Roaming' });
  assert.ok(win.includes('C:\\Users\\me\\AppData\\Roaming\\npm'));
});

test('findCommand finds an executable on the PATH, and only an executable', { skip: !posix }, () => {
  const dir = binDir('dart');
  fs.writeFileSync(path.join(dir, 'notes'), 'not a program');
  assert.equal(findCommand('dart', `/nope:${dir}`, 'darwin'), path.join(dir, 'dart'));
  assert.equal(findCommand('notes', dir, 'darwin'), null);
  assert.equal(findCommand('flutter', dir, 'darwin'), null);
  assert.equal(findCommand(path.join(dir, 'dart'), '', 'darwin'), path.join(dir, 'dart'));
});

test('resolveLaunch: a missing node runs on Nimbus\'s own; other missing programs get a plain message', { skip: !posix }, () => {
  const empty = binDir();
  const own = { command: '/Applications/Nimbus.app/Contents/MacOS/Nimbus', env: { ELECTRON_RUN_AS_NODE: '1' } };
  const node = resolveLaunch('node', 'Scientific Literature', { pathValue: empty, platform: 'darwin', bundledNode: own });
  assert.equal(node.command, own.command);
  assert.equal(node.env.ELECTRON_RUN_AS_NODE, '1');
  assert.equal(node.missing, undefined);

  const dart = resolveLaunch('dart', 'Dart and Flutter', { pathValue: empty, platform: 'darwin', bundledNode: own });
  assert.equal(dart.missing, "Dart and Flutter needs dart, which isn't installed on this computer. Install Flutter from flutter.dev (it includes Dart), then click Retry.");

  const found = resolveLaunch('dart', 'Dart and Flutter', { pathValue: binDir('dart'), platform: 'darwin' });
  assert.equal(found.missing, undefined);
  assert.equal(path.basename(found.command), 'dart');
});

test('missing-program wording', () => {
  assert.equal(isMissingProgramError('spawn dart ENOENT'), true);
  assert.equal(isMissingProgramError("'uvx' is not recognized as an internal or external command"), true);
  assert.equal(isMissingProgramError('Connection closed'), false);
  assert.match(missingProgramMessage('X', 'C:\\tools\\mystery.exe'), /^X needs mystery, which isn't installed on this computer, or Nimbus can't find it/);
});

test('hub: a node server starts through the resolved launch, not a bare spawn', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nimbus-hub-path-'));
  const script = path.join(dir, 'server.mjs');
  const sdk = path.join(import.meta.dirname, '..', 'node_modules', '@modelcontextprotocol', 'sdk', 'dist', 'esm');
  fs.writeFileSync(script, `
import { McpServer } from ${JSON.stringify(pathToFileURL(path.join(sdk, 'server', 'mcp.js')).href)};
import { StdioServerTransport } from ${JSON.stringify(pathToFileURL(path.join(sdk, 'server', 'stdio.js')).href)};
const s = new McpServer({ name: 't', version: '1' });
s.tool('ping', 'Ping', async () => ({ content: [{ type: 'text', text: 'pong' }] }));
await s.connect(new StdioServerTransport());
`);
  const server = { id: 'lit', name: 'Scientific Literature', transport: 'stdio', command: 'node', args: [script], url: '', headers: {}, env: { PATH: binDir() }, enabled: true, builtin: false, description: '' };
  const store = { dataDir: dir, getState: () => ({ mcpServers: [server], settings: { safetyMode: 'yolo' } }) } as any;
  const hub = new McpHub(store);
  try {
    const res = await hub.connectServer({ ...server, env: {} } as any);
    assert.equal(res.ok, true, res.error);
    assert.equal(res.toolCount, 1);
  } finally {
    await hub.shutdown();
  }
});

test('hub: a program that is not installed says so instead of "spawn … ENOENT"', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nimbus-hub-missing-'));
  const server = { id: 'dart', name: 'Dart and Flutter', transport: 'stdio', command: 'definitely-not-installed-nimbus-tool', args: [], url: '', headers: {}, env: {}, enabled: true, builtin: false, description: '' };
  const hub = new McpHub({ dataDir: dir, getState: () => ({ mcpServers: [server], settings: {} }) } as any);
  const res = await hub.connectServer(server as any);
  assert.equal(res.ok, false);
  assert.match(res.error || '', /^Dart and Flutter needs definitely-not-installed-nimbus-tool, which isn't installed on this computer/);
  assert.doesNotMatch(res.error || '', /ENOENT/);
});

test('toolEnv swaps in the full PATH and keeps one PATH key', () => {
  const mac = toolEnv({ PATH: '/usr/bin:/bin', HOME: '/Users/a' }, '/opt/homebrew/bin:/usr/bin:/bin');
  assert.equal(mac.PATH, '/opt/homebrew/bin:/usr/bin:/bin');
  assert.equal(mac.HOME, '/Users/a');
  const win = toolEnv({ Path: 'C:\\Windows', USERPROFILE: 'C:\\Users\\a' }, 'C:\\Program Files\\nodejs;C:\\Windows');
  assert.equal(win.Path, 'C:\\Program Files\\nodejs;C:\\Windows');
  assert.equal(Object.keys(win).filter((k) => k.toUpperCase() === 'PATH').length, 1);
  const none = toolEnv({ HOME: '/h' }, '/usr/bin');
  assert.equal(none.PATH, '/usr/bin');
});
