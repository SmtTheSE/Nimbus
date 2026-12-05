/**
 * Bot cards: share a bot as a link, add a bot from a link.
 *
 * A card holds only what describes the bot's job: name, look, one line, its instructions, its scope,
 * and its clock routines. It never holds the bot's memory, knowledge notes, pinned files,
 * connections, or folder/mail/webhook routines (those name the sharer's own folders and mail).
 *
 * The card travels in the link's #fragment, compressed (deflate-raw, base64url). The fragment is
 * never sent to a server, so sharing a bot uploads nothing. Anyone can write a link, so a card
 * from a link is untrusted: Nimbus checks every field here, shows the instructions in full
 * before adding, and adds its routines switched off.
 */
import { describeSchedule, parseSchedule } from './schedule.ts';
import type { Schedule } from './schedule.ts';

export const BOT_LINK_BASE = 'https://smtthese.github.io/Nimbus/';
const PREFIX = '#bot=';
const VERSION = 1;

export const CARD_LIMITS = Object.freeze({
  name: 40,
  tagline: 140,
  instructions: 6000,
  scopeItems: 20,
  scopeItem: 80,
  routines: 5,
  routineName: 60,
  routinePrompt: 1500,
  /** The whole link, so it still pastes into Reddit, Discord and chat apps. */
  link: 12000,
});

export interface BotCardRoutine {
  name: string;
  prompt: string;
  schedule: Schedule;
}

export interface BotCard {
  v: number;
  name: string;
  emoji: string;
  accent: string;
  tagline: string;
  instructions: string;
  scope: string[];
  routines: BotCardRoutine[];
}

export class BotCardError extends Error {}

const SHAREABLE_SCHEDULES = new Set(['manual', 'every', 'weekly']);

// Control characters (except tab and newline) and bidi overrides can hide text from the reader
// eslint-disable-next-line no-control-regex
const HIDDEN = /[\u0000-\u0008\u000b-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff]/g;

function text(raw: unknown, field: string, max: number, { required = true, multiline = false } = {}): string {
  if (raw == null || raw === '') {
    if (required) throw new BotCardError(`The bot's ${field} is missing.`);
    return '';
  }
  if (typeof raw !== 'string') throw new BotCardError(`The bot's ${field} must be text.`);
  let s = raw.replace(HIDDEN, '');
  if (!multiline) s = s.replace(/\s+/g, ' ');
  s = s.trim();
  if (required && !s) throw new BotCardError(`The bot's ${field} is missing.`);
  if (s.length > max) throw new BotCardError(`The bot's ${field} is too long (${s.length} characters, at most ${max}).`);
  return s;
}

/** Checks a card from anywhere (a link, the renderer) and returns a clean copy, or throws a plain reason. */
export function parseBotCard(raw: unknown): BotCard {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new BotCardError('This is not a Nimbus bot.');
  const r = raw as Record<string, unknown>;
  if (r.v !== VERSION) throw new BotCardError('This bot link is from a newer Nimbus. Update Nimbus to add it.');
  const emoji = text(r.emoji, 'icon', 16, { required: false }) || '🤖';
  const accent = typeof r.accent === 'string' && /^#[0-9a-fA-F]{6}$/.test(r.accent) ? r.accent.toLowerCase() : '#2563eb';
  if (r.scope != null && !Array.isArray(r.scope)) throw new BotCardError("The bot's scope must be a list.");
  const scopeRaw = (r.scope as unknown[] | undefined) || [];
  if (scopeRaw.length > CARD_LIMITS.scopeItems) throw new BotCardError(`The bot's scope has too many items (at most ${CARD_LIMITS.scopeItems}).`);
  if (r.routines != null && !Array.isArray(r.routines)) throw new BotCardError("The bot's routines must be a list.");
  const routinesRaw = (r.routines as unknown[] | undefined) || [];
  if (routinesRaw.length > CARD_LIMITS.routines) throw new BotCardError(`The bot has too many routines (at most ${CARD_LIMITS.routines}).`);
  const routines = routinesRaw.map((x, i) => {
    const o = (x && typeof x === 'object' ? x : {}) as Record<string, unknown>;
    const kind = (o.schedule as { kind?: unknown } | undefined)?.kind;
    if (!SHAREABLE_SCHEDULES.has(String(kind))) throw new BotCardError(`Routine ${i + 1} must run on a clock (folder, mail and webhook routines can't be shared).`);
    let schedule: Schedule;
    try {
      schedule = parseSchedule(o.schedule);
    } catch (err) {
      throw new BotCardError(`Routine ${i + 1}: ${(err as Error).message}`);
    }
    return {
      name: text(o.name, `routine ${i + 1} name`, CARD_LIMITS.routineName),
      prompt: text(o.prompt, `routine ${i + 1} request`, CARD_LIMITS.routinePrompt, { multiline: true }),
      schedule,
    };
  });
  return {
    v: VERSION,
    name: text(r.name, 'name', CARD_LIMITS.name),
    emoji: [...emoji].slice(0, 2).join(''),
    accent,
    tagline: text(r.tagline, 'one-line description', CARD_LIMITS.tagline, { required: false }),
    instructions: text(r.instructions, 'instructions', CARD_LIMITS.instructions, { multiline: true }),
    scope: scopeRaw.map((s, i) => text(s, `scope item ${i + 1}`, CARD_LIMITS.scopeItem)),
    routines,
  };
}

