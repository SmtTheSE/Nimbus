import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { NimbusGatewayServer, GATEWAY_TOKEN_FILE } from '../backend/gateway-server.ts';
import type { GatewayOrchestrator, GatewayRunResult } from '../backend/gateway-server.ts';
import type { McpHub } from '../backend/mcp-hub.ts';
import type { RoutineScheduler } from '../backend/routines.ts';
import type { NimbusStore } from '../backend/store.ts';

/** A fake backend: records the prompts the gateway asks to run, without Antigravity or plan tokens. */
class FakeOrchestrator extends EventEmitter {
  prompts: string[] = [];
  activeRuns = new Map<string, unknown>([['t9', {}]]);
  agBot = { skills: { list: async () => [] } };
  noted: unknown[] = [];
  followThrough = {
    fromTool: (f: { when: string }) => (this.noted.push(f), f.when === 'whenever' ? { ok: false, text: 'That time could not be read.' } : { ok: true, text: 'Noted.' }),
  };
  getMascotState() {
    return { mood: 'idle' };
  }
  async getAntigravityBotStatus() {
    return { connected: true };
  }
  async resetAntigravityThread() {
    return { ok: true };
  }
  async getAntigravityApprovalRules() {
    return { allow: [], ask: [], deny: [] };
  }
  async runPrompt({ prompt }: { prompt: string }): Promise<GatewayRunResult> {
    this.prompts.push(prompt);
    return { ok: true, threadId: 't1', assistantMsg: { content: `ran: ${prompt}` } };
  }
}

const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nimbus-gateway-test-'));
const orchestrator = new FakeOrchestrator();
const mcpHub = Object.assign(new EventEmitter(), { getSnapshot: () => ({ totalTools: 0, servers: [] }) });
const store = { getState: () => ({ projects: [{ id: 'p1', name: 'Private bot' }], threads: [{ id: 't9', projectId: 'p2' }], activeProjectId: 'p1' }) };
const reminders: unknown[] = [];
const routines = {
  list: () => [],
  runNow: async () => ({ ok: true }),
  reminderFromTool: (r: { when: string }) => (reminders.push(r), r.when === 'whenever' ? { ok: false, text: 'Could not read "whenever" as a moment.' } : { ok: true, text: 'OK, I\'ll remind you in 5 minutes (16:05): business meeting.' }),
};
const gateway = new NimbusGatewayServer({
  store: store as unknown as NimbusStore,
  mcpHub: mcpHub as unknown as McpHub,
  orchestrator: orchestrator as unknown as GatewayOrchestrator,
  routines: routines as unknown as RoutineScheduler,
  preferredPort: 0,
  dataDir,
});
let port = 0;
let token = '';

before(async () => {
  port = (await gateway.start()).port!;
  token = fs.readFileSync(path.join(dataDir, GATEWAY_TOKEN_FILE), 'utf8').trim();
});

after(async () => {
  await gateway.stop();
  fs.rmSync(dataDir, { recursive: true, force: true });
});

interface Reply {
  status: number;
  headers: http.IncomingHttpHeaders;
  body: any;
}

/** Raw http.request, so the test can send any Host header (fetch does not allow setting it). */
function call(method: string, pathname: string, { headers = {}, body }: { headers?: Record<string, string>; body?: string } = {}): Promise<Reply> {
  return new Promise((resolve, reject) => {
    const req = http.request(
      { host: '127.0.0.1', port, method, path: pathname, headers: { Host: `127.0.0.1:${port}`, ...headers } },
      (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (c: Buffer) => chunks.push(c));
        res.on('end', () => {
          const text = Buffer.concat(chunks).toString('utf8');
          resolve({ status: res.statusCode!, headers: res.headers, body: text ? JSON.parse(text) : null });
        });
      }
    );
    req.on('error', reject);
    if (body !== undefined) req.write(body);
    req.end();
  });
}

const json = { 'Content-Type': 'application/json' };
const runBody = JSON.stringify({ prompt: 'system status' });

test('token file is created with mode 0600 and holds a 256-bit token', { skip: process.platform === 'win32' }, () => {
  const mode = fs.statSync(path.join(dataDir, GATEWAY_TOKEN_FILE)).mode & 0o777;
  assert.equal(mode, 0o600);
  assert.match(token, /^[a-f0-9]{64}$/);
  assert.equal(gateway.getToken(), token);
  assert.equal(gateway.getInfo().tokenFile, path.join(dataDir, GATEWAY_TOKEN_FILE));
  assert.ok(!JSON.stringify(gateway.getInfo()).includes(token), 'getInfo must not expose the token');
});

