/**
 * Reminders and one-time tasks: "remind me at 5pm to call mom", "remind me in 20 minutes to take the
 * pasta out", "tomorrow at 8, brief me on my calendar". Pure and deterministic: the clock is passed in,
 * and every moment is built in local time with setDate/setHours, so daylight-saving shifts keep the
 * wall-clock time. Words either read as one clear moment, or not at all (and go to the bot as usual).
 */
import { readTime } from './remote-tasks.ts';

/** A one-time moment is at least this far ahead (a minute) and at most a year. */
export const MIN_AHEAD_MS = 60_000;
export const MAX_AHEAD_MS = 366 * 86400_000;
/** Delivered later than this (the computer slept, Nimbus was closed), the reminder says so. */
export const LATE_MS = 2 * 60_000;

const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'] as const;
const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'] as const;
const DAYS: Record<string, number> = { sun: 0, mon: 1, tue: 2, wed: 3, thu: 4, fri: 5, sat: 6 };
const MONTHS: Record<string, number> = { jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5, jul: 6, aug: 7, sep: 8, oct: 9, nov: 10, dec: 11 };
const PART: Record<string, string> = { morning: '09:00', afternoon: '14:00', evening: '18:00', night: '21:00', tonight: '20:00' };

const DAY_WORD = '(?:sun|mon|tues?|wed(?:nes)?|thu(?:rs?)?|fri|sat(?:ur)?)(?:day)?';
const MONTH_WORD = '(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)';
const TIME = '(?:\\d{1,2}(?:[:.]\\d{2})?\\s*(?:am|pm|a\\.m\\.|p\\.m\\.)?|noon|midday|midnight)';
const PART_WORD = '(?:morning|afternoon|evening|night)';

export interface WhenMatch {
  /** The moment, in ms since the epoch. */
  atMs: number;
  /** How many characters of the text the moment took. */
  length: number;
  /** A clock time, a part of the day, or "in N minutes" was said (not just "tomorrow"). */
  explicit: boolean;
}

const two = (n: number) => String(n).padStart(2, '0');

const startOfDay = (base: Date, addDays: number): Date => {
  const d = new Date(base.getTime());
  d.setDate(d.getDate() + addDays);
  d.setHours(0, 0, 0, 0);
  return d;
};

const at = (day: Date, hhmm: string): number => {
  const [h, m] = hhmm.split(':').map(Number);
  const d = new Date(day.getTime());
  d.setHours(h, m, 0, 0);
  return d.getTime();
};

/** "5" with no am/pm: 1 to 6 is afternoon, 7 to 11 is morning, unless the part of the day says otherwise. */
function clockOf(raw: string, part: string): { hhmm: string; guessed: boolean } | null {
  const t = raw.trim().toLowerCase();
  const plain = /^(\d{1,2})(?:[:.](\d{2}))?$/.exec(t);
  if (plain && !part) {
    const h = Number(plain[1]);
    if (h >= 1 && h <= 11) {
      const hh = h <= 6 ? h + 12 : h;
      return { hhmm: `${String(hh).padStart(2, '0')}:${plain[2] || '00'}`, guessed: true };
    }
  }
  const hhmm = readTime(t, part);
  return hhmm ? { hhmm, guessed: false } : null;
}

/**
 * The moment named at the start of `text`, or null. Understood:
 *   in 20 minutes / in an hour / in half an hour / in 2.5 hours / in 3 days / in a week
 *   at 5pm / at 17:30 / at noon (today, or tomorrow when that has passed)
 *   today at 4 / tonight / tonight at 9 / this evening / tomorrow / tomorrow morning / tomorrow at 8am
 *   on friday / friday at 3pm / next monday morning / on dec 24 / on 24 december at 9
 *   at 5pm tomorrow / at 9 on friday
 */
