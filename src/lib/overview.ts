import type { Routine, Thread } from '../types.ts';
import { describeSchedule } from '../../shared/schedule.ts';

const MINUTE = 60_000;
export const DAYS_AHEAD = 7;
export const USAGE_DAYS = 14;

export interface Upcoming {
  routine: Routine;
  at: number;
}

const isOn = (r: Routine): boolean => r.enabled && !r.pausedReason;
const dayStart = (ms: number, plus = 0): number => {
  const d = new Date(ms);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + plus).getTime();
};

/** The next time each clock routine goes off, if that is within the coming days, soonest first. */
export function upcomingRuns(routines: readonly Routine[], now: number, days = DAYS_AHEAD): Upcoming[] {
  const end = dayStart(now, days);
  const out: Upcoming[] = [];
  for (const routine of routines) {
    if (!isOn(routine)) continue;
    const s = routine.schedule;
    if (s.kind === 'once') {
      const at = Date.parse(s.at);
      if (at > now && at < end) out.push({ routine, at });
    } else if (s.kind === 'every') {
      // As the scheduler sees it: a task that never ran is due now, a reminder waits its first turn
      const last = Date.parse(routine.lastRunAt ?? '') || 0;
      const since = s.remind ? Math.max(last, Date.parse(routine.enabledAt ?? routine.createdAt) || 0) : last;
      const at = Math.max(now, since + s.minutes * MINUTE);
      if (at < end) out.push({ routine, at });
    } else if (s.kind === 'weekly') {
      const [h, m] = s.at.split(':').map(Number);
      for (let i = 0; i < days; i++) {
        const d = new Date(dayStart(now, i));
        d.setHours(h, m, 0, 0);
        if (d.getTime() > now && (s.days as readonly number[]).includes(d.getDay())) {
          out.push({ routine, at: d.getTime() });
          break;
        }
      }
    }
  }
  return out.sort((a, b) => a.at - b.at);
}

/** How often it comes round, to follow its time: "every day", "weekdays", "Mon, Fri", "then every 30m". Empty for a one-off. */
export function repeatWords(routine: Routine): string {
  const s = routine.schedule;
  if (s.kind !== 'weekly' && s.kind !== 'every') return '';
  const words = describeSchedule({ ...s, remind: undefined });
  if (s.kind === 'every') return `then ${words.toLowerCase()}`;
  return words.replace(/ at \d\d:\d\d$/, '').replace('Daily', 'every day').replace('Weekdays', 'weekdays');
}

export interface ScheduleView {
  /** Days on which something runs next, in order. */
  days: { label: string; runs: Upcoming[] }[];
  /** On, but set off by something happening, or further away than the days shown. */
  later: { routine: Routine; when: string }[];
  /** Switched off, or stopped by itself. Ones that are only ever run by hand are here too. */
  off: { routine: Routine; when: string }[];
}

export function scheduleView(routines: readonly Routine[], now: number): ScheduleView {
  const runs = upcomingRuns(routines, now);
  const days = new Map<number, Upcoming[]>();
  for (const run of runs) {
    const day = dayStart(run.at);
    days.set(day, [...(days.get(day) ?? []), run]);
  }
  const listed = new Set(runs.map((r) => r.routine.id));
  const rest = routines.filter((r) => !listed.has(r.id)).map((routine) => ({ routine, when: routine.pausedReason || describeSchedule(routine.schedule) }));
  const today = dayStart(now);
  const tomorrow = dayStart(now, 1);
  const name = new Intl.DateTimeFormat(undefined, { weekday: 'long', day: 'numeric', month: 'long' });
  return {
    days: [...days].map(([day, list]) => ({ label: day === today ? 'Today' : day === tomorrow ? 'Tomorrow' : name.format(day), runs: list })),
    later: rest.filter(({ routine }) => isOn(routine) && routine.schedule.kind !== 'manual'),
    // A reminder that has gone off is finished, not switched off
    off: rest.filter(({ routine }) => (!isOn(routine) || routine.schedule.kind === 'manual') && !(routine.schedule.kind === 'once' && Date.parse(routine.schedule.at) <= now)),
  };
}

export interface UsageView {
  days: { at: number; replies: number; tokens: number }[];
  bots: { projectId: string; replies: number; tokens: number }[];
  replies: number;
  tokens: number;
  /** The part of `tokens` spent looking for ideas on their own, outside any chat. */
  checks: number;
  /** Replies whose engine does not say how many tokens it used. */
  uncounted: number;
}

/** What the bots answered in the last days, and the new tokens it took (earlier chat read again is not counted). */
export function usageView(threads: readonly Thread[], now: number, checkUsage: Record<string, Record<string, number>> = {}, days = USAGE_DAYS): UsageView {
  const list = Array.from({ length: days }, (_, i) => ({ at: dayStart(now, i - days + 1), replies: 0, tokens: 0 }));
  const byDay = new Map(list.map((d) => [d.at, d]));
  const bots = new Map<string, { projectId: string; replies: number; tokens: number }>();
  const botOf = (projectId: string) => {
    const bot = bots.get(projectId) ?? { projectId, replies: 0, tokens: 0 };
    bots.set(projectId, bot);
    return bot;
  };
  let uncounted = 0;
  let checks = 0;
  for (const [date, used] of Object.entries(checkUsage)) {
    const [y, m, d] = date.split('-').map(Number);
    const day = byDay.get(new Date(y, m - 1, d).getTime());
    if (!day) continue;
    for (const [projectId, tokens] of Object.entries(used)) {
      day.tokens += tokens;
      botOf(projectId).tokens += tokens;
      checks += tokens;
    }
  }
  for (const thread of threads) {
    for (const m of thread.messages) {
      const trace = m.role === 'assistant' ? m.orchestration?.antigravity : undefined;
      if (!trace) continue;
      const day = byDay.get(dayStart(Date.parse(m.createdAt)));
      if (!day) continue;
      const tokens = (trace.tokens?.input ?? 0) + (trace.tokens?.output ?? 0);
      if (!tokens) uncounted++;
      for (const sum of [day, botOf(thread.projectId)]) {
        sum.replies++;
        sum.tokens += tokens;
      }
    }
  }
  const total = (key: 'replies' | 'tokens') => list.reduce((n, d) => n + d[key], 0);
  return { days: list, bots: [...bots.values()].sort((a, b) => b.tokens - a.tokens || b.replies - a.replies), replies: total('replies'), tokens: total('tokens'), checks, uncounted };
}

/** The top of the scale: the next round number at or above the largest value. */
export function niceTop(max: number): number {
  if (max <= 0) return 1;
  const unit = 10 ** Math.floor(Math.log10(max));
  return [1, 2, 4, 5, 10].map((n) => n * unit).find((n) => n >= max)!;
}
