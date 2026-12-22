import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { engineModels, heldStepFor, httpPortFromLog, isSignInError, lsTokenFrom, optionFor, pluginPlatformKey, pluginsToSeed, splitLines } from '../backend/antigravity-bot/acp-protocol.ts';
import { fromHeadlessEngine, hookReplyText } from '../backend/antigravity-bot/hook-reply.ts';
import { findPendingApproval } from '../backend/antigravity-bot/approvals.ts';
import { AcpEngine, restartDelay, seedPluginBinaries } from '../backend/antigravity-bot/acp-engine.ts';

/**
 * Nimbus's own Antigravity engine (`agy acp`): bots run without the Antigravity app open. The pure
 * rules, the engine against a fake `agy acp`, and a whole bot turn (with an approval) on it.
 */

const FAKE_AGY = path.join(path.dirname(fileURLToPath(import.meta.url)), 'helpers', 'fake-agy.mjs');
const tmp = (prefix: string) => fs.mkdtempSync(path.join(os.tmpdir(), prefix));

// ---- pure rules ---------------------------------------------------------------------------------

test('messages are read whole lines at a time; a half line waits for the rest', () => {
  assert.deepEqual(splitLines('{"a":1}\n{"b"'), { lines: ['{"a":1}'], rest: '{"b"' });
  assert.deepEqual(splitLines('{"a":1}\r\n\n{"b":2}\n'), { lines: ['{"a":1}', '{"b":2}'], rest: '' });
});

test('a held command reads as the held step the bot already understands', () => {
  const step = heldStepFor(
    {
      sessionId: 's1',
      toolCall: { toolCallId: 'call_7', name: 'run_command', title: 'gmail mutate send --to bob@example.com', args: { CommandLine: 'gmail mutate send --to bob@example.com' } },
      options: [{ optionId: 'allow', kind: 'allow_once' }, { optionId: 'deny', kind: 'reject_once' }],
      _meta: { antigravity: { autoReview: { trigger: { type: 'force_ask_hook', detail: 'Nimbus asks before the bot can send email.' } } } },
    },
    1000001,
  );
  const found = findPendingApproval([step]);
  assert.equal(found?.action, 'command');
  assert.equal(found?.target, 'gmail mutate send --to bob@example.com');
  assert.equal(found?.stepIndex, 1000001);
  assert.equal(found?.trajectoryId, 'call_7');
  assert.equal(found?.reason, 'Nimbus asks before the bot can send email.');
});

test('a held MCP tool reads as server/tool; anything else by its name and title', () => {
  const mcp = findPendingApproval([heldStepFor({ toolCall: { name: 'mcp_tool', args: { ServerName: 'nimbus-hub', ToolName: 'mail_send' } } }, 5)]);
  assert.deepEqual([mcp?.action, mcp?.target], ['mcp', 'nimbus-hub/mail_send']);
  const google = findPendingApproval([heldStepFor({ toolCall: { name: 'call_mcp_tool', args: { ServerName: 'nimbus-os-control', ToolName: 'os_google_read', Arguments: { app: 'gdrive', account: 'a@x.com' } } } }, 5)]);
  assert.deepEqual(google?.args, { app: 'gdrive', account: 'a@x.com' }); // which account is asked for
  const other = findPendingApproval([heldStepFor({ toolCall: { name: 'write_to_file', title: 'Write notes.md', args: { TargetFile: '/tmp/notes.md' } } }, 6)]);
  assert.deepEqual([other?.action, other?.target], ['write_to_file', 'Write notes.md']);
});

test('the answer picks the matching option: once, for the conversation, or no', () => {
  const opts = [{ optionId: 'a1', kind: 'allow_once' }, { optionId: 'a2', kind: 'allow_always' }, { optionId: 'r1', kind: 'reject_once' }];
  assert.equal(optionFor(opts, true), 'a1');
  assert.equal(optionFor(opts, true, true), 'a2');
  assert.equal(optionFor(opts, false), 'r1');
  assert.equal(optionFor([{ optionId: 'allow', kind: 'allow_once' }], true, true), 'allow', 'no "always" offered: once');
  assert.equal(optionFor([{ optionId: 'deny' }], false), 'deny');
  assert.equal(optionFor([], true), null);
});

