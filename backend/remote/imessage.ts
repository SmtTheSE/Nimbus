import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { PHONE_REPEATS, PHONE_REPEAT_MS, phoneRepeatText } from '../../shared/alarm.ts';
import { REMOTE_HELP, RemoteInputError, pairingCode, parseRemoteCommand, sameSecret, telegramPages } from '../../shared/remote.ts';
import type { RemoteAction } from '../../shared/remote.ts';
import { MAX_RECEIVE_BYTES, safeFileName } from '../../shared/remote-files.ts';
import type { OutFile, RemoteCore, RemotePush, RemoteSession } from './core.ts';
import type { RemoteConfig, RemoteConfigFile } from './config.ts';
import { MessagesApp, MessagesDb, NeedsPermission, cleanHandle, messagesDb, runProgram, type MessageRow, type Run } from './imessage-db.ts';
import { saveUnique } from './telegram.ts';
import { nimbusCard } from './imessage-card.ts';
import { SEEN, bubbles, pauseBefore, textingNote } from '../../shared/texting.ts';

/**
 * iMessage remote: text your bots from the Messages app on an iPhone. Works on any Mac signed in to
 * iMessage. The phone texts the code shown in Nimbus to this Mac's own iMessage address, and only that
 * one chat is obeyed after that. The Mac may use the same Apple Account as the phone (you text yourself)
 * or one of its own (Nimbus is a separate contact); which one it is shows from the chat that pairs.
 */

export interface IMessageStatus {
  /** iMessage exists on Macs only. */
  available: boolean;
  on: boolean;
  paired: boolean;
  /** The paired phone number or email. */
  who: string | null;
  code: string | null;
  /** Where to text the code: this Mac's iMessage address, when known. */
  address: string | null;
  /** The macOS permission still missing. */
  needs: 'disk' | 'automation' | null;
  error: string | null;
}

type IMessageConfig = NonNullable<RemoteConfig['imessage']>;

const CODE_MS = 10 * 60_000;
const MAX_WRONG = 5;
/** A message that waited longer than this while Nimbus was closed is not run without asking again. */
const STALE_S = 15 * 60;
/** Every message Nimbus sends into your own chat starts with this, so it never answers itself. */
export const SELF_MARK = '\u2601\uFE0F ';
/** More messages than this in a minute is a loop, not a person. */
const MAX_PER_MINUTE = 20;

export interface IMessageDeps {
  run?: Run;
  platform?: string;
  dbFile?: string;
  inbox?: string;
  pollMs?: number;
  /** How long to look for a sent file in Messages. */
  fileCheckMs?: number;
  slowMs?: number;
  /** 0 sends the bubbles of one answer without the pause between them. */
  pace?: number;
  /** How long to wait for the other copy of a pairing text. */
  claimMs?: number;
  now?: () => number;
}

export class IMessageRemote {
  private core: RemoteCore;
  private config: RemoteConfigFile;
  private db: MessagesDb;
  private app: MessagesApp;
  private platform: string;
  private inbox: string;
  private pollMs: number;
  private fileCheckMs: number;
  private slowMs: number;
  private pace: number;
  private seenCount = 0;
  private claimMs: number;
  private now: () => number;

  private timer: ReturnType<typeof setTimeout> | null = null;
  private running = false;
  private seen = '';
  private needs: 'disk' | 'automation' | null = null;
  private error: string | null = null;
  private wrong = 0;
  private flushing = false;
  private retryAt = 0;
  private heardAt = 0;
  private recent: number[] = [];
  /** Your own chat keeps a sent and a received copy of each message: the second one is dropped. */
  private copies: { key: string; mine: boolean; at: number }[] = [];
  /** Chats that carried the right code, held a moment to see whose they are. */
  private claims: { row: MessageRow; since: number }[] = [];
  /** What Nimbus sent lately, so a copy coming back is never taken for a new message. */
  private echoes: { text: string; at: number }[] = [];
  private sentNames = new Map<string, number>();

  constructor(core: RemoteCore, config: RemoteConfigFile, deps: IMessageDeps = {}) {
    const run = deps.run || runProgram;
    this.core = core;
    this.config = config;
    this.db = new MessagesDb(deps.dbFile || messagesDb(), run);
    this.app = new MessagesApp(run);
    this.platform = deps.platform || process.platform;
    this.inbox = deps.inbox || path.join(os.homedir(), 'Downloads', 'Nimbus from phone');
    this.pollMs = deps.pollMs ?? 1000;
    this.fileCheckMs = deps.fileCheckMs ?? 20_000;
    this.claimMs = deps.claimMs ?? 4000;
    this.slowMs = deps.slowMs ?? 3000;
    this.pace = deps.pace ?? 1;
    this.now = deps.now || Date.now;
    core.on('push', (p: RemotePush) => void this.push(p));
  }

