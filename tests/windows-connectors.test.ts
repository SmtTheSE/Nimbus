import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { findCommand, windowsExtensions } from '../backend/command-path.ts';
import { hookCommand, windowsLauncher } from '../backend/hook-command.ts';
import { downloadPluginExe, findExe, pluginDownload } from '../backend/google-accounts.ts';
import { tarProgram, unsafeArchivePath } from '../backend/antigravity-mcp.ts';
import { buildHookEntry } from '../backend/antigravity-bot/approval-hook-install.ts';
import { agyFastHooks } from '../backend/agy-fast.ts';
import { googlePrograms } from '../shared/account-access.ts';

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'nimbus-win-'));

test('Windows: a name with no ending is never taken as the program (npm puts a bash script there)', () => {
  assert.deepEqual(windowsExtensions('npx', { PATHEXT: '.COM;.EXE;.BAT;.CMD' }), ['.com', '.exe', '.bat', '.cmd']);
  assert.deepEqual(windowsExtensions('npx.cmd', { PATHEXT: '.COM;.EXE;.BAT;.CMD' }), ['']);
  assert.deepEqual(windowsExtensions('C:\\tools\\uvx.EXE', {}), ['']);
  // a dotted name that is not an ending still gets the endings
  assert.deepEqual(windowsExtensions('server.v2', { PATHEXT: '.EXE;.CMD' }), ['.exe', '.cmd']);
});

test('Windows: npx resolves to npx.cmd, not the bash script beside it', { skip: process.platform !== 'win32' }, () => {
  const dir = tmp();
  fs.writeFileSync(path.join(dir, 'npx'), '#!/usr/bin/env bash\n');
  fs.writeFileSync(path.join(dir, 'npx.cmd'), '@echo off\r\n');
  assert.equal(findCommand('npx', dir, 'win32'), path.join(dir, 'npx.cmd'));
  assert.equal(findCommand('npx.cmd', dir, 'win32'), path.join(dir, 'npx.cmd'));
});

test('hooks: POSIX form on macOS, a .cmd launcher run by its path on Windows', () => {
  assert.equal(
    hookCommand({ name: 'x', program: "/A/Nim'bus", script: '/s.mjs', env: { ELECTRON_RUN_AS_NODE: '1' }, launcherDir: '/unused', platform: 'darwin' }),
    `ELECTRON_RUN_AS_NODE='1' '/A/Nim'\\''bus' '/s.mjs'`,
  );
  const dir = tmp();
  const short = hookCommand({ name: 'approval-hook', program: 'C:\\P\\Nimbus.exe', script: 'C:\\P\\hook.js', env: { NIMBUS_DATA_DIR: 'C:\\Users\\Jane Doe\\Data 100%' }, launcherDir: dir, platform: 'win32', shortPath: () => 'C:\\Users\\JANEDO~1\\hooks\\APPROV~1.CMD' });
  assert.equal(short, 'C:\\Users\\JANEDO~1\\hooks\\APPROV~1.CMD', 'no spaces, no quotes: cmd and PowerShell both run it');
  const launcher = fs.readFileSync(path.join(dir, 'approval-hook.cmd'), 'utf8');
  assert.match(launcher, /set "NIMBUS_DATA_DIR=C:\\Users\\Jane Doe\\Data 100%%"/);
  assert.match(launcher, /"C:\\P\\Nimbus\.exe" "C:\\P\\hook\.js" %\*/);
  assert.ok(launcher.includes('\r\n'), 'Windows line endings');
  // No short name on this drive: quoted for cmd
  const quoted = hookCommand({ name: 'h', program: 'p.exe', script: 's', launcherDir: dir, platform: 'win32', shortPath: () => '' });
  assert.ok(quoted.startsWith('"') && quoted.endsWith('h.cmd"'));
  assert.doesNotMatch(windowsLauncher('a', 'b', { 'BAD KEY': 'x' }), /BAD KEY/);
});

