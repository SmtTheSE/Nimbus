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

test('Windows PATH as saved now: machine then user, %VARS% expanded', async () => {
  const { windowsSavedPath } = await import('../backend/command-path.ts');
  const reg: Record<string, string> = {
    'HKLM\\SYSTEM\\CurrentControlSet\\Control\\Session Manager\\Environment': '\r\nHKEY_LOCAL_MACHINE\\...\r\n    Path    REG_EXPAND_SZ    C:\\Windows\\system32;C:\\Program Files\\nodejs\\\r\n',
    'HKCU\\Environment': '\r\nHKEY_CURRENT_USER\\Environment\r\n    Path    REG_EXPAND_SZ    %USERPROFILE%\\.local\\bin;%LocalAppData%\\Programs\\Python\\Python313\\Scripts\r\n',
  };
  const got = windowsSavedPath((k) => reg[k] || '', { USERPROFILE: 'C:\\Users\\Zwe Lin', LOCALAPPDATA: 'C:\\Users\\Zwe Lin\\AppData\\Local' });
  assert.equal(got, 'C:\\Windows\\system32;C:\\Program Files\\nodejs\\;C:\\Users\\Zwe Lin\\.local\\bin;C:\\Users\\Zwe Lin\\AppData\\Local\\Programs\\Python\\Python313\\Scripts');
  assert.equal(windowsSavedPath(() => ''), null);
});

test('Windows tool folders include nvm-windows, Volta, Scoop, Docker and each Python\'s Scripts', async () => {
  const { commonToolDirs, windowsPythonDirs } = await import('../backend/command-path.ts');
  const env = { APPDATA: 'C:\\U\\AppData\\Roaming', LOCALAPPDATA: 'C:\\U\\AppData\\Local', ProgramFiles: 'C:\\Program Files', NVM_SYMLINK: 'C:\\nvm4w\\nodejs' };
  const dirs = commonToolDirs('win32', 'C:\\U', env);
  for (const d of ['C:\\nvm4w\\nodejs', 'C:\\U\\AppData\\Local\\Volta\\bin', 'C:\\U\\scoop\\shims', 'C:\\Program Files\\Docker\\Docker\\resources\\bin', 'C:\\U\\.cargo\\bin']) assert.ok(dirs.includes(d), d);
  const py = windowsPythonDirs('C:\\U', env, (d) => (d.endsWith('Programs\\Python') ? ['Python311', 'Python313', 'Launcher'] : d.endsWith('Roaming\\Python') ? ['Python313'] : []));
  assert.deepEqual(py, [
    'C:\\U\\AppData\\Local\\Programs\\Python\\Python313',
    'C:\\U\\AppData\\Local\\Programs\\Python\\Python313\\Scripts',
    'C:\\U\\AppData\\Local\\Programs\\Python\\Python311',
    'C:\\U\\AppData\\Local\\Programs\\Python\\Python311\\Scripts',
    'C:\\U\\AppData\\Roaming\\Python\\Python313\\Scripts',
  ]);
});

test('Antigravity is found where Windows says it is installed', async () => {
  const { agyNodeCandidates, windowsInstallFolders } = await import('../backend/antigravity-mcp.ts');
  const reg = [
    'HKEY_CURRENT_USER\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\{abc}_is1',
    '    DisplayName    REG_SZ    Antigravity',
    '    InstallLocation    REG_SZ    D:\\Apps\\Antigravity\\',
    '    DisplayIcon    REG_SZ    D:\\Apps\\Antigravity\\Antigravity.exe,0',
    'HKEY_CURRENT_USER\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\other',
    '    DisplayName    REG_SZ    Something Else',
    'HKEY_CURRENT_USER\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\empty',
    '    DisplayName    REG_SZ    Antigravity Tools',
    '    InstallLocation    REG_SZ    ',
    '    InstallSource    REG_SZ    D:\\temp',
    '    InstallLocation    REG_SZ    C:\\Else',
  ].join('\r\n');
  assert.deepEqual(windowsInstallFolders('Antigravity', (k) => (k.startsWith('HKCU') ? reg : '')), ['D:\\Apps\\Antigravity']);
  const c = agyNodeCandidates('win32', 'C:\\U', { LOCALAPPDATA: 'C:\\U\\AppData\\Local' }, () => ['D:\\Apps\\Antigravity']);
  assert.equal(c[0], 'D:\\Apps\\Antigravity\\Antigravity.exe');
  assert.ok(c.includes('C:\\U\\AppData\\Local\\Programs\\Antigravity\\Antigravity.exe'));
});

