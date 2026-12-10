import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { engineTarget, installEngine, parseManifest } from '../backend/antigravity-install.ts';
import { findHeadlessAgyBinary } from '../backend/antigravity-bot/ls-client.ts';
import { AntigravityBot } from '../backend/antigravity-bot/bot.ts';

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'nimbus-engine-'));
const BASE = 'https://storage.googleapis.com/antigravity-public/antigravity-cli/1.0.0/';

function server(payload: Buffer, name: string, over: Record<string, unknown> = {}) {
  const asked: string[] = [];
  const f = (async (url: string) => {
    asked.push(url);
    if (url.includes('/manifests/')) {
      return new Response(JSON.stringify({ version: '1.0.0', url: BASE + name, sha512: crypto.createHash('sha512').update(payload).digest('hex'), ...over }));
    }
    return new Response(new Uint8Array(payload), { headers: { 'content-length': String(payload.length) } });
  }) as unknown as typeof fetch;
  return { f, asked };
}
const win = (home: string, f: typeof fetch) => ({ home, platform: 'win32' as const, arch: 'x64', fetch: f, verify: async () => {} });

test('the engine manifest must point at Google and carry a checksum', () => {
  const good = { version: '1.0.0', url: `${BASE}a.tar.gz`, sha512: 'a'.repeat(128) };
  assert.ok(parseManifest(good));
  for (const url of ['https://evil.example/a.tar.gz', `${BASE}../../x`, 'http://storage.googleapis.com/antigravity-public/antigravity-cli/a', `${BASE}a?b`]) assert.equal(parseManifest({ ...good, url }), null, url);
  assert.equal(parseManifest({ ...good, sha512: 'abc' }), null);
  assert.equal(parseManifest(null), null);
});

test('a checked download is put where Nimbus looks, with progress', async () => {
  const home = tmp();
  const { f } = server(Buffer.from('engine'), 'agy.exe');
  const seen: string[] = [];
  const file = await installEngine({ ...win(home, f), onProgress: (p) => seen.push(`${p.phase} ${p.percent}`) });
  assert.equal(file, engineTarget(home, 'win32'));
  assert.equal(fs.readFileSync(file, 'utf8'), 'engine');
  assert.deepEqual(seen, ['downloading 100', 'checking null']);
  assert.deepEqual(fs.readdirSync(path.dirname(file)), ['agy.exe'], 'nothing left behind');
});

test('the Mac package is unpacked', { skip: process.platform === 'win32' }, async () => {
  const home = tmp();
  const src = tmp();
  fs.writeFileSync(path.join(src, 'antigravity'), 'mac engine');
  execFileSync('tar', ['-czf', path.join(src, 'p.tar.gz'), '-C', src, 'antigravity']);
  const { f, asked } = server(fs.readFileSync(path.join(src, 'p.tar.gz')), 'cli.tar.gz');
  const file = await installEngine({ home, platform: 'darwin', arch: 'arm64', fetch: f, verify: async () => {} });
  assert.match(asked[0], /darwin_arm64\.json$/);
  assert.equal(fs.readFileSync(file, 'utf8'), 'mac engine');
  assert.equal(fs.statSync(file).mode & 0o777, 0o755);
  assert.equal(await findHeadlessAgyBinary(home), process.platform === 'win32' ? null : file);
});

test('a bad checksum, a bad signature or no internet installs nothing', async () => {
  const home = tmp();
  const bad = server(Buffer.from('engine'), 'agy.exe', { sha512: 'b'.repeat(128) });
  await assert.rejects(installEngine(win(home, bad.f)), /damaged/);
  const ok = server(Buffer.from('engine'), 'agy.exe');
  await assert.rejects(installEngine({ ...win(home, ok.f), verify: async () => { throw new Error('x'); } }), /came from Google/);
  const offline = (async () => { throw new TypeError('fetch failed'); }) as unknown as typeof fetch;
  await assert.rejects(installEngine(win(home, offline)), /internet connection/);
  assert.deepEqual(fs.readdirSync(path.dirname(engineTarget(home, 'win32'))), []);
});

test('an engine already there is never replaced', async () => {
  const home = tmp();
  fs.mkdirSync(path.join(home, '.gemini', 'bin'), { recursive: true });
  fs.writeFileSync(engineTarget(home, 'win32'), 'mine');
  const { f, asked } = server(Buffer.from('engine'), 'agy.exe');
  await installEngine(win(home, f));
  assert.equal(asked.length, 0);
  assert.equal(fs.readFileSync(engineTarget(home, 'win32'), 'utf8'), 'mine');
});

test('the engine from Google\'s own install script is found', { skip: process.platform === 'win32' }, async () => {
  const home = tmp();
  fs.mkdirSync(path.join(home, '.local', 'bin'), { recursive: true });
  fs.writeFileSync(path.join(home, '.local', 'bin', 'agy'), '');
  assert.equal(await findHeadlessAgyBinary(home), path.join(home, '.local', 'bin', 'agy'));
});

test('an engine installed while Nimbus is open is picked up without a restart', async () => {
  let made = 0;
  const bot = new AntigravityBot({ dataDir: tmp(), makeEngine: async () => { made++; return null; } });
  await bot.ensureEngine();
  await bot.ensureEngine();
  assert.equal(made, 2);
});
