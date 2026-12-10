import React, { useEffect, useState } from 'react';
import type { Project, StandingSnapshot } from '../../types';
import { KIND_LABEL, STANDING_KINDS, STANDING_LIMITS, dayOf, type StandingKind } from '../../../shared/standing.ts';
import { DetailRow, PaneHeader, Segmented, Switch, groupClass } from './ui';

/** Short plural used in the one-line status ("Emails on its own · 20/day"). */
const SHORT: Record<StandingKind, string> = { mail: 'Emails', messages: 'Messages', calendar: 'Invites' };
const SWITCH_LABEL: Record<StandingKind, string> = { mail: 'Send email', messages: 'Send messages', calendar: 'Send calendar invites' };
const DEFAULT_LIMIT = STANDING_LIMITS[0];
const DONE_PREVIEW = 5;

/** "Asks first", "Emails on its own · 20/day", or "Emails, invites on its own". */
export function standingStatus(orders: Partial<Record<StandingKind, number>> | undefined): string {
  const on = STANDING_KINDS.filter((k) => (orders?.[k] || 0) > 0);
  if (!on.length) return 'Asks first';
  if (on.length === 1) return `${SHORT[on[0]]} on its own · ${orders![on[0]]}/day`;
  return `${on.map((k, i) => (i === 0 ? SHORT[k] : SHORT[k].toLowerCase())).join(', ')} on its own`;
}

const time = (iso: string) => new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

/**
 * Settings > Bots > On its own: one line per bot ("Asks first ›"); click to let it do one kind of
 * outward work without asking, up to a daily limit. The approval hook enforces it (shared/standing.ts).
 */
export const StandingPermissions: React.FC<{ projects: Project[] }> = ({ projects }) => {
  const [snap, setSnap] = useState<StandingSnapshot | null>(null);
  const [error, setError] = useState('');
  const [openBot, setOpenBot] = useState<string | null>(null);
  const [showAllDone, setShowAllDone] = useState(false);
  useEffect(() => {
    void window.nimbus?.getStanding?.().then(setSnap).catch(() => setSnap({ orders: {}, uses: [] }));
  }, []);
  if (!window.nimbus?.getStanding || !snap) return null;

  const set = async (bot: string, kind: StandingKind, perDay: number) => {
    setError('');
    try {
      setSnap(await window.nimbus!.setStanding!(bot, kind, perDay));
    } catch (err) {
      setError((err as Error).message || 'Could not save that.');
    }
  };
  const today = dayOf(new Date());
  const doneToday = snap.uses.filter((u) => dayOf(new Date(u.at)) === today);
  const doneShown = showAllDone ? doneToday.slice(0, 50) : doneToday.slice(0, DONE_PREVIEW);

  return (
    <div className="space-y-3 pt-4">
      <PaneHeader title="On its own" hint="Bots ask before anything leaves this computer." />
      <div className={`${groupClass} overflow-hidden`}>
        {projects.map((bot) => {
          const orders = snap.orders[bot.name];
          const status = standingStatus(orders);
          return (
            <DetailRow
              key={bot.id}
              label={bot.name}
              status={status}
              statusTone={status === 'Asks first' ? 'muted' : 'accent'}
              open={openBot === bot.id}
              onToggle={() => setOpenBot(openBot === bot.id ? null : bot.id)}
            >
              <p className="text-xs text-fg-muted">
                Let {bot.name} do these without asking, up to a daily limit. Anything unusual or outside its job still asks.
              </p>
              {STANDING_KINDS.map((kind) => {
                const perDay = orders?.[kind] || 0;
                const on = perDay > 0;
                return (
                  <div key={kind} className="flex min-h-9 flex-wrap items-center justify-between gap-x-4 gap-y-2">
                    <span className="text-[var(--d-ui-text)] text-fg">{SWITCH_LABEL[kind]}</span>
                    <div className="flex items-center gap-3">
                      {on && (
                        <Segmented
                          label={`${bot.name}: ${KIND_LABEL[kind].name} a day`}
                          size="compact"
                          value={String(perDay)}
                          options={STANDING_LIMITS.map((n) => ({ value: String(n), label: `${n}/day` }))}
                          onChange={(v) => void set(bot.name, kind, Number(v))}
                        />
                      )}
                      <Switch
                        label={`${bot.name}: ${SWITCH_LABEL[kind]} on its own`}
                        checked={on}
                        onChange={(next) => void set(bot.name, kind, next ? DEFAULT_LIMIT : 0)}
                      />
                    </div>
                  </div>
                );
              })}
            </DetailRow>
          );
        })}
      </div>
      {error && <p role="alert" className="text-xs text-danger-text">{error}</p>}
      {doneToday.length === 0 ? (
        <p className="px-1 text-xs text-fg-faint">Nothing done on its own today.</p>
      ) : (
        <div className={groupClass}>
          <div className="px-4 py-2.5 text-xs font-medium text-fg-muted">Done on its own today · {doneToday.length}</div>
          {doneShown.map((u, i) => (
            <div key={`${u.at}-${i}`} className="flex items-baseline gap-3 px-4 py-2 text-xs">
              <span className="shrink-0 tabular-nums text-fg-faint">{time(u.at)}</span>
              <span className="shrink-0 font-medium text-fg">{u.bot}</span>
              <span className="shrink-0 text-fg-muted">{KIND_LABEL[u.kind]?.name || u.kind}</span>
              <span className="min-w-0 truncate text-fg-muted" title={u.target}>{u.target}</span>
            </div>
          ))}
          {doneToday.length > DONE_PREVIEW && (
            <button
              type="button"
              onClick={() => setShowAllDone(!showAllDone)}
              className="w-full px-4 py-2 text-left text-xs font-medium text-accent-text hover:bg-hover/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent cursor-pointer"
            >
              {showAllDone ? 'Show less' : `Show all ${Math.min(doneToday.length, 50)}`}
            </button>
          )}
        </div>
      )}
    </div>
  );
};