test('a restarted gateway on the same data dir reuses the token', () => {
  const again = new NimbusGatewayServer({
    store: store as unknown as NimbusStore,
    mcpHub: mcpHub as unknown as McpHub,
    orchestrator: orchestrator as unknown as GatewayOrchestrator,
    routines: routines as unknown as RoutineScheduler,
    dataDir,
  });
  assert.equal(again.getToken(), token);
});

test('health is open without a token and reveals nothing private', async () => {
  const res = await call('GET', '/api/health');
  assert.equal(res.status, 200);
  assert.deepEqual(res.body, { ok: true, service: 'nimbus-gateway' });
  assert.equal(res.headers['access-control-allow-origin'], undefined);
});

test('no token → 401 on state-changing and private routes', async () => {
  const before = orchestrator.prompts.length;
  for (const [method, p] of [
    ['POST', '/api/run'],
    ['POST', '/api/antigravity/reset'],
    ['POST', '/api/routines/r1/run'],
    ['GET', '/api/bots'],
    ['GET', '/api/events'],
    ['GET', '/api/antigravity/approval-rules'],
    ['DELETE', '/api/anything'],
  ]) {
    const res = await call(method, p, { headers: json, body: method === 'POST' ? runBody : undefined });
    assert.equal(res.status, 401, `${method} ${p}`);
    assert.match(String(res.headers['www-authenticate']), /^Bearer/);
  }
  assert.equal(orchestrator.prompts.length, before, 'no prompt may run without the token');
});

test('wrong or malformed token → 401', async () => {
  const wrong: Record<string, string>[] = [
    { Authorization: `Bearer ${'0'.repeat(64)}` },
    { Authorization: `Bearer ${token.slice(0, 32)}` },
    { Authorization: `Basic ${token}` },
    { 'X-Nimbus-Token': `${token}x` },
  ];
  for (const headers of wrong) {
    const res = await call('POST', '/api/run', { headers: { ...json, ...headers }, body: runBody });
    assert.equal(res.status, 401, JSON.stringify(headers));
  }
});

test('bad Host (DNS rebinding) → 403, even with a valid token', async () => {
  for (const host of ['evil.example:' + port, `127.0.0.1:${port + 1}`, '127.0.0.1', `localhost.evil.example:${port}`, `[::1]:${port}`]) {
    const res = await call('POST', '/api/run', { headers: { ...json, Host: host, Authorization: `Bearer ${token}` }, body: runBody });
    assert.equal(res.status, 403, `Host "${host}"`);
  }
  const health = await call('GET', '/api/health', { headers: { Host: `rebind.example:${port}` } });
  assert.equal(health.status, 403);
  // HTTP/1.0 without a Host header at all
  const raw = await new Promise<string>((resolve, reject) => {
    const sock = net.connect(port, '127.0.0.1', () => sock.end(`GET /api/bots HTTP/1.0\r\nAuthorization: Bearer ${token}\r\n\r\n`));
    let out = '';
    sock.on('data', (c) => (out += c));
    sock.on('end', () => resolve(out));
    sock.on('error', reject);
  });
  assert.match(raw, /^HTTP\/1\.[01] 403/);
});

test('foreign browser Origin → 403, even with a valid token', async () => {
  for (const origin of ['https://evil.example', 'null', `http://127.0.0.1:${port + 1}`]) {
    const res = await call('POST', '/api/run', { headers: { ...json, Origin: origin, Authorization: `Bearer ${token}` }, body: runBody });
    assert.equal(res.status, 403, `Origin "${origin}"`);
  }
  const own = await call('GET', '/api/bots', { headers: { Origin: `http://localhost:${port}`, Host: `localhost:${port}`, Authorization: `Bearer ${token}` } });
  assert.equal(own.status, 200);
});

test('wrong content type → 415 (the simple requests a web page can send)', async () => {
  const before = orchestrator.prompts.length;
  for (const type of ['text/plain', 'application/x-www-form-urlencoded', 'multipart/form-data; boundary=x', undefined]) {
    const headers: Record<string, string> = { Authorization: `Bearer ${token}` };
    if (type) headers['Content-Type'] = type;
    const res = await call('POST', '/api/run', { headers, body: runBody });
    assert.equal(res.status, 415, `Content-Type ${type}`);
  }
  // A body on a route that reads none is refused too
  const routine = await call('POST', '/api/routines/r1/run', { headers: { 'Content-Type': 'text/plain', Authorization: `Bearer ${token}` }, body: 'x' });
  assert.equal(routine.status, 415);
  assert.equal(orchestrator.prompts.length, before);
});

