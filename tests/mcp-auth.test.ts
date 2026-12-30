import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import type { AddressInfo } from 'node:net';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { McpCredentialVault, bearerHeader, credentialKey, hasAuthHeader } from '../backend/mcp-auth.ts';
import { McpHub, bridgeToolName } from '../backend/mcp-hub.ts';
import { ensureNimbusHubInAntigravity, nimbusHubEntry } from '../backend/antigravity-pro.ts';
import { buildMcpServerDraft, parseEnvLines, splitArgs } from '../shared/mcp-server-draft.ts';
import type { McpServerConfig } from '../backend/store.ts';

async function tempDir(prefix: string): Promise<string> {
  return fsp.mkdtemp(path.join(os.tmpdir(), prefix));
}

/** The hub only needs getState / upsertMcpServer / dataDir from the store. */
function fakeStore(dataDir: string, servers: McpServerConfig[]) {
  const state = { mcpServers: servers, settings: { safetyMode: 'yolo' } };
  return {
    dataDir,
    getState: () => state,
    upsertMcpServer: (s: McpServerConfig) => {
      const i = state.mcpServers.findIndex((x) => x.id === s.id);
      if (i >= 0) state.mcpServers[i] = s;
      else state.mcpServers.push(s);
      return s;
    },
  } as any;
}

function httpServer(id: string, url: string, extra: Partial<McpServerConfig> = {}): McpServerConfig {
  return { id, name: id, transport: 'http', command: '', args: [], url, headers: {}, env: {}, enabled: true, builtin: false, description: '', ...extra } as McpServerConfig;
}

/**
 * A remote MCP server that needs a sign-in, like Figma or Supabase: protected-resource metadata,
 * an authorization server with dynamic client registration and PKCE, and one tool behind a bearer check.
 */
async function startProtectedServer(opts: { staticToken?: string; refuseRegistration?: boolean; noRegistration?: boolean; authMethods?: string[]; localhostOnly?: boolean; scope?: string } = {}) {
  const seen: { registered: any[]; scope: string | null; secret: string | null } = { registered: [], scope: null, secret: null };
  const codes = new Map<string, { challenge: string; clientId: string; redirect: string }>();
  const accessTokens = new Set<string>(opts.staticToken ? [opts.staticToken] : []);
  const clients = new Map<string, string[]>();
  let base = '';
  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url || '/', base);
    const json = (status: number, body: unknown, headers: Record<string, string> = {}) => {
      res.writeHead(status, { 'Content-Type': 'application/json', ...headers }).end(JSON.stringify(body));
    };
    const readBody = async () => {
      let raw = '';
      for await (const chunk of req) raw += chunk;
      return raw;
    };
    if (url.pathname.startsWith('/.well-known/oauth-protected-resource')) {
      return json(200, { resource: `${base}/mcp`, authorization_servers: [base] });
    }
    if (url.pathname.startsWith('/.well-known/oauth-authorization-server')) {
      return json(200, {
        issuer: base,
        authorization_endpoint: `${base}/authorize`,
        token_endpoint: `${base}/token`,
        ...(opts.noRegistration ? {} : { registration_endpoint: `${base}/register` }),
        response_types_supported: ['code'],
        grant_types_supported: ['authorization_code', 'refresh_token'],
        code_challenge_methods_supported: ['S256'],
        token_endpoint_auth_methods_supported: opts.authMethods ?? ['none'],
      });
    }
    if (url.pathname === '/register' && req.method === 'POST' && opts.refuseRegistration) {
      res.writeHead(403, { 'Content-Type': 'text/plain' }).end('Forbidden');
      return;
    }
    if (url.pathname === '/register' && req.method === 'POST') {
      const meta = JSON.parse(await readBody());
      seen.registered.push(meta);
      if (opts.localhostOnly && !String(meta.redirect_uris[0]).startsWith('http://localhost:')) return json(400, { error: 'invalid_redirect_uri', error_description: 'redirect_uri must be https or localhost' });
      const clientId = `client_${crypto.randomBytes(4).toString('hex')}`;
      clients.set(clientId, meta.redirect_uris);
      return json(201, { ...meta, client_id: clientId, ...(meta.token_endpoint_auth_method === 'none' ? {} : { client_secret: 'shh' }) });
    }
    if (url.pathname === '/authorize') {
      const clientId = url.searchParams.get('client_id') || '';
      const redirect = url.searchParams.get('redirect_uri') || '';
      if (!clients.get(clientId)?.includes(redirect)) return json(400, { error: 'invalid_redirect' });
      seen.scope = url.searchParams.get('scope');
      const code = crypto.randomBytes(8).toString('hex');
      codes.set(code, { challenge: url.searchParams.get('code_challenge') || '', clientId, redirect });
      const back = new URL(redirect);
      back.searchParams.set('code', code);
      back.searchParams.set('state', url.searchParams.get('state') || '');
      res.writeHead(302, { Location: back.toString() }).end();
      return;
    }
    if (url.pathname === '/token' && req.method === 'POST') {
      const form = new URLSearchParams(await readBody());
      seen.secret = form.get('client_secret');
      if (opts.authMethods && !opts.authMethods.includes('none') && seen.secret !== 'shh') return json(401, { error: 'invalid_client' });
      const entry = codes.get(form.get('code') || '');
      const challenge = crypto.createHash('sha256').update(form.get('code_verifier') || '').digest('base64url');
      if (!entry || entry.challenge !== challenge || entry.redirect !== form.get('redirect_uri')) return json(400, { error: 'invalid_grant' });
      codes.delete(form.get('code')!);
      const token = `at_${crypto.randomBytes(8).toString('hex')}`;
      accessTokens.add(token);
      return json(200, { access_token: token, token_type: 'Bearer', expires_in: 3600, refresh_token: 'rt' });
    }
    if (url.pathname === '/mcp') {
      const auth = String(req.headers.authorization || '');
      if (!accessTokens.has(auth.replace(/^Bearer /, ''))) {
        return json(401, { error: 'invalid_token' }, { 'WWW-Authenticate': `Bearer resource_metadata="${base}/.well-known/oauth-protected-resource/mcp"${opts.scope ? `, scope="${opts.scope}"` : ''}` });
      }
      const mcp = new McpServer({ name: 'protected', version: '1.0.0' });
      mcp.tool('whoami', 'Says who you are', async () => ({ content: [{ type: 'text', text: 'signed-in user' }] }));
      const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined });
      res.on('close', () => { void transport.close(); void mcp.close(); });
      await mcp.connect(transport);
      const raw = await readBody();
      await transport.handleRequest(req, res, raw ? JSON.parse(raw) : undefined);
      return;
    }
    json(404, { error: 'not found' });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  return { url: `${base}/mcp`, seen, close: () => new Promise<void>((r) => { server.closeAllConnections(); server.close(() => r()); }) };
}

