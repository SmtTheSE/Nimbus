import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { RemoteConfigFile } from '../backend/remote/config.ts';
import { RemoteCore } from '../backend/remote/core.ts';
import { IMessageRemote, SELF_MARK } from '../backend/remote/imessage.ts';
import { bodyText, cleanHandle, runProgram, type Run } from '../backend/remote/imessage-db.ts';

const MAC = 'nimbus@example.com';
const PHONE = '+15550100';
const skip = process.platform === 'darwin' ? false : 'needs macOS sqlite3';

/** An archived string as Messages keeps it, long or short. */
function archived(text: string): Buffer {
  const t = Buffer.from(text);
  const size = t.length < 0x80 ? Buffer.from([t.length]) : Buffer.from([0x81, t.length & 255, t.length >> 8]);
  return Buffer.concat([Buffer.from('\x04\x0bstreamtyped', 'latin1'), Buffer.from('NSString'), Buffer.from([0x01, 0x94, 0x84, 0x01, 0x2b]), size, t, Buffer.from([0x86, 0x84])]);
}

/** A Messages history with the real table layout, a fake Messages app, and a phone that texts. */
function mac({ slowMs = 5000 } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nimbus-imessage-'));
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'nimbus-imessage-home-'));
  const file = path.join(dir, 'chat.db');
  const sql = (q: string) => execFileSync('/usr/bin/sqlite3', ['-cmd', '.timeout 5000', file, q]).toString().trim();
  sql(`PRAGMA journal_mode=WAL;
    CREATE TABLE message (ROWID INTEGER PRIMARY KEY, text TEXT, attributedBody BLOB, is_from_me INT, service TEXT, date INT, item_type INT DEFAULT 0, associated_message_type INT DEFAULT 0, cache_has_attachments INT DEFAULT 0, account TEXT, error INT DEFAULT 0);
    CREATE TABLE chat (ROWID INTEGER PRIMARY KEY, guid TEXT, style INT, chat_identifier TEXT, service_name TEXT, last_addressed_handle TEXT);
    CREATE TABLE chat_message_join (chat_id INT, message_id INT);
    CREATE TABLE attachment (ROWID INTEGER PRIMARY KEY, filename TEXT, transfer_name TEXT, transfer_state INT);
    CREATE TABLE message_attachment_join (message_id INT, attachment_id INT);
    INSERT INTO message (text, is_from_me, service, date, account) VALUES ('private old words', 1, 'iMessage', 0, 'E:old-owner@example.com');`);
  const chats = new Map<string, number>();
  const sent: string[] = [];
  const flags = { disk: true, automation: true, attach: true };
  const text = (from: string, words: string, o: { mine?: boolean; service?: string; style?: number; agoS?: number; file?: string } = {}) => {
    const key = `${from}|${o.style ?? 45}`;
    if (!chats.has(key)) {
      chats.set(key, chats.size + 1);
      sql(`INSERT INTO chat VALUES (${chats.size}, 'any;-;${from}', ${o.style ?? 45}, '${from}', 'iMessage', '${MAC}');`);
    }
    const date = BigInt(Math.floor(Date.now() / 1000) - (o.agoS || 0) - 978307200) * 1000000000n;
    return Number(
      sql(`INSERT INTO message (text, attributedBody, is_from_me, service, date, cache_has_attachments) VALUES (NULL, x'${archived(words).toString('hex')}', ${o.mine ? 1 : 0}, '${o.service || 'iMessage'}', ${date}, ${o.file ? 1 : 0});
      INSERT INTO chat_message_join VALUES (${chats.get(key)}, last_insert_rowid());
      ${o.file ? `INSERT INTO attachment (filename, transfer_name, transfer_state) VALUES ('${o.file}', '${path.basename(o.file)}', 5); INSERT INTO message_attachment_join VALUES ((SELECT MAX(ROWID) FROM message), last_insert_rowid());` : ''}
      SELECT MAX(ROWID) FROM message;`),
    );
  };
  const run: Run = async (cmd, args, ms) => {
    if (cmd.endsWith('sqlite3')) return flags.disk ? runProgram(cmd, args, ms) : { code: 1, stdout: '', stderr: 'Error: unable to open database: authorization denied' };
    if (!flags.automation) return { code: 1, stdout: '', stderr: 'execution error: Not authorized to send Apple events to Messages. (-1743)' };
    if (args.length === 2) return { code: 0, stdout: `E:${MAC}\n`, stderr: '' };
    const [, script, chat, what] = args;
    sent.push(what);
    const to = chat.split(';').pop()!;
    if (script.includes('POSIX file')) {
      if (flags.attach) text(to, '', { mine: true, file: what });
    } else if (to === MAC) {
      // Your own chat keeps both sides of what Nimbus sends
      text(to, what, { mine: true });
      text(to, what);
    }
    return { code: 0, stdout: '', stderr: '' };
  };

  const runs: string[] = [];
  const notes: string[] = [];
  const hold = { ms: 0, pending: false };
  const resolved: [string, string][] = [];
  const pending: { id: string; toolName: string; serverId: string; createdAt: string }[] = [];
  const threads: { id: string; projectId: string; messages: { role: string; content: string }[] }[] = [];
  let reply = (prompt: string) => `Done: ${prompt}`;
  const core = new RemoteCore({
    store: {
      dataDir: dir,
      getState: () => ({ projects: [{ id: 'p1', name: 'Inbox' }], threads, activeProjectId: 'p1' }),
      createThread: (projectId: string) => (threads.push({ id: `t${threads.length + 1}`, projectId, messages: [] }), threads.at(-1)!),
    },
    orchestrator: Object.assign(new EventEmitter(), {
      activeRuns: new Map(),
      agBot: { getSession: () => null },
      cancelActiveRun: () => ({ stopped: true }),
      async runPrompt(i: { prompt: string; threadId?: string; note?: string }) {
        runs.push(i.prompt);
        notes.push(i.note || '');
        if (hold.ms) await new Promise((r) => setTimeout(r, hold.ms));
        return { ok: true, threadId: i.threadId, assistantMsg: { content: reply(i.prompt) }, ...(hold.pending ? { pending: true } : {}) };
      },
    }),
    mcpHub: Object.assign(new EventEmitter(), { getSnapshot: () => ({ pendingApprovals: pending }), resolveApproval: (id: string, d: string) => (resolved.push([id, d]), true) }),
    home,
  } as never);
  const clock = { add: 0 };
  const config = new RemoteConfigFile(dir);
  const make = (platform = 'darwin') => new IMessageRemote(core, config, { run, platform, dbFile: file, inbox: path.join(dir, 'inbox'), pollMs: 100_000, fileCheckMs: 20, claimMs: 60, slowMs, pace: 0, now: () => Date.now() + clock.add });
  const remote = make();
  /** Looks at Messages until nothing more happens. */
  const settle = async (r = remote) => {
    for (let quiet = 0, last = -1; quiet < 3; ) {
      await r.tick();
      await new Promise((res) => setTimeout(res, 40));
      quiet = sent.length + runs.length === last ? quiet + 1 : 0;
      last = sent.length + runs.length;
    }
  };
  const pair = async (from = PHONE, mine = false) => {
    const { code } = await remote.connect();
    text(from, code!, { mine });
    await settle();
    assert.equal(remote.status().paired, true);
    sent.length = 0;
  };
  return { dir, home, remote, make, text, settle, pair, sent, runs, notes, hold, resolved, pending, flags, clock, core, config, setReply: (f: typeof reply) => (reply = f), sql };
}

