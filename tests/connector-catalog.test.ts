import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { startFakeAntigravity } from './helpers/fake-antigravity.ts';
import { ConnectorCatalog } from '../backend/connector-catalog.ts';
import { agyHubId, antigravityHubSpecs, type AntigravityMcpRoots } from '../backend/antigravity-mcp.ts';
import { NimbusStore } from '../backend/store.ts';
import { McpHub } from '../backend/mcp-hub.ts';

const write = async (file: string, data: unknown) => {
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(file, JSON.stringify(data));
};
const archiveSource = { type: 'archive', url: 'https://www.gstatic.com/plugins/test.zip', sha256: 'a'.repeat(64) };

async function fixture() {
  const fake = await startFakeAntigravity();
  const roots: AntigravityMcpRoots = { configDir: path.join(fake.home, '.gemini/config'), marketplaceDir: path.join(fake.home, 'marketplaces'), agyNodePath: null };
  const store = new NimbusStore(path.join(fake.home, 'nimbus'));
  await store.load();
  // This in-memory hub fixture must not schedule app saves during temporary-home cleanup.
  store.scheduleSave = () => {};
  const hub = new McpHub(store);
  let syncs = 0;
  // Exercise the existing spec/disconnect path against the fake home, without launching external servers.
  hub.syncAntigravityMcps = async () => {
    syncs++;
    const specs = await antigravityHubSpecs(roots);
    for (const spec of specs) store.upsertMcpServer({ ...spec, builtin: false });
    for (const server of store.getState().mcpServers.filter((s) => s.id.startsWith('agy-') && !specs.some((p) => p.id === s.id))) {
      store.upsertMcpServer({ ...server, enabled: false });
      await hub.disconnectServer(server.id);
    }
    return { connected: specs.length, disabled: 0 };
  };
  const plugin = (id: string, manifest: object = {}, servers?: object) => Promise.all([
    write(path.join(roots.configDir, 'plugins', id, 'plugin.json'), { name: id, ...manifest }),
    ...(servers ? [write(path.join(roots.configDir, 'plugins', id, 'mcp_config.json'), { mcpServers: servers })] : []),
  ]);
  const market = (plugins: object[]) => write(path.join(roots.marketplaceDir, 'partners', 'marketplace.json'), { name: 'partners', plugins });
  return { fake, roots, store, hub, plugin, market, syncs: () => syncs };
}

test('full catalog includes CLI plugins, all statuses, globals, custom servers and view-only entries without secrets', async () => {
  const f = await fixture();
  try {
    await f.market([
      { name: 'gmail', displayName: 'Gmail', description: 'Mail '.repeat(40), source: archiveSource },
      { name: 'off', displayName: 'Off', source: archiveSource },
      { name: 'available', displayName: 'Available', source: archiveSource },
      { name: 'view-only', source: { type: 'git', url: 'https://example.test' } },
    ]);
    await f.plugin('gmail');
    await f.plugin('off', { disabled: true });
    await f.plugin('supabase', {}, { mcp: { url: 'https://mcp.supabase.com/mcp' } });
    await write(path.join(f.roots.configDir, 'config.json'), { plugins: { off: { enabled: false } } });
    await write(path.join(f.roots.configDir, 'mcp_config.json'), { mcpServers: { notes: { url: 'https://example.test/mcp', headers: { Authorization: 'secret' } } } });
    await write(path.join(f.roots.configDir, '../antigravity/mcp_config.json'), { mcpServers: { legacy: { command: 'echo' }, 'nimbus-hub': { url: 'http://localhost/mcp' } } });
    f.store.upsertMcpServer({ id: 'custom', name: 'Custom', enabled: false });
    const catalog = new ConnectorCatalog(f.store, f.hub, () => {}, f.roots);
    const rows = await catalog.get();
    const byId = new Map(rows.map((r) => [r.id, r]));
    assert.equal(byId.get('agy:gmail')?.status, 'connected');
    assert.equal(byId.get('agy:gmail')?.section, 'Connected');
    assert.ok(byId.get('agy:gmail')!.description.length <= 90);
    assert.equal(byId.get('agy:off')?.status, 'off');
    assert.equal(byId.get('agy:available')?.status, 'available');
    assert.equal(byId.get('agy:supabase')?.status, 'needs-sign-in');
    assert.equal(byId.get('agy:view-only')?.connectable, false);
    assert.equal(byId.get('builtin:nimbus-os-control')?.connectable, false);
    assert.equal(byId.get(`mcp:${agyHubId('global', 'legacy')}`)?.status, 'connected');
    assert.equal(byId.get('mcp:custom')?.status, 'off');
    assert.equal(JSON.stringify(rows).includes('secret'), false);
    assert.equal(rows[0].status, 'connected');
    assert.equal((await catalog.setConnected('agy:view-only', true)).ok, false);
    assert.equal((await catalog.setConnected('agy:../../escape', true)).ok, false);
  } finally { await f.fake.close(); }
});