  private get cfg(): IMessageConfig | undefined {
    return this.config.read().imessage;
  }

  private save(patch: Partial<IMessageConfig>) {
    this.config.update((c) => (c.imessage ? { ...c, imessage: { ...c.imessage, ...patch } } : c));
  }

  status(): IMessageStatus {
    const c = this.cfg;
    return {
      available: this.platform === 'darwin',
      on: Boolean(c),
      paired: Boolean(c?.chat),
      who: c?.handle || null,
      code: c && !c.chat ? c.code || null : null,
      address: c && !c.chat ? c.addresses[0] || null : null,
      needs: this.needs,
      error: this.error,
    };
  }

  /** Checks both permissions, then shows a code and waits for a phone to text it. */
  async connect(): Promise<IMessageStatus> {
    if (this.platform !== 'darwin') throw new RemoteInputError('iMessage only works when Nimbus runs on a Mac.');
    this.stop();
    this.needs = null;
    this.error = null;
    try {
      const last = await this.db.lastId();
      const addresses = await this.app.accounts();
      this.wrong = 0;
      this.claims = [];
      this.config.update((c) => ({ ...c, imessage: { addresses, last, session: {}, ...this.freshCode() } }));
    } catch (err) {
      if (err instanceof NeedsPermission) this.needs = err.needs;
      throw err;
    }
    this.start();
    return this.status();
  }

  private freshCode() {
    return { code: pairingCode((n) => crypto.randomBytes(n)), codeUntil: this.now() + CODE_MS };
  }

  disconnect(): IMessageStatus {
    this.stop();
    this.needs = null;
    this.error = null;
    this.config.update((c) => ({ ...c, imessage: undefined }));
    return this.status();
  }

  start() {
    if (!this.cfg || this.running || this.platform !== 'darwin') return;
    this.running = true;
    this.seen = '';
    const loop = async () => {
      await this.tick();
      if (!this.running) return;
      this.timer = setTimeout(() => void loop(), this.pollMs);
      this.timer.unref?.();
    };
    void loop();
  }

  stop() {
    this.running = false;
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }

  /** One look at Messages; the history is only opened when its files changed. Exposed for tests. */
  async tick(): Promise<void> {
    const c = this.cfg;
    if (!c) return;
    if (!c.chat && (c.codeUntil || 0) < this.now()) {
      this.disconnect();
      this.error = 'That code ran out. Turn iMessage on again for a new one.';
      return;
    }
    try {
      const mark = this.changeMark();
      if (mark !== this.seen) {
        const rows = await this.db.after(c.last, c.chat ? c.handle : undefined);
        if (rows.length) this.save({ last: rows[rows.length - 1].id });
        // A full page may have more behind it: look again next time
        this.seen = rows.length >= 200 ? '' : mark;
        for (const row of rows) await this.onRow(row);
        if (this.needs !== 'automation' && c.chat) {
          this.needs = null;
          this.error = null;
        }
      }
      await this.settleClaims();
    } catch (err) {
      this.seen = '';
      this.trouble(err as Error);
    }
    void this.flush();
  }

  private changeMark(): string {
    return ['', '-wal']
      .map((end) => {
        try {
          const st = fs.statSync(this.db.file + end);
          return `${st.mtimeMs}:${st.size}`;
        } catch {
          return '-';
        }
      })
      .join('|');
  }

  private trouble(err: Error) {
    if (err instanceof NeedsPermission) this.needs = err.needs;
    this.error = err.message;
  }