test('the approval hook and agy-fast use the Windows launcher on Windows', { skip: process.platform !== 'win32' }, () => {
  const dataDir = tmp();
  const entry = buildHookEntry({ nodePath: process.execPath, script: 'C:\\x\\approval-hook.js', dataDir, env: { ELECTRON_RUN_AS_NODE: '1' } }, 'win32');
  const cmd = entry.PreToolUse[0].hooks[0].command;
  assert.match(cmd, /\.cmd"?$/i);
  assert.ok(fs.existsSync(path.join(dataDir, 'hooks', 'approval-hook.cmd')));
  const fast = agyFastHooks({ execPath: process.execPath, electron: true }, 'C:\\p\\agy-fast', 'win32') as { 'agy-fast-snapshot': { SessionStart: { command: string }[] } };
  assert.match(fast['agy-fast-snapshot'].SessionStart[0].command, /\.cmd"?$/i);
});

test('Google tools: the Windows .exe builds are found, the POSIX launchers are not', () => {
  const root = tmp();
  const roots = { plugins: path.join(root, 'config', 'plugins'), appData: path.join(root, 'antigravity') };
  // The launcher in bin/ is a shell script: never on Windows
  fs.mkdirSync(path.join(roots.appData, 'bin'), { recursive: true });
  fs.writeFileSync(path.join(roots.appData, 'bin', 'gmail'), '#!/bin/sh\n');
  assert.equal(findExe(roots, 'gmail', 'gmail', 'win32'), null);
  assert.equal(findExe(roots, 'gmail', 'gmail', 'darwin'), path.join(roots.appData, 'bin', 'gmail'));
  // plugin_bin/<cli>/<cli>.exe, where Antigravity keeps them
  fs.mkdirSync(path.join(roots.appData, 'plugin_bin', 'gmail'), { recursive: true });
  fs.writeFileSync(path.join(roots.appData, 'plugin_bin', 'gmail', 'gmail.exe'), 'MZ');
  assert.equal(findExe(roots, 'gmail', 'gmail', 'win32'), path.join(roots.appData, 'plugin_bin', 'gmail', 'gmail.exe'));
  // a pinned build in plugin_data wins
  const bin = path.join(roots.appData, 'plugin_data', 'gmail', 'bin');
  fs.mkdirSync(bin, { recursive: true });
  fs.writeFileSync(path.join(bin, 'gmail-999.exe'), 'MZ');
  fs.writeFileSync(path.join(bin, 'gmail-998'), 'not for windows');
  assert.equal(findExe(roots, 'gmail', 'gmail', 'win32'), path.join(bin, 'gmail-999.exe'));
});

test('Google tools: a new user gets the build downloaded, checked against the plugin\'s fingerprint', async () => {
  const root = tmp();
  const roots = { plugins: path.join(root, 'config', 'plugins'), appData: path.join(root, 'antigravity') };
  const bytes = Buffer.from('MZ fake gmail');
  const sha256 = crypto.createHash('sha256').update(bytes).digest('hex');
  fs.mkdirSync(path.join(roots.plugins, 'gmail'), { recursive: true });
  const url = 'https://storage.googleapis.com/antigravity-public/plugin/cli/1/windows_x86_64/gmail';
  fs.writeFileSync(path.join(roots.plugins, 'gmail', 'binaries.json'), JSON.stringify({ binaries: { gmail: { windows_amd64: { url, sha256 } } } }));
  assert.deepEqual(pluginDownload(roots, 'gmail', 'gmail', 'win32', 'x64'), { url, sha256 });
  assert.equal(pluginDownload(roots, 'gmail', 'gmail', 'win32', 'arm64'), null, 'no build listed for this computer');

  const fetchImpl = (async () => new Response(bytes)) as unknown as typeof fetch;
  const exe = await downloadPluginExe(roots, 'gmail', 'gmail', { fetchImpl, platform: 'win32', arch: 'x64' });
  assert.ok(exe && exe.endsWith('.exe'));
  assert.deepEqual(fs.readFileSync(exe!), bytes);
  assert.equal(findExe(roots, 'gmail', 'gmail', 'win32'), exe, 'found next time without a download');

  const wrong = (async () => new Response(Buffer.from('tampered'))) as unknown as typeof fetch;
  fs.rmSync(path.join(roots.appData, 'plugin_data'), { recursive: true });
  await assert.rejects(downloadPluginExe(roots, 'gmail', 'gmail', { fetchImpl: wrong, platform: 'win32', arch: 'x64' }), /fingerprint/);
  assert.equal(findExe(roots, 'gmail', 'gmail', 'win32'), null, 'a file that does not match is not kept');

  // Only Google's storage
  fs.writeFileSync(path.join(roots.plugins, 'gmail', 'binaries.json'), JSON.stringify({ binaries: { gmail: { windows_amd64: { url: 'https://evil.example/gmail', sha256 } } } }));
  assert.equal(pluginDownload(roots, 'gmail', 'gmail', 'win32', 'x64'), null);
});

test('plugin archives: Windows\'s own tar, and drive paths are refused', () => {
  assert.equal(tarProgram('win32', { SystemRoot: 'C:\\Windows' }), 'C:\\Windows\\System32\\tar.exe');
  assert.equal(tarProgram('darwin', {}), 'tar');
  assert.equal(unsafeArchivePath('C:/Windows/evil.dll'), true);
  assert.equal(unsafeArchivePath('C:evil'), true);
  assert.equal(unsafeArchivePath('plugin/plugin.json'), false);
});

test('per-bot Google access also sees the Windows ways of running the tools', () => {
  assert.deepEqual(googlePrograms('gmail readonly search is:unread'), ['gmail']);
  assert.deepEqual(googlePrograms(".\\gmail.exe mutate send --to a"), ['gmail']);
  assert.deepEqual(googlePrograms("& 'C:\\Users\\Jane Doe\\gcalendar.exe' readonly list"), ['gcalendar']);
  assert.deepEqual(googlePrograms('GDRIVE.EXE help'), ['gdrive']);
  assert.deepEqual(googlePrograms('gmailx readonly'), []);
});