test('CLI and MCP connect/disconnect reuse the enabled map, installer and hub paths', async () => {
  const f = await fixture();
  const originalFetch = globalThis.fetch;
  try {
    await f.plugin('gmail');
    await f.plugin('tool', {}, { mcp: { command: 'echo' } });
    await write(path.join(f.roots.configDir, 'config.json'), { keep: true, plugins: { gmail: { enabled: false, extra: 42 } } });
    const catalog = new ConnectorCatalog(f.store, f.hub, () => {}, f.roots);
    assert.deepEqual(await catalog.setConnected('agy:gmail', true), { ok: true, needsRestart: true });
    assert.deepEqual(await catalog.setConnected('agy:gmail', false), { ok: true, needsRestart: true });
    const config = JSON.parse(await fs.readFile(path.join(f.roots.configDir, 'config.json'), 'utf8'));
    assert.equal(config.keep, true);
    assert.deepEqual(config.plugins.gmail, { enabled: false, extra: 42 });
    assert.equal((await catalog.setConnected('agy:tool', false)).ok, true);
    assert.equal((await catalog.setConnected('agy:tool', true)).ok, true);
    assert.equal(f.syncs(), 2);
    const globalId = `mcp:${agyHubId('global', 'notes')}`;
    await write(path.join(f.roots.configDir, 'mcp_config.json'), { mcpServers: { notes: { command: 'echo' } }, keep: true });
    assert.equal((await catalog.setConnected(globalId, false)).ok, true);
    assert.equal((await catalog.get()).find((r) => r.id === globalId)?.status, 'off');
    assert.equal((await antigravityHubSpecs(f.roots)).some((s) => s.id === agyHubId('global', 'notes')), false);
    assert.equal((await catalog.setConnected(globalId, true)).ok, true);

    // The same checked archive installer must accept a CLI/skill plugin with no MCP config.
    const archiveDir = path.join(f.fake.home, 'archive');
    await write(path.join(archiveDir, 'plugin.json'), { name: 'new-cli' });
    const zip = path.join(f.fake.home, 'new-cli.zip');
    await promisify(execFile)('tar', ['-a', '-cf', path.relative(archiveDir, zip), 'plugin.json'], { cwd: archiveDir });
    const bytes = await fs.readFile(zip);
    globalThis.fetch = async () => new Response(bytes);
    await f.market([{ name: 'new-cli', source: { ...archiveSource, sha256: crypto.createHash('sha256').update(bytes).digest('hex') } }]);
    assert.deepEqual(await catalog.setConnected('agy:new-cli', true), { ok: true, needsRestart: true });
    const installed = JSON.parse(await fs.readFile(path.join(f.roots.configDir, 'config.json'), 'utf8'));
    assert.equal(installed.plugins['new-cli'].installedFrom.marketplace, 'partners');
    assert.equal((await catalog.get()).find((r) => r.id === 'agy:new-cli')?.status, 'connected');
  } finally { globalThis.fetch = originalFetch; await f.fake.close(); }
});

