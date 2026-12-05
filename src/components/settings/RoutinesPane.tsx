import React, { useEffect, useRef, useState } from 'react';
import { Check, FlaskConical, FolderOpen, MoreHorizontal, Pencil, Play, Plus, Trash2, X } from 'lucide-react';
import type { BackgroundRunnerStatus, Routine } from '../../types';
import { CloudMascotAvatar } from '../CloudMascotAvatar';
import { EVERY_DAY, WEEKDAYS, describeSchedule, parseClock, parseSchedule, type Schedule } from '../../../shared/schedule.ts';
import { PaneHeader, SelectMenu, SettingRow, Switch, controlClass, groupClass, inputClass } from './ui';

type Mode = 'every15' | 'every30' | 'every60' | 'daily' | 'weekdays' | 'folder' | 'manual' | 'existing';
const MODES: { value: Mode; label: string }[] = [
  { value: 'every15', label: 'Every 15 min' }, { value: 'every30', label: 'Every 30 min' },
  { value: 'every60', label: 'Every hour' }, { value: 'daily', label: 'Daily' },
  { value: 'weekdays', label: 'Weekdays' }, { value: 'folder', label: 'When a folder changes' }, { value: 'manual', label: 'Manual only' },
];

function modeFor(schedule: Schedule): Mode {
  if (schedule.kind === 'every') return schedule.minutes === 15 ? 'every15' : schedule.minutes === 30 ? 'every30' : schedule.minutes === 60 ? 'every60' : 'existing';
  if (schedule.kind === 'weekly') return schedule.days.join(',') === EVERY_DAY.join(',') ? 'daily' : schedule.days.join(',') === WEEKDAYS.join(',') ? 'weekdays' : 'existing';
  return schedule.kind === 'folder' || schedule.kind === 'manual' ? schedule.kind : 'existing';
}

function scheduleFor(mode: Mode, time: string, dir: string, previous: Schedule | null): Schedule | null {
  if (mode === 'existing') return previous;
  if (mode === 'manual') return { kind: 'manual' };
  if (mode === 'folder') return dir.trim() ? { kind: 'folder', dir: dir.trim(), extensions: previous?.kind === 'folder' ? previous.extensions : [] } : null;
  if (mode === 'daily' || mode === 'weekdays') {
    const at = parseClock(time);
    return at ? { kind: 'weekly', days: mode === 'daily' ? EVERY_DAY : WEEKDAYS, at } : null;
  }
  return { kind: 'every', minutes: mode === 'every15' ? 15 : mode === 'every30' ? 30 : 60 };
}

function scheduleLabel(schedule: Schedule) {
  if (schedule.kind === 'every') return schedule.minutes === 60 ? 'Every hour' : `Every ${schedule.minutes} min`;
  return describeSchedule(schedule);
}

function lastRun(routine: Routine) {
  if (!routine.lastRunAt) return 'Never run';
  if (routine.lastStatus === 'running') return 'Running';
  const minutes = Math.max(0, Math.floor((Date.now() - Date.parse(routine.lastRunAt)) / 60_000));
  if (!Number.isFinite(minutes)) return 'Never run';
  return minutes < 1 ? 'Ran just now' : `Ran ${minutes < 60 ? `${minutes}m` : minutes < 1440 ? `${Math.floor(minutes / 60)}h` : `${Math.floor(minutes / 1440)}d`} ago`;
}

function BackgroundRunnerSetting() {
  const [status, setStatus] = useState<BackgroundRunnerStatus | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    let cancelled = false;
    void window.nimbus?.getBackgroundRunner().then((next) => { if (!cancelled) setStatus(next); }).catch(() => {});
    return () => { cancelled = true; };
  }, []);
  if (!status?.supported) return null;
  return <div className={groupClass}>
    <SettingRow label="Keep working when Nimbus is closed" hint={error || status.detail || 'Checks for scheduled work every 5 minutes.'}>
      <Switch label="Keep working when Nimbus is closed" checked={status.installed} disabled={busy} onChange={async (enabled) => {
        setBusy(true); setError('');
        try { setStatus(await window.nimbus!.setBackgroundRunner(enabled)); } catch (err) { setError(err instanceof Error ? err.message : 'Could not update background runner.'); } finally { setBusy(false); }
      }} />
    </SettingRow>
  </div>;
}

