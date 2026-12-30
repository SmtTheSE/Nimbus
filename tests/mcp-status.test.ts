import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { McpHub, isConnectionLost, stoppedMessage } from '../backend/mcp-hub.ts';
import { discoverAntigravityMcpOptions, signInBlocked, useSignInCheck, type AntigravityMcpRoots } from '../backend/antigravity-mcp.ts';
import type { McpServerConfig } from '../backend/store.ts';

function fakeStore(dataDir: string, servers: McpServerConfig[]) {
  const state = { mcpServers: servers, settings: { safetyMode: 'yolo' } };
  return { dataDir, getState: () => state, upsertMcpServer: () => {} } as any;
}

const until = async (ok: () => boolean, ms = 5000) => {
  const end = Date.now() + ms;
  while (!ok()) {
    if (Date.now() > end) throw new Error('timed out');
    await new Promise((r) => setTimeout(r, 20));
  }
};

/** A stdio MCP server with a tool that makes the process exit, as a crash would. */
function crashingServer(dir: string): string {
  const sdk = path.join(import.meta.dirname, '..', 'node_modules', '@modelcontextprotocol', 'sdk', 'dist', 'esm');
  const script = path.join(dir, 'server.mjs');
  fs.writeFileSync(script, `
import { McpServer } from ${JSON.stringify(pathToFileURL(path.join(sdk, 'server', 'mcp.js')).href)};
import { StdioServerTransport } from ${JSON.stringify(pathToFileURL(path.join(sdk, 'server', 'stdio.js')).href)};
const s = new McpServer({ name: 't', version: '1' });
s.tool('ping', 'Ping', async () => ({ content: [{ type: 'text', text: 'pong' }] }));
s.tool('crash', 'Crash', async () => { setTimeout(() => process.exit(3), 10); return { content: [{ type: 'text', text: 'bye' }] }; });
await s.connect(new StdioServerTransport());
`);
  return script;
}

test('hub: a server that exits after connecting shows as stopped, not connected', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nimbus-hub-crash-'));
  const server = { id: 'crashy', name: 'Crashy', transport: 'stdio', command: process.execPath, args: [crashingServer(dir)], url: '', headers: {}, env: {}, enabled: true, builtin: false, description: '' } as McpServerConfig;
  const hub = new McpHub(fakeStore(dir, [server]));
  try {
    assert.equal((await hub.connectServer(server)).ok, true);
    assert.equal(hub.getSnapshot().servers[0].status, 'connected');
    await hub.callTool('crashy', 'crash', {}, { skipApproval: true });
    await until(() => hub.getSnapshot().servers[0].status === 'error');
    const row = hub.getSnapshot().servers[0];
    assert.equal(row.error, stoppedMessage('Crashy'));
    assert.equal(row.toolCount, 0);
    assert.equal(row.needsSignIn, false);
    assert.equal(hub.getAllTools().length, 0, 'bots are not offered its tools any more');
    // Reconnect starts it again
    assert.equal((await hub.connectServer(server)).ok, true);
    assert.equal(hub.getSnapshot().servers[0].status, 'connected');
    // Nimbus closing it on purpose is not a crash
    await hub.disconnectServer('crashy');
    await new Promise((r) => setTimeout(r, 50));
    assert.equal(hub.getSnapshot().servers[0].status, 'disconnected');
  } finally {
    await hub.shutdown();
  }
});

/** A hub with one "connected" server whose calls fail with `err`. */
function hubWithFailingCall(err: unknown, transport: 'http' | 'stdio' = 'http') {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nimbus-hub-fail-'));
  const server = { id: 'remote', name: 'Remote', transport, command: '', args: [], url: 'https://mcp.example.test/mcp', headers: {}, env: {}, enabled: true, builtin: false, description: '' } as McpServerConfig;
  const hub = new McpHub(fakeStore(dir, [server]));
  let closed = 0;
  const client = { callTool: async () => { throw err; }, close: async () => { closed++; } } as any;
  hub.connections.set('remote', { client, transport: null, status: 'connected', tools: [{ name: 'read', serverId: 'remote', serverName: 'Remote', fullName: 'remote__read', risk: 'safe', inputSchema: { type: 'object' } } as any] });
  return { hub, closed: () => closed };
}

