/**
 * Jobs the user keeps asking for by hand, found in the chats themselves: no model, no tokens.
 * The same request on three days around the same time becomes one offer to do it on its own.
 * Saying yes sends the schedule in words, which Nimbus sets up itself (shared/routine-words.ts).
 */
import { WEEKDAYS, EVERY_DAY, type Clock, type Weekday } from './schedule.ts';
import { parseRepeatTaskRequest, repeatWords } from './routine-words.ts';
import { isCorrection } from './learning.ts';

interface Said {
  role: string;
  content: string;
  createdAt?: string;
  handoff?: unknown;
  team?: unknown;
  proactive?: boolean;
}
export interface HabitThread {
  projectId: string;
  parentThreadId?: string | null;
  team?: unknown;
  messages: readonly Said[];
}
export interface Habit {
  key: string;
  title: string;
  action: string;
  why: string;
}

const DAY = 86_400_000;
const MIN_DAYS = 3;
/** Three days close together make a daily habit; three weeks running make a weekly one. */
const DAILY_WINDOW = 10 * DAY;
const WEEKLY_WINDOW = 29 * DAY;
/** Asked at 8:50, 9:10 and 9:40 is one habit; morning, noon and night is not. */
const SPREAD_MINUTES = 90;

const FILLER = new Set(
  'a an the my me i you your please pls can could would will for of to in on at and or with from is are it do does get give show tell just now today tonight morning afternoon evening this that new latest all any some hey hi hello nimbus again quick quickly'.split(' '),
);
/** Answers in a running chat, however often they are said. */
const ANSWER = /^(?:yes|yeah|yep|no|ok|okay|sure|go (?:ahead|on)|keep going|continue|proceed|carry on|try (?:again|it)|do (?:it|that)|looks? good|sounds good|well done|good job|thanks?|thank you|stop|wait|never ?mind)\b/i;
/** Words that only make sense in the chat they were said in, or on the day they were said. */
const ONE_OFF = /\b(?:it|them|those|these|that one|this one|instead|same thing|tomorrow|yesterday|next (?:week|month|\w+day)|(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]* \d{1,2}|\d{4}-\d{2}-\d{2})\b/i;

function words(text: string): Set<string> {
  return new Set((text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []).filter((w) => w.length > 1 && !FILLER.has(w)).map((w) => w.replace(/(?<=\w{3})s$/, '')));
}
function alike(a: Set<string>, b: Set<string>): boolean {
  const both = [...a].filter((w) => b.has(w)).length;
  return both >= 2 && both / (a.size + b.size - both) >= 0.7;
}

/** A request that stands on its own, or null. */
function request(m: Said): string | null {
  if (m.role !== 'user' || m.handoff || m.team || m.proactive) return null;
  const t = m.content.replace(/\s+/g, ' ').trim();
  if (t.length < 8 || t.length > 240 || /^[/@[<]/.test(t) || ANSWER.test(t) || ONE_OFF.test(t) || isCorrection(t) || parseRepeatTaskRequest(t)) return null;
  return words(t).size >= 2 ? t.replace(/^(?:hey|hi|hello)?[ ,]*(?:nimbus)?[ ,]*(?:please |pls )?(?:(?:can|could|would|will) you )?(?:please )?/i, '').replace(/[?.! ]+$/, '') : null;
}

const pad = (n: number) => String(n).padStart(2, '0');

export function repeatedJob(threads: readonly HabitThread[], projectId: string, routines: readonly { projectId: string; prompt: string }[], now: number): Habit | null {
  const said: { text: string; at: number; words: Set<string> }[] = [];
  for (const t of threads) {
    if (t.projectId !== projectId || t.team || t.parentThreadId) continue;
    for (const m of t.messages ?? []) {
      const at = Date.parse(m.createdAt || '') || 0;
      if (at > now || now - at > WEEKLY_WINDOW) continue;
      const text = request(m);
      if (text) said.push({ text, at, words: words(text) });
    }
  }
  said.sort((a, b) => b.at - a.at);
  const planned = routines.filter((r) => r.projectId === projectId).map((r) => words(r.prompt));
  const used = new Set<number>();
  for (const [i, s] of said.entries()) {
    if (used.has(i)) continue;
    const group = said.filter((x, j) => (j === i || (!used.has(j) && alike(s.words, x.words))) && used.add(j));
    // One a day: the first time that day is when they wanted it
    const days = new Map(group.map((g) => [new Date(g.at).toDateString(), g.at]));
    if (days.size < MIN_DAYS || planned.some((p) => alike(p, s.words))) continue;
    const times = [...days.values()].sort((a, b) => a - b).map((at) => new Date(at));
    const minutes = times.map((d) => d.getHours() * 60 + d.getMinutes()).sort((a, b) => a - b);
    if (minutes.at(-1)! - minutes[0] > SPREAD_MINUTES) continue;
    const dow = [...new Set(times.map((d) => d.getDay() as Weekday))];
    const recent = times.filter((d) => now - d.getTime() <= DAILY_WINDOW);
    let on: readonly Weekday[];
    if (dow.length === 1) on = dow;
    else if (recent.length >= MIN_DAYS) on = dow.every((d) => WEEKDAYS.includes(d)) ? WEEKDAYS : EVERY_DAY;
    else continue;
    const middle = Math.floor(minutes[Math.floor(minutes.length / 2)] / 15) * 15;
    const when = repeatWords({ kind: 'weekly', days: [...on], at: `${pad(Math.floor(middle / 60))}:${pad(middle % 60)}` as Clock });
    const action = `${when}, ${s.text.charAt(0).toLowerCase()}${s.text.slice(1)}`;
    // Only offered when "yes" really sets it up, with exactly these words
    if (!parseRepeatTaskRequest(action)) continue;
    const short = s.text.length > 60 ? `${s.text.slice(0, 57).trimEnd()}...` : s.text;
    return {
      key: `habit:${[...s.words].sort().join('-').replace(/[^a-z0-9-]/g, '').replace(/^-+/, '').slice(0, 60) || 'job'}`,
      title: `Do this for you ${when}?`,
      why: `You asked me "${short.replace(/"/g, "'")}" on ${days.size} days around the same time. I can do it ${when} without being asked.`,
      action,
    };
  }
  return null;
}
