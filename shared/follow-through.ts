/**
 * Keeping things in mind, the way a good assistant does. You mention an interview on Friday: the bot asks
 * on Friday evening how it went. The bot says "I'll look again tomorrow": tomorrow it does. Every item
 * points at the words it came from, is asked about once, and is let go when you already said how it went,
 * moved it or called it off. Pure: the clock is passed in.
 */
import { readWhen } from './reminders.ts';

export interface FollowUp {
  id: string;
  projectId: string;
  threadId: string;
  /** What it is about, as said back to you: "the interview", "your sister's exam". */
  about: string;
  /** The word that names it ("interview"), to recognise when you talk about it again. */
  key: string;
  /** The sentence it came from. */
  quote: string;
  /** What the bot will say. */
  ask: string;
  /** When the thing itself happens, and when the bot brings it up. */
  eventAt: string;
  at: string;
  createdAt: string;
  status: 'waiting' | 'asked' | 'settled' | 'dropped';
  decidedAt?: string;
}

export type FoundEvent = Pick<FollowUp, 'about' | 'key' | 'quote' | 'ask' | 'eventAt' | 'at'>;

const HOUR = 3600_000;
const DAY = 24 * HOUR;
/** Nobody is asked about something more than two months out, or that starts in a moment. */
const MIN_AHEAD = 20 * 60_000;
const MAX_AHEAD = 60 * DAY;

type Kind = 'went' | 'was' | 'health';
/** What people like to be asked about afterwards. `hours` = how long it takes; 0 = ask the next morning. */
const EVENTS: { re: RegExp; kind: Kind; hours: number }[] = [
  { re: /\b(?:job |final |phone |second |visa )?interview\b/i, kind: 'went', hours: 2 },
  { re: /\b(?:(?:driving|math|maths|english|language|history|physics|chemistry|biology|entrance|final) )?(?:exam|finals|test)\b(?! (?:run|build|case|suite|env|flight|data|file|user|account|plan|coverage|server|version|page))/i, kind: 'went', hours: 3 },
  { re: /\b(?:presentation|pitch|demo|keynote|audition|recital|performance review|viva|thesis defen[cs]e|court hearing)\b/i, kind: 'went', hours: 2 },
  { re: /\b(?:surgery|operation|biopsy|scan results|chemo)\b/i, kind: 'health', hours: 0 },
  { re: /\b(?:(?:doctor'?s?|dentist'?s?|dental|hospital|medical|vet) )(?:appointment|visit|check-?up)\b/i, kind: 'went', hours: 2 },
  { re: /\b(?:(?:big|important|first|board|client|investor) )?(?:meeting|call) with (?:(?:the|my|our|a) )?[\p{L}][\p{L}'’-]*(?: [\p{Lu}][\p{L}'’-]*)?/iu, kind: 'went', hours: 2 },
  { re: /\b(?:big|important|board|client|investor) (?:meeting|call)\b/i, kind: 'went', hours: 2 },
  { re: /\b(?:flight|trip|holiday|vacation)\b/i, kind: 'was', hours: 0 },
  { re: /\b(?:wedding|party|concert|first date|dinner date|graduation)\b/i, kind: 'was', hours: 0 },
  { re: /\b(?:marathon|half marathon|race|tournament)\b/i, kind: 'went', hours: 0 },
];