test('logo loading falls back to marketplace, returns before fetch, caps concurrency at six, and uses disk cache', async () => {
  const f = await fixture();
  let active = 0;
  let peak = 0;
  let fetched = 0;
  const releases: (() => void)[] = [];
  const fetchImpl: typeof fetch = async () => {
    fetched++; active++; peak = Math.max(peak, active);
    await new Promise<void>((resolve) => releases.push(resolve));
    active--;
    return new Response('<svg xmlns="http://www.w3.org/2000/svg"></svg>', { headers: { 'content-type': 'image/svg+xml' } });
  };
  try {
    await f.plugin('p0', { logo: 'missing.svg' });
    await f.market(Array.from({ length: 8 }, (_, i) => ({ name: `p${i}`, logo: `https://www.gstatic.com/p${i}.svg`, source: archiveSource })));
    let updates = 0;
    const catalog = new ConnectorCatalog(f.store, f.hub, () => updates++, f.roots, fetchImpl);
    const rows = await catalog.get();
    assert.equal(rows.find((r) => r.id === 'agy:p0')?.logo, undefined);
    for (let i = 0; i < 100 && fetched < 6; i++) await new Promise((r) => setTimeout(r, 10));
    assert.equal(peak, 6);
    for (let i = 0; i < 100 && updates < 8; i++) { releases.splice(0).forEach((release) => release()); await new Promise((r) => setTimeout(r, 10)); }
    assert.equal(updates, 8);
    assert.match((await catalog.get()).find((r) => r.id === 'agy:p0')!.logo!, /^data:image\/svg\+xml;base64,/);
    const cached = new ConnectorCatalog(f.store, f.hub, () => {}, f.roots, async () => { throw Error('cache must avoid network'); });
    await cached.get();
    for (let i = 0; i < 100 && !(await cached.get()).find((r) => r.id === 'agy:p0')?.logo; i++) await new Promise((r) => setTimeout(r, 10));
    assert.ok((await cached.get()).find((r) => r.id === 'agy:p0')?.logo);
    assert.equal(peak, 6);
  } finally { releases.splice(0).forEach((release) => release()); await f.fake.close(); }
});

test('custom MCP actions reuse hub connect/disconnect and map live errors and sign-in state', async () => {
  const f = await fixture();
  try {
    await f.market([
      { name: 'science', displayName: 'Mass Spectrometry', source: archiveSource },
      { name: 'google', displayName: 'Google Drive', source: archiveSource },
      { name: 'dev', displayName: 'GitHub', keywords: ['developer'], source: archiveSource },
      { name: 'partner', displayName: 'Partner', source: archiveSource },
    ]);
    f.store.upsertMcpServer({ id: 'custom', name: 'Custom', enabled: false });
    const connects: string[] = [];
    const disconnects: string[] = [];
    f.hub.connectServer = async (server) => { connects.push(server.id); return { ok: true }; };
    const disconnect = f.hub.disconnectServer.bind(f.hub);
    f.hub.disconnectServer = async (id) => { disconnects.push(id); await disconnect(id); };
    const catalog = new ConnectorCatalog(f.store, f.hub, () => {}, f.roots);
    assert.equal((await catalog.setConnected('mcp:custom', true)).ok, true);
    assert.deepEqual(connects, ['custom']);
    assert.equal(f.store.getState().mcpServers.find((s) => s.id === 'custom')?.enabled, true);
    const snapshot = f.hub.getSnapshot.bind(f.hub);
    f.hub.getSnapshot = () => ({ ...snapshot(), servers: snapshot().servers.map((s) => s.id === 'custom' ? { ...s, status: 'error', needsSignIn: false } : s) });
    assert.equal((await catalog.get()).find((r) => r.id === 'mcp:custom')?.status, 'error');
    const errorSnapshot = f.hub.getSnapshot.bind(f.hub);
    f.hub.getSnapshot = () => ({ ...errorSnapshot(), servers: errorSnapshot().servers.map((s) => s.id === 'custom' ? { ...s, needsSignIn: true } : s) });
    assert.equal((await catalog.get()).find((r) => r.id === 'mcp:custom')?.status, 'needs-sign-in');
    assert.equal((await catalog.setConnected('mcp:custom', false)).ok, true);
    assert.deepEqual(disconnects, ['custom']);
    assert.equal((await catalog.get()).find((r) => r.id === 'mcp:custom')?.status, 'off');
    const sections = new Map((await catalog.get()).map((r) => [r.id, r.section]));
    assert.equal(sections.get('agy:science'), 'Science');
    assert.equal(sections.get('agy:google'), 'Google');
    assert.equal(sections.get('agy:dev'), 'Developer tools');
    assert.equal(sections.get('agy:partner'), 'Partners');
  } finally { await f.fake.close(); }
});

