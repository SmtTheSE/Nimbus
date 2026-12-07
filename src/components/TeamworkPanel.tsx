import React, { useEffect, useId, useState } from 'react';
import type { AutonomousState, HandoffSettings, LeadJob, Offer } from '../types';
import { roadmapProgress, statusLabel, type Roadmap, type TaskStatus } from '../../shared/tasks.ts';
import { WorkspaceCard } from './WorkspaceCard';
import { UpdateCard } from './UpdateCard';
import { DetailRow, Segmented, Switch } from './settings/ui';

// First-pass UI for Phase 4 (shared memory, hand-offs) and the Phase 3 Initiative offers. TK to restyle.

const CARD = 'rounded-2xl border border-hairline bg-surface p-3.5 space-y-2.5';
const TITLE = 'text-[10.5px] font-semibold uppercase tracking-wider text-fg-faint';
const BUTTON = 'rounded-full border border-hairline bg-raised px-3 py-1 text-[11px] font-medium text-fg transition hover:bg-hover disabled:opacity-40 cursor-pointer';
const PRIMARY = 'rounded-full bg-accent px-3 py-1 text-[11px] font-medium text-on-accent transition hover:opacity-90 disabled:opacity-40 cursor-pointer';
const LIMITS = { about: 4000, bot: 6000 };
const GROUP = 'divide-y divide-hairline overflow-hidden rounded-2xl border border-hairline bg-surface';

/** First line of saved text, trimmed for a one-line status. */
function preview(text: string, empty: string): string {
  const line = text.trim().split(/\r?\n/)[0] || '';
  if (!line) return empty;
  return line.length > 32 ? `${line.slice(0, 32).replace(/\s+\S*$/, '')}…` : line;
}

/** Edits one memory file: the shared "about me" one (no projectId) or one bot's own. */
function MemoryEditor({ projectId, label, hint, limit }: { projectId?: string; label: string; hint: string; limit: number }) {
  const id = useId();
  const [saved, setSaved] = useState('');
  const [hash, setHash] = useState('');
  const [newer, setNewer] = useState<string | null>(null); // a bot's version that landed while editing
  const [text, setText] = useState('');
  const [status, setStatus] = useState<'idle' | 'saving' | 'saved'>('idle');
  const [error, setError] = useState('');
  const [open, setOpen] = useState(false);

  useEffect(() => {
    let live = true;
    window.nimbus
      ?.getMemory(projectId)
      .then((m) => {
        if (!live) return;
        setSaved(m.text);
        setHash(m.hash);
        setText(m.text);
        setNewer(null);
      })
      .catch((err: Error) => live && setError(err.message));
    return () => {
      live = false;
    };
  }, [projectId]);

  const save = async () => {
    setStatus('saving');
    setError('');
    try {
      const m = await window.nimbus!.setMemory(text, hash, projectId);
      setHash(m.hash);
      if (!m.ok) {
        // Keep the user's edit; show what changed so they can merge, then Save again to replace it
        setSaved(m.text);
        setNewer(m.text);
        setError('A bot changed this while you were editing. Its version is below; merge it in, then Save again.');
        setStatus('idle');
        return;
      }
      setSaved(m.text);
      setNewer(null);
      setStatus('saved');
    } catch (err) {
      setError((err as Error).message);
      setStatus('idle');
    }
  };

  return (
    <DetailRow label={label} status={newer !== null ? 'Changed by a bot' : preview(saved, 'Empty')} statusTone={newer !== null ? 'warning' : 'muted'} open={open} onToggle={() => setOpen(!open)}>
    <div className="space-y-1.5">
      <label htmlFor={id} className="block text-[10.5px] font-normal text-fg-faint">
        {hint}
      </label>
      <textarea
        id={id}
        value={text}
        onChange={(e) => {
          setText(e.target.value);
          setStatus('idle');
        }}
        rows={5}
        maxLength={limit}
        placeholder="Nothing yet. Say “remember …” in any thread, or write it here."
        className="w-full rounded-xl border border-hairline bg-raised p-2.5 text-[12px] leading-relaxed text-fg focus:outline-none focus:border-accent focus:ring-2 focus:ring-accent-tint"
      />
      {newer !== null && (
        <pre className="max-h-32 overflow-auto whitespace-pre-wrap rounded-xl border border-hairline bg-surface p-2 text-[11px] text-fg-muted">{newer || '(now empty)'}</pre>
      )}
      <div className="flex items-center justify-between gap-2">
        <span className="text-[10.5px] text-fg-faint" aria-live="polite">
          {error ? <span className="text-danger-text">{error}</span> : status === 'saved' ? 'Saved' : `${text.length.toLocaleString()} / ${limit.toLocaleString()}`}
        </span>
        <button type="button" className={PRIMARY} disabled={text === saved || status === 'saving'} onClick={save}>
          {status === 'saving' ? 'Saving…' : 'Save'}
        </button>
      </div>
    </div>
    </DetailRow>
  );
}

