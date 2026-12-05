import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  GEMINI_LIVE_MODEL,
  GEMINI_TRANSCRIBE_MODEL,
  VOICE_TOOL_DECLARATIONS,
  buildEphemeralTokenRequest,
  buildTranscribeRequest,
  buildVoiceSystemPrompt,
  classifyGeminiError,
  classifyVoiceDisconnect,
  extractTranscript,
  isGeminiApiKey,
  mapVoiceToolToAction,
  maskApiKey,
  parseGoAwayMs,
  scrubSecrets,
  verifyTelegramInitData,
} from '../shared/voice-remote.ts';
import { RemoteCore } from '../backend/remote/core.ts';
import { RemoteConfigFile } from '../backend/remote/config.ts';
import { TelegramRemote } from '../backend/remote/telegram.ts';
import { VoiceRemote } from '../backend/remote/voice.ts';
import { startDevServer } from '../share-service/dev-server.mjs';

const TG_TOKEN = '123456789:AAEhBP0av28fIsFakeTokenForTests_abcdef';
const GEMINI_KEY = 'AIzaSyFakeVoiceKeyForUnitTests_1234567890';

function makeApp() {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nimbus-voice-'));
  const threads: { id: string; projectId: string; messages: { role: string; content: string }[] }[] = [];
  const runs: { prompt: string; projectId?: string; threadId?: string; source: string }[] = [];
  const orchestrator = Object.assign(new EventEmitter(), {
    activeRuns: new Map<string, unknown>(),
    async runPrompt(input: { prompt: string; projectId?: string; threadId?: string; source: string }) {
      runs.push(input);
      let t = threads.find((x) => x.id === input.threadId);
      if (!t) threads.push((t = { id: `t${threads.length + 1}`, projectId: input.projectId!, messages: [] }));
      const reply = `Done: ${input.prompt}`;
      t.messages.push({ role: 'user', content: input.prompt }, { role: 'assistant', content: reply });
      return { ok: true, threadId: t.id, assistantMsg: { content: reply } };
    },
    cancelActiveRun: () => ({ stopped: false }),
  });
  const mcpHub = Object.assign(new EventEmitter(), {
    getSnapshot: () => ({ pendingApprovals: [] }),
    resolveApproval: () => true,
  });
  const store = {
    dataDir,
    getState: () => ({
      projects: [
        { id: 'p1', name: 'Inbox' },
        { id: 'p2', name: 'Research' },
      ],
      threads,
      activeProjectId: 'p1',
    }),
    createThread: (projectId: string) => {
      const t = { id: `t${threads.length + 1}`, projectId, messages: [] };
      threads.push(t);
      return t;
    },
  };
  const core = new RemoteCore({ store, orchestrator, mcpHub });
  const config = new RemoteConfigFile(dataDir);
  return { dataDir, core, config, runs };
}

test('voice key validation, masking, scrubbing, and Gemini error messages', () => {
  assert.equal(isGeminiApiKey(GEMINI_KEY), true);
  assert.equal(isGeminiApiKey('short'), false);
  assert.equal(isGeminiApiKey('has spaces inside the key string'), false);
  assert.equal(isGeminiApiKey(null), false);

  assert.equal(maskApiKey(GEMINI_KEY), 'AIza••••7890');
  assert.equal(maskApiKey(''), null);
  assert.equal(maskApiKey('tiny'), '••••••••');

  assert.equal(scrubSecrets(`failed with key ${GEMINI_KEY} and ${TG_TOKEN}`, GEMINI_KEY, TG_TOKEN), 'failed with key [redacted] and [redacted]');
  assert.equal(classifyGeminiError(403, 'API_KEY_INVALID'), 'That key was not accepted.');
  assert.equal(classifyGeminiError(429, 'RESOURCE_EXHAUSTED'), 'Free quota used up for today.');
  assert.equal(classifyGeminiError(404, 'NOT_FOUND'), 'That voice model is not available for this key right now.');

  const req = buildTranscribeRequest('T2dnUw==', 'audio/ogg');
  assert.ok(JSON.stringify(req).includes('audio/ogg'));
  assert.equal(extractTranscript({ candidates: [{ content: { parts: [{ text: '  plan my Tokyo trip  ' }] } }] }), 'plan my Tokyo trip');
  assert.equal(extractTranscript({}), '');
});