test('the engine language server port comes from its log; the HTTPS one is not it', () => {
  const log = 'Language server listening on random port at 60246 for HTTPS (gRPC)\nLanguage server listening on random port at 60247 for HTTP\n';
  assert.equal(httpPortFromLog(log), 60247);
  assert.equal(httpPortFromLog('listening on random port at 60246 for HTTPS (gRPC)'), null);
  assert.equal(httpPortFromLog(''), null);
});

test('plugin binaries are copied only when the app copy is exactly the pinned one and the engine copy is not', () => {
  const pin = 'a'.repeat(64);
  assert.deepEqual(
    pluginsToSeed([
      { name: 'gmail', expected: pin, appDigest: pin, engineDigest: null },
      { name: 'gdrive', expected: pin, appDigest: pin, engineDigest: pin },
      { name: 'gdocs', expected: pin, appDigest: 'b'.repeat(64), engineDigest: null },
      { name: 'gsheets', expected: null, appDigest: pin, engineDigest: null },
      { name: 'gcalendar', expected: pin, appDigest: pin, engineDigest: 'c'.repeat(64) },
    ]),
    ['gmail', 'gcalendar'],
  );
  assert.equal(pluginPlatformKey('darwin', 'arm64'), 'darwin_arm64');
  assert.equal(pluginPlatformKey('win32', 'x64'), 'windows_amd64');
  assert.equal(pluginPlatformKey('win32', 'arm64'), 'windows_arm64');
  assert.equal(pluginPlatformKey('sunos', 'x64'), null);
});

test('models and sign-in errors are read from the engine', () => {
  assert.deepEqual(engineModels({ models: { availableModels: [{ modelId: 'gemini-4-neon-high' }, { modelId: 7 }, {}] } }), ['gemini-4-neon-high']);
  assert.deepEqual(engineModels(null), []);
  assert.equal(isSignInError('error getting token source: You are not logged into Antigravity.'), true);
  assert.equal(isSignInError('model overloaded'), false);
});

test('hook reply: the app gets {} for no opinion, the engine gets nothing (it reads {} as deny)', () => {
  const app = { artifactDirectoryPath: '/Users/a/.gemini/antigravity/brain/1' };
  const engine = { artifactDirectoryPath: '/Users/a/.gemini/antigravity-cli/brain/1' };
  const win = { transcriptPath: 'C:\\Users\\a\\.gemini\\antigravity-cli\\brain\\1\\.system_generated\\logs\\transcript_full.jsonl' };
  assert.equal(fromHeadlessEngine(engine), true);
  assert.equal(fromHeadlessEngine(win), true, 'Windows paths');
  assert.equal(fromHeadlessEngine(app), false);
  assert.equal(fromHeadlessEngine(JSON.stringify(win)), true, 'raw payload text, escaped backslashes');
  assert.equal(hookReplyText(app, null), '{}');
  assert.equal(hookReplyText(engine, null), '');
  const allowed = { decision: 'allow' as const, code: 'always', reason: 'Allowed.', agentReason: 'Allowed.' };
  assert.equal(hookReplyText(app, allowed), '{}');
  assert.equal(hookReplyText(engine, allowed), '', 'nothing to stop: the engine\'s own review decides');
  assert.deepEqual(JSON.parse(hookReplyText(engine, { ...allowed, code: 'standing' })), { decision: 'allow', reason: 'Allowed.' });
  const ask = { decision: 'ask' as const, code: 'ask', reason: 'Nimbus asks first.', agentReason: 'Nimbus asks first.' };
  assert.deepEqual(JSON.parse(hookReplyText(engine, ask)), { decision: 'force_ask', reason: 'Nimbus asks first.' }, 'force_ask: plain ask can be waved through by auto review');
  assert.deepEqual(JSON.parse(hookReplyText(app, { decision: 'deny', code: 'never', reason: 'No.', agentReason: 'Not allowed.' }, ' (locked)')), { decision: 'deny', reason: 'Not allowed. (locked)' });
});

// ---- the engine against a fake `agy acp` --------------------------------------------------------

