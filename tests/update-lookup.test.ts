import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import type { AddressInfo } from 'node:net';
import {
  RELEASE_FILES,
  UpdateError,
  checkForUpdate,
  downloadInstaller,
  fetchLatest,
  readableUpdateError,
  releaseFromTag,
  tagFromUrl,
} from '../backend/updates.ts';

const sha = (b: Buffer) => crypto.createHash('sha256').update(b).digest('hex');
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'nimbus-lookup-'));

/** A local stand-in for github.com and its API, counting how often each is asked. */
async function fakeGithub(opts: { page?: 'redirect' | 'down' | 'nowhere'; api?: 'ok' | 'rate-limited' | 'forbidden' | 'down'; tag?: string; installer?: Buffer }) {
  const hits = { page: 0, api: 0 };
  const tag = opts.tag ?? 'v1.20.0';
  const installer = opts.installer ?? Buffer.from('setup');
  const server = http.createServer((req, res) => {
    const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    if (req.url === '/latest') {
      hits.page++;
      if (opts.page === 'down') return res.writeHead(503).end();
      if (opts.page === 'nowhere') return res.writeHead(200).end('no redirect');
      return res.writeHead(302, { location: `/SmtTheSE/Nimbus/releases/tag/${tag}` }).end();
    }
    if (req.url === `/SmtTheSE/Nimbus/releases/tag/${tag}`) return res.end('release page');
    if (req.url === '/api') {
      hits.api++;
      if (opts.api === 'rate-limited') return res.writeHead(403, { 'x-ratelimit-remaining': '0', 'x-ratelimit-limit': '60' }).end('{"message":"API rate limit exceeded"}');
      if (opts.api === 'forbidden') return res.writeHead(403).end();
      if (opts.api === 'down') return res.writeHead(502).end();
      const name = 'Nimbus-win-x64.exe';
      return res.end(
        JSON.stringify({
          tag_name: tag,
          html_url: `https://github.com/SmtTheSE/Nimbus/releases/tag/${tag}`,
          assets: [
            { name, browser_download_url: `${base}/dl/${tag}/${name}`, size: installer.length },
            { name: 'SHA256SUMS.txt', browser_download_url: `${base}/dl/${tag}/SHA256SUMS.txt`, size: 100 },
          ],
        }),
      );
    }
    if (req.url === `/dl/${tag}/SHA256SUMS.txt`) return res.end(`${sha(installer)}  Nimbus-win-x64.exe\n`);
    if (req.url === `/dl/${tag}/Nimbus-win-x64.exe`) return res.end(installer);
    res.writeHead(404).end();
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const env = { api: `${base}/api`, latestPage: `${base}/latest`, prefix: `${base}/dl/`, platform: 'win32' as const, arch: 'x64' };
  return { env, hits, base, close: () => server.close() };
}

test('the tag comes from the address the latest-release page leads to, never from the release title', () => {
  assert.equal(tagFromUrl('https://github.com/SmtTheSE/Nimbus/releases/tag/v1.19.0'), 'v1.19.0');
  assert.equal(tagFromUrl('https://github.com/SmtTheSE/Nimbus/releases/tag/1.2.3/'), '1.2.3');
  assert.equal(tagFromUrl('https://github.com/SmtTheSE/Nimbus/releases/tag/v1.2.3?x=1'), 'v1.2.3');
  assert.equal(tagFromUrl('https://github.com/SmtTheSE/Nimbus/releases/tag/v1.2.3-beta.1'), null, 'pre-releases are never offered');
  assert.equal(tagFromUrl('https://github.com/SmtTheSE/Nimbus/releases'), null);
  assert.equal(tagFromUrl(null), null);
});

test('a release known only by its tag lists every published file at its fixed address', () => {
  const r = releaseFromTag('v1.20.0', 'https://example.test/dl/')!;
  assert.equal(r.version, '1.20.0');
  assert.equal(r.page, 'https://github.com/SmtTheSE/Nimbus/releases/tag/v1.20.0');
  assert.deepEqual(r.assets.map((a) => a.name), [...RELEASE_FILES]);
  assert.ok(r.assets.every((a) => a.url === `https://example.test/dl/v1.20.0/${a.name}` && a.size === null));
  assert.equal(releaseFromTag('Nimbus 1'), null);
});

test('the latest release is found from the page first, so the rate-limited API is never asked', async () => {
  const gh = await fakeGithub({ api: 'rate-limited' });
  try {
    const release = await fetchLatest(gh.env);
    assert.equal(release.version, '1.20.0');
    assert.equal(gh.hits.api, 0);
    const found = await checkForUpdate('1.19.0', gh.env);
    assert.equal(found.state === 'available' && found.latest, '1.20.0');
    assert.equal(found.state === 'available' && found.file, 'Nimbus-win-x64.exe');
  } finally {
    gh.close();
  }
});

test('a network stack that hands back the redirect itself is read from its Location', async () => {
  const f = (async () => new Response(null, { status: 302, headers: { location: 'https://github.com/SmtTheSE/Nimbus/releases/tag/v2.0.1' } })) as unknown as typeof fetch;
  const release = await fetchLatest({ latestPage: 'https://github.example/latest', api: 'https://api.example/latest', fetch: f });
  assert.equal(release.tag, 'v2.0.1');
});

test('when the page cannot say, the API is asked instead', async () => {
  for (const page of ['down', 'nowhere'] as const) {
    const gh = await fakeGithub({ page, api: 'ok', tag: 'v1.21.0' });
    try {
      assert.equal((await fetchLatest(gh.env)).version, '1.21.0');
      assert.equal(gh.hits.api, 1);
    } finally {
      gh.close();
    }
  }
});

test('a rate-limited API is explained in words, never as a bare 403', async () => {
  const gh = await fakeGithub({ page: 'down', api: 'rate-limited' });
  try {
    await assert.rejects(fetchLatest(gh.env), (err: Error) => err instanceof UpdateError && /limiting update checks/.test(err.message) && !/403/.test(err.message));
    const st = await checkForUpdate('1.19.0', gh.env);
    assert.equal(st.state, 'error');
    assert.match(st.state === 'error' ? st.error : '', /limiting update checks/);
  } finally {
    gh.close();
  }
});

test('other GitHub refusals say what GitHub answered', async () => {
  const gh = await fakeGithub({ page: 'down', api: 'forbidden' });
  try {
    await assert.rejects(fetchLatest(gh.env), /GitHub answered 403/);
  } finally {
    gh.close();
  }
});

test('no connection at all says to check the connection, proxy or VPN', async () => {
  const offline = (async () => {
    throw Object.assign(new TypeError('fetch failed'), { cause: Object.assign(new Error('connect ETIMEDOUT'), { code: 'ETIMEDOUT' }) });
  }) as unknown as typeof fetch;
  await assert.rejects(fetchLatest({ latestPage: 'https://x.test/latest', api: 'https://x.test/api', fetch: offline }), (err: Error) => err instanceof UpdateError && /could not reach GitHub/.test(err.message));
  const chromium = (async () => {
    throw new Error('net::ERR_CONNECTION_TIMED_OUT');
  }) as unknown as typeof fetch;
  await assert.rejects(fetchLatest({ latestPage: 'https://x.test/latest', api: 'https://x.test/api', fetch: chromium }), /could not reach GitHub/);
});

test('update errors read as sentences, without the IPC wrapper', () => {
  assert.equal(
    readableUpdateError(new Error("Error invoking remote method 'nimbus:update:install': Error: The release has no Nimbus-win-x64.exe.")),
    'The release has no Nimbus-win-x64.exe.',
  );
  assert.match(readableUpdateError(new TypeError('fetch failed'), 'download'), /file server/);
  assert.match(readableUpdateError(new TypeError('fetch failed'), 'check'), /could not reach GitHub/);
  assert.equal(readableUpdateError(new UpdateError('Already worded.')), 'Already worded.');
});

test('an update found from the page alone downloads, with its percent, and is checked', async () => {
  const installer = crypto.randomBytes(40_000);
  const gh = await fakeGithub({ api: 'rate-limited', installer });
  try {
    const seen: number[] = [];
    const { file, version } = await downloadInstaller(tmp(), gh.env, undefined, (p) => seen.push(p));
    assert.equal(version, '1.20.0');
    assert.deepEqual(fs.readFileSync(file), installer);
    assert.equal(seen.at(-1), 100);
    assert.ok(seen.every((p, i) => i === 0 || p > seen[i - 1]), 'the percent only goes up');
    assert.equal(gh.hits.api, 0);
  } finally {
    gh.close();
  }
});

test('a download host that cannot be reached gives a readable error', async () => {
  const gh = await fakeGithub({});
  const real = fetch;
  const f = (async (input: Parameters<typeof fetch>[0], init?: Parameters<typeof fetch>[1]) => {
    if (String(input).includes('/dl/')) throw new TypeError('fetch failed');
    return real(input, init);
  }) as unknown as typeof fetch;
  try {
    await assert.rejects(downloadInstaller(tmp(), { ...gh.env, fetch: f }), (err: Error) => err instanceof UpdateError && /file server/.test(err.message));
  } finally {
    gh.close();
  }
});
