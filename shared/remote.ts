/**
 * Phone remote: the small set of things a phone may ask Nimbus to do, checked at the boundary.
 * Telegram and the Wi-Fi page both turn what they receive into a RemoteAction here; nothing else
 * from a phone reaches the app. Pure and deterministic: see tests/remote.test.ts.
 */

export type RemoteAction =
  | { kind: 'help' }
  | { kind: 'bots' }
  | { kind: 'use'; bot: string }
  | { kind: 'status' }
  | { kind: 'new' }
  | { kind: 'stop' }
  | { kind: 'approve' }
  | { kind: 'deny' }
  /** A picture of this computer's screen right now, sent only to the phone that asked. */
  | { kind: 'screen' }
  /** A repeating task ("every morning at 8, brief me"); see shared/remote-tasks.ts. */
  | { kind: 'task'; text: string }
  | { kind: 'tasks' }
  /** Stop task number `n` (as /tasks numbers them) or run it now. */
  | { kind: 'cancel'; n: number }
  | { kind: 'run'; n: number }
  /** `files`: paths on this computer to hand to the bot (only Telegram sets these, after saving what you sent). */
  | { kind: 'send'; text: string; files?: string[] };

export class RemoteInputError extends Error {}

/** Longest message a phone may send in one go (Telegram allows 4096). */
export const MAX_REMOTE_TEXT = 4000;

const HIDDEN = new RegExp(`[${[0x0000, 0x0008].map(hex).join('-')}${hex(0x000b)}${hex(0x000c)}${[0x000e, 0x001f].map(hex).join('-')}${hex(0x007f)}${[0x200b, 0x200f].map(hex).join('-')}${[0x202a, 0x202e].map(hex).join('-')}${[0x2066, 0x2069].map(hex).join('-')}${hex(0xfeff)}]`, 'g');
function hex(code: number): string {
  return `\\u${code.toString(16).padStart(4, '0')}`;
}

/** Removes characters that can hide or reorder text, keeps new lines and tabs. */
export function cleanRemoteText(raw: unknown): string {
  if (typeof raw !== 'string') throw new RemoteInputError('Send text.');
  const text = raw.replace(HIDDEN, '').trim();
  if (!text) throw new RemoteInputError('Send some text.');
  if (text.length > MAX_REMOTE_TEXT) throw new RemoteInputError(`That message is too long (${text.length} characters; the most is ${MAX_REMOTE_TEXT}).`);
  return text;
}

const COMMANDS: Record<string, RemoteAction['kind']> = {
  help: 'help',
  start: 'help',
  bots: 'bots',
  use: 'use',
  status: 'status',
  new: 'new',
  stop: 'stop',
  approve: 'approve',
  yes: 'approve',
  deny: 'deny',
  no: 'deny',
  screen: 'screen',
  task: 'task',
  tasks: 'tasks',
  cancel: 'cancel',
  run: 'run',
};

/**
 * Reads one message from the phone. "/bots", "/use Inbox", "/status", "/stop", "/approve", "/deny"
 * are commands (a Telegram "@botname" suffix is ignored); anything else goes to the current bot.
 */
export function parseRemoteCommand(raw: unknown): RemoteAction {
  const text = cleanRemoteText(raw);
  const m = /^\/([a-z]+)(?:@\w+)?(?:\s+([\s\S]*))?$/i.exec(text);
  if (!m) return { kind: 'send', text };
  const kind = COMMANDS[m[1].toLowerCase()];
  const arg = (m[2] || '').trim();
  if (!kind) throw new RemoteInputError(`Nimbus doesn't know /${m[1]}. Send /help for the list.`);
  if (kind === 'use') {
    if (!arg) throw new RemoteInputError('Say which bot: /use Inbox');
    return { kind: 'use', bot: arg.slice(0, 80) };
  }
  if (kind === 'task') {
    if (!arg) throw new RemoteInputError('Say when and what: /task every morning at 8, brief me on my calendar and mail');
    return { kind: 'task', text: arg };
  }
  if (kind === 'cancel' || kind === 'run') return { kind, n: taskNumber(arg, kind) };
  return { kind } as RemoteAction;
}

