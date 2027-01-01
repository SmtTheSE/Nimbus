import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { X } from 'lucide-react';
import type { Offer, Project, Routine, Thread } from '../types';
import type { WaitingItem } from '../lib/forYou';
import { niceTop, repeatWords, scheduleView, usageView, USAGE_DAYS, type UsageView } from '../lib/overview';
import { BotAvatar } from './BotAvatar';
import { FileLibrary } from './FileLibrary';
import { ForYou } from './ForYou';
import { useModalRef } from './Modals';
import { showToast } from './Toast';
import { plainError } from './UpdateCard';
import { TabPill } from './SwitchMotion';
import { Switch } from './settings/ui';

export type OverviewTab = 'for-you' | 'files' | 'schedule' | 'usage';
export const OVERVIEW_TABS: { id: OverviewTab; label: string }[] = [
  { id: 'for-you', label: 'For you' },
  { id: 'files', label: 'Files' },
  { id: 'schedule', label: 'Schedule' },
  { id: 'usage', label: 'Usage' },
];
const FOCUS = 'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent cursor-pointer';
const HEADING = 'px-2 pb-1 text-[12.5px] text-fg-muted';
const clock = new Intl.DateTimeFormat(undefined, { timeStyle: 'short' });

/** Every bot at once: what waits for you, what they made, what runs next, and how much they used. */
export function Overview({ tab, onTab, onClose, waiting, ideas, bots, threads, routines, nameOf, onOpen, onOpenRoutines }: {
  /** The tab on screen; null while it is closed. */
  tab: OverviewTab | null;
  onTab: (tab: OverviewTab) => void;
  onClose: () => void;
  waiting: readonly WaitingItem[];
  ideas: readonly Offer[];
  bots: readonly Project[];
  threads: Thread[];
  routines: readonly Routine[];
  nameOf: (bot: Project) => string;
  onOpen: (threadId: string, messageId?: string) => void;
  onOpenRoutines: (botId: string) => void;
}) {
  const { ref, handleBackdropClick, handleCancel, handleKeyDown } = useModalRef(tab !== null, onClose);
  // The last tab stays drawn while the sheet closes
  const [shown, setShown] = useState<OverviewTab>('for-you');
  useEffect(() => { if (tab) setShown(tab); }, [tab]);
  const current = tab ?? shown;
  // A tab to the right comes in from the right
  const order = OVERVIEW_TABS.findIndex((t) => t.id === current);
  const place = useRef({ order, side: '' });
  if (place.current.order !== order) place.current = { order, side: order > place.current.order ? 'right' : 'left' };
  const { side } = place.current;
  const tabRefs = useRef(new Map<OverviewTab, HTMLButtonElement>());
  const botName = (id: string) => { const b = bots.find((x) => x.id === id); return b ? nameOf(b) : 'Removed bot'; };
  const face = (id: string, size = 32) => <BotAvatar botId={id} accent={bots.find((b) => b.id === id)?.accent} status="idle" size={size} />;
  const go = (threadId: string, messageId?: string) => { onClose(); onOpen(threadId, messageId); };
  const moveTab = (e: KeyboardEvent) => {
    const step = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
    if (!step) return;
    e.preventDefault();
    const next = OVERVIEW_TABS[(OVERVIEW_TABS.findIndex((t) => t.id === current) + step + OVERVIEW_TABS.length) % OVERVIEW_TABS.length].id;
    onTab(next);
    tabRefs.current.get(next)?.focus();
  };

  return (
    <dialog ref={ref} aria-label="Overview" onCancel={handleCancel} onKeyDown={handleKeyDown} onClick={handleBackdropClick} className="nimbus-dialog overflow-hidden" style={{ maxWidth: 640 }}>
      {/* One height for every tab, so the sheet never jumps as you move between them */}
      <div className="flex h-[min(660px,82vh)] flex-col text-fg">
        <div className="flex items-center gap-2 px-4 pb-3 pt-4">
          <div role="tablist" aria-label="Overview" onKeyDown={moveTab} className="relative isolate flex min-w-0 flex-1 gap-0.5 overflow-x-auto">
            {OVERVIEW_TABS.map((t) => (
              <button
                key={t.id}
                ref={(el) => { if (el) tabRefs.current.set(t.id, el); else tabRefs.current.delete(t.id); }}
                type="button"
                role="tab"
                id={`overview-tab-${t.id}`}
                aria-selected={current === t.id}
                aria-controls="overview-panel"
                tabIndex={current === t.id ? 0 : -1}
                onClick={() => onTab(t.id)}
                className={`flex shrink-0 items-center gap-1.5 rounded-full px-3 py-1.5 text-[14px] font-medium transition active:scale-[0.97] ${FOCUS} focus-visible:ring-inset ${current === t.id ? 'text-fg' : 'text-fg-muted hover:text-fg'}`}
              >
                {t.label}
                {t.id === 'for-you' && waiting.length > 0 && <span className="flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-accent px-1 text-[11px] font-semibold tabular-nums text-on-accent">{waiting.length}</span>}
              </button>
            ))}
            {/* After the tabs, so they are there when it measures them */}
            <TabPill selected={current} tab={() => tabRefs.current.get(current)} className="-z-10 bg-raised" />
          </div>
          <button type="button" aria-label="Close" onClick={onClose} className={`rounded-full p-1.5 text-fg-muted transition hover:bg-hover hover:text-fg ${FOCUS}`}><X size={16} aria-hidden /></button>
        </div>
        <div key={current} id="overview-panel" role="tabpanel" aria-labelledby={`overview-tab-${current}`} data-from={side} className="nimbus-enter-side min-h-0 flex-1 overflow-y-auto px-4 pb-5 pt-1">
          {current === 'for-you' && <ForYou waiting={waiting} ideas={ideas} bots={bots} nameOf={nameOf} onOpen={go} />}
          {current === 'files' && <FileLibrary threads={threads} nameOf={botName} columns="grid-cols-2 sm:grid-cols-3" empty="Files your bots make appear here." onOpenChat={go} />}
          {current === 'schedule' && <Schedule routines={routines} face={face} botName={botName} onOpen={(botId) => { onClose(); onOpenRoutines(botId); }} />}
          {current === 'usage' && <Usage threads={threads} face={face} botName={botName} />}
        </div>
      </div>
    </dialog>
  );
}

