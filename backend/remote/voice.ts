import crypto from 'node:crypto';
import fs from 'node:fs';
import { RemoteInputError } from '../../shared/remote.ts';
import { shareServiceUrl } from '../../shared/share-config.ts';
import {
  GEMINI_API_ORIGIN,
  GEMINI_LIVE_MODEL,
  GEMINI_LIVE_WS_URL,
  GEMINI_TRANSCRIBE_MODEL,
  VOICE_TOKEN_EXPIRE_MS,
  buildEphemeralTokenRequest,
  buildTranscribeRequest,
  chunkString,
  classifyGeminiError,
  extractTranscript,
  isGeminiApiKey,
  mapVoiceToolToAction,
  maskApiKey,
  scrubSecrets,
  verifyTelegramInitData,
} from '../../shared/voice-remote.ts';
import { PHONE_MASCOT } from './phone-mascot.ts';
import type { RemoteConfigFile } from './config.ts';
import type { RemoteCore, RemoteProgress, RemotePush, RemoteSession } from './core.ts';

export interface VoiceStatus {
  on: boolean;
  maskedKey: string | null;
  model: string;
  relayReady: boolean;
  relayId: string | null;
  miniAppUrl: string | null;
  error: string | null;
}

export interface EphemeralTokenInfo {
  token: string;
  wsUrl: string;
  model: string;
  expiresAt: string;
}

type Fetch = typeof fetch;

export interface VoiceSocketLike {
  readyState: number;
  send(data: string): void;
  close(code?: number, reason?: string): void;
  addEventListener(type: string, listener: (ev: any) => void): void;
}

export interface VoiceRemoteOptions {
  fetchImpl?: Fetch;
  serviceUrl?: () => string;
  createWebSocket?: (url: string) => VoiceSocketLike;
  pingIntervalMs?: number;
  now?: () => number;
}

function hmacSha256(key: Uint8Array | string, data: string): Uint8Array {
  return new Uint8Array(crypto.createHmac('sha256', key).update(data).digest());
}

function sha256Hex(text: string): string {
  return crypto.createHash('sha256').update(text).digest('hex');
}

const WS_OPEN = 1;

/**
 * Voice mode on the computer:
 * - Stores the user's Google AI Studio key in the 0600 remote config and checks it on Connect.
 * - Transcribes Telegram voice notes (one-shot Gemini audio call).
 * - Keeps one outgoing WebSocket to the share-service Durable Object relay (nothing opened to the internet).
 * - Verifies Telegram Mini App initData with the bot token locally, mints single-use constrained
 *   Gemini Live ephemeral tokens, bridges tool calls through RemoteCore.handle(..., 'voice'), and
 *   streams live progress checklists and replies to the phone.
 */
export class VoiceRemote {
  private core?: RemoteCore;
  private config: RemoteConfigFile;
  private fetchImpl: Fetch;
  private serviceUrlFn: () => string;
  private createWebSocket: (url: string) => VoiceSocketLike;
  private pingIntervalMs: number;
  private nowFn: () => number;

  private error: string | null = null;
  private running = false;
  private relayConnected = false;
  private ws: VoiceSocketLike | null = null;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private pingTimer: ReturnType<typeof setInterval> | null = null;
  private backoffMs = 1000;

  private admittedPhoneId: string | null = null;
  private announcedApproval = false;
  private voiceSession: RemoteSession = {};
  private onProgressBound: (p: RemoteProgress) => void;
  private onPushBound: (p: RemotePush) => void;

  constructor(config: RemoteConfigFile, coreOrFetch?: RemoteCore | Fetch, opts: VoiceRemoteOptions = {}) {
    this.config = config;
    if (typeof coreOrFetch === 'function') {
      this.fetchImpl = coreOrFetch;
    } else {
      this.core = coreOrFetch;
      this.fetchImpl = opts.fetchImpl || fetch;
    }
    this.serviceUrlFn = opts.serviceUrl || shareServiceUrl;
    this.createWebSocket = opts.createWebSocket || ((url) => new WebSocket(url) as unknown as VoiceSocketLike);
    this.pingIntervalMs = opts.pingIntervalMs ?? 30_000;
    this.nowFn = opts.now || (() => Date.now());

    this.onProgressBound = (p) => this.onProgress(p);
    this.onPushBound = (p) => this.onPush(p);
    this.core?.on('progress', this.onProgressBound);
    this.core?.on('push', this.onPushBound);
  }