/** The card for one of your bots: its job only, never its memory, notes, files or connections. */
export function cardFromBot(
  bot: { name: string; emoji?: string; accent?: string; description?: string; instructions?: string; scope?: string[] },
  routines: { name: string; prompt: string; schedule: Schedule }[] = []
): BotCard {
  return parseBotCard({
    v: VERSION,
    name: bot.name,
    emoji: bot.emoji,
    accent: bot.accent,
    tagline: (bot.description || '').slice(0, CARD_LIMITS.tagline),
    instructions: bot.instructions,
    scope: (bot.scope || []).slice(0, CARD_LIMITS.scopeItems),
    routines: routines.filter((r) => SHAREABLE_SCHEDULES.has(r.schedule.kind)).slice(0, CARD_LIMITS.routines),
  });
}

/** What a shared link leaves out, said plainly for the Share panel. */
export function leftOut(routines: { schedule: Schedule }[]): string[] {
  const out = ['memory', 'knowledge notes', 'files', 'connections'];
  const private_ = routines.filter((r) => !SHAREABLE_SCHEDULES.has(r.schedule.kind)).length;
  if (private_) out.push(`${private_} folder or mail routine${private_ === 1 ? '' : 's'}`);
  return out;
}

const b64url = (bytes: Uint8Array): string => {
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};
const fromB64url = (s: string): Uint8Array => {
  if (!/^[A-Za-z0-9_-]+$/.test(s)) throw new BotCardError('This bot link is broken. Copy the whole link again.');
  const bin = atob(s.replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
};

async function pipe(bytes: Uint8Array, stream: CompressionStream | DecompressionStream, cap = Infinity): Promise<Uint8Array> {
  const source = new ReadableStream<Uint8Array>({
    start(c) {
      c.enqueue(bytes);
      c.close();
    },
  });
  const out = source.pipeThrough(stream as unknown as TransformStream<Uint8Array, Uint8Array>).getReader();
  const parts: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { value, done } = await out.read();
    if (done) break;
    size += value.length;
    if (size > cap) {
      await out.cancel();
      throw new BotCardError('This bot link is too big.');
    }
    parts.push(value);
  }
  const all = new Uint8Array(size);
  let at = 0;
  for (const p of parts) {
    all.set(p, at);
    at += p.length;
  }
  return all;
}

/** A link anyone can open: the web page shows the bot, and Nimbus can add it. */
export async function botCardLink(card: BotCard): Promise<string> {
  const clean = parseBotCard(card);
  const packed = await pipe(new TextEncoder().encode(JSON.stringify(clean)), new CompressionStream('deflate-raw'));
  const link = `${BOT_LINK_BASE}${PREFIX}${b64url(packed)}`;
  if (link.length > CARD_LIMITS.link) throw new BotCardError('This bot is too big for a link. Shorten its instructions.');
  return link;
}

/** Reads a card from a link (or from just its #bot= part). Throws a plain reason when it isn't one. */
export async function readBotCardLink(link: string): Promise<BotCard> {
  const s = String(link || '').trim();
  if (s.length > CARD_LIMITS.link) throw new BotCardError('This bot link is too big.');
  const at = s.indexOf(PREFIX);
  if (at < 0) throw new BotCardError('This is not a Nimbus bot link. It should contain "#bot=".');
  const bytes = fromB64url(s.slice(at + PREFIX.length).split(/[&\s]/)[0]);
  let json: unknown;
  try {
    // Decompressed size is capped, so a tiny link can't expand into something huge
    const raw = await pipe(bytes, new DecompressionStream('deflate-raw'), 64 * 1024);
    json = JSON.parse(new TextDecoder().decode(raw));
  } catch (err) {
    if (err instanceof BotCardError) throw err;
    throw new BotCardError('This bot link is broken. Copy the whole link again.');
  }
  return parseBotCard(json);
}

/** "Fridays 17:00", "Every 30 minutes", "When you run it". */
export function describeCardRoutine(r: BotCardRoutine): string {
  return describeSchedule(r.schedule);
}