test('valid token → the prompt runs (Bearer and X-Nimbus-Token)', async () => {
  const bearer = await call('POST', '/api/run', { headers: { ...json, Authorization: `Bearer ${token}` }, body: runBody });
  assert.equal(bearer.status, 200);
  assert.equal(bearer.body.ok, true);
  assert.equal(bearer.body.reply, 'ran: system status');

  const custom = await call('POST', '/api/run', {
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'X-Nimbus-Token': token, Host: `localhost:${port}` },
    body: JSON.stringify({ prompt: 'second' }),
  });
  assert.equal(custom.status, 200);
  assert.deepEqual(orchestrator.prompts.slice(-2), ['system status', 'second']);

  const bots = await call('GET', '/api/bots', { headers: { Authorization: `Bearer ${token}` } });
  assert.equal(bots.status, 200);
  assert.equal(bots.body.bots[0].name, 'Private bot');
});

test('invalid JSON → 400, not 500', async () => {
  const res = await call('POST', '/api/run', { headers: { ...json, Authorization: `Bearer ${token}` }, body: '{not json' });
  assert.equal(res.status, 400);
  const arr = await call('POST', '/api/run', { headers: { ...json, Authorization: `Bearer ${token}` }, body: '["x"]' });
  assert.equal(arr.status, 400);
});

test('the bot\'s reminder tool sets a reminder in the chat the bot is answering', async () => {
  const auth = { authorization: `Bearer ${token}`, 'content-type': 'application/json' };
  const ok = await call('POST', '/api/reminders', { headers: auth, body: JSON.stringify({ when: 'in 5 minutes', text: 'Business meeting' }) });
  assert.equal(ok.status, 200);
  assert.deepEqual(ok.body, { ok: true, text: "OK, I'll remind you in 5 minutes (16:05): business meeting." });
  assert.deepEqual(reminders.at(-1), { when: 'in 5 minutes', text: 'Business meeting', projectId: 'p2', threadId: 't9' });
  const bad = await call('POST', '/api/reminders', { headers: auth, body: JSON.stringify({ when: 'whenever', text: 'x' }) });
  assert.equal(bad.status, 400);
  assert.equal(bad.body.error, 'Could not read "whenever" as a moment.');
  assert.equal((await call('POST', '/api/reminders', { headers: { 'content-type': 'application/json' }, body: '{}' })).status, 401);
});

test('the bot\'s follow-up tool notes what to ask about, in the chat it is answering', async () => {
  const auth = { authorization: `Bearer ${token}`, 'content-type': 'application/json' };
  const ok = await call('POST', '/api/follow-ups', { headers: auth, body: JSON.stringify({ about: 'the interview', ask: 'How did it go?', when: 'friday at 3pm' }) });
  assert.equal(ok.status, 200);
  assert.deepEqual(orchestrator.noted.at(-1), { about: 'the interview', ask: 'How did it go?', when: 'friday at 3pm', projectId: 'p2', threadId: 't9' });
  assert.equal((await call('POST', '/api/follow-ups', { headers: auth, body: JSON.stringify({ about: 'x', ask: 'y', when: 'whenever' }) })).status, 400);
  assert.equal((await call('POST', '/api/follow-ups', { headers: { 'content-type': 'application/json' }, body: '{}' })).status, 401);
});

test('the bot\'s list tool reads and changes the user\'s lists', async () => {
  const auth = { authorization: `Bearer ${token}`, 'content-type': 'application/json' };
  const add = await call('POST', '/api/lists', { headers: auth, body: JSON.stringify({ action: 'add', list: 'shopping', items: ['milk', 'eggs'] }) });
  assert.equal(add.status, 200);
  assert.equal(add.body.text, 'Added milk and eggs to your shopping list. 2 items now.');
  const show = await call('POST', '/api/lists', { headers: auth, body: JSON.stringify({ action: 'show', list: 'shopping' }) });
  assert.equal(show.body.text, 'Shopping list (2):\n1. milk\n2. eggs');
  assert.equal((await call('POST', '/api/lists', { headers: auth, body: JSON.stringify({ action: 'nope', list: 'x' }) })).status, 400);
  assert.equal((await call('POST', '/api/lists', { headers: { 'content-type': 'application/json' }, body: '{}' })).status, 401);
});