test('the words of a message are read from its archived form, short, long and not Latin', () => {
  for (const t of ['hi', 'x'.repeat(127), 'y'.repeat(300), 'Chào buổi sáng ☁️']) assert.equal(bodyText(archived(t).toString('hex')), t);
  assert.equal(bodyText(''), '');
  assert.equal(bodyText('00ff4e53537472696e67'), '');
  assert.equal(cleanHandle('E:Me@Example.com'), 'me@example.com');
  assert.equal(cleanHandle('P:+1 (555) 0100'), '+15550100');
  assert.equal(cleanHandle('iMessage account'), '');
});

test('only a one-to-one iMessage with the code pairs; everything else is passed over in silence', { skip }, async (t) => {
  const m = mac();
  t.after(() => m.remote.stop());
  const s = await m.remote.connect();
  assert.match(s.code!, /^\d{6}$/);
  assert.equal(s.address, MAC);
  m.text(PHONE, s.code!, { service: 'SMS' });
  m.text('chat123', s.code!, { style: 43 });
  m.text(PHONE, 'hello there');
  m.text(PHONE, `my code is ${s.code}`);
  await m.settle();
  assert.equal(m.remote.status().paired, false);
  assert.deepEqual(m.sent, []);
  m.text(PHONE, s.code!);
  await m.settle();
  assert.equal(m.remote.status().who, PHONE);
  assert.match(m.sent[0], /^Connected\./);
  m.sent.length = 0;
  m.text('+15550199', 'read my mail');
  m.text(PHONE, 'read my mail', { service: 'SMS' });
  await m.settle();
  assert.deepEqual([m.sent, m.runs], [[], []]);
  m.text(PHONE, 'read my mail');
  await m.settle();
  assert.deepEqual([m.sent, m.runs], [['Done: read my mail'], ['read my mail']]);
  assert.doesNotMatch(fs.readFileSync(m.config.file, 'utf8'), /hello there|private old words/);
});

