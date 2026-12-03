import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Trash2, Repeat, Sparkles } from 'lucide-react';
import type { BotSkill } from '../types';

interface Props {
  /** Thread the bot just did the work in: the one whose corrections become the skill. */
  activeThreadId?: string;
  projectId?: string;
}

/**
 * Trust ladder: do a task with the bot, correct it, save it as a skill, then make it a routine.
 * Skills live in Antigravity's skills folder, so every Antigravity conversation can use them.
 */
export function SkillsPanel({ activeThreadId, projectId }: Props) {
  const [skills, setSkills] = useState<BotSkill[]>([]);
  const [loading, setLoading] = useState(true);
  const [hint, setHint] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [promoting, setPromoting] = useState<string | null>(null);
  const [schedule, setSchedule] = useState<string>('daily');
  const [dailyAt, setDailyAt] = useState('08:30');
  const hintInputRef = useRef<HTMLInputElement>(null);

  const refresh = useCallback(async () => {
    try {
      setSkills((await window.nimbus?.listSkills()) || []);
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => {
    refresh();
  }, [refresh]);

  const capture = async () => {
    if (!activeThreadId || !window.nimbus) return;
    setBusy(true);
    setMessage(null);
    try {
      const res = await window.nimbus.captureSkill(activeThreadId, hint.trim() || undefined);
      setMessage(res.ok && res.skill ? { ok: true, text: `Saved ${res.skill.name}` } : { ok: false, text: res.error || 'Could not save the skill.' });
      if (res.ok) setHint('');
      await refresh();
    } finally {
      setBusy(false);
    }
  };

  const promote = async (name: string) => {
    if (!window.nimbus) return;
    const intervalMinutes = schedule === 'hourly' ? 60 : schedule === 'manual' || schedule === 'daily' ? 0 : Number(schedule);
    await window.nimbus.promoteSkill({ name, projectId, intervalMinutes, dailyAt: schedule === 'daily' ? dailyAt : '' });
    setPromoting(null);
    setMessage({ ok: true, text: `Routine created from ${name}` });
  };

  return (
    <div className="space-y-2.5 rounded-2xl border border-hairline bg-surface p-3.5">
      <div className="text-[10.5px] font-semibold uppercase tracking-wider text-fg-faint">Skills ({skills.length})</div>

      <div className="space-y-1.5">
        {skills.map((s) => (
          <div key={s.name} className="space-y-1 rounded-xl border border-hairline bg-raised p-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="truncate text-xs font-semibold text-fg">{s.name.replace(/^nimbus-/, '')}</span>
              <div className="flex shrink-0 items-center gap-1">
                <button
                  type="button"
                  onClick={() => setPromoting(promoting === s.name ? null : s.name)}
                  title="Make it a routine"
                  className="rounded-full p-1 text-fg-muted hover:bg-hover hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-tint transition cursor-pointer"
                >
                  <Repeat className="h-3 w-3" />
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    await window.nimbus?.removeSkill(s.name);
                    refresh();
                  }}
                  title="Delete skill"
                  className="rounded-full p-1 text-fg-faint hover:bg-danger-tint hover:text-danger-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-tint transition cursor-pointer"
                >
                  <Trash2 className="h-3 w-3" />
                </button>
              </div>
            </div>
            <div className="line-clamp-2 text-[11px] leading-snug text-fg-muted">{s.description}</div>
            {promoting === s.name && (
              <div className="space-y-2 pt-2 border-t border-hairline">
                <div className="flex flex-wrap items-center gap-1.5">
                  <select
                    value={schedule}
                    onChange={(e) => setSchedule(e.target.value)}
                    aria-label="Routine schedule"
                    className="flex-1 min-w-[116px] rounded-full border border-hairline bg-input px-3 py-1 text-[11px] text-fg transition hover:border-fg-faint/60 focus:outline-none focus:border-accent focus:ring-2 focus:ring-accent-tint cursor-pointer"
                  >
                    <option value="daily">Daily at…</option>
                    <option value="hourly">Every hour</option>
                    <option value="manual">Manual only</option>
                  </select>
                  {schedule === 'daily' && (
                    <input
                      type="time"
                      value={dailyAt}
                      onChange={(e) => setDailyAt(e.target.value)}
                      aria-label="Daily run time"
                      className="rounded-full border border-hairline bg-input px-2.5 py-1 text-[11px] text-fg transition hover:border-fg-faint/60 focus:outline-none focus:border-accent focus:ring-2 focus:ring-accent-tint cursor-pointer"
                    />
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => promote(s.name)}
                  className="w-full rounded-full bg-accent px-3 py-1.5 text-[11px] font-semibold text-on-accent transition hover:opacity-90 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-tint cursor-pointer"
                >
                  Create routine
                </button>
              </div>
            )}
          </div>
        ))}
        {loading && (
          <div className="space-y-2" aria-busy="true" aria-label="Loading skills">
            {[0, 1].map((i) => (
              <div key={i} className="rounded-xl border border-hairline bg-raised p-2.5 space-y-2">
                <div className="h-3 w-2/5 rounded-full nimbus-skeleton" />
                <div className="h-2.5 w-4/5 rounded-full nimbus-skeleton" />
              </div>
            ))}
          </div>
        )}
        {!loading && skills.length === 0 && (
          <div className="flex flex-col items-center gap-2 rounded-2xl border border-dashed border-hairline bg-raised px-3 py-4 text-center">
            <span className="flex h-8 w-8 items-center justify-center rounded-full bg-accent-tint text-accent-text">
              <Sparkles className="h-4 w-4" />
            </span>
            <p className="text-[11.5px] leading-snug text-fg-muted">
              No saved skills yet. Turn any chat into a reusable workflow.
            </p>
            <button
              type="button"
              onClick={() => (activeThreadId ? capture() : hintInputRef.current?.focus())}
              disabled={busy}
              className="rounded-full border border-hairline bg-surface px-3 py-1 text-[11px] font-semibold text-fg transition hover:bg-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-tint cursor-pointer disabled:opacity-40"
            >
              {activeThreadId ? 'Save current chat' : 'Add a note below'}
            </button>
          </div>
        )}
      </div>

      <div className="space-y-1.5 border-t border-hairline pt-2">
        <input
          ref={hintInputRef}
          value={hint}
          onChange={(e) => setHint(e.target.value)}
          placeholder="What is this workflow for? (optional)"
          className="w-full rounded-xl border-[0.8px] border-hairline bg-input px-2.5 py-1.5 text-xs text-fg focus:outline-none focus:border-accent focus:ring-2 focus:ring-accent-tint"
        />
        <button
          type="button"
          disabled={!activeThreadId || busy}
          onClick={capture}
          className="w-full rounded-full bg-accent py-1 text-xs font-semibold text-on-accent hover:opacity-90 disabled:opacity-40"
        >
          {busy ? 'Writing skill…' : 'Save this thread as a skill'}
        </button>
        {message && <p className={`text-[11px] ${message.ok ? 'text-success-text' : 'text-danger-text'}`}>{message.text}</p>}
      </div>
    </div>
  );
}
