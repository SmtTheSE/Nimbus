import crypto from 'node:crypto';
import { FailureLimiter, REMOTE_HELP, RemoteInputError, fitTelegram, isTelegramToken, pairingCode, parseRemoteCommand, sameSecret } from '../../shared/remote.ts';
import type { RemoteCore, RemotePush, RemoteSession } from './core.ts';
import type { RemoteConfigFile } from './config.ts';

/**
 * Telegram remote: your own bot (made with @BotFather) talks to Nimbus on this computer. Nimbus only
 * makes outgoing requests (long polling), so nothing on this computer is opened to the internet.
 * Only the one chat that sent the pairing code shown in Nimbus is obeyed; everything else is ignored.
 */

export interface TelegramStatus {
  on: boolean;
  /** @username of the user's bot, once the token is checked. */
  botName: string | null;
  paired: boolean;
  chatName: string | null;
  /** Shown in Nimbus until a chat pairs. */
  code: string | null;
  error: string | null;
}

type Fetch = typeof fetch;

interface TgUpdate {
  update_id: number;
  message?: { chat: { id: number; type: string; first_name?: string; username?: string }; text?: string };
  callback_query?: { id: string; data?: string; message?: { chat: { id: number }; message_id: number } };
}

const API = 'https://api.telegram.org';
const POLL_SECONDS = 25;

export class TelegramRemote {
  private running = false;
  private abort: AbortController | null = null;
  private offset = 0;
  private botName: string | null = null;
  private error: string | null = null;
  private flushing = false;
  private limiter = new FailureLimiter(5, 10 * 60_000);
  private wrongCodes = 0;

  private core: RemoteCore;
  private config: RemoteConfigFile;
  private fetchImpl: Fetch;

  constructor(core: RemoteCore, config: RemoteConfigFile, fetchImpl: Fetch = fetch) {
    this.core = core;
    this.config = config;
    this.fetchImpl = fetchImpl;
    core.on('push', (p: RemotePush) => void this.push(p));
  }

  status(): TelegramStatus {
    const t = this.config.read().telegram;
    return {
      on: Boolean(t?.token),
      botName: this.botName,
      paired: Boolean(t?.chatId),
      chatName: t?.chatName || null,
      code: t?.token && !t.chatId ? t.code || null : null,
      error: this.error,
    };
  }

  /** Checks the token with Telegram once, saves it (0600), and starts listening for the pairing code. */
  async connect(token: unknown): Promise<TelegramStatus> {
    if (!isTelegramToken(token)) throw new RemoteInputError('That is not a bot token. In Telegram, @BotFather gives one like 123456789:AA... when you send /newbot.');
    const me = await this.call<{ username: string }>(token.trim(), 'getMe', {});
    this.stop();
    this.botName = me.username;
    this.error = null;
    this.config.update((c) => ({ ...c, telegram: { token: token.trim(), code: pairingCode((n) => crypto.randomBytes(n)), session: {} } }));
    this.start();
    return this.status();
  }

  /** Forgets the token and the paired chat. */
  disconnect(): TelegramStatus {
    this.stop();
    this.botName = null;
    this.error = null;
    this.config.update((c) => ({ ...c, telegram: undefined }));
    return this.status();
  }

  start() {
    const t = this.config.read().telegram;
    if (!t?.token || this.running) return;
    this.running = true;
    void this.loop(t.token);
  }

  stop() {
    this.running = false;
    this.abort?.abort();
    this.abort = null;
  }

  private async loop(token: string) {
    if (!this.botName) this.botName = (await this.call<{ username: string }>(token, 'getMe', {}).catch(() => null))?.username || null;
    let backoff = 1000;
    while (this.running && this.config.read().telegram?.token === token) {
      try {
        const updates = await this.call<TgUpdate[]>(token, 'getUpdates', { offset: this.offset, timeout: POLL_SECONDS, allowed_updates: ['message', 'callback_query'] }, (POLL_SECONDS + 10) * 1000);
        this.error = null;
        backoff = 1000;
        for (const u of updates) {
          this.offset = u.update_id + 1;
          await this.onUpdate(token, u).catch((err: Error) => console.warn('[remote:telegram] update failed:', scrub(err.message, token)));
        }
        await this.flush(token);
      } catch (err) {
        if (!this.running) return;
        this.error = scrub((err as Error).message, token);
        await new Promise((r) => setTimeout(r, backoff));
        backoff = Math.min(backoff * 2, 60_000);
      }
    }
  }