  private async onRow(row: MessageRow): Promise<void> {
    const c = this.cfg;
    if (!c) return;
    if (!c.chat) return this.tryPair(c, row);
    if (row.handle !== c.handle) return;
    if (!c.self && row.mine) return;
    // Nimbus's own words coming back: this is your own chat after all
    if (row.text && this.echoes.some((e) => e.text === row.text && Math.abs(e.at / 1000 - row.at) <= 4)) {
      if (!c.self) this.save({ self: true });
      return;
    }
    if (c.self) {
      if (row.text.startsWith(SELF_MARK.trim())) return;
      const key = row.text || (row.hasFiles ? 'file' : '');
      const twin = this.copies.findIndex((x) => x.key === key && x.mine !== row.mine && Math.abs(x.at - row.at) <= 60);
      if (twin >= 0) {
        this.copies.splice(twin, 1);
        return;
      }
      this.copies = [...this.copies, { key, mine: row.mine, at: row.at }].slice(-50);
    }
    const now = this.now();
    this.heardAt = now;
    this.recent = [...this.recent.filter((t) => now - t < 60_000), now];
    if (this.recent.length > MAX_PER_MINUTE) {
      if (this.recent.length === MAX_PER_MINUTE + 1) await this.deliver('Too many messages at once. Wait a minute, then send again.', false);
      return;
    }
    if (now / 1000 - row.at > STALE_S) {
      if (row.text) await this.deliver(`Nimbus was closed when you sent "${row.text.slice(0, 60)}". Send it again if you still need it.`, false);
      return;
    }
    // Not awaited: a long job must not keep Nimbus from hearing /stop or a yes
    const job = row.hasFiles ? this.receive(row) : row.text ? this.hear(row.text) : Promise.resolve();
    void job.catch(() => this.deliver('That did not work. Send it again.', false));
  }

  /** Before pairing, everything except a bare 6-digit code is passed over: not kept, logged or answered. */
  private async tryPair(c: IMessageConfig, row: MessageRow): Promise<void> {
    if (!/^\d{6}$/.test(row.text) || !c.code) return;
    if (!sameSecret(row.text, c.code)) {
      // Typed on your own devices to somebody else: some other number, not a guess
      if (!row.mine && ++this.wrong >= MAX_WRONG) {
        this.wrong = 0;
        this.save(this.freshCode());
      }
      return;
    }
    if (c.addresses.includes(cleanHandle(row.handle))) return this.pairWith(row, true);
    this.claims.push({ row, since: this.now() });
  }

  /**
   * Who texted the code. In your own chat (say, your own phone number) Messages keeps a sent and a
   * received copy at the same moment. Received only: a phone with its own account. Sent only: it went to
   * somebody else, who now knows the code and must not get in, so it is replaced.
   */
  private async settleClaims(): Promise<void> {
    const c = this.cfg;
    if (!c || c.chat || !this.claims.length) return;
    const first = this.claims[0];
    const twin = this.claims.some((x) => x.row.handle === first.row.handle && x.row.mine !== first.row.mine && Math.abs(x.row.at - first.row.at) <= 5);
    if (twin) return this.pairWith(first.row, true);
    if (this.now() - first.since < this.claimMs) return;
    const leaked = this.claims.find((x) => x.row.mine);
    this.claims = [];
    if (!leaked) return this.pairWith(first.row, false);
    this.save(this.freshCode());
    this.error = `That code went to ${leaked.row.handle}, which is not signed in on this Mac, so it was cancelled. Here is a new one.`;
  }

  private async pairWith(row: MessageRow, self: boolean): Promise<void> {
    this.claims = [];
    this.error = null;
    this.copies = [{ key: row.text, mine: row.mine, at: row.at }];
    this.save({ chat: row.chat, handle: row.handle, self, code: undefined, codeUntil: undefined });
    await this.deliver(`Connected. This chat now controls Nimbus.\n\n${REMOTE_HELP}`, false);
    if (!self) await this.sendCard();
  }

  /** iPhone titles a chat with the sender's address until it has a contact, so Nimbus sends its own. */
  private async sendCard(): Promise<void> {
    const c = this.cfg;
    if (!c?.chat) return;
    if (c.self) return this.deliver('You are texting yourself, so iPhone shows your own name here. For a separate Nimbus chat, sign Messages on your Mac in to another Apple Account, then pair again.', false);
    // The account signed in now, which may have changed since pairing
    const signedIn = await this.app.accounts().catch(() => []);
    const file = nimbusCard(path.dirname(this.config.file), signedIn.length ? signedIn : c.addresses);
    const how = 'To show this chat as Nimbus, tap the card below, then Create New Contact. Without a card, tap the address at the top of this chat and add it as a contact named Nimbus.';
    return file ? this.deliver(how, false, [{ path: file, name: path.basename(file) }]) : this.deliver('To show this chat as Nimbus, tap the address at the top and add it as a contact named Nimbus.', false);
  }