test('VoiceRemote checks the key against the Live model, stores it masked, and scrubs errors', async () => {
  const { dataDir, config } = makeApp();
  const seenUrls: string[] = [];
  const seenHeaders: Record<string, string>[] = [];
  let nextStatus = 200;
  let nextBody = JSON.stringify({ name: `models/${GEMINI_LIVE_MODEL}` });

  const fakeFetch = (async (url: string, init?: { headers?: Record<string, string> }) => {
    seenUrls.push(String(url));
    seenHeaders.push(init?.headers || {});
    return new Response(nextBody, { status: nextStatus });
  }) as unknown as typeof fetch;

  const voice = new VoiceRemote(config, fakeFetch);
  assert.equal(voice.status().on, false);
  assert.equal(voice.status().maskedKey, null);

  // Rejected key: plain message, key never leaked even if the server echoes it
  nextStatus = 403;
  nextBody = JSON.stringify({ error: { message: `API key ${GEMINI_KEY} not valid` } });
  await assert.rejects(() => voice.connect(GEMINI_KEY), (err: Error) => {
    assert.equal(err.message, 'That key was not accepted.');
    assert.ok(!err.message.includes(GEMINI_KEY));
    return true;
  });
  assert.equal(voice.status().on, false);

  // Quota exhausted
  nextStatus = 429;
  nextBody = JSON.stringify({ error: { status: 'RESOURCE_EXHAUSTED' } });
  await assert.rejects(() => voice.connect(GEMINI_KEY), /Free quota used up for today/);

  // Accepted key
  nextStatus = 200;
  nextBody = JSON.stringify({ name: `models/${GEMINI_LIVE_MODEL}` });
  const status = await voice.connect(GEMINI_KEY);
  assert.equal(status.on, true);
  assert.equal(status.maskedKey, 'AIza••••7890');
  assert.equal(status.model, GEMINI_LIVE_MODEL);
  assert.ok(status.relayId && /^[0-9a-f]{32}$/.test(status.relayId));
  assert.ok(!JSON.stringify(status).includes(GEMINI_KEY), 'raw key never appears in status');
  assert.ok(seenUrls.at(-1)!.includes(encodeURIComponent(GEMINI_LIVE_MODEL)));
  assert.equal(seenHeaders.at(-1)!['x-goog-api-key'], GEMINI_KEY);

  // Stored in 0600 remote-phone.json
  const saved = JSON.parse(fs.readFileSync(path.join(dataDir, 'remote-phone.json'), 'utf8'));
  assert.equal(saved.voice.apiKey, GEMINI_KEY);
  assert.match(saved.voice.relaySecret, /^[0-9a-f]{64}$/);
  if (process.platform !== 'win32') {
    assert.equal(fs.statSync(path.join(dataDir, 'remote-phone.json')).mode & 0o777, 0o600);
  }

  // Disconnect clears the key
  const after = voice.disconnect();
  assert.equal(after.on, false);
  assert.equal(after.maskedKey, null);
});