function HandoffSettingsRow() {
  const [settings, setSettings] = useState<HandoffSettings | null>(null);
  const [error, setError] = useState('');
  const [open, setOpen] = useState(false);
  useEffect(() => {
    window.nimbus?.getHandoffSettings().then(setSettings).catch(() => setSettings(null));
  }, []);
  if (!settings) return null;
  const update = async (patch: Partial<HandoffSettings>) => {
    setError('');
    try {
      setSettings(await window.nimbus!.setHandoffSettings(patch));
    } catch (err) {
      setError((err as Error).message);
    }
  };
  return (
    <DetailRow
      label="Hand-offs"
      status={settings.enabled ? `On · up to ${settings.maxDepth + 1} bots` : 'Off'}
      statusTone={settings.enabled ? 'accent' : 'muted'}
      open={open}
      onToggle={() => setOpen(!open)}
      trailing={<Switch label="Bots hand work to each other" checked={settings.enabled} onChange={(enabled) => void update({ enabled })} />}
    >
      <p className="text-[10.5px] leading-snug text-fg-faint">Type @Bot Name to hand a message over. The reply comes back to the same thread.</p>
      {settings.enabled ? (
        <>
          <div className="flex items-center justify-between gap-2 text-[11px] text-fg-muted">
            <span>Most bots one job can pass through</span>
            <Segmented
              label="Most bots one job can pass through"
              size="compact"
              value={String(settings.maxDepth)}
              options={[1, 2, 3, 4, 5].map((n) => ({ value: String(n), label: String(n + 1) }))}
              onChange={(v) => update({ maxDepth: Number(v) })}
            />
          </div>
          <div className="flex items-center justify-between gap-2 text-[11px] text-fg-muted">
            <span>Most bots at once from one reply</span>
            <Segmented
              label="Most bots at once from one reply"
              size="compact"
              value={String(settings.maxParallel)}
              options={[1, 2, 3, 4, 5, 6].map((n) => ({ value: String(n), label: String(n) }))}
              onChange={(v) => update({ maxParallel: Number(v) })}
            />
          </div>
        </>
      ) : (
        <p className="text-[10.5px] text-fg-faint">Turn it on to set limits.</p>
      )}
      {error && <p className="text-[10.5px] text-danger-text">{error}</p>}
    </DetailRow>
  );
}