export function readWhen(text: string, now: Date): WhenMatch | null {
  const s = text.toLowerCase();
  const nowMs = now.getTime();
  const ok = (ms: number, length: number, explicit: boolean): WhenMatch | null =>
    ms - nowMs >= MIN_AHEAD_MS && ms - nowMs <= MAX_AHEAD_MS ? { atMs: ms, length, explicit } : null;

  // In N minutes / hours / days / weeks
  // "10 minutes from now", "2 hours later" read as "in ..."
  const fromNow = /^((?:\d{1,3}(?:\.\d+)?|an?|one|half an?) ?(?:minutes?|mins?|hours?|hrs?|h)) (?:from now|later)(?=$|[\s,.:;!?-])/.exec(s);
  if (fromNow) {
    const w = readWhen(`in ${fromNow[1]}`, now);
    return w && { ...w, length: fromNow[0].length };
  }
  let m = /^(?:in|within) (?:the next |next )?(?:(\d{1,3}(?:\.\d+)?)|an?|one|half an?) ?(minutes?|mins?|hours?|hrs?|h|days?|weeks?)(?: and a half)?(?=$|[\s,.:;!?-])/.exec(s);
  if (m) {
    const n = m[1] ? Number(m[1]) : / half an?/.test(m[0]) ? 0.5 : 1;
    const half = /and a half/.test(m[0]) ? 0.5 : 0;
    const unit = m[2][0] === 'm' ? 60_000 : m[2][0] === 'h' ? 3600_000 : m[2][0] === 'd' ? 86400_000 : 7 * 86400_000;
    if (unit >= 86400_000) {
      // "in 3 days" keeps today's clock time, through daylight-saving changes
      const d = new Date(nowMs);
      d.setDate(d.getDate() + Math.round((n + half) * (unit / 86400_000)));
      return ok(d.getTime(), m[0].length, true);
    }
    return ok(nowMs + Math.round((n + half) * unit), m[0].length, true);
  }

  // Which day: today / tonight / tomorrow / this evening / (on|next) friday / on dec 24 / on 24 dec
  let day: Date | null = null;
  let part = '';
  let len = 0;
  let dayWord = false;
  let weekday = false;
  const dayRe = new RegExp(
    `^(?:(today|tonight|tomorrow|tmrw|tmr)|this (${PART_WORD})|(?:(on|next|this) )?(${DAY_WORD})|(?:on )?(${MONTH_WORD}) (\\d{1,2})(?:st|nd|rd|th)?|(?:on )?(?:the )?(\\d{1,2})(?:st|nd|rd|th)? (?:of )?(${MONTH_WORD}))(?=$|[\\s,.:;!?-])`
  );
  const readDay = (from: string): number => {
    const d = dayRe.exec(from);
    if (!d) return 0;
    dayWord = true;
    if (d[1]) {
      const w = d[1];
      day = startOfDay(now, w === 'today' || w === 'tonight' ? 0 : 1);
      if (w === 'tonight') part = 'tonight';
    } else if (d[2]) {
      day = startOfDay(now, 0);
      part = d[2];
    } else if (d[4]) {
      weekday = true;
      const want = DAYS[d[4].slice(0, 3)];
      let ahead = (want - now.getDay() + 7) % 7;
      if (d[3] === 'next' && ahead === 0) ahead = 7;
      day = startOfDay(now, ahead);
    } else {
      const month = MONTHS[(d[5] || d[8]).slice(0, 3)];
      const date = Number(d[6] || d[7]);
      const probe = new Date(now.getFullYear(), month, date);
      if (probe.getMonth() !== month) return 0; // 31 February
      if (probe.getTime() < startOfDay(now, 0).getTime()) probe.setFullYear(probe.getFullYear() + 1);
      day = probe;
    }
    return d[0].length;
  };
  len = readDay(s);

  // Part of the day after the day: "tomorrow morning", "friday evening"
  if (len) {
    const p = new RegExp(`^ (?:in the )?(${PART_WORD})(?=$|[\\s,.:;!?-])`).exec(s.slice(len));
    if (p && !part) {
      part = p[1];
      len += p[0].length;
    }
  }

  // The time: "at 5pm", "@ 9", or after a day "5:30pm" (a bare number always needs "at")
  let clock: { hhmm: string; guessed: boolean } | null = null;
  const tm = new RegExp(`^${len ? ',? ' : ''}(at |@ ?)?(${TIME})(?=$|[\\s,.:;!?-])`).exec(s.slice(len));
  if (tm && (tm[1] || (len && /am|pm|a\.m|p\.m|:|noon|midday|midnight/.test(tm[2])))) {
    clock = clockOf(tm[2], part === 'tonight' ? 'night' : part);
    if (clock) len += tm[0].length;
  }
  if (!len) return null;

  // A day can come after the time too: "at 5pm tomorrow", "at 9 on friday"
  if (clock && !dayWord && s[len] === ' ') {
    const n = readDay(s.slice(len + 1));
    if (n) len += 1 + n;
  }

  const explicit = Boolean(clock || part);
  const hhmm = clock?.hhmm ?? (part ? PART[part] : '09:00');
  const base = day ?? startOfDay(now, 0);
  let ms = at(base, hhmm);
  // A guessed "at 9" that has passed today means 21:00
  if (clock?.guessed && ms <= nowMs + MIN_AHEAD_MS) {
    const alt = at(base, `${two((Number(hhmm.slice(0, 2)) + 12) % 24)}${hhmm.slice(2)}`);
    if (alt > nowMs + MIN_AHEAD_MS) ms = alt;
  }
  if (ms <= nowMs + MIN_AHEAD_MS) {
    // Only a time: tomorrow. "friday" said late on a Friday: next week. "today at 8am" that passed: nothing.
    if (!day) ms = at(startOfDay(now, 1), hhmm);
    else if (weekday) ms = at(startOfDay(base, 7), hhmm);
  }
  return ok(ms, len, explicit);
}