const RELATION = "wife|husband|partner|girlfriend|boyfriend|fianc[eé]e?|mom|mum|mother|dad|father|sister|brother|son|daughter|kid|friend|best friend|boss|colleague|cousin|aunt|uncle|grandma|grandmother|grandpa|grandfather";
const MINE = /\b(?:i have|i['’]ve got|i got|i['’]m having|i am having|i['’]m (?:giving|doing|taking|sitting|flying|presenting)|i am (?:giving|doing|taking|presenting)|we have|we['’]ve got|there['’]?s my|my|our)\b/i;
const THEIRS = new RegExp(`\\bmy (${RELATION})(?:['’]s| has| has got| is having)\\b`, 'i');
/** Words of someone else, something to write, a condition, or something already over. */
const NOT_MINE = /\b(?:remind|reminder|alarm|write|draft|reply|respond|translate|rewrite|subject|saying|tell (?:him|her|them|\p{Lu}\w+)|if|unless|pretend|imagine|example|don['’]?t have|no longer|cancel|cancell?ed|called off|went|had|was|were|did)\b/iu;

const sentences = (text: string): string[] =>
  text.replace(/```[\s\S]*?```/g, ' ').split('\n').filter((l) => !/^\s*>/.test(l)).join('\n')
    .split(/(?<=[.!?])\s+|\n+/).map((s) => s.replace(/\s+/g, ' ').trim()).filter(Boolean);

/** The first moment named anywhere in a sentence. */
function momentIn(sentence: string, now: Date): { atMs: number; explicit: boolean } | null {
  for (const m of sentence.matchAll(/(?<=^|[\s,(])(?=\S)/g)) {
    const when = readWhen(sentence.slice(m.index), now);
    if (when) return { atMs: when.atMs, explicit: when.explicit };
  }
  return null;
}

const atHour = (ms: number, addDays: number, h: number, min = 0): number => {
  const d = new Date(ms);
  d.setDate(d.getDate() + addDays);
  d.setHours(h, min, 0, 0);
  return d.getTime();
};

const KEY = /(interview|exam|finals|test|presentation|pitch|demo|keynote|audition|recital|review|viva|defen[cs]e|hearing|surgery|operation|biopsy|results|chemo|appointment|visit|check-?up|meeting|call|flight|trip|holiday|vacation|wedding|party|concert|date|graduation|marathon|race|tournament)/i;
/** The word that names it, so "the interview at Acme" and "my interview" are the same thing. */
export const keyOf = (name: string): string => (KEY.exec(name)?.[1] ?? name.split(' ').at(-1) ?? name).toLowerCase();

/** When to bring it up: once it is over, at an hour people like to talk. */
export function askTime(eventMs: number, explicit: boolean, hours: number): number {
  if (!hours) return atHour(eventMs, 1, 10);
  const over = explicit ? eventMs + hours * HOUR : atHour(eventMs, 0, 18);
  const h = new Date(over).getHours();
  if (h >= 21) return atHour(over, 1, 9, 30);
  return h < 9 ? atHour(over, 0, 9, 30) : over;
}

/** Something of yours that is coming up, said in passing. Null when nothing is, or it is not clearly yours. */
export function eventIn(text: string, now: Date): FoundEvent | null {
  if (text.length > 1200) return null; // pasted, not said
  for (const s of sentences(text)) {
    if (s.length > 300 || NOT_MINE.test(s)) continue;
    const theirs = THEIRS.exec(s);
    if (!theirs && !MINE.test(s)) continue;
    const hit = EVENTS.map((e) => ({ e, m: e.re.exec(s) })).find((x) => x.m);
    const when = hit && momentIn(s, now);
    if (!hit?.m || !when) continue;
    const ahead = when.atMs - now.getTime();
    if (ahead < MIN_AHEAD || ahead > MAX_AHEAD) continue;
    const said = hit.m[0].replace(/ with (?:my|our) /i, (w) => w.replace(/my|our/i, 'your'));
    // "a meeting with Minh tomorrow": the day is not part of the name
    const name = said.replace(/ (?:on|at|in|this|next|today|tonight|tomorrow|tmrw)$/i, '').replace(/^(?:Big|Important|First|Board|Client)/, (w) => w.toLowerCase());
    const whose = theirs ? `your ${theirs[1].toLowerCase()}'s` : hit.e.kind === 'health' ? 'your' : 'the';
    const about = `${whose} ${name}`;
    const ask =
      hit.e.kind === 'health' ? `I was thinking of ${theirs ? `your ${theirs[1].toLowerCase()}` : 'you'}. How are ${theirs ? 'things' : 'you doing'} after the ${name}?`
      : hit.e.kind === 'was' ? `How was ${about}?`
      : `How did ${about} go?`;
    return {
      about,
      key: keyOf(name),
      quote: s.slice(0, 200),
      ask,
      eventAt: new Date(when.atMs).toISOString(),
      at: new Date(askTime(when.atMs, when.explicit, hit.e.hours)).toISOString(),
    };
  }
  return null;
}

const PROMISE = /\bI(?:['’]ll| will|['’]m going to| am going to)\s+(?:also |then |just )?((?:check|look|follow up|try|get back|come back|circle back|report back|let you know|have another look|take another look|review)\b.*)/i;
/** Things only you can start, offers, and reminders (Nimbus says those itself). */
const NOT_PROMISED = /\b(?:if|unless|once you|when you|after you|as soon as|until you|remind|would you like|want me|shall i|should i|or i)\b|\?\s*$/i;

/** Something the bot said it would come back to at a named time: "I'll check again tomorrow at 9." */
export function promiseIn(reply: string, now: Date): { what: string; quote: string; at: string } | null {
  for (const s of sentences(reply)) {
    if (s.length > 300 || NOT_PROMISED.test(s)) continue;
    const m = PROMISE.exec(s);
    const when = m && momentIn(m[1], now);
    if (!m || !when || when.atMs - now.getTime() < 5 * 60_000 || when.atMs - now.getTime() > 31 * DAY) continue;
    return { what: m[1].replace(/[.!]+$/, ''), quote: s, at: new Date(when.atMs).toISOString() };
  }
  return null;
}

/** What the bot is asked to do when the time it named comes. */
export function promisePrompt(quote: string): string {
  return `Earlier in this chat you told me: "${quote}" That time is now. Do what you said you would, for real, with your tools. Then tell me in one or two sentences what you found, and what it means for me. If nothing changed, say that. If it still is not settled, ask whether I want you to keep looking.`;
}

const OFF = /\b(?:cancell?ed|called off|not happening|fell through|isn['’]t happening|no longer)\b/i;
const MOVED = /\b(?:moved|postponed|rescheduled|pushed|delayed|now on|changed to)\b/i;
const OVER = /\b(?:went|was|passed|failed|aced|nailed|bombed|got (?:the|an?|it)|finished|is over|all done|survived|rejected|landed)\b/i;

export type Settled = { kind: 'dropped' } | { kind: 'settled' } | { kind: 'moved'; eventAt: string; at: string };

/** What your message does to something the bot keeps in mind. Null when it is about something else. */
export function settles(text: string, f: Pick<FollowUp, 'key' | 'eventAt'>, now: Date): Settled | null {
  for (const s of sentences(text)) {
    if (!new RegExp(`\\b${f.key.replace(/[^\w-]/g, '.')}`, 'i').test(s) || /\?\s*$/.test(s)) continue;
    if (MOVED.test(s)) {
      const when = momentIn(s, now);
      return when ? { kind: 'moved', eventAt: new Date(when.atMs).toISOString(), at: new Date(askTime(when.atMs, when.explicit, 2)).toISOString() } : { kind: 'dropped' };
    }
    if (OFF.test(s)) return { kind: 'dropped' };
    if (OVER.test(s) && now.getTime() > Date.parse(f.eventAt) - 12 * HOUR) return { kind: 'settled' };
  }
  return null;
}

/** "Stop asking how things went": off for good, until you turn it on again. */
export function turnsOffCheckIns(text: string): boolean {
  return /^(?:please )?(?:stop|quit|don['’]?t|do not|no need to) (?:asking|ask|checking|check)(?: me)?(?: (?:in|up))?(?: on me)?(?: about)? ?(?:how (?:things|it|everything|stuff|my \w+) (?:went|goes|go|go(?:es)? for me|is going))?(?: (?:anymore|any more|please))?[.! ]*$/i.test(text.trim()) &&
    /how|check/i.test(text);
}

/** The words said when the time comes; days late, they say which day it was. */
export function askWords(f: Pick<FollowUp, 'ask' | 'eventAt'>, now: Date): string {
  const late = now.getTime() - Date.parse(f.eventAt);
  if (late < 2 * DAY) return f.ask;
  const day = new Intl.DateTimeFormat('en-US', { weekday: 'long' }).format(new Date(f.eventAt));
  return f.ask.replace(/ go\?$/, ` on ${day} go?`);
}

/** For the turn in which you answer: a person listens first. */
export function answerNote(about: string): string {
  return `You just asked how ${about} went, and this is their answer. Respond the way someone who cares would: one honest sentence about what they actually said, not a cheer. Then at most one useful thing you could do next, only if something in their answer calls for it. Do not start work they did not ask for.`;
}