function RoutineMenu({ routine, disabled, onAction }: { routine: Routine; disabled: boolean; onAction: (action: 'run' | 'test' | 'edit' | 'delete') => void }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (event: PointerEvent) => { if (!ref.current?.contains(event.target as Node)) setOpen(false); };
    document.addEventListener('pointerdown', close);
    ref.current?.querySelector<HTMLButtonElement>('[role="menuitem"]')?.focus();
    return () => document.removeEventListener('pointerdown', close);
  }, [open]);
  const close = () => { setOpen(false); ref.current?.querySelector('button')?.focus(); };
  return <div ref={ref} className="relative" onKeyDown={(event) => {
    if (event.key === 'Escape' && open) { event.preventDefault(); event.stopPropagation(); close(); }
    if (open && ['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) {
      event.preventDefault();
      const items = [...ref.current!.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')];
      const current = items.indexOf(document.activeElement as HTMLButtonElement);
      const index = event.key === 'Home' ? 0 : event.key === 'End' ? items.length - 1 : (current + (event.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length;
      items[index]?.focus();
    }
  }}>
    <button type="button" disabled={disabled} aria-label={`Options for ${routine.name}`} aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(!open)} className="flex h-8 w-8 items-center justify-center rounded-full text-fg-muted hover:bg-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:opacity-40"><MoreHorizontal aria-hidden size={18} /></button>
    {open && <div role="menu" aria-label={`Actions for ${routine.name}`} className="absolute right-0 top-full z-20 mt-1 min-w-36 rounded-xl border border-hairline bg-surface p-1">
      {([{ action: 'run', label: 'Run now', Icon: Play }, { action: 'test', label: 'Test', Icon: FlaskConical }, { action: 'edit', label: 'Edit', Icon: Pencil }, { action: 'delete', label: 'Delete', Icon: Trash2 }] as const).map(({ action, label, Icon }) =>
        <button key={action} type="button" role="menuitem" onClick={() => { close(); onAction(action); }} className={`flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-xs hover:bg-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent ${action === 'delete' ? 'text-danger-text' : 'text-fg'}`}><Icon aria-hidden size={14} />{label}</button>)}
    </div>}
  </div>;
}

export interface RoutinesPaneProps {
  routines: Routine[];
  name: string;
  prompt: string;
  schedule: Schedule | null;
  onNameChange: (name: string) => void;
  onPromptChange: (prompt: string) => void;
  onScheduleChange: (schedule: Schedule | null) => void;
  onCreateRoutine: (payload: { name: string; prompt: string; schedule: Schedule; enabled: boolean }) => Promise<void>;
  onUpdateRoutine?: (id: string, patch: Partial<Routine>) => Promise<unknown>;
  onToggleRoutine: (id: string, enabled: boolean) => Promise<void>;
  onRunRoutine: (id: string) => Promise<void>;
  onTestRoutine?: (id: string) => Promise<unknown>;
  onRemoveRoutine: (id: string) => void | Promise<unknown>;
}

export function RoutinesPane(props: RoutinesPaneProps) {
  const { routines, name, prompt, schedule, onNameChange, onPromptChange, onScheduleChange } = props;
  const [expanded, setExpanded] = useState(false);
  const [editing, setEditing] = useState<Routine | null>(null);
  const [mode, setMode] = useState<Mode>('every30');
  const [time, setTime] = useState('09:00');
  const [dir, setDir] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [deleting, setDeleting] = useState<Routine | null>(null);
  const folderInput = useRef<HTMLInputElement>(null);
  const nameInput = useRef<HTMLInputElement>(null);
  useEffect(() => { if (expanded) nameInput.current?.focus(); }, [expanded, editing]);
  useEffect(() => { folderInput.current?.setAttribute('webkitdirectory', ''); }, [expanded, mode]);

  const start = (routine: Routine | null = null) => {
    setError(''); setDeleting(null); setEditing(routine); setExpanded(true);
    onNameChange(routine?.name || ''); onPromptChange(routine?.prompt || '');
    const next = routine?.schedule || { kind: 'every' as const, minutes: 30 };
    onScheduleChange(next); setMode(modeFor(next));
    setTime(next.kind === 'weekly' ? next.at : '09:00'); setDir(next.kind === 'folder' ? next.dir : '');
  };
  const perform = async (action: () => Promise<unknown> | unknown) => {
    setBusy(true); setError('');
    try { await action(); } catch (err) { setError(err instanceof Error ? err.message : 'Could not update the routine. Try again.'); } finally { setBusy(false); }
  };
  let reason = !name.trim() ? 'Give the routine a name.' : !prompt.trim() ? 'Tell Nimbus what to do.' : '';
  let validSchedule: Schedule | null = null;
  try { validSchedule = parseSchedule(schedule); } catch (err) { if (!reason) reason = err instanceof Error ? err.message : 'Choose a valid schedule.'; }
  const newButton = <button type="button" disabled={busy} onClick={() => start()} className={`${controlClass} inline-flex items-center gap-1.5 bg-accent text-on-accent hover:bg-accent/90`}><Plus aria-hidden size={14} />New routine</button>;

  return <div className="space-y-5">
    <PaneHeader title="Routines" hint="Nimbus runs these on a schedule, even when you're away.">{newButton}</PaneHeader>
    <BackgroundRunnerSetting />
    {error && <p role="alert" className="text-xs text-danger-text">{error}</p>}
    {deleting && <div role="alertdialog" aria-label="Delete routine" className="space-y-3 rounded-2xl border border-hairline bg-surface p-4">
      <p className="text-sm text-fg">Delete “{deleting.name}”?</p><p className="text-xs text-fg-muted">This removes the routine and its run history.</p>
      <div className="flex justify-end gap-2"><button type="button" disabled={busy} onClick={() => setDeleting(null)} className={controlClass}>Cancel</button><button type="button" disabled={busy} className={`${controlClass} bg-danger-tint text-danger-text`} onClick={() => void perform(async () => { await props.onRemoveRoutine(deleting.id); setDeleting(null); })}>Delete routine</button></div>
    </div>}
    {expanded && <form aria-label={editing ? 'Edit routine' : 'New routine'} className="space-y-4 rounded-2xl border border-hairline bg-surface p-4" onSubmit={(event) => {
      event.preventDefault(); if (reason || busy || !validSchedule) return;
      const next = validSchedule;
      void perform(async () => {
        const payload = { name: name.trim(), prompt: prompt.trim(), schedule: next, enabled: next.kind !== 'manual' && (editing ? editing.enabled : true) };
        if (editing) {
          const update = props.onUpdateRoutine || window.nimbus?.updateRoutine;
          if (!update) throw new Error('Routine editing is unavailable. Reopen Nimbus and try again.');
          await update(editing.id, payload);
        } else await props.onCreateRoutine(payload);
        setExpanded(false); setEditing(null); onNameChange(''); onPromptChange('');
      });
    }}>
      <h3 className="text-sm font-semibold text-fg">{editing ? 'Edit routine' : 'New routine'}</h3>
      <label className="block space-y-1.5 text-xs font-medium text-fg"><span>Name</span><input ref={nameInput} value={name} disabled={busy} onChange={(event) => onNameChange(event.target.value)} placeholder="Morning check" className={inputClass} /></label>
      <label className="block space-y-1.5 text-xs font-medium text-fg"><span>What should Nimbus do?</span><textarea rows={3} value={prompt} disabled={busy} onChange={(event) => onPromptChange(event.target.value)} className={`${inputClass} resize-y`} /></label>
      <div className="block space-y-1.5 text-xs font-medium text-fg">
        <span>When</span>
        <SelectMenu<Mode>
          label="When"
          value={mode}
          disabled={busy}
          align="start"
          className="w-full"
          options={[
            ...MODES,
            ...(editing && modeFor(editing.schedule) === 'existing'
              ? [{ value: 'existing' as Mode, label: `Keep current: ${describeSchedule(editing.schedule)}` }]
              : []),
          ]}
          onChange={(next) => {
            setMode(next);
            onScheduleChange(scheduleFor(next, time, dir, next === 'existing' ? editing?.schedule || null : schedule));
          }}
        />
      </div>
      {(mode === 'daily' || mode === 'weekdays') && <label className="block space-y-1.5 text-xs font-medium text-fg"><span>Run time</span><input type="time" required value={time} disabled={busy} className={inputClass} onInput={(event) => { setTime(event.currentTarget.value); onScheduleChange(scheduleFor(mode, event.currentTarget.value, dir, schedule)); }} /></label>}
      {mode === 'folder' && <div className="space-y-2">
        <label className="block space-y-1.5 text-xs font-medium text-fg"><span>Folder path</span><input value={dir} disabled={busy} placeholder="~/Downloads" className={inputClass} onChange={(event) => { setDir(event.target.value); onScheduleChange(scheduleFor(mode, time, event.target.value, schedule)); }} /></label>
        <input ref={folderInput} type="file" multiple hidden onChange={(event) => {
          const file = event.target.files?.[0]; if (!file) return;
          const full = window.nimbus?.pathForFile(file)?.replace(/\\/g, '/');
          const relative = file.webkitRelativePath;
          if (!full || !relative || !full.endsWith(relative)) { setError('Paste the full folder path to watch this folder.'); return; }
          const folder = full.slice(0, -relative.length) + relative.split('/')[0];
          setDir(folder); onScheduleChange(scheduleFor('folder', time, folder, schedule)); setError(''); event.target.value = '';
        }} />
        <button type="button" disabled={busy} onClick={() => folderInput.current?.click()} className={`${controlClass} inline-flex items-center gap-1.5 border border-hairline text-fg`}><FolderOpen aria-hidden size={14} />Choose folder</button>
        <p className="text-xs text-fg-muted">Runs when a new file arrives, in this folder only. You can also paste a folder path.</p>
      </div>}
      <div className="flex justify-end gap-2"><button type="button" disabled={busy} onClick={() => { setExpanded(false); setEditing(null); setError(''); }} className={`${controlClass} text-fg-muted`}>Cancel</button><span title={reason || undefined} tabIndex={reason ? 0 : undefined}><button type="submit" disabled={busy || !!reason} className={`${controlClass} bg-accent text-on-accent hover:bg-accent/90`}>{busy ? 'Saving…' : 'Save'}</button></span></div>
    </form>}
    {routines.length > 0 ? <div className={groupClass}>{routines.map((routine) => <SettingRow key={routine.id} label={routine.name} title={routine.prompt}
      hint={<span className="flex flex-wrap items-center gap-1">{scheduleLabel(routine.schedule)} · {lastRun(routine)}{routine.lastStatus === 'failed' ? <X aria-label="Last run failed" size={12} className="text-danger-text" /> : routine.lastStatus === 'succeeded' || routine.lastStatus === 'quiet' ? <Check aria-label="Last run succeeded" size={12} className="text-success-text" /> : null}{routine.pausedReason && <span className="text-warning-text" title={routine.pausedReason}> · Paused</span>}</span>}>
      <Switch label={`Enable ${routine.name}`} checked={routine.enabled && !routine.pausedReason} disabled={busy || routine.schedule.kind === 'manual'} onChange={(enabled) => void perform(() => props.onToggleRoutine(routine.id, enabled))} />
      <RoutineMenu routine={routine} disabled={busy} onAction={(action) => {
        if (action === 'edit') start(routine);
        else if (action === 'delete') { setDeleting(routine); setExpanded(false); }
        else void perform(() => {
          if (action === 'run') return props.onRunRoutine(routine.id);
          const test = props.onTestRoutine || window.nimbus?.testRoutine;
          if (!test) throw new Error('Routine testing is unavailable. Reopen Nimbus and try again.');
          return test(routine.id);
        });
      }} />
    </SettingRow>)}</div> : !expanded && <div className="flex flex-col items-center gap-3 py-10 text-center">
      <CloudMascotAvatar mood="idle" size={48} /><div><h3 className="text-sm font-medium text-fg">No routines yet</h3><p className="mt-1 text-xs text-fg-muted">Have Nimbus check, sweep or summarize on a schedule.</p></div>{newButton}
    </div>}
  </div>;
}
