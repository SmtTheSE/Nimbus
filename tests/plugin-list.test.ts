import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { antigravityHubSpecs, readCatalog, setAntigravityPluginConnected, tarProgram, type AntigravityMcpRoots } from '../backend/antigravity-mcp.ts';
import { refreshPluginLists } from '../backend/plugin-list.ts';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { fillServer, missingFields, setupFields } from '../shared/mcp-setup.ts';
import { NimbusStore } from '../backend/store.ts';
import { McpHub } from '../backend/mcp-hub.ts';

const run = promisify(execFile);
const sha = (b: Buffer | string) => crypto.createHash('sha256').update(b).digest('hex');
const url = 'https://www.gstatic.com/antigravity/plugins-partners/acme/acme.zip';

async function fixture(t: { after: (fn: () => Promise<void>) => void }) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'nimbus-list-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const src = path.join(root, 'src');
  await fs.mkdir(src);
  await fs.writeFile(path.join(src, 'plugin.json'), JSON.stringify({ name: 'acme', displayName: 'Acme' }));
  await fs.writeFile(path.join(src, 'mcp_config.json'), JSON.stringify({ mcpServers: { acme: { serverUrl: 'https://acme.example/mcp' } } }));
  await run(tarProgram(), ['-a', '-cf', path.join(root, 'a.zip'), '-C', src, 'plugin.json', 'mcp_config.json']);
  const zip = await fs.readFile(path.join(root, 'a.zip'));
  const net = { lists: [] as string[], zip, online: true, asked: 0 };
  const listOf = (sum: string) => JSON.stringify({ name: 'antigravity-plugins-partners', plugins: [{ name: 'acme', displayName: 'Acme', source: { type: 'archive', url, sha256: sum } }] });
  const roots: AntigravityMcpRoots = {
    configDir: path.join(root, 'config'), marketplaceDir: path.join(root, 'ide'), ownListDir: path.join(root, 'own'),
    fetchImpl: (async (u: string) => {
      if (!net.online) throw new TypeError('fetch failed');
      if (u === url) return new Response(new Uint8Array(net.zip));
      if (u.includes('plugins-partners')) { net.asked++; return new Response(net.lists.length > 1 ? net.lists.shift()! : net.lists[0], { headers: { 'last-modified': 'Fri, 18 Dec 2026 01:18:00 GMT' } }); }
      return new Response(JSON.stringify({ name: 'antigravity-plugins-official', plugins: [{ name: 'other' }] }), { headers: { 'last-modified': 'Fri, 18 Dec 2026 01:18:00 GMT' } });
    }) as typeof fetch,
  };
  const ide = path.join(roots.marketplaceDir, 'antigravity-plugins-partners');
  await fs.mkdir(ide, { recursive: true });
  await fs.writeFile(path.join(ide, 'marketplace.json'), listOf('0'.repeat(64)));
  await fs.writeFile(path.join(ide, 'meta.json'), JSON.stringify({ lastModified: 'Thu, 03 Dec 2026 23:08:00 GMT' }));
  return { root, roots, net, listOf, zip };
}

test("an old list on this computer does not stop an install: Nimbus gets today's", async (t) => {
  const f = await fixture(t);
  f.net.lists = [f.listOf(sha(f.zip))];
  assert.deepEqual(await setAntigravityPluginConnected('acme', true, f.roots), { ok: true });
  assert.equal((await antigravityHubSpecs(f.roots))[0].url, 'https://acme.example/mcp');
});

test('a download that changed since the list was read is looked up once more', async (t) => {
  const f = await fixture(t);
  f.net.lists = [f.listOf('1'.repeat(64)), f.listOf(sha(f.zip))];
  assert.deepEqual(await setAntigravityPluginConnected('acme', true, f.roots), { ok: true });
  assert.equal(f.net.asked, 2);
});

test('a download that never matches is not installed, and the message is plain', async (t) => {
  const f = await fixture(t);
  f.net.lists = [f.listOf('1'.repeat(64))];
  const res = await setAntigravityPluginConnected('acme', true, f.roots);
  assert.equal(res.ok, false);
  assert.match((res as { error: string }).error, /Acme is being updated.*Try again/);
  await assert.rejects(fs.access(path.join(f.roots.configDir, 'plugins', 'acme')));
});

test('offline keeps the saved list and says to check the connection', async (t) => {
  const f = await fixture(t);
  f.net.lists = [f.listOf(sha(f.zip))];
  await refreshPluginLists(f.roots.ownListDir!, { fetchImpl: f.roots.fetchImpl });
  f.net.online = false;
  assert.deepEqual(await refreshPluginLists(f.roots.ownListDir!, { maxAgeMs: 0, fetchImpl: f.roots.fetchImpl }), { ok: false, changed: false });
  assert.ok((await readCatalog(f.roots)).some((e) => e.plugin.source?.sha256 === sha(f.zip)));
  const res = await setAntigravityPluginConnected('acme', true, f.roots);
  assert.match((res as { error: string }).error, /internet connection/);
});