type BotBits = { face: (id: string, size?: number) => React.ReactNode; botName: (id: string) => string };

function Schedule({ routines, face, botName, onOpen }: BotBits & { routines: readonly Routine[]; onOpen: (botId: string) => void }) {
  const [now, setNow] = useState(() => Date.now());
  const [busy, setBusy] = useState('');
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 30_000);
    return () => window.clearInterval(timer);
  }, []);
  const view = useMemo(() => scheduleView(routines, now), [routines, now]);

  const toggle = async (r: Routine, enabled: boolean) => {
    setBusy(r.id);
    try {
      await window.nimbus!.updateRoutine(r.id, { enabled });
    } catch (err) {
      showToast({ text: plainError(err) || 'Could not change this routine. Try again.', tone: 'danger' });
    } finally {
      setBusy('');
      setNow(Date.now());
    }
  };
  const row = (r: Routine, when: string) => {
    const on = r.enabled && !r.pausedReason;
    return (
      <li key={r.id} className="flex items-center gap-2 pr-2">
        <button type="button" onClick={() => onOpen(r.projectId)} className={`nimbus-press-row flex min-w-0 flex-1 items-center gap-3 rounded-[13px] px-2 py-2 text-left transition hover:bg-hover ${FOCUS}`}>
          {face(r.projectId)}
          <span className="min-w-0 flex-1">
            <span className="block truncate text-[14px] font-medium leading-snug">{r.name}</span>
            <span className="block truncate text-[12.5px] text-fg-muted">{botName(r.projectId)} · {when}</span>
          </span>
        </button>
        {/* One that is only run by hand has nothing to switch on */}
        {r.schedule.kind !== 'manual' && <Switch label={`Turn ${r.name} ${on ? 'off' : 'on'}`} checked={on} disabled={busy === r.id || (!on && Boolean(r.skillTestRequired))} onChange={(next) => void toggle(r, next)} />}
      </li>
    );
  };
  const section = (label: string, rows: React.ReactNode) => <section key={label} aria-label={label}><h3 className={HEADING}>{label}</h3><ul>{rows}</ul></section>;

  if (!view.days.length && !view.later.length && !view.off.length) {
    return <p className="px-2 py-16 text-center text-[13.5px] text-fg-muted">Nothing is planned yet. Ask a bot to do something every morning, or to remind you later.</p>;
  }
  return (
    <div className="space-y-5">
      {!view.days.length && <p className="px-2 pt-1 text-[13.5px] text-fg-muted">Nothing is due in the next 7 days.</p>}
      {view.days.map((day) => section(day.label, day.runs.map(({ routine, at }) => {
        const often = repeatWords(routine);
        return row(routine, `${at <= now + 60_000 ? 'due now' : clock.format(at)}${often ? `, ${often}` : ''}`);
      })))}
      {view.later.length > 0 && section('When something happens', view.later.map(({ routine, when }) => row(routine, when)))}
      {view.off.length > 0 && section('Off', view.off.map(({ routine, when }) => row(routine, when)))}
    </div>
  );
}

const compact = new Intl.NumberFormat(undefined, { notation: 'compact', maximumFractionDigits: 1 });
const shortDay = new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short' });
const longDay = new Intl.DateTimeFormat(undefined, { weekday: 'long', day: 'numeric', month: 'long' });
const replies = (n: number) => `${n.toLocaleString()} ${n === 1 ? 'reply' : 'replies'}`;

