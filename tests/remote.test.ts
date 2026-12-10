import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { FailureLimiter, fitTelegram, isTelegramToken, pairingCode, parseRemoteCommand, parseRemoteRequest, progressText, sameSecret, telegramPages } from '../shared/remote.ts';
import { RemoteCore } from '../backend/remote/core.ts';
import { RemoteConfigFile } from '../backend/remote/config.ts';
import { TelegramRemote, scrub } from '../backend/remote/telegram.ts';
import { WifiRemote } from '../backend/remote/wifi.ts';
import { checkSafeSvg, parseFaces, toStaticSvg } from '../shared/mascot-svg.ts';
import { pathsInReply, phoneReplyText, safeFileName, whyNotSendable } from '../shared/remote-files.ts';
import { saveUnique } from '../backend/remote/telegram.ts';
import { parseTaskRequest, readTime, taskLines } from '../shared/remote-tasks.ts';

const TOKEN = '123456789:AAEhBP0av28fIsFakeTokenForTests_abcdef';

function app(home?: string, screenshot?: () => Promise<Buffer | null>) {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nimbus-remote-'));
  const threads: { id: string; projectId: string; messages: { role: string; content: string }[] }[] = [];
  const runs: { prompt: string; projectId?: string; threadId?: string; source: string }[] = [];
  const resolved: [string, string][] = [];
  const pending: { id: string; toolName: string; serverId: string; createdAt: string }[] = [];
  let held: { description: string } | null = null;
  const orchestrator = Object.assign(new EventEmitter(), {
    activeRuns: new Map<string, unknown>(),
    /** Set to make the next run finish in the background, as an Antigravity job does. */
    background: false,
    async runPrompt(input: { prompt: string; projectId?: string; threadId?: string; source: string }) {
      runs.push(input);
      if (orchestrator.background) {
        orchestrator.background = false;
        return { ok: true, threadId: input.threadId, pending: true };
      }
      let t = threads.find((x) => x.id === input.threadId);
      if (!t) threads.push((t = { id: `t${threads.length + 1}`, projectId: input.projectId!, messages: [] }));
      const reply = `Done: ${input.prompt}`;
      t.messages.push({ role: 'user', content: input.prompt }, { role: 'assistant', content: reply });
      return { ok: true, threadId: t.id, assistantMsg: { content: reply } };
    },
    cancelActiveRun: (id?: string) => ({ stopped: Boolean(id && orchestrator.activeRuns.delete(id)), message: 'Stopped.' }),
    agBot: { getSession: () => (held ? { pendingApproval: held } : null) },
  });
  const mcpHub = Object.assign(new EventEmitter(), {
    getSnapshot: () => ({ pendingApprovals: pending }),
    resolveApproval: (id: string, d: 'allow' | 'deny') => (resolved.push([id, d]), true),
  });
  const store = {
    dataDir,
    getState: () => ({ projects: [{ id: 'p1', name: 'Inbox', emoji: 'I' }, { id: 'p2', name: 'Research' }], threads, activeProjectId: 'p1' }),
    createThread: (projectId: string) => {
      const t = { id: `t${threads.length + 1}`, projectId, messages: [] };
      threads.push(t);
      return t;
    },
  };
  // Nimbus routines, as far as the phone uses them: a run writes its reply in the routine's chat
  const routineList: { id: string; name: string; prompt: string; projectId: string; schedule: never; enabled: boolean; threadId?: string | null }[] = [];
  const routines = Object.assign(new EventEmitter(), {
    list: () => routineList,
    create: (input: { name: string; prompt: string; projectId: string; schedule: never; enabled: boolean }) => {
      const r = { id: `rtn_${routineList.length + 1}`, threadId: null as string | null, ...input };
      routineList.push(r);
      return r;
    },
    update: (id: string, patch: { enabled: boolean }) => Object.assign(routineList.find((r) => r.id === id)!, patch),
    async runNow(id: string, _source?: string, status = 'succeeded', reply = '') {
      const r = routineList.find((x) => x.id === id)!;
      r.threadId ||= `rt_${id}`;
      if (!threads.find((t) => t.id === r.threadId)) threads.push({ id: r.threadId, projectId: r.projectId, messages: [] });
      threads.find((t) => t.id === r.threadId)!.messages.push({ role: 'assistant', content: reply || `Result of ${r.prompt}` });
      routines.emit('run', { routine: r, run: { status, threadId: r.threadId, reason: status === 'failed' ? 'Antigravity is signed out' : '' } });
    },
  });
  const core = new RemoteCore({ store, orchestrator, mcpHub, home, screenshot, routines } as never);
  return { dataDir, core, routines, routineList, config: new RemoteConfigFile(dataDir), runs, resolved, pending, orchestrator, threads, hold: (h: typeof held) => (held = h) };
}