test('a connected Antigravity plugin that is signed out shows as needing sign-in', async () => {
  const f = await fixture();
  try {
    await f.plugin('gslides');
    await f.plugin('gmail');
    await f.plugin('gdocs');
    const catalog = new ConnectorCatalog(f.store, f.hub, () => {}, f.roots);
    catalog.pluginAuth = async () => [
      { plugin: 'gslides', provider: 'google', type: 'oauth2', connected: false, optional: false, identity: '' },
      { plugin: 'gmail', provider: 'google', type: 'oauth2', connected: true, optional: false, identity: 'me@example.com' },
    ];
    const byId = new Map((await catalog.get()).map((r) => [r.id, r]));
    assert.equal(byId.get('agy:gslides')?.status, 'needs-sign-in');
    assert.equal(byId.get('agy:gmail')?.status, 'connected');
    assert.equal(byId.get('agy:gdocs')?.status, 'connected');
    // The engine not answering never hides connectors or blocks the list
    catalog.pluginAuth = async () => { throw new Error('engine down'); };
    assert.equal(new Map((await catalog.get()).map((r) => [r.id, r])).get('agy:gslides')?.status, 'connected');
  } finally { await f.fake.close(); }
});

test('a Google plugin a Nimbus account covers is connected even when the engine has no sign-in for it', async () => {
  const f = await fixture();
  try {
    await f.plugin('gsheets');
    await f.plugin('gslides');
    const catalog = new ConnectorCatalog(f.store, f.hub, () => {}, f.roots);
    catalog.pluginAuth = async () => [
      { plugin: 'gsheets', provider: 'google', type: 'oauth2', connected: false, optional: false, identity: '' },
      { plugin: 'gslides', provider: 'google', type: 'oauth2', connected: false, optional: false, identity: '' },
    ];
    catalog.googleApps = () => ['gsheets'];
    const byId = new Map((await catalog.get()).map((r) => [r.id, r]));
    assert.equal(byId.get('agy:gsheets')?.status, 'connected', 'the bot reads Sheets through the account in Nimbus');
    assert.equal(byId.get('agy:gslides')?.status, 'needs-sign-in', 'no account in Nimbus has Slides');
    catalog.googleApps = () => { throw new Error('keychain locked'); };
    assert.equal(new Map((await catalog.get()).map((r) => [r.id, r])).get('agy:gsheets')?.status, 'needs-sign-in');
  } finally { await f.fake.close(); }
});

