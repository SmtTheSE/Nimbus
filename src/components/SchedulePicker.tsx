import React, { useEffect, useState } from 'react';
import { EVERY_DAY, MAIL_DEFAULT_MINUTES, MANUAL, RETURN_DEFAULT_MINUTES, WEEKDAYS, parseClock, parseSchedule, type Schedule, type Weekday } from '../../shared/schedule.ts';
import { readAmount, watchableUrl, type PageCondition } from '../../shared/page-watch.ts';

type Mode = 'manual' | 'every15' | 'every30' | 'every60' | 'daily' | 'weekdays' | 'weekly' | 'once' | 'folder' | 'mail' | 'webhook' | 'page' | 'app' | 'return';
type PageWhen = PageCondition['kind'];

const PAGE_WHEN: { value: PageWhen; label: string }[] = [
  { value: 'changes', label: 'Anything changes' },
  { value: 'below', label: 'Price drops below' },
  { value: 'above', label: 'Price goes above' },
  { value: 'appears', label: 'This text appears' },
  { value: 'disappears', label: 'This text disappears' },
];

const PAGE_EVERY = [15, 30, 60, 180, 360, 1440];
const RETURN_AFTER = [10, 30, 60, 120, 240, 480];
const everyLabel = (m: number) => (m < 60 ? `${m} min` : m === 1440 ? 'day' : `${m / 60} h`);

const MODES: { value: Mode; label: string; title: string }[] = [
  { value: 'daily', label: 'Daily', title: 'Daily at a set time' },
  { value: 'weekdays', label: 'Weekdays', title: 'Monday to Friday at a set time' },
  { value: 'weekly', label: 'A day', title: 'Once a week on a chosen day' },
  { value: 'once', label: 'Once', title: 'One time, at a date and time (or just a reminder, with no tokens)' },
  { value: 'folder', label: 'Folder', title: 'When a file lands in a folder' },
  { value: 'mail', label: 'Gmail', title: 'When a new email matches a search' },
  { value: 'webhook', label: 'Webhook', title: 'When a webhook fires (GitHub, Linear, custom JSON)' },
  { value: 'page', label: 'Page', title: 'When a web page changes, a price drops, or a text appears (Nimbus reads it, no tokens)' },
  { value: 'app', label: 'App opens', title: 'When an app starts on this computer, e.g. Zoom or Slack' },
  { value: 'return', label: "I'm back", title: 'When you come back to the computer after time away (locked, asleep or idle)' },
  { value: 'every15', label: '15m', title: 'Every 15 minutes' },
  { value: 'every30', label: '30m', title: 'Every 30 minutes' },
  { value: 'every60', label: '1h', title: 'Every hour' },
  { value: 'manual', label: 'Manual', title: 'Manual only' },
];

const DAYS: { value: Weekday; label: string }[] = [
  { value: 1, label: 'Mon' },
  { value: 2, label: 'Tue' },
  { value: 3, label: 'Wed' },
  { value: 4, label: 'Thu' },
  { value: 5, label: 'Fri' },
  { value: 6, label: 'Sat' },
  { value: 0, label: 'Sun' },
];

interface Draft {
  mode: Mode;
  at: string;
  day: Weekday;
  dir: string;
  extensions: string;
  mailQuery: string;
  webhookEvent: string;
  webhookSecret: string;
  githubOnly?: boolean;
  githubRepository?: string;
  githubPr?: string;
  githubActions?: string;
  githubReviewer?: string;
  pageUrl: string;
  pageWhen: PageWhen;
  pageValue: string;
  pageEvery: number;
  onceAt: string;
  remind: boolean;
  /** For the repeating kinds: say the text each time instead of running the bot. */
  repeatRemind: boolean;
  appName: string;
  returnMinutes: number;
}