test('Telegram voice notes transcribe via Gemini, echo Heard, run as text, and never leak the key', async () => {
  const { dataDir, core, config, runs } = makeApp();
  const sentMessages: string[] = [];
  let transcribeStatus = 200;
  let transcribeBody: unknown = {
    candidates: [{ content: { parts: [{ text: 'plan my Tokyo trip' }] } }],
  };
  const geminiUrls: string[] = [];

  const geminiFetch = (async (url: string) => {
    geminiUrls.push(String(url));
    if (String(url).includes(':generateContent')) {
      return new Response(typeof transcribeBody === 'string' ? transcribeBody : JSON.stringify(transcribeBody), {
        status: transcribeStatus,
      });
    }
    return new Response(JSON.stringify({ name: `models/${GEMINI_LIVE_MODEL}` }), { status: 200 });
  }) as unknown as typeof fetch;

  const tgFetch = (async (url: string, init?: { body?: string }) => {
    if (String(url).includes('/file/bot')) return new Response(Buffer.from('OggS-fake-opus-audio'), { status: 200 });
    const method = String(url).split('/').pop()!;
    const body = init?.body ? JSON.parse(init.body) : {};
    if (method === 'sendMessage') sentMessages.push(String(body.text || ''));
    const result =
      method === 'getMe'
        ? { username: 'my_nimbus_bot' }
        : method === 'getFile'
          ? { file_path: 'voice/file_1.oga', file_size: 20 }
          : method === 'sendMessage'
            ? { message_id: sentMessages.length }
            : true;
    return new Response(JSON.stringify({ ok: true, result }), { status: 200 });
  }) as unknown as typeof fetch;

  const voice = new VoiceRemote(config, geminiFetch);
  const tg = new TelegramRemote(core, config, tgFetch, path.join(dataDir, 'inbox'), voice);

  // Pair chat first
  config.update((c) => ({ ...c, telegram: { token: TG_TOKEN, chatId: 42, chatName: 'Sam', session: {} } }));

  // 1. No key configured: clear setup message
  await tg.onUpdate(TG_TOKEN, {
    update_id: 1,
    message: { chat: { id: 42, type: 'private' }, voice: { file_id: 'v1', duration: 3, mime_type: 'audio/ogg', file_size: 20 } },
  });
  assert.match(sentMessages.at(-1)!, /Settings, Phone, Voice/);
  assert.equal(runs.length, 0);

  // 2. Connect key and send a voice note: downloads OGG, transcribes, replies "Heard: ...", then runs the prompt
  await voice.connect(GEMINI_KEY);
  sentMessages.length = 0;
  await tg.onUpdate(TG_TOKEN, {
    update_id: 2,
    message: { chat: { id: 42, type: 'private' }, voice: { file_id: 'v2', duration: 4, mime_type: 'audio/ogg', file_size: 20 } },
  });
  assert.ok(geminiUrls.some((u) => u.includes(`${GEMINI_TRANSCRIBE_MODEL}:generateContent`)));
  assert.equal(sentMessages[0], 'Heard: plan my Tokyo trip');
  assert.equal(runs.length, 1);
  assert.equal(runs[0].prompt, 'plan my Tokyo trip');
  assert.ok(sentMessages.some((m) => m.includes('Done: plan my Tokyo trip')));

  // 3. Voice note that says a slash command works via parseRemoteCommand
  transcribeBody = { candidates: [{ content: { parts: [{ text: '/use Research' }] } }] };
  sentMessages.length = 0;
  await tg.onUpdate(TG_TOKEN, {
    update_id: 3,
    message: { chat: { id: 42, type: 'private' }, voice: { file_id: 'v3', duration: 2, mime_type: 'audio/ogg', file_size: 20 } },
  });
  assert.equal(sentMessages[0], 'Heard: /use Research');
  assert.equal(sentMessages[1], 'Now talking to Research.');

  // 4. Quota exhausted or key echoed in error: plain message, key never leaked in reply or audit log
  transcribeStatus = 429;
  transcribeBody = `Quota exceeded for ${GEMINI_KEY}`;
  sentMessages.length = 0;
  await tg.onUpdate(TG_TOKEN, {
    update_id: 4,
    message: { chat: { id: 42, type: 'private' }, voice: { file_id: 'v4', duration: 2, mime_type: 'audio/ogg', file_size: 20 } },
  });
  assert.match(sentMessages[0], /Free quota used up for today/);
  assert.match(sentMessages[0], /Typing still works/);
  assert.ok(!sentMessages.join('\n').includes(GEMINI_KEY));
  assert.ok(!sentMessages.join('\n').includes(TG_TOKEN));

  const audit = fs.readFileSync(path.join(dataDir, 'remote-audit.jsonl'), 'utf8');
  assert.ok(!audit.includes(GEMINI_KEY), 'API key never enters audit log');
  assert.ok(!audit.includes('plan my Tokyo trip'), 'transcript text never enters audit log');
});

function signInitData(userId: number, botToken: string, authDateSec: number): string {
  const params = new URLSearchParams();
  params.set('auth_date', String(authDateSec));
  params.set('query_id', 'AAHdF6IQAAAAAN0XohDhrOrc');
  params.set('user', JSON.stringify({ id: userId, first_name: 'Sam' }));
  const pairs = [...params.entries()].map(([k, v]) => `${k}=${v}`).sort();
  const secret = crypto.createHmac('sha256', 'WebAppData').update(botToken).digest();
  const hash = crypto.createHmac('sha256', secret).update(pairs.join('\n')).digest('hex');
  params.set('hash', hash);
  return params.toString();
}