let cliHome: string;
let appHome: string;
const engines: AcpEngine[] = [];
const makeEngine = (env: Record<string, string> = {}) => {
  const e = new AcpEngine({ command: process.execPath, args: [FAKE_AGY], cliHome, env: { ...process.env, FAKE_AGY_HOME: cliHome, ...env }, startTimeoutMs: 5000 });
  engines.push(e);
  return e;
};
const until = async <T,>(fn: () => T | Promise<T>, ms = 4000): Promise<NonNullable<T>> => {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    const v = await fn();
    if (v) return v;
    await new Promise((r) => setTimeout(r, 15));
  }
  throw new Error('timed out');
};
const transcriptOf = (id: string) => fs.readFileSync(path.join(cliHome, 'brain', id, '.system_generated', 'logs', 'transcript.jsonl'), 'utf8');

before(() => {
  cliHome = tmp('agy-cli-');
  appHome = tmp('agy-app-');
  process.env.NIMBUS_ANTIGRAVITY_HOME = appHome;
  process.env.NIMBUS_ANTIGRAVITY_CLI_HOME = cliHome;
  process.env.NIMBUS_BOT_DEBUG = '0';
});

after(async () => {
  await Promise.all(engines.map((e) => e.stop()));
});

test('a conversation runs on the engine: running while the turn lasts, idle after, on the model asked for', async () => {
  const engine = makeEngine();
  const created = await engine.createConversation({ model: 'gemini-4-neon-high' });
  const id = created.conversation.id;
  assert.ok(engine.owns(id));
  assert.equal(engine.lsVersion, '9.9.9');
  await engine.sendFollowUp(id, 'SLOW hello');
  assert.equal((await engine.getConversation(id)).state?.runState, 'RUN_STATE_RUNNING');
  await until(async () => (await engine.getConversation(id)).state?.runState === 'RUN_STATE_IDLE');
  assert.match(transcriptOf(id), /"model":"gemini-4-neon-high"/);
  assert.match(transcriptOf(id), /echo: SLOW hello/);

  await engine.sendFollowUp(id, 'again', { model: 'gemini-4-hydrogen-low' });
  await until(() => /echo: again/.test(transcriptOf(id)));
  assert.match(transcriptOf(id).split('\n').filter(Boolean).at(-1)!, /gemini-4-hydrogen-low/, 'the next message runs on the new model, same conversation');
  assert.equal(await engine.canSetModel('gemini-4-neon-high'), true);
  assert.equal(await engine.canSetModel('no-such-model'), false);
});

test('a held action waits for the answer; "no, do this instead" goes in as the next message', async () => {
  const engine = makeEngine();
  const id = (await engine.createConversation({})).conversation.id;
  await engine.sendFollowUp(id, 'RUN gmail mutate send --to bob@example.com');
  const steps = await until(async () => {
    const s = await engine.getSteps(id);
    return s.length ? s : null;
  });
  const held = findPendingApproval(steps)!;
  assert.equal(held.target, 'gmail mutate send --to bob@example.com');
  assert.equal((await engine.getConversation(id)).state?.runState, 'RUN_STATE_RUNNING', 'held: still running');
  await engine.respondToPermission({ conversationId: id, trajectoryId: held.trajectoryId, stepIndex: held.stepIndex, allow: false, denyInstruction: 'The user said no, and instead: save it as a draft' });
  await until(() => /echo: The user said no, and instead: save it as a draft/.test(transcriptOf(id)));
  assert.match(transcriptOf(id), /I did not run it/);
  assert.doesNotMatch(transcriptOf(id), /ran gmail/);
  await until(async () => (await engine.getConversation(id)).state?.runState === 'RUN_STATE_IDLE');
});

test('an answer to a wait the engine lost when it restarted goes in as a message', async () => {
  const first = makeEngine();
  const id = (await first.createConversation({})).conversation.id;
  await first.sendFollowUp(id, 'RUN gmail mutate send --to bob@example.com');
  const held = findPendingApproval(await until(async () => {
    const s = await first.getSteps(id);
    return s.length ? s : null;
  }))!;
  await first.stop(); // Nimbus quit while the card was showing

  const second = makeEngine();
  await second.respondToPermission({ conversationId: id, trajectoryId: held.trajectoryId, stepIndex: held.stepIndex, allow: false, denyInstruction: 'The user said no, and instead: save it as a draft' });
  await until(() => /echo: The user said no, and instead: save it as a draft/.test(transcriptOf(id)));
  await until(async () => (await second.getConversation(id)).state?.runState === 'RUN_STATE_IDLE');
  await second.respondToPermission({ conversationId: id, trajectoryId: held.trajectoryId, stepIndex: held.stepIndex, allow: true });
  await until(() => /echo: The user approved the action you asked about/.test(transcriptOf(id)));
  await assert.rejects(second.respondToPermission({ conversationId: '11111111-2222-3333-4444-555555555555', trajectoryId: '', stepIndex: 1, allow: true }), /no longer waiting/);
});