/** Plays the person in the browser: follows the sign-in page's redirect back to Nimbus's loopback. */
async function fakeBrowser(authorizationUrl: URL): Promise<void> {
  const res = await fetch(authorizationUrl, { redirect: 'manual' });
  const location = res.headers.get('location');
  assert.ok(location, 'the sign-in page should redirect back to Nimbus');
  await fetch(location);
}

test('credentialKey: one key per server URL, ignoring query, hash, trailing slash and host case', () => {
  assert.equal(credentialKey('https://MCP.Figma.com/mcp/?x=1#a'), 'https://mcp.figma.com/mcp');
  assert.equal(credentialKey('https://mcp.figma.com/mcp'), credentialKey('https://mcp.figma.com/mcp/'));
  assert.equal(credentialKey('ftp://example.com'), '');
  assert.equal(credentialKey('not a url'), '');
});

test('bearerHeader and hasAuthHeader', () => {
  assert.equal(bearerHeader('abc'), 'Bearer abc');
  assert.equal(bearerHeader('  bearer   abc '), 'Bearer abc');
  assert.equal(hasAuthHeader({ Authorization: 'Bearer x' }), true);
  assert.equal(hasAuthHeader({ 'X-API-Key': 'k' }), true);
  assert.equal(hasAuthHeader({ Authorization: '  ' }), false);
  assert.equal(hasAuthHeader(undefined), false);
});

test('vault: a pasted token is saved privately, read back after a reload, and forgotten', async () => {
  const dir = await tempDir('nimbus-vault-');
  const vault = new McpCredentialVault(dir);
  assert.equal(vault.kind('https://mcp.postman.com/mcp'), null);
  vault.setBearer('https://mcp.postman.com/mcp', ' pmak-123 ');
  assert.equal(vault.kind('https://mcp.postman.com/mcp/'), 'token');
  if (process.platform !== 'win32') assert.equal(fs.statSync(vault.file).mode & 0o777, 0o600);
  const again = new McpCredentialVault(dir);
  assert.equal(again.get('https://mcp.postman.com/mcp')?.bearer, 'pmak-123');
  again.setBearer('https://mcp.postman.com/mcp', '');
  assert.equal(again.kind('https://mcp.postman.com/mcp'), null);
  again.update('https://mcp.postman.com/mcp', { bearer: 'x' });
  again.forget('https://mcp.postman.com/mcp');
  assert.equal(new McpCredentialVault(dir).get('https://mcp.postman.com/mcp'), undefined);
});