function Usage({ threads, face, botName }: BotBits & { threads: readonly Thread[] }) {
  const [checkUsage, setCheckUsage] = useState<Record<string, Record<string, number>>>({});
  useEffect(() => {
    let live = true;
    void Promise.resolve(window.nimbus?.getAntigravityBotStatus?.())
      .then((status) => live && setCheckUsage(status?.checkUsage ?? {}))
      .catch(() => live && showToast({ text: 'Could not read what the bots used on their own checks.', tone: 'danger' }));
    return () => { live = false; };
  }, []);
  const view = useMemo(() => usageView(threads, Date.now(), checkUsage), [threads, checkUsage]);
  if (!view.replies && !view.tokens) return <p className="px-2 py-16 text-center text-[13.5px] text-fg-muted">No replies in the last {USAGE_DAYS} days.</p>;
  // Engines that keep their token counts to themselves are still compared, by replies
  const byTokens = view.tokens > 0;
  const top = Math.max(...view.bots.map((b) => (byTokens ? b.tokens : b.replies)), 1);
  return (
    <div className="space-y-6 px-2">
      <div>
        <p className="text-[26px] font-semibold leading-tight tracking-tight">{replies(view.replies)}</p>
        <p className="text-[13px] text-fg-muted">{byTokens ? `${compact.format(view.tokens)} tokens in ` : ''}the last {USAGE_DAYS} days</p>
      </div>
      <DayChart days={view.days} byTokens={byTokens} />
      <section aria-label="By bot">
        <h3 className="pb-1 text-[12.5px] text-fg-muted">By bot</h3>
        <ul>
          {view.bots.map((b) => {
            const value = byTokens ? b.tokens : b.replies;
            return (
              <li key={b.projectId} className="flex items-center gap-3 py-2">
                {face(b.projectId, 28)}
                <div className="min-w-0 flex-1">
                  <div className="flex items-baseline gap-3 text-[13.5px]">
                    <span className="min-w-0 flex-1 truncate font-medium">{botName(b.projectId)}</span>
                    <span className="shrink-0 text-[12.5px] tabular-nums text-fg-muted">{replies(b.replies)}{b.tokens > 0 ? ` · ${compact.format(b.tokens)} tokens` : ''}</span>
                  </div>
                  <div aria-hidden className="mt-1.5 h-1.5">
                    {value > 0 && <div className="h-full rounded-r-[4px] bg-accent" style={{ width: `max(3px, ${(value / top) * 100}%)` }} />}
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      </section>
      <p className="text-[12px] leading-relaxed text-fg-muted">
        {view.checks > 0 ? `${compact.format(view.checks)} tokens went to bots looking for ideas on their own. ` : ''}
        Counted on this computer. Chat history a bot reads again is not included.
        {byTokens && view.uncounted > 0 ? ` ${replies(view.uncounted)} came without a token count.` : ''}
      </p>
    </div>
  );
}

function DayChart({ days, byTokens }: { days: UsageView['days']; byTokens: boolean }) {
  const [at, setAt] = useState<number | null>(null);
  const value = (d: UsageView['days'][number]) => (byTokens ? d.tokens : d.replies);
  const top = niceTop(Math.max(...days.map(value)));
  const picked = at === null ? null : days[at];
  const words = (d: UsageView['days'][number]) => `${replies(d.replies)}${byTokens ? `, ${compact.format(d.tokens)} tokens` : ''}`;
  return (
    <figure aria-label={`${byTokens ? 'Tokens' : 'Replies'} a day, last ${days.length} days`}>
      <figcaption className="flex h-5 items-baseline justify-between gap-3 text-[12.5px] text-fg-muted">
        <span>{byTokens ? 'Tokens a day' : 'Replies a day'}</span>
        {picked && <span className="truncate tabular-nums text-fg">{longDay.format(picked.at)}: {words(picked)}</span>}
      </figcaption>
      <div className="mt-2 flex gap-2">
        <div className="relative h-[120px] min-w-0 flex-1" onMouseLeave={() => setAt(null)}>
          {[0, 50, 100].map((y) => <div key={y} aria-hidden className="absolute inset-x-0 border-t border-hairline" style={{ top: `${y}%` }} />)}
          <ul className="absolute inset-0 flex">
            {days.map((d, i) => (
              <li key={d.at} className="flex h-full min-w-0 flex-1">
                <button type="button" aria-label={`${longDay.format(d.at)}: ${words(d)}`} onMouseEnter={() => setAt(i)} onFocus={() => setAt(i)} onBlur={() => setAt(null)} className="flex h-full w-full items-end justify-center rounded-[4px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent">
                  {value(d) > 0 && <span className={`block w-[60%] max-w-[24px] rounded-t-[4px] bg-accent transition-opacity ${at !== null && at !== i ? 'opacity-40' : ''}`} style={{ height: `max(2px, ${(value(d) / top) * 100}%)` }} />}
                </button>
              </li>
            ))}
          </ul>
        </div>
        <div aria-hidden className="flex h-[120px] w-9 flex-col justify-between text-[11px] leading-none tabular-nums text-fg-muted">
          <span className="-mt-1">{compact.format(top)}</span>
          <span>{top / 2 >= 1 && (byTokens || Number.isInteger(top / 2)) ? compact.format(top / 2) : ''}</span>
          <span className="-mb-1">0</span>
        </div>
      </div>
      <div aria-hidden className="mr-11 mt-1.5 flex justify-between text-[11px] text-fg-muted"><span>{shortDay.format(days[0].at)}</span><span>Today</span></div>
    </figure>
  );
}
