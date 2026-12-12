import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import type { AddressInfo } from 'node:net';
import { checkForUpdate, compareVersions, downloadInstaller, installerName, parseRelease, parseSums, parseVersion, DOWNLOAD_PREFIX } from '../backend/updates.ts';

const sha = (b: Buffer) => crypto.createHash('sha256').update(b).digest('hex');

test('versions compare numerically and pre-releases are never offered', () => {
  assert.deepEqual(parseVersion('v1.10.2'), [1, 10, 2]);
  assert.equal(parseVersion('1.2.3-beta.1'), null);
  assert.equal(parseVersion('latest'), null);
  assert.ok(compareVersions('1.10.0', '1.9.9') > 0, '1.10 is newer than 1.9');
  assert.equal(compareVersions('v2.0.0', '2.0.0'), 0);
  assert.ok(Number.isNaN(compareVersions('x', '1.0.0')));
});

test('release JSON from the network is validated: drafts, pre-releases, foreign URLs and odd names are dropped', () => {
  const asset = (name: string, url: string) => ({ name, browser_download_url: url, size: 10 });
  const ok = parseRelease({
    tag_name: 'v1.2.0',
    html_url: 'https://github.com/SmtTheSE/Nimbus/releases/tag/v1.2.0',
    assets: [
      asset('Nimbus-win-x64.exe', `${DOWNLOAD_PREFIX}v1.2.0/Nimbus-win-x64.exe`),
      asset('evil.exe', 'https://evil.example/evil.exe'),
      asset('../../etc/passwd', `${DOWNLOAD_PREFIX}v1.2.0/x`),
      { name: 5 },
    ],
  });
  assert.deepEqual(ok?.assets.map((a) => a.name), ['Nimbus-win-x64.exe']);
  assert.equal(ok?.version, '1.2.0');
  assert.equal(parseRelease({ tag_name: 'v1.2.0', prerelease: true }), null);
  assert.equal(parseRelease({ tag_name: 'v1.2.0', draft: true }), null);
  assert.equal(parseRelease({ tag_name: 'nightly' }), null);
  assert.equal(parseRelease('nope'), null);
  assert.match(parseRelease({ tag_name: 'v1.0.1', html_url: 'https://evil.example/' })!.page, /^https:\/\/github\.com\/SmtTheSE\/Nimbus\//);
});

test('installers are named like electron-builder names them', () => {
  assert.equal(installerName('darwin', 'arm64'), 'Nimbus-mac-arm64.dmg');
  assert.equal(installerName('darwin', 'x64'), 'Nimbus-mac-x64.dmg');
  assert.equal(installerName('win32', 'x64'), 'Nimbus-win-x64.exe');
  assert.equal(installerName('win32', 'arm64'), null);
  assert.equal(installerName('linux', 'x64'), null);
});

test('checksum lines are parsed from sha256sum output', () => {
  const h = 'a'.repeat(64);
  const m = parseSums(`${h}  Nimbus-win-x64.exe\n${h.toUpperCase()} *Nimbus-mac-x64.dmg\nnot a line\n`);
  assert.equal(m.get('Nimbus-win-x64.exe'), h);
  assert.equal(m.get('Nimbus-mac-x64.dmg'), h, 'a binary-mode star and upper case are accepted');
  assert.equal(m.size, 2);
});

/** A local stand-in for GitHub: the API, the installer and SHA256SUMS.txt. */
async function fakeGithub(opts: { installer: Buffer; sumFor?: Buffer; sums?: boolean | 'unlisted'; version?: string; size?: number; serve?: http.RequestListener }) {
  const name = 'Nimbus-win-x64.exe';
  const server = http.createServer((req, res) => {
    const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    if (req.url === '/api') {
      const assets = [{ name, browser_download_url: `${base}/dl/${name}`, size: opts.size ?? opts.installer.length }];
      if (opts.sums !== false) assets.push({ name: 'SHA256SUMS.txt', browser_download_url: `${base}/dl/SHA256SUMS.txt`, size: 100 });
      res.end(JSON.stringify({ tag_name: `v${opts.version ?? '1.1.0'}`, html_url: 'https://github.com/SmtTheSE/Nimbus/releases/tag/x', assets }));
    } else if (req.url === `/dl/${name}`) {
      if (opts.serve) return opts.serve(req, res);
      res.end(opts.installer);
    } else if (req.url === '/dl/SHA256SUMS.txt') {
      res.end(opts.sums === 'unlisted' ? `${'0'.repeat(64)}  other.dmg\n` : `${sha(opts.sumFor ?? opts.installer)}  ${name}\n`);
    } else {
      res.statusCode = 404;
      res.end();
    }
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  return { env: { api: `${base}/api`, prefix: `${base}/dl/`, platform: 'win32' as const, arch: 'x64', patience: { windowMs: 200, minBytes: 2000, tries: 3, pauseMs: 5 } }, base, close: () => server.close() };
}
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'nimbus-upd-'));

test('an update is offered only when the release is newer and has this platform\'s installer and checksums', async () => {
  const gh = await fakeGithub({ installer: Buffer.from('x') });
  try {
    assert.equal((await checkForUpdate('1.0.0', gh.env)).state, 'available');
    const newer = await checkForUpdate('1.0.0', gh.env);
    assert.equal(newer.state === 'available' && newer.file, 'Nimbus-win-x64.exe');
    assert.equal((await checkForUpdate('1.1.0', gh.env)).state, 'current');
    assert.equal((await checkForUpdate('2.0.0', gh.env)).state, 'current');
    const mac = await checkForUpdate('1.0.0', { ...gh.env, platform: 'darwin' as const, arch: 'arm64' });
    assert.equal(mac.state === 'available' && mac.file, null, 'a release without our installer still tells you, but offers no download');
    const down = await checkForUpdate('1.0.0', { ...gh.env, api: gh.env.api.replace('/api', '/missing') });
    assert.equal(down.state, 'error');
  } finally {
    gh.close();
  }
});

test('the installer is kept only when its SHA-256 matches the published checksum', async () => {
  const good = Buffer.from('a real installer '.repeat(1000));
  const gh = await fakeGithub({ installer: good });
  try {
    const dir = tmp();
    const done = await downloadInstaller(dir, gh.env);
    assert.equal(done.version, '1.1.0');
    assert.deepEqual(fs.readFileSync(done.file), good);
    assert.deepEqual(fs.readdirSync(dir), ['Nimbus-win-x64.exe'], 'no partial file left');
  } finally {
    gh.close();
  }

  const refuse = async (opts: Parameters<typeof fakeGithub>[0], pattern: RegExp) => {
    const g = await fakeGithub(opts);
    try {
      const dir = tmp();
      await assert.rejects(downloadInstaller(dir, g.env), pattern);
      assert.ok(!fs.existsSync(path.join(dir, 'Nimbus-win-x64.exe')), 'nothing that could be opened is left');
    } finally {
      g.close();
    }
  };
  await refuse({ installer: good, sumFor: Buffer.from('something else') }, /does not match its published checksum/);
  await refuse({ installer: good, sums: false }, /no SHA256SUMS\.txt/);
  await refuse({ installer: good, sums: 'unlisted' }, /does not list Nimbus-win-x64\.exe/);
  await refuse({ installer: good, size: good.length + 5 }, /incomplete/);
  await refuse({ installer: good, size: good.length - 5 }, /larger than the release says/);
});

/** Serves `file` from where the request asks, sending at most `most` bytes before doing `then`. */
function ranged(file: Buffer, res: http.ServerResponse, req: http.IncomingMessage, most = file.length, then: 'end' | 'cut' | 'hang' = 'end') {
  const from = Number(/bytes=(\d+)-/.exec(req.headers.range ?? '')?.[1] ?? 0);
  if (from) res.writeHead(206, { 'content-range': `bytes ${from}-${file.length - 1}/${file.length}` });
  res.write(file.subarray(from, from + most), () => {
    if (then === 'cut') setTimeout(() => res.destroy(), 50); // after it has arrived
    else if (then === 'end') res.end();
  });
}

test('a download that stops, hangs or is cut off carries on where it was', async () => {
  const file = crypto.randomBytes(60_000);
  const asked: (string | undefined)[] = [];
  const gh = await fakeGithub({
    installer: file,
    serve: (req, res) => {
      asked.push(req.headers.range);
      const n = asked.length;
      ranged(file, res, req, n <= 2 ? 20_000 : undefined, n === 1 ? 'cut' : n === 2 ? 'hang' : 'end');
    },
  });
  try {
    const dir = tmp();
    const percents: number[] = [];
    const done = await downloadInstaller(dir, gh.env, undefined, (p) => percents.push(p));
    assert.deepEqual(fs.readFileSync(done.file), file);
    assert.deepEqual(asked, [undefined, 'bytes=20000-', 'bytes=40000-']);
    assert.equal(percents.at(-1), 100);
    assert.deepEqual(percents, [...percents].sort((a, b) => a - b));
  } finally {
    gh.close();
  }
});

test('what came down before a failure is used the next time, even after a restart; a changed file starts over', async () => {
  const file = crypto.randomBytes(50_000);
  const asked: (string | undefined)[] = [];
  let down = true;
  const gh = await fakeGithub({
    installer: file,
    serve: (req, res) => {
      asked.push(req.headers.range);
      if (!down) return ranged(file, res, req);
      if (req.headers.range) return res.destroy();
      ranged(file, res, req, 30_000, 'cut');
    },
  });
  const dir = tmp();
  try {
    await assert.rejects(downloadInstaller(dir, gh.env));
    down = false;
    asked.length = 0;
    assert.deepEqual(fs.readFileSync((await downloadInstaller(dir, gh.env)).file), file);
    assert.deepEqual(asked, ['bytes=30000-']);
  } finally {
    gh.close();
  }
  // The next version must not be joined onto the last one's part
  fs.writeFileSync(path.join(dir, `Nimbus-win-x64.exe.${'a'.repeat(16)}.part`), 'old');
  const next = await fakeGithub({ installer: Buffer.from('version two') });
  try {
    assert.equal(fs.readFileSync((await downloadInstaller(dir, next.env)).file, 'utf8'), 'version two');
    assert.deepEqual(fs.readdirSync(dir), ['Nimbus-win-x64.exe']);
  } finally {
    next.close();
  }
});

test('when GitHub’s API will not answer, the release page still finds the update', async () => {
  const file = Buffer.from('installer');
  const server = http.createServer((req, res) => {
    if (req.url === '/api') res.writeHead(403).end();
    else if (req.url === '/latest') res.writeHead(302, { location: '/SmtTheSE/Nimbus/releases/tag/v1.4.0' }).end();
    else if (req.url === '/SmtTheSE/Nimbus/releases/tag/v1.4.0') res.end('release page');
    else if (req.url === '/dl/v1.4.0/SHA256SUMS.txt') res.end(`${sha(file)}  Nimbus-win-x64.exe\n`);
    else if (req.url === '/dl/v1.4.0/Nimbus-win-x64.exe') res.end(file);
    else res.writeHead(404).end();
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const env = { api: `${base}/api`, latestPage: `${base}/latest`, prefix: `${base}/dl/`, platform: 'win32' as const, arch: 'x64' };
  try {
    const found = await checkForUpdate('1.3.0', env);
    assert.equal(found.state === 'available' && found.latest, '1.4.0');
    assert.deepEqual(fs.readFileSync((await downloadInstaller(tmp(), env)).file), file);
    assert.equal((await checkForUpdate('1.3.0', { ...env, latestPage: `${base}/api` })).state, 'error');
  } finally {
    server.close();
  }
});

test('an update must keep the signature macOS ties permissions to', async () => {
  const { designatedRequirement, keepsPermissions } = await import('../backend/updates.ts');
  const signed = 'identifier "io.github.smtthese.nimbus" and certificate root = H"6adee09600602cb533a0732bd0584b50e5d2ce77"';
  assert.equal(designatedRequirement(`Executable=/x\ndesignated => ${signed}\n`), signed);
  assert.equal(designatedRequirement('code object is not signed at all'), null);
  assert.equal(keepsPermissions(signed, signed), true);
  assert.equal(keepsPermissions(signed, 'cdhash H"9f34bda645c7cf83c00064201be7b58a67159f6c"'), false);
  assert.equal(keepsPermissions(signed, null), false);
  assert.equal(keepsPermissions(signed, signed.replace('6adee', '00000')), false);
  // An unsigned app has no grants that survive anyway: any update may go in
  assert.equal(keepsPermissions('cdhash H"df0edd74e8bc2e4769dbb32f9a55e40b168bbcee"', signed), true);
  assert.equal(keepsPermissions(null, signed), true);
  // Signed by Apple: the next one must come from the same team, and the old certificate does not count
  const apple = 'identifier "io.github.smtthese.nimbus" and anchor apple generic and certificate 1[field.1.2.840.113635.100.6.2.6] /* exists */ and certificate leaf[field.1.2.840.113635.100.6.1.13] /* exists */ and certificate leaf[subject.OU] = ABCDE12345';
  assert.equal(keepsPermissions(apple, apple), true);
  assert.equal(keepsPermissions(apple, signed), false);
  assert.equal(keepsPermissions(signed, apple), false);
  assert.equal(keepsPermissions(apple, apple.replace('ABCDE12345', 'ZZZZZ99999')), false);
});