test('hub: a server that needs a sign-in reports it instead of a raw 401', async () => {
  const remote = await startProtectedServer();
  const dir = await tempDir('nimbus-hub-401-');
  const hub = new McpHub(fakeStore(dir, [httpServer('figma', remote.url)]));
  try {
    const res = await hub.connectServer(httpServer('figma', remote.url));
    assert.equal(res.ok, false);
    const snap = hub.getSnapshot().servers[0];
    assert.equal(snap.needsSignIn, true);
    assert.equal(snap.signIn, null);
    assert.equal(snap.error, 'figma needs a sign-in. Click Sign in to log in with your browser, or paste a token.');
  } finally {
    await hub.shutdown();
    await remote.close();
  }
});

test('hub: browser sign-in registers Nimbus, saves the tokens, and connects', async () => {
  const remote = await startProtectedServer();
  const dir = await tempDir('nimbus-hub-oauth-');
  const hub = new McpHub(fakeStore(dir, [httpServer('figma', remote.url)]));
  try {
    await hub.connectServer(httpServer('figma', remote.url));
    let opened = 0;
    const res = await hub.signInServer('figma', async (url) => { opened += 1; await fakeBrowser(url); });
    assert.deepEqual(res, { ok: true });
    assert.equal(opened, 1);
    const snap = hub.getSnapshot().servers[0];
    assert.equal(snap.status, 'connected');
    assert.equal(snap.needsSignIn, false);
    assert.equal(snap.signIn, 'oauth');
    assert.deepEqual(snap.tools.map((t) => t.name), ['whoami']);
    // The PKCE verifier is single-use and is not kept.
    assert.equal(hub.vault.get(remote.url)?.verifier, undefined);

    // A fresh hub (next launch) connects with the saved sign-in and never opens a browser.
    await hub.shutdown();
    const next = new McpHub(fakeStore(dir, [httpServer('figma', remote.url)]));
    const again = await next.connectServer(httpServer('figma', remote.url));
    assert.equal(again.ok, true);
    await next.shutdown();

    // Signing out forgets it; the server is back to needing a sign-in.
    await hub.signOutServer('figma');
    assert.equal(hub.getSnapshot().servers[0].needsSignIn, true);
  } finally {
    await hub.shutdown();
    await remote.close();
  }
});

test('hub: a pasted token connects, and is never written into the server config', async () => {
  const remote = await startProtectedServer({ staticToken: 'pasted-key' });
  const dir = await tempDir('nimbus-hub-token-');
  const store = fakeStore(dir, [httpServer('postman', remote.url)]);
  const hub = new McpHub(store);
  try {
    const res = await hub.setServerToken('postman', 'pasted-key');
    assert.equal(res.ok, true);
    assert.equal(hub.getSnapshot().servers[0].signIn, 'token');
    assert.equal(JSON.stringify(store.getState().mcpServers).includes('pasted-key'), false);
    const wrong = await hub.setServerToken('postman', 'wrong');
    assert.equal(wrong.ok, false);
    assert.match((wrong as { error: string }).error, /did not accept that token/);
    assert.equal(hub.getSnapshot().servers[0].status, 'connected', 'the token that worked is kept');
  } finally {
    await hub.shutdown();
    await remote.close();
  }
});

test('hub: sign-in refuses a local (stdio) server with a plain reason', async () => {
  const dir = await tempDir('nimbus-hub-stdio-');
  const hub = new McpHub(fakeStore(dir, [{ ...httpServer('gh', ''), transport: 'stdio', command: 'npx' }]));
  const res = await hub.signInServer('gh', () => {});
  assert.equal(res.ok, false);
  assert.match((res as { error: string }).error, /environment variables/);
});

test('bridgeToolName: engine-safe, at most 64 characters, and unique', () => {
  assert.equal(bridgeToolName('github', 'create_issue'), 'github__create_issue');
  const odd = bridgeToolName('srv_1', 'tool.with.dots');
  assert.match(odd, /^[A-Za-z0-9_-]{1,64}$/);
  const long1 = bridgeToolName('a'.repeat(40), 'b'.repeat(40));
  const long2 = bridgeToolName('a'.repeat(40), 'b'.repeat(39) + 'c');
  assert.ok(long1.length <= 64 && long2.length <= 64);
  assert.notEqual(long1, long2);
});