test('stopping a turn answers anything held and ends the run', async () => {
  const engine = makeEngine();
  const id = (await engine.createConversation({})).conversation.id;
  await engine.sendFollowUp(id, 'RUN rm -rf ~/Documents');
  await until(async () => (await engine.getSteps(id)).length > 0);
  await engine.cancel(id);
  assert.deepEqual(await engine.getSteps(id), []);
  await until(async () => (await engine.getConversation(id)).state?.runState === 'RUN_STATE_IDLE');
  assert.doesNotMatch(transcriptOf(id), /ran rm/);
});

test('after the engine restarts, a conversation is loaded back and goes on', async () => {
  const first = makeEngine();
  const id = (await first.createConversation({})).conversation.id;
  await first.sendFollowUp(id, 'remember the word tangerine');
  await until(() => /tangerine/.test(transcriptOf(id)));
  await first.stop();
  assert.equal(first.running, false);

  const second = makeEngine();
  assert.ok(second.owns(id), 'its folder says it is the engine\'s');
  await second.sendFollowUp(id, 'what was the word');
  await until(() => /echo: what was the word/.test(transcriptOf(id)));
  assert.equal(second.owns('11111111-2222-3333-4444-555555555555'), false);
});

test('a crashed engine starts again on the next call', async () => {
  const engine = makeEngine();
  await engine.ping();
  const pid = engine.pid!;
  process.kill(pid, 'SIGKILL');
  await until(() => !engine.running);
  await engine.ping();
  assert.ok(engine.running);
  assert.notEqual(engine.pid, pid);
});

test('account reads go to the engine\'s own language server', async () => {
  const engine = makeEngine();
  await engine.ping();
  const status = await engine.getUserStatus(); // no conversation yet: the engine brings its language server up
  assert.equal(status.userStatus.name, 'Fake User');
});

test('engines from 1.6.1 on ask local programs for a token: Nimbus sends the one its own engine wrote', async () => {
  const status = await makeEngine({ FAKE_AGY_TOKEN: 'tok-1' }).getUserStatus();
  assert.equal(status.userStatus.name, 'Fake User');
  const file = JSON.stringify({ pid: 7, httpPort: 4000, csrfToken: 'tok' });
  assert.equal(lsTokenFrom(file, 7, 4000), 'tok');
  assert.equal(lsTokenFrom(file, 8, 4000), null, 'another engine');
  assert.equal(lsTokenFrom(file, 7, 4001), null, 'another port');
  assert.equal(lsTokenFrom('{"pid":', 7, 4000), null, 'half written');
});

test('an engine that refuses Nimbus is not a signed-out user: bots stay ready', async () => {
  const { AntigravityBot } = await import('../backend/antigravity-bot/bot.ts');
  const bot = new AntigravityBot({ dataDir: tmp('agy-bot-'), makeEngine: async () => makeEngine({ FAKE_AGY_TOKEN: 'tok-1', FAKE_AGY_HIDE_TOKEN: '1' }) });
  try {
    const check = await bot.engineCheck();
    assert.deepEqual([check.ready, check.signedOut], [true, false]);
  } finally {
    await bot.stopAll();
  }
});

test('signed out: starting a conversation says to sign in', async () => {
  const engine = makeEngine({ FAKE_AGY_SIGNED_OUT: '1' });
  await assert.rejects(engine.createConversation({}), /Sign in to Antigravity/);
});

