import React, { useEffect, useState } from 'react';
import type { Project, StandingSnapshot } from '../../types';
import { KIND_LABEL, STANDING_KINDS, STANDING_LIMITS, dayOf, type StandingKind } from '../../../shared/standing.ts';
import { PaneHeader, SelectMenu, groupClass } from './ui';

const LIMIT_OPTIONS = [
  { value: '0', label: 'Ask me' },
  ...STANDING_LIMITS.map((n) => ({ value: String(n), label: `On its own, ${n} a day` })),
];

/**
 * Settings > Bots > On its own: let a bot do one kind of outward work without asking, up to a daily
 * limit, and see what each bot did on its own today. The approval hook enforces it (shared/standing.ts).
 */
export const StandingPermissions: React.FC<{ projects: Project[] }> = ({ projects }) => {
  const [snap, setSnap] = useState<StandingSnapshot | null>(null);
  const [error, setError] = useState('');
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

  return (
    <div className="space-y-3 pt-4">
      <PaneHeader
        title="On its own"
        hint="Bots draft and ask before anything leaves this computer. Let a bot do one kind of thing without asking, up to a daily limit. Anything unusual, past the limit, or outside its job still asks."
      />
      <div className={groupClass}>
        {projects.map((bot) => (
          <div key={bot.id} className="px-4 py-3">
            <div className="mb-2 text-sm font-medium text-fg">{bot.name}</div>
            <div className="flex flex-wrap gap-x-4 gap-y-2">
              {STANDING_KINDS.map((kind) => {
                const value = String(snap.orders[bot.name]?.[kind] || 0);
                return (
                  <label key={kind} className="flex items-center gap-2 text-xs text-fg-muted">
                    <span>{KIND_LABEL[kind].name}</span>
                    <SelectMenu
                      label={`${bot.name}: ${KIND_LABEL[kind].name}`}
                      value={value}
                      options={LIMIT_OPTIONS}
                      onChange={(v) => void set(bot.name, kind, Number(v))}
                      menuWidthClass="min-w-[190px]"
                    />
                  </label>
                );
              })}
            </div>
          </div>
        ))}
      </div>
      {error && <p className="text-xs text-danger-text">{error}</p>}
      <div className={groupClass}>
        <div className="px-4 py-2.5 text-xs font-medium text-fg-muted">Done on its own today</div>
        {doneToday.length === 0 ? (
          <div className="px-4 py-2.5 text-xs text-fg-faint">Nothing yet.</div>
        ) : (
          doneToday.slice(0, 50).map((u, i) => (
            <div key={`${u.at}-${i}`} className="flex items-baseline gap-3 px-4 py-2 text-xs">
              <span className="shrink-0 tabular-nums text-fg-faint">{new Date(u.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span>
              <span className="shrink-0 font-medium text-fg">{u.bot}</span>
              <span className="shrink-0 text-fg-muted">{KIND_LABEL[u.kind]?.name || u.kind}</span>
              <span className="min-w-0 truncate text-fg-muted" title={u.target}>{u.target}</span>
            </div>
          ))
        )}
      </div>
    </div>
  );
};
