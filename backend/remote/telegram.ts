import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { FailureLimiter, REMOTE_HELP, RemoteInputError, cleanRemoteText, fitTelegram, isTelegramToken, pairingCode, parseRemoteCommand, sameSecret } from '../../shared/remote.ts';
import { MAX_RECEIVE_BYTES, safeFileName } from '../../shared/remote-files.ts';
import type { OutFile, RemoteCore, RemotePush, RemoteSession } from './core.ts';
import type { OutboxItem, RemoteConfigFile } from './config.ts';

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
  message?: {
    chat: { id: number; type: string; first_name?: string; username?: string };
    text?: string;
    caption?: string;
    document?: { file_id: string; file_name?: string; file_size?: number };
    photo?: { file_id: string; file_size?: number; width: number; height: number }[];
  };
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

  /** Where files sent from the phone are saved. */
  readonly inbox: string;

  constructor(core: RemoteCore, config: RemoteConfigFile, fetchImpl: Fetch = fetch, inbox = path.join(os.homedir(), 'Downloads', 'Nimbus from phone')) {
    this.core = core;
    this.config = config;
    this.fetchImpl = fetchImpl;
    this.inbox = inbox;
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
    if (!m) return;
    if (cfg.chatId) {
      if (m.chat.id !== cfg.chatId) return; // someone else found the bot: say nothing
      if (m.document || m.photo?.length) return this.receive(token, m);
      if (typeof m.text === 'string') return this.run(token, m.text);
      return;
    }
    if (typeof m.text !== 'string') return;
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

  /**
   * A photo or document from the paired chat: saved on this computer (never over an existing file),
   * then handed to the current bot with the caption, the way a file dropped on Studio is.
   */
  private async receive(token: string, m: NonNullable<TgUpdate['message']>) {
    const photo = m.photo?.length ? [...m.photo].sort((a, b) => b.width * b.height - a.width * a.height)[0] : null;
    const file = m.document || photo!;
    if ((file.file_size || 0) > MAX_RECEIVE_BYTES) return this.deliver(token, 'That file is over 20 MB. Telegram only lets bots download files up to 20 MB.', false);
    let saved: string;
    try {
      const info = await this.call<{ file_path?: string; file_size?: number }>(token, 'getFile', { file_id: file.file_id });
      if (!info.file_path || (info.file_size || 0) > MAX_RECEIVE_BYTES) throw new Error('Telegram did not give the file.');
      const ctl = new AbortController();
      const timer = setTimeout(() => ctl.abort(), 120_000);
      let bytes: Buffer;
      try {
        const res = await this.fetchImpl(`${API}/file/bot${token}/${info.file_path}`, { signal: ctl.signal });
        if (!res.ok) throw new Error(`Telegram answered ${res.status}`);
        bytes = Buffer.from(await res.arrayBuffer());
      } finally {
        clearTimeout(timer);
      }
      if (bytes.length > MAX_RECEIVE_BYTES) throw new Error('The file is over 20 MB.');
      const stamp = new Date().toISOString().slice(0, 16).replace('T', ' ').replace(':', '');
      const name = m.document ? safeFileName(m.document.file_name, 'file') : `Photo ${stamp}.jpg`;
      saved = saveUnique(this.inbox, name, bytes);
    } catch (err) {
      return this.deliver(token, `Couldn't get that file: ${scrub((err as Error).message, token)}`, false);
    }
    let text = 'Here is a file from my phone.';
    try {
      if (m.caption?.trim()) text = cleanRemoteText(m.caption);
    } catch {
      /* an unreadable caption: keep the plain one */
    }
    return this.run(token, { kind: 'send', text, files: [saved] }, `Saved ${path.basename(saved)} in Downloads/Nimbus from phone. `);
  }

  private async run(token: string, input: string | Parameters<RemoteCore['handle']>[0], before = '') {
    const cfg = this.config.read().telegram!;
    const session: RemoteSession = { ...(cfg.session || {}) };
    let answer;
    try {
      answer = await this.core.handle(typeof input === 'string' ? parseRemoteCommand(input) : input, session, 'telegram');
    } catch (err) {
      return this.deliver(token, err instanceof RemoteInputError ? err.message : 'That did not work.', false);
    }
    this.saveSession(session);
    await this.deliver(token, before + answer.text, Boolean(answer.askApproval), answer.files);
    if (answer.started) {
      void this.call(token, 'sendChatAction', { chat_id: cfg.chatId, action: 'typing' }).catch(() => {});
      const later = await answer.started;
      if (this.config.read().telegram?.session?.botId === session.botId) this.saveSession(session);
      await this.deliver(token, later.text, Boolean(later.askApproval), later.files);
    }
  }

  /** Every message to the phone goes through the saved outbox: written down first, then sent. */
  private async deliver(token: string, text: string, askApproval: boolean, files: OutFile[] = []) {
    const items: OutboxItem[] = [{ text, askApproval }, ...files.map((f) => ({ doc: f.path, name: f.name, caption: f.caption }))];
    this.config.update((c) => (c.telegram ? { ...c, telegram: { ...c.telegram, outbox: [...(c.telegram.outbox || []), ...items].slice(-50) } } : c));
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
    await this.deliver(cfg.token, text, p.askApproval, p.files);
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
        if (next.doc !== undefined) await this.sendDocument(token, t.chatId, next);
        else await this.send(token, t.chatId, next.text, next.askApproval);
        this.config.update((c) => (c.telegram ? { ...c, telegram: { ...c.telegram, outbox: (c.telegram.outbox || []).slice(1) } } : c));
      }
    } catch {
      /* Telegram not reachable: kept for the next round */
    } finally {
      this.flushing = false;
    }
  }

  /** A file as a Telegram document. A file deleted since is skipped, not retried forever. */
  private async sendDocument(token: string, chatId: number, item: { doc: string; name: string; caption?: string }) {
    let bytes: Buffer;
    try {
      bytes = fs.readFileSync(item.doc);
    } catch {
      return;
    }
    const form = new FormData();
    form.append('chat_id', String(chatId));
    if (item.caption) form.append('caption', item.caption.slice(0, 1000));
    form.append('document', new Blob([new Uint8Array(bytes)]), item.name);
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), 120_000);
    try {
      const res = await this.fetchImpl(`${API}/bot${token}/sendDocument`, { method: 'POST', body: form, signal: ctl.signal });
      const json = (await res.json().catch(() => ({}))) as { ok?: boolean; description?: string };
      if (!json.ok) throw new Error(json.description || `Telegram answered ${res.status}`);
    } catch (err) {
      throw new Error(scrub((err as Error).message || 'Telegram is not reachable', token));
    } finally {
      clearTimeout(timer);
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

/** Writes a file from the phone without replacing one already there: "a.pdf", then "a (2).pdf". */
export function saveUnique(dir: string, name: string, bytes: Buffer): string {
  fs.mkdirSync(dir, { recursive: true });
  const ext = path.extname(name);
  const stem = name.slice(0, name.length - ext.length) || 'file';
  for (let n = 1; n < 1000; n++) {
    const file = path.join(dir, n === 1 ? `${stem}${ext}` : `${stem} (${n})${ext}`);
    try {
      fs.writeFileSync(file, bytes, { flag: 'wx' });
      return file;
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== 'EEXIST') throw err;
    }
  }
  throw new Error('Too many files with that name.');
}
