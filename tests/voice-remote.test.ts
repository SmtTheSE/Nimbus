import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  GEMINI_LIVE_MODEL,
  GEMINI_TRANSCRIBE_MODEL,
  buildTranscribeRequest,
  classifyGeminiError,
  extractTranscript,
  isGeminiApiKey,
  maskApiKey,
  scrubSecrets,
} from '../shared/voice-remote.ts';
import { RemoteCore } from '../backend/remote/core.ts';
import { RemoteConfigFile } from '../backend/remote/config.ts';
import { TelegramRemote } from '../backend/remote/telegram.ts';
import { VoiceRemote } from '../backend/remote/voice.ts';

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
