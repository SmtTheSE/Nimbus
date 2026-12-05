import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';

process.env.NIMBUS_ANTIGRAVITY_HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-quiet-'));
const { discoverLanguageServer, QUIET_SETTINGS } = await import('../backend/antigravity-bot/ls-client.ts');

/** A language server that answers everything and records what Nimbus asked it. */
async function fakeLs(failQuiet = false) {
  const calls: { method: string; body: unknown; csrf: string | undefined }[] = [];
  const server = http.createServer((req, res) => {
    let raw = '';
    req.on('data', (c) => (raw += c));
    req.on('end', () => {
      const method = String(req.url).split('/').pop() || '';
      calls.push({ method, body: raw ? JSON.parse(raw) : {}, csrf: req.headers['x-antigravity-csrf-token'] as string | undefined });
      if (failQuiet && method === 'JetboxWriteState') return res.writeHead(500).end('nope');
      res.writeHead(200, { 'Content-Type': 'application/json' }).end('{}');
    });
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  const address = `127.0.0.1:${(server.address() as { port: number }).port}`;
  return { calls, address, close: () => server.close() };
}

const settle = () => new Promise((r) => setTimeout(r, 50));

test('Nimbus turns off Antigravity notifications and sounds when it connects, once per server', async () => {
  const ls = await fakeLs();
  const client = await discoverLanguageServer({ address: ls.address, csrfToken: 'tok' });
  assert.ok(client);
  await settle();
  const quiet = ls.calls.filter((c) => c.method === 'JetboxWriteState');
  assert.equal(quiet.length, 1);
  assert.deepEqual(quiet[0].body, { userConfig: { userSettings: { enableNotificationsForSpecialEvents: false, enableSoundsForSpecialEvents: false } } });
  assert.equal(quiet[0].csrf, 'tok');
  assert.deepEqual(Object.keys(QUIET_SETTINGS).sort(), ['enableNotificationsForSpecialEvents', 'enableSoundsForSpecialEvents'], 'no other Antigravity setting is touched');

  await discoverLanguageServer({ address: ls.address, csrfToken: 'tok' });
  await settle();
  assert.equal(ls.calls.filter((c) => c.method === 'JetboxWriteState').length, 1, 'reconnecting does not repeat it');
  ls.close();
});

test('if Antigravity refuses, Nimbus still connects and tries again next time', async () => {
  const ls = await fakeLs(true);
  assert.ok(await discoverLanguageServer({ address: ls.address, csrfToken: 'tok' }), 'a failed quiet never blocks the bot');
  await settle();
  await discoverLanguageServer({ address: ls.address, csrfToken: 'tok' });
  await settle();
  assert.equal(ls.calls.filter((c) => c.method === 'JetboxWriteState').length, 2);
  ls.close();
});
