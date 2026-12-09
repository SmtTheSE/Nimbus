/**
 * When a routine runs. One tagged union instead of loose `intervalMinutes` / `dailyAt` fields, so a
 * routine can't be "every 30 minutes and daily at 8" at once, and each kind carries only what it needs.
 *
 * Pure: shared by the scheduler (backend/routines.ts), the store migration and the Studio UI.
 */

/** 0 = Sunday … 6 = Saturday, as `Date.prototype.getDay()` returns. */
export type Weekday = 0 | 1 | 2 | 3 | 4 | 5 | 6;

/** Local wall-clock time, "HH:MM" (24-hour). Only `parseClock` makes one. */
export type Clock = string & { readonly __brand: 'Clock' };

export type Schedule =
  | { kind: 'manual' }
  /** `remind`: a repeating reminder; Nimbus says the prompt itself each time, with no model and no tokens. */
  | { kind: 'every'; minutes: number; remind?: true }
  /** Daily is all seven days; weekdays is Monday to Friday. `remind` as for `every`. */
  | { kind: 'weekly'; days: readonly Weekday[]; at: Clock; remind?: true }
  /** Runs when a new file lands in `dir` (top level only). `extensions` is lower-case without the dot; empty matches any file. */
  | { kind: 'folder'; dir: string; extensions: readonly string[] }
  /** Runs when new mail matches `query` (Gmail search syntax: from:, subject:, label:), checked every `everyMinutes`. */
  | { kind: 'mail'; query: string; everyMinutes: number }
  /** Runs when an external webhook (GitHub, Linear, custom JSON) hits `/api/webhooks/<routineId>`. */
  | { kind: 'webhook'; event: string; secret?: string; github?: GitHubTriggerScope }
  /** Runs when a web page changes, or a price on it crosses a line, or a text appears or goes (shared/page-watch.ts). */
  | { kind: 'page'; url: string; when: PageCondition; everyMinutes: number }
  /**
   * Once, at `at` (an ISO instant). `remind`: Nimbus says the prompt itself at that moment, with no
   * model and no tokens; otherwise the bot does the prompt once. Switched off after it goes off.
   */
  | { kind: 'once'; at: string; remind: boolean }
  /** Runs when this app starts on the computer (while Nimbus is open). `app` as the OS names it, e.g. "Zoom", "Slack". */
  | { kind: 'app'; app: string }
  /** Runs when you come back to the computer after at least `awayMinutes` away (locked, asleep or idle). */
  | { kind: 'return'; awayMinutes: number };

export type ScheduleKind = Schedule['kind'];
export interface GitHubTriggerScope {
  repository: string;
  pullRequest?: number;
  actions?: string[];
  reviewer?: string;
}
export type { PageCondition };

export const EVERY_DAY: readonly Weekday[] = Object.freeze([0, 1, 2, 3, 4, 5, 6]);
export const WEEKDAYS: readonly Weekday[] = Object.freeze([1, 2, 3, 4, 5]);
export const MANUAL: Schedule = Object.freeze({ kind: 'manual' });
export const MAIL_DEFAULT_MINUTES = 15;
export const MAIL_MIN_MINUTES = 5;
export const RETURN_DEFAULT_MINUTES = 30;
export const RETURN_MIN_MINUTES = 10;
/** An app trigger fires at most once in this long, so an app that crashes and restarts doesn't fire twice. */
export const APP_TRIGGER_COOLDOWN_MS = 10 * 60_000;

import { PAGE_DEFAULT_MINUTES, PAGE_MIN_MINUTES, describeCondition, watchableUrl, type PageCondition } from './page-watch.ts';
import { dateWords } from './reminders.ts';

const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'] as const;

export function parseClock(v: unknown): Clock | null {
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(v ?? '').trim());
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (h > 23 || min > 59) return null;
  return `${String(h).padStart(2, '0')}:${m[2]}` as Clock;
}

const isWeekday = (d: unknown): d is Weekday => Number.isInteger(d) && (d as number) >= 0 && (d as number) <= 6;

