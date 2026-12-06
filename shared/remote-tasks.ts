/**
 * Tasks from the phone: "every morning at 8, brief me on my calendar and mail" becomes a Nimbus
 * routine (a schedule plus what to do), and each run's result is sent to the phone. Pure and
 * deterministic: the words a phone sends either read as one clear schedule, or not as a task at all
 * (and then go to the bot as a normal message). See tests/remote.test.ts.
 */
import { EVERY_DAY, WEEKDAYS, describeSchedule, parseSchedule, type Clock, type Schedule, type Weekday } from './schedule.ts';

/** A repeating task from a phone runs at most this often: more would spend the plan for little news. */
export const MIN_TASK_MINUTES = 15;
/** How many tasks one phone may keep switched on. */
export const MAX_PHONE_TASKS = 20;

export interface TaskRequest {
  schedule: Extract<Schedule, { kind: 'every' | 'weekly' }>;
  /** What the bot does each time. */
  prompt: string;
  /** A short name for lists: the start of the prompt. */
  name: string;
}

const DAYS: Record<string, Weekday> = { sun: 0, mon: 1, tue: 2, wed: 3, thu: 4, fri: 5, sat: 6 };
const DAY_WORD = '(?:sun|mon|tues?|wed(?:nes)?|thu(?:rs?)?|fri|sat(?:ur)?)(?:day)?s?';
const PART_OF_DAY: Record<string, string> = { morning: '08:00', afternoon: '14:00', evening: '18:00', night: '21:00', noon: '12:00', midnight: '00:00' };
const TIME = '(?:(\\d{1,2})(?:[:.](\\d{2}))?\\s*(am|pm|a\\.m\\.|p\\.m\\.)?|noon|midday|midnight)';

function dayOf(word: string): Weekday | undefined {
  return DAYS[word.toLowerCase().slice(0, 3)];
}

/** "8", "8am", "8:30 pm", "18:00", "noon" into "HH:MM"; null when it is not a time of day. */
export function readTime(raw: string, hint = ''): string | null {
  const t = raw.trim().toLowerCase();
  if (t === 'noon' || t === 'midday') return '12:00';
  if (t === 'midnight') return '00:00';
  const m = /^(\d{1,2})(?:[:.](\d{2}))?\s*(am|pm|a\.m\.|p\.m\.)?$/.exec(t);
  if (!m) return null;
  let h = Number(m[1]);
  const min = Number(m[2] || 0);
  const ap = (m[3] || '').replace(/\./g, '');
  if (min > 59) return null;
  if (ap) {
    if (h < 1 || h > 12) return null;
    if (ap === 'pm' && h < 12) h += 12;
    if (ap === 'am' && h === 12) h = 0;
  } else if (h > 23) return null;
  // "every evening at 7" means 19:00, "every night at 10" means 22:00
  else if (!m[2] && h >= 1 && h <= 11 && /evening|night|afternoon/.test(hint)) h += 12;
  return `${String(h).padStart(2, '0')}:${String(min).padStart(2, '0')}`;
}

function finish(schedule: Schedule, rest: string): TaskRequest | null {
  const prompt = rest.replace(/^[\s,:;.\-]+/, '').replace(/^(?:then|please|pls)\s+/i, '').trim();
  if (prompt.length < 3) return null;
  const parsed = parseSchedule(schedule) as TaskRequest['schedule'];
  const first = prompt.split('\n')[0];
  const name = first.length > 48 ? `${first.slice(0, 47).trimEnd()}...` : first;
  return { schedule: parsed, prompt, name: name.charAt(0).toUpperCase() + name.slice(1) };
}

/**
 * Reads a repeating task from what a phone sent, or null when the words are not one. Understood:
 *   every 30 minutes / every 2 hours / every hour ...
 *   every day at 8 / daily at 18:30 / every morning / every evening at 7 ...
 *   every weekday at 9am / weekdays at 9 / every weekend at 10 ...
 *   every monday at 7pm / every mon and thu at 8 ...
 * The schedule comes first; everything after it is what the bot does.
 */
