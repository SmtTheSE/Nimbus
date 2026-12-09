import { DetailRow, Switch as RowSwitch } from './settings/ui';
import React, { useCallback, useEffect, useState } from 'react';
import { Clock, Play, Trash2, FlaskConical, ChevronDown, ChevronRight, Copy, Check, Eye, EyeOff, X, Pencil, Pause, RefreshCw } from 'lucide-react';
import type { Routine, RoutineRun, RoutineRunStatus } from '../types';
import { isOpenRoutineRun, ROUTINE_STATUS_LABELS, routineNeedsAttention } from '../../shared/routine-run.ts';
import { describeSchedule, type Schedule } from '../../shared/schedule.ts';
import { useModalRef } from './Modals';
import { SchedulePicker } from './SchedulePicker';

const when = (iso: string | null) => {
  if (!iso) return '';
  const d = new Date(iso);
  const sameDay = d.toDateString() === new Date().toDateString();
  return sameDay ? d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : d.toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
};

export function RoutineStatusBadge({ status }: { status: RoutineRunStatus | string | null }) {
  const label = ROUTINE_STATUS_LABELS[status as RoutineRunStatus];
  if (!label) return null;
  const tone = status === 'succeeded' ? 'bg-success-tint text-success-text'
    : routineNeedsAttention(status) ? 'bg-warning-tint text-warning-text'
      : isOpenRoutineRun(status) ? 'bg-accent-tint text-accent-text' : 'bg-subtle text-fg-muted';
  return <span className={`rounded-full px-1.5 py-0.5 text-[10px] font-medium ${tone}`}>{label}</span>;
}

function RunRow({ run }: { run: RoutineRun }) {
  return (
    <div className="flex flex-col gap-0.5 border-t border-hairline pt-1 first:border-t-0 first:pt-0">
      <div className="flex items-center gap-1.5 text-[10.5px] text-fg-muted">
        <RoutineStatusBadge status={run.status} />
        <span>{when(run.startedAt)}</span>
        {run.source === 'test' && <span className="text-fg-faint">· test</span>}
        {run.tokens > 0 && <span className="text-fg-faint">· {run.tokens.toLocaleString()} tokens</span>}
      </div>
      {run.reason && <div className="text-[10.5px] leading-snug text-fg-muted">{run.reason}</div>}
    </div>
  );
}

const isOn = (r: Routine) => r.enabled && !r.pausedReason;
const needsLook = (r: Routine) => Boolean(r.pausedReason) || routineNeedsAttention(r.lastStatus);

function statusWord(r: Routine): string {
  if (isOpenRoutineRun(r.lastStatus)) return ROUTINE_STATUS_LABELS[r.lastStatus as RoutineRunStatus];
  if (r.skillTestRequired) return 'Test required';
  if (r.pausedReason) return 'Paused';
  if (r.schedule.kind === 'once' && !r.enabled && r.lastStatus) return ROUTINE_STATUS_LABELS[r.lastStatus as RoutineRunStatus] ?? 'Off';
  return r.enabled ? 'Active' : 'Paused';
}

/** A pill switch in the TK style, the same as the other switches in Nimbus. */
function Switch({ on, label, onChange }: { on: boolean; label: string; onChange: (next: boolean) => void }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={label}
      onClick={(e) => {
        e.stopPropagation();
        onChange(!on);
      }}
      className={`relative h-5 w-8 shrink-0 rounded-full transition cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent ${on ? 'bg-fg' : 'bg-subtle border border-hairline'}`}
    >
      <span className={`absolute top-0.5 h-4 w-4 rounded-full bg-canvas shadow transition-all ${on ? 'left-[14px]' : 'left-0.5'}`} />
    </button>
  );
}

function useCopied(): [string, (key: string, text: string) => void] {
  const [copied, setCopied] = useState('');
  const copy = useCallback((key: string, text: string) => {
    void navigator.clipboard?.writeText(text).then(() => { setCopied(key); window.setTimeout(() => setCopied(c => c === key ? '' : c), 1600); }).catch(() => setCopied(''));
  }, []);
  return [copied, copy];
}