test('hub: a sign-in that runs out shows "needs a sign-in" on the next call, not after Reconnect', async () => {
  const unauthorized = Object.assign(new Error('Unauthorized'), { name: 'UnauthorizedError' });
  const { hub, closed } = hubWithFailingCall(unauthorized);
  await assert.rejects(hub.callTool('remote', 'read', {}, { skipApproval: true }), /Unauthorized/);
  const row = hub.getSnapshot().servers[0];
  assert.equal(row.status, 'error');
  assert.equal(row.needsSignIn, true);
  assert.match(row.error || '', /sign/i);
  assert.equal(closed(), 1);

  const http401 = hubWithFailingCall(new Error('Streamable HTTP error: Error POSTing to endpoint (HTTP 401): invalid_token'));
  await assert.rejects(http401.hub.callTool('remote', 'read', {}, { skipApproval: true }));
  assert.equal(http401.hub.getSnapshot().servers[0].needsSignIn, true);
});

test("hub: a tool's own error leaves the connection alone; a lost connection does not", async () => {
  const toolError = hubWithFailingCall(Object.assign(new Error('Invalid arguments for tool read'), { code: -32602 }));
  await assert.rejects(toolError.hub.callTool('remote', 'read', {}, { skipApproval: true }));
  assert.equal(toolError.hub.getSnapshot().servers[0].status, 'connected');

  const gone = hubWithFailingCall(Object.assign(new Error('MCP error -32000: Connection closed'), { code: -32000 }), 'stdio');
  await assert.rejects(gone.hub.callTool('remote', 'read', {}, { skipApproval: true }));
  const row = gone.hub.getSnapshot().servers[0];
  assert.equal(row.status, 'error');
  assert.equal(row.needsSignIn, false, 'a local server never asks for a sign-in');
  assert.equal(row.error, stoppedMessage('Remote'));

  assert.equal(isConnectionLost(new Error('fetch failed')), true);
  assert.equal(isConnectionLost(new Error('Rate limit exceeded')), false);
});

test('hub: a missing program is marked so status rows can tell it from a server error', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nimbus-hub-missing-'));
  const server = { id: 'dart', name: 'Dart', transport: 'stdio', command: 'definitely-not-installed-nimbus-tool', args: [], url: '', headers: {}, env: {}, enabled: true, builtin: false, description: '' } as McpServerConfig;
  const hub = new McpHub(fakeStore(dir, [server]));
  await hub.connectServer(server);
  assert.equal(hub.getSnapshot().servers[0].missingProgram, true);
});

test('hub: the sign-in check counts a token pasted in Nimbus, environment keys and the gh login', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nimbus-hub-signin-'));
  const hub = new McpHub(fakeStore(dir, []));
  const saved = { SUPABASE_ACCESS_TOKEN: process.env.SUPABASE_ACCESS_TOKEN };
  delete process.env.SUPABASE_ACCESS_TOKEN;
  try {
    const supabase = 'https://mcp.supabase.com/mcp';
    assert.ok(hub.signInBlocked(supabase), 'nothing saved anywhere');
    assert.equal(hub.signInBlocked(supabase, { Authorization: 'Bearer x' }), null, 'a header in its config');
    process.env.SUPABASE_ACCESS_TOKEN = 'sbp_test';
    assert.equal(hub.signInBlocked(supabase), null, 'an environment key');
    delete process.env.SUPABASE_ACCESS_TOKEN;
    hub.vault.setBearer(supabase, 'pasted-token');
    assert.equal(hub.signInBlocked(supabase), null, 'a token pasted in Nimbus');

    // GitHub: the gh login, asked once a minute at most
    let asked = 0;
    (hub as any)._ghToken = function () {
      asked++;
      return 'gho_' + 'a'.repeat(30);
    };
    const gh = 'https://api.githubcopilot.com/mcp/';
    const envGh = { a: process.env.GITHUB_TOKEN, b: process.env.GH_TOKEN, c: process.env.GITHUB_PERSONAL_ACCESS_TOKEN };
    delete process.env.GITHUB_TOKEN;
    delete process.env.GH_TOKEN;
    delete process.env.GITHUB_PERSONAL_ACCESS_TOKEN;
    try {
      assert.equal(hub.signInBlocked(gh), null, 'the gh login');
      assert.equal(asked, 1);
    } finally {
      for (const [k, v] of [['GITHUB_TOKEN', envGh.a], ['GH_TOKEN', envGh.b], ['GITHUB_PERSONAL_ACCESS_TOKEN', envGh.c]] as const) if (v !== undefined) process.env[k] = v;
    }
  } finally {
    if (saved.SUPABASE_ACCESS_TOKEN !== undefined) process.env.SUPABASE_ACCESS_TOKEN = saved.SUPABASE_ACCESS_TOKEN;
    else delete process.env.SUPABASE_ACCESS_TOKEN;
  }
});