test('bridgeTools: servers added in Nimbus are offered; built-in and Antigravity-run ones are not', async () => {
  const dir = await tempDir('nimbus-bridge-');
  const servers = [
    httpServer('mine', 'https://example.com/mcp'),
    httpServer('agy-plugin-figma', 'https://mcp.figma.com/mcp'),
    httpServer('agy-plugin-supabase', 'https://mcp.supabase.com/mcp'),
    { ...httpServer('nimbus-os-control', ''), transport: 'stdio', builtin: true } as McpServerConfig,
  ];
  const hub = new McpHub(fakeStore(dir, servers));
  hub.vault.setBearer('https://mcp.supabase.com/mcp', 'sbp_x');
  const tool = (serverId: string) => ({ name: 'do_it', description: 'Does it', inputSchema: { type: 'object' as const }, serverId, serverName: serverId, fullName: `${serverId}__do_it`, risk: 'safe' as const });
  for (const s of servers) hub.connections.set(s.id, { client: null, transport: null, status: 'connected', tools: [tool(s.id)] });
  const names = hub.bridgeTools().map((t) => t.serverId).sort();
  // Supabase is in because Nimbus holds its sign-in (Antigravity has none); Figma runs in Antigravity already.
  assert.deepEqual(names, ['agy-plugin-supabase', 'mine']);
  const mine = hub.bridgeTools().find((t) => t.serverId === 'mine')!;
  assert.equal(mine.name, 'mine__do_it');
  assert.equal(mine.description, '[mine] Does it');
});

test('ensureNimbusHubInAntigravity: adds the bridge once, keeps other servers, skips when Antigravity is absent', async () => {
  const home = await tempDir('nimbus-agy-home-');
  const configPath = path.join(home, '.gemini', 'antigravity', 'mcp_config.json');
  const runtime = { command: 'node', env: {} };
  const builtin = '/app/mcp-server/os-control-mcp.mjs';

  const absent = await ensureNimbusHubInAntigravity(builtin, { configPath, runtime });
  assert.equal(absent.changed, false);
  assert.ok(absent.skipped);
  assert.equal(fs.existsSync(configPath), false);

  await fsp.mkdir(path.dirname(configPath), { recursive: true });
  await fsp.writeFile(configPath, JSON.stringify({ mcpServers: { theirs: { command: 'x' } } }));
  const first = await ensureNimbusHubInAntigravity(builtin, { configPath, runtime });
  assert.equal(first.changed, true);
  const json = JSON.parse(await fsp.readFile(configPath, 'utf8'));
  assert.deepEqual(json.mcpServers.theirs, { command: 'x' });
  assert.deepEqual(json.mcpServers['nimbus-hub'], nimbusHubEntry(builtin, runtime));
  assert.equal(json.mcpServers['nimbus-hub'].args?.[0], path.join('/app/mcp-server', 'nimbus-hub-mcp.mjs'));
  assert.equal(json.mcpServers['nimbus-os-control'].args?.[0], builtin);
  assert.equal((await ensureNimbusHubInAntigravity(builtin, { configPath, runtime })).changed, false);

  await fsp.writeFile(configPath, '{ broken');
  const broken = await ensureNimbusHubInAntigravity(builtin, { configPath, runtime });
  assert.equal(broken.changed, false);
  assert.equal(await fsp.readFile(configPath, 'utf8'), '{ broken');
});