/** Finds a moment that runs to the end of `text`: "call mom at 5pm" gives the moment and "call mom". */
function whenAtEnd(text: string, now: Date): { when: WhenMatch; before: string } | null {
  const re = /\s(?=(?:at|@|in|on|next|this|today|tonight|tomorrow|tmrw|tmr|sun|mon|tue|wed|thu|fri|sat|jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec|the \d|\d)\w*)/gi;
  for (const m of text.matchAll(re)) {
    const tail = text.slice(m.index + 1).replace(/[\s.!?]+$/, '');
    const when = readWhen(tail, now);
    if (when && when.length === tail.length) return { when, before: text.slice(0, m.index) };
  }
  return null;
}

/**
 * What follows "remind me" / "set a reminder for" / "reminder:" (spaces folded, a closing "?" dropped),
 * or null when the words do not ask for a reminder.
 */
export function reminderLead(text: string): string | null {
  return readLead(text)?.rest ?? null;
}

/** How the reminder was asked for: it gives the text when none is said ("wake me up at 7"). */
export type LeadKind = 'remind' | 'alarm' | 'timer' | 'wake';

const LEAD = new RegExp(
  '^(?:(?:hey |ok |okay |hi )?(?:nimbus,? )?(?:please |pls |can you |could you |would you |i need you to |i want you to )?(?:please )?' +
    '(?:(remind me|set (?:a |me a |up a )?reminder|reminder:?|ping me|nudge me|notify me|alert me)|' +
    '((?:set|make|create|put|start) (?:an? |the |me an? |up an? )?alarm|alarm:?)|' +
    '((?:set|make|create|put|start) (?:an? |the |me an? |up an? )?timer|timer:?)|' +
    '(wake me(?: up)?)))(?![a-z])(?: (?:please|pls|now|real quick|quickly))* ?(?:for |that |at the |about )?',
  'i',
);
const TIME_FIRST = /^(?:\d{1,2}(?::\d{2})? ?(?:am|pm|a\.m\.|p\.m\.)|\d{1,2}:\d{2}|noon|midnight)(?![a-z])/i;
const DURATION_FIRST = /^(?:the next |next )?(?:\d{1,3}(?:\.\d+)?|an?|one|half an?) ?(?:minutes?|mins?|hours?|hrs?|h)(?![a-z])/i;

/**
 * What follows "remind me", "set an alarm for", "set a timer for", "wake me up", "ping me" (spaces
 * folded, a closing "?" dropped), and which of them it was; null when the words ask for none of them.
 * A duration or clock time right after an alarm or timer reads as "in ..." / "at ...".
 */
export function readLead(text: string): { rest: string; kind: LeadKind } | null {
  const s = fixTypos(text.trim().replace(/\s+/g, ' '));
  const m = LEAD.exec(s);
  if (!m) return null;
  const kind: LeadKind = m[1] ? 'remind' : m[2] ? 'alarm' : m[3] ? 'timer' : 'wake';
  let rest = s.slice(m[0].length).replace(/[?]+$/, '');
  if (DURATION_FIRST.test(rest)) rest = `in ${rest}`;
  else if (kind !== 'remind' && TIME_FIRST.test(rest)) rest = `at ${rest}`;
  // "wake me up at 7" is the morning
  if (kind === 'wake') rest = rest.replace(/^at (\d{1,2}(?::\d{2})?)(?! ?(?:am|pm|a\.m\.|p\.m\.))(?![\d:])/i, 'at $1am');
  return { rest, kind };
}

/** Common slips in quick messages: "set alarm forr next 3 minuts" reads as meant. */
export function fixTypos(s: string): string {
  return s
    .replace(/\bfor{2,}\b/gi, 'for')
    .replace(/\b(?:fro|fot)\b(?= (?:next|the|\d|an?\b))/gi, 'for')
    .replace(/\bal+ar+m+(s?)\b/gi, 'alarm$1')
    .replace(/\ballarm(s?)\b/gi, 'alarm$1')
    .replace(/\b(?:alrm|alram|alaram)(s?)\b/gi, 'alarm$1')
    .replace(/\bre+mi+nd+\b/gi, 'remind')
    .replace(/\brmind\b/gi, 'remind')
    .replace(/\btim+er+\b/gi, 'timer')
    .replace(/\b(?:minuts?|minuites?|munites?|minits?|mintues?|minutez|minuets?|mints)\b/gi, 'minutes')
    .replace(/\b(?:hous|hors|hourz)\b/gi, 'hours')
    .replace(/\btomm?or+ow\b/gi, 'tomorrow');
}

