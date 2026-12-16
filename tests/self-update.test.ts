import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import type { AddressInfo } from 'node:net';
import { appBundleOf, macSwapScript, selfUpdateFileName, shQuote, WINDOWS_SILENT_ARGS, windowsRelaunchArgs } from '../backend/updates.ts';
import { SelfUpdater, BUNDLE_ID, removeQuietly } from '../backend/self-update.ts';
import type { UpdateStatus } from '../backend/updates.ts';

const sha = (b: Buffer) => crypto.createHash('sha256').update(b).digest('hex');
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'nimbus-self-'));

/** A local stand-in for GitHub serving one release file and its checksum. */
async function fakeGithub(name: string, body: Buffer, version = '2.0.0') {
  const server = http.createServer((req, res) => {
    const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    if (req.url === '/api') {
      res.end(
        JSON.stringify({
          tag_name: `v${version}`,
          html_url: 'https://github.com/SmtTheSE/Nimbus/releases/tag/x',
          assets: [
            { name, browser_download_url: `${base}/dl/${name}`, size: body.length },
            { name: 'SHA256SUMS.txt', browser_download_url: `${base}/dl/SHA256SUMS.txt`, size: 100 },
          ],
        }),
      );
    } else if (req.url === `/dl/${name}`) res.end(body);
    else if (req.url === '/dl/SHA256SUMS.txt') res.end(`${sha(body)}  ${name}\n`);
    else {
      res.statusCode = 404;
      res.end();
    }
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  return { env: { api: `${base}/api`, prefix: `${base}/dl/` }, close: () => server.close() };
}

test('the restart-to-update file is the app zip on macOS and the setup exe on Windows', () => {
  assert.equal(selfUpdateFileName('darwin', 'arm64'), 'Nimbus-mac-arm64.zip');
  assert.equal(selfUpdateFileName('darwin', 'x64'), 'Nimbus-mac-x64.zip');
  assert.equal(selfUpdateFileName('win32', 'x64'), 'Nimbus-win-x64.exe');
  assert.equal(selfUpdateFileName('linux', 'x64'), null);
  assert.deepEqual([...WINDOWS_SILENT_ARGS], ['/S', '--force-run', '--updated']);
});

test('the app folder is found from the running executable, never for a dev run', () => {
  assert.equal(appBundleOf('/Applications/Nimbus.app/Contents/MacOS/Nimbus'), '/Applications/Nimbus.app');
  assert.equal(appBundleOf('/Users/me/Apps/My Nimbus.app/Contents/MacOS/Nimbus'), '/Users/me/Apps/My Nimbus.app');
  assert.equal(appBundleOf('/repo/node_modules/electron/dist/Electron.app/Contents/MacOS/Electron'), null);
  assert.equal(appBundleOf('C:\\Program Files\\Nimbus\\Nimbus.exe'), null);
});

test('paths in the swap script are always one quoted word', () => {
  assert.equal(shQuote("it's here"), `'it'\\''s here'`);
  const script = macSwapScript({ pid: 42, app: '/Applications/Nimbus.app', staged: "/tmp/a b/x'y.app", backup: '/tmp/old.app' });
  assert.match(script, /^#!\/bin\/sh\n/);
  assert.match(script, /pid=42\n/);
  assert.ok(script.includes(`mv '/tmp/a b/x'\\''y.app' '/Applications/Nimbus.app'`));
  assert.ok(script.trimEnd().endsWith(`open '/Applications/Nimbus.app'`));
  assert.doesNotMatch(script, /launchctl/, 'no agent named: nothing to pause');
  const paused = macSwapScript({ pid: 42, app: '/A.app', staged: '/S.app', backup: '/B.app', agentLabel: 'com.nimbus.background-runner' });
  assert.ok(paused.indexOf('launchctl bootout "gui/$(id -u)/com.nimbus.background-runner"') < paused.indexOf('mv '), 'the background runner is paused before the app is swapped');
});

test('the swap script replaces the app after Nimbus quits, and puts the old one back if the new one is missing', { skip: process.platform === 'win32' }, () => {
  const dir = tmp();
  const bin = path.join(dir, 'bin');
  fs.mkdirSync(bin);
  // A stand-in `open` that records what it was asked to open
  fs.writeFileSync(path.join(bin, 'open'), `#!/bin/sh\necho "$1" > ${shQuote(path.join(dir, 'opened'))}\n`, { mode: 0o755 });
  // A stand-in `launchctl`, so the test never touches the real background runner
  fs.writeFileSync(path.join(bin, 'launchctl'), `#!/bin/sh\necho "$@" > ${shQuote(path.join(dir, 'launchctl'))}\n`, { mode: 0o755 });
  const env = { ...process.env, PATH: `${bin}:/bin:/usr/bin` };
  const app = path.join(dir, 'Apps', 'Nimbus.app');
  const staged = path.join(dir, 'staged', 'Nimbus.app');
  for (const [p, v] of [[app, 'old'], [staged, 'new']] as const) {
    fs.mkdirSync(p, { recursive: true });
    fs.writeFileSync(path.join(p, 'version'), v);
  }
  const done = 999_999; // a pid that is not running: no wait
  const script = path.join(dir, 'swap.sh');
  fs.writeFileSync(script, macSwapScript({ pid: done, app, staged, backup: path.join(dir, 'previous.app'), agentLabel: 'com.nimbus.test-agent' }));
  execFileSync('/bin/sh', [script], { env });
  assert.match(fs.readFileSync(path.join(dir, 'launchctl'), 'utf8'), /^bootout gui\/\d+\/com\.nimbus\.test-agent/, 'the background runner is paused for the swap');
  assert.equal(fs.readFileSync(path.join(app, 'version'), 'utf8'), 'new');
  assert.equal(fs.existsSync(path.join(dir, 'previous.app')), false, 'the old app is removed');
  assert.equal(fs.readFileSync(path.join(dir, 'opened'), 'utf8').trim(), app, 'Nimbus opens again');

  // The staged app is gone (a failed unpack): the old app stays and still opens
  fs.rmSync(path.join(dir, 'opened'));
  execFileSync('/bin/sh', [script], { env });
  assert.equal(fs.readFileSync(path.join(app, 'version'), 'utf8'), 'new', 'the app in place is kept');
  assert.equal(fs.readFileSync(path.join(dir, 'opened'), 'utf8').trim(), app);
});

test('Windows: the checked setup exe is downloaded in the background, then run silently on restart', async () => {
  const exe = Buffer.from('setup '.repeat(500));
  const gh = await fakeGithub('Nimbus-win-x64.exe', exe);
  try {
    const launched: Array<[string, string[]]> = [];
    const seen: string[] = [];
    const u = new SelfUpdater({ version: '1.0.0', dir: tmp(), exePath: 'C:\\Nimbus\\Nimbus.exe', platform: 'win32', arch: 'x64', env: gh.env, launch: (c, a) => { launched.push([c, a]); return 4242; } });
    u.on('status', (s: UpdateStatus) => seen.push(s.state));
    assert.deepEqual(u.apply(), { ok: false, error: 'No update is ready yet.' });
    const st = await u.check();
    assert.equal(st.state, 'ready');
    assert.deepEqual([...new Set(seen)], ['downloading', 'ready']);
    assert.deepEqual(u.apply(), { ok: true, how: 'installer' });
    assert.equal(launched.length, 2, 'the installer, then the watcher that opens Nimbus again');
    assert.deepEqual(fs.readFileSync(launched[0][0]), exe, 'the file run is the checked download');
    assert.deepEqual(launched[0][1], ['/S', '--force-run', '--updated']);
    assert.match(launched[1][0], /powershell\.exe$/i);
    assert.deepEqual(launched[1][1], windowsRelaunchArgs({ installerPid: 4242, exe: 'C:\\Nimbus\\Nimbus.exe' }));
    assert.equal((await u.check()).state, 'ready', 'a second check keeps the download');
  } finally {
    gh.close();
  }
});

test('checks come often like other apps, and a failed check never hides a downloaded update', async () => {
  const gh = await fakeGithub('Nimbus-win-x64.exe', Buffer.from('setup'));
  const u = new SelfUpdater({ version: '1.0.0', dir: tmp(), exePath: 'C:\\Nimbus\\Nimbus.exe', platform: 'win32', arch: 'x64', env: gh.env, launch: () => {} });
  try {
    // Coming back to Nimbus checks only when the last check is old enough
    const first = u.checkIfStale(15 * 60_000);
    assert.ok(first);
    assert.equal((await first).state, 'ready');
    assert.equal(u.checkIfStale(15 * 60_000), null, 'just checked: no second request');
    assert.ok(u.checkIfStale(15 * 60_000, Date.now() + 16 * 60_000), 'an old check is redone');
    await u.check();
  } finally {
    gh.close();
  }
  // GitHub can't be reached now: the downloaded update stays ready
  const warn = console.warn;
  console.warn = () => {};
  try {
    assert.equal((await u.check()).state, 'ready');
    assert.equal(u.status?.state, 'ready');
  } finally {
    console.warn = warn;
  }
});

test('an update that is ready is still ready after Nimbus quits, unless it was changed or is already in', async () => {
  const exe = Buffer.from('setup '.repeat(500));
  const gh = await fakeGithub('Nimbus-win-x64.exe', exe);
  const dir = tmp();
  const make = (env: object, version = '1.0.0') => new SelfUpdater({ version, dir, exePath: 'C:\\Nimbus\\Nimbus.exe', platform: 'win32', arch: 'x64', env, launch: () => {} });
  assert.equal((await make(gh.env).check()).state, 'ready');
  gh.close();
  // Opened again with no internet
  const offline = { ...gh.env };
  const again = make(offline);
  const seen: string[] = [];
  again.on('status', (s: UpdateStatus) => seen.push(s.state));
  assert.equal((await again.check()).state, 'ready');
  assert.equal(seen[0], 'ready', 'shown at once');
  assert.equal(again.apply().ok, true);
  assert.equal((await make(offline, '2.0.0').check()).state, 'error', 'already in: not offered again');
  fs.writeFileSync(path.join(dir, 'Nimbus-win-x64.exe'), 'something else');
  const tampered = make(offline);
  assert.equal((await tampered.check()).state, 'error');
  assert.equal(tampered.apply().ok, false);
});

test('a ready update stays on offer while a newer one comes down', async () => {
  const one = await fakeGithub('Nimbus-win-x64.exe', Buffer.from('one'), '2.0.0');
  const two = await fakeGithub('Nimbus-win-x64.exe', Buffer.from('two two'), '3.0.0');
  const env = { ...one.env };
  const u = new SelfUpdater({ version: '1.0.0', dir: tmp(), exePath: 'C:\\Nimbus\\Nimbus.exe', platform: 'win32', arch: 'x64', env, launch: () => {} });
  try {
    await u.check();
    Object.assign(env, two.env);
    const seen: string[] = [];
    u.on('status', (s: UpdateStatus) => seen.push(s.state));
    const st = await u.check();
    assert.equal(st.state === 'ready' && st.latest, '3.0.0');
    assert.deepEqual(seen, ['ready'], 'the Update button never goes away');
  } finally {
    one.close();
    two.close();
  }
});

test('a failed check is tried again soon, and never hides an update that was found', async () => {
  const gh = await fakeGithub('Nimbus-mac-arm64.zip', Buffer.from('zip'));
  const env: { api: string; prefix: string } = { ...gh.env, api: gh.env.api.replace('/api', '/down') };
  const u = new SelfUpdater({ version: '1.0.0', dir: tmp(), exePath: '/x', platform: 'darwin', arch: 'arm64', env, retryMs: [50] });
  try {
    assert.equal((await u.check()).state, 'error');
    assert.ok(u.checkIfStale(15 * 60_000, Date.now() + 61_000), 'a minute is enough after a failure');
    Object.assign(env, gh.env);
    await new Promise<void>((r) => u.on('status', (s: UpdateStatus) => s.state === 'available' && r()));
    Object.assign(env, { api: gh.env.api.replace('/api', '/down') });
    assert.equal((await u.check()).state, 'available');
  } finally {
    gh.close();
  }
});

test('an update that cannot be put in place is still offered, without a restart', async () => {
  const gh = await fakeGithub('Nimbus-mac-arm64.zip', Buffer.from('zip'));
  try {
    // A dev run is not inside an app folder, so Nimbus cannot swap itself
    const u = new SelfUpdater({ version: '1.0.0', dir: tmp(), exePath: '/repo/node_modules/electron/dist/Electron.app/Contents/MacOS/Electron', platform: 'darwin', arch: 'arm64', env: gh.env });
    assert.equal((await u.check()).state, 'available');
    assert.equal((await new SelfUpdater({ version: '2.0.0', dir: tmp(), exePath: '/x', platform: 'darwin', arch: 'arm64', env: gh.env }).check()).state, 'current');
  } finally {
    gh.close();
  }
});

test('macOS: the app zip is checked, unpacked and read back before it is offered, then swapped in on restart', { skip: process.platform !== 'darwin' }, async () => {
  const dir = tmp();
  // Build a release zip of a tiny Nimbus.app the way electron-builder ships it
  const makeZip = (id: string, version: string) => {
    const src = path.join(tmp(), 'Nimbus.app');
    fs.mkdirSync(path.join(src, 'Contents', 'MacOS'), { recursive: true });
    fs.writeFileSync(path.join(src, 'Contents', 'MacOS', 'Nimbus'), version);
    fs.writeFileSync(
      path.join(src, 'Contents', 'Info.plist'),
      `<?xml version="1.0" encoding="UTF-8"?><!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd"><plist version="1.0"><dict><key>CFBundleIdentifier</key><string>${id}</string><key>CFBundleShortVersionString</key><string>${version}</string></dict></plist>`,
    );
    const zip = path.join(path.dirname(src), 'out.zip');
    execFileSync('/usr/bin/ditto', ['-c', '-k', '--keepParent', src, zip]);
    return fs.readFileSync(zip);
  };
  const installed = path.join(dir, 'Applications', 'Nimbus.app');
  fs.mkdirSync(path.join(installed, 'Contents', 'MacOS'), { recursive: true });
  fs.writeFileSync(path.join(installed, 'Contents', 'MacOS', 'Nimbus'), '1.0.0');
  const exePath = path.join(installed, 'Contents', 'MacOS', 'Nimbus');

  const good = await fakeGithub('Nimbus-mac-arm64.zip', makeZip(BUNDLE_ID, '2.0.0'));
  try {
    const scripts: string[] = [];
    const u = new SelfUpdater({ version: '1.0.0', dir: path.join(dir, 'updates'), exePath, platform: 'darwin', arch: 'arm64', env: good.env, pid: 999_999, launch: (c, a) => scripts.push(a[0]) });
    const st = await u.check();
    assert.equal(st.state, 'ready');
    // Same signature (here: none on either), so macOS keeps its permissions and nothing extra is said
    assert.equal(st.state === 'ready' && st.asksAgain, false);
    assert.deepEqual(u.apply(), { ok: true, how: 'swap' });
    // Run the script it wrote, with a stand-in `open`
    const bin = path.join(dir, 'bin');
    fs.mkdirSync(bin);
    fs.writeFileSync(path.join(bin, 'open'), '#!/bin/sh\nexit 0\n', { mode: 0o755 });
    // A stand-in `launchctl` too: the real one would unload this Mac's own background runner
    fs.writeFileSync(path.join(bin, 'launchctl'), '#!/bin/sh\nexit 0\n', { mode: 0o755 });
    execFileSync('/bin/sh', [scripts[0]], { env: { ...process.env, PATH: `${bin}:/bin:/usr/bin` } });
    assert.equal(fs.readFileSync(exePath, 'utf8'), '2.0.0', 'the new app is in place');
  } finally {
    good.close();
  }

  // Signed differently (say, this copy was built on the Mac): still updates in place, and says macOS will ask again
  const resigned = await fakeGithub('Nimbus-mac-arm64.zip', makeZip(BUNDLE_ID, '2.0.0'));
  try {
    const cert = 'identifier "io.github.smtthese.nimbus" and certificate root = H"6adee09600602cb533a0732bd0584b50e5d2ce77"';
    const u = new SelfUpdater({
      version: '1.0.0',
      dir: path.join(dir, 'updates-resigned'),
      exePath,
      platform: 'darwin',
      arch: 'arm64',
      env: resigned.env,
      launch: () => {},
      readRequirement: async (bundle) => (bundle === path.dirname(path.dirname(path.dirname(exePath))) ? cert : cert.replace('6adee', '00000')),
    });
    const st = await u.check();
    assert.equal(st.state, 'ready', 'never falls back to the installer just for a new signature');
    assert.equal(st.state === 'ready' && st.asksAgain, true);
    assert.deepEqual(u.apply(), { ok: true, how: 'swap' });
  } finally {
    resigned.close();
  }

  // A zip that is not Nimbus, or not the version the release says, is refused
  for (const [id, version, why] of [['com.example.other', '2.0.0', /not Nimbus/], [BUNDLE_ID, '1.9.0', /not version 2\.0\.0/]] as const) {
    const bad = await fakeGithub('Nimbus-mac-arm64.zip', makeZip(id, version));
    try {
      const u = new SelfUpdater({ version: '1.0.0', dir: path.join(dir, 'updates-bad'), exePath, platform: 'darwin', arch: 'arm64', env: bad.env });
      const warn = console.warn;
      const warned: string[] = [];
      console.warn = (...a: unknown[]) => void warned.push(a.join(' '));
      try {
        assert.equal((await u.check()).state, 'available', 'still offered through the installer');
      } finally {
        console.warn = warn;
      }
      assert.match(warned.join('\n'), why);
      assert.deepEqual(u.apply(), { ok: false, error: 'No update is ready yet.' });
    } finally {
      bad.close();
    }
  }
});

test('Windows: Nimbus opens again after the installer, only if the installer did not open it', () => {
  const args = windowsRelaunchArgs({ installerPid: 77, exe: "C:\\Users\\o'brien\\Nimbus\\Nimbus.exe" });
  assert.deepEqual(args.slice(0, 6), ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-WindowStyle', 'Hidden']);
  const script = args[args.length - 1];
  assert.ok(script.indexOf('Wait-Process -Id $p') < script.indexOf('Start-Process'), 'waits for the installer first');
  assert.match(script, /\$p = 77;/);
  assert.ok(script.includes("$exe = 'C:\\Users\\o''brien\\Nimbus\\Nimbus.exe'"), 'the path is one quoted PowerShell string');
  assert.match(script, /Get-Process -Name 'Nimbus'/);
  assert.match(script, /\$running\.Count -eq 0/, 'a Nimbus the installer already opened is left alone');
  assert.match(script, /-Timeout 600/);
});

test('an old download that Windows still holds open is left for later, never an error', () => {
  const dir = tmp();
  fs.writeFileSync(path.join(dir, 'x'), 'x');
  removeQuietly(dir);
  assert.equal(fs.existsSync(dir), false);
  removeQuietly(path.join(dir, 'missing'));
  const orig = fs.rmSync;
  try {
    (fs as { rmSync: unknown }).rmSync = () => { throw Object.assign(new Error('EPERM: operation not permitted, unlink'), { code: 'EPERM' }); };
    assert.doesNotThrow(() => removeQuietly('C:\\busy'));
    (fs as { rmSync: unknown }).rmSync = () => { throw Object.assign(new Error('boom'), { code: 'EINVAL' }); };
    assert.throws(() => removeQuietly('C:\\other'), /boom/);
  } finally {
    (fs as { rmSync: unknown }).rmSync = orig;
  }
});
