/**
 * Repeating reminders and tasks in words, and finding or stopping them in words, with no model:
 *   "remind me every friday at 5pm to submit my timesheet"   (said each time, no tokens)
 *   "remind me to drink water every 2 hours"
 *   "every weekday at 9, brief me on my mail"                 (the bot does it each time)
 *   "what are my reminders?"   "stop reminding me to drink water"   "cancel reminder 2"
 * Pure and deterministic. The words either read as one clear request, or not at all (and then go to
 * the bot as a normal message). See tests/routine-words.test.ts.
 */
import { describeSchedule, isReminder, type Schedule } from './schedule.ts';
import { parseTaskRequest, type TaskRequest } from './remote-tasks.ts';
import { cap, leadText, readLead, reminderName, whatOf, type LeadKind } from './reminders.ts';

export interface RepeatRequest {
  schedule: TaskRequest['schedule'];
  /** The reminder text, or what the bot does each time. */
  prompt: string;
  name: string;
}

const SCHEDULE_START = /\b(?:every|each|daily|weekdays|weekends)\b/gi;
const PROBE = 'zq0';

/** A schedule said on its own ("every friday at 5pm"), or null. */
function scheduleOnly(words: string): TaskRequest['schedule'] | null {
  const t = parseTaskRequest(`${words.replace(/^on /i, '')}, ${PROBE}`);
  return t && t.prompt === PROBE ? t.schedule : null;
}

function reminder(schedule: TaskRequest['schedule'], what: string, kind: LeadKind = 'remind'): RepeatRequest | null {
  const said = whatOf(what);
  const prompt = said || leadText(kind);
  if (prompt.length < 2 || prompt.length > 300) return null;
  return { schedule: { ...schedule, remind: true }, prompt: cap(prompt), name: reminderName(kind, said) };
}

/**
 * A reminder that repeats: the schedule before or after what to say, or a repeating task whose job
 * is a reminder ("every day at 8, remind me to take my pills"). Null otherwise.
 */
export function parseRepeatReminderRequest(text: string): RepeatRequest | null {
  const lead = readLead(text);
  if (!lead) {
    // "every day at 8, remind me to ..."
    const t = parseTaskRequest(text.trim().replace(/\s+/g, ' '));
    const inner = t && readLead(t.prompt);
    return t && inner ? reminder(t.schedule, inner.rest, inner.kind) : null;
  }
  const { rest, kind } = lead;
  // "remind me every friday at 5pm to submit my timesheet"
  const first = parseTaskRequest(rest.replace(/^on /i, ''));
  if (first) return reminder(first.schedule, first.prompt, kind);
  // "remind me to drink water every 2 hours": the longest tail that is a schedule and nothing else
  for (const m of rest.matchAll(SCHEDULE_START)) {
    const schedule = scheduleOnly(rest.slice(m.index));
    if (schedule) return reminder(schedule, rest.slice(0, m.index).replace(/\s+on\s*$/i, ''), kind);
  }
  return null;
}

/**
 * A task the bot does on a schedule, typed in chat. Stricter than on the phone: the schedule comes
 * first and a comma, colon or dash comes before the job, so "every day at 8 I go to the gym, any
 * tips?" stays a message.
 */
export function parseRepeatTaskRequest(text: string): RepeatRequest | null {
  const s = text.trim().replace(/\s+/g, ' ');
  const t = parseTaskRequest(s);
  if (!t || !s.endsWith(t.prompt)) return null;
  const before = s.slice(0, s.length - t.prompt.length);
  if (!/(?:,|:|;|-|–|—)\s*(?:(?:then|please|pls)\s+)?$/i.test(before)) return null;
  return { schedule: t.schedule, prompt: t.prompt, name: t.name };
}

const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

/** "every Friday at 17:00", "every weekday at 09:00", "every 2 hours": a repeating schedule in a sentence. */
export function repeatWords(s: RepeatRequest['schedule']): string {
  if (s.kind === 'every') {
    const m = s.minutes;
    return m === 60 ? 'every hour' : m % 60 === 0 ? `every ${m / 60} hours` : `every ${m} minutes`;
  }
  const key = s.days.join(',');
  const days =
    key === '0,1,2,3,4,5,6' ? 'every day' : key === '1,2,3,4,5' ? 'every weekday' : key === '0,6' ? 'every weekend' : `every ${s.days.map((d) => DAY_NAMES[d]).join(' and ')}`;
  return `${days} at ${s.at}`;
}