const iconBtn =
  'shrink-0 rounded-full p-1.5 text-fg-muted transition hover:bg-hover hover:text-fg cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent';

/** One labelled value on a line, with copy and (for secrets) show/hide. */
function Field({ label, value, secret, copied, onCopy }: { label: string; value: string; secret?: boolean; copied: boolean; onCopy: () => void }) {
  const [shown, setShown] = useState(!secret);
  const masked = secret && !shown;
  return (
    <div className="space-y-1">
      <div className="text-[11.5px] font-medium text-fg-muted">{label}</div>
      <div className="flex items-center gap-1 rounded-xl border-[0.8px] border-hairline bg-subtle py-1 pl-3 pr-1">
        <span className={`min-w-0 flex-1 truncate font-mono text-[11.5px] text-fg ${masked ? 'tracking-widest' : ''}`} title={masked ? undefined : value}>
          {masked ? '•'.repeat(24) : value}
        </span>
        {secret && (
          <button type="button" aria-label={shown ? `Hide ${label}` : `Show ${label}`} onClick={() => setShown(!shown)} className={iconBtn}>
            {shown ? <EyeOff size={13} aria-hidden /> : <Eye size={13} aria-hidden />}
          </button>
        )}
        <button type="button" aria-label={`Copy ${label}`} onClick={onCopy} className={iconBtn}>
          {copied ? <Check size={13} className="text-success-text" aria-hidden /> : <Copy size={13} aria-hidden />}
        </button>
      </div>
    </div>
  );
}

function newKey(): string {
  const bytes = new Uint8Array(24);
  crypto.getRandomValues(bytes);
  return `whk_${Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')}`;
}

interface DialogProps {
  routine: Routine | null;
  initialEditing?: boolean;
  baseUrl?: string | null;
  onClose: () => void;
  onRun: (id: string) => void;
  onTest: (id: string, sample?: string) => Promise<unknown> | void;
  onToggle: (id: string, enabled: boolean) => void;
  onRemove: (id: string) => void;
  onUpdate: (id: string, patch: Partial<Pick<Routine, 'name' | 'prompt' | 'schedule'>>) => Promise<void> | void;
}