/**
 * Parses a schedule that crossed a boundary (IPC payload, saved state, gateway). Anything malformed is
 * an error the caller shows, never a silent "manual".
 */
export function parseSchedule(raw: unknown): Schedule {
  if (!raw || typeof raw !== 'object') throw new ScheduleError('A schedule is required.');
  const r = raw as Record<string, unknown>;
  switch (r.kind) {
    case 'manual':
      return MANUAL;
    case 'every': {
      const minutes = Number(r.minutes);
      if (!Number.isInteger(minutes) || minutes < 1) throw new ScheduleError('"Every" needs a whole number of minutes, at least 1.');
      return r.remind === true ? { kind: 'every', minutes, remind: true } : { kind: 'every', minutes };
    }
    case 'weekly': {
      const at = parseClock(r.at);
      if (!at) throw new ScheduleError('The time must look like 08:30.');
      if (!Array.isArray(r.days) || !r.days.length || !r.days.every(isWeekday)) throw new ScheduleError('Pick at least one day.');
      const days = [...new Set(r.days as Weekday[])].sort((a, b) => a - b);
      return r.remind === true ? { kind: 'weekly', days, at, remind: true } : { kind: 'weekly', days, at };
    }
    case 'folder': {
      const dir = String(r.dir ?? '').trim();
      if (!dir) throw new ScheduleError('Pick a folder to watch.');
      const list = Array.isArray(r.extensions) ? r.extensions : [];
      const extensions = [...new Set(list.map((e) => String(e).trim().toLowerCase().replace(/^\*?\./, '')).filter(Boolean))];
      return { kind: 'folder', dir, extensions };
    }
    case 'mail': {
      const query = String(r.query ?? '').trim();
      if (!query) throw new ScheduleError('Say which mail starts it, e.g. from:billing@example.com or subject:invoice.');
      if (query.length > 300 || /[\r\n]/.test(query)) throw new ScheduleError('The mail filter must be one line, at most 300 characters.');
      const everyMinutes = r.everyMinutes === undefined ? MAIL_DEFAULT_MINUTES : Number(r.everyMinutes);
      if (!Number.isInteger(everyMinutes) || everyMinutes < MAIL_MIN_MINUTES) throw new ScheduleError(`Mail is checked at most every ${MAIL_MIN_MINUTES} minutes.`);
      return { kind: 'mail', query, everyMinutes };
    }
    case 'page': {
      const url = watchableUrl(String(r.url ?? ''));
      if (!url) throw new ScheduleError('Give the address of a public web page, starting with https://');
      const w = (r.when && typeof r.when === 'object' ? r.when : { kind: 'changes' }) as Record<string, unknown>;
      let when: PageCondition;
      if (w.kind === 'changes') when = { kind: 'changes' };
      else if (w.kind === 'below' || w.kind === 'above') {
        const amount = Number(w.amount);
        if (!Number.isFinite(amount) || amount <= 0) throw new ScheduleError('The price must be a number above 0.');
        when = { kind: w.kind, amount };
      } else if (w.kind === 'appears' || w.kind === 'disappears') {
        const text = String(w.text ?? '').replace(/\s+/g, ' ').trim();
        if (text.length < 2 || text.length > 80) throw new ScheduleError('The text to look for must be 2 to 80 characters.');
        when = { kind: w.kind, text };
      } else throw new ScheduleError('Pick what to watch for: any change, a price, or a text.');
      const everyMinutes = r.everyMinutes === undefined ? PAGE_DEFAULT_MINUTES : Number(r.everyMinutes);
      if (!Number.isInteger(everyMinutes) || everyMinutes < PAGE_MIN_MINUTES) throw new ScheduleError(`A page is checked at most every ${PAGE_MIN_MINUTES} minutes.`);
      return { kind: 'page', url, when, everyMinutes };
    }
    case 'once': {
      const ms = Date.parse(String(r.at ?? ''));
      if (!Number.isFinite(ms)) throw new ScheduleError('Pick a date and time.');
      return { kind: 'once', at: new Date(ms).toISOString(), remind: r.remind === true };
    }
    case 'webhook': {
      const event = String(r.event ?? '').trim();
      if (event.length > 80 || /[\r\n]/.test(event)) throw new ScheduleError('The webhook event filter must be one line, at most 80 characters.');
      const rawSecret = r.secret === undefined || r.secret === null ? '' : String(r.secret).trim();
      if (rawSecret && (rawSecret.length < 8 || rawSecret.length > 128 || /[\r\n]/.test(rawSecret))) {
        throw new ScheduleError('A webhook secret must be 8 to 128 characters on one line.');
      }
      return {
        kind: 'webhook', event,
        ...(rawSecret ? { secret: rawSecret } : {}),
        ...(r.github === undefined ? {} : { github: parseGitHubTriggerScope(r.github) }),
      };
    }
    case 'app': {
      const app = String(r.app ?? '').replace(/\s+/g, ' ').trim();
      if (app.length < 2 || app.length > 60 || /[\r\n<>]/.test(app)) throw new ScheduleError('Type the app\'s name, e.g. Zoom or Slack.');
      return { kind: 'app', app };
    }
    case 'return': {
      const awayMinutes = r.awayMinutes === undefined ? RETURN_DEFAULT_MINUTES : Number(r.awayMinutes);
      if (!Number.isInteger(awayMinutes) || awayMinutes < RETURN_MIN_MINUTES || awayMinutes > 7 * 24 * 60) throw new ScheduleError(`Pick how long you were away: at least ${RETURN_MIN_MINUTES} minutes.`);
      return { kind: 'return', awayMinutes };
    }
    default:
      throw new ScheduleError(`Unknown schedule kind "${String(r.kind)}".`);
  }
}