export type RoutineCommand = { kind: 'list'; reminders: boolean } | { kind: 'cancel'; reminders: boolean; words: string };

/**
 * "what are my reminders?", "show my routines", "cancel the reminder about rent", "stop reminding me
 * to drink water", "cancel reminder 2". Null for anything else.
 */
export function parseRoutineCommand(text: string): RoutineCommand | null {
  const s = text.trim().replace(/\s+/g, ' ').replace(/[?.!]+$/, '');
  let m = /^(?:(?:what|which) (?:are|r) (?:all )?(?:my|the) |(?:please )?(?:show|list|see|view|give)(?: me)? (?:all )?(?:of )?(?:my |the )?|my )(reminders|routines|scheduled tasks|tasks)(?: (?:do i have|i have|are (?:set|on)|right now|now|again))?$/i.exec(s);
  if (m) return { kind: 'list', reminders: m[1].toLowerCase() === 'reminders' };
  m = /^(?:please )?stop reminding me (?:to |about |of )?(.+)$/i.exec(s);
  if (m) return { kind: 'cancel', reminders: true, words: m[1] };
  m = /^(?:please )?(?:cancel|delete|remove|stop|turn off|switch off)(?: the| my)? (reminder|routine|task)(?: (?:to|about|for|of|called|named|that says))? (.+)$/i.exec(s);
  if (m) return { kind: 'cancel', reminders: m[1].toLowerCase() === 'reminder', words: m[2] };
  return null;
}

export interface NamedRoutine {
  id: string;
  name: string;
  prompt: string;
  schedule: Schedule;
  enabled: boolean;
  pausedReason?: string | null;
}

/** What a list shows: switched-on routines, reminders only when asked for reminders, in their saved order. */
export function listed<T extends NamedRoutine>(routines: readonly T[], reminders: boolean): T[] {
  return routines.filter((r) => r.enabled && (!reminders || isReminder(r.schedule)));
}

/** "Your reminders:" with one numbered line each, and how to stop one. */
export function listText(list: readonly NamedRoutine[], reminders: boolean): string {
  const what = reminders ? 'reminders' : 'routines';
  if (!list.length) return reminders ? 'No reminders on. Try "remind me every friday at 5pm to submit my timesheet" or "remind me at 5pm to call mom".' : 'No routines on. Try "every weekday at 9, brief me on my mail".';
  const when = (sc: Schedule) => (sc.kind === 'every' || sc.kind === 'weekly' ? `${sc.remind ? 'Reminder, ' : ''}${repeatWords(sc)}` : describeSchedule(sc));
  const lines = list.map((r, i) => `${i + 1}. ${r.name}\n   ${when(r.schedule)}${r.pausedReason ? ' (paused)' : ''}`);
  return [`Your ${what}:`, ...lines, `Say "cancel ${reminders ? 'reminder' : 'routine'} 1" (or what it's about) to stop one.`].join('\n');
}

const STOP_WORDS = new Set(['the', 'a', 'an', 'to', 'about', 'for', 'my', 'me', 'your', 'that', 'of', 'on', 'at', 'in', 'and', 'one', 'reminder', 'routine', 'task', 'please']);
const wordsOf = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, ' ').split(/\s+/).filter((w) => w && !STOP_WORDS.has(w));

/**
 * The routines `words` points at: a number from the list, or every switched-on routine whose name or
 * prompt has all the words (a word may be the start of one: "timesheet" finds "timesheets").
 */
export function pickRoutines<T extends NamedRoutine>(list: readonly T[], words: string): T[] {
  const n = /^(?:number |no\.? |#)?(\d{1,3})$/i.exec(words.trim());
  if (n) {
    const r = list[Number(n[1]) - 1];
    return r ? [r] : [];
  }
  const want = wordsOf(words);
  if (!want.length) return [];
  return list.filter((r) => {
    const have = wordsOf(`${r.name} ${r.prompt}`);
    return want.every((w) => have.some((h) => h.startsWith(w) || (w.length > 3 && w.startsWith(h) && h.length > 3)));
  });
}