/** Everything about one routine: when it runs, what it does, how a webhook reaches it, and its runs. */
export function RoutineDetailDialog({ routine: r, initialEditing = false, baseUrl, onClose, onRun, onTest, onToggle, onRemove, onUpdate }: DialogProps) {
  const { ref, handleCancel, handleKeyDown, handleBackdropClick } = useModalRef(Boolean(r), onClose);
  const [copied, copy] = useCopied();
  const [showAll, setShowAll] = useState(false);
  const [showRuns, setShowRuns] = useState(false);
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState('');
  const [prompt, setPrompt] = useState('');
  const [changeSchedule, setChangeSchedule] = useState(false);
  const [schedule, setSchedule] = useState<Schedule | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [sample, setSample] = useState('');
  const [startingTest, setStartingTest] = useState(false);

  const [resolvedBaseUrl, setResolvedBaseUrl] = useState<string | null>(null);
  useEffect(() => { if (!r || baseUrl) return; let live = true; window.nimbus?.getBootstrap().then(data => { if (live) setResolvedBaseUrl(data.gateway?.baseUrl || null); }).catch(() => {}); return () => { live = false; }; }, [r?.id, baseUrl]);
  const id = r?.id;
  useEffect(() => {
    setShowAll(false);
    setShowRuns(false);
    setEditing(initialEditing);
    if (initialEditing && r) { setName(r.name); setPrompt(r.prompt); }
    setChangeSchedule(false);
    setError('');
    setSample('');
  }, [id, initialEditing]);

  const startEdit = () => {
    if (!r) return;
    setName(r.name);
    setPrompt(r.prompt);
    setChangeSchedule(false);
    setSchedule(null);
    setError('');
    setEditing(true);
  };

  const save = async () => {
    if (!r || !name.trim() || ((!r.skill || r.pinnedSkill) && !prompt.trim())) return;
    setSaving(true);
    setError('');
    try {
      const patch: Partial<Pick<Routine, 'name' | 'prompt' | 'schedule'>> = { name: name.trim() };
      if (!r.skill || r.pinnedSkill) patch.prompt = prompt.trim();
      if (changeSchedule && schedule) patch.schedule = schedule;
      await onUpdate(r.id, patch);
      setEditing(false);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setSaving(false);
    }
  };

  const webhook = r?.schedule.kind === 'webhook' ? r.schedule : null;
  const postUrl = r && webhook ? `${(baseUrl || resolvedBaseUrl || 'http://127.0.0.1:<port>').replace(/\/$/, '')}/api/webhooks/${r.id}` : '';
  const key = webhook?.secret || '';
  const instructions = r?.pinnedSkill ? r.prompt : r?.skill ? `Runs the skill "${r.skill}".` : r?.prompt || '';
  const long = instructions.length > 90 || instructions.includes('\n');
  const history = r?.history || [];
  const runBusy = isOpenRoutineRun(history[0]?.status);
  const test = async () => {
    if (!r) return;
    setError('');
    setStartingTest(true);
    setShowRuns(true);
    try {
      const result = await onTest(r.id, sample.trim()) as { ok?: boolean; error?: string } | undefined;
      if (result?.ok === false) setError(result.error || 'The test could not finish. Open the run for details.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not start the test.');
    } finally {
      setStartingTest(false);
    }
  };

  return (
    <dialog
      ref={ref}
      aria-label={r ? `Routine ${r.name}` : 'Routine'}
      onCancel={handleCancel}
      onKeyDown={handleKeyDown}
      onClick={handleBackdropClick}
      className="nimbus-dialog overflow-hidden"
      style={{ maxWidth: 420, width: '92vw' }}
    >
      {r && (
        <div className="max-h-[86vh] overflow-y-auto p-4 text-fg">
          <div className="flex items-start gap-2.5">
            <span className="relative mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-subtle text-fg-muted">
              <Clock size={15} aria-hidden />
            </span>
            <div className="min-w-0 flex-1">
              <div className="truncate text-[14px] font-semibold">{r.name}</div>
              <div className="mt-0.5 flex items-center gap-1.5 text-[11.5px] text-fg-muted">
                <span className={`h-1.5 w-1.5 rounded-full ${needsLook(r) ? 'bg-warning' : isOn(r) ? 'bg-success' : 'bg-fg-faint'}`} aria-hidden />
                <span>{statusWord(r)}</span>
                <span className="text-fg-faint">· {r.runCount} {r.runCount === 1 ? 'run' : 'runs'}</span>
                {r.lastRunAt && <span className="text-fg-faint">· last {when(r.lastRunAt)}</span>}
              </div>
            </div>
            <button type="button" aria-label="Close" onClick={onClose} className="-mr-1 rounded-full p-1 text-fg-muted transition hover:bg-hover hover:text-fg cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent">
              <X size={15} aria-hidden />
            </button>
          </div>

          {r.pausedReason && (
            <div className="mt-3 rounded-xl bg-warning-tint px-3 py-2 text-[12px] leading-snug text-warning-text">{r.pausedReason}</div>
          )}
          {error && !editing && <p role="alert" className="mt-3 text-xs text-danger-text">{error}</p>}

          {editing ? (
            <div className="mt-4 space-y-2.5">
              <label className="block space-y-1">
                <span className="text-[11.5px] font-medium text-fg-muted">Name</span>
                <input
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="w-full rounded-xl border border-hairline bg-input px-3 py-2 text-[12.5px] text-fg focus:outline-none focus:border-accent focus:ring-2 focus:ring-accent-tint"
                />
              </label>
              {(!r.skill || r.pinnedSkill) && (
                <label className="block space-y-1">
                  <span className="text-[11.5px] font-medium text-fg-muted">Instructions</span>
                  <textarea
                    value={prompt}
                    onChange={(e) => setPrompt(e.target.value)}
                    rows={4}
                    className="w-full resize-y rounded-xl border border-hairline bg-input px-3 py-2 text-[12.5px] leading-snug text-fg focus:outline-none focus:border-accent focus:ring-2 focus:ring-accent-tint"
                  />
                </label>
              )}
              <div className="space-y-1.5">
                <button
                  type="button"
                  aria-expanded={changeSchedule}
                  onClick={() => setChangeSchedule(!changeSchedule)}
                  className="inline-flex items-center gap-1 text-[11.5px] font-medium text-fg-muted hover:text-fg cursor-pointer"
                >
                  {changeSchedule ? <ChevronDown size={13} aria-hidden /> : <ChevronRight size={13} aria-hidden />}
                  {changeSchedule ? 'Keep the current schedule' : `Change when it runs (now: ${describeSchedule(r.schedule)})`}
                </button>
                {changeSchedule && <SchedulePicker initialMode="daily" allowReminders={!r.pinnedSkill} onChange={setSchedule} />}
              </div>
              {error && <div className="rounded-xl bg-danger-tint px-3 py-2 text-[12px] text-danger-text">{error}</div>}
              <div className="flex justify-end gap-2 pt-1">
                <button type="button" onClick={() => setEditing(false)} className="rounded-full px-3.5 py-1.5 text-[12px] font-medium text-fg-muted hover:bg-hover hover:text-fg cursor-pointer">
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={saving || !name.trim() || ((!r.skill || Boolean(r.pinnedSkill)) && !prompt.trim()) || (changeSchedule && !schedule)}
                  onClick={() => void save()}
                  className="rounded-full bg-fg px-3.5 py-1.5 text-[12px] font-semibold text-canvas transition hover:opacity-90 disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed"
                >
                  {saving ? 'Saving…' : 'Save'}
                </button>
              </div>
            </div>
          ) : (
            <div className="mt-4 space-y-3.5">
              <div className="space-y-1">
                <div className="text-[11.5px] font-medium text-fg-muted">Runs</div>
                <div className="text-[12.5px]">{describeSchedule(r.schedule)}</div>
              </div>

              <div className="space-y-1">
                <div className="text-[11.5px] font-medium text-fg-muted">Instructions</div>
                <button
                  type="button"
                  disabled={!long}
                  aria-expanded={long ? showAll : undefined}
                  onClick={() => setShowAll(!showAll)}
                  className="flex w-full items-start gap-2 rounded-xl bg-subtle px-3 py-2 text-left enabled:cursor-pointer"
                >
                  <span className={`min-w-0 flex-1 whitespace-pre-wrap text-[12.5px] leading-snug ${showAll ? '' : 'line-clamp-1'}`}>{instructions}</span>
                  {long && <ChevronDown size={14} className={`mt-0.5 shrink-0 text-fg-faint transition-transform ${showAll ? 'rotate-180' : ''}`} aria-hidden />}
                </button>
              </div>

              {r.schedule.kind === 'page' && (
                <div className="space-y-1">
                  <div className="text-[11.5px] font-medium text-fg-muted">Page</div>
                  <a
                    href={r.schedule.url}
                    onClick={(e) => {
                      e.preventDefault();
                      if (r.schedule.kind === 'page') void window.nimbus?.openExternal(r.schedule.url);
                    }}
                    className="block truncate font-mono text-[11.5px] underline decoration-hairline hover:text-fg"
                    title={r.schedule.url}
                  >
                    {r.schedule.url.replace(/^https?:\/\//, '')}
                  </a>
                  <div className="text-[11px] text-fg-faint">
                    {r.pageWatch?.lastCheckAt
                      ? `${r.pageWatch.snapshot?.amount != null ? `Price ${r.pageWatch.snapshot.amount.toLocaleString()} · ` : ''}read ${when(r.pageWatch.lastCheckAt)}`
                      : 'Not read yet'}
                  </div>
                  {r.pageWatch?.lastError && !r.pausedReason && (
                    <div className="text-[11px] text-warning-text">Last read failed ({r.pageWatch.failures} in a row): {r.pageWatch.lastError} Trying again later.</div>
                  )}
                </div>
              )}

              {webhook && (
                <div className="space-y-2.5 rounded-2xl border-[0.8px] border-hairline p-3">
                  <Field label="POST URL" value={postUrl} copied={copied === 'url'} onCopy={() => copy('url', postUrl)} />
                  {key && (
                    <>
                      <Field label="Key" value={key} secret copied={copied === 'key'} onCopy={() => copy('key', key)} />
                      <Field label="Header" value={`Authorization: Bearer ${key}`} secret copied={copied === 'header'} onCopy={() => copy('header', `Authorization: Bearer ${key}`)} />
                    </>
                  )}
                  <p className="text-[11px] leading-snug text-fg-muted">
                    Senders sign in with this key: send it as an <span className="font-mono">Authorization: Bearer</span> header. It only opens this routine. This address works on this computer; to reach it from the internet, put a tunnel in front of it.
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      if (window.confirm('Make a new key? Senders using the old key will stop working.')) {
                        void onUpdate(r.id, { schedule: { kind: 'webhook', event: webhook.event, secret: newKey() } });
                      }
                    }}
                    className="inline-flex items-center gap-1 text-[11px] font-medium text-fg-muted hover:text-fg cursor-pointer"
                  >
                    <RefreshCw size={12} aria-hidden />
                    New key
                  </button>
                </div>
              )}

              {r.pinnedSkill && (
                <div className="space-y-2 rounded-xl border border-hairline p-3">
                  <p className="text-xs font-medium text-fg">
                    Saved skill{r.pinnedSkill.version > 0 ? ` · Version ${r.pinnedSkill.version}` : ''}
                  </p>
                  <p className="text-xs leading-relaxed text-fg-muted">
                    Test with a safe sample. A test performs real work using your current permissions.
                    {r.skillTestRequired ? ' Review its result before turning on the schedule.' : ''}
                  </p>
                  <label className="block space-y-1">
                    <span className="text-xs text-fg-muted">Sample input (optional)</span>
                    <textarea rows={2} value={sample} disabled={runBusy || startingTest} maxLength={4000}
                      onChange={(event) => setSample(event.target.value)}
                      placeholder="For example, use the invoices in my sample folder"
                      className="w-full rounded-xl border border-hairline bg-input px-3 py-2 text-xs text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent" />
                  </label>
                  <button type="button" disabled={runBusy || startingTest} className={iconBtn} onClick={() => void test()}>
                    <FlaskConical size={14} aria-hidden /> {startingTest || runBusy ? 'Run in progress' : 'Test skill'}
                  </button>
                </div>
              )}

              {history.length > 0 && (
                <div>
                  <button type="button" aria-expanded={showRuns} onClick={() => setShowRuns(!showRuns)} className="flex items-center gap-1 text-[11.5px] font-medium text-fg-muted hover:text-fg cursor-pointer">
                    {showRuns ? <ChevronDown size={13} aria-hidden /> : <ChevronRight size={13} aria-hidden />}
                    Recent runs
                  </button>
                  {showRuns && (
                    <div className="mt-1.5 space-y-1">
                      {history.slice(0, 8).map((run) => (
                        <RunRow key={run.id} run={run} />
                      ))}
                    </div>
                  )}
                </div>
              )}

              <div className="flex items-center gap-1 border-t border-hairline pt-3">
                <button type="button" title="Run now" aria-label="Run now" disabled={runBusy} onClick={() => onRun(r.id)} className={iconBtn}>
                  <Play size={14} aria-hidden />
                </button>
                {!r.pinnedSkill && <button type="button" title="Test run" aria-label="Test run" disabled={runBusy || startingTest} onClick={() => void test()} className={iconBtn}>
                  <FlaskConical size={14} aria-hidden />
                </button>}
                <div className="flex-1" />
                <button
                  type="button"
                  onClick={() => {
                    onRemove(r.id);
                    onClose();
                  }}
                  className="inline-flex items-center gap-1 rounded-full px-3 py-1.5 text-[12px] font-medium text-danger-text transition hover:bg-danger-tint cursor-pointer"
                >
                  <Trash2 size={13} aria-hidden />
                  Delete
                </button>
                <button
                  type="button"
                  disabled={Boolean(!isOn(r) && (r.skillTestRequired || r.schedule.kind === 'manual'))}
                  onClick={() => onToggle(r.id, !isOn(r))}
                  className="inline-flex items-center gap-1 rounded-full border-[0.8px] border-hairline px-3 py-1.5 text-[12px] font-medium text-fg transition hover:bg-hover cursor-pointer"
                >
                  {isOn(r) ? <Pause size={13} aria-hidden /> : <Play size={13} aria-hidden />}
                  {isOn(r) ? 'Pause' : 'Turn on'}
                </button>
                <button
                  type="button"
                  onClick={startEdit}
                  className="inline-flex items-center gap-1 rounded-full bg-fg px-3 py-1.5 text-[12px] font-semibold text-canvas transition hover:opacity-90 cursor-pointer"
                >
                  <Pencil size={12} aria-hidden />
                  Edit
                </button>
              </div>
            </div>
          )}
        </div>
      )}
    </dialog>
  );
}