test('a phone message becomes one checked action, or a plain refusal', () => {
  assert.deepEqual(parseRemoteCommand('summarise my inbox'), { kind: 'send', text: 'summarise my inbox' });
  assert.deepEqual(parseRemoteCommand('/use  Research '), { kind: 'use', bot: 'Research' });
  assert.deepEqual(parseRemoteCommand('/stop@MyNimbusBot'), { kind: 'stop' });
  assert.deepEqual(parseRemoteCommand('/yes'), { kind: 'approve' });
  assert.deepEqual(parseRemoteCommand('/start'), { kind: 'help' });
  assert.deepEqual(parseRemoteCommand('/new'), { kind: 'new' });
  assert.throws(() => parseRemoteCommand('/rm -rf'), /doesn't know \/rm/);
  assert.throws(() => parseRemoteCommand('/use'), /Say which bot/);
  assert.throws(() => parseRemoteCommand('  '), /Send some text/);
  assert.throws(() => parseRemoteCommand('x'.repeat(4001)), /too long/);
  assert.equal((parseRemoteCommand(`pay‮bob​`) as { text: string }).text, 'paybob', 'hidden and reordering characters are removed');

  assert.deepEqual(parseRemoteRequest({ action: 'send', text: 'hi' }), { kind: 'send', text: 'hi' });
  assert.throws(() => parseRemoteRequest({ action: 'eval', code: '1' }), /Unknown action/);
  assert.throws(() => parseRemoteRequest([]), /JSON object/);

  assert.ok(isTelegramToken(TOKEN));
  assert.ok(!isTelegramToken('hello'));
  assert.match(pairingCode(() => new Uint8Array([255, 255, 255, 255])), /^\d{6}$/);
  assert.ok(sameSecret('123456', '123456') && !sameSecret('123456', '123457') && !sameSecret('', ''));
  assert.ok(fitTelegram('x'.repeat(5000)).length <= 4000);
  assert.equal(scrub(`fetch https://api.telegram.org/bot${TOKEN}/getMe failed`, TOKEN), 'fetch https://api.telegram.org/bot[token]/getMe failed');

  const lim = new FailureLimiter(2, 1000);
  lim.fail('a', 0);
  lim.fail('a', 10);
  assert.ok(lim.blocked('a', 20) && !lim.blocked('b', 20) && !lim.blocked('a', 2000));
});

test('the core: switch bots, send, stop, and answer whatever is waiting for OK', async () => {
  const a = app();
  const s: { botId?: string; threadId?: string; fresh?: boolean } = {};
  assert.match((await a.core.handle({ kind: 'bots' }, s, 'test')).text, /> I Inbox\n {2}Research/);
  assert.equal((await a.core.handle({ kind: 'use', bot: 'res' }, s, 'test')).text, 'Now talking to Research.');
  const ans = await a.core.handle({ kind: 'send', text: 'find flights' }, s, 'test');
  assert.equal(ans.text, 'Research is on it.');
  assert.equal((await ans.started)!.text, 'Done: find flights');
  assert.deepEqual(a.runs[0], { prompt: 'find flights', projectId: 'p2', threadId: 't1', source: 'remote' }, 'the chat is chosen before the run, so the phone can show it working');
  assert.equal(s.threadId, 't1');

  // The next message continues the same chat
  await (await a.core.handle({ kind: 'send', text: 'cheaper' }, s, 'test')).started;
  assert.equal(a.runs[1].threadId, 't1');

  // New chat: the next message starts a fresh chat with the same bot
  assert.match((await a.core.handle({ kind: 'new' }, s, 'test')).text, /New chat/);
  assert.equal(a.core.thread(s), null);
  await (await a.core.handle({ kind: 'send', text: 'hello' }, s, 'test')).started;
  assert.deepEqual([a.runs[2].threadId, s.fresh], ['t2', false]);

  a.orchestrator.activeRuns.set('t2', {});
  assert.match((await a.core.handle({ kind: 'send', text: 'again' }, s, 'test')).text, /Still working/);
  assert.equal((await a.core.handle({ kind: 'stop' }, s, 'test')).text, 'Stopped.');

  // An Antigravity step held for OK is answered in that chat, as the desktop does
  a.hold({ description: 'Send the email to Sam' });
  const st = await a.core.handle({ kind: 'status' }, s, 'test');
  assert.ok(st.askApproval && /Send the email to Sam/.test(st.text));
  await (await a.core.handle({ kind: 'approve' }, s, 'test')).started;
  assert.equal(a.runs.at(-1)!.prompt, 'Yes');
  a.hold(null);

  // A tool approval from the MCP hub
  a.pending.push({ id: 'apr_1', toolName: 'delete_file', serverId: 'fs', createdAt: '' });
  assert.equal((await a.core.handle({ kind: 'deny' }, s, 'test')).text, 'Denied delete_file.');
  assert.deepEqual(a.resolved, [['apr_1', 'deny']]);

  const audit = fs.readFileSync(path.join(a.dataDir, 'remote-audit.jsonl'), 'utf8');
  assert.equal(audit.trim().split('\n').length, 11, 'one line per action');
  assert.ok(!audit.includes('find flights'), 'what you wrote stays out of the log');
});

function fakeTelegram() {
  const calls: { method: string; body: Record<string, unknown> }[] = [];
  const fetchImpl = (async (url: string, init?: { body?: string | FormData }) => {
    if (String(url).includes('/file/bot')) return new Response('photo-bytes', { status: 200 });
    const method = String(url).split('/').pop()!;
    const body = init?.body instanceof FormData ? Object.fromEntries(init.body) : JSON.parse(String(init?.body));
    calls.push({ method, body });
    const result = method === 'getMe' ? { username: 'my_nimbus_bot' } : method === 'getUpdates' ? [] : method === 'getFile' ? { file_path: 'photos/file_1.jpg', file_size: 11 } : method === 'sendMessage' ? { message_id: calls.length } : true;
    return new Response(JSON.stringify({ ok: true, result }), { status: 200 });
  }) as unknown as typeof fetch;
  return { calls, fetchImpl, sent: () => calls.filter((c) => c.method === 'sendMessage') };
}

test('telegram: only the chat that sends the code shown in Nimbus can control it', async () => {
  const a = app();
  const tg = fakeTelegram();
  const remote = new TelegramRemote(a.core, a.config, tg.fetchImpl);
  await assert.rejects(remote.connect('nope'), /not a bot token/);
  const st = await remote.connect(TOKEN);
  remote.stop();
  assert.equal(st.botName, 'my_nimbus_bot');
  assert.match(st.code!, /^\d{6}$/);
  if (process.platform !== 'win32') assert.equal(fs.statSync(a.config.file).mode & 0o777, 0o600, 'the token file is private');
  const msg = (chat: number, text: string, type = 'private') => ({ update_id: 1, message: { chat: { id: chat, type, first_name: 'Sam' }, text } });

  await remote.onUpdate(TOKEN, msg(7, 'hello'));
  assert.match(String(tg.sent().at(-1)!.body.text), /6-digit code/);
  assert.equal(a.runs.length, 0, 'a stranger runs nothing');
  await remote.onUpdate(TOKEN, msg(8, `/start ${st.code}`, 'group'));
  assert.equal(remote.status().paired, false, 'a group chat cannot pair');

  // Five wrong codes and that chat is ignored, even with the right one
  for (let i = 0; i < 5; i++) await remote.onUpdate(TOKEN, msg(9, '000000'));
  await remote.onUpdate(TOKEN, msg(9, st.code!));
  assert.equal(remote.status().paired, false);

  await remote.onUpdate(TOKEN, msg(10, `/start ${st.code}`));
  assert.deepEqual([remote.status().paired, remote.status().chatName, remote.status().code], [true, 'Sam', null]);

  const before = tg.sent().length;
  await remote.onUpdate(TOKEN, msg(7, 'run my errands'));
  assert.equal(tg.sent().length, before, 'after pairing, other chats get silence');

  await remote.onUpdate(TOKEN, msg(10, 'check my calendar'));
  assert.deepEqual(tg.sent().slice(-2).map((c) => c.body.text), ['Inbox is on it.', 'Done: check my calendar']);

  // Approve from the button under a message
  a.pending.push({ id: 'apr_2', toolName: 'send_email', serverId: 'gmail', createdAt: '' });
  a.core.emit('push', { threadId: '', botName: 'Inbox', text: 'Wants to use send_email', askApproval: true });
  await new Promise((r) => setImmediate(r));
  assert.ok(JSON.stringify(tg.sent().at(-1)!.body.reply_markup).includes('"callback_data":"approve"'));
  await remote.onUpdate(TOKEN, { update_id: 2, callback_query: { id: 'q', data: 'approve', message: { chat: { id: 10 }, message_id: 5 } } });
  assert.deepEqual(a.resolved, [['apr_2', 'allow']]);

  assert.ok(!JSON.stringify(tg.calls.map((c) => c.body)).includes(TOKEN), 'the token is only ever in the URL');
  remote.disconnect();
  assert.equal(a.config.read().telegram, undefined);
});

test('wifi: the phone page needs the key from the QR code, and only runs its own script', async () => {
  const a = app();
  const wifi = new WifiRemote(a.core, a.config, () => '127.0.0.1', 0);
  const st = await wifi.setOn(true);
  try {
    assert.ok(st.on && st.url);
    const key = /#k=([0-9a-f]{64})$/.exec(st.url!)![1];
    const base = `http://127.0.0.1:${wifi.listeningPort}`;

    const page = await fetch(`${base}/`);
    assert.match(page.headers.get('content-security-policy')!, /default-src 'none'; style-src 'sha256-[^']+'; script-src 'sha256-[^']+'; connect-src 'self'/);
    const html = await page.text();
    assert.ok(!html.includes(key), 'the page itself never carries the key');
    assert.doesNotThrow(() => new Function(/<script>([\s\S]*)<\/script>/.exec(html)![1]), 'the page script is valid JavaScript');

    assert.equal((await fetch(`${base}/api/state`)).status, 401);
    const auth = { authorization: `Bearer ${key}` };
    const state = (await (await fetch(`${base}/api/state`, { headers: auth })).json()) as { bot: { name: string } };
    assert.equal(state.bot.name, 'Inbox');

    const form = await fetch(`${base}/api/do`, { method: 'POST', headers: { ...auth, 'content-type': 'text/plain' }, body: '{"action":"stop"}' });
    assert.equal(form.status, 415, 'a plain form post is refused');
    const bad = await fetch(`${base}/api/do`, { method: 'POST', headers: { ...auth, 'content-type': 'application/json' }, body: '{"action":"shell","cmd":"ls"}' });
    assert.equal(bad.status, 400);

    const sent = (await (await fetch(`${base}/api/do`, { method: 'POST', headers: { ...auth, 'content-type': 'application/json' }, body: JSON.stringify({ action: 'send', text: 'tidy my desktop' }) })).json()) as { text: string };
    assert.equal(sent.text, 'Inbox is on it.');
    await new Promise((r) => setTimeout(r, 20));
    const after = (await (await fetch(`${base}/api/state`, { headers: auth })).json()) as { messages: { content: string }[] };
    assert.deepEqual(after.messages.map((m) => m.content), ['tidy my desktop', 'Done: tidy my desktop']);

    // A new code locks out the old one; guessing gets you blocked
    wifi.rotate();
    assert.equal((await fetch(`${base}/api/state`, { headers: auth })).status, 401);
    for (let i = 0; i < 10; i++) await fetch(`${base}/api/state`, { headers: { authorization: `Bearer ${'0'.repeat(64)}` } });
    assert.equal((await fetch(`${base}/api/state`, { headers: auth })).status, 429);
  } finally {
    await wifi.setOn(false);
  }
  assert.equal(wifi.listeningPort, null, 'turning it off closes the port');
});

test("each bot's own mascot reaches the phone as a plain drawing, never as code", async () => {
  const drawn =
    '<svg viewBox="0 0 120 120"><defs><radialGradient id="body-_R_0_"><stop stop-color="var(--mascot-body-0)"></stop></radialGradient></defs>' +
    '<g style="--m-ink:#f4f3f1;transform-origin:60px 64px;animation-delay:0.2s"><path fill="url(#body-_R_0_)" stroke="var(--m-ink, var(--mascot-ink))"></path>' +
    '<circle fill="var(--m-glint, var(--mascot-highlight))"></circle><image href="data:image/png;base64,AAAA"></image></g></svg>';
  const svg = toStaticSvg(drawn, 'p1-idle', { '--mascot-body-0': '#ffffff', '--mascot-ink': '#18181b', '--mascot-highlight': '#fff' });
  assert.ok(!svg.includes('var(') && !svg.includes('style='), 'no CSS left for the page CSP to block');
  assert.ok(svg.includes('stop-color="#ffffff"') && svg.includes('stroke="#f4f3f1"') && svg.includes('fill="#fff"'));
  assert.ok(svg.includes('transform-origin="60px 64px"') && !svg.includes('animation'));
  assert.ok(svg.includes('id="body-_p1-idle_"') && svg.includes('url(#body-_p1-idle_)'), 'each bot has its own ids');

  const face = { idle: svg, thinking: svg, small: svg };
  for (const bad of [
    '<svg><script>alert(1)</script></svg>',
    '<svg onload="alert(1)"></svg>',
    '<svg><image href="https://evil.example/x.png"></image></svg>',
    '<svg><foreignObject></foreignObject></svg>',
    '<svg style="fill:red"></svg>',
  ]) assert.throws(() => checkSafeSvg(bad), Error, bad);
  assert.throws(() => parseFaces({ p1: { ...face, small: '<svg onclick="x()"></svg>' } }));

  const a = app();
  assert.equal(Object.keys(a.core.faces().faces).length, 0);
  const v = a.core.setFaces({ p1: face, 'bad id!': face });
  assert.deepEqual(Object.keys(a.core.faces().faces), ['p1']);
  const relaunched = new RemoteCore({
    store: { dataDir: a.dataDir, getState: () => ({ projects: [], threads: [] }), createThread: () => ({ id: 'x' }) },
    orchestrator: a.orchestrator,
    mcpHub: Object.assign(new EventEmitter(), { getSnapshot: () => ({ pendingApprovals: [] }), resolveApproval: () => false }),
  });
  assert.equal(relaunched.faces().version, v, 'kept for the next launch');

  const wifi = new WifiRemote(a.core, a.config, () => '127.0.0.1', 0);
  const st = await wifi.setOn(true);
  try {
    const base = `http://127.0.0.1:${wifi.listeningPort}`;
    assert.equal((await fetch(`${base}/api/faces`)).status, 401);
    const auth = { authorization: `Bearer ${/#k=(\w+)$/.exec(st.url!)![1]}` };
    const state = (await (await fetch(`${base}/api/state`, { headers: auth })).json()) as { faces: string };
    assert.equal(state.faces, v, 'the page refetches faces only when this changes');
    const got = (await (await fetch(`${base}/api/faces`, { headers: auth })).json()) as { faces: Record<string, { small: string }> };
    assert.equal(got.faces.p1.small, svg);
  } finally {
    await wifi.setOn(false);
  }
});

test('a phone job keeps the computer awake until its reply lands, even one that finishes in the background', async () => {
  const a = app();
  const seen: boolean[] = [];
  a.core.on('awake', (on: boolean) => seen.push(on));
  const s = {};
  await (await a.core.handle({ kind: 'send', text: 'quick' }, s, 'test')).started;
  assert.deepEqual(seen, [true, false]);

  a.orchestrator.background = true;
  const later = await (await a.core.handle({ kind: 'send', text: 'long job' }, s, 'test')).started;
  assert.match(later!.text, /reply comes here when it lands/);
  assert.equal(a.core.awake, true, 'still awake: the work goes on in Antigravity');
  a.orchestrator.emit('orchestrator:event', { type: 'proactive_message', threadId: 't1', assistantMsg: { content: 'All done.' } });
  assert.deepEqual(seen, [true, false, true, false]);
});

test('a phone job waiting for your OK keeps the computer awake until you answer', async () => {
  const a = app();
  const s = {};
  await (await a.core.handle({ kind: 'send', text: 'first' }, s, 'test')).started;
  a.hold({ description: 'Send the email to Sam' });
  const r = await (await a.core.handle({ kind: 'send', text: 'email Sam the notes' }, s, 'test')).started;
  assert.equal(r!.askApproval, true);
  assert.equal(a.core.awake, true, 'held for your OK: not let go');
  a.hold(null);
  await (await a.core.handle({ kind: 'send', text: 'Yes' }, s, 'test')).started;
  assert.equal(a.core.awake, false);
});

test('telegram: a reply that could not be sent is kept, and sent after a restart', async () => {
  const a = app();
  const tg = fakeTelegram();
  const remote = new TelegramRemote(a.core, a.config, tg.fetchImpl);
  const st = await remote.connect(TOKEN);
  remote.stop();
  await remote.onUpdate(TOKEN, { update_id: 1, message: { chat: { id: 10, type: 'private', first_name: 'Sam' }, text: st.code! } });

  // Telegram unreachable: nothing is lost
  let down = true;
  const flaky = (async (url: string, init: { body: string }) => {
    if (down && String(url).endsWith('/sendMessage')) throw new Error('network down');
    return tg.fetchImpl(url, init as never);
  }) as unknown as typeof fetch;
  const offline = new TelegramRemote(a.core, a.config, flaky);
  await offline.onUpdate(TOKEN, { update_id: 2, message: { chat: { id: 10, type: 'private' }, text: 'check my calendar' } });
  assert.deepEqual(a.config.read().telegram!.outbox!.map((m) => ('text' in m ? m.text : m.doc)), ['Inbox is on it.', 'Done: check my calendar']);

  // Nimbus restarts (new objects, same file) and the network is back
  down = false;
  const before = tg.sent().length;
  const restarted = new TelegramRemote(a.core, new RemoteConfigFile(a.dataDir), flaky);
  await restarted['flush'](TOKEN);
  assert.deepEqual(tg.sent().slice(before).map((c) => c.body.text), ['Inbox is on it.', 'Done: check my calendar']);
  assert.deepEqual(new RemoteConfigFile(a.dataDir).read().telegram!.outbox, []);
});

test('files: a reply sends the files it names that are yours to share, never keys, app data or hidden files', () => {
  const home = '/Users/sam';
  assert.deepEqual(
    pathsInReply('Saved `~/Documents/Q3 report.pdf` and [the chart](/Users/sam/Desktop/chart.png). Also /Users/sam/notes.txt, file:///Users/sam/a%20b.csv', home),
    ['/Users/sam/Documents/Q3 report.pdf', '/Users/sam/Desktop/chart.png', '/Users/sam/notes.txt', '/Users/sam/a b.csv'],
  );
  const ok = (real: string, size = 10) => whyNotSendable({ real, isFile: true, size }, home, '/Users/sam/Library/Application Support/NimbusOrchestrator');
  assert.equal(ok('/Users/sam/Documents/Q3 report.pdf'), null);
  assert.equal(ok('/etc/passwd'), 'outside your home folder');
  assert.equal(ok('/Users/samuel/x.pdf'), 'outside your home folder', 'a neighbour folder with a similar name is not home');
  assert.equal(ok('/Users/sam/.ssh/config'), 'hidden');
  assert.equal(ok('/Users/sam/Library/Keychains/login.keychain-db'), 'app data');
  assert.equal(ok('/Users/sam/Documents/server.pem'), 'looks like a key or password');
  assert.equal(ok('/Users/sam/Documents/passwords.txt'), 'looks like a key or password');
  assert.equal(ok('/Users/sam/Documents/.env.local'), 'hidden');
  assert.equal(ok('/Users/sam/Movies/big.mov', 60 * 1024 * 1024), 'over 50 MB');
  assert.equal(whyNotSendable({ real: '/Users/sam/Documents', isFile: false, size: 0 }, home, '/x'), 'not a file');

  // Windows: drive paths, either slash, any case
  const win = 'C:\\Users\\sam';
  assert.deepEqual(
    pathsInReply('Saved `C:\\Users\\sam\\Documents\\q3.pdf` and [chart](C:/Users/sam/Desktop/chart.png), file:///C:/Users/sam/a%20b.csv', win),
    ['C:\\Users\\sam\\Documents\\q3.pdf', 'C:/Users/sam/Desktop/chart.png', 'C:/Users/sam/a b.csv'],
  );
  const wok = (real: string) => whyNotSendable({ real, isFile: true, size: 10 }, win, 'C:\\Users\\sam\\AppData\\Roaming\\NimbusOrchestrator');
  assert.equal(wok('C:\\Users\\sam\\Documents\\q3.pdf'), null);
  assert.equal(wok('c:\\users\\SAM\\Documents\\q3.pdf'), null);
  assert.equal(wok('C:\\Users\\samuel\\x.pdf'), 'outside your home folder');
  assert.equal(wok('C:\\Users\\sam\\AppData\\Local\\x.pdf'), 'app data');
  assert.equal(wok('C:\\Users\\sam\\.ssh\\config'), 'hidden');
  assert.equal(wok('C:\\Users\\sam\\Documents\\server.pem'), 'looks like a key or password');

  assert.equal(safeFileName('../../etc/passwd'), 'passwd');
  assert.equal(safeFileName('.bashrc'), 'bashrc');
  assert.equal(safeFileName('inv\u202Eoice.pdf'), 'invoice.pdf');
  assert.equal(safeFileName(''), 'file');
  assert.equal(phoneReplyText('Done. [Open report: Q3](nimbus://report/rep_abc)'), 'Done. Report: Q3 (attached)');
});

test('files: the core attaches what may go and skips the rest, real files on disk', async () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'nimbus-home-'));
  const real = fs.realpathSync(home);
  fs.mkdirSync(path.join(home, 'Documents'));
  fs.mkdirSync(path.join(home, '.ssh'));
  fs.writeFileSync(path.join(home, 'Documents', 'invoice.pdf'), 'pdf');
  fs.writeFileSync(path.join(home, '.ssh', 'id_ed25519'), 'secret');
  try {
    fs.symlinkSync(path.join(home, '.ssh', 'id_ed25519'), path.join(home, 'Documents', 'innocent.pdf'));
  } catch {
    /* Windows without the right to make links: nothing to follow */
  }
  const a = app(home);
  const out = a.core.outgoing(`Here: \`${path.join(home, 'Documents', 'invoice.pdf')}\`, \`${path.join(home, '.ssh', 'id_ed25519')}\`, \`${path.join(home, 'Documents', 'innocent.pdf')}\`, \`${path.join(home, 'Documents', 'missing.pdf')}\``);
  assert.deepEqual(out.files, [{ path: path.join(real, 'Documents', 'invoice.pdf'), name: 'invoice.pdf' }], 'a link to a key is followed and refused');

  // What the bot made comes too: Nimbus's own kept copies, but still never a key or other Nimbus data
  const keep = path.join(a.dataDir, 'outputs');
  fs.mkdirSync(keep);
  for (const f of [path.join(keep, 'screen.png'), path.join(keep, 'id_rsa'), path.join(a.dataDir, 'state.json')]) fs.writeFileSync(f, 'x');
  const made = a.core.outgoing('Here it is.', [{ path: path.join(keep, 'screen.png') }, { path: path.join(keep, 'id_rsa') }, { path: path.join(a.dataDir, 'state.json') }, { path: path.join(home, '.ssh', 'id_ed25519') }, { path: path.join(home, 'Documents', 'invoice.pdf') }]);
  assert.deepEqual(made.files.map((f) => [f.name, Boolean(f.photo)]), [['screen.png', true], ['invoice.pdf', false]]);

  // A file sent from the phone reaches the bot the way a file dropped on Studio does
  const s = {};
  await (await a.core.handle({ kind: 'send', text: 'what is this?', files: ['/tmp/x.jpg'] }, s, 'test')).started;
  assert.equal(a.runs.at(-1)!.prompt, '[Attached files: /tmp/x.jpg]\nwhat is this?');
});

