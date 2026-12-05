import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { FailureLimiter, fitTelegram, isTelegramToken, pairingCode, parseRemoteCommand, parseRemoteRequest, progressText, sameSecret } from '../shared/remote.ts';
import { RemoteCore } from '../backend/remote/core.ts';
import { RemoteConfigFile } from '../backend/remote/config.ts';
import { TelegramRemote, scrub } from '../backend/remote/telegram.ts';
import { WifiRemote } from '../backend/remote/wifi.ts';
import { checkSafeSvg, parseFaces, toStaticSvg } from '../shared/mascot-svg.ts';
import { pathsInReply, phoneReplyText, safeFileName, whyNotSendable } from '../shared/remote-files.ts';
import { saveUnique } from '../backend/remote/telegram.ts';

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
  const core = new RemoteCore({ store, orchestrator, mcpHub, home, screenshot });
  return { dataDir, core, config: new RemoteConfigFile(dataDir), runs, resolved, pending, orchestrator, threads, hold: (h: typeof held) => (held = h) };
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
  assert.deepEqual(seen, [{ threadId: 't9', botName: 'Research', items: [{ content: 'Read mail', status: 'in_progress' }] }]);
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