test('a broken answer never replaces a good list', async (t) => {
  const f = await fixture(t);
  f.net.lists = [f.listOf(sha(f.zip)), '<html>busy</html>', '{"name":"antigravity-plugins-partners","plugins":[]}'];
  const look = () => refreshPluginLists(f.roots.ownListDir!, { maxAgeMs: 0, fetchImpl: f.roots.fetchImpl });
  await look();
  assert.equal((await look()).ok, false);
  assert.equal((await look()).ok, false);
  assert.equal((await readCatalog(f.roots)).find((e) => e.plugin.name === 'acme')?.plugin.source?.sha256, sha(f.zip));
});

test('setup fields come from the plugin, or from its ${NAME}s when it says nothing', () => {
  const fields = setupFields(
    { url: '${HOST}/mcp', headers: { Authorization: 'Bearer ${API_TOKEN}' }, env: { LOG: '${LOG_LEVEL}', ROOT: '${PLUGIN_ROOT}' } },
    [{ name: 'HOST', title: 'Your address', link: 'https://docs.example' }, { name: 'LOG_LEVEL', description: 'Level (default: info).' }, { name: 'UNUSED' }],
  );
  assert.deepEqual(fields.map((f) => [f.name, f.title, f.secret ?? false, f.optional ?? false]), [
    ['HOST', 'Your address', false, false], ['LOG_LEVEL', 'Log level', false, true], ['API_TOKEN', 'API token', true, false],
  ]);
  assert.deepEqual(missingFields(fields, { HOST: 'https://a' }).map((f) => f.name), ['API_TOKEN']);
  const filled = fillServer({ url: '${HOST}/mcp', env: { LOG: '${LOG_LEVEL}', ROOT: '${PLUGIN_ROOT}' } }, { HOST: 'https://a' });
  assert.deepEqual(filled, { url: 'https://a/mcp', env: { ROOT: '${PLUGIN_ROOT}' } });
  assert.deepEqual(setupFields({ url: 'https://plain.example/mcp' }), []);
});

test('a connector that needs an address asks for it, keeps it off the screen and out of the saved state', async (t) => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'nimbus-setup-'));
  const store = new NimbusStore(root);
  await store.load();
  store.scheduleSave = () => {};
  const hub = new McpHub(store);
  t.after(async () => { await hub.shutdown(); await fs.rm(root, { recursive: true, force: true }); });
  const spec = { url: '${T_URL}/mcp', headers: { 'X-Key': '${T_KEY}' } };
  const server = store.upsertMcpServer({ id: 'agy-acme', name: 'Acme', transport: 'http', ...spec, setup: setupFields(spec, [{ name: 'T_URL', title: 'Acme address' }]) });
  const first = await hub.connectServer(server);
  assert.match(first.error!, /Acme needs a few details from you first: Acme address and T key/);
  assert.equal(hub.getSnapshot().servers.find((s) => s.id === 'agy-acme')!.needsSetup, true);
  assert.match((await hub.setServerValues('agy-acme', { T_URL: 'acme', T_KEY: 'k' })).error!, /https:\/\//);
  const res = await hub.setServerValues('agy-acme', { T_URL: 'http://127.0.0.1:9', T_KEY: 'hush-hush', OTHER: 'x' });
  assert.equal(res.ok, false); // nothing listens there, but it got as far as trying
  const row = hub.getSnapshot().servers.find((s) => s.id === 'agy-acme')!;
  assert.equal(row.needsSetup, false);
  assert.deepEqual(row.setupSaved.sort(), ['T_KEY', 'T_URL']);
  assert.ok(!JSON.stringify(hub.getSnapshot()).includes('hush-hush'));
  assert.ok(!JSON.stringify(store.getState()).includes('hush-hush'));
  assert.equal(new McpHub(store).vault.valuesOf('agy-acme').T_KEY, 'hush-hush');
});

test('a server that refuses with a bare 401 asks for a sign-in, and a bare 503 says whose problem it is', async (t) => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'nimbus-401-'));
  const store = new NimbusStore(root);
  await store.load();
  store.scheduleSave = () => {};
  const hub = new McpHub(store);
  const web = http.createServer((req, res) => { res.writeHead(req.url === '/busy' ? 503 : 401); res.end(); });
  await new Promise<void>((done) => web.listen(0, '127.0.0.1', done));
  t.after(async () => { web.close(); await hub.shutdown(); await fs.rm(root, { recursive: true, force: true }); });
  const at = `http://127.0.0.1:${(web.address() as AddressInfo).port}`;
  const locked = await hub.connectServer(store.upsertMcpServer({ id: 'a', name: 'Linear', transport: 'http', url: `${at}/mcp` }));
  assert.match(locked.error!, /Linear needs a sign-in/);
  assert.equal(hub.getSnapshot().servers.find((s) => s.id === 'a')!.needsSignIn, true);
  const busy = await hub.connectServer(store.upsertMcpServer({ id: 'b', name: 'Busy', transport: 'http', url: `${at}/busy` }));
  assert.match(busy.error!, /problem on its side \(HTTP 503\)/);
});