test('telegram: a photo from the phone is saved and handed to the bot; a file the bot names comes back as a document', async () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'nimbus-home-'));
  fs.mkdirSync(path.join(home, 'Documents'));
  fs.writeFileSync(path.join(home, 'Documents', 'summary.pdf'), 'pdf');
  const a = app(home);
  const tg = fakeTelegram();
  const inbox = path.join(home, 'Downloads', 'Nimbus from phone');
  const remote = new TelegramRemote(a.core, a.config, tg.fetchImpl, inbox);
  const st = await remote.connect(TOKEN);
  remote.stop();
  await remote.onUpdate(TOKEN, { update_id: 1, message: { chat: { id: 10, type: 'private' }, text: st.code! } });

  await remote.onUpdate(TOKEN, { update_id: 2, message: { chat: { id: 10, type: 'private' }, caption: 'read the receipt', photo: [{ file_id: 'small', width: 90, height: 90 }, { file_id: 'big', width: 1280, height: 960, file_size: 11 }] } });
  assert.equal(tg.calls.find((c) => c.method === 'getFile')!.body.file_id, 'big', 'the largest size is downloaded');
  const saved = fs.readdirSync(inbox);
  assert.equal(saved.length, 1);
  assert.equal(fs.readFileSync(path.join(inbox, saved[0]), 'utf8'), 'photo-bytes');
  assert.equal(a.runs.at(-1)!.prompt, `[Attached files: ${path.join(inbox, saved[0])}]\nread the receipt`);
  assert.match(String(tg.sent().at(-2)!.body.text), /^Saved Photo .*\.jpg in Downloads\/Nimbus from phone\. Inbox is on it\.$/);

  // Too big: refused before downloading
  const getFiles = tg.calls.filter((c) => c.method === 'getFile').length;
  await remote.onUpdate(TOKEN, { update_id: 3, message: { chat: { id: 10, type: 'private' }, document: { file_id: 'huge', file_name: 'video.mov', file_size: 30 * 1024 * 1024 } } });
  assert.equal(tg.calls.filter((c) => c.method === 'getFile').length, getFiles);
  assert.match(String(tg.sent().at(-1)!.body.text), /over 20 MB/);

  // The bot names a file in its reply: it arrives as a document after the text
  await remote.onUpdate(TOKEN, { update_id: 4, message: { chat: { id: 10, type: 'private' }, text: `send me \`${path.join(home, 'Documents', 'summary.pdf')}\`` } });
  const doc = tg.calls.filter((c) => c.method === 'sendDocument').at(-1)!;
  assert.equal(doc.body.chat_id, '10');
  assert.equal((doc.body.document as File).name, 'summary.pdf');
  assert.equal(await (doc.body.document as File).text(), 'pdf');

  // Saving never replaces a file already there
  assert.equal(path.basename(saveUnique(inbox, 'a.pdf', Buffer.from('1'))), 'a.pdf');
  assert.equal(path.basename(saveUnique(inbox, 'a.pdf', Buffer.from('2'))), 'a (2).pdf');
});

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const steps = (...st: [string, string][]) => st.map(([content, status]) => ({ id: content, content, status }));

