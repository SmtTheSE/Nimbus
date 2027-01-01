import React, { useEffect, useId, useRef, useState } from 'react';
import type { AutonomousState, CheckInSettings, HandoffSettings, LeadJob, Offer } from '../types';
import { roadmapProgress, statusLabel, type Roadmap, type TaskStatus } from '../../shared/tasks.ts';
import type { FollowUp } from '../../shared/follow-through.ts';
import { Glide } from './Glide';
import { WorkspaceCard } from './WorkspaceCard';
import { UpdateCard } from './UpdateCard';
import { DetailRow, Segmented, Switch } from './settings/ui';

const PRIMARY = 'rounded-full bg-fg px-3.5 py-1.5 text-[12.5px] font-medium text-canvas transition hover:opacity-90 disabled:opacity-40 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent';
const QUIET = 'rounded-full px-3 py-1.5 text-[12.5px] font-medium text-fg-muted transition hover:bg-hover hover:text-fg disabled:opacity-40 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent';
/** Flat rows with a hairline between them; the panel around them needs no more boxes. */
const GROUP = 'divide-y divide-hairline';

/** First line of saved text, trimmed for a one-line status. */
function preview(text: string, empty: string): string {
  const line = text.trim().split(/\r?\n/)[0] || '';
  if (!line) return empty;
  return line.length > 32 ? `${line.slice(0, 32).replace(/\s+\S*$/, '')}…` : line;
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
      <p className="text-[12px] leading-snug text-fg-faint">Type @Bot Name to hand a message over. The reply comes back to the same thread.</p>
      {settings.enabled ? (
        <>
          <div className="flex items-center justify-between gap-2 text-[12px] text-fg-muted">
            <span>Most bots one job can pass through</span>
            <Segmented
              label="Most bots one job can pass through"
              size="compact"
              value={String(settings.maxDepth)}
              options={[1, 2, 3, 4, 5].map((n) => ({ value: String(n), label: String(n + 1) }))}
              onChange={(v) => update({ maxDepth: Number(v) })}
            />
          </div>
          <div className="flex items-center justify-between gap-2 text-[12px] text-fg-muted">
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
        <p className="text-[12px] text-fg-faint">Turn it on to set limits.</p>
      )}
      {error && <p className="text-[12px] text-danger-text">{error}</p>}
    </DetailRow>
  );
}

/** What bots bring up on their own: on or off, how much, and what to raise or leave alone. */
function CheckInsRow() {
  const id = useId();
  const [settings, setSettings] = useState<CheckInSettings | null>(null);
  const [wishes, setWishes] = useState('');
  const [error, setError] = useState('');
  const [open, setOpen] = useState(false);
  useEffect(() => {
    window.nimbus?.getInitiative?.().then(({ settings: s }) => {
      setSettings(s);
      setWishes(s.wishes ?? '');
    }).catch(() => setSettings(null));
  }, []);
  if (!settings) return null;
  const update = async (patch: Partial<CheckInSettings>) => {
    setError('');
    try {
      setSettings(await window.nimbus!.setInitiative(patch));
    } catch (err) {
      setError((err as Error).message);
    }
  };
  return (
    <DetailRow
      label="Check-ins"
      status={settings.enabled ? `On · up to ${settings.maxPerBotPerDay} a day` : 'Off'}
      statusTone={settings.enabled ? 'accent' : 'muted'}
      open={open}
      onToggle={() => setOpen(!open)}
      trailing={<Switch label="Bots check in with ideas" checked={settings.enabled} onChange={(enabled) => void update({ enabled })} />}
    >
      <label htmlFor={id} className="block text-[12px] text-fg-muted">What should bots raise, and what should they leave alone?</label>
      <textarea
        id={id}
        rows={3}
        maxLength={600}
        value={wishes}
        placeholder="Raise unpaid invoices. Skip newsletters."
        onChange={(e) => setWishes(e.target.value)}
        onBlur={() => { if (wishes.trim() !== (settings.wishes ?? '')) void update({ wishes }); }}
        className="w-full resize-none rounded-xl border border-hairline bg-raised px-3 py-2 text-[12px] leading-snug text-fg placeholder:text-fg-faint focus:outline-none focus-visible:ring-2 focus-visible:ring-accent"
      />
      <div className="flex items-center justify-between gap-2 text-[12px] text-fg-muted">
        <span>Most ideas from one bot a day</span>
        <Segmented
          label="Most ideas from one bot a day"
          size="compact"
          value={String(settings.maxPerBotPerDay)}
          options={[1, 3, 5].map((n) => ({ value: String(n), label: String(n) }))}
          onChange={(v) => update({ maxPerBotPerDay: Number(v) })}
        />
      </div>
      {error && <p className="text-[12px] text-danger-text">{error}</p>}
    </DetailRow>
  );
}