const two = (n: number) => String(n).padStart(2, '0');
/** A datetime-local value ("2026-12-06T17:00") for an hour from now, on the hour. */
function nextHour(): string {
  const d = new Date(Date.now() + 3600_000);
  d.setMinutes(0, 0, 0);
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}T${two(d.getHours())}:00`;
}

/** The schedule a draft describes, or null while it is incomplete (no time, no folder). */
function toSchedule(d: Draft): Schedule | null {
  const s = baseSchedule(d);
  return s && d.repeatRemind && (s.kind === 'every' || s.kind === 'weekly') ? { ...s, remind: true } : s;
}

function baseSchedule(d: Draft): Schedule | null {
  const at = parseClock(d.at);
  switch (d.mode) {
    case 'manual':
      return MANUAL;
    case 'every15':
      return { kind: 'every', minutes: 15 };
    case 'every30':
      return { kind: 'every', minutes: 30 };
    case 'every60':
      return { kind: 'every', minutes: 60 };
    case 'daily':
      return at && { kind: 'weekly', days: EVERY_DAY, at };
    case 'weekdays':
      return at && { kind: 'weekly', days: WEEKDAYS, at };
    case 'weekly':
      return at && { kind: 'weekly', days: [d.day], at };
    case 'folder': {
      const dir = d.dir.trim();
      const extensions = d.extensions.split(/[\s,]+/).map((e) => e.replace(/^\*?\./, '').toLowerCase()).filter(Boolean);
      return dir ? { kind: 'folder', dir, extensions } : null;
    }
    case 'webhook': {
      const event = d.webhookEvent.trim();
      const secret = d.webhookSecret.trim();
      const github = d.githubOnly ? {
        repository: d.githubRepository ?? '',
        pullRequest: d.githubPr?.trim() || undefined,
        actions: d.githubActions?.toLowerCase().split(',').map((action) => action.trim()).filter(Boolean),
        reviewer: d.githubReviewer,
      } : undefined;
      try {
        return parseSchedule({ kind: 'webhook', event, secret, github });
      } catch {
        return null;
      }
    }
    case 'mail': {
      const query = d.mailQuery.trim();
      return query ? { kind: 'mail', query, everyMinutes: MAIL_DEFAULT_MINUTES } : null;
    }
    case 'once': {
      // datetime-local is local time; the schedule keeps the instant
      const ms = new Date(d.onceAt).getTime();
      return Number.isFinite(ms) && ms > Date.now() ? { kind: 'once', at: new Date(ms).toISOString(), remind: d.remind } : null;
    }
    case 'app':
    case 'return':
      try {
        return d.mode === 'app' ? parseSchedule({ kind: 'app', app: d.appName }) : parseSchedule({ kind: 'return', awayMinutes: d.returnMinutes });
      } catch {
        return null;
      }
    case 'page': {
      const url = watchableUrl(d.pageUrl.trim());
      if (!url) return null;
      const value = d.pageValue.replace(/\s+/g, ' ').trim();
      let when: PageCondition;
      if (d.pageWhen === 'below' || d.pageWhen === 'above') {
        const amount = readAmount(value.replace(/[^\d.,\s]/g, '').trim());
        if (!amount || amount <= 0) return null;
        when = { kind: d.pageWhen, amount };
      } else if (d.pageWhen === 'appears' || d.pageWhen === 'disappears') {
        if (value.length < 2 || value.length > 80) return null;
        when = { kind: d.pageWhen, text: value };
      } else when = { kind: 'changes' };
      return { kind: 'page', url, when, everyMinutes: d.pageEvery };
    }
  }
}

const inputCls =
  'rounded-full border border-hairline bg-input px-3 py-1.5 text-xs text-fg placeholder:text-fg-faint transition hover:border-fg-faint/60 focus:outline-none focus:border-accent focus:ring-2 focus:ring-accent-tint disabled:opacity-45 disabled:cursor-not-allowed';

/** Picks when a routine runs. Reports null while the choice is incomplete. */
export function SchedulePicker({ initialMode = 'daily', allowReminders = true, onChange }: { initialMode?: Mode; allowReminders?: boolean; onChange: (s: Schedule | null) => void }) {
  const [d, setD] = useState<Draft>({ mode: initialMode, at: '08:00', day: 5, dir: '~/Downloads', extensions: 'pdf', mailQuery: '', webhookEvent: '', webhookSecret: '', pageUrl: '', pageWhen: 'changes', pageValue: '', pageEvery: 60, onceAt: nextHour(), remind: allowReminders, repeatRemind: false, appName: '', returnMinutes: RETURN_DEFAULT_MINUTES });
  useEffect(() => { onChange(toSchedule(d)); }, [d, onChange]);
  const set = (patch: Partial<Draft>) => setD((prev) => ({ ...prev, ...patch }));
  const timed = d.mode === 'daily' || d.mode === 'weekdays' || d.mode === 'weekly';

  return (
    <div className="w-full space-y-2">
      {/* Pill-segmented schedule choices */}
      <div
        role="radiogroup"
        aria-label="Routine schedule"
        className="grid grid-cols-4 gap-0.5 rounded-2xl border border-hairline bg-raised p-1"
      >
        {MODES.map((m) => {
          const selected = d.mode === m.value;
          return (
            <button
              key={m.value}
              type="button"
              role="radio"
              aria-checked={selected}
              title={m.title}
              onClick={() => set({ mode: m.value })}
              className={`rounded-full px-2 py-1 text-[11px] font-medium transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:opacity-45 cursor-pointer ${
                selected
                  ? 'bg-surface text-accent-text font-semibold shadow-xs'
                  : 'text-fg-muted hover:text-fg'
              }`}
            >
              {m.label}
            </button>
          );
        })}
      </div>

      {/* Day of week pills when Weekly ("A day") is selected */}
      {d.mode === 'weekly' && (
        <div
          role="radiogroup"
          aria-label="Day of week"
          className="grid grid-cols-7 gap-0.5 rounded-full border border-hairline bg-raised p-0.5"
        >
          {DAYS.map((x) => {
            const selected = d.day === x.value;
            return (
              <button
                key={x.value}
                type="button"
                role="radio"
                aria-checked={selected}
                onClick={() => set({ day: x.value })}
                className={`rounded-full py-1 text-[10.5px] font-medium transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:opacity-45 cursor-pointer ${
                  selected
                    ? 'bg-surface text-accent-text font-semibold shadow-xs'
                    : 'text-fg-muted hover:text-fg'
                }`}
              >
                {x.label}
              </button>
            );
          })}
        </div>
      )}

      {/* Time picker for timed schedules */}
      {timed && (
        <div className="flex items-center gap-2">
          <span className="text-[11px] font-medium text-fg-muted pl-1">At</span>
          <input
            type="time"
            aria-label="Run time"
            value={d.at}
            onChange={(e) => set({ at: e.target.value })}
            className={`${inputCls} cursor-pointer`}
          />
        </div>
      )}

      {/* A repeating schedule can be a reminder too */}
      {allowReminders && (timed || d.mode.startsWith('every')) && (
        <label className="flex cursor-pointer items-center gap-1.5 pl-1 text-[11px] text-fg-muted">
          <input type="checkbox" checked={d.repeatRemind} onChange={(e) => set({ repeatRemind: e.target.checked })} className="cursor-pointer accent-accent" />
          Just remind me each time (no bot run, no tokens)
        </label>
      )}

      {/* One time: a date and time, and whether it is just a reminder */}
      {d.mode === 'once' && (
        <div className="space-y-1.5">
          <input
            type="datetime-local"
            aria-label="Date and time"
            value={d.onceAt}
            onChange={(e) => set({ onceAt: e.target.value })}
            className={`${inputCls} cursor-pointer`}
          />
          {allowReminders && <label className="flex cursor-pointer items-center gap-1.5 pl-1 text-[11px] text-fg-muted">
            <input type="checkbox" checked={d.remind} onChange={(e) => set({ remind: e.target.checked })} className="cursor-pointer accent-accent" />
            Just remind me (Nimbus says the text; no bot run, no tokens)
          </label>}
          {d.onceAt && !(new Date(d.onceAt).getTime() > Date.now()) && <div className="pl-1 text-[10.5px] text-warning-text">Pick a moment that is still ahead.</div>}
        </div>
      )}

      {d.mode === 'mail' && (
        <label className="block space-y-1">
          <span className="text-[11px] font-medium text-fg-muted">Gmail search</span>
          <input type="text" className={`w-full ${inputCls}`} value={d.mailQuery} maxLength={300}
            onChange={(event) => set({ mailQuery: event.target.value })} placeholder="from:billing@example.com subject:invoice" />
          <span className="block text-[11px] text-fg-muted">Checks every {MAIL_DEFAULT_MINUTES} minutes. Requires the approval gate.</span>
        </label>
      )}

      {/* Folder & file extensions inputs */}
      {d.mode === 'folder' && (
        <div className="flex flex-wrap items-center gap-1.5">
          <input
            aria-label="Folder path"
            value={d.dir}
            onChange={(e) => set({ dir: e.target.value })}
            placeholder="~/Downloads"
            className={`${inputCls} min-w-[140px] flex-1 font-mono text-[11px]`}
          />
          <input
            aria-label="File types"
            value={d.extensions}
            onChange={(e) => set({ extensions: e.target.value })}
            placeholder="pdf, png (any)"
            title="File types, blank for any file"
            className={`${inputCls} w-28 font-mono text-[11px]`}
          />
        </div>
      )}

      {/* Webhook event filter & optional signing secret */}
      {d.mode === 'webhook' && (
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <input
              aria-label="Webhook event filter"
              value={d.webhookEvent}
              onChange={(e) => set({ webhookEvent: e.target.value })}
              placeholder="Event (e.g. push, blank for any)"
              className={`${inputCls} min-w-[150px] flex-1 font-mono text-[11px]`}
            />
            <input
              type="password"
              aria-label="Webhook secret"
              value={d.webhookSecret}
              onChange={(e) => set({ webhookSecret: e.target.value })}
              placeholder="Secret (optional, 8+ chars)"
              title="Optional HMAC-SHA256 / shared secret for verifying incoming deliveries"
              className={`${inputCls} w-40 font-mono text-[11px]`}
            />
          </div>
          {d.webhookSecret.trim().length > 0 && d.webhookSecret.trim().length < 8 && (
            <div className="pl-1 text-[10.5px] text-warning-text">Secret must be at least 8 characters (or leave blank).</div>
          )}
          <label className="flex items-center gap-2 px-1 py-1 text-xs text-fg-muted">
            <input type="checkbox" className="accent-accent" checked={Boolean(d.githubOnly)} onChange={(event) => set({ githubOnly: event.target.checked })} />
            Filter GitHub deliveries
          </label>
          {d.githubOnly && (
            <div className="grid grid-cols-2 gap-2">
              <label className="col-span-2 space-y-1 text-xs text-fg-muted">
                <span>Repository</span>
                <input value={d.githubRepository ?? ''} onChange={(event) => set({ githubRepository: event.target.value })} placeholder="owner/repository" className={`w-full ${inputCls}`} />
              </label>
              <label className="space-y-1 text-xs text-fg-muted">
                <span>Pull request (optional)</span>
                <input type="number" min={1} step={1} value={d.githubPr ?? ''} onChange={(event) => set({ githubPr: event.target.value })} placeholder="123" className={`w-full ${inputCls}`} />
              </label>
              <label className="space-y-1 text-xs text-fg-muted">
                <span>Requested reviewer (optional)</span>
                <input value={d.githubReviewer ?? ''} onChange={(event) => set({ githubReviewer: event.target.value })} placeholder="github-login" className={`w-full ${inputCls}`} />
              </label>
              <label className="col-span-2 space-y-1 text-xs text-fg-muted">
                <span>Actions (optional)</span>
                <input value={d.githubActions ?? ''} onChange={(event) => set({ githubActions: event.target.value })} placeholder="review_requested, synchronize" className={`w-full ${inputCls}`} />
              </label>
            </div>
          )}
        </div>
      )}

      {/* An app starting on this computer */}
      {d.mode === 'app' && (
        <div className="space-y-1">
          <input
            aria-label="App name"
            value={d.appName}
            maxLength={60}
            onChange={(e) => set({ appName: e.target.value })}
            placeholder="Zoom, Slack, Excel…"
            className={`${inputCls} w-full`}
          />
          <div className="pl-1 text-[10.5px] text-fg-faint">Runs when this app starts, at most once in 10 minutes, while Nimbus is open. Apps already open don't count.</div>
        </div>
      )}

      {/* Coming back to the computer */}
      {d.mode === 'return' && (
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[11px] font-medium text-fg-muted pl-1">After at least</span>
            <select
              aria-label="Time away"
              value={d.returnMinutes}
              onChange={(e) => set({ returnMinutes: Number(e.target.value) })}
              className={`${inputCls} cursor-pointer`}
            >
              {RETURN_AFTER.map((m) => (
                <option key={m} value={m}>{m < 60 ? `${m} min` : `${m / 60} h`}</option>
              ))}
            </select>
            <span className="text-[11px] font-medium text-fg-muted">away</span>
          </div>
          <div className="pl-1 text-[10.5px] text-fg-faint">Away means locked, asleep or no keyboard or mouse use. Good for a catch-up brief when you sit back down.</div>
        </div>
      )}

      {/* Page watch: the address, what to watch for, how often Nimbus reads it */}
      {d.mode === 'page' && (
        <div className="space-y-1.5">
          <input
            type="url"
            aria-label="Page address"
            value={d.pageUrl}
            onChange={(e) => set({ pageUrl: e.target.value })}
            placeholder="https://shop.example.com/item"
            className={`${inputCls} w-full font-mono text-[11px]`}
          />
          <div className="flex flex-wrap items-center gap-1.5">
            <select
              aria-label="Watch for"
              value={d.pageWhen}
              onChange={(e) => set({ pageWhen: e.target.value as PageWhen })}
              className={`${inputCls} cursor-pointer`}
            >
              {PAGE_WHEN.map((w) => (
                <option key={w.value} value={w.value}>{w.label}</option>
              ))}
            </select>
            {d.pageWhen !== 'changes' && (
              <input
                aria-label={d.pageWhen === 'below' || d.pageWhen === 'above' ? 'Price' : 'Text to look for'}
                value={d.pageValue}
                onChange={(e) => set({ pageValue: e.target.value })}
                placeholder={d.pageWhen === 'below' || d.pageWhen === 'above' ? '500' : 'in stock'}
                inputMode={d.pageWhen === 'below' || d.pageWhen === 'above' ? 'decimal' : 'text'}
                className={`${inputCls} w-28`}
              />
            )}
            <span className="text-[11px] font-medium text-fg-muted pl-1">every</span>
            <select
              aria-label="Check every"
              value={d.pageEvery}
              onChange={(e) => set({ pageEvery: Number(e.target.value) })}
              className={`${inputCls} cursor-pointer`}
            >
              {PAGE_EVERY.map((m) => (
                <option key={m} value={m}>{everyLabel(m)}</option>
              ))}
            </select>
          </div>
          {d.pageUrl.trim() && !watchableUrl(d.pageUrl.trim()) ? (
            <div className="pl-1 text-[10.5px] text-warning-text">Only public web pages (https://...) can be watched, not this computer or your network.</div>
          ) : (
            <div className="pl-1 text-[10.5px] text-fg-faint">Nimbus reads the page itself, with no tokens spent, and wakes the bot only when this happens.</div>
          )}
        </div>
      )}
    </div>
  );
}