test('live work: the checklist a bot works through, as the phone shows it', () => {
  const items = steps(['Find flights', 'completed'], ['Compare prices', 'in_progress'], ['Book', 'pending'], ['Old idea', 'cancelled']) as never;
  assert.equal(progressText('Inbox', items), 'Inbox is working (1/3)\n✓ Find flights\n▶ Compare prices\n○ Book\n– Old idea');
  assert.match(progressText('Inbox', items, 'finished'), /^Inbox finished \(1\/3\)/);
  assert.match(progressText('Inbox', steps(...Array.from({ length: 15 }, (_, i) => [`s${i}`, 'pending'] as [string, string])) as never), /\n\+ 3 more$/);
  assert.deepEqual(parseRemoteCommand('/screen'), { kind: 'screen' });
  assert.deepEqual(parseRemoteRequest({ action: 'screen' }), { kind: 'screen' });
});

test('live work: the core follows each job checklist and takes a picture of the screen only when asked', async () => {
  let shots = 0;
  const a = app(undefined, async () => (shots++, Buffer.from('jpeg')));
  const seen: unknown[] = [];
  a.core.on('progress', (p) => seen.push(p));
  a.threads.push({ id: 't9', projectId: 'p2', messages: [] });
  a.orchestrator.activeRuns.set('t9', {});
  a.orchestrator.emit('orchestrator:event', { type: 'checklist', threadId: 't9', trace: { checklist: steps(['Read mail', 'in_progress']) } });
  assert.deepEqual(seen, [{ threadId: 't9', botName: 'Research', items: [{ content: 'Read mail', status: 'in_progress' }], now: 'Read mail' }]);
  assert.deepEqual(a.core.progressFor('t9'), [{ content: 'Read mail', status: 'in_progress' }]);
  a.orchestrator.emit('orchestrator:event', { type: 'run_complete', threadId: 't9' });
  assert.deepEqual(a.core.progressFor('t9'), [], 'a finished job has no live checklist');

  assert.equal(shots, 0);
  for (let i = 0; i < 5; i++) {
    const shot = await a.core.handle({ kind: 'screen' }, {}, 'test');
    assert.equal(shot.files![0].photo, true);
    assert.equal(fs.readFileSync(shot.files![0].path, 'utf8'), 'jpeg');
    await sleep(2);
  }
  assert.equal(fs.readdirSync(path.join(a.dataDir, 'remote-screens')).length, 3, 'only the last few pictures are kept');
  assert.ok(fs.readFileSync(path.join(a.dataDir, 'remote-audit.jsonl'), 'utf8').includes('"action":"screen"'));

  const blind = app(undefined, async () => null);
  const no = await blind.core.handle({ kind: 'screen' }, {}, 'test');
  assert.equal(no.files, undefined);
  assert.match(no.text, /screen/i);
});

