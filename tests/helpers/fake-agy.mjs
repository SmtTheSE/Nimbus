// A stand-in for Antigravity's headless engine (`agy acp`) in tests: the Agent Client Protocol over
// stdin/stdout, transcripts written where the real engine writes them, and a tiny language server for
// account reads. Driven by the prompt text instead of a model:
//   "RUN <command>"  asks permission to run <command>, then reports whether it ran
//   "SLOW ..."       takes 400 ms before replying
//   "CRASH ..."      does one step, then the whole engine goes away in the middle of the job
//   anything else    replies "echo: <text>"
// No network, no model, no plan quota.
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import crypto from 'node:crypto';

const home = process.env.FAKE_AGY_HOME;
const MODELS = ['gemini-4-hydrogen-low', 'gemini-4-hydrogen-medium', 'gemini-4-neon-high'];
const sessions = new Map(); // id -> { step, model, mode, cancelled }
const waiting = new Map(); // our request id -> resolve
let nextId = 0;
// The sign-in kept on the computer: read once, when the engine starts
const kept = path.join(home, 'account');
const atStart = fs.existsSync(kept) ? fs.readFileSync(kept, 'utf8') : 'fake@example.com';
const account = () => atStart;
const out = path.join(home, 'signed-out'); // a sign-out lasts through a restart
let signedOut = Boolean(process.env.FAKE_AGY_SIGNED_OUT) || fs.existsSync(out);

const send = (m) => process.stdout.write(JSON.stringify({ jsonrpc: '2.0', ...m }) + '\n');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const transcript = (id) => path.join(home, 'brain', id, '.system_generated', 'logs', 'transcript.jsonl');
const append = (s, entry) => fs.appendFileSync(transcript(s.id), JSON.stringify({ step_index: s.step++, created_at: new Date().toISOString(), status: 'DONE', ...entry }) + '\n');
const ask = (params) => new Promise((resolve) => {
  const id = `perm-${++nextId}`;
  waiting.set(id, resolve);
  send({ id, method: 'session/request_permission', params });
});

const TOKEN = process.env.FAKE_AGY_TOKEN || '';
// The engine's language server, for GetUserStatus; its port goes in the log, as the real one's does
const ls = http.createServer((req, res) => {
  res.setHeader('Content-Type', 'application/json');
  // Engines from 1.6.1 on answer only programs that send the token from their discovery file
  if (TOKEN && req.headers['x-codeium-csrf-token'] !== TOKEN) {
    res.statusCode = 401;
    return res.end(JSON.stringify({ code: 'unauthenticated', message: 'unauthenticated: missing CSRF token' }));
  }
  if (signedOut) {
    res.statusCode = 401;
    return res.end(JSON.stringify({ code: 'unauthenticated', message: 'You are not logged into Antigravity.' }));
  }
  res.end(JSON.stringify(req.url.endsWith('/GetUserStatus') ? { userStatus: { name: 'Fake User', email: account(), planStatus: { planInfo: { planName: 'Pro' } } } } : {}));
});
ls.listen(0, '127.0.0.1', () => {
  if (TOKEN && !process.env.FAKE_AGY_HIDE_TOKEN) {
    fs.mkdirSync(path.join(home, 'daemon'), { recursive: true });
    fs.writeFileSync(path.join(home, 'daemon', `cli_${ls.address().port}.json`), JSON.stringify({ pid: process.pid, httpPort: ls.address().port, csrfToken: TOKEN }));
  }
  fs.mkdirSync(path.join(home, 'log'), { recursive: true });
  fs.writeFileSync(path.join(home, 'log', `acp-server-20260101_000000-${process.pid}.log`), `I0101 server.go:1427] Language server listening on random port at ${ls.address().port} for HTTP\n`);
});