test('initData verification checks Telegram HMAC, 5-minute freshness, and paired user', () => {
  const hmac = (k: Uint8Array | string, d: string) => new Uint8Array(crypto.createHmac('sha256', k).update(d).digest());
  const nowMs = 1_750_000_000_000;
  const nowSec = Math.floor(nowMs / 1000);

  const good = signInitData(42, TG_TOKEN, nowSec - 30);
  assert.deepEqual(verifyTelegramInitData(good, TG_TOKEN, 42, hmac, nowMs), { ok: true, userId: 42, authDate: nowSec - 30 });

  // Bad hash
  const badHash = good.replace(/hash=[a-f0-9]{64}/, `hash=${'0'.repeat(64)}`);
  assert.equal(verifyTelegramInitData(badHash, TG_TOKEN, 42, hmac, nowMs).ok, false);

  // Too old (>5 minutes)
  const stale = signInitData(42, TG_TOKEN, nowSec - 301);
  const staleRes = verifyTelegramInitData(stale, TG_TOKEN, 42, hmac, nowMs);
  assert.equal(staleRes.ok, false);
  if (!staleRes.ok) assert.match(staleRes.reason, /expired/i);

  // Wrong user
  const wrongUser = signInitData(999, TG_TOKEN, nowSec - 10);
  const wrongRes = verifyTelegramInitData(wrongUser, TG_TOKEN, 42, hmac, nowMs);
  assert.equal(wrongRes.ok, false);
  if (!wrongRes.ok) assert.match(wrongRes.reason, /not paired/i);

  // Wrong bot token
  assert.equal(verifyTelegramInitData(good, '999999999:AAOtherFakeTokenForTests_abcdefghijk', 42, hmac, nowMs).ok, false);
});

test('voice tool mapping and ephemeral token locks', () => {
  assert.deepEqual(mapVoiceToolToAction('ask_bot', { task: 'plan my Tokyo trip' }), { kind: 'send', text: 'plan my Tokyo trip' });
  assert.deepEqual(mapVoiceToolToAction('job_status', {}), { kind: 'status' });
  assert.deepEqual(mapVoiceToolToAction('stop_job', {}), { kind: 'stop' });
  assert.deepEqual(mapVoiceToolToAction('approve', {}), { kind: 'approve' });
  assert.deepEqual(mapVoiceToolToAction('deny', {}), { kind: 'deny' });
  assert.deepEqual(mapVoiceToolToAction('see_screen', {}), { kind: 'screen' });
  assert.deepEqual(mapVoiceToolToAction('switch_bot', { name: 'Research' }), { kind: 'use', bot: 'Research' });
  assert.deepEqual(mapVoiceToolToAction('new_chat', {}), { kind: 'new' });
  assert.throws(() => mapVoiceToolToAction('run_shell', { cmd: 'rm -rf' }), /Unknown voice tool/);
  assert.throws(() => mapVoiceToolToAction('ask_bot', { task: '   ' }), /Send some text/);

  const prompt = buildVoiceSystemPrompt('Inbox', ['Inbox', 'Research']);
  assert.ok(prompt.includes('Inbox') && prompt.includes('Research') && prompt.includes('ask_bot'));

  const tokReq = buildEphemeralTokenRequest({
    botName: 'Inbox',
    allBotNames: ['Inbox', 'Research'],
    nowMs: 1_750_000_000_000,
    resumeHandle: 'handle_abc',
  }) as any;
  assert.equal(tokReq.uses, 1);
  assert.equal(tokReq.bidiGenerateContentSetup.model, `models/${GEMINI_LIVE_MODEL}`);
  assert.deepEqual(tokReq.bidiGenerateContentSetup.generationConfig.responseModalities, ['AUDIO']);
  assert.deepEqual(tokReq.bidiGenerateContentSetup.sessionResumption, { handle: 'handle_abc' });
  assert.equal(tokReq.bidiGenerateContentSetup.tools[0].functionDeclarations.length, VOICE_TOOL_DECLARATIONS.length);
  assert.ok(tokReq.bidiGenerateContentSetup.systemInstruction.parts[0].text.includes('Inbox'));
});