test('live work on Telegram: one message follows the job, with Stop and See screen, and ends when the reply lands', async () => {
  const a = app(undefined, async () => Buffer.from('jpeg'));
  const tg = fakeTelegram();
  const remote = new TelegramRemote(a.core, a.config, tg.fetchImpl);
  const st = await remote.connect(TOKEN);
  remote.stop();
  await remote.onUpdate(TOKEN, { update_id: 1, message: { chat: { id: 10, type: 'private' }, text: st.code! } });
  a.orchestrator.background = true;
  await remote.onUpdate(TOKEN, { update_id: 2, message: { chat: { id: 10, type: 'private' }, text: 'plan my trip' } });
  const threadId = a.config.read().telegram!.session!.threadId!;
  a.orchestrator.activeRuns.set(threadId, {});

  const progress = (...st: [string, string][]) => a.orchestrator.emit('orchestrator:event', { type: 'checklist', threadId, trace: { checklist: steps(...st) } });
  progress(['Find flights', 'in_progress'], ['Book hotel', 'pending']);
  await sleep(20);
  const first = tg.sent().at(-1)!;
  assert.equal(first.body.text, 'Inbox is working (0/2)\n▶ Find flights\n○ Book hotel');
  assert.deepEqual((first.body.reply_markup as { inline_keyboard: { callback_data: string }[][] }).inline_keyboard[0].map((b) => b.callback_data), ['stop', 'screen']);
  const id = remote.liveFor(threadId)!.id;

  // Quick changes are folded into one edit of the same message
  progress(['Find flights', 'completed'], ['Book hotel', 'in_progress']);
  progress(['Find flights', 'completed'], ['Book hotel', 'in_progress'], ['Send summary', 'pending']);
  await sleep(1400);
  const edits = tg.calls.filter((c) => c.method === 'editMessageText');
  assert.equal(edits.length, 1);
  assert.equal(edits[0].body.message_id, id);
  assert.equal(edits[0].body.text, 'Inbox is working (1/3)\n✓ Find flights\n▶ Book hotel\n○ Send summary');

  // See screen: a picture, not a file
  await remote.onUpdate(TOKEN, { update_id: 3, callback_query: { id: 'q1', data: 'screen', message: { chat: { id: 10 }, message_id: id! } } });
  const photo = tg.calls.find((c) => c.method === 'sendPhoto')!;
  assert.equal((photo.body.photo as File).name, 'Screen.jpg');

  // The reply lands: the live message says so and loses its buttons
  a.threads.find((t) => t.id === threadId)!.messages.push({ role: 'assistant', content: 'Trip planned.' });
  a.orchestrator.emit('orchestrator:event', { type: 'proactive_message', threadId, assistantMsg: { content: 'Trip planned.' } });
  await sleep(20);
  const last = tg.calls.filter((c) => c.method === 'editMessageText').at(-1)!;
  assert.match(String(last.body.text), /^Inbox finished \(1\/3\)/);
  assert.deepEqual(last.body.reply_markup, { inline_keyboard: [] });
  assert.equal(tg.sent().at(-1)!.body.text, 'Trip planned.');
  assert.equal(remote.liveFor(threadId), undefined);

  // Stop from the button
  a.orchestrator.activeRuns.set(threadId, {});
  await remote.onUpdate(TOKEN, { update_id: 4, callback_query: { id: 'q2', data: 'stop', message: { chat: { id: 10 }, message_id: id! } } });
  assert.equal(a.orchestrator.activeRuns.has(threadId), false);
  assert.equal(tg.sent().at(-1)!.body.text, 'Stopped.');
});