/** The text when none was said: "set an alarm for 7am" goes off as "Alarm". */
export function leadText(kind: LeadKind): string {
  return kind === 'alarm' ? 'Your alarm' : kind === 'timer' ? "Time's up" : kind === 'wake' ? 'Time to wake up' : '';
}

const LABEL: Record<LeadKind, string> = { remind: 'Remind', alarm: 'Alarm', timer: 'Timer', wake: 'Wake up' };

/** A short name for lists: "Remind: call your mom", "Alarm: business meeting", "Timer". */
export function reminderName(kind: LeadKind, said: string): string {
  return short(said ? `${LABEL[kind]}: ${said}` : LABEL[kind]);
}

/** "to call my mom" said to Nimbus reads back as "call your mom". */
export function whatOf(raw: string): string {
  return raw
    .trim()
    .replace(/^[\s,:;-]+/, '')
    .replace(/^(?:to|about|that|of|for|called|named|labell?ed|saying|says)\s+/i, '')
    .replace(/[\s.!]+$/, '')
    .replace(/(?:^|\s+)(?:right now|now|please|pls|plz|thanks|thank you|thx|asap|ok|okay)$/i, '')
    .replace(/^(?:now|please|pls|plz|ok|okay)(?:\s+|$)/i, '')
    .replace(/^(?:to|about|that|of|for|called|named|labell?ed|saying|says)\s+/i, '')
    .replace(/\bmyself\b/gi, 'yourself')
    .replace(/\bmy\b/gi, 'your')
    .replace(/\bmine\b/gi, 'yours')
    .trim();
}

export interface OnceRequest {
  /** When, as an ISO instant. */
  at: string;
  /** Reminder: say the text at that moment, with no model and no tokens. Task: the bot does `prompt` once. */
  remind: boolean;
  /** The reminder text, or what the bot does. */
  prompt: string;
  /** A short name for lists. */
  name: string;
}

export const short = (s: string) => (s.length > 48 ? `${s.slice(0, 47).trimEnd()}...` : s);
export const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/**
 * "remind me to call mom at 5pm", "remind me in 20 minutes to take the pasta out",
 * "remind me tomorrow morning about the dentist", "set a reminder for friday at 3pm to pay rent".
 * Null when the words are not a reminder, or say no time.
 */
export function parseReminderRequest(text: string, now: Date): OnceRequest | null {
  const lead = readLead(text);
  if (!lead) return null;
  const { rest, kind } = lead;
  let when: WhenMatch | null = readWhen(rest, now);
  let what = '';
  if (when) what = rest.slice(when.length);
  else {
    const end = whenAtEnd(rest, now);
    if (!end) return null;
    when = end.when;
    what = end.before;
  }
  const said = whatOf(what);
  const prompt = said || leadText(kind);
  if (prompt.length < 2 || prompt.length > 300) return null;
  return { at: new Date(when.atMs).toISOString(), remind: true, prompt: cap(prompt), name: reminderName(kind, said) };
}

/**
 * A task done once: the moment first, then what to do after a comma, colon or dash.
 *   "tomorrow at 8, brief me on my calendar and mail"   "in 2 hours: check the build"
 * A clock time, part of the day or "in N ..." must be said, so "tomorrow, let's talk" stays a message.
 */
export function parseOnceTaskRequest(text: string, now: Date): OnceRequest | null {
  const s = text.trim().replace(/\s+/g, ' ');
  const when = readWhen(s, now);
  if (!when || !when.explicit) return null;
  const sep = /^\s*(?:,|:|;|-|–|—)\s*(?:then |please |pls )?/i.exec(s.slice(when.length));
  if (!sep) return null;
  const prompt = s.slice(when.length + sep[0].length).trim();
  if (prompt.length < 3) return null;
  const first = cap(prompt.split('\n')[0]);
  return { at: new Date(when.atMs).toISOString(), remind: false, prompt, name: short(first) };
}

const clock = (d: Date) => `${two(d.getHours())}:${two(d.getMinutes())}`;

/** "Sat 6 Dec at 17:00", in local time. */
export function dateWords(atIso: string): string {
  const d = new Date(atIso);
  return `${DAY_NAMES[d.getDay()].slice(0, 3)} ${d.getDate()} ${MONTH_NAMES[d.getMonth()].slice(0, 3)} at ${clock(d)}`;
}