/** What bots keep in mind for you: they ask how it went, or come back when they said they would. */
function FollowUpsRow() {
  const [kept, setKept] = useState<{ on: boolean; waiting: FollowUp[] } | null>(null);
  const [error, setError] = useState('');
  const [open, setOpen] = useState(false);
  const rows = useRef<HTMLUListElement>(null);
  const load = () => window.nimbus?.getFollowUps?.().then(setKept).catch(() => setKept(null));
  useEffect(() => {
    void load();
    return window.nimbus?.onStateUpdate(() => void load());
  }, []);
  if (!kept) return null;
  const act = (what: Promise<unknown> | undefined) => {
    setError('');
    void Promise.resolve(what).then(load, (err: Error) => setError(err.message || 'That did not go through. Try again.'));
  };
  const when = new Intl.DateTimeFormat(undefined, { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
  return (
    <DetailRow
      label="Follow-ups"
      status={!kept.on ? 'Off' : kept.waiting.length ? `On · ${kept.waiting.length} coming up` : 'On'}
      statusTone={kept.on ? 'accent' : 'muted'}
      open={open}
      onToggle={() => setOpen(!open)}
      trailing={<Switch label="Bots ask how things went" checked={kept.on} onChange={(on) => act(window.nimbus?.setFollowUps?.(on))} />}
    >
      <p className="text-[12px] leading-snug text-fg-muted">Mention an interview, exam or trip and your bot asks how it went. Never at night or while you are busy.</p>
      {kept.waiting.length > 0 && (
        <ul ref={rows}>
          {kept.waiting.map((f) => (
            <li key={f.id} className="nimbus-enter-rise flex items-center gap-2 py-1.5">
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[13px] text-fg" title={f.quote}>{f.about.charAt(0).toUpperCase() + f.about.slice(1)}</span>
                <span className="block text-[12px] text-fg-muted">Asks {when.format(new Date(f.at))}</span>
              </span>
              <button type="button" aria-label={`Do not ask about ${f.about}`} onClick={() => act(window.nimbus?.removeFollowUp?.(f.id))} className={QUIET}>Remove</button>
            </li>
          ))}
        </ul>
      )}
      <Glide signal={kept.waiting.map((f) => f.id).join(' ')} items={() => [...(rows.current?.children ?? [])]} />
      {error && <p role="alert" className="text-[12px] text-danger-text">{error}</p>}
    </DetailRow>
  );
}

/** Initiative's open "Want me to…?" offers for this bot. Nothing runs until Yes. */
function OfferList({ projectId }: { projectId: string }) {
  const [offers, setOffers] = useState<Offer[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState('');
  const load = () => window.nimbus?.listOffers().then((all) => setOffers(all.filter((o) => o.projectId === projectId))).catch(() => setOffers([]));
  useEffect(() => {
    load();
    return window.nimbus?.onStateUpdate(() => load());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectId]);
  if (!offers.length) return null;
  const decide = async (id: string, accept: boolean) => {
    setBusy(id);
    setError('');
    try {
      await (accept ? window.nimbus!.acceptOffer(id) : window.nimbus!.dismissOffer(id));
    } catch (err) {
      setError((err as Error).message || 'That did not go through. Try again.');
    } finally {
      setBusy(null);
      load();
    }
  };
  return (
    <ul className={GROUP}>
      {offers.map((o) => (
        <li key={o.id} className="nimbus-enter-rise space-y-1.5 px-[var(--d-pad-x)] pb-4 pt-3">
          <div className="text-[13px] font-medium leading-snug text-fg">{o.title}</div>
          {o.why && <p className="text-[12px] leading-snug text-fg-muted">{o.why}</p>}
          <div className="flex items-center gap-1 pt-1">
            <button type="button" className={PRIMARY} disabled={busy === o.id} onClick={() => decide(o.id, true)}>
              Yes
            </button>
            <button type="button" className={QUIET} disabled={busy === o.id} onClick={() => decide(o.id, false)}>
              Not now
            </button>
          </div>
        </li>
      ))}
      {error && <li role="alert" className="px-[var(--d-pad-x)] pb-3 text-[12px] text-danger-text">{error}</li>}
    </ul>
  );
}

function AwayRow() {
  const [state, setState] = useState<AutonomousState | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    window.nimbus?.getAutonomous().then(setState).catch(() => setState({ enabled: false, enabledAt: null }));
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
    <div className="flex items-center justify-between gap-3 px-[var(--d-pad-x)] py-3">
      <div className="min-w-0">
        <div className="text-[var(--d-ui-text)] font-medium text-fg">Work while I am away</div>
        <p className="mt-0.5 text-[12px] leading-snug text-fg-muted">{state.enabled ? 'Bots are acting without asking.' : 'Lets bots act without asking.'} Secrets stay locked.</p>
        {error && <p role="alert" className="mt-1 text-[12px] text-danger-text">{error}</p>}
      </div>
      <Switch label="Let bots work while I am away" checked={state.enabled} disabled={busy} onChange={(enabled) => void set(enabled)} />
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
    <DetailRow label="Goal and roadmap" status={roadmapStatus} open={open} onToggle={() => setOpen(!open)}>
      <div className="space-y-1.5">
        <label htmlFor={id} className="block text-xs font-medium text-fg">
          Goal
          <span className="block text-[12px] font-normal text-fg-faint">What this bot or team is for. The lead keeps the milestones and tasks below up to date.</span>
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
          <span className="text-[12px] text-fg-faint" aria-live="polite">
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
            <li key={j.id} className="rounded-xl border border-hairline bg-raised p-2.5 text-[12px] leading-snug text-fg-muted">
              <span className="font-medium text-fg">{j.status === 'for_review' ? 'For review' : 'In progress'}</span>
              {j.update ? ` · ${j.update}` : ''}
              {j.goal ? <span className="block text-[12px] text-fg-faint truncate">{j.goal}</span> : null}
            </li>
          ))}
        </ul>
      )}
      {roadmap && roadmap.milestones.length > 0 && (
        <ul className="space-y-1">
          {roadmap.milestones.map((m) => (
            <li key={m.id} className="text-[12px] leading-snug text-fg-muted">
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
            <li key={task.id} className="text-[12px] leading-snug text-fg-muted">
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
  );
}

/** Planning and hand-offs only. */
export function TeamworkPanel({ projectId }: { projectId?: string; botName: string }) {
  return <div className={GROUP}>{projectId && <RoadmapCard projectId={projectId} />}<HandoffSettingsRow /></div>;
}
/** Existing activity controls stay available outside Teamwork. */
export function BotActivityPanel({ projectId }: { projectId?: string }) {
  return <div className={GROUP}>{projectId && <OfferList projectId={projectId} />}<CheckInsRow /><FollowUpsRow /><AwayRow /><WorkspaceCard projectId={projectId} /><UpdateCard /></div>;
}