test('live work on the Wi-Fi page: the state carries the checklist and the screen comes only with the key', async () => {
  const a = app(undefined, async () => Buffer.from('jpeg-bytes'));
  const wifi = new WifiRemote(a.core, a.config, () => '127.0.0.1', 0);
  const st = await wifi.setOn(true);
  try {
    const auth = { authorization: `Bearer ${/#k=([0-9a-f]{64})$/.exec(st.url!)![1]}` };
    const base = `http://127.0.0.1:${wifi.listeningPort}`;
    a.orchestrator.background = true;
    await fetch(`${base}/api/do`, { method: 'POST', headers: { ...auth, 'content-type': 'application/json' }, body: JSON.stringify({ action: 'send', text: 'clean up downloads' }) });
    const threadId = a.config.read().wifi!.session!.threadId!;
    a.orchestrator.activeRuns.set(threadId, {});
    a.orchestrator.emit('orchestrator:event', { type: 'checklist', threadId, trace: { checklist: steps(['Sort files', 'in_progress']) } });
    const state = (await (await fetch(`${base}/api/state`, { headers: auth })).json()) as { running: boolean; progress: unknown };
    assert.deepEqual([state.running, state.progress], [true, [{ content: 'Sort files', status: 'in_progress' }]]);

    assert.equal((await fetch(`${base}/api/screen`)).status, 401);
    const shot = await fetch(`${base}/api/screen`, { headers: auth });
    assert.equal(shot.headers.get('content-type'), 'image/jpeg');
    assert.equal(await shot.text(), 'jpeg-bytes');
  } finally {
    await wifi.setOn(false);
  }
});

test('tasks: "every ..." reads as one clear schedule, or not as a task at all', () => {
  const t = (text: string) => {
    const r = parseTaskRequest(text);
    return r && [r.schedule, r.prompt];
  };
  assert.deepEqual(t('every morning at 8, brief me on my calendar and mail'), [{ kind: 'weekly', days: [0, 1, 2, 3, 4, 5, 6], at: '08:00' }, 'brief me on my calendar and mail']);
  assert.deepEqual(t('Every weekday at 9am summarise unread mail'), [{ kind: 'weekly', days: [1, 2, 3, 4, 5], at: '09:00' }, 'summarise unread mail']);
  assert.deepEqual(t('every evening at 7 plan tomorrow'), [{ kind: 'weekly', days: [0, 1, 2, 3, 4, 5, 6], at: '19:00' }, 'plan tomorrow']);
  assert.deepEqual(t('every Monday, Wednesday & Friday at 6:15 am gym plan'), [{ kind: 'weekly', days: [1, 3, 5], at: '06:15' }, 'gym plan']);
  assert.deepEqual(t('each friday at 5pm send my timesheet'), [{ kind: 'weekly', days: [5], at: '17:00' }, 'send my timesheet']);
  assert.deepEqual(t('every weekend at 10 suggest a hike'), [{ kind: 'weekly', days: [0, 6], at: '10:00' }, 'suggest a hike']);
  assert.deepEqual(t('daily at noon lunch ideas'), [{ kind: 'weekly', days: [0, 1, 2, 3, 4, 5, 6], at: '12:00' }, 'lunch ideas']);
  assert.deepEqual(t('every 2 hours: check flight prices to Tokyo'), [{ kind: 'every', minutes: 120 }, 'check flight prices to Tokyo']);
  assert.deepEqual(t('every hour check mail'), [{ kind: 'every', minutes: 60 }, 'check mail']);
  // Not tasks: these go to the bot as normal messages
  for (const no of ['every file in downloads, rename it', 'every day I want a joke', 'every 5 minutes ping', 'every minute ping', 'every day at 25 x', 'every morning', 'summarise my inbox', 'every monday 2 reports'])
    assert.equal(parseTaskRequest(no), null, no);
  assert.deepEqual([readTime('12am'), readTime('12pm'), readTime('7', 'evening'), readTime('13pm'), readTime('9.30')], ['00:00', '12:00', '19:00', null, '09:30']);
  assert.match(taskLines([]), /No tasks yet/);
  assert.equal(taskLines([{ name: 'Brief me', schedule: { kind: 'weekly', days: [1, 2, 3, 4, 5], at: '09:00' } as never, enabled: false }]), '1. Brief me\n   Weekdays at 09:00 (off)');
  assert.deepEqual(parseRemoteCommand('/cancel 2'), { kind: 'cancel', n: 2 });
  assert.throws(() => parseRemoteCommand('/run x'), /by its number/);
  assert.deepEqual(parseRemoteRequest({ action: 'run', n: 1 }), { kind: 'run', n: 1 });
});

test('tasks: the phone makes, lists, runs and stops them, and every result comes back in full', async () => {
  const a = app();
  const pushes: { botName: string; text: string; full?: boolean; askApproval: boolean }[] = [];
  a.core.on('push', (p) => pushes.push(p));
  const s = { botId: 'p2' };
  const made = await a.core.handle({ kind: 'send', text: 'every morning at 8, brief me on my calendar and mail' }, s, 'test');
  assert.equal(made.started, undefined, 'a task is made, not run as a one-off job');
  assert.match(made.text, /^Task 1: Brief me on my calendar and mail\nEvery day at 08:00, by Research\./);
  assert.equal(a.runs.length, 0);
  assert.deepEqual(a.routineList.map((r) => [r.prompt, r.projectId, r.enabled]), [['brief me on my calendar and mail', 'p2', true]]);
  await a.core.handle({ kind: 'task', text: 'every weekday at 9am summarise unread mail' }, s, 'test');
  assert.match((await a.core.handle({ kind: 'task', text: 'tidy my desktop' }, s, 'test')).text, /does not read as a repeating task/);
  assert.equal((await a.core.handle({ kind: 'tasks' }, s, 'test')).text, '1. Brief me on my calendar and mail\n   Daily at 08:00\n2. Summarise unread mail\n   Weekdays at 09:00');

  // A run's whole reply reaches the phone under the task's name
  const long = `Morning brief. ${'x'.repeat(900)}`;
  await a.routines.runNow('rtn_1', 'routine', 'succeeded', long);
  assert.deepEqual(pushes.at(-1), { threadId: 'rt_rtn_1', botName: 'Task: Brief me on my calendar and mail', text: long, askApproval: false, files: [], full: true });
  const before = pushes.length;
  await a.routines.runNow('rtn_1', 'routine', 'quiet');
  assert.equal(pushes.length, before, 'a quiet run (nothing new) sends nothing');
  await a.routines.runNow('rtn_2', 'routine', 'failed');
  assert.equal(pushes.at(-1)!.text, 'Did not finish: Antigravity is signed out');

  // A routine made in Nimbus (not from the phone) never pushes
  const desk = a.routines.create({ name: 'Desk', prompt: 'x', projectId: 'p1', schedule: {} as never, enabled: true });
  const n = pushes.length;
  await a.routines.runNow(desk.id);
  assert.equal(pushes.length, n);

  assert.match((await a.core.handle({ kind: 'run', n: 2 }, s, 'test')).text, /^Running now: Summarise unread mail/);
  assert.match((await a.core.handle({ kind: 'cancel', n: 1 }, s, 'test')).text, /^Stopped: Brief me/);
  assert.equal(a.routineList[0].enabled, false, 'stopping switches the routine off; it is not deleted');
  assert.match((await a.core.handle({ kind: 'tasks' }, s, 'test')).text, /^1\. Summarise unread mail/);
  assert.match((await a.core.handle({ kind: 'cancel', n: 5 }, s, 'test')).text, /There is no task 5\. You have 1 task\./);
});

test('tasks: "tell me when <url> drops below $X" from the phone is a page watch, checked without tokens', async () => {
  const a = app();
  const s = { botId: 'p2' };
  const made = await a.core.handle({ kind: 'send', text: 'tell me when https://shop.example.com/kettle drops below $500' }, s, 'test');
  assert.equal(made.started, undefined, 'a watch is made, not run as a one-off job');
  assert.match(made.text, /^Task 1: Watch shop\.example\.com: price drops below 500\nNimbus reads the page every hour \(no tokens\) and Research messages you here only when it happens/);
  assert.equal(a.runs.length, 0);
  assert.deepEqual(a.routineList[0].schedule, { kind: 'page', url: 'https://shop.example.com/kettle', when: { kind: 'below', amount: 500 }, everyMinutes: 60 });
});