test('a row says connected only when its server answers: signed out, missing program and broken all show', async () => {
  const f = await fixture();
  try {
    await f.plugin('dart', {}, { dart: { command: 'dart', args: ['mcp-server'] } });
    await f.plugin('figma', {}, { figma: { url: 'https://mcp.figma.example/mcp' } });
    await f.plugin('broken', {}, { broken: { command: 'node', args: ['x.mjs'] } });
    const dartId = agyHubId('dart', 'dart');
    const figmaId = agyHubId('figma', 'figma');
    const brokenId = agyHubId('broken', 'broken');
    f.store.upsertMcpServer({ id: dartId, name: 'Dart', transport: 'stdio', command: 'dart', enabled: true });
    f.store.upsertMcpServer({ id: figmaId, name: 'Figma', transport: 'http', url: 'https://mcp.figma.example/mcp', enabled: true });
    f.store.upsertMcpServer({ id: brokenId, name: 'Broken', transport: 'stdio', command: 'node', enabled: true });
    f.hub.connections.set(dartId, { client: null, transport: null, status: 'error', error: 'Dart needs dart', missingProgram: true, tools: [] });
    f.hub.connections.set(figmaId, { client: null, transport: null, status: 'error', error: 'Figma needs a sign-in', needsSignIn: true, tools: [] });
    f.hub.connections.set(brokenId, { client: null, transport: null, status: 'error', error: 'SyntaxError in x.mjs', tools: [] });
    const catalog = new ConnectorCatalog(f.store, f.hub, () => {}, f.roots);
    let byId = new Map((await catalog.get()).map((r) => [r.id, r]));
    assert.equal(byId.get('agy:dart')?.status, 'error', 'the program it needs is not on this computer');
    assert.equal(byId.get('agy:figma')?.status, 'needs-sign-in');
    assert.deepEqual(byId.get('agy:figma')?.serverIds, [figmaId], 'the screen finds its server by id, whatever its name');
    assert.equal(byId.get('agy:broken')?.status, 'error');
    f.hub.connections.set(brokenId, { client: null, transport: null, status: 'connected', tools: [] });
    byId = new Map((await catalog.get()).map((r) => [r.id, r]));
    assert.equal(byId.get('agy:broken')?.status, 'connected');
    // A saved sign-in the server no longer takes needs a new one
    f.hub.vault.setBearer('https://mcp.figma.example/mcp', 'expired-token');
    byId = new Map((await catalog.get()).map((r) => [r.id, r]));
    assert.equal(byId.get('agy:figma')?.status, 'needs-sign-in');
  } finally { await f.fake.close(); }
});

test('while the engine has not said which plugins are signed in, the list looks again and refreshes', async () => {
  const f = await fixture();
  try {
    await f.plugin('gslides');
    let updates = 0;
    const catalog = new ConnectorCatalog(f.store, f.hub, () => { updates++; }, f.roots);
    catalog.authRetryMs = 10;
    let up = false;
    catalog.pluginAuth = async () => (up ? [{ plugin: 'gslides', provider: 'google', type: 'oauth2', connected: false, optional: false, identity: '' }] : null);
    assert.equal(new Map((await catalog.get()).map((r) => [r.id, r])).get('agy:gslides')?.status, 'connected', 'not known yet');
    await new Promise((r) => setTimeout(r, 40));
    assert.equal(updates, 0);
    up = true;
    const end = Date.now() + 2000;
    while (!updates && Date.now() < end) await new Promise((r) => setTimeout(r, 10));
    assert.equal(updates, 1, 'the list is refreshed once the engine answers');
    assert.equal(new Map((await catalog.get()).map((r) => [r.id, r])).get('agy:gslides')?.status, 'needs-sign-in');
    catalog.dispose();
    // An engine that never comes gets a bounded number of looks
    const never = new ConnectorCatalog(f.store, f.hub, () => {}, f.roots);
    never.authRetryMs = 1;
    never.authRetries = 3;
    let asked = 0;
    never.pluginAuth = async () => { asked++; return null; };
    await never.get();
    await new Promise((r) => setTimeout(r, 60));
    assert.equal(asked, 1 + 3);
    never.dispose();
  } finally { await f.fake.close(); }
});