test('the address is the account signed in now, never an older one from history', { skip }, async (t) => {
  const m = mac();
  t.after(() => m.remote.stop());
  assert.equal((await m.remote.connect()).address, MAC);
  assert.deepEqual(m.config.read().imessage!.addresses, [MAC]);
});

test('a code sent to somebody else is cancelled, and they cannot use it', { skip }, async (t) => {
  const m = mac();
  t.after(() => m.remote.stop());
  const { code } = await m.remote.connect();
  m.text('old-owner@example.com', code!, { mine: true });
  await m.settle();
  assert.equal(m.remote.status().paired, false);
  assert.notEqual(m.remote.status().code, code);
  assert.match(m.remote.status().error!, /went to old-owner@example\.com/);
  m.text('old-owner@example.com', code!);
  await m.settle();
  assert.equal(m.remote.status().paired, false);
  assert.deepEqual(m.sent, []);
  // Sent on at once by the other person: the first text still gives it away
  const next = m.remote.status().code!;
  m.text('old-owner@example.com', next, { mine: true, agoS: 8 });
  m.text('old-owner@example.com', next);
  await m.settle();
  assert.equal(m.remote.status().paired, false);
});

test('texting your own phone number, which Messages does not list, still counts as texting yourself', { skip }, async (t) => {
  const m = mac();
  t.after(() => m.remote.stop());
  const { code } = await m.remote.connect();
  m.text(PHONE, code!, { mine: true });
  m.text(PHONE, code!);
  await m.settle();
  assert.equal(m.config.read().imessage!.self, true);
  assert.equal(m.sent.length, 1);
  assert.ok(m.sent[0].startsWith(SELF_MARK));
});

test('Nimbus never answers a copy of its own reply', { skip }, async (t) => {
  const m = mac();
  t.after(() => m.remote.stop());
  await m.pair();
  m.text(PHONE, 'hi');
  await m.settle();
  m.text(PHONE, 'Done: hi');
  await m.settle();
  assert.deepEqual(m.runs, ['hi']);
  m.text(PHONE, 'Done: hi', { agoS: 30 });
  await m.settle();
  assert.equal(m.runs.length, 2, 'the same words typed at another moment are a message');
  assert.equal(m.config.read().imessage!.self, true);
});

test('wrong codes change the code, and an unused code runs out', { skip }, async (t) => {
  const m = mac();
  t.after(() => m.remote.stop());
  const first = (await m.remote.connect()).code!;
  const bad = first === '111111' ? '222222' : '111111';
  for (let n = 0; n < 5; n++) m.text(PHONE, bad);
  await m.settle();
  assert.notEqual(m.remote.status().code, first);
  m.text(PHONE, first);
  await m.settle();
  assert.equal(m.remote.status().paired, false);
  m.clock.add = 11 * 60_000;
  await m.remote.tick();
  assert.equal(m.remote.status().on, false);
  assert.match(m.remote.status().error!, /ran out/);
});