test('tasks: "remind me in 20 minutes to ..." from the phone is set in words and comes back to the phone as said', async () => {
  const a = app();
  const pushes: { botName: string; text: string }[] = [];
  a.core.on('push', (p) => pushes.push(p));
  const s = { botId: 'p2' };
  const made = await a.core.handle({ kind: 'send', text: 'remind me in 20 minutes to take the pasta out' }, s, 'test');
  assert.equal(made.started, undefined, 'a reminder is set, not sent to the bot');
  assert.match(made.text, /^Reminder set: Take the pasta out\nIn 20 minutes \(\d\d:\d\d\)\. It comes here then/);
  assert.equal(made.hint, '/cancel 1 cancels it.');
  assert.equal(a.runs.length, 0);
  const r = a.routineList[0] as unknown as { schedule: { kind: string; remind: boolean }; prompt: string };
  assert.equal(r.schedule.kind, 'once');
  assert.equal(r.schedule.remind, true);
  await a.routines.runNow('rtn_1', 'schedule', 'succeeded', 'Reminder: Take the pasta out');
  assert.deepEqual(pushes.at(-1), { threadId: 'rt_rtn_1', botName: 'Research', text: 'Reminder: Take the pasta out', askApproval: false, full: true });
  assert.match((await a.core.handle({ kind: 'task', text: 'tomorrow at 8, brief me on my calendar' }, s, 'test')).text, /^Task 2: Brief me on my calendar\nOnce, tomorrow at 08:00, by Research\./);
});

test('tasks: a repeating reminder from the phone, listed and stopped in words', async () => {
  const a = app();
  const pushes: { botName: string; text: string }[] = [];
  a.core.on('push', (p) => pushes.push(p));
  const s = { botId: 'p2' };
  const made = await a.core.handle({ kind: 'send', text: 'remind me every friday at 5pm to submit my timesheet' }, s, 'test');
  assert.equal(made.started, undefined);
  assert.equal(made.text, 'Reminder set: Submit your timesheet\nEvery Friday at 17:00, while this computer is on. No tokens spent.');
  assert.equal(made.hint, '/cancel 1 cancels it.');
  assert.deepEqual(a.routineList[0].schedule, { kind: 'weekly', days: [5], at: '17:00', remind: true });
  await a.routines.runNow('rtn_1', 'schedule', 'succeeded', 'Reminder: Submit your timesheet');
  assert.deepEqual(pushes.at(-1), { threadId: 'rt_rtn_1', botName: 'Research', text: 'Reminder: Submit your timesheet', askApproval: false, full: true });
  await a.core.handle({ kind: 'send', text: 'every day at 18:30, check my inbox for invoices' }, s, 'test');
  const list = await a.core.handle({ kind: 'send', text: 'what are my reminders?' }, s, 'test');
  assert.equal(list.started, undefined);
  assert.equal(list.text, 'Your reminders:\n1. Remind: submit your timesheet\n   Reminder, every Friday at 17:00\nSay "stop reminding me to ..." or send /tasks and /cancel N.');
  assert.match((await a.core.handle({ kind: 'send', text: 'stop reminding me to submit my timesheet' }, s, 'test')).text, /^Stopped: Remind: submit your timesheet\./);
  assert.equal(a.routineList[0].enabled, false);
  assert.match((await a.core.handle({ kind: 'tasks' }, s, 'test')).text, /^1\. Check my inbox for invoices/);
  assert.equal(a.runs.length, 0);
});

test('an alarm reaches the phone marked as one, and the Wi-Fi page is told to ring', async () => {
  const a = app();
  const pushes: { alarm?: boolean; text: string }[] = [];
  a.core.on('push', (p) => pushes.push(p));
  const s = { botId: 'p2' };
  await a.core.handle({ kind: 'send', text: 'set an alarm in 5 minutes for business meeting' }, s, 'test');
  await a.core.handle({ kind: 'send', text: 'remind me in 5 minutes to stretch' }, s, 'test');
  await a.routines.runNow('rtn_1', 'schedule', 'succeeded', 'Reminder: Business meeting');
  assert.equal(pushes.at(-1)!.alarm, true);
  assert.equal(a.core.lastAlarm?.text, 'Reminder: Business meeting');
  await a.routines.runNow('rtn_2', 'schedule', 'succeeded', 'Reminder: Stretch');
  assert.equal(pushes.at(-1)!.alarm, undefined, 'a plain reminder does not ring');
});

test('lists from the phone are answered at once, with no bot run', async () => {
  const a = app();
  const s = { botId: 'p2' };
  const r = await a.core.handle({ kind: 'send', text: 'add milk and eggs to my shopping list' }, s, 'test');
  assert.equal(r.started, undefined);
  assert.equal(r.text, 'Added milk and eggs to your shopping list. 2 items now.');
  assert.equal((await a.core.handle({ kind: 'send', text: "what's on my shopping list?" }, s, 'test')).text, 'Shopping list (2):\n1. milk\n2. eggs');
  assert.equal(a.runs.length, 0);
});

test('quick answers from the phone come back at once, as plain text', async () => {
  const a = app();
  const s = { botId: 'p3' };
  assert.equal((await a.core.handle({ kind: 'send', text: "what's 15% of 240" }, s, 'test')).text, '15% of 240 = 36');
  assert.equal((await a.core.handle({ kind: 'send', text: '5 km in miles' }, s, 'test')).text, '5 kilometers is 3.11 miles.');
  assert.equal(a.runs.length, 0);
});

test('tasks on Telegram and the Wi-Fi page', async () => {
  const a = app();
  const tg = fakeTelegram();
  const remote = new TelegramRemote(a.core, a.config, tg.fetchImpl);
  const st = await remote.connect(TOKEN);
  remote.stop();
  await remote.onUpdate(TOKEN, { update_id: 1, message: { chat: { id: 10, type: 'private' }, text: st.code! } });
  await remote.onUpdate(TOKEN, { update_id: 2, message: { chat: { id: 10, type: 'private' }, text: 'every day at 18:30 check my inbox for invoices' } });
  assert.match(String(tg.sent().at(-1)!.body.text), /^Task 1: Check my inbox for invoices\nEvery day at 18:30, by Inbox\. .*\n\/run 1 tries it now, \/cancel 1 stops it\.$/);
  const long = `Found 2 invoices. ${'y'.repeat(900)}`;
  await a.routines.runNow('rtn_1', 'routine', 'succeeded', long);
  await sleep(20);
  assert.equal(tg.sent().at(-1)!.body.text, `Task: Check my inbox for invoices\n\n${long}`, 'a task result is not cut to a preview');

  const wifi = new WifiRemote(a.core, a.config, () => '127.0.0.1', 0);
  const w = await wifi.setOn(true);
  try {
    const auth = { authorization: `Bearer ${/#k=([0-9a-f]{64})$/.exec(w.url!)![1]}`, 'content-type': 'application/json' };
    const base = `http://127.0.0.1:${wifi.listeningPort}`;
    const made = (await (await fetch(`${base}/api/do`, { method: 'POST', headers: auth, body: JSON.stringify({ action: 'send', text: 'every weekday at 9 send me the news' }) })).json()) as { text: string; started: boolean; state: { tasks: unknown } };
    assert.equal(made.started, false);
    assert.equal(made.text, 'Task 2: Send me the news\nEvery weekday at 09:00, by Inbox. Each result comes here while this computer is on.');
    assert.deepEqual(made.state.tasks, [{ name: 'Check my inbox for invoices', when: 'Daily at 18:30', on: true }, { name: 'Send me the news', when: 'Weekdays at 09:00', on: true }]);
  } finally {
    await wifi.setOn(false);
  }
});