test('Add Server form: args split like a shell, env lines parsed, mistakes named', () => {
  assert.deepEqual(splitArgs(`-y @scope/server "/My Folder" 'a b' ""`), ['-y', '@scope/server', '/My Folder', 'a b', '']);
  assert.deepEqual(parseEnvLines('# keys\nGITHUB_TOKEN=ghp_1\nexport A="x=y"\n\n'), { ok: true, env: { GITHUB_TOKEN: 'ghp_1', A: 'x=y' } });
  assert.equal(parseEnvLines('NOPE').ok, false);

  const http = buildMcpServerDraft({ name: ' Figma ', transport: 'http', command: '', argsText: '', url: 'https://mcp.figma.com/mcp', token: '', envText: '' });
  assert.deepEqual(http, { ok: true, config: { name: 'Figma', transport: 'http', command: '', args: [], url: 'https://mcp.figma.com/mcp', env: {}, enabled: true } });
  const withToken = buildMcpServerDraft({ name: 'P', transport: 'http', command: '', argsText: '', url: 'https://mcp.postman.com/mcp', token: ' k ', envText: '' });
  assert.equal(withToken.ok && withToken.config.token, 'k');
  assert.equal(buildMcpServerDraft({ name: 'x', transport: 'http', command: '', argsText: '', url: 'mcp.figma.com', token: '', envText: '' }).ok, false);
  assert.equal(buildMcpServerDraft({ name: '', transport: 'http', command: '', argsText: '', url: 'https://a.b', token: '', envText: '' }).ok, false);
  assert.equal(buildMcpServerDraft({ name: 'gh', transport: 'stdio', command: '', argsText: '', url: '', token: '', envText: '' }).ok, false);
  const stdio = buildMcpServerDraft({ name: 'gh', transport: 'stdio', command: 'npx', argsText: '-y @modelcontextprotocol/server-github', url: '', token: '', envText: 'GITHUB_PERSONAL_ACCESS_TOKEN=ghp' });
  assert.deepEqual(stdio.ok && stdio.config.env, { GITHUB_PERSONAL_ACCESS_TOKEN: 'ghp' });
});

test('Nimbus Hub bridge: lists Nimbus tools and forwards calls over the gateway with its token', async () => {
  const dataDir = await tempDir('nimbus-bridge-proc-');
  const token = 'a'.repeat(64);
  const calls: unknown[] = [];
  const gw = http.createServer(async (req, res) => {
    if (req.headers.authorization !== `Bearer ${token}`) return res.writeHead(401).end('{}');
    if (req.url === '/api/mcp/tools') {
      return res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({ tools: [
        { name: 'mine__echo', serverId: 'mine', serverName: 'Mine', toolName: 'echo', description: '[Mine] Echo', inputSchema: { type: 'object', properties: { text: { type: 'string' } } } },
      ] }));
    }
    let raw = '';
    for await (const chunk of req) raw += chunk;
    calls.push(JSON.parse(raw));
    res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({ ok: true, isError: false, content: [{ type: 'text', text: 'echoed' }] }));
  });
  await new Promise<void>((r) => gw.listen(0, '127.0.0.1', r));
  await fsp.writeFile(path.join(dataDir, 'gateway-token'), token + '\n');
  await fsp.writeFile(path.join(dataDir, 'gateway-port'), String((gw.address() as AddressInfo).port));

  const client = new Client({ name: 'engine', version: '1' });
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [path.join(import.meta.dirname, '..', 'mcp-server', 'nimbus-hub-mcp.mjs')],
    env: { ...process.env, NIMBUS_DATA_DIR: dataDir } as Record<string, string>,
  });
  try {
    await client.connect(transport);
    const { tools } = await client.listTools();
    assert.deepEqual(tools.map((t) => t.name), ['mine__echo']);
    const out = await client.callTool({ name: 'mine__echo', arguments: { text: 'hi' } });
    assert.deepEqual(out.content, [{ type: 'text', text: 'echoed' }]);
    assert.deepEqual(calls, [{ name: 'mine__echo', args: { text: 'hi' } }]);

    // Nimbus closed: the engine gets a plain sentence, not a crash.
    gw.closeAllConnections();
    await new Promise<void>((r) => gw.close(() => r()));
    const down = await client.callTool({ name: 'mine__echo', arguments: {} });
    assert.equal(down.isError, true);
    assert.match(JSON.stringify(down.content), /Nimbus is not running/);
  } finally {
    await client.close();
  }
});