  /** Exposed for tests: one update from Telegram. */
  async onUpdate(token: string, u: TgUpdate) {
    const cfg = this.config.read().telegram;
    if (!cfg) return;
    if (u.callback_query) {
      const q = u.callback_query;
      const chatId = q.message?.chat.id;
      await this.call(token, 'answerCallbackQuery', { callback_query_id: q.id }).catch(() => {});
      if (!cfg.chatId || chatId !== cfg.chatId || (q.data !== 'approve' && q.data !== 'deny')) return;
      if (q.message) await this.call(token, 'editMessageReplyMarkup', { chat_id: chatId, message_id: q.message.message_id, reply_markup: { inline_keyboard: [] } }).catch(() => {});
      return this.run(token, q.data === 'approve' ? '/approve' : '/deny');
    }
    const m = u.message;
    if (!m || typeof m.text !== 'string') return;
    if (cfg.chatId) {
      if (m.chat.id !== cfg.chatId) return; // someone else found the bot: say nothing
      return this.run(token, m.text);
    }
    // Not paired yet: only a private chat that sends the code shown in Nimbus becomes the remote
    const key = String(m.chat.id);
    if (m.chat.type !== 'private' || this.limiter.blocked(key)) return;
    const sent = m.text.replace(/^\/start(?:@\w+)?\s*/i, '').trim();
    if (cfg.code && sameSecret(sent, cfg.code)) {
      const chatName = m.chat.first_name || m.chat.username || 'Telegram';
      this.config.update((c) => ({ ...c, telegram: { ...c.telegram!, chatId: m.chat.id, chatName, code: undefined } }));
      await this.send(token, m.chat.id, `Paired. This chat now controls Nimbus.\n\n${REMOTE_HELP}`);
      return;
    }
    this.limiter.fail(key);
    if (++this.wrongCodes >= 20) {
      // Someone is guessing: a fresh code makes the old guesses worthless
      this.wrongCodes = 0;
      this.config.update((c) => ({ ...c, telegram: { ...c.telegram!, code: pairingCode((n) => crypto.randomBytes(n)) } }));
    }
    await this.send(token, m.chat.id, 'Send the 6-digit code shown in Nimbus, under Settings, Phone.');
  }

  private async run(token: string, text: string) {
    const cfg = this.config.read().telegram!;
    const session: RemoteSession = { ...(cfg.session || {}) };
    let answer;
    try {
      answer = await this.core.handle(parseRemoteCommand(text), session, 'telegram');
    } catch (err) {
      return this.deliver(token, err instanceof RemoteInputError ? err.message : 'That did not work.', false);
    }
    this.saveSession(session);
    await this.deliver(token, answer.text, Boolean(answer.askApproval));
    if (answer.started) {
      void this.call(token, 'sendChatAction', { chat_id: cfg.chatId, action: 'typing' }).catch(() => {});
      const later = await answer.started;
      if (this.config.read().telegram?.session?.botId === session.botId) this.saveSession(session);
      await this.deliver(token, later.text, Boolean(later.askApproval));
    }
  }

  /** Every message to the phone goes through the saved outbox: written down first, then sent. */
  private async deliver(token: string, text: string, askApproval: boolean) {
    this.config.update((c) => (c.telegram ? { ...c, telegram: { ...c.telegram, outbox: [...(c.telegram.outbox || []), { text, askApproval }].slice(-50) } } : c));
    await this.flush(token);
  }

  private saveSession(session: RemoteSession) {
    this.config.update((c) => (c.telegram ? { ...c, telegram: { ...c.telegram, session: { botId: session.botId, threadId: session.threadId, fresh: session.fresh } } } : c));
  }

  private async push(p: RemotePush) {
    const cfg = this.config.read().telegram;
    if (!cfg?.token || !cfg.chatId) return;
    const mine = cfg.session?.threadId && cfg.session.threadId === p.threadId;
    const text = mine ? p.text : `${p.botName}: ${p.text.length > 600 ? `${p.text.slice(0, 600)}...` : p.text}`;
    await this.deliver(cfg.token, text, p.askApproval);
  }

  /**
   * Sends what is waiting, oldest first, one round at a time (two at once could send twice). A send
   * that fails stays saved and is tried again on the next poll, after a restart too.
   */
  private async flush(token: string) {
    if (this.flushing) return;
    this.flushing = true;
    try {
      for (;;) {
        const t = this.config.read().telegram;
        const next = t?.chatId ? t.outbox?.[0] : undefined;
        if (!t?.chatId || !next) return;
        await this.send(token, t.chatId, next.text, next.askApproval);
        this.config.update((c) => (c.telegram ? { ...c, telegram: { ...c.telegram, outbox: (c.telegram.outbox || []).slice(1) } } : c));
      }
    } catch {
      /* Telegram not reachable: kept for the next round */
    } finally {
      this.flushing = false;
    }
  }

  private send(token: string, chatId: number, text: string, askApproval = false) {
    return this.call(token, 'sendMessage', {
      chat_id: chatId,
      text: fitTelegram(text),
      ...(askApproval ? { reply_markup: { inline_keyboard: [[{ text: 'Approve', callback_data: 'approve' }, { text: 'Deny', callback_data: 'deny' }]] } } : {}),
    });
  }

  private async call<T = unknown>(token: string, method: string, body: object, timeoutMs = 15_000): Promise<T> {
    const ctl = new AbortController();
    if (method === 'getUpdates') this.abort = ctl;
    const timer = setTimeout(() => ctl.abort(), timeoutMs);
    try {
      const res = await this.fetchImpl(`${API}/bot${token}/${method}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
        signal: ctl.signal,
      });
      const json = (await res.json().catch(() => ({}))) as { ok?: boolean; result?: T; description?: string };
      if (!json.ok) {
        if (res.status === 401 || res.status === 404) throw new RemoteInputError('Telegram did not accept that token. Copy it again from @BotFather.');
        throw new Error(json.description || `Telegram answered ${res.status}`);
      }
      return json.result as T;
    } catch (err) {
      if (err instanceof RemoteInputError) throw err;
      throw new Error(scrub((err as Error).message || 'Telegram is not reachable', token));
    } finally {
      clearTimeout(timer);
    }
  }
}

/** The token must never reach a log or the screen. */
export function scrub(text: string, token: string): string {
  return token ? text.split(token).join('[token]') : text;
}
