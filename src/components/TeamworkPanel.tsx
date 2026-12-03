import React, { useEffect, useId, useState } from 'react';
import type { HandoffSettings, Offer } from '../types';
import { WorkspaceCard } from './WorkspaceCard';
import { UpdateCard } from './UpdateCard';

// First-pass UI for Phase 4 (shared memory, hand-offs) and the Phase 3 Initiative offers. TK to restyle.

const CARD = 'rounded-2xl border border-hairline bg-surface p-3.5 space-y-2.5';
const TITLE = 'text-[10.5px] font-semibold uppercase tracking-wider text-fg-faint';
const BUTTON = 'rounded-full border border-hairline bg-raised px-3 py-1 text-[11px] font-medium text-fg transition hover:bg-hover disabled:opacity-40 cursor-pointer';
const PRIMARY = 'rounded-full bg-accent px-3 py-1 text-[11px] font-medium text-on-accent transition hover:opacity-90 disabled:opacity-40 cursor-pointer';
const LIMITS = { about: 4000, bot: 6000 };

/** Edits one memory file: the shared "about me" one (no projectId) or one bot's own. */
function MemoryEditor({ projectId, label, hint, limit }: { projectId?: string; label: string; hint: string; limit: number }) {
  const id = useId();
  const [saved, setSaved] = useState('');
  const [hash, setHash] = useState('');
  const [newer, setNewer] = useState<string | null>(null); // a bot's version that landed while editing
  const [text, setText] = useState('');
  const [status, setStatus] = useState<'idle' | 'saving' | 'saved'>('idle');
  const [error, setError] = useState('');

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
    <div className="space-y-1.5">
      <label htmlFor={id} className="block text-xs font-medium text-fg">
        {label}
        <span className="block text-[10.5px] font-normal text-fg-faint">{hint}</span>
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
  );
}

function HandoffSettingsRow() {
  const [settings, setSettings] = useState<HandoffSettings | null>(null);
  const [error, setError] = useState('');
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
    <div className="space-y-1.5">
      <label className="flex items-start gap-2 text-[11px] leading-snug text-fg-muted">
        <input type="checkbox" checked={settings.enabled} onChange={(e) => update({ enabled: e.target.checked })} className="mt-0.5 cursor-pointer accent-accent" />
        <span>
          Bots can hand work to each other
          <span className="block text-[10.5px] text-fg-faint">Type @Bot Name to hand a message over. The reply comes back to the same thread.</span>
        </span>
      </label>
      {settings.enabled && (
        <label className="flex items-center justify-between gap-2 pl-5 text-[11px] text-fg-muted">
          Most bots one job can pass through
          <select
            value={settings.maxDepth}
            onChange={(e) => update({ maxDepth: Number(e.target.value) })}
            className="rounded-lg border border-hairline bg-raised px-2 py-0.5 text-[11px] text-fg focus:outline-none focus:ring-2 focus:ring-accent"
          >
            {[1, 2, 3, 4, 5].map((n) => (
              <option key={n} value={n}>
                {n + 1}
              </option>
            ))}
          </select>
        </label>
      )}
      {error && <p className="text-[10.5px] text-danger-text">{error}</p>}
    </div>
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

/** Memory every bot shares, this bot's own memory, hand-offs, Initiative offers, and Workspace coverage. */
export function TeamworkPanel({ projectId, botName }: { projectId?: string; botName: string }) {
  if (!window.nimbus?.getMemory) return null; // older main process
  return (
    <div className="space-y-2.5">
      {projectId && <OfferList projectId={projectId} />}
      <div className={CARD}>
        <div className={TITLE}>Memory</div>
        <MemoryEditor label="About me" hint="Every bot reads this. Name, time zone, tone, people you work with." limit={LIMITS.about} />
        {projectId && <MemoryEditor key={projectId} projectId={projectId} label={`${botName} only`} hint="Rules for this bot's job." limit={LIMITS.bot} />}
      </div>
      <div className={CARD}>
        <div className={TITLE}>Teamwork</div>
        <HandoffSettingsRow />
      </div>
      <WorkspaceCard projectId={projectId} />
      <UpdateCard />
    </div>
  );
}
