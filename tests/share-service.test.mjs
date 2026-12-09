// The share Worker, run on Node against a real SQLite database standing in for Cloudflare D1.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { handle, slugify, isNimbusReport } from '../share-service/src/worker.mjs';
import { parseReportSpec, renderReportHtml } from '../shared/report.ts';

/** The parts of the D1 API the Worker uses: prepare().bind().first() / .run(). */
function fakeD1() {
  const db = new DatabaseSync(':memory:');
  db.exec(fs.readFileSync(path.join(import.meta.dirname, '..', 'share-service', 'schema.sql'), 'utf8'));
  return {
    db,
    prepare(sql) {
      let args = [];
      const stmt = {
        bind: (...a) => ((args = a), stmt),
        first: async () => db.prepare(sql).get(...args) ?? null,
        run: async () => db.prepare(sql).run(...args),
      };
      return stmt;
    },
  };
}

const HOST = 'https://nimbus-share.example.workers.dev';
const KEY = 'install_key_abcdefghijklmnopqrstuvwxyz';
const HTML = renderReportHtml(parseReportSpec({ title: 'Outreach & Social Report', sections: [{ type: 'text', text: 'Facebook brings the reach.' }] }));

const share = (env, { key = KEY, title = 'Outreach & Social Report', html = HTML, ip = '1.2.3.4' } = {}) =>
  handle(new Request(`${HOST}/api/pages`, { method: 'POST', headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json', 'CF-Connecting-IP': ip }, body: JSON.stringify({ title, html }) }), env);
const get = (env, p) => handle(new Request(`${HOST}${p}`), env);
const del = (env, slug, token) => handle(new Request(`${HOST}/api/pages/${slug}`, { method: 'DELETE', headers: token ? { Authorization: `Bearer ${token}` } : {} }), env);

test('share a report, open the link, turn it off', async () => {
  const env = { DB: fakeD1() };
  const res = await share(env);
  assert.equal(res.status, 201);
  const body = await res.json();
  assert.match(body.slug, /^outreach-social-report-[a-z0-9]{8}$/);
  assert.equal(body.url, `${HOST}/r/${body.slug}`);
  assert.match(body.deleteToken, /^[A-Za-z0-9]{32}$/);

  const open = await get(env, `/r/${body.slug}`);
  assert.equal(open.status, 200);
  assert.equal(await open.text(), HTML);
  assert.match(open.headers.get('Content-Security-Policy'), /^sandbox allow-scripts;/, 'each page runs in its own opaque origin');
  assert.match(open.headers.get('Content-Security-Policy'), /font-src data:;?$/, 'the report\'s own handwriting font may load, from inside the page only');
  assert.equal(open.headers.get('X-Robots-Tag'), 'noindex, nofollow');
  assert.equal(open.headers.get('X-Frame-Options'), 'DENY');

  assert.equal((await del(env, body.slug, 'wrong_token_wrong_token_x')).status, 404, 'a wrong token learns nothing');
  assert.equal((await del(env, body.slug)).status, 401);
  assert.equal((await del(env, body.slug, body.deleteToken)).status, 200);
  const gone = await get(env, `/r/${body.slug}`);
  assert.equal(gone.status, 404);
  assert.match(await gone.text(), /This report isn't here/);
});

test('the delete token and the install key are never stored as they are', async () => {
  const env = { DB: fakeD1() };
  const { deleteToken } = await (await share(env)).json();
  const row = env.DB.db.prepare('SELECT * FROM pages').get();
  assert.ok(!JSON.stringify(row).includes(deleteToken));
  assert.ok(!JSON.stringify(row).includes(KEY));
  assert.ok(!JSON.stringify(row).includes('1.2.3.4'));
});

test('only Nimbus report pages, within the size cap, with an install key', async () => {
  const env = { DB: fakeD1(), MAX_PAGE_BYTES: '20000' };
  assert.equal((await share(env, { html: '<!DOCTYPE html><h1>Log in to your bank</h1>' })).status, 400);
  assert.equal((await share(env, { title: '' })).status, 400);
  assert.equal((await share(env, { key: 'short' })).status, 401);
  const big = HTML.replace('Facebook brings the reach.', 'x'.repeat(30000));
  const res = await share(env, { html: big });
  assert.equal(res.status, 413);
  assert.match((await res.json()).error, /save it as a PDF/i);
  assert.equal(isNimbusReport(HTML), true);
});

test('daily limits per install and per network', async () => {
  const env = { DB: fakeD1(), MAX_PER_INSTALL_PER_DAY: '2', MAX_PER_IP_PER_DAY: '3' };
  assert.equal((await share(env)).status, 201);
  assert.equal((await share(env)).status, 201);
  assert.equal((await share(env)).status, 429, 'third share from one install today');
  assert.equal((await share(env, { key: 'another_install_key_abcdefghijklmn' })).status, 201);
  assert.equal((await share(env, { key: 'third_install_key_abcdefghijklmnop' })).status, 429, 'fourth share from one network today');
  assert.equal((await share(env, { key: 'third_install_key_abcdefghijklmnop', ip: '5.6.7.8' })).status, 201);
});

test('links: readable, unguessable, and odd paths go nowhere', async () => {
  assert.equal(slugify('Outreach & Social Report'), 'outreach-social-report');
  assert.equal(slugify('Báo cáo tháng 12'), 'bao-cao-thang-12');
  assert.equal(slugify('!!!'), 'report');
  assert.equal(slugify('a'.repeat(200)).length, 60);
  const env = { DB: fakeD1() };
  assert.equal((await get(env, '/r/../../etc/passwd')).status, 404);
  assert.equal((await get(env, '/r/NOPE')).status, 404);
  assert.equal((await get(env, '/api/health')).status, 200);
  assert.equal((await get(env, '/')).headers.get('Location'), 'https://nimbusbot.tech/');
});

test('Nimbus end to end: share a stored report, copy the same link again, turn it off', async () => {
  const { ReportStore } = await import('../backend/reports.ts');
  const { ReportSharing } = await import('../backend/report-share.ts');
  const os = await import('node:os');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nimbus-share-'));
  const reports = new ReportStore(dir);
  const env = { DB: fakeD1() };
  const calls = [];
  const fetchToWorker = async (url, init) => {
    calls.push(`${init.method} ${new URL(url).pathname}`);
    return handle(new Request(url, { method: init.method, headers: { ...init.headers, 'CF-Connecting-IP': '9.9.9.9' }, body: init.body }), env);
  };
  const sharing = new ReportSharing(reports, dir, { serviceUrl: () => HOST, fetch: fetchToWorker });
  const report = reports.save(parseReportSpec({ title: 'Weekly numbers', sources: ['Money sheet'], sections: [{ type: 'stats', items: [{ label: 'Revenue', value: '$4,200' }] }] }));

  const first = await sharing.share(report.id);
  assert.equal(first.ok, true);
  assert.match(first.url, new RegExp(`^${HOST}/r/weekly-numbers-[a-z0-9]{8}$`));
  const again = await sharing.share(report.id);
  assert.deepEqual(again, first, 'sharing twice gives the same link, not a second upload');
  assert.deepEqual(calls, ['POST /api/pages']);

  const open = await get(env, new URL(first.url).pathname);
  assert.equal(await open.text(), reports.html(report.id), 'the link shows exactly the page Nimbus drew');
  // Windows has no Unix file modes; there the key sits in the user's own profile folder
  if (process.platform !== 'win32') assert.equal(fs.statSync(path.join(dir, 'share-key')).mode & 0o777, 0o600, 'the install key is readable only by this user');
  assert.ok(!('share' in reports.list()[0]), 'the delete token never leaves the report file');

  assert.deepEqual(await sharing.unshare(report.id), { ok: true });
  assert.equal(reports.get(report.id).share, undefined);
  assert.equal((await get(env, new URL(first.url).pathname)).status, 404);

  const off = new ReportSharing(reports, dir, { serviceUrl: () => '' });
  assert.equal(off.available(), false);
  assert.match((await off.share(report.id)).error, /aren't set up/);
  const down = new ReportSharing(reports, dir, { serviceUrl: () => HOST, fetch: async () => { throw new Error('offline'); } });
  assert.match((await down.share(report.id)).error, /Couldn't reach the share service/);
});

test('the share address must be https (or this computer)', async () => {
  const { shareServiceUrl } = await import('../shared/share-config.ts');
  assert.equal(shareServiceUrl({ NIMBUS_SHARE_URL: 'https://nimbus-share.me.workers.dev/' }), 'https://nimbus-share.me.workers.dev');
  assert.equal(shareServiceUrl({ NIMBUS_SHARE_URL: 'http://evil.example' }), '');
  assert.equal(shareServiceUrl({ NIMBUS_SHARE_URL: 'http://127.0.0.1:8787' }), 'http://127.0.0.1:8787');
});

test('publish a revision at the same link, with the owner token and optimistic concurrency', async () => {
  const env = { DB: fakeD1() };
  const first = await (await share(env)).json();
  const initialDigest = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(HTML))), byte => byte.toString(16).padStart(2, '0')).join('');
  const send = (html, token = first.deleteToken) => handle(new Request(`${HOST}/api/pages/${first.slug}`, {
    method: 'PUT',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ title: 'Updated briefing', html, expectedDigest: initialDigest }),
  }), env);
  const next = HTML.replace('Facebook brings the reach.', 'New results.');
  assert.equal((await send(next, KEY)).status, 404);
  assert.equal((await send('<h1>Untrusted</h1>')).status, 400);
  assert.equal((await send(next)).status, 200);
  assert.equal((await send(next)).status, 200);
  assert.equal((await send(HTML)).status, 409);
  assert.equal(await (await get(env, `/r/${first.slug}`)).text(), next);
  assert.equal(env.DB.db.prepare('SELECT COUNT(*) AS n FROM pages').get().n, 1);
});