  /** What is waiting for an OK, as the core would answer it: a held step first, then the oldest tool. */
  private waiting(session: RemoteSession): string | null {
    const held = this.core.heldStep(this.core.thread(session)?.id);
    if (held) return `held:${held}`;
    const tool = this.core.pendingTools()[0];
    return tool ? `tool:${tool.id}` : null;
  }

  private async hear(text: string): Promise<void> {
    const c = this.cfg!;
    const session = c.session || {};
    const said = /^\/?(yes|y|ok|okay|approve|allow|no|n|deny)[.!]?(?:\s+(\d{4}))?[.!]?$/i.exec(text.trim());
    const what = said ? this.waiting(session) : null;
    if (said && what) {
      if (/^(no|n|deny)$/i.test(said[1])) return this.act({ kind: 'deny' });
      // Only the step this phone was last asked about; anything else is shown first
      if (c.asked?.what !== what) return this.act({ kind: 'status' });
      // In your own chat a bot on this Mac could text "yes" too, so the answer carries the number from the question
      if (c.self && !sameSecret(said[2] || '', c.asked.code)) return this.deliver(`To allow it, reply: yes ${c.asked.code}`, false);
      this.save({ asked: undefined });
      return this.act({ kind: 'approve' });
    }
    if (/^\/contact$/i.test(text.trim())) return this.sendCard();
    let action: RemoteAction;
    try {
      action = parseRemoteCommand(text);
    } catch (err) {
      return this.deliver(err instanceof RemoteInputError ? err.message : 'That did not work.', false);
    }
    return this.act(action);
  }

  private async act(action: RemoteAction, before = ''): Promise<void> {
    const session: RemoteSession = { ...(this.cfg?.session || {}), note: textingNote(this.cfg!) };
    let answer;
    try {
      answer = await this.core.handle(action, session, 'imessage');
    } catch (err) {
      return this.deliver(err instanceof RemoteInputError ? err.message : 'That did not work.', false);
    }
    this.saveSession(session);
    if (!answer.started) return this.deliver(before + answer.text, Boolean(answer.askApproval), answer.files);
    if (before) await this.deliver(before.trim(), false);
    // Apps cannot send "Read" or typing dots in iMessage: when the answer takes a moment, say it was seen
    const slow = setTimeout(() => void this.deliver(SEEN[this.seenCount++ % SEEN.length], false), this.slowMs);
    let later;
    try {
      later = await answer.started;
    } finally {
      clearTimeout(slow);
    }
    if (this.cfg?.session?.botId === session.botId) this.saveSession(session);
    // Also when the job goes on: this may answer a question you asked in the middle of it
    await this.deliver(later.text, Boolean(later.askApproval), later.files, true);
  }

  private saveSession(s: RemoteSession) {
    this.save({ session: { botId: s.botId, threadId: s.threadId, fresh: s.fresh } });
  }

  /** Photos and files you text: copied out of Messages, then handed to the bot with your words. */
  private async receive(row: MessageRow): Promise<void> {
    let files = await this.db.attachments(row.id);
    // Still coming down from iCloud: give it up to a minute
    for (let n = 0; n < 30 && files.some((f) => f.state !== 5 && f.state !== 6); n++) {
      await new Promise((r) => setTimeout(r, Math.min(2000, this.pollMs * 2)));
      files = await this.db.attachments(row.id);
    }
    // Your own chat shows the files Nimbus sent there as well
    files = files.filter((f) => !this.cfg?.self || this.now() - (this.sentNames.get(f.name) ?? 0) > 10 * 60_000);
    if (!files.length) return row.text ? this.hear(row.text) : undefined;
    const saved: string[] = [];
    for (const f of files.slice(0, 10)) {
      const from = f.path.replace(/^~(?=\/)/, os.homedir());
      try {
        if (fs.statSync(from).size > MAX_RECEIVE_BYTES) {
          await this.deliver(`${f.name || 'That file'} is over 20 MB, so Nimbus skipped it.`, false);
          continue;
        }
        saved.push(saveUnique(this.inbox, safeFileName(f.name, 'file'), fs.readFileSync(from)));
      } catch {
        await this.deliver(`Couldn't get ${f.name || 'that file'} from Messages. Send it again.`, false);
      }
    }
    if (!saved.length) return;
    const names = saved.map((f) => path.basename(f)).join(', ');
    return this.act({ kind: 'send', text: row.text || 'Here is a file from my phone.', files: saved }, `Saved ${names} in Downloads/Nimbus from phone. `);
  }

