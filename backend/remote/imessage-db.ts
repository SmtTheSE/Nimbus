import { execFile } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';

/**
 * Reading this Mac's Messages history and sending through the Messages app, for the iMessage remote.
 * Apple has no iMessage API: history is a SQLite file macOS guards with Full Disk Access, and sending
 * is AppleScript, guarded with Automation. Opened read-only; message text is never logged.
 */

export interface RunResult {
  code: number;
  stdout: string;
  stderr: string;
}
export type Run = (cmd: string, args: string[], timeoutMs: number) => Promise<RunResult>;

export const runProgram: Run = (cmd, args, timeoutMs) =>
  new Promise((resolve) => {
    execFile(cmd, args, { timeout: timeoutMs, maxBuffer: 32 << 20 }, (err, stdout, stderr) =>
      resolve({ code: err ? (typeof err.code === 'number' ? err.code : 1) : 0, stdout, stderr: stderr || (err ? err.message : '') }),
    );
  });

/** macOS has not allowed something yet: which permission, so Settings can say what to turn on. */
export class NeedsPermission extends Error {
  readonly needs: 'disk' | 'automation';
  constructor(needs: 'disk' | 'automation') {
    super(needs === 'disk' ? 'Nimbus needs Full Disk Access to read your iMessages.' : 'Nimbus needs permission to use Messages (System Settings, Privacy & Security, Automation).');
    this.needs = needs;
  }
}

export interface MessageRow {
  id: number;
  text: string;
  /** Sent from this Mac's Apple Account (any of its devices), not received. */
  mine: boolean;
  /** Seconds since 1970. */
  at: number;
  /** The other side of the chat: a phone number or an email. */
  handle: string;
  chat: string;
  hasFiles: boolean;
}

export interface AttachmentRow {
  path: string;
  name: string;
  state: number;
  error: number;
}

export const messagesDb = (home = os.homedir()) => path.join(home, 'Library', 'Messages', 'chat.db');

/** Seconds between 1970 and 2001, where Messages counts from. */
const APPLE_EPOCH_S = 978307200;
export const sqlText = (s: string) => `'${s.replace(/\0/g, '').replace(/'/g, "''")}'`;

/** "E:me@example.com", "P:+1555…", "tel:+1 (555) 0100" as one comparable form; '' when it is neither. */
export function cleanHandle(raw: unknown): string {
  const s = String(raw ?? '').trim().replace(/^(?:[ep]:|tel:|mailto:)/i, '');
  if (/^[^\s@'"<>]+@[^\s@'"<>]+\.[^\s@'"<>]+$/.test(s)) return s.toLowerCase();
  const digits = s.replace(/[\s().-]/g, '');
  return /^\+?\d{5,16}$/.test(digits) ? digits : '';
}

/**
 * The words of a message. Newer macOS leaves `text` empty and keeps them in `attributedBody`, an
 * archived string: after "NSString" comes '+', a length (one byte, or 0x81 and two, or 0x82 and four), then UTF-8.
 */
export function bodyText(hexBody: string): string {
  const b = Buffer.from(hexBody || '', 'hex');
  const mark = b.indexOf('NSString');
  const plus = mark < 0 ? -1 : b.indexOf(0x2b, mark + 8);
  if (plus < 0 || plus > mark + 24 || plus + 1 >= b.length) return '';
  let at = plus + 1;
  let size = b[at++];
  if (size === 0x81 && at + 2 <= b.length) {
    size = b.readUInt16LE(at);
    at += 2;
  } else if (size === 0x82 && at + 4 <= b.length) {
    size = b.readUInt32LE(at);
    at += 4;
  } else if (size > 0x80) return '';
  return at + size > b.length ? '' : b.toString('utf8', at, at + size);
}

/** Object characters mark where a picture sits in the text. */
const plain = (s: string) => s.replace(/\uFFFC/g, '').trim();

export class MessagesDb {
  readonly file: string;
  private run: Run;
  constructor(file: string, run: Run) {
    this.file = file;
    this.run = run;
  }

  private async query<T>(sql: string): Promise<T[]> {
    const r = await this.run('/usr/bin/sqlite3', ['-readonly', '-json', '-cmd', '.timeout 2000', this.file, sql], 15_000);
    if (r.code !== 0) {
      if (/authorization denied|not authorized|not permitted/i.test(r.stderr)) throw new NeedsPermission('disk');
      if (/unable to open/i.test(r.stderr)) throw new Error('This Mac has no Messages history yet. Open Messages and sign in to iMessage first.');
      throw new Error('Could not read Messages. Nimbus will try again.');
    }
    return r.stdout.trim() ? (JSON.parse(r.stdout) as T[]) : [];
  }