function taskNumber(raw: unknown, kind: 'cancel' | 'run'): number {
  const n = Number(String(raw ?? '').trim());
  if (!Number.isInteger(n) || n < 1 || n > 999) throw new RemoteInputError(`Say which task, by its number in /tasks: /${kind} 1`);
  return n;
}

/** What a Wi-Fi page request body may contain; anything else is refused. */
export function parseRemoteRequest(body: unknown): RemoteAction {
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw new RemoteInputError('Send a JSON object.');
  const { action, text, bot, n } = body as Record<string, unknown>;
  switch (action) {
    case 'send':
      return { kind: 'send', text: cleanRemoteText(text) };
    case 'use':
      return { kind: 'use', bot: cleanRemoteText(bot).slice(0, 80) };
    case 'task':
      return { kind: 'task', text: cleanRemoteText(text) };
    case 'cancel':
    case 'run':
      return { kind: action, n: taskNumber(n, action) };
    case 'tasks':
    case 'bots':
    case 'status':
    case 'new':
    case 'stop':
    case 'approve':
    case 'deny':
    case 'help':
    case 'screen':
      return { kind: action };
    default:
      throw new RemoteInputError('Unknown action.');
  }
}

/** Picks a bot by name: exact (any case) first, then a single name that starts with it. */
export function findBot<T extends { id: string; name: string }>(bots: T[], query: string): T | null {
  const q = query.trim().toLowerCase();
  if (!q) return null;
  const exact = bots.find((b) => b.name.toLowerCase() === q || b.id === query.trim());
  if (exact) return exact;
  const starts = bots.filter((b) => b.name.toLowerCase().startsWith(q));
  return starts.length === 1 ? starts[0] : null;
}

/** Telegram refuses messages over 4096 characters: keep the start, say it was cut. */
export function fitTelegram(text: string, max = 4000): string {
  const t = text.trim() || '(empty reply)';
  return t.length <= max ? t : `${t.slice(0, max - 40).trimEnd()}\n\n(cut short; open Nimbus for the rest)`;
}

/** A longer message shows its start; the rest folds into Telegram's own "Show more" block. */
export const TELEGRAM_FOLD = 900;
const TELEGRAM_LEAD = 600;

export interface TelegramPage {
  text: string;
  /** Everything from here on (UTF-16 index, as Telegram counts) folds away. */
  foldAt?: number;
}

/** Where to break `t` at or before `max`: after a paragraph, a line, a sentence or a word, never inside one. */
function breakAt(t: string, max: number): number {
  if (t.length <= max) return t.length;
  for (const sep of ['\n\n', '\n', '. ', ' ']) {
    const at = t.lastIndexOf(sep, max - sep.length);
    if (at > max / 2) return at + sep.length;
  }
  // No good place: at least not through the middle of an emoji
  return /[\uD800-\uDBFF]/.test(t[max - 1]) ? max - 1 : max;
}

/** The whole of `text` as Telegram messages (at most 4000 characters each). Nothing is cut off. */
export function telegramPages(text: string, { fold = true, max = 4000 }: { fold?: boolean; max?: number } = {}): TelegramPage[] {
  let rest = text.trim() || '(empty reply)';
  const folds = fold && rest.length > TELEGRAM_FOLD;
  const pages: TelegramPage[] = [];
  while (rest) {
    const page = rest.slice(0, breakAt(rest, max));
    rest = rest.slice(page.length).trimStart();
    const shown = page.trimEnd();
    if (!folds) pages.push({ text: shown });
    else {
      // Only the first message keeps some plain text; a later one is all fold
      const lead = pages.length ? 0 : breakAt(shown, TELEGRAM_LEAD);
      pages.push(lead < shown.length ? { text: shown, foldAt: lead } : { text: shown });
    }
  }
  return pages;
}