/** Initiative's open "Want me to…?" offers for this bot. Nothing runs until Accept. */
function OfferList({ projectId }: { projectId: string }) {
  const [offers, setOffers] = useState<Offer[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const load = () => window.nimbus?.listOffers().then((all) => setOffers(all.filter((o) => o.projectId === projectId))).catch(() => setOffers([]));
  useEffect(() => {
    load();
    return window.nimbus?.onStateUpdate(() => load());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectId]);
  if (!offers.length) return null;
  const decide = async (id: string, accept: boolean) => {
    setBusy(id);
    try {
      await (accept ? window.nimbus!.acceptOffer(id) : window.nimbus!.dismissOffer(id));
    } finally {
      setBusy(null);
      load();
    }
  };
  return (
    <div className={CARD}>
      <div className={TITLE}>Want me to…?</div>
      <ul className="space-y-2">
        {offers.map((o) => (
          <li key={o.id} className="rounded-xl border border-hairline bg-raised p-2.5 space-y-1.5">
            <div className="text-xs font-medium text-fg">{o.title}</div>
            {o.why && <div className="text-[10.5px] leading-snug text-fg-muted">{o.why}</div>}
            <div className="flex gap-1.5">
              <button type="button" className={PRIMARY} disabled={busy === o.id} onClick={() => decide(o.id, true)}>
                Do it
              </button>
              <button type="button" className={BUTTON} disabled={busy === o.id} onClick={() => decide(o.id, false)}>
                Not now
              </button>
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}


function AutonomousCard() {
  const [state, setState] = useState<AutonomousState | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const load = () => window.nimbus?.getAutonomous().then(setState).catch(() => setState({ enabled: false, enabledAt: null }));
  useEffect(() => {
    load();
  }, []);
  if (!state || !window.nimbus?.getAutonomous) return null;
  const set = async (enabled: boolean) => {
    if (enabled && !window.confirm('Turn on Autonomous mode? Bots will send, write and use tools without asking while you are away. Secrets stay locked. You can stop this at any time.')) return;
    setBusy(true);
    setError('');
    try {
      setState(await window.nimbus!.setAutonomous(enabled));
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className={CARD}>
      <div className={TITLE}>Autonomous</div>
      {state.enabled ? (
        <div className="rounded-xl border border-hairline bg-raised p-2.5 space-y-2">
          <p className="text-xs leading-snug text-fg">
            Autonomous mode is on. Bots act without asking. Secrets stay locked.
          </p>
          <button type="button" className={PRIMARY} disabled={busy} onClick={() => set(false)}>
            {busy ? 'Stopping…' : 'Stop'}
          </button>
        </div>
      ) : (
        <label className="flex items-start gap-2 text-[11px] leading-snug text-fg-muted">
          <input
            type="checkbox"
            checked={false}
            disabled={busy}
            onChange={(e) => {
              if (e.target.checked) void set(true);
            }}
            className="mt-0.5 cursor-pointer accent-accent"
          />
          <span>
            Let bots work while I am away
            <span className="block text-[10.5px] text-fg-faint">When on, bots act without asking; secrets stay locked. Every unasked action is logged. Also in Settings › Permissions.</span>
          </span>
        </label>
      )}
      {error && <p className="text-[10.5px] text-danger-text">{error}</p>}
    </div>
  );
}

function RoadmapCard({ projectId }: { projectId: string }) {
  const id = useId();
  const [hash, setHash] = useState('');
  const [roadmap, setRoadmap] = useState<Roadmap | null>(null);
  const [goal, setGoal] = useState('');
  const [jobs, setJobs] = useState<LeadJob[]>([]);
  const [status, setStatus] = useState<'idle' | 'saving' | 'saved'>('idle');
  const [error, setError] = useState('');
  const [open, setOpen] = useState(false);
  const load = () => {
    window.nimbus
      ?.getRoadmap(projectId)
      .then((m) => {
        setHash(m.hash);
        setRoadmap(m.roadmap);
        setGoal(m.roadmap.goal);
        setError('');
      })
      .catch((err: Error) => setError(err.message));
    window.nimbus?.listJobs().then((all) => setJobs(all.filter((j) => j.leadProjectId === projectId && (j.status === 'in_progress' || j.status === 'for_review')))).catch(() => setJobs([]));
  };
  useEffect(() => {
    load();
    return window.nimbus?.onStateUpdate(() => load());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectId]);
  if (!window.nimbus?.getRoadmap) return null;
  const save = async () => {
    if (!roadmap) return;
    setStatus('saving');
    setError('');
    try {
      const res = await window.nimbus!.setRoadmap(projectId, { ...roadmap, goal }, hash);
      setHash(res.hash);
      setRoadmap(res.roadmap);
      setGoal(res.roadmap.goal);
      if (res.ok === false || res.conflict) {
        setError('This changed while you were editing. The latest version is in the box; merge, then Save again.');
        setStatus('idle');
        return;
      }
      setStatus('saved');
    } catch (err) {
      setError((err as Error).message);
      setStatus('idle');
    }
  };
  const progress = roadmap ? roadmapProgress(roadmap) : null;
  const openTasks = roadmap?.tasks.filter((t) => t.status !== 'done' && t.status !== 'canceled') ?? [];
  const roadmapStatus = jobs.length
    ? `${jobs.length} ${jobs.length === 1 ? 'job' : 'jobs'} going`
    : progress && progress.total
      ? `${progress.done} of ${progress.total} done`
      : preview(roadmap?.goal ?? '', 'No goal yet');
  return (
    <div className={GROUP}>
    <DetailRow label="Goal and roadmap" status={roadmapStatus} open={open} onToggle={() => setOpen(!open)}>
      <div className="space-y-1.5">
        <label htmlFor={id} className="block text-xs font-medium text-fg">
          Goal
          <span className="block text-[10.5px] font-normal text-fg-faint">What this bot or team is for. The lead keeps the milestones and tasks below up to date.</span>
        </label>
        <textarea
          id={id}
          value={goal}
          onChange={(e) => {
            setGoal(e.target.value);
            setStatus('idle');
          }}
          rows={3}
          maxLength={4000}
          placeholder="Nothing yet. Write the goal here, or ask the lead to set one."
          className="w-full rounded-xl border border-hairline bg-raised p-2.5 text-[12px] leading-relaxed text-fg focus:outline-none focus:border-accent focus:ring-2 focus:ring-accent-tint"
        />
        <div className="flex items-center justify-between gap-2">
          <span className="text-[10.5px] text-fg-faint" aria-live="polite">
            {error ? <span className="text-danger-text">{error}</span> : status === 'saved' ? 'Saved' : progress && progress.total ? `${progress.done} of ${progress.total} done` : ''}
          </span>
          <button type="button" className={PRIMARY} disabled={goal === (roadmap?.goal ?? '') || status === 'saving'} onClick={save}>
            {status === 'saving' ? 'Saving…' : 'Save'}
          </button>
        </div>
      </div>
      {jobs.length > 0 && (
        <ul className="space-y-1.5">
          {jobs.map((j) => (
            <li key={j.id} className="rounded-xl border border-hairline bg-raised p-2.5 text-[11px] leading-snug text-fg-muted">
              <span className="font-medium text-fg">{j.status === 'for_review' ? 'For review' : 'In progress'}</span>
              {j.update ? ` · ${j.update}` : ''}
              {j.goal ? <span className="block text-[10.5px] text-fg-faint truncate">{j.goal}</span> : null}
            </li>
          ))}
        </ul>
      )}
      {roadmap && roadmap.milestones.length > 0 && (
        <ul className="space-y-1">
          {roadmap.milestones.map((m) => (
            <li key={m.id} className="text-[11px] leading-snug text-fg-muted">
              <span className="font-medium text-fg">{m.title}</span>
              {' · '}
              {statusLabel(m.status as TaskStatus)}
              {m.update ? ` — ${m.update}` : ''}
            </li>
          ))}
        </ul>
      )}
      {openTasks.length > 0 && (
        <ul className="space-y-1">
          {openTasks.map((task) => (
            <li key={task.id} className="text-[11px] leading-snug text-fg-muted">
              <span className="font-medium text-fg">{task.title}</span>
              {' · '}
              {statusLabel(task.status)}
              {task.assignee ? ` · ${task.assignee}` : ''}
              {task.update ? ` — ${task.update}` : ''}
            </li>
          ))}
        </ul>
      )}
    </DetailRow>
    </div>
  );
}

/** Memory every bot shares, this bot's own memory, hand-offs, Initiative offers, and Workspace coverage. */
export function TeamworkPanel({ projectId, botName }: { projectId?: string; botName: string }) {
  if (!window.nimbus?.getMemory) return null; // older main process
  return (
    <div className="space-y-2.5">
      <AutonomousCard />
      {projectId && <RoadmapCard projectId={projectId} />}
      {projectId && <OfferList projectId={projectId} />}
      <div className={GROUP}>
        <MemoryEditor label="About me" hint="Every bot reads this. Name, time zone, tone, people you work with." limit={LIMITS.about} />
        {projectId && <MemoryEditor key={projectId} projectId={projectId} label={`Notes for ${botName}`} hint="Rules for this bot's job." limit={LIMITS.bot} />}
      </div>
      <div className={GROUP}>
        <HandoffSettingsRow />
      </div>
      <WorkspaceCard projectId={projectId} />
      <UpdateCard />
    </div>
  );
}