test('plugin binaries the app already verified are copied for the engine, others are not', async () => {
  const gemini = tmp('agy-plugins-');
  const good = Buffer.from('gmail binary');
  const sha = createHash('sha256').update(good).digest('hex');
  const write = (rel: string, data: Buffer | string) => {
    fs.mkdirSync(path.dirname(path.join(gemini, rel)), { recursive: true });
    fs.writeFileSync(path.join(gemini, rel), data);
  };
  write('config/plugins/gmail/binaries.json', JSON.stringify({ binaries: { gmail: { darwin_arm64: { sha256: sha }, windows_amd64: { sha256: sha } } } }));
  write('config/plugins/gdrive/binaries.json', JSON.stringify({ binaries: { gdrive: { darwin_arm64: { sha256: 'f'.repeat(64) } } } }));
  write('antigravity/plugin_bin/gmail/gmail', good);
  write('antigravity/plugin_bin/gdrive/gdrive', 'tampered');
  assert.deepEqual(await seedPluginBinaries({ gemini, platform: 'darwin', arch: 'arm64' }), ['gmail']);
  assert.equal(fs.readFileSync(path.join(gemini, 'antigravity-cli/plugin_bin/gmail/gmail'), 'utf8'), 'gmail binary');
  assert.equal(fs.existsSync(path.join(gemini, 'antigravity-cli/plugin_bin/gdrive/gdrive')), false, 'a copy that does not match its pin is never used');
  assert.deepEqual(await seedPluginBinaries({ gemini, platform: 'darwin', arch: 'arm64' }), [], 'nothing to do the second time');
  // Windows names the binary gmail.exe
  write('antigravity/plugin_bin/gmail/gmail.exe', good);
  assert.deepEqual(await seedPluginBinaries({ gemini, platform: 'win32', arch: 'x64' }), ['gmail']);
  assert.ok(fs.existsSync(path.join(gemini, 'antigravity-cli/plugin_bin/gmail/gmail.exe')));
});

// ---- a bot on the engine, with the Antigravity app closed ---------------------------------------

test('a bot answers and asks for approval with the Antigravity app closed', async () => {
  const { AntigravityBot } = await import('../backend/antigravity-bot/bot.ts');
  const dataDir = tmp('agy-bot-');
  const bot = new AntigravityBot({
    dataDir,
    timings: { pollMs: 15, settleTicks: 3, startGraceMs: 400, approvalCheckMs: 30, launchWaitMs: 0, retryDelayMs: 5 },
    readBackRunner: async () => ({ code: 0, stdout: '{"labelIds":["SENT"],"status":"confirmed"}', stderr: '' }),
    makeEngine: async () => makeEngine(),
    getSettings: () => ({ antigravityBotModel: 'gemini-4-hydrogen-low' }),
  });
  try {
    const first = await bot.runTurn({ threadKey: 'e1', prompt: 'hello there', botName: 'Testy', turnTimeoutMs: 4000 });
    assert.match(first.text, /echo:/);
    assert.equal((await bot.status()).source, 'engine');

    const held = await bot.runTurn({ threadKey: 'e1', prompt: 'RUN gmail mutate send --to bob@example.com', botName: 'Testy', turnTimeoutMs: 4000 });
    assert.ok(held.approval, 'sending mail waits for the user');
    assert.equal(held.reused, true, 'same conversation');
    const done = await bot.runTurn({ threadKey: 'e1', prompt: 'yes', botName: 'Testy', turnTimeoutMs: 4000 });
    assert.match(done.text, /Done: ran gmail mutate send/);
    assert.equal(bot.pendingApprovals().length, 0);
  } finally {
    await bot.stopAll();
  }
});

test('the engine going away in the middle of a job does not end the job', async () => {
  const { AntigravityBot } = await import('../backend/antigravity-bot/bot.ts');
  const bot = new AntigravityBot({
    dataDir: tmp('agy-bot-'),
    timings: { pollMs: 15, settleTicks: 3, startGraceMs: 400, approvalCheckMs: 30, launchWaitMs: 0, retryDelayMs: 300 },
    makeEngine: async () => makeEngine(),
    getSettings: () => ({ antigravityBotModel: 'gemini-4-hydrogen-low' }),
  });
  try {
    const res = await bot.runTurn({ threadKey: 'c1', prompt: 'CRASH while sorting my files', botName: 'Testy', turnTimeoutMs: 8000 });
    assert.match(res.text, /^echo: You were cut off in the middle of this job/);
    assert.equal(bot.getSession('c1')!.conversationId, res.conversationId, 'the same conversation');
  } finally {
    await bot.stopAll();
  }
});