test('Nimbus relay client admits paired phone, mints locked token, bridges tools through RemoteCore, and audits as voice', async () => {
  const srv = await startDevServer({ port: 0, dbFile: ':memory:' });
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nimbus-voice-e2e-'));
  const threads: { id: string; projectId: string; messages: { role: string; content: string }[] }[] = [];
  const runs: { prompt: string; projectId?: string; threadId?: string; source: string }[] = [];
  let held: { description: string } | null = null;
  const orchestrator = Object.assign(new EventEmitter(), {
    activeRuns: new Map<string, unknown>(),
    async runPrompt(input: { prompt: string; projectId?: string; threadId?: string; source: string }) {
      runs.push(input);
      let t = threads.find((x) => x.id === input.threadId);
      if (!t) threads.push((t = { id: `t${threads.length + 1}`, projectId: input.projectId!, messages: [] }));
      orchestrator.activeRuns.set(t.id, {});
      orchestrator.emit('orchestrator:event', {
        type: 'checklist',
        threadId: t.id,
        trace: { checklist: [{ content: 'Compare Tokyo flights', status: 'in_progress' }] },
      });
      orchestrator.activeRuns.delete(t.id);
      const reply = `Finished: ${input.prompt}`;
      t.messages.push({ role: 'user', content: input.prompt }, { role: 'assistant', content: reply });
      return { ok: true, threadId: t.id, assistantMsg: { content: reply } };
    },
    cancelActiveRun: () => ({ stopped: true, message: 'Stopped.' }),
    agBot: { getSession: () => (held ? { pendingApproval: held } : null) },
  });
  const mcpHub = Object.assign(new EventEmitter(), {
    getSnapshot: () => ({ pendingApprovals: [] }),
    resolveApproval: () => true,
  });
  const store = {
    dataDir,
    getState: () => ({
      projects: [
        { id: 'p1', name: 'Inbox' },
        { id: 'p2', name: 'Research' },
      ],
      threads,
      activeProjectId: 'p1',
    }),
    createThread: (projectId: string) => {
      const t = { id: `t${threads.length + 1}`, projectId, messages: [] };
      threads.push(t);
      return t;
    },
  };
  const fakeJpeg = Buffer.alloc(15_000, 0xab);
  const core = new RemoteCore({ store, orchestrator, mcpHub, screenshot: async () => fakeJpeg });
  const config = new RemoteConfigFile(dataDir);
  config.update((c) => ({ ...c, telegram: { token: TG_TOKEN, chatId: 42, chatName: 'Sam', session: {} } }));

  const tokenBodies: any[] = [];
  const smartFetch = (async (url: string, init?: RequestInit) => {
    const u = String(url);
    if (u.startsWith(srv.url)) return fetch(url, init);
    if (u.includes('/v1alpha/auth_tokens')) {
      tokenBodies.push(JSON.parse(String(init?.body || '{}')));
      return new Response(JSON.stringify({ name: 'auth_tokens/ephemeral_test_1', expireTime: '2026-12-06T00:00:00Z' }), { status: 200 });
    }
    return new Response(JSON.stringify({ name: `models/${GEMINI_LIVE_MODEL}` }), { status: 200 });
  }) as unknown as typeof fetch;

  const nowMs = Date.now();
  const voice = new VoiceRemote(config, core, {
    fetchImpl: smartFetch,
    serviceUrl: () => srv.url,
    pingIntervalMs: 60_000,
    now: () => nowMs,
  });

  try {
    await voice.connect(GEMINI_KEY);
    // Wait until outgoing relay WS authenticates
    for (let i = 0; i < 40 && !voice.status().relayReady; i++) {
      await new Promise((r) => setTimeout(r, 25));
    }
    assert.equal(voice.status().relayReady, true);
    const relayId = voice.status().relayId!;

    const connectPhone = () =>
      new Promise<{ send: (o: unknown) => void; next: () => Promise<any>; closed: () => Promise<{ code: number }>; close: () => void }>((resolve, reject) => {
        const ws = new WebSocket(`${srv.wsUrl}/relay/${relayId}/phone`);
        const q: any[] = [];
        const w: Array<(v: any) => void> = [];
        let cInfo: { code: number } | null = null;
        const cw: Array<(v: { code: number }) => void> = [];
        ws.addEventListener('message', (ev) => {
          const d = JSON.parse(String(ev.data));
          const f = w.shift();
          if (f) f(d);
          else q.push(d);
        });
        ws.addEventListener('close', (ev) => {
          cInfo = { code: ev.code };
          while (cw.length) cw.shift()!(cInfo);
        });
        ws.addEventListener('open', () =>
          resolve({
            send: (o) => ws.send(JSON.stringify(o)),
            next: () => (q.length ? Promise.resolve(q.shift()) : new Promise((res) => w.push(res))),
            closed: () => (cInfo ? Promise.resolve(cInfo) : new Promise((res) => cw.push(res))),
            close: () => ws.close(),
          }),
        );
        ws.addEventListener('error', reject);
      });

    // 1. Bad initData is refused
    const intruder = await connectPhone();
    intruder.send({ type: 'join', initData: signInitData(999, TG_TOKEN, Math.floor(nowMs / 1000)) });
    const refused = await intruder.next();
    assert.equal(refused.type, 'refused');
    assert.equal((await intruder.closed()).code, 4003);

    // 2. Valid paired phone is admitted and gets mascot faces + ephemeral token
    const phone = await connectPhone();
    phone.send({ type: 'join', initData: signInitData(42, TG_TOKEN, Math.floor(nowMs / 1000)) });
    const received: any[] = [];
    for (let i = 0; i < 6; i++) {
      const m = await phone.next();
      received.push(m);
      if (m.type === 'session_token') break;
    }
    assert.ok(received.some((m) => m.type === 'admitted' && m.bot.name === 'Inbox'));
    const tokMsg = received.find((m) => m.type === 'session_token');
    assert.equal(tokMsg.token, 'auth_tokens/ephemeral_test_1');
    assert.ok(tokMsg.wsUrl.includes('BidiGenerateContentConstrained'));
    assert.equal(tokenBodies[0].uses, 1);
    assert.equal(tokenBodies[0].bidiGenerateContentSetup.model, `models/${GEMINI_LIVE_MODEL}`);

    // 3. Tool call: ask_bot triggers RemoteCore.handle(..., 'voice') and streams progress + bot_reply
    phone.send({ type: 'tool_call', callId: 'c1', name: 'ask_bot', args: { task: 'plan my Tokyo trip' } });
    const jobMsgs: any[] = [];
    for (let i = 0; i < 8; i++) {
      const m = await phone.next();
      jobMsgs.push(m);
      if (m.type === 'bot_reply') break;
    }
    assert.ok(jobMsgs.some((m) => m.type === 'tool_result' && m.callId === 'c1' && m.ok));
    assert.ok(jobMsgs.some((m) => m.type === 'progress' && m.items[0].content === 'Compare Tokyo flights'));
    assert.ok(jobMsgs.some((m) => m.type === 'bot_reply' && m.text.includes('Finished: plan my Tokyo trip')));

    // 4. Unknown tool is refused cleanly
    phone.send({ type: 'tool_call', callId: 'c2', name: 'delete_disk', args: {} });
    const badTool = await phone.next();
    assert.equal(badTool.type, 'tool_result');
    assert.equal(badTool.ok, false);
    assert.match(badTool.result, /Unknown voice tool/);

    // 5. see_screen streams JPEG in <=10 KB chunks under the 16 KB relay cap
    phone.send({ type: 'tool_call', callId: 'c3', name: 'see_screen', args: {} });
    const screenMsgs: any[] = [];
    for (let i = 0; i < 10; i++) {
      const m = await phone.next();
      screenMsgs.push(m);
      if (m.type === 'tool_result' && m.callId === 'c3') break;
    }
    const chunks = screenMsgs.filter((m) => m.type === 'screen_chunk').map((m) => m.data).join('');
    assert.equal(Buffer.from(chunks, 'base64').equals(fakeJpeg), true);

    // 6. Approve safety: refuses silently approving an unannounced held step, then approves once announced
    held = { description: 'Send email to Alex' };
    phone.send({ type: 'tool_call', callId: 'c4', name: 'approve', args: {} });
    const announce1 = await phone.next();
    const announce2 = await phone.next();
    const firstApprovalRes = [announce1, announce2].find((m) => m.type === 'tool_result');
    assert.equal(firstApprovalRes.ok, false);
    assert.match(firstApprovalRes.result, /Read this step out loud/);

    // Now that the step was announced & read aloud, approve goes through
    phone.send({ type: 'tool_call', callId: 'c5', name: 'approve', args: {} });
    const approveMsgs: any[] = [];
    for (let i = 0; i < 8; i++) {
      const m = await phone.next();
      approveMsgs.push(m);
      if (m.type === 'bot_reply') break;
    }
    assert.ok(runs.some((r) => r.prompt === 'Yes'));
    held = null;

    // 7. Audit log records who: "voice" and never logs text or API key
    const auditLines = fs.readFileSync(path.join(dataDir, 'remote-audit.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l));
    assert.ok(auditLines.length >= 3);
    assert.ok(auditLines.every((l) => l.who === 'voice'));
    const rawAudit = fs.readFileSync(path.join(dataDir, 'remote-audit.jsonl'), 'utf8');
    assert.ok(!rawAudit.includes('plan my Tokyo trip'));
    assert.ok(!rawAudit.includes(GEMINI_KEY));

    phone.close();
  } finally {
    voice.stop();
    await srv.close();
  }
});

test('Telegram Voice web_app keyboard button appears only when a voice key is configured', async () => {
  const { dataDir, core, config } = makeApp();
  const sentBodies: Record<string, any>[] = [];
  const tgFetch = (async (_url: string, init?: { body?: string }) => {
    const body = init?.body ? JSON.parse(init.body) : {};
    if (body.text) sentBodies.push(body);
    return new Response(JSON.stringify({ ok: true, result: { message_id: sentBodies.length } }), { status: 200 });
  }) as unknown as typeof fetch;

  const geminiFetch = (async () =>
    new Response(JSON.stringify({ name: `models/${GEMINI_LIVE_MODEL}` }), { status: 200 })) as unknown as typeof fetch;

  const voice = new VoiceRemote(config, core, {
    fetchImpl: geminiFetch,
    serviceUrl: () => 'https://nimbus-share.example.workers.dev',
  });
  const tg = new TelegramRemote(core, config, tgFetch, path.join(dataDir, 'inbox'), voice);
  config.update((c) => ({ ...c, telegram: { token: TG_TOKEN, chatId: 42, chatName: 'Sam', session: {} } }));

  // Without voice key: no web_app keyboard button
  await tg.onUpdate(TG_TOKEN, {
    update_id: 10,
    message: { chat: { id: 42, type: 'private' }, text: '/status' },
  });
  assert.equal(sentBodies.at(-1)?.reply_markup, undefined);

  // With voice key: Voice web_app keyboard button points at https://<worker>/voice?r=<relayId>
  await voice.connect(GEMINI_KEY);
  voice.stop();
  const relayId = voice.status().relayId!;
  await tg.onUpdate(TG_TOKEN, {
    update_id: 11,
    message: { chat: { id: 42, type: 'private' }, text: '/status' },
  });
  const kb = sentBodies.at(-1)?.reply_markup?.keyboard;
  assert.ok(Array.isArray(kb) && kb[0][0].text === 'Voice');
  assert.equal(kb[0][0].web_app.url, `https://nimbus-share.example.workers.dev/voice?r=${relayId}`);

  // After disconnecting voice: button disappears again
  voice.disconnect();
  await tg.onUpdate(TG_TOKEN, {
    update_id: 12,
    message: { chat: { id: 42, type: 'private' }, text: '/status' },
  });
  assert.equal(sentBodies.at(-1)?.reply_markup, undefined);
});

test('long sessions: goAway duration parsing, disconnect messages, and live token resumption over the relay', async () => {
  assert.equal(parseGoAwayMs({ timeLeft: '60s' }), 60_000);
  assert.equal(parseGoAwayMs({ timeLeft: '12.5s' }), 12_500);
  assert.equal(parseGoAwayMs({ time_left: { seconds: 45 } }), 45_000);
  assert.equal(parseGoAwayMs({}), null);

  assert.equal(classifyVoiceDisconnect(1006, false).stateLabel, 'No network');
  assert.equal(classifyVoiceDisconnect(4404, true).stateLabel, 'Computer offline');
  assert.equal(classifyVoiceDisconnect(4029, true).stateLabel, 'Quota reached');
  assert.equal(classifyVoiceDisconnect(1008, true).stateLabel, 'Key not accepted');
  assert.equal(classifyVoiceDisconnect(4009, true).stateLabel, 'Ended');
  assert.equal(classifyVoiceDisconnect(1006, true).recoverable, true);

  const srv = await startDevServer({ port: 0, dbFile: ':memory:' });
  const { core, config } = makeApp();
  config.update((c) => ({ ...c, telegram: { token: TG_TOKEN, chatId: 42, chatName: 'Sam', session: {} } }));

  const tokenBodies: any[] = [];
  let tokenMode: 'ok' | 'quota' | 'revoked' = 'ok';
  const smartFetch = (async (url: string, init?: RequestInit) => {
    const u = String(url);
    if (u.startsWith(srv.url)) return fetch(url, init);
    if (u.includes('/v1alpha/auth_tokens')) {
      tokenBodies.push(JSON.parse(String(init?.body || '{}')));
      if (tokenMode === 'quota') return new Response(JSON.stringify({ error: { status: 'RESOURCE_EXHAUSTED' } }), { status: 429 });
      if (tokenMode === 'revoked') return new Response(`API_KEY_INVALID ${GEMINI_KEY}`, { status: 403 });
      return new Response(JSON.stringify({ name: `auth_tokens/ephemeral_${tokenBodies.length}` }), { status: 200 });
    }
    return new Response(JSON.stringify({ name: `models/${GEMINI_LIVE_MODEL}` }), { status: 200 });
  }) as unknown as typeof fetch;

  const nowMs = Date.now();
  const voice = new VoiceRemote(config, core, {
    fetchImpl: smartFetch,
    serviceUrl: () => srv.url,
    pingIntervalMs: 60_000,
    now: () => nowMs,
  });

  try {
    await voice.connect(GEMINI_KEY);
    for (let i = 0; i < 40 && !voice.status().relayReady; i++) {
      await new Promise((r) => setTimeout(r, 25));
    }
    const relayId = voice.status().relayId!;
    const ws = new WebSocket(`${srv.wsUrl}/relay/${relayId}/phone`);
    const q: any[] = [];
    const w: Array<(v: any) => void> = [];
    ws.addEventListener('message', (ev) => {
      const d = JSON.parse(String(ev.data));
      const f = w.shift();
      if (f) f(d);
      else q.push(d);
    });
    await new Promise((res, rej) => {
      ws.addEventListener('open', res);
      ws.addEventListener('error', rej);
    });
    const next = () => (q.length ? Promise.resolve(q.shift()) : new Promise((res) => w.push(res)));

    ws.send(JSON.stringify({ type: 'join', initData: signInitData(42, TG_TOKEN, Math.floor(nowMs / 1000)) }));
    let initial: any = null;
    for (let i = 0; i < 6; i++) {
      const m = await next();
      if (m.type === 'session_token') {
        initial = m;
        break;
      }
    }
    assert.equal(initial.resumed, false);

    // 1. Phone requests a resumed token before the 10-minute Live cap
    ws.send(JSON.stringify({ type: 'request_token', resumeHandle: 'handle_before_cap_99' }));
    const resumed = await next();
    assert.equal(resumed.type, 'session_token');
    assert.equal(resumed.resumed, true);
    assert.equal(resumed.token, 'auth_tokens/ephemeral_2');
    assert.deepEqual(tokenBodies[1].bidiGenerateContentSetup.sessionResumption, { handle: 'handle_before_cap_99' });

    // 2. Quota exhausted sends plain voice_error (code: quota)
    tokenMode = 'quota';
    ws.send(JSON.stringify({ type: 'request_token', resumeHandle: 'handle_before_cap_99' }));
    const quotaErr = await next();
    assert.equal(quotaErr.type, 'voice_error');
    assert.equal(quotaErr.code, 'quota');
    assert.match(quotaErr.message, /Free quota used up for today/);

    // 3. Revoked key sends plain voice_error (code: key_invalid) and scrubs the key
    tokenMode = 'revoked';
    ws.send(JSON.stringify({ type: 'request_token' }));
    const keyErr = await next();
    assert.equal(keyErr.type, 'voice_error');
    assert.equal(keyErr.code, 'key_invalid');
    assert.match(keyErr.message, /That key was not accepted/);
    assert.ok(!keyErr.message.includes(GEMINI_KEY));

    ws.close();
  } finally {
    voice.stop();
    await srv.close();
  }
});