export function parseTaskRequest(text: string): TaskRequest | null {
  const s = text.trim().replace(/\s+/g, ' ');
  // Every N minutes / hours
  let m = new RegExp(`^(?:every|each) (?:(\\d{1,3}) )?(minutes?|mins?|hours?|hrs?|half hour)\\b(.*)$`, 'i').exec(s);
  if (m) {
    const n = m[1] ? Number(m[1]) : 1;
    const unit = m[2].toLowerCase();
    if (!m[1] && /^min/.test(unit)) return null; // "every minute" is never a phone task
    const minutes = unit === 'half hour' ? 30 : /^h/.test(unit) ? n * 60 : n;
    if (minutes < MIN_TASK_MINUTES || minutes > 7 * 24 * 60) return null;
    return finish({ kind: 'every', minutes }, m[3]);
  }

  // Which days
  const daysRe = new RegExp(`^(?:(?:every|each) )?(day|daily|weekdays?|weekends?|${DAY_WORD}(?:(?:,| and|,? &) ${DAY_WORD})*)\\b`, 'i');
  let rest = s;
  let days: readonly Weekday[] | null = null;
  let part = '';
  const lead = /^(?:every|each|daily|weekdays|weekends)\b/i.test(s);
  if (!lead) return null;
  // "every morning" / "every evening at 7": a part of the day stands for the days too
  m = /^(?:every|each) (morning|afternoon|evening|night)\b(.*)$/i.exec(s);
  if (m) {
    days = EVERY_DAY;
    part = m[1].toLowerCase();
    rest = m[2];
  } else {
    m = daysRe.exec(s);
    if (!m) return null;
    const word = m[1].toLowerCase();
    if (word === 'day' || word === 'daily') days = EVERY_DAY;
    else if (word.startsWith('weekday')) days = WEEKDAYS;
    else if (word.startsWith('weekend')) days = [0, 6];
    else days = word.split(/,| and |&/).map((w) => dayOf(w.trim().replace(/^and /, ''))).filter((d): d is Weekday => d !== undefined);
    rest = s.slice(m[0].length);
    const p = /^ (?:in the )?(morning|afternoon|evening|night)\b/i.exec(rest);
    if (p) {
      part = p[1].toLowerCase();
      rest = rest.slice(p[0].length);
    }
  }
  if (!days?.length) return null;

  // When: "at 8", "8am", "noon"; a part of the day alone gives its usual time
  let at: string | null = null;
  const t = new RegExp(`^,? (?:at |@ ?)?(${TIME})(?=$|[\\s,:;.\\-])`, 'i').exec(rest);
  if (t && (/\bat |@/i.test(t[0]) || /am|pm|:|\.|noon|midday|midnight/i.test(t[1]))) {
    at = readTime(t[1], part);
    rest = rest.slice(t[0].length);
  }
  if (!at && part) at = PART_OF_DAY[part];
  if (!at) return null;
  // parseSchedule (in finish) checks the time again and gives it its Clock type
  return finish({ kind: 'weekly', days, at: at as Clock }, rest);
}

/** One line per task for the phone: its number, on or off, when, what. */
export function taskLines(tasks: readonly { name: string; schedule: Schedule; enabled: boolean; pausedReason?: string | null; lastRunAt?: string | null }[]): string {
  if (!tasks.length) return 'No tasks yet. Send one like:\nevery morning at 8, brief me on my calendar and mail\nremind me at 5pm to call mom';
  const state = (t: (typeof tasks)[number]) =>
    t.pausedReason ? ' (paused)' : t.enabled ? '' : t.schedule.kind === 'once' && t.lastRunAt ? ' (done)' : ' (off)';
  return tasks
    .map((t, i) => `${i + 1}. ${t.name}\n   ${describeSchedule(t.schedule)}${state(t)}`)
    .join('\n');
}