export class ScheduleError extends Error {
  override name = 'ScheduleError';
}

function parseGitHubTriggerScope(raw: unknown): GitHubTriggerScope {
  if (!raw || typeof raw !== 'object') throw new ScheduleError('Choose a GitHub repository.');
  const input = raw as Record<string, unknown>;
  const repository = typeof input.repository === 'string' ? input.repository.trim().toLowerCase() : '';
  if (!/^[a-z0-9][a-z0-9-]{0,38}\/[a-z0-9_.-]{1,100}$/.test(repository) || /\/(?:\.|\.\.)$/.test(repository)) {
    throw new ScheduleError('Enter the repository as owner/name.');
  }
  const pullRequest = input.pullRequest === undefined || input.pullRequest === '' ? undefined : Number(input.pullRequest);
  if (pullRequest !== undefined && (!Number.isSafeInteger(pullRequest) || pullRequest < 1)) {
    throw new ScheduleError('Enter a positive pull request number.');
  }
  const actions = input.actions;
  if (actions !== undefined && (!Array.isArray(actions) || actions.length > 10 || !actions.every((action) => typeof action === 'string' && /^[a-z][a-z0-9_]{0,63}$/.test(action)))) {
    throw new ScheduleError('Enter up to 10 GitHub actions, such as review_requested or synchronize.');
  }
  const reviewer = typeof input.reviewer === 'string' ? input.reviewer.trim().toLowerCase() : '';
  if (reviewer && !/^[a-z0-9][a-z0-9-]{0,38}$/.test(reviewer)) throw new ScheduleError('Enter a GitHub reviewer login.');
  return { repository, ...(pullRequest ? { pullRequest } : {}), ...(actions?.length ? { actions: [...new Set(actions)] } : {}), ...(reviewer ? { reviewer } : {}) };
}

/** The schedule saved by Nimbus before routines had one (`intervalMinutes` and `dailyAt`). */
export function legacySchedule(r: { intervalMinutes?: unknown; dailyAt?: unknown }): Schedule {
  const at = parseClock(r.dailyAt);
  if (at) return { kind: 'weekly', days: EVERY_DAY, at };
  const minutes = Number(r.intervalMinutes);
  return Number.isInteger(minutes) && minutes > 0 ? { kind: 'every', minutes } : MANUAL;
}