test('texting yourself: one answer per message, never an answer to itself', { skip }, async (t) => {
  const m = mac();
  t.after(() => m.remote.stop());
  await m.pair(MAC, true);
  for (const mine of [true, false]) m.text(MAC, 'what is next', { mine });
  await m.settle();
  assert.deepEqual(m.runs, ['what is next']);
  assert.deepEqual(m.sent, [`${SELF_MARK}Done: what is next`]);
});

test('texting yourself: a plain yes is not enough, it must carry the number from the question', { skip }, async (t) => {
  const m = mac();
  t.after(() => m.remote.stop());
  await m.pair(MAC, true);
  m.pending.push({ id: 'a1', toolName: 'send_mail', serverId: 'gmail', createdAt: '' });
  m.text(MAC, '/status', { mine: true });
  await m.settle();
  const code = /yes (\d{4})/.exec(m.sent.at(-1)!)![1];
  m.text(MAC, 'yes', { mine: true });
  await m.settle();
  assert.deepEqual(m.resolved, []);
  m.text(MAC, `Yes ${code}`, { mine: true });
  await m.settle();
  assert.deepEqual(m.resolved, [['a1', 'allow']]);
});

test('yes only allows the step the phone was shown', { skip }, async (t) => {
  const m = mac();
  t.after(() => m.remote.stop());
  await m.pair();
  m.pending.push({ id: 'a1', toolName: 'send_mail', serverId: 'gmail', createdAt: '' });
  m.text(PHONE, 'yes');
  await m.settle();
  assert.deepEqual(m.resolved, []);
  assert.match(m.sent.at(-1)!, /send_mail[\s\S]*Reply "yes" or "no"/);
  m.pending[0] = { ...m.pending[0], id: 'a2', toolName: 'delete_file' };
  m.text(PHONE, 'ok');
  await m.settle();
  assert.deepEqual(m.resolved, []);
  assert.match(m.sent.at(-1)!, /delete_file/);
  m.text(PHONE, 'Yes.');
  await m.settle();
  assert.deepEqual(m.resolved, [['a2', 'allow']]);
  m.pending.length = 0;
  m.text(PHONE, 'yes');
  await m.settle();
  assert.equal(m.runs.at(-1), 'yes', 'with nothing to allow, yes is an answer to the bot');
});

test('missing permissions are named, and a reply that could not go is sent after a restart', { skip }, async (t) => {
  const m = mac();
  m.flags.disk = false;
  await assert.rejects(m.remote.connect(), /Full Disk Access/);
  assert.equal(m.remote.status().needs, 'disk');
  assert.equal(m.remote.status().on, false);
  m.flags.disk = true;
  m.flags.automation = false;
  await assert.rejects(m.remote.connect(), /Automation/);
  assert.equal(m.remote.status().needs, 'automation');
  m.flags.automation = true;
  await m.pair();
  m.flags.automation = false;
  m.text(PHONE, 'brief me');
  await m.settle();
  assert.equal(m.remote.status().needs, 'automation');
  m.remote.stop();
  m.flags.automation = true;
  const again = m.make();
  t.after(() => again.stop());
  await m.settle(again);
  assert.deepEqual(m.sent, ['Done: brief me']);
  await assert.rejects(m.make('win32').connect(), /on a Mac/);
});

test('an old message is not run late, and a flood is stopped', { skip }, async (t) => {
  const m = mac();
  t.after(() => m.remote.stop());
  await m.pair();
  m.text(PHONE, 'delete the drafts', { agoS: 3600 });
  await m.settle();
  assert.deepEqual(m.runs, []);
  assert.match(m.sent[0], /was closed when you sent "delete the drafts"/);
  m.sent.length = 0;
  for (let n = 0; n < 30; n++) m.text(PHONE, '/bots');
  await m.settle();
  assert.equal(m.sent.filter((x) => /Too many messages/.test(x)).length, 1);
  assert.ok(m.sent.length <= 21);
});