test('closing Nimbus in the middle of a job does not wake the engine again', async () => {
  const { AntigravityBot } = await import('../backend/antigravity-bot/bot.ts');
  let made: AcpEngine | null = null;
  const bot = new AntigravityBot({
    dataDir: tmp('agy-bot-'),
    timings: { pollMs: 15, settleTicks: 3, startGraceMs: 400, approvalCheckMs: 30, launchWaitMs: 0, retryDelayMs: 300 },
    makeEngine: async () => (made = makeEngine()),
    getSettings: () => ({ antigravityBotModel: 'gemini-4-hydrogen-low' }),
  });
  const run = bot.runTurn({ threadKey: 'q1', prompt: 'RUN gmail mutate send --to a@example.com', botName: 'Testy', turnTimeoutMs: 8000 });
  const ended = assert.rejects(run);
  await until(async () => Boolean(bot.getSession('q1')?.conversationId));
  await bot.stopAll();
  await ended;
  await new Promise((r) => setTimeout(r, 150));
  assert.equal(made!.running, false);
});

// ---- kept running, and never the app ---------------------------------------------------------

test('restarts wait 1 s, doubling, at most a minute', () => {
  assert.deepEqual([1, 2, 3, 4, 7, 20].map(restartDelay), [1000, 2000, 4000, 8000, 60000, 60000]);
});

test('a warm engine starts again by itself after a crash, with its language server', async () => {
  const engine = makeEngine();
  await engine.warm();
  const pid = engine.pid!;
  process.kill(pid, 'SIGKILL');
  await until(() => engine.running && engine.pid !== pid, 5000);
  assert.ok(engine.lastError === null || /exited/.test(engine.lastError));
});

test('an engine that cannot start says why, and does not try again on every call', async () => {
  const engine = new AcpEngine({ command: path.join(cliHome, 'no-such-agy'), cliHome, startTimeoutMs: 2000 });
  engines.push(engine);
  await assert.rejects(engine.ensure());
  assert.ok(engine.lastError);
  const t = Date.now();
  await assert.rejects(engine.ensure(), (err: Error) => err.message === engine.lastError);
  assert.ok(Date.now() - t < 100, 'fails at once while it waits to retry');
});

test('signed out: Nimbus says so, and Google sign-in goes through the engine', async () => {
  const { AntigravityBot } = await import('../backend/antigravity-bot/bot.ts');
  const bot = new AntigravityBot({ dataDir: tmp('agy-bot-'), makeEngine: async () => makeEngine({ FAKE_AGY_SIGNED_OUT: '1' }) });
  try {
    const before = await bot.engineCheck();
    assert.equal(before.installed, true);
    assert.equal(before.signedOut, true);
    assert.equal(before.ready, false);
    await bot.signIn();
    const after = await bot.engineCheck();
    assert.equal(after.ready, true);
  } finally {
    await bot.stopAll();
  }
});

test('switching accounts: signed out, in to the new one, and everything read again', async () => {
  const { AntigravityBot } = await import('../backend/antigravity-bot/bot.ts');
  const cli = tmp('agy-switch-');
  const make = (env: Record<string, string>) => {
    const e = new AcpEngine({ command: process.execPath, args: [FAKE_AGY], cliHome: cli, env: { ...process.env, FAKE_AGY_HOME: cli, ...env }, startTimeoutMs: 5000 });
    engines.push(e);
    return new AntigravityBot({ dataDir: tmp('agy-bot-'), makeEngine: async () => e });
  };
  const bot = make({ FAKE_AGY_NEXT: 'new@example.com' });
  const cancelled = make({ FAKE_AGY_CANCEL: '1' });
  try {
    await bot.warm();
    assert.equal((await bot.status()).account?.email, 'fake@example.com');
    assert.deepEqual(await bot.switchAccount(), { ok: true });
    assert.equal((await bot.status()).account?.email, 'new@example.com');
    await cancelled.warm();
    assert.match((await cancelled.switchAccount()).error!, /signed out/i);
  } finally {
    await bot.stopAll();
    await cancelled.stopAll();
  }
});

test('signing out: refused while a bot works, then the engine has no account', async () => {
  const { AntigravityBot } = await import('../backend/antigravity-bot/bot.ts');
  const cli = tmp('agy-signout-');
  const e = new AcpEngine({ command: process.execPath, args: [FAKE_AGY], cliHome: cli, env: { ...process.env, FAKE_AGY_HOME: cli }, startTimeoutMs: 5000 });
  engines.push(e);
  const bot = new AntigravityBot({ dataDir: tmp('agy-bot-'), makeEngine: async () => e });
  try {
    await bot.warm();
    (bot as any)._active.add('t');
    assert.match((await bot.signOut()).error!, /working/);
    (bot as any)._active.clear();
    assert.deepEqual(await bot.signOut(), { ok: true });
    assert.equal((await bot.engineCheck()).signedOut, true);
  } finally {
    await bot.stopAll();
  }
});