/**
 * The latest moment at or before `nowMs` a weekly schedule was meant to run, in local time.
 * Built with `setDate` so daylight-saving shifts keep the wall-clock time.
 */
export function latestSlot(s: Extract<Schedule, { kind: 'weekly' }>, nowMs: number): number {
  const [h, m] = s.at.split(':').map(Number);
  for (let back = 0; back <= 7; back++) {
    const d = new Date(nowMs);
    d.setDate(d.getDate() - back);
    d.setHours(h, m, 0, 0);
    if (s.days.includes(d.getDay() as Weekday) && d.getTime() <= nowMs) return d.getTime();
  }
  return -Infinity; // unreachable for a parsed schedule (days is never empty)
}

/**
 * Whether a clock schedule is due. `sinceMs` is the last run, or for a routine that hasn't run yet
 * the moment it was switched on, so a new "Fridays 17:00" routine doesn't fire for last Friday.
 */
export function isClockDue(s: Schedule, sinceMs: number, nowMs: number): boolean {
  switch (s.kind) {
    case 'every':
      return nowMs - sinceMs >= s.minutes * 60_000;
    case 'weekly':
      return latestSlot(s, nowMs) > sinceMs;
    case 'once': {
      const at = Date.parse(s.at);
      return nowMs >= at && sinceMs < at;
    }
    case 'manual':
    case 'folder':
    case 'mail':
    case 'webhook':
    case 'page':
    case 'app':
    case 'return':
      return false;
  }
}

/** A reminder: Nimbus says the prompt itself when it goes off, with no model and no tokens. */
export function isReminder(s: Schedule): boolean {
  return (s.kind === 'once' || s.kind === 'every' || s.kind === 'weekly') && s.remind === true;
}

export function describeSchedule(s: Schedule): string {
  if ((s.kind === 'every' || s.kind === 'weekly') && s.remind) return `Reminder, ${describeSchedule({ ...s, remind: undefined }).replace(/^Every/, 'every').replace(/^Daily/, 'daily').replace(/^Weekdays/, 'weekdays')}`;
  switch (s.kind) {
    case 'manual':
      return 'Manual';
    case 'every':
      return s.minutes % 60 === 0 ? `Every ${s.minutes / 60}h` : `Every ${s.minutes}m`;
    case 'weekly': {
      const key = s.days.join(',');
      const when = key === EVERY_DAY.join(',') ? 'Daily' : key === WEEKDAYS.join(',') ? 'Weekdays' : s.days.map((d) => DAY_NAMES[d].slice(0, 3)).join(', ');
      return `${when} at ${s.at}`;
    }
    case 'mail':
      return `When mail matches ${s.query} (checked every ${s.everyMinutes}m)`;
    case 'webhook':
      if (s.github) return `GitHub · ${s.github.repository}${s.github.pullRequest ? ` #${s.github.pullRequest}` : ''}${s.github.actions?.length ? ` · ${s.github.actions.join(', ')}` : ''}`;
      return s.event ? `When webhook fires (${s.event})` : 'When webhook fires';
    case 'page': {
      const host = (() => {
        try {
          return new URL(s.url).hostname.replace(/^www\d?\./, '');
        } catch {
          return s.url;
        }
      })();
      const every = s.everyMinutes % 60 === 0 ? `${s.everyMinutes / 60}h` : `${s.everyMinutes}m`;
      return `When ${host} ${describeCondition(s.when)} (checked every ${every})`;
    }
    case 'once':
      return `${s.remind ? 'Reminder' : 'Once'}, ${dateWords(s.at)}`;
    case 'app':
      return `When ${s.app} opens`;
    case 'return': {
      const m = s.awayMinutes;
      return `When you're back after ${m % 60 === 0 ? `${m / 60}h` : `${m}m`} away`;
    }
    case 'folder':
      return `When ${s.extensions.length ? s.extensions.map((e) => `.${e}`).join('/') : 'a file'} lands in ${s.dir}`;
  }
}