test('files go both ways, and one Messages drops is said, not lost', { skip }, async (t) => {
  const m = mac();
  t.after(() => m.remote.stop());
  await m.pair();
  const photo = path.join(m.dir, 'IMG_1.HEIC');
  fs.writeFileSync(photo, 'pixels');
  m.text(PHONE, 'what is this', { file: photo });
  await m.settle();
  assert.equal(fs.readFileSync(path.join(m.dir, 'inbox', 'IMG_1.HEIC'), 'utf8'), 'pixels');
  assert.match(m.runs[0], /IMG_1\.HEIC[\s\S]*what is this/);
  const report = path.join(m.home, 'report.pdf');
  fs.writeFileSync(report, 'pdf');
  m.setReply(() => `Saved it at \`${report}\``);
  m.sent.length = 0;
  m.text(PHONE, 'make a report');
  await m.settle();
  assert.equal(m.sent.at(-1), fs.realpathSync(report));
  m.flags.attach = false;
  m.text(PHONE, 'again');
  await m.settle();
  assert.match(m.sent.at(-1)!, /would not attach report\.pdf/);
});

test('after pairing Nimbus sends its contact card, and again for /contact; never into your own chat', { skip }, async (t) => {
  const m = mac();
  t.after(() => m.remote.stop());
  const { code } = await m.remote.connect();
  m.text(PHONE, code!);
  await m.settle();
  const card = path.join(m.dir, 'Nimbus.vcf');
  assert.match(m.sent[0], /^Connected/);
  assert.match(m.sent[1], /tap the card below/);
  assert.equal(m.sent[2], card);
  const text = fs.readFileSync(card, 'utf8');
  assert.match(text, /^BEGIN:VCARD\r\nVERSION:3\.0\r\n/);
  assert.match(text, /\r\nFN:Nimbus\r\n/);
  assert.ok(text.includes(`EMAIL;TYPE=INTERNET:${MAC}\r\n`));
  assert.ok(!text.includes(PHONE) && !text.includes('old-owner'), 'only the address of this Mac');
  assert.match(text, /PHOTO;ENCODING=b;TYPE=PNG:iVBOR/);
  assert.ok(text.split('\r\n').every((l) => l.length <= 75));
  m.sent.length = 0;
  m.text(PHONE, '/contact');
  await m.settle();
  assert.equal(m.sent[1], card);
  assert.deepEqual(m.runs, []);

  const own = mac();
  t.after(() => own.remote.stop());
  await own.pair(MAC, true);
  own.text(MAC, '/contact', { mine: true });
  own.text(MAC, '/contact');
  await own.settle();
  assert.equal(own.sent.length, 1);
  assert.match(own.sent[0], /texting yourself/);
});

test('an answer comes as a few bubbles, and the bot is told it is texting and whose address is whose', { skip }, async (t) => {
  const m = mac();
  t.after(() => m.remote.stop());
  await m.pair();
  m.setReply(() => 'You are free after 3.\n\nWant me to book it?');
  m.text(PHONE, 'am I free today');
  await m.settle();
  assert.deepEqual(m.sent, ['You are free after 3.', 'Want me to book it?']);
  assert.match(m.notes[0], /texting you from my iPhone/);
  assert.ok(m.notes[0].includes(`you text from ${MAC} and I text from ${PHONE}`));
  assert.ok(!fs.readFileSync(m.config.file, 'utf8').includes('texting you'), 'the note is never saved');
});

test('a slow answer is marked seen once; a quick one is not', { skip }, async (t) => {
  const m = mac({ slowMs: 30 });
  t.after(() => m.remote.stop());
  await m.pair();
  m.hold.ms = 250;
  m.text(PHONE, 'plan my week');
  await m.settle();
  await new Promise((r) => setTimeout(r, 300));
  await m.settle();
  assert.equal(m.sent.length, 2);
  assert.match(m.sent[0], /Seen/);
  assert.equal(m.sent[1], 'Done: plan my week');
});

test('a question asked in the middle of a job gets its answer', { skip }, async (t) => {
  const m = mac();
  t.after(() => m.remote.stop());
  await m.pair();
  m.hold.pending = true;
  m.setReply(() => 'About halfway.');
  m.text(PHONE, 'how is it going');
  await m.settle();
  assert.equal(m.sent[0], 'About halfway.');
});