  private async push(p: RemotePush) {
    const c = this.cfg;
    if (!c?.chat) return;
    const mine = c.session?.threadId && c.session.threadId === p.threadId;
    const text = mine ? p.text : p.full ? `${p.botName}\n\n${p.text}` : `${p.botName}: ${p.text}`;
    await this.deliver(text, p.askApproval, p.files, !p.alarm);
    if (!p.alarm) return;
    const since = this.heardAt;
    for (let n = 1; n <= PHONE_REPEATS; n++) {
      setTimeout(() => {
        if (this.cfg?.chat && this.heardAt === since) void this.deliver(phoneRepeatText(text, n), false);
      }, n * PHONE_REPEAT_MS).unref?.();
    }
  }

  /** Everything to the phone is written down first, then sent, so a restart loses nothing. */
  private async deliver(text: string, askApproval: boolean, files: OutFile[] = [], chat = false): Promise<void> {
    const c = this.cfg;
    if (!c?.chat) return;
    let body = text.trim();
    if (askApproval) {
      const what = this.waiting(c.session || {});
      // Several tools waiting at once: this text may be about another one than "yes" would allow
      const clear = what?.startsWith('held:') || this.core.pendingTools().length <= 1 || body.includes('Allow it?');
      const code = String(crypto.randomInt(1000, 10_000));
      if (what && clear) {
        this.save({ asked: { what, code } });
        body += c.self ? `\n\nReply "yes ${code}" to allow it, or "no".` : '\n\nReply "yes" or "no".';
      } else body += '\n\nSend /status to answer.';
    }
    const items = [
      ...(body ? (chat && !askApproval ? bubbles(body) : [body]) : []).flatMap((part, i) =>
        telegramPages(part, { fold: false, max: 3000 }).map((p) => ({ text: p.text, askApproval: false, ...(i ? { pause: true } : {}) })),
      ),
      ...files.map((f) => ({ doc: f.path, name: f.name, caption: f.caption })),
    ];
    this.save({ outbox: [...(this.cfg?.outbox || []), ...items].slice(-50) });
    this.retryAt = 0;
    await this.flush();
  }

  private async flush(): Promise<void> {
    if (this.flushing || this.now() < this.retryAt) return;
    this.flushing = true;
    try {
      for (;;) {
        const c = this.cfg;
        const next = c?.chat ? c.outbox?.[0] : undefined;
        if (!c?.chat || !next) return;
        const mark = c.self ? SELF_MARK : '';
        if (next.doc !== undefined) await this.sendFile(c, next.doc, next.name, next.caption, mark);
        else {
          if (next.pause && this.pace) {
            await new Promise((r) => setTimeout(r, pauseBefore(next.text) * this.pace));
            // Turned off or paired again during the pause
            if (this.cfg?.chat !== c.chat) return;
          }
          this.echoes = [...this.echoes.filter((e) => this.now() - e.at < 10 * 60_000), { text: next.text.trim(), at: this.now() }].slice(-50);
          await this.app.sendText(c.chat, mark + next.text);
        }
        this.save({ outbox: (this.cfg?.outbox || []).slice(1) });
        if (this.needs === 'automation') this.needs = null;
        this.error = null;
      }
    } catch (err) {
      // Kept in the outbox and tried again shortly; Settings shows why
      this.trouble(err as Error);
      this.retryAt = this.now() + 15_000;
    } finally {
      this.flushing = false;
    }
  }

  /** Messages can take a file and quietly drop it, so it is looked up afterwards; if it did not go, say where it is. */
  private async sendFile(c: IMessageConfig, file: string, name: string, caption: string | undefined, mark: string) {
    if (!fs.existsSync(file)) return;
    const base = path.basename(file);
    for (const n of [base, name]) this.sentNames.set(n, this.now());
    const before = await this.db.lastId();
    if (caption) await this.app.sendText(c.chat!, mark + caption);
    let went = false;
    try {
      await this.app.sendFile(c.chat!, file);
      const until = Date.now() + this.fileCheckMs;
      for (;;) {
        const row = (await this.db.sentFiles(before, c.handle!)).at(-1);
        if (row && (row.error || row.state === 6)) break;
        went = Boolean(row);
        if (row?.state === 5 || Date.now() >= until) break;
        await new Promise((r) => setTimeout(r, Math.min(1000, this.fileCheckMs)));
      }
    } catch (err) {
      if (err instanceof NeedsPermission) throw err;
    }
    if (!went) await this.app.sendText(c.chat!, `${mark}Messages would not attach ${name}. It is on your Mac: ${file}`);
  }
}