/** "in 20 minutes (13:25)", "today at 17:00", "tomorrow at 09:00", "Fri 12 Dec at 15:00". */
export function whenWords(atIso: string, now: Date): string {
  const d = new Date(atIso);
  const ms = d.getTime() - now.getTime();
  if (ms < 90 * 60_000) return `in ${Math.max(1, Math.round(ms / 60_000))} minutes (${clock(d)})`;
  const days = Math.round((startOfDay(d, 0).getTime() - startOfDay(now, 0).getTime()) / 86400_000);
  if (days === 0) return `today at ${clock(d)}`;
  if (days === 1) return `tomorrow at ${clock(d)}`;
  return dateWords(atIso);
}

/** What a reminder says when it goes off; late, it says when it was due. */
export function reminderText(prompt: string, atIso: string, nowMs: number): string {
  const late = nowMs - Date.parse(atIso) > LATE_MS;
  return late ? `Reminder: ${prompt}\n(It was due ${dateWords(atIso)}; this computer was asleep or Nimbus was closed.)` : `Reminder: ${prompt}`;
}

/** Context for a one-time task that starts late. */
export function lateNote(atIso: string, nowMs: number): string {
  return nowMs - Date.parse(atIso) > LATE_MS ? `(This was set for ${dateWords(atIso)} and starts late, because this computer was asleep or Nimbus was closed.)` : '';
}

/** Words that ask for a reminder, alarm, timer or wake-up, even ones Nimbus cannot read a moment from. */
export function asksForReminder(text: string): boolean {
  const s = fixTypos(text);
  return /\b(?:remind(?:er)? me|reminder|alarm|timer|wake me|ping me|nudge me|alert me|notify me)\b/i.test(s) && !/^(?:what|which|show|list|cancel|delete|remove|stop|turn off|switch off)\b/i.test(s.trim());
}

/** Sent with such a message, since a long-running conversation may not have the latest instructions. */
export const REMINDER_TOOL_NOTE =
  '(Nimbus: if this asks for a reminder, alarm, timer or wake-up, call os_reminder_set once with when and text, then reply in one short line with its confirmation. Nimbus itself makes it go off at that moment, here, as a notification and on the linked phone. Do not wait, sleep, poll, schedule a command or use os_notify for it. If the time is unclear, ask in one short question.)';

/** Said under a reminder in the chat, so you can answer it like you would a person. */
export const REMINDER_OFFER = 'Done, or should I nudge you again? Say "in 10 minutes", "at 5pm" or "tomorrow at 9".';

/** How long after a reminder goes off a short reply still answers it. */
export const REMINDER_REPLY_MS = 3 * 60 * 60_000;

/**
 * A short reply to a reminder that just went off: "done", "later" (nudge again in 10 minutes) or a
 * moment ("in 20 minutes", "at 5pm", "tomorrow at 9", "10 more minutes"). Null for anything else,
 * which the bot answers as usual.
 */
export function parseReminderReply(text: string): { kind: 'done' } | { kind: 'again'; moment: string } | null {
  const s = text.trim().toLowerCase().replace(/[.!]+$/, '').replace(/\s+/g, ' ');
  if (!s || s.length > 60) return null;
  if (/^(?:done|did it|i did it|all done|finished|ok(?:ay)?|got it|thanks?|thank you|on it|will do|yes|yep|yeah|👍|✅)$/.test(s)) return { kind: 'done' };
  if (/^(?:snooze|later|not now|not yet|remind me later|(?:ask|nudge|ping) me later|again later)$/.test(s)) return { kind: 'again', moment: 'in 10 minutes' };
  const lead = s.replace(/^(?:(?:ok(?:ay)?|sure|no|not yet),? )?(?:(?:remind|nudge|ping|ask) me )?(?:again )?/, '');
  const more = /^(\d+) more (min(?:ute)?s?|hours?|hrs?)$/.exec(lead) ?? /^(?:give me |another )?(\d+) (min(?:ute)?s?|hours?|hrs?)(?: more)?$/.exec(lead);
  if (more) return { kind: 'again', moment: `in ${more[1]} ${more[2]}` };
  if (/^(?:in \d+ \w+|in an? (?:hour|minute|few minutes)|in half an hour|at \d{1,2}(?::\d{2})?\s*(?:am|pm)?|tonight|this (?:afternoon|evening)|tomorrow(?: (?:morning|afternoon|evening|at \d{1,2}(?::\d{2})?\s*(?:am|pm)?))?)$/.test(lead)) return { kind: 'again', moment: lead };
  return null;
}