test('an account switched outside Nimbus is followed, once no bot is working', async () => {
  const { AntigravityBot } = await import('../backend/antigravity-bot/bot.ts');
  const cli = tmp('agy-follow-');
  const e = new AcpEngine({ command: process.execPath, args: [FAKE_AGY], cliHome: cli, env: { ...process.env, FAKE_AGY_HOME: cli }, startTimeoutMs: 5000 });
  engines.push(e);
  const bot = new AntigravityBot({ dataDir: tmp('agy-bot-'), makeEngine: async () => e });
  const email = async () => (await bot.status()).account?.email;
  const elsewhere = (name: string, who: string) => fs.writeFileSync(path.join(cli, 'log', name), `I1211 server_oauth.go:226] OAuth: authenticated successfully as ${who}\n`);
  try {
    await bot.warm();
    assert.equal(await email(), 'fake@example.com');
    const pid = e.pid;
    elsewhere('cli-1.log', 'fake@example.com');
    assert.equal(await bot.syncAccount(), false, 'the same account');
    assert.equal(e.pid, pid, 'nothing restarted');

    fs.writeFileSync(path.join(cli, 'account'), 'two@example.com');
    elsewhere('cli-2.log', 'Two@example.com');
    (bot as any)._active.add('t');
    assert.equal(await bot.syncAccount(), false, 'a bot is working');
    assert.equal(e.pid, pid);
    (bot as any)._active.clear();
    assert.equal(await bot.syncAccount(), true);
    assert.equal(await email(), 'two@example.com');

    elsewhere('cli-3.log', 'three@example.com'); // a session whose sign-in is its own
    assert.equal(await bot.syncAccount(), false);
    const after = e.pid;
    assert.equal(await bot.syncAccount(), false);
    assert.equal(e.pid, after, 'not restarted again and again');
  } finally {
    await bot.stopAll();
  }
});

test('a chat started in the Antigravity app goes on on the engine, with its history, without opening the app', async () => {
  const { AntigravityBot } = await import('../backend/antigravity-bot/bot.ts');
  const dataDir = tmp('agy-bot-');
  const oldId = '99999999-8888-7777-6666-555555555555';
  fs.writeFileSync(path.join(dataDir, 'antigravity-bot.json'), JSON.stringify({ sessions: { old: { conversationId: oldId, model: 'gemini-4-hydrogen-low', botName: 'Testy', createdAt: new Date().toISOString(), turns: 3, deliveredStep: 5 } }, usage: {}, approvalRules: { allow: [], ask: [], deny: [] } }));
  const bot = new AntigravityBot({
    dataDir,
    timings: { pollMs: 15, settleTicks: 3, startGraceMs: 400, approvalCheckMs: 30, launchWaitMs: 0, retryDelayMs: 5 },
    makeEngine: async () => makeEngine(),
    getSettings: () => ({ antigravityBotModel: 'gemini-4-hydrogen-low' }),
  });
  try {
    const res = await bot.runTurn({ threadKey: 'old', prompt: 'and the second one?', historyContext: 'User: list my two meetings\nTesty: The first is at 9.', botName: 'Testy', turnTimeoutMs: 4000 });
    const now = bot.getSession('old')!;
    assert.notEqual(now.conversationId, oldId, 'moved to a conversation on the engine');
    assert.ok(bot.engine!.owns(now.conversationId!));
    assert.match(transcriptOf(now.conversationId!), /The first is at 9/, 'the chat history came along');
    assert.match(res.text, /echo:/);
  } finally {
    await bot.stopAll();
  }
});

test('with Antigravity not installed, the error says to install it, and the app is never opened', async () => {
  const { AntigravityBot } = await import('../backend/antigravity-bot/bot.ts');
  const bot = new AntigravityBot({ dataDir: tmp('agy-bot-'), makeEngine: async () => null });
  await assert.rejects(bot.runTurn({ threadKey: 'n', prompt: 'hi', botName: 'Testy', turnTimeoutMs: 1000 }), (err: Error & { kind?: string }) => err.kind === 'not_installed' && /not installed/.test(err.message));
  assert.equal((await bot.engineCheck()).installed, false);
});