  /** HTTPS URL for Telegram's web_app Voice button, or null if voice or service URL is not ready. */
  miniAppUrl(): string | null {
    const v = this.config.read().voice;
    if (!v?.apiKey || !v.relayId) return null;
    const base = this.serviceUrlFn();
    if (!base) return null;
    return `${base}/voice?r=${encodeURIComponent(v.relayId)}`;
  }

  status(): VoiceStatus {
    const v = this.config.read().voice;
    return {
      on: Boolean(v?.apiKey),
      maskedKey: maskApiKey(v?.apiKey),
      model: GEMINI_LIVE_MODEL,
      relayReady: Boolean(v?.apiKey && this.relayConnected),
      relayId: v?.apiKey ? v.relayId : null,
      miniAppUrl: this.miniAppUrl(),
      error: this.error,
    };
  }

  /** True when a Google AI Studio key is configured. */
  hasKey(): boolean {
    return Boolean(this.config.read().voice?.apiKey);
  }

  /** Checks the key with one cheap model lookup, saves it (0600), and starts the outgoing relay. */
  async connect(rawKey: unknown): Promise<VoiceStatus> {
    if (!isGeminiApiKey(rawKey)) {
      throw new RemoteInputError('That key was not accepted. Paste the API key from Google AI Studio.');
    }
    const apiKey = rawKey.trim();
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), 15_000);
    try {
      const res = await this.fetchImpl(`${GEMINI_API_ORIGIN}/v1beta/models/${encodeURIComponent(GEMINI_LIVE_MODEL)}`, {
        method: 'GET',
        headers: { 'x-goog-api-key': apiKey },
        signal: ctl.signal,
      });
      if (!res.ok) {
        const body = await res.text().catch(() => '');
        const msg = scrubSecrets(classifyGeminiError(res.status, body), apiKey);
        this.error = msg;
        throw new RemoteInputError(msg);
      }
    } catch (err) {
      if (err instanceof RemoteInputError) throw err;
      const msg = scrubSecrets('Could not reach Google AI Studio. Check your internet connection and try again.', apiKey);
      this.error = msg;
      throw new RemoteInputError(msg);
    } finally {
      clearTimeout(timer);
    }

    this.error = null;
    this.config.update((c) => {
      const prev = c.voice;
      return {
        ...c,
        voice: {
          apiKey,
          relayId: prev?.relayId || crypto.randomBytes(16).toString('hex'),
          relaySecret: prev?.relaySecret || crypto.randomBytes(32).toString('hex'),
          relayRegistered: prev?.relayRegistered || false,
        },
      };
    });
    if (this.core) this.start();
    return this.status();
  }

  /** Forgets the Google AI Studio key and stops the relay. */
  disconnect(): VoiceStatus {
    this.stop();
    this.error = null;
    this.config.update((c) => ({ ...c, voice: undefined }));
    return this.status();
  }

  /** Starts the outgoing relay connection (no-op unless voice is configured). */
  start() {
    if (this.running) return;
    if (!this.config.read().voice?.apiKey || !this.serviceUrlFn()) return;
    this.running = true;
    this.backoffMs = 1000;
    void this.connectRelay();
  }

  /** Stops the outgoing relay connection and clears reconnect timers. */
  stop() {
    this.running = false;
    this.relayConnected = false;
    this.admittedPhoneId = null;
    this.announcedApproval = false;
    if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
    if (this.pingTimer) clearInterval(this.pingTimer);
    this.reconnectTimer = null;
    this.pingTimer = null;
    if (this.ws) {
      try {
        this.ws.close(1000, 'Nimbus stopping');
      } catch {
        /* ignore */
      }
      this.ws = null;
    }
  }

  /** Transcribes a Telegram voice note (OGG/Opus) via a one-shot Gemini audio call. */
  async transcribeAudio(bytes: Buffer, mimeType = 'audio/ogg'): Promise<string> {
    const apiKey = this.config.read().voice?.apiKey;
    if (!apiKey) {
      throw new RemoteInputError('Voice notes need a free Google AI Studio key. In Nimbus, open Settings, Phone, Voice to add one.');
    }
    if (!bytes.length) {
      throw new RemoteInputError('That voice note was empty.');
    }
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), 60_000);
    try {
      const res = await this.fetchImpl(
        `${GEMINI_API_ORIGIN}/v1beta/models/${encodeURIComponent(GEMINI_TRANSCRIBE_MODEL)}:generateContent`,
        {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            'x-goog-api-key': apiKey,
          },
          body: JSON.stringify(buildTranscribeRequest(bytes.toString('base64'), mimeType)),
          signal: ctl.signal,
        },
      );
      if (!res.ok) {
        const body = await res.text().catch(() => '');
        const msg = scrubSecrets(classifyGeminiError(res.status, body), apiKey);
        this.error = msg;
        throw new RemoteInputError(`${msg} Typing still works.`);
      }
      const json = await res.json().catch(() => null);
      const text = scrubSecrets(extractTranscript(json), apiKey).trim();
      if (!text) {
        throw new RemoteInputError('Could not hear any speech in that voice note. Try again or type your message.');
      }
      this.error = null;
      return text;
    } catch (err) {
      if (err instanceof RemoteInputError) throw err;
      const msg = scrubSecrets('Could not transcribe that voice note right now. Typing still works.', apiKey);
      throw new RemoteInputError(msg);
    } finally {
      clearTimeout(timer);
    }
  }

  /**
   * Mints a single-use, constrained Gemini Live ephemeral token so the phone talks to Gemini Live
   * directly without ever seeing the user's API key.
   */
  async mintSessionToken(resumeHandle?: string | null): Promise<EphemeralTokenInfo> {
    const apiKey = this.config.read().voice?.apiKey;
    if (!apiKey) {
      throw new RemoteInputError('Voice is not set up. Add your Google AI Studio key in Nimbus, under Settings, Phone, Voice.');
    }
    const session = this.activeSession();
    const curBot = this.core?.currentBot(session);
    const allBots = this.core?.bots() || [];
    const now = this.nowFn();
    const body = buildEphemeralTokenRequest({
      botName: curBot?.name || 'Nimbus',
      allBotNames: allBots.map((b) => b.name),
      nowMs: now,
      resumeHandle,
    });

    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), 15_000);
    try {
      const res = await this.fetchImpl(`${GEMINI_API_ORIGIN}/v1alpha/auth_tokens`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-goog-api-key': apiKey,
        },
        body: JSON.stringify(body),
        signal: ctl.signal,
      });
      if (!res.ok) {
        const text = await res.text().catch(() => '');
        const msg = scrubSecrets(classifyGeminiError(res.status, text), apiKey);
        this.error = msg;
        throw new RemoteInputError(msg);
      }
      const json = (await res.json().catch(() => null)) as { name?: string; expireTime?: string } | null;
      const token = typeof json?.name === 'string' ? json.name.trim() : '';
      if (!token) {
        throw new RemoteInputError('Google AI Studio did not return a voice session token.');
      }
      this.error = null;
      return {
        token,
        wsUrl: `${GEMINI_LIVE_WS_URL}?access_token=${encodeURIComponent(token)}`,
        model: GEMINI_LIVE_MODEL,
        expiresAt: json?.expireTime || new Date(now + VOICE_TOKEN_EXPIRE_MS).toISOString(),
      };
    } catch (err) {
      if (err instanceof RemoteInputError) throw err;
      const msg = scrubSecrets('Could not start a voice session with Google AI Studio. Try again.', apiKey);
      this.error = msg;
      throw new RemoteInputError(msg);
    } finally {
      clearTimeout(timer);
    }
  }

  /** Registers only the SHA-256 hash of the relay secret with the Worker (secret stays local). */
  private async ensureRelayRegistered(baseUrl: string, relayId: string, relaySecret: string, force = false): Promise<boolean> {
    if (!force && this.config.read().voice?.relayRegistered) return true;
    const secretHash = sha256Hex(relaySecret);
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), 15_000);
    try {
      const res = await this.fetchImpl(`${baseUrl}/relay/register`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ relayId, secretHash }),
        signal: ctl.signal,
      });
      if (res.ok || res.status === 201) {
        this.config.update((c) => (c.voice ? { ...c, voice: { ...c.voice, relayRegistered: true } } : c));
        return true;
      }
      if (res.status === 409) {
        // Relay id taken by a different hash: rotate relay id + secret and try once more
        const nextId = crypto.randomBytes(16).toString('hex');
        const nextSecret = crypto.randomBytes(32).toString('hex');
        this.config.update((c) =>
          c.voice ? { ...c, voice: { ...c.voice, relayId: nextId, relaySecret: nextSecret, relayRegistered: false } } : c,
        );
        return false;
      }
      return false;
    } catch {
      return false;
    } finally {
      clearTimeout(timer);
    }
  }

  private async connectRelay() {
    if (!this.running) return;
    const v = this.config.read().voice;
    const baseUrl = this.serviceUrlFn();
    if (!v?.apiKey || !v.relayId || !v.relaySecret || !baseUrl) {
      this.scheduleReconnect();
      return;
    }

    const registered = await this.ensureRelayRegistered(baseUrl, v.relayId, v.relaySecret);
    if (!this.running) return;
    if (!registered) {
      this.scheduleReconnect();
      return;
    }

    const latest = this.config.read().voice;
    if (!latest?.relayId || !latest.relaySecret) return;
    const wsBase = baseUrl.replace(/^http:/i, 'ws:').replace(/^https:/i, 'wss:');
    const wsUrl = `${wsBase}/relay/${encodeURIComponent(latest.relayId)}/computer`;

    let ws: VoiceSocketLike;
    try {
      ws = this.createWebSocket(wsUrl);
    } catch {
      this.scheduleReconnect();
      return;
    }
    this.ws = ws;

    ws.addEventListener('open', () => {
      if (this.ws !== ws) return;
      this.sendRelay({ type: 'auth', secret: latest.relaySecret });
    });

    ws.addEventListener('message', (ev: { data: unknown }) => {
      if (this.ws !== ws) return;
      void this.onRelayMessage(String(ev.data || ''));
    });

    const onDrop = (ev?: { code?: number }) => {
      if (this.ws !== ws) return;
      this.ws = null;
      this.relayConnected = false;
      this.admittedPhoneId = null;
      this.announcedApproval = false;
      if (this.pingTimer) {
        clearInterval(this.pingTimer);
        this.pingTimer = null;
      }
      // If the Durable Object didn't recognize our relay id (e.g. dev server restarted), re-register next try
      if (ev?.code === 4003 || ev?.code === 1006) {
        this.config.update((c) => (c.voice ? { ...c, voice: { ...c.voice, relayRegistered: false } } : c));
      }
      if (this.running) this.scheduleReconnect();
    };

    ws.addEventListener('close', onDrop);
    ws.addEventListener('error', () => {
      /* close fires right after */
    });
  }

  private scheduleReconnect() {
    if (!this.running || this.reconnectTimer) return;
    const delay = this.backoffMs;
    this.backoffMs = Math.min(this.backoffMs * 2, 60_000);
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      void this.connectRelay();
    }, delay);
    this.reconnectTimer.unref?.();
  }

  private sendRelay(msg: Record<string, unknown>): boolean {
    if (!this.ws || this.ws.readyState !== WS_OPEN) return false;
    try {
      this.ws.send(JSON.stringify(msg));
      return true;
    } catch {
      return false;
    }
  }

  private activeSession(): RemoteSession {
    const tgSession = this.config.read().telegram?.session;
    if (tgSession && !this.voiceSession.botId && !this.voiceSession.threadId) {
      this.voiceSession = { ...tgSession };
    }
    return this.voiceSession;
  }

  private persistSession(session: RemoteSession) {
    this.voiceSession = { botId: session.botId, threadId: session.threadId, fresh: session.fresh };
    this.config.update((c) =>
      c.telegram
        ? { ...c, telegram: { ...c.telegram, session: { botId: session.botId, threadId: session.threadId, fresh: session.fresh } } }
        : c,
    );
  }

  private sendFaceForBot(botId: string) {
    const faces = this.core?.faces().faces || {};
    const face = faces[botId] || PHONE_MASCOT;
    const sendField = (mood: 'idle' | 'thinking', svg: string) => {
      const chunks = chunkString(svg, 10_000);
      if (chunks.length <= 1) {
        this.sendRelay({ type: 'face', botId, mood, svg });
        return;
      }
      const transferId = `${botId}:${mood}:${Date.now()}`;
      this.sendRelay({ type: 'face_start', transferId, botId, mood, total: chunks.length });
      chunks.forEach((data, index) => {
        this.sendRelay({ type: 'face_chunk', transferId, index, data });
      });
    };
    sendField('idle', face.idle);
    sendField('thinking', face.thinking);
  }

  private sendScreenPhoto(filePath: string) {
    let bytes: Buffer;
    try {
      bytes = fs.readFileSync(filePath);
    } catch {
      return;
    }
    const b64 = bytes.toString('base64');
    const chunks = chunkString(b64, 10_000);
    const transferId = `scr_${Date.now()}`;
    this.sendRelay({ type: 'screen_start', transferId, mimeType: 'image/jpeg', total: chunks.length });
    chunks.forEach((data, index) => {
      this.sendRelay({ type: 'screen_chunk', transferId, index, data });
    });
    this.sendRelay({ type: 'screen_end', transferId });
  }

  private currentPendingApproval(session: RemoteSession): string | null {
    if (!this.core) return null;
    const held = this.core.heldStep(this.core.thread(session)?.id);
    if (held) return held;
    const tool = this.core.pendingTools()[0];
    if (tool) return `${tool.agentName || 'A bot'} wants to use ${tool.toolName} (${tool.serverId}).`;
    return null;
  }

  private async onRelayMessage(raw: string) {
    let msg: Record<string, unknown>;
    try {
      msg = JSON.parse(raw);
    } catch {
      return;
    }
    if (!msg || typeof msg !== 'object') return;

    if (msg.type === 'auth_ok') {
      this.relayConnected = true;
      this.backoffMs = 1000;
      if (this.pingTimer) clearInterval(this.pingTimer);
      this.pingTimer = setInterval(() => {
        this.sendRelay({ type: 'ping' });
      }, this.pingIntervalMs);
      this.pingTimer.unref?.();
      return;
    }

    if (msg.type === 'pong') return;

    if (msg.type === 'phone_left') {
      if (msg.phoneId === this.admittedPhoneId) {
        this.admittedPhoneId = null;
        this.announcedApproval = false;
      }
      return;
    }

    if (msg.type === 'phone_join' && typeof msg.phoneId === 'string') {
      await this.handlePhoneJoin(msg.phoneId, msg.initData);
      return;
    }

    if (!this.admittedPhoneId || msg.phoneId !== this.admittedPhoneId) return;

    if (msg.type === 'request_token') {
      const resumeHandle = typeof msg.resumeHandle === 'string' && msg.resumeHandle.trim() ? msg.resumeHandle.trim() : null;
      await this.issueTokenToPhone(resumeHandle);
      return;
    }

    if (msg.type === 'tool_call') {
      await this.handleToolCall(msg);
      return;
    }

    if (msg.type === 'switch_bot' && typeof msg.name === 'string') {
      await this.handleToolCall({ callId: 'ui_switch', name: 'switch_bot', args: { name: msg.name } });
    }
  }

  private async handlePhoneJoin(phoneId: string, initData: unknown) {
    const tg = this.config.read().telegram;
    const check = verifyTelegramInitData(initData, tg?.token, tg?.chatId, hmacSha256, this.nowFn());
    if (!check.ok) {
      this.sendRelay({ type: 'refuse', phoneId, reason: check.reason });
      return;
    }

    this.admittedPhoneId = phoneId;
    const session = this.activeSession();
    const bot = this.core?.currentBot(session) || { id: '', name: 'Nimbus' };
    const bots = this.core?.bots() || [];
    const threadId = this.core?.thread(session)?.id;
    const progress = this.core?.progressFor(threadId) || [];
    const pendingApproval = this.currentPendingApproval(session);
    this.announcedApproval = Boolean(pendingApproval);

    this.sendRelay({
      type: 'admit',
      phoneId,
      payload: {
        bot,
        bots,
        running: Boolean(this.core?.running(session)),
        progress,
        pendingApproval,
      },
    });
    this.sendFaceForBot(bot.id);
    await this.issueTokenToPhone(null);
  }

  private async issueTokenToPhone(resumeHandle: string | null) {
    try {
      const tok = await this.mintSessionToken(resumeHandle);
      const session = this.activeSession();
      const bot = this.core?.currentBot(session) || { id: '', name: 'Nimbus' };
      this.sendRelay({
        type: 'session_token',
        token: tok.token,
        wsUrl: tok.wsUrl,
        model: tok.model,
        expiresAt: tok.expiresAt,
        resumed: Boolean(resumeHandle),
        bot,
      });
    } catch (err) {
      const apiKey = this.config.read().voice?.apiKey;
      const msg = scrubSecrets((err as Error).message || 'Could not start voice session.', apiKey);
      const code = /quota/i.test(msg) ? 'quota' : /not accepted/i.test(msg) ? 'key_invalid' : 'token_failed';
      this.sendRelay({ type: 'voice_error', code, message: msg });
    }
  }

  private async handleToolCall(msg: Record<string, unknown>) {
    const callId = typeof msg.callId === 'string' ? msg.callId : '';
    const name = typeof msg.name === 'string' ? msg.name : '';
    if (!this.core) {
      this.sendRelay({ type: 'tool_result', callId, name, ok: false, result: 'Nimbus is not ready.' });
      return;
    }

    let action;
    try {
      action = mapVoiceToolToAction(name, msg.args);
    } catch (err) {
      this.sendRelay({
        type: 'tool_result',
        callId,
        name,
        ok: false,
        result: err instanceof RemoteInputError ? err.message : 'That action is not allowed.',
      });
      return;
    }

    const session = this.activeSession();

    // Approve / deny by voice requires a held step that was shown/read to the user first.
    if (action.kind === 'approve' || action.kind === 'deny') {
      const pending = this.currentPendingApproval(session);
      if (!pending) {
        this.announcedApproval = false;
        this.sendRelay({ type: 'tool_result', callId, name, ok: true, result: 'Nothing is waiting for your OK.' });
        return;
      }
      if (!this.announcedApproval) {
        this.announcedApproval = true;
        this.sendRelay({ type: 'approval', text: pending });
        this.sendRelay({
          type: 'tool_result',
          callId,
          name,
          ok: false,
          result: `Read this step out loud and ask the user for an explicit yes or no first: ${pending}`,
        });
        return;
      }
      this.announcedApproval = false;
      this.sendRelay({ type: 'approval_clear' });
    }

    let answer;
    try {
      answer = await this.core.handle(action, session, 'voice');
    } catch (err) {
      const apiKey = this.config.read().voice?.apiKey;
      const safe = scrubSecrets((err as Error).message || 'That did not work.', apiKey);
      this.sendRelay({ type: 'tool_result', callId, name, ok: false, result: safe });
      return;
    }

    this.persistSession(session);

    if (action.kind === 'use') {
      const bot = this.core.currentBot(session) || { id: '', name: 'Nimbus' };
      this.sendRelay({ type: 'state', bot, bots: this.core.bots(), running: this.core.running(session) });
      this.sendFaceForBot(bot.id);
    }

    if (action.kind === 'screen' && answer.files?.[0]?.path) {
      this.sendScreenPhoto(answer.files[0].path);
    }

    if (answer.askApproval) {
      this.announcedApproval = true;
      this.sendRelay({ type: 'approval', text: answer.text });
    }

    const apiKey = this.config.read().voice?.apiKey;
    this.sendRelay({
      type: 'tool_result',
      callId,
      name,
      ok: !answer.failed,
      result: scrubSecrets(answer.text, apiKey),
    });

    if (answer.started) {
      const botName = this.core.currentBot(session)?.name || 'Nimbus';
      this.sendRelay({ type: 'job_started', botName });
      void answer.started.then((later) => {
        if (!this.admittedPhoneId) return;
        this.persistSession(session);
        const safeText = scrubSecrets(later.text, this.config.read().voice?.apiKey);
        if (later.askApproval) {
          this.announcedApproval = true;
          this.sendRelay({ type: 'approval', text: safeText });
        }
        if (!later.later) {
          this.sendRelay({
            type: 'bot_reply',
            botName,
            text: safeText,
            askApproval: Boolean(later.askApproval),
            failed: Boolean(later.failed),
          });
        }
      });
    }
  }

  private onProgress(p: RemoteProgress) {
    if (!this.admittedPhoneId) return;
    const session = this.activeSession();
    const tid = this.core?.thread(session)?.id;
    if (tid && p.threadId !== tid) return;
    this.sendRelay({
      type: 'progress',
      botName: p.botName,
      items: p.items.slice(0, 12),
    });
  }

  private onPush(p: RemotePush) {
    if (!this.admittedPhoneId) return;
    const session = this.activeSession();
    const tid = this.core?.thread(session)?.id;
    if (p.threadId && tid && p.threadId !== tid) return;
    const safeText = scrubSecrets(p.text, this.config.read().voice?.apiKey);
    if (p.askApproval) {
      this.announcedApproval = true;
      this.sendRelay({ type: 'approval', text: safeText });
    }
    this.sendRelay({
      type: 'bot_reply',
      botName: p.botName,
      text: safeText,
      askApproval: p.askApproval,
    });
  }
}