export const REMOTE_HELP = [
  'Write anything and the current bot does it on your computer.',
  '/bots  list your bots',
  '/use Name  switch bot',
  '/new  start a new chat',
  '/status  what it is doing',
  '/stop  stop the current job',
  '/screen  see your computer screen now',
  '/tasks  your repeating tasks; /cancel 2 stops one, /run 2 runs it now',
  'Start a message with "every" to make one: every morning at 8, brief me on my calendar and mail',
  '/approve or /deny  answer a step that needs your OK',
].join('\n');

/** One line of a job's live checklist, as the orchestrator reports it. */
export interface ProgressItem {
  content: string;
  status: 'pending' | 'in_progress' | 'completed' | 'cancelled';
}

const PROGRESS_MARK: Record<ProgressItem['status'], string> = { completed: '\u2713', in_progress: '\u25B6', pending: '\u25CB', cancelled: '\u2013' };

/** The live work message a phone sees while a bot works (and, with `end`, after): done, doing, next. */
export function progressText(botName: string, items: readonly ProgressItem[], end?: 'finished' | 'stopped', now = ''): string {
  const counted = items.filter((i) => i.status !== 'cancelled');
  const finished = counted.filter((i) => i.status === 'completed').length;
  const head = end ? `${botName} ${end}` : `${botName} is working`;
  const lines = items.slice(0, 12).map((i) => `${PROGRESS_MARK[i.status] || PROGRESS_MARK.pending} ${i.content.replace(/\s+/g, ' ').slice(0, 140)}`);
  if (items.length > 12) lines.push(`+ ${items.length - 12} more`);
  const count = counted.length ? ` (${finished}/${counted.length})` : '';
  // While it works, the line under the heading says what it is doing right now
  const nowLine = now.replace(/\s+/g, ' ').trim().slice(0, 120);
  const repeats = items.some((i) => i.status === 'in_progress' && i.content.replace(/\s+/g, ' ').trim() === nowLine);
  const live = !end && nowLine && !repeats ? `\n${nowLine}` : '';
  return [`${head}${count}${live}`, ...lines].join('\n');
}

/** Six digits, from a CSPRNG, shown in Nimbus and typed into Telegram once to pair. */
export function pairingCode(randomBytes: (n: number) => Uint8Array): string {
  const b = randomBytes(4);
  const n = ((b[0] << 24) | (b[1] << 16) | (b[2] << 8) | b[3]) >>> 0;
  return String(n % 1_000_000).padStart(6, '0');
}

/** Compares secrets in time that doesn't depend on where they differ. */
export function sameSecret(a: string, b: string): boolean {
  if (typeof a !== 'string' || typeof b !== 'string' || !a || !b) return false;
  let diff = a.length ^ b.length;
  for (let i = 0; i < Math.max(a.length, b.length); i++) diff |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
  return diff === 0;
}

/** A Telegram bot token as BotFather gives it: digits, a colon, 35 URL-safe characters. */
export function isTelegramToken(raw: unknown): raw is string {
  return typeof raw === 'string' && /^\d{5,12}:[A-Za-z0-9_-]{30,50}$/.test(raw.trim());
}

/** Counts failures per key and blocks a key after too many in a window. */
export class FailureLimiter {
  private hits = new Map<string, number[]>();
  private max: number;
  private windowMs: number;
  constructor(max = 10, windowMs = 60_000) {
    this.max = max;
    this.windowMs = windowMs;
  }
  blocked(key: string, now = Date.now()): boolean {
    const list = (this.hits.get(key) || []).filter((t) => now - t < this.windowMs);
    this.hits.set(key, list);
    return list.length >= this.max;
  }
  fail(key: string, now = Date.now()): void {
    const list = (this.hits.get(key) || []).filter((t) => now - t < this.windowMs);
    list.push(now);
    this.hits.set(key, list);
  }
}