test('hub: GitHub signs in on any account: Sign in opens its token page, and a pasted token is checked with GitHub first', async () => {
  const { GITHUB_MCP_URL, GITHUB_TOKEN_PAGE, githubLoginOf } = await import('../backend/github-token.ts');
  const dir = await tempDir('nimbus-hub-gh-');
  const hub = new McpHub(fakeStore(dir, [httpServer('github', GITHUB_MCP_URL, { enabled: false })]));
  hub.githubClientId = () => ''; // no GitHub app: the token page
  const opened: string[] = [];
  const res = await hub.signInServer('github', (url) => { opened.push(url.toString()); });
  assert.deepEqual(opened, [GITHUB_TOKEN_PAGE]);
  assert.equal(res.ok, false);
  assert.equal((res as { pasteToken?: boolean }).pasteToken, true);
  assert.match(GITHUB_TOKEN_PAGE, /scopes=repo,workflow/);

  hub.githubLogin = async (t) => (t === 'ghp_friendsfriendsfriends123' ? { ok: true, login: 'friend' } : { ok: false, error: 'GitHub did not accept that token.' });
  const connected: string[] = [];
  hub.connectServer = async (srv) => { connected.push(`${srv.id}:${srv.enabled}`); return { ok: true, toolCount: 80 }; };
  const wrong = await hub.setServerToken('github', 'ghp_wrongwrongwrongwrong1');
  assert.equal(wrong.ok, false);
  assert.equal(hub.getSnapshot().servers.find((s) => s.id === 'github')?.signIn, null, 'a refused token is not saved');
  const good = await hub.setServerToken('github', '  Bearer ghp_friendsfriendsfriends123 ');
  assert.equal(good.ok, true);
  assert.equal(hub.getSnapshot().servers.find((s) => s.id === 'github')?.signIn, 'token');
  assert.equal(hub.httpCredentials(GITHUB_MCP_URL, {}).headers.Authorization, 'Bearer ghp_friendsfriendsfriends123');
  // It was off: a sign-in turns it on and connects it
  assert.equal(hub.getSnapshot().servers.find((s) => s.id === 'github')?.enabled, true);
  assert.deepEqual(connected, ['github:true']);

  // githubLoginOf itself, with GitHub's answers faked
  const answer = (status: number, body: unknown) => (async () => new Response(JSON.stringify(body), { status })) as unknown as typeof fetch;
  assert.deepEqual(await githubLoginOf('ghp_aaaaaaaaaaaaaaaaaaaaaa', answer(200, { login: 'friend' })), { ok: true, login: 'friend' });
  assert.match((await githubLoginOf('ghp_aaaaaaaaaaaaaaaaaaaaaa', answer(401, {})) as { error: string }).error, /did not accept/);
  assert.match((await githubLoginOf('nope', answer(200, {})) as { error: string }).error, /not a GitHub token/);
  await hub.shutdown();
});

test('GitHub one-click sign-in: a code, GitHub opens, Nimbus waits for Authorize and keeps the token', async () => {
  const { githubDeviceSignIn } = await import('../backend/github-token.ts');
  const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200 });
  const polls = ['authorization_pending', 'slow_down', 'authorization_pending'];
  const asked: string[] = [];
  const doFetch = (async (url: string, init: RequestInit) => {
    asked.push(`${url} ${String(init.body)}`);
    if (url.endsWith('/login/device/code')) return json({ device_code: 'dev123', user_code: 'ABCD-1234', verification_uri: 'https://github.com/login/device', interval: 5, expires_in: 900 });
    const next = polls.shift();
    return json(next ? { error: next } : { access_token: 'gho_signedin' });
  }) as unknown as typeof fetch;
  const waits: number[] = [];
  const opened: string[] = [];
  let shown = '';
  const res = await githubDeviceSignIn({ clientId: 'Iv1.test', doFetch, sleep: async (ms) => { waits.push(ms); }, openBrowser: (u) => { opened.push(u.toString()); }, onCode: (c) => { shown = c; } });
  assert.deepEqual(res, { ok: true, token: 'gho_signedin' });
  assert.equal(shown, 'ABCD-1234');
  assert.deepEqual(opened, ['https://github.com/login/device']);
  assert.deepEqual(waits, [5000, 5000, 10000, 10000], 'slow_down adds 5 seconds');
  assert.match(asked[0], /client_id=Iv1\.test&scope=repo\+workflow/);

  const denied = await githubDeviceSignIn({ clientId: 'x', sleep: async () => {}, openBrowser: () => {}, doFetch: (async (url: string) => json(url.endsWith('/code') ? { device_code: 'd', user_code: 'U', interval: 5 } : { error: 'access_denied' })) as unknown as typeof fetch });
  assert.deepEqual(denied, { ok: false, error: 'GitHub sign-in was cancelled.' });
  const offline = await githubDeviceSignIn({ clientId: 'x', openBrowser: () => {}, doFetch: (async () => { throw new TypeError('fetch failed'); }) as unknown as typeof fetch });
  assert.match((offline as { error: string }).error, /could not be reached/);
});