test('hub: the gh login is read at most once a minute', () => {
  const hub = new McpHub(fakeStore(fs.mkdtempSync(path.join(os.tmpdir(), 'nimbus-hub-gh-')), []));
  (hub as any)._gh = { at: Date.now(), token: 'cached' };
  assert.equal(hub._ghToken(), 'cached');
});

test('Antigravity MCP rows use the app sign-in check, not an empty environment', async () => {
  const home = await fsp.mkdtemp(path.join(os.tmpdir(), 'nimbus-agy-signin-'));
  const roots: AntigravityMcpRoots = { configDir: path.join(home, 'config'), marketplaceDir: path.join(home, 'market'), agyNodePath: null };
  const dir = path.join(roots.configDir, 'plugins', 'supabase');
  await fsp.mkdir(dir, { recursive: true });
  await fsp.writeFile(path.join(dir, 'plugin.json'), JSON.stringify({ name: 'supabase' }));
  await fsp.writeFile(path.join(dir, 'mcp_config.json'), JSON.stringify({ mcpServers: { supabase: { url: 'https://mcp.supabase.com/mcp' } } }));
  const saved = process.env.SUPABASE_ACCESS_TOKEN;
  try {
    process.env.SUPABASE_ACCESS_TOKEN = 'sbp_test';
    useSignInCheck(null);
    let row = (await discoverAntigravityMcpOptions(roots)).find((o) => o.pluginId === 'supabase');
    assert.equal(row?.needsSignIn, undefined, 'an environment key counts');
    delete process.env.SUPABASE_ACCESS_TOKEN;
    row = (await discoverAntigravityMcpOptions(roots)).find((o) => o.pluginId === 'supabase');
    assert.equal(row?.needsSignIn, true);
    const seen: string[] = [];
    useSignInCheck((url, _h, name) => {
      seen.push(`${name} ${url}`);
      return null; // e.g. a token pasted in Nimbus
    });
    row = (await discoverAntigravityMcpOptions(roots)).find((o) => o.pluginId === 'supabase');
    assert.equal(row?.needsSignIn, undefined);
    assert.deepEqual(seen, ['supabase https://mcp.supabase.com/mcp']);
    useSignInCheck(() => {
      throw new Error('vault locked');
    });
    assert.ok(signInBlocked('https://mcp.supabase.com/mcp', undefined), 'a failing check falls back to environment keys');
  } finally {
    useSignInCheck(null);
    if (saved !== undefined) process.env.SUPABASE_ACCESS_TOKEN = saved;
    else delete process.env.SUPABASE_ACCESS_TOKEN;
  }
});

test('hub: a dropped online server comes back by itself; one that needs a sign-in is left for the person', async () => {
  const { hub } = hubWithFailingCall(new TypeError('fetch failed'));
  hub.retryDelaysMs = [5];
  let tries = 0;
  (hub as any).openServer = async (s: McpServerConfig) => {
    tries += 1;
    const ok = tries === 3;
    hub.connections.set(s.id, { client: null, transport: null, status: ok ? 'connected' : 'error', transient: !ok, tools: [] });
    return ok ? { ok } : { ok, error: 'fetch failed' };
  };
  await assert.rejects(hub.callTool('remote', 'read', {}, { skipApproval: true }));
  await until(() => hub.getSnapshot().servers[0].status === 'connected');
  await new Promise((r) => setTimeout(r, 40));
  assert.equal(tries, 3, 'no more tries once it is back');

  const out = hubWithFailingCall(Object.assign(new Error('Unauthorized'), { name: 'UnauthorizedError' }));
  out.hub.retryDelaysMs = [5];
  (out.hub as any).openServer = async () => assert.fail('must not retry');
  await assert.rejects(out.hub.callTool('remote', 'read', {}, { skipApproval: true }));
  await new Promise((r) => setTimeout(r, 40));
});