async function prompt(s, text) {
  s.cancelled = false;
  append(s, { source: 'USER_EXPLICIT', type: 'USER_INPUT', content: text });
  const run = /^RUN (.+)$/m.exec(text);
  if (run) {
    const command = run[1].trim();
    append(s, { source: 'MODEL', type: 'PLANNER_RESPONSE', content: '', model: s.model, tool_calls: [{ name: 'run_command', args: { CommandLine: command } }] });
    const answer = await ask({
      sessionId: s.id,
      toolCall: { toolCallId: `call_${s.step}`, name: 'run_command', args: { CommandLine: command }, rawInput: { CommandLine: command }, title: command, kind: 'execute', status: 'pending' },
      options: [{ optionId: 'allow', name: 'Allow', kind: 'allow_once' }, { optionId: 'deny', name: 'Deny', kind: 'reject_once' }],
    });
    if (s.cancelled || answer?.outcome?.outcome === 'cancelled') return 'cancelled';
    const allowed = answer?.outcome?.optionId === 'allow';
    append(s, { source: 'MODEL', type: 'RUN_COMMAND', content: allowed ? `ran ${command}` : 'denied by the user', status: allowed ? 'DONE' : 'ERROR' });
    append(s, { source: 'MODEL', type: 'PLANNER_RESPONSE', content: allowed ? `Done: ran ${command}` : 'I did not run it.', model: s.model, input_tokens: 10, output_tokens: 5 });
    return 'end_turn';
  }
  if (/^CRASH/m.test(text) && !/cut off in the middle/.test(text)) {
    append(s, { source: 'MODEL', type: 'PLANNER_RESPONSE', content: '', model: s.model, tool_calls: [{ name: 'view_file', args: { AbsolutePath: '/tmp/a.txt' } }] });
    await sleep(80);
    process.exit(1);
  }
  if (text.startsWith('SLOW')) await sleep(400);
  if (s.cancelled) return 'cancelled';
  append(s, { source: 'MODEL', type: 'PLANNER_RESPONSE', content: `echo: ${text.slice(0, 200)}`, model: s.model, input_tokens: 10, output_tokens: 5 });
  return 'end_turn';
}

let buf = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', (d) => {
  buf += d;
  let i;
  while ((i = buf.indexOf('\n')) >= 0) {
    const line = buf.slice(0, i);
    buf = buf.slice(i + 1);
    if (line.trim()) void handle(JSON.parse(line));
  }
});
process.stdin.on('end', () => process.exit(0));

async function handle(m) {
  if (m.method === undefined) {
    const resolve = waiting.get(m.id);
    waiting.delete(m.id);
    resolve?.(m.result);
    return;
  }
  const p = m.params || {};
  const ok = (result) => send({ id: m.id, result });
  const fail = (message) => send({ id: m.id, error: { code: -32000, message } });
  switch (m.method) {
    case 'initialize':
      return ok({ protocolVersion: 1, agentCapabilities: { loadSession: true }, agentInfo: { name: 'Fake ACP', version: '9.9.9' } });
    case 'session/new': {
      if (signedOut) return fail('You are not logged into Antigravity.');
      const id = crypto.randomUUID();
      fs.mkdirSync(path.dirname(transcript(id)), { recursive: true });
      fs.writeFileSync(transcript(id), '');
      sessions.set(id, { id, step: 0, model: 'gemini-4-hydrogen-medium', mode: 'default' });
      return ok({ sessionId: id, models: { availableModels: MODELS.map((modelId) => ({ modelId, name: modelId })) } });
    }
    case 'logout':
      signedOut = true;
      fs.writeFileSync(out, '');
      return ok({});
    case 'authenticate':
      if (process.env.FAKE_AGY_CANCEL) return fail('sign-in cancelled');
      if (process.env.FAKE_AGY_NEXT) fs.writeFileSync(kept, process.env.FAKE_AGY_NEXT);
      fs.rmSync(out, { force: true });
      signedOut = false; // the user signed in in the browser
      return ok({});
    case 'session/load': {
      if (!fs.existsSync(transcript(p.sessionId))) return fail('no such session');
      const step = fs.readFileSync(transcript(p.sessionId), 'utf8').split('\n').filter(Boolean).length;
      sessions.set(p.sessionId, { id: p.sessionId, step, model: 'gemini-4-hydrogen-medium', mode: 'default' });
      return ok({ models: { availableModels: MODELS.map((modelId) => ({ modelId, name: modelId })) } });
    }
    case 'session/set_mode':
      sessions.get(p.sessionId).mode = p.modeId;
      return ok({});
    case 'session/set_model':
      if (!MODELS.includes(p.modelId)) return fail('unknown model');
      sessions.get(p.sessionId).model = p.modelId;
      return ok({});
    case 'session/prompt': {
      const s = sessions.get(p.sessionId);
      if (!s) return fail('no such session');
      const text = (p.prompt || []).map((b) => b.text || '').join('');
      return ok({ stopReason: await prompt(s, text) });
    }
    case 'session/cancel': {
      const s = sessions.get(p.sessionId);
      if (s) s.cancelled = true;
      return;
    }
    default:
      return fail(`unknown method ${m.method}`);
  }
}