test('hub: with Nimbus\'s GitHub app, Sign in signs in in one go and keeps the token for that account', async () => {
  const { GITHUB_MCP_URL } = await import('../backend/github-token.ts');
  const dir = await tempDir('nimbus-hub-gh1-');
  const hub = new McpHub(fakeStore(dir, [httpServer('github', GITHUB_MCP_URL, { enabled: false })]));
  try {
    assert.equal(hub.githubClientId(), 'Ov23liUOrA3CSvG5dtrV', 'Nimbus ships with its GitHub app');
    const codes: string[] = [];
    hub.on('deviceCode', (info: { code: string }) => codes.push(info.code));
    hub.githubDevice = async (opts) => { opts.onCode?.('WXYZ-0001', 'https://github.com/login/device'); return { ok: true, token: 'gho_friend' }; };
    hub.githubLogin = async () => ({ ok: true, login: 'friend' });
    hub.connectServer = async () => ({ ok: true, toolCount: 80 });
    const res = await hub.signInServer('github', () => {});
    assert.deepEqual(res, { ok: true });
    assert.deepEqual(codes, ['WXYZ-0001']);
    assert.equal(hub.httpCredentials(GITHUB_MCP_URL, {}).headers.Authorization, 'Bearer gho_friend');
  } finally {
    await hub.shutdown();
  }
});

// ---------- Figma: its online server refuses apps not on Figma's list ----------

test('a server that refuses to register Nimbus says so in words, and offers a token', async () => {
  const remote = await startProtectedServer({ refuseRegistration: true });
  const dir = await tempDir('nimbus-hub-refused-');
  const hub = new McpHub(fakeStore(dir, [httpServer('Linear', remote.url)]));
  try {
    let opened = 0;
    const res = await hub.signInServer('Linear', () => { opened += 1; });
    assert.equal(res.ok, false);
    assert.equal(opened, 0);
    assert.equal((res as { pasteToken?: boolean }).pasteToken, true);
    assert.doesNotMatch((res as { error: string }).error, /SyntaxError|Raw body|JSON/);
    assert.match((res as { error: string }).error, /^Linear only lets apps on its own list sign in/);
  } finally {
    await hub.shutdown();
    await remote.close();
  }
});

test("Figma: a refused sign-in opens Figma's token page, and a checked token connects Nimbus's own Figma server", async () => {
  const remote = await startProtectedServer({ refuseRegistration: true });
  const dir = await tempDir('nimbus-hub-figma-');
  const store = fakeStore(dir, [httpServer('figma', remote.url)]);
  const hub = new McpHub(store);
  hub.isFigma = (url) => url === remote.url;
  hub.figmaDesktop = async () => false;
  hub.figmaLogin = async (token) => (token === 'figd_good' ? { ok: true, handle: 'Ada' } : { ok: false, error: 'Figma did not accept that token.' });
  try {
    const opened: string[] = [];
    const res = await hub.signInServer('figma', (url) => { opened.push(String(url)); });
    assert.deepEqual(opened, ['https://www.figma.com/settings']);
    assert.equal(res.ok, false);
    assert.equal((res as { pasteToken?: boolean }).pasteToken, true);
    assert.match((res as { error: string }).error, /personal token/);

    const wrong = await hub.setServerToken('figma', 'figd_bad');
    assert.deepEqual(wrong, { ok: false, error: 'Figma did not accept that token.' });
    assert.equal(hub.vault.get(remote.url)?.bearer, undefined, 'a wrong token is never saved');

    const good = await hub.setServerToken('figma', 'Bearer figd_good');
    assert.equal(good.ok, true, (good as { error?: string }).error);
    const snap = hub.getSnapshot().servers[0];
    assert.equal(snap.status, 'connected');
    assert.equal(snap.signIn, 'token');
    assert.deepEqual(snap.tools.map((t) => t.name).sort(), ['get_comments', 'get_file', 'get_images', 'get_nodes', 'get_versions', 'list_files', 'list_projects', 'post_comment', 'whoami']);
    assert.equal(JSON.stringify(store.getState().mcpServers).includes('figd_good'), false, 'the token stays out of the server list');
  } finally {
    await hub.shutdown();
    await remote.close();
  }
});

test("Figma: with the Figma app's desktop server on, Sign in goes there and opens no browser", async () => {
  let hits = 0;
  const desktop = http.createServer((_req, res) => { hits += 1; res.writeHead(404).end(); });
  await new Promise<void>((r) => desktop.listen(0, '127.0.0.1', () => r()));
  const dir = await tempDir('nimbus-hub-figma-desktop-');
  const hub = new McpHub(fakeStore(dir, [httpServer('figma', 'https://mcp.figma.com/mcp')]));
  hub.figmaDesktop = async () => true;
  hub.figmaDesktopUrl = `http://127.0.0.1:${(desktop.address() as AddressInfo).port}/mcp`;
  const realSignIn = hub.isFigma;
  hub.isFigma = (url) => realSignIn(url);
  try {
    await hub.connectServer(httpServer('figma', 'https://mcp.figma.com/mcp'));
    assert.ok(hits > 0, 'connected to the desktop server, not mcp.figma.com');
  } finally {
    await hub.shutdown();
    await new Promise<void>((r) => { desktop.closeAllConnections(); desktop.close(() => r()); });
  }
});