interface RowProps {
  routine: Routine;
  onOpen: (id: string) => void;
  onToggle: (id: string, enabled: boolean) => void | Promise<void>;
  disabled?: boolean;
  onRun?: (id: string) => void;
  onTest?: (id: string) => void;
  onEdit?: (routine: Routine) => void;
  onRemove?: (routine: Routine) => void;
}

/** Shared row in Settings and the inspector; full run history and schedule editing stay in Details. */
export function RoutineRow({ routine: r, onOpen, onToggle, disabled = false, onRun, onTest, onEdit, onRemove }: RowProps) {
  const [open, setOpen] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const [copied, copy] = useCopied();
  const webhook = r.schedule.kind === 'webhook' ? r.schedule : null;
  const perform = async (action: () => void) => { setPending(true); setError(''); try { await action(); } catch { setError('Could not complete that action. Try again.'); } finally { setPending(false); } };
  const subtitle = `${statusWord(r)} · ${describeSchedule(r.schedule)}`;
  return <DetailRow label={r.name} status={subtitle} statusTone={needsLook(r) || r.skillTestRequired ? 'warning' : 'muted'} open={open} onToggle={() => setOpen(v => !v)} title={r.name} leading={<Clock className="h-4 w-4 shrink-0 text-fg-muted" aria-hidden />} trailing={<RowSwitch label={`Turn on ${r.name}`} checked={isOn(r)} disabled={disabled || pending || r.schedule.kind === 'manual' || (!isOn(r) && r.skillTestRequired)} onChange={async enabled => { setPending(true); setError(''); try { await onToggle(r.id, enabled); } catch { setError('Could not change this routine. Try again.'); } finally { setPending(false); } }} />}>
    <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-2 text-xs"><dt className="text-fg-muted">Does</dt><dd className="whitespace-pre-wrap break-words text-fg">{r.skill ? `Runs ${r.skill}` : r.prompt}</dd><dt className="text-fg-muted">When</dt><dd className="text-fg">{describeSchedule(r.schedule)}</dd><dt className="text-fg-muted">Last run</dt><dd className="text-fg">{r.lastRunAt ? when(r.lastRunAt) : 'Never run'}</dd>{r.pausedReason && <><dt className="text-fg-muted">Paused</dt><dd className="text-warning-text">{r.pausedReason}</dd></>}</dl>
    {webhook?.secret && <Field label="Webhook key" value={webhook.secret} secret copied={copied === 'key'} onCopy={() => copy('key', webhook.secret || '')} />}
    {error && <p role="alert" className="text-xs text-danger-text">{error}</p>}
    <div className="flex flex-wrap gap-2">{onRun && <button disabled={disabled || pending} onClick={() => void perform(() => onRun(r.id))} className={`${iconBtn} text-xs`}>Run now</button>}{onTest && <button disabled={disabled || pending} onClick={() => r.pinnedSkill ? onOpen(r.id) : void perform(() => onTest(r.id))} className={`${iconBtn} text-xs`}>Test</button>}{onEdit && <button disabled={disabled || pending} onClick={() => onEdit(r)} className={`${iconBtn} text-xs`}>Edit</button>}{onRemove && <button disabled={disabled || pending} onClick={() => void perform(() => onRemove(r))} className={`${iconBtn} text-xs text-danger-text`}>Delete</button>}<button disabled={disabled} onClick={() => onOpen(r.id)} className={`${iconBtn} text-xs`}>Details and runs</button></div>
  </DetailRow>;
}
