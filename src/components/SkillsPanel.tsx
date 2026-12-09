import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Trash2, Repeat, Sparkles, Circle, Square, MonitorPlay, Pencil, AlertTriangle } from 'lucide-react';
import type { BotSkill } from '../types';
import type { Schedule } from '../../shared/schedule.ts';
import { SchedulePicker } from './SchedulePicker';

interface Props {
  /** Thread the bot just did the work in: the one whose corrections become the skill. */
  activeThreadId?: string;
  projectId?: string;
  onTeachTask?: () => void;
  onEditSkill?: (skill: BotSkill) => void;
  skillsVersion?: number;
}

/**
 * Trust ladder: do a task with the bot, correct it, save it as a skill, then make it a routine.
 * Skills live in Antigravity's skills folder, so every Antigravity conversation can use them.
 */
export function SkillsPanel({ activeThreadId, projectId, onTeachTask, onEditSkill, skillsVersion = 0 }: Props) {
  const [skills, setSkills] = useState<BotSkill[]>([]);
  const [loading, setLoading] = useState(true);
  const [hint, setHint] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [promoting, setPromoting] = useState<string | null>(null);
  const [schedule, setSchedule] = useState<Schedule | null>(null);
  const [rec, setRec] = useState<{ active: boolean; stepCount: number }>({ active: false, stepCount: 0 });
  const hintInputRef = useRef<HTMLInputElement>(null);

  const refresh = useCallback(async () => {
    try {
      const [list, status] = await Promise.all([
        window.nimbus?.listSkillsDetailed ? window.nimbus.listSkillsDetailed() : window.nimbus?.listSkills(),
        window.nimbus?.getRecorderStatus?.().catch(() => null),
      ]);
      setSkills(list || []);
      if (status) setRec({ active: status.active, stepCount: status.stepCount });
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => {
    refresh();
  }, [refresh, skillsVersion]);

  useEffect(() => {
    if (!rec.active) return;
    const id = setInterval(() => {
      window.nimbus?.getRecorderStatus?.().then((s) => s && setRec({ active: s.active, stepCount: s.stepCount })).catch(() => {});
    }, 2000);
    return () => clearInterval(id);
  }, [rec.active]);

  const toggleRecording = async () => {
    if (!window.nimbus) return;
    setMessage(null);
    if (!rec.active) {
      const s = await window.nimbus.startRecording?.(hint.trim() || undefined);
      if (s) setRec({ active: s.active, stepCount: s.stepCount });
      setMessage({ ok: true, text: 'Recording steps—run your workflow, then click Stop & save.' });
      return;
    }
    if (rec.stepCount === 0) {
      await window.nimbus.cancelRecording?.();
      setRec({ active: false, stepCount: 0 });
      setMessage({ ok: true, text: 'Recording cancelled (no steps recorded).' });
      return;
    }
    setBusy(true);
    try {
      const res = await window.nimbus.stopRecording?.({ title: hint.trim() || undefined, save: true });
      if (res?.ok && res.skill) {
        setRec({ active: false, stepCount: 0 });
        setHint('');
        setMessage({ ok: true, text: `Saved /${res.skill.name.replace(/^nimbus-/, '')}` });
        await refresh();
      } else {
        setMessage({ ok: false, text: res?.error || 'Could not save recorded workflow.' });
      }
    } finally {
      setBusy(false);
    }
  };

  const cancelRec = async () => {
    await window.nimbus?.cancelRecording?.();
    setRec({ active: false, stepCount: 0 });
    setMessage({ ok: true, text: 'Recording cancelled.' });
  };

  const draftFromSteps = async () => {
    if (!activeThreadId || !window.nimbus?.draftSkillFromThread) return;
    setBusy(true);
    setMessage(null);
    try {
      const res = await window.nimbus.draftSkillFromThread(activeThreadId, { title: hint.trim() || undefined, save: true });
      if (res?.ok && res.skill) {
        setHint('');
        setMessage({ ok: true, text: `Drafted /${res.skill.name.replace(/^nimbus-/, '')} from thread steps` });
        await refresh();
      } else {
        setMessage({ ok: false, text: res?.error || 'No tool steps found in this thread yet.' });
      }
    } finally {
      setBusy(false);
    }
  };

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
    if (!window.nimbus || !schedule) return;
    setBusy(true);
    try {
      await window.nimbus.promoteSkill({ name, projectId, schedule });
      setPromoting(null);
      setMessage({ ok: true, text: 'Routine saved. Open Routines to test it before turning on the schedule.' });
    } catch (error) {
      setMessage({ ok: false, text: error instanceof Error ? error.message : 'Could not save the routine.' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-2.5 rounded-2xl border border-hairline bg-surface p-3.5">
      <div className="text-[10.5px] font-semibold uppercase tracking-wider text-fg-faint">Skills ({skills.length})</div>

      <div className="space-y-1.5">
        {skills.map((s) => (
          <div key={s.name} className="space-y-1 rounded-xl border border-hairline bg-raised p-2.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex min-w-0 items-center gap-1.5">
                <span className="truncate font-mono text-xs font-semibold text-fg">/{s.name.replace(/^nimbus-/, '')}</span>
                {typeof s.versionCount === 'number' && s.versionCount > 0 && (
                  <span className="shrink-0 rounded-full bg-surface px-1.5 py-0.5 text-[9.5px] font-medium text-fg-muted">
                    v{s.versionCount}
                  </span>
                )}
                {typeof s.failureCount === 'number' && s.failureCount > 0 && (
                  <span
                    title={`${s.failureCount} run${s.failureCount === 1 ? '' : 's'} had issues`}
                    className="inline-flex shrink-0 items-center gap-0.5 rounded-full bg-warning-tint px-1.5 py-0.5 text-[9.5px] font-medium text-warning-text"
                  >
                    <AlertTriangle className="h-2.5 w-2.5" />
                    {s.failureCount}
                  </span>
                )}
              </div>
              <div className="flex shrink-0 items-center gap-1">
                {onEditSkill && (
                  <button
                    type="button"
                    onClick={() => onEditSkill(s)}
                    title="Review, edit, or restore version"
                    className="rounded-full p-1 text-fg-muted hover:bg-hover hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-tint transition cursor-pointer"
                  >
                    <Pencil className="h-3 w-3" />
                  </button>
                )}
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
                <SchedulePicker allowReminders={false} onChange={setSchedule} />
                <button
                  type="button"
                  disabled={!schedule}
                  onClick={() => promote(s.name)}
                  className="w-full rounded-full bg-accent px-3 py-1.5 text-[11px] font-semibold text-on-accent transition hover:opacity-90 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-tint disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed"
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
          className="w-full rounded-full bg-accent py-1 text-xs font-semibold text-on-accent hover:opacity-90 disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed"
        >
          {busy ? 'Writing skill…' : 'Save this thread as a skill'}
        </button>
        <div className="flex gap-1.5">
          <button
            type="button"
            disabled={busy}
            onClick={toggleRecording}
            className={`flex flex-1 items-center justify-center gap-1 rounded-full border py-1 text-[11px] font-medium transition cursor-pointer disabled:opacity-40 ${
              rec.active
                ? 'border-danger-text/40 bg-danger-tint text-danger-text'
                : 'border-hairline bg-raised text-fg hover:bg-hover'
            }`}
          >
            {rec.active ? <Square className="h-2.5 w-2.5 fill-current" /> : <Circle className="h-2.5 w-2.5 fill-current text-danger-text" />}
            {rec.active ? (rec.stepCount > 0 ? `Stop & save (${rec.stepCount})` : 'Cancel recording') : 'Record steps'}
          </button>
          {rec.active && rec.stepCount > 0 ? (
            <button
              type="button"
              disabled={busy}
              onClick={cancelRec}
              className="rounded-full border border-hairline bg-raised px-2.5 py-1 text-[11px] font-medium text-fg-muted hover:bg-hover hover:text-fg disabled:opacity-40 cursor-pointer"
            >
              Cancel
            </button>
          ) : (
            <button
              type="button"
              disabled={!activeThreadId || busy}
              onClick={draftFromSteps}
              title="Turn this thread's tool steps directly into a SKILL.md"
              className="flex-1 rounded-full border border-hairline bg-raised py-1 text-[11px] font-medium text-fg hover:bg-hover disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed"
            >
              Draft from steps
            </button>
          )}
        </div>
        {onTeachTask && (
          <button
            type="button"
            disabled={busy}
            onClick={onTeachTask}
            className="flex w-full items-center justify-center gap-1.5 rounded-full border border-hairline bg-raised py-1 text-[11px] font-medium text-fg hover:bg-hover disabled:opacity-40 cursor-pointer"
          >
            <MonitorPlay className="h-3 w-3 text-accent-text" />
            Teach a task by showing me
          </button>
        )}
        {message && <p className={`text-[11px] ${message.ok ? 'text-success-text' : 'text-danger-text'}`}>{message.text}</p>}
      </div>
    </div>
  );
}