/** One server and a hub that knows it, cleaned up afterwards. */
async function withServer(name: string, opts: Parameters<typeof startProtectedServer>[0], run: (hub: McpHub, remote: Awaited<ReturnType<typeof startProtectedServer>>) => Promise<void>) {
  const remote = await startProtectedServer(opts);
  const hub = new McpHub(fakeStore(await tempDir('nimbus-hub-new-user-'), [httpServer(name, remote.url)]));
  try {
    await run(hub, remote);
  } finally {
    await hub.shutdown();
    await remote.close();
  }
}

test('sign-in: an app that takes no new apps says so in words and asks for a key', () =>
  withServer('MongoDB', { noRegistration: true }, async (hub) => {
    const res = (await hub.signInServer('MongoDB', () => assert.fail('no page should open'))) as { ok: boolean; error?: string; pasteToken?: boolean };
    assert.equal(res.ok, false);
    assert.equal(res.pasteToken, true);
    assert.match(res.error!, /^MongoDB doesn't offer browser sign-in to apps like Nimbus yet/);
  }));

test('sign-in: an app that wants a client secret gets one, and the permissions it names are asked for', () =>
  withServer('Harness', { authMethods: ['client_secret_post'], scope: 'read write' }, async (hub, remote) => {
    assert.deepEqual(await hub.signInServer('Harness', fakeBrowser), { ok: true });
    assert.equal(remote.seen.registered[0].token_endpoint_auth_method, 'client_secret_post');
    assert.equal(remote.seen.secret, 'shh');
    assert.equal(remote.seen.scope, 'read write');
  }));

test('sign-in: an app that refuses 127.0.0.1 is asked again with localhost', () =>
  withServer('Strict', { localhostOnly: true }, async (hub, remote) => {
    assert.deepEqual(await hub.signInServer('Strict', fakeBrowser), { ok: true });
    assert.equal(remote.seen.registered.length, 2);
  }));

test('sign-in: can be cancelled, and pressing it again starts over', () =>
  withServer('Linear', {}, async (hub) => {
    let opened!: () => void;
    const open = new Promise<void>((r) => { opened = r; });
    const first = hub.signInServer('Linear', () => opened());
    await open;
    hub.cancelSignIn('Linear');
    assert.deepEqual(await first, { ok: false, error: 'Sign-in was cancelled.' });
    assert.deepEqual(await hub.signInServer('Linear', fakeBrowser), { ok: true });
  }));

test('sign-in: signing in replaces an old pasted token, and trouble is written down without secrets', () =>
  withServer('Linear', {}, async (hub, remote) => {
    const lines: string[] = [];
    hub.log = (level, msg, data) => lines.push(JSON.stringify({ level, msg, ...data }));
    hub.vault.setBearer(remote.url, 'old-secret-token');
    await hub.connectServer(httpServer('Linear', remote.url));
    assert.deepEqual(hub.waitingApps(), ['Linear']);
    assert.deepEqual(await hub.signInServer('Linear', fakeBrowser), { ok: true });
    assert.equal(hub.getSnapshot().servers[0].status, 'connected');
    assert.deepEqual(hub.waitingApps(), []);
    assert.match(lines.join('\n'), /connector did not connect[\s\S]*connector signed in/);
    assert.doesNotMatch(lines.join('\n'), /old-secret-token|at_/);
  }));

test('bridgeTools: a plugin server only Nimbus can start is offered to the bots', async () => {
  const s = { ...httpServer('agy-science-viewer', ''), transport: 'stdio' } as McpServerConfig;
  const hub = new McpHub(fakeStore(await tempDir('nimbus-bridge-own-'), [s]));
  const tools = [{ name: 'view', description: 'View', inputSchema: { type: 'object' as const }, serverId: s.id, serverName: s.id, fullName: 'x__view', risk: 'safe' as const }];
  hub.connections.set(s.id, { client: null, transport: null, status: 'connected', tools });
  assert.equal(hub.bridgeTools().length, 0, 'the engine runs its own copy');
  hub.connections.set(s.id, { client: null, transport: null, status: 'connected', tools, ownRuntime: true });
  assert.equal(hub.bridgeTools().length, 1);
});