  async lastId(): Promise<number> {
    return Number((await this.query<{ id: number | null }>('SELECT MAX(ROWID) AS id FROM message;'))[0]?.id) || 0;
  }

  /** New one-to-one iMessages after `id`. Never groups, texts (SMS senders can be faked), or reactions. */
  async after(id: number, handle?: string): Promise<MessageRow[]> {
    const rows = await this.query<{ id: number; text: string | null; body: string | null; mine: number; at: number; handle: string; chat: string; files: number }>(
      'SELECT m.ROWID AS id, m.text AS text, hex(m.attributedBody) AS body, m.is_from_me AS mine, m.date / 1000000000 AS at, ' +
        'c.chat_identifier AS handle, c.guid AS chat, m.cache_has_attachments AS files FROM message m ' +
        'JOIN chat_message_join j ON j.message_id = m.ROWID JOIN chat c ON c.ROWID = j.chat_id ' +
        `WHERE m.ROWID > ${Math.trunc(id)} AND c.style = 45 AND m.service = 'iMessage' AND m.item_type = 0 AND m.associated_message_type = 0 ` +
        `${handle ? `AND c.chat_identifier = ${sqlText(handle)} ` : ''}ORDER BY m.ROWID LIMIT 200;`,
    );
    return rows.map((r) => ({
      id: r.id,
      text: plain(r.text || bodyText(r.body || '')),
      mine: r.mine === 1,
      at: r.at + APPLE_EPOCH_S,
      handle: r.handle,
      chat: r.chat,
      hasFiles: r.files === 1,
    }));
  }

  async attachments(messageId: number): Promise<AttachmentRow[]> {
    return this.query<AttachmentRow>(
      "SELECT COALESCE(a.filename, '') AS path, COALESCE(a.transfer_name, '') AS name, a.transfer_state AS state, m.error AS error FROM attachment a " +
        `JOIN message_attachment_join j ON j.attachment_id = a.ROWID JOIN message m ON m.ROWID = j.message_id WHERE m.ROWID = ${Math.trunc(messageId)};`,
    );
  }

  /** Files this Mac sent to `handle` after message `id`: did Messages really take the last one? */
  async sentFiles(id: number, handle: string): Promise<AttachmentRow[]> {
    return this.query<AttachmentRow>(
      "SELECT '' AS path, COALESCE(a.transfer_name, '') AS name, a.transfer_state AS state, m.error AS error FROM message m " +
        'JOIN message_attachment_join aj ON aj.message_id = m.ROWID JOIN attachment a ON a.ROWID = aj.attachment_id ' +
        'JOIN chat_message_join j ON j.message_id = m.ROWID JOIN chat c ON c.ROWID = j.chat_id ' +
        `WHERE m.ROWID > ${Math.trunc(id)} AND m.is_from_me = 1 AND c.chat_identifier = ${sqlText(handle)} ORDER BY m.ROWID;`,
    );
  }
}

// The chat and the text are arguments, never part of the script, so no message can become code
const SEND_TEXT = 'on run argv\ntell application "Messages" to send (item 2 of argv) to chat id (item 1 of argv)\nend run';
const SEND_FILE = 'on run argv\nset f to POSIX file (item 2 of argv)\ntell application "Messages" to send f to chat id (item 1 of argv)\nend run';
// Only accounts signed in right now. Never from history: an old account there may be another person's
const ACCOUNTS = `set found to ""
tell application "Messages"
repeat with a in accounts
try
if (service type of a is iMessage) and (enabled of a) and (connection status of a is connected) then set found to found & (description of a) & linefeed
end try
end repeat
end tell
return found`;

export class MessagesApp {
  private run: Run;
  constructor(run: Run) {
    this.run = run;
  }

  private async script(args: string[], timeoutMs = 30_000): Promise<string> {
    const r = await this.run('/usr/bin/osascript', ['-e', ...args], timeoutMs);
    if (r.code === 0) return r.stdout;
    if (/-1743|not authori[sz]ed/i.test(r.stderr)) throw new NeedsPermission('automation');
    throw new Error('Messages could not send that. Check that it is open and signed in to iMessage.');
  }

  /** Opens Messages if needed and asks macOS for the Automation permission; its iMessage addresses. */
  async accounts(): Promise<string[]> {
    // Long enough for a person to read and answer the permission alert
    const out = await this.script([ACCOUNTS], 120_000).catch((err: Error) => {
      if (err instanceof NeedsPermission) throw err;
      return '';
    });
    return [...new Set(out.split('\n').map(cleanHandle).filter(Boolean))];
  }

  async sendText(chat: string, text: string): Promise<void> {
    await this.script([SEND_TEXT, chat, text]);
  }

  async sendFile(chat: string, file: string): Promise<void> {
    await this.script([SEND_FILE, chat, file]);
  }
}