test('a launcher file runs the script on Nimbus\'s runtime, for CLIs that take no environment', async () => {
  const { launcherFile } = await import('../backend/hook-command.ts');
  const dir = tmp();
  const sh = launcherFile({ name: 'nimbus-os-control', program: "/A/Nim'bus", script: '/s.mjs', env: { ELECTRON_RUN_AS_NODE: '1' }, dir, platform: 'darwin' });
  assert.equal(fs.readFileSync(sh, 'utf8'), `#!/bin/sh\nELECTRON_RUN_AS_NODE='1' exec '/A/Nim'\\''bus' '/s.mjs' "$@"\n`);
  const cmd = launcherFile({ name: 'nimbus-os-control', program: 'C:\\P\\Nimbus.exe', script: 'C:\\s.mjs', env: { ELECTRON_RUN_AS_NODE: '1' }, dir, platform: 'win32' });
  assert.ok(cmd.endsWith('.cmd'));
  assert.match(fs.readFileSync(cmd, 'utf8'), /set "ELECTRON_RUN_AS_NODE=1"\r\n"C:\\P\\Nimbus\.exe" "C:\\s\.mjs" %\*/);
});

test('command-line engines reach added servers through the Hub, so each account keeps its own sign-in', async () => {
  const { writeRuntimeMcpConfig } = await import('../backend/cli-agent-runner.ts');
  const dir = tmp();
  const servers = [
    { id: 'os', name: 'OS', transport: 'stdio', command: 'node', args: ['__BUILTIN_OS_MCP__'], enabled: true, builtin: true },
    { id: 'gh', name: 'GitHub', transport: 'http', url: 'https://api.githubcopilot.com/mcp/', enabled: true, builtin: false },
    { id: 'gh-2', name: 'GitHub (work)', transport: 'http', url: 'https://api.githubcopilot.com/mcp/', account: 'work', enabled: true, builtin: false },
  ];
  const file = await writeRuntimeMcpConfig(dir, { getState: () => ({ mcpServers: servers }) } as any, '/app/mcp-server/os-control.mjs');
  const json = JSON.parse(fs.readFileSync(file, 'utf8'));
  assert.deepEqual(Object.keys(json.mcpServers).sort(), ['nimbus-hub', 'os']);
  assert.equal(json.mcpServers['nimbus-hub'].args[0], path.join('/app/mcp-server', 'nimbus-hub-mcp.mjs'));
});

test('a save Windows will not let Nimbus replace is written over instead', async () => {
  const { renameRetrying, renameRetryingSync } = await import('../backend/durable-file.ts');
  // Stand-in for "the file is busy": rename refused, writing allowed
  const fsp = (await import('node:fs/promises')).default;
  const dir = tmp();
  const target = path.join(dir, 'config.json');
  fs.writeFileSync(target, 'old');
  const tmpFile = path.join(dir, '.config.json.nimbus-1');
  fs.writeFileSync(tmpFile, 'new');
  const realRename = fsp.rename;
  const busy = Object.assign(new Error('EPERM: operation not permitted, rename'), { code: 'EPERM' });
  (fsp as any).rename = async () => { throw busy; };
  try {
    await renameRetrying(tmpFile, target, { tries: 3, wait: async () => {} });
  } finally {
    (fsp as any).rename = realRename;
  }
  assert.equal(fs.readFileSync(target, 'utf8'), 'new');
  assert.equal(fs.existsSync(tmpFile), false, 'no temp file left behind');

  fs.writeFileSync(tmpFile, 'newer');
  const realSync = fs.renameSync;
  (fs as any).renameSync = () => { throw busy; };
  try {
    renameRetryingSync(tmpFile, target, { tries: 3, wait: () => {} });
  } finally {
    (fs as any).renameSync = realSync;
  }
  assert.equal(fs.readFileSync(target, 'utf8'), 'newer');
});