test('the phone sees what the job is doing right now, from the request and then each real step', () => {
  const a = app();
  a.threads.push({ id: 'tn', projectId: 'p2', messages: [] });
  a.orchestrator.activeRuns.set('tn', {});
  a.orchestrator.emit('orchestrator:event', { type: 'run_start', threadId: 'tn', trace: { steps: [] }, userMsg: { content: 'find cheap flights to Bangkok' } });
  assert.equal(a.core.nowFor('tn'), 'Finding cheap flights to Bangkok');
  const step = { status: 'running', toolName: 'search_web', args: { query: 'Yangon Bangkok flights' } };
  a.orchestrator.emit('orchestrator:event', { type: 'step_start', threadId: 'tn', trace: { steps: [step] }, step });
  assert.equal(a.core.nowFor('tn'), 'Searching the web for Yangon Bangkok flights');
  a.orchestrator.emit('orchestrator:event', { type: 'step_complete', threadId: 'tn', trace: { steps: [{ ...step, status: 'done' }] }, step });
  assert.equal(a.core.nowFor('tn'), 'Searched the web for Yangon Bangkok flights');
  a.orchestrator.emit('orchestrator:event', { type: 'run_complete', threadId: 'tn' });
  assert.equal(a.core.nowFor('tn'), '');
});

test('Telegram: a job without a checklist shows what it is doing, but only once it runs a while', async () => {
  const a = app();
  const tg = fakeTelegram();
  const remote = new TelegramRemote(a.core, a.config, tg.fetchImpl);
  const st = await remote.connect(TOKEN);
  remote.stop();
  await remote.onUpdate(TOKEN, { update_id: 1, message: { chat: { id: 10, type: 'private' }, text: st.code! } });
  a.orchestrator.background = true;
  await remote.onUpdate(TOKEN, { update_id: 2, message: { chat: { id: 10, type: 'private' }, text: 'fix the failing tests' } });
  const threadId = a.config.read().telegram!.session!.threadId!;
  a.orchestrator.activeRuns.set(threadId, {});
  const before = tg.sent().length;
  const prev = TelegramRemote.liveFirstMs;
  TelegramRemote.liveFirstMs = 80;
  try {
    a.orchestrator.emit('orchestrator:event', { type: 'run_start', threadId, trace: { steps: [] }, userMsg: { content: 'fix the failing tests' } });
    const step = { status: 'running', toolName: 'run_command', args: { CommandLine: 'npm test' } };
    a.orchestrator.emit('orchestrator:event', { type: 'step_start', threadId, trace: { steps: [step] }, step });
    await sleep(20);
    assert.equal(tg.sent().length, before, 'nothing yet: a quick reply stays one message');
    await sleep(120);
    assert.equal(tg.sent().at(-1)!.body.text, 'Inbox is working\nRunning the tests');
    // The reply lands: the live line goes, the heading says finished
    a.threads.find((t) => t.id === threadId)!.messages.push({ role: 'assistant', content: 'Fixed.' });
    a.orchestrator.emit('orchestrator:event', { type: 'proactive_message', threadId, assistantMsg: { content: 'Fixed.' } });
    await sleep(20);
    assert.equal(tg.calls.filter((c) => c.method === 'editMessageText').at(-1)!.body.text, 'Inbox finished');
  } finally {
    TelegramRemote.liveFirstMs = prev;
  }
});

test('Telegram: a job that ends quickly never posts a live message', async () => {
  const a = app();
  const tg = fakeTelegram();
  const remote = new TelegramRemote(a.core, a.config, tg.fetchImpl);
  const st = await remote.connect(TOKEN);
  remote.stop();
  await remote.onUpdate(TOKEN, { update_id: 1, message: { chat: { id: 10, type: 'private' }, text: st.code! } });
  a.orchestrator.background = true;
  await remote.onUpdate(TOKEN, { update_id: 2, message: { chat: { id: 10, type: 'private' }, text: 'write a haiku about rain' } });
  const threadId = a.config.read().telegram!.session!.threadId!;
  a.orchestrator.activeRuns.set(threadId, {});
  const prev = TelegramRemote.liveFirstMs;
  TelegramRemote.liveFirstMs = 80;
  try {
    a.orchestrator.emit('orchestrator:event', { type: 'run_start', threadId, trace: { steps: [] }, userMsg: { content: 'write a haiku about rain' } });
    a.threads.find((t) => t.id === threadId)!.messages.push({ role: 'assistant', content: 'Soft rain on the roof.' });
    a.orchestrator.emit('orchestrator:event', { type: 'proactive_message', threadId, assistantMsg: { content: 'Soft rain on the roof.' } });
    await sleep(150);
    assert.equal(tg.sent().filter((c) => /is working/.test(String(c.body.text))).length, 0);
    assert.equal(tg.sent().at(-1)!.body.text, 'Soft rain on the roof.');
  } finally {
    TelegramRemote.liveFirstMs = prev;
  }
});

test('telegram: a long reply is sent whole, folded, over as many messages as it needs', async () => {
  const long = Array.from({ length: 400 }, (_, i) => `Line ${i}: some words here 🐶`).join('\n');
  const squash = (t: string) => t.replace(/\s+/g, '');
  const pages = telegramPages(long);
  assert.ok(pages.length > 1 && pages.every((p) => p.text.length <= 4000));
  assert.equal(squash(pages.map((p) => p.text).join('')), squash(long), 'nothing is cut');
  assert.ok(pages[0].foldAt! > 0 && pages[1].foldAt === 0);
  assert.deepEqual(telegramPages('Short.'), [{ text: 'Short.' }]);
  assert.ok(telegramPages(long, { fold: false }).every((p) => p.foldAt === undefined));
  assert.equal(telegramPages('🐶'.repeat(3000)).map((p) => p.text).join(''), '🐶'.repeat(3000), 'emoji are not split');

  const a = app();
  a.config.update((c) => ({ ...c, telegram: { token: TOKEN, chatId: 10, session: {} } }));
  const calls: any[] = [];
  let refuse = true;
  const remote = new TelegramRemote(a.core, a.config, (async (_url: string, init: any) => {
    const body = JSON.parse(init.body);
    calls.push(body);
    if (body.entities && refuse) { refuse = false; return new Response(JSON.stringify({ ok: false, description: "Bad Request: can't parse entities" }), { status: 400 }); }
    return new Response(JSON.stringify({ ok: true, result: { message_id: 1 } }));
  }) as any);
  const settle = async () => { for (let i = 0; i < 60; i++) await new Promise((r) => setImmediate(r)); };
  a.core.emit('push', { threadId: 'x', botName: 'Deal', text: long, askApproval: false });
  await settle();
  const sent = calls.filter((c) => c.text);
  assert.ok(sent[0].entities && !sent[1].entities && sent[1].text === sent[0].text, 'a refused fold is sent plain');
  const last = sent.at(-1);
  assert.deepEqual(last.entities, [{ type: 'expandable_blockquote', offset: 0, length: last.text.length }]);
  assert.ok(sent.map((c) => c.text).join('').includes('Line 399'));

  calls.length = 0;
  a.core.emit('push', { threadId: 'x', botName: 'Deal', text: long, askApproval: true });
  await settle();
  const ask = calls.filter((c) => c.text);
  assert.ok(ask.length > 1 && ask.every((c) => !c.entities), 'what needs an OK is never folded');
  const buttons = ask.map((c) => JSON.stringify(c.reply_markup || '').includes('approve'));
  assert.deepEqual(buttons, ask.map((_, i) => i === ask.length - 1), 'the buttons come after all of it');
  assert.deepEqual(a.config.read().telegram!.outbox, []);
  remote.disconnect();
});
