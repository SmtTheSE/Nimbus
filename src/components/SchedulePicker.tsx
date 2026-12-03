import React, { useEffect, useState } from 'react';
import { EVERY_DAY, MANUAL, WEEKDAYS, parseClock, type Schedule, type Weekday } from '../../shared/schedule.ts';

type Mode = 'manual' | 'every15' | 'every30' | 'every60' | 'daily' | 'weekdays' | 'weekly' | 'folder';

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
}

/** The schedule a draft describes, or null while it is incomplete (no time, no folder). */
function toSchedule(d: Draft): Schedule | null {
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
  }
}

const field = 'rounded-lg border border-hairline bg-raised px-1.5 py-1 text-[11px] text-fg-muted';

/** Picks when a routine runs. Reports null while the choice is incomplete. */
export function SchedulePicker({ initialMode = 'daily', onChange }: { initialMode?: Mode; onChange: (s: Schedule | null) => void }) {
  const [d, setD] = useState<Draft>({ mode: initialMode, at: '08:00', day: 5, dir: '~/Downloads', extensions: 'pdf' });
  useEffect(() => onChange(toSchedule(d)), [d, onChange]);
  const set = (patch: Partial<Draft>) => setD((prev) => ({ ...prev, ...patch }));
  const timed = d.mode === 'daily' || d.mode === 'weekdays' || d.mode === 'weekly';

  return (
    <div className="flex flex-wrap items-center gap-1.5">
      <select value={d.mode} onChange={(e) => set({ mode: e.target.value as Mode })} className={field}>
        <option value="manual">Manual only</option>
        <option value="every15">Every 15m</option>
        <option value="every30">Every 30m</option>
        <option value="every60">Every hour</option>
        <option value="daily">Daily at…</option>
        <option value="weekdays">Weekdays at…</option>
        <option value="weekly">Every week on…</option>
        <option value="folder">When a file lands in…</option>
      </select>
      {d.mode === 'weekly' && (
        <select value={d.day} onChange={(e) => set({ day: Number(e.target.value) as Weekday })} className={field}>
          {DAYS.map((x) => (
            <option key={x.value} value={x.value}>
              {x.label}
            </option>
          ))}
        </select>
      )}
      {timed && <input type="time" value={d.at} onChange={(e) => set({ at: e.target.value })} className={field} />}
      {d.mode === 'folder' && (
        <>
          <input value={d.dir} onChange={(e) => set({ dir: e.target.value })} placeholder="~/Downloads" className={`${field} min-w-0 flex-1`} />
          <input value={d.extensions} onChange={(e) => set({ extensions: e.target.value })} placeholder="pdf, png (blank = any)" title="File types, blank for any file" className={`${field} w-20`} />
        </>
      )}
    </div>
  );
}
