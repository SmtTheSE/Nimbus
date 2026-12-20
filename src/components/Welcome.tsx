import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowUp, Check, Loader2, X } from 'lucide-react';
import type { AntigravityStatus, ConnectorCatalogEntry, HotkeyStatus, NimbusSettings, PermissionsStatus } from '../types';
import { MASCOT_SHAPES } from '../mascot/shapes';
import { MASCOT_NAME_MAX, characterOf, getMascotLook, setMascotLook, useMascotLook } from '../mascot/looks';
import { prefersReducedMotion } from '../lib/motion';
import { CloudMascotAvatar, type CloudMascotMood } from './CloudMascotAvatar';
import { ConnectorLogo } from './ConnectorLogo';
import { AntigravitySetup } from './AntigravitySetup';
import { Sky } from './Sky';

export interface ChatTarget {
  projectId: string;
  threadId: string;
}

interface Props {
  open: boolean;
  /** Only the connecting step, for someone who finished setup without it. */
  connectOnly?: boolean;
  onClose: () => void;
  platform: string;
  settings: NimbusSettings;
  permissions: PermissionsStatus | null;
  hotkeyStatus: HotkeyStatus | null;
  antigravity: AntigravityStatus | null;
  onUpdateShortcut: (accelerator: string) => Promise<void>;
  onRefreshPermissions: () => Promise<void>;
  onOpenPrivacy: (pane: 'accessibility' | 'screen') => Promise<void>;
  onRefreshAntigravity: () => Promise<void>;
  onComplete: () => Promise<void>;
  /** Sends the first message in the bot's chat. */
  onFirstTask: (prompt: string, target?: ChatTarget) => void;
}

type Step = 'hello' | 'connect' | 'you' | 'see' | 'shortcut' | 'apps' | 'task';

/** Where the person was, kept because allowing screen access restarts Nimbus. */
const STEP_KEY = 'nimbus.welcome.step';
const savedStep = (): Step | null => { try { return localStorage.getItem(STEP_KEY) as Step | null; } catch { return null; } };
const saveStep = (step: Step | null): void => { try { if (step) localStorage.setItem(STEP_KEY, step); else localStorage.removeItem(STEP_KEY); } catch { /* starts over next time */ } };

/** The apps most people use. Everything else is in Settings. */
const EVERYDAY_APPS = ['agy:gmail', 'agy:gcalendar', 'agy:gdrive', 'agy:gdocs', 'agy:notion', 'agy:trello', 'agy:dropbox', 'agy:canva'];
const everyday = (list: ConnectorCatalogEntry[]): ConnectorCatalogEntry[] =>
  EVERYDAY_APPS.flatMap((id) => list.filter((app) => app.id === id && (app.connectable || app.status === 'connected' || app.status === 'needs-sign-in'))).slice(0, 6);

const KEY_NAMES: Record<string, [mac: string, other: string]> = {
  commandorcontrol: ['⌘', 'Ctrl'], cmdorctrl: ['⌘', 'Ctrl'], command: ['⌘', 'Win'], cmd: ['⌘', 'Win'], meta: ['⌘', 'Win'], super: ['⌘', 'Win'],
  control: ['⌃', 'Ctrl'], ctrl: ['⌃', 'Ctrl'], alt: ['⌥', 'Alt'], option: ['⌥', 'Alt'], shift: ['⇧', 'Shift'],
};
export function shortcutKeys(accelerator: string, isMac: boolean): string[] {
  return (accelerator || 'CommandOrControl+I').split('+').map((p) => p.trim()).filter(Boolean)
    .map((p) => KEY_NAMES[p.toLowerCase()]?.[isMac ? 0 : 1] ?? (p.length === 1 ? p.toUpperCase() : p));
}
/** The pressed keys as a shortcut, or null while only modifiers are down (or none is). */
export function pressedShortcut(e: Pick<KeyboardEvent, 'key' | 'code' | 'metaKey' | 'ctrlKey' | 'altKey' | 'shiftKey'>): string | null {
  const key = /^Key([A-Z])$/.exec(e.code)?.[1] ?? /^Digit(\d)$/.exec(e.code)?.[1] ?? (e.code === 'Space' ? 'Space' : /^F\d+$/.test(e.key) ? e.key : null);
  const mods = [e.metaKey && 'Command', e.ctrlKey && 'Control', e.altKey && 'Alt', e.shiftKey && 'Shift'].filter(Boolean);
  // Shift alone would take a letter away from every app
  return key && mods.some((m) => m !== 'Shift') ? [...mods, key].join('+') : null;
}

/** Others that fall along with your bot on the first screen: character, x, y (from the middle), size. */
const COMPANY: [string, number, number, number][] = [['thunder', -300, 10, 84], ['sunny', 290, -56, 76], ['puff', 390, 130, 58], ['drizzle', -410, 170, 54]];

/**
 * The first minutes with Nimbus. Your bot falls through the clouds, each step takes it lower, and it lands
 * in the first chat. One thing on each screen, and everything but the sign-in can wait.
 */
export const Welcome: React.FC<Props> = ({
  open, connectOnly = false, onClose, platform, settings, permissions, hotkeyStatus, antigravity,
  onUpdateShortcut, onRefreshPermissions, onOpenPrivacy, onRefreshAntigravity, onComplete, onFirstTask,
}) => {
  const ref = useRef<HTMLDialogElement>(null);
  const titleRef = useRef<HTMLHeadingElement>(null);
  const isMac = platform === 'darwin';
  const needsEngine = settings.provider === 'antigravity-pro' || settings.provider === 'cli-agy';
  const connected = Boolean(antigravity?.conversationServiceReady);
  const canAnswer = !needsEngine || connected;
  const allowed = Boolean(permissions?.accessibility && permissions?.screenRecording);

  const [step, setStep] = useState<Step>('hello');
  /** What was in place before the start needs no screen of its own. */
  const [skip, setSkip] = useState<Step[]>([]);
  const steps = useMemo(
    () => (['hello', ...(needsEngine ? ['connect'] : []), 'you', ...(isMac ? ['see'] : []), 'shortcut', 'apps', 'task'] as Step[]).filter((s) => !skip.includes(s)),
    [needsEngine, isMac, skip],
  );
  const at = Math.max(0, steps.indexOf(step));
  const [leaving, setLeaving] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const [target, setTarget] = useState<ChatTarget>();
  const [botId, setBotId] = useState<string>();
  const [name, setName] = useState('Nimbus');
  const look = useMascotLook(botId);
  const [apps, setApps] = useState<ConnectorCatalogEntry[] | null>(null);
  const [adding, setAdding] = useState('');
  const [pressed, setPressed] = useState(false);
  const [choosing, setChoosing] = useState(false);
  const [asked, setAsked] = useState<'accessibility' | 'screen' | null>(null);
  const [task, setTask] = useState('');

  const go = (next: Step): void => { setError(''); setChoosing(false); setStep(next); if (!connectOnly) saveStep(next); };
  const forward = (): void => {
    if (step !== 'hello') { const next = steps[at + 1]; if (next) go(next); return; }
    const done = [connected && 'connect', allowed && 'see'].filter(Boolean) as Step[];
    setSkip(done);
    go(steps.filter((s) => !done.includes(s))[1]);
  };

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (open && !el.open) {
      setLeaving(false); setError(''); setSkip([]);
      const saved = savedStep();
      setStep(connectOnly ? 'connect' : saved && steps.includes(saved) ? saved : 'hello');
      el.showModal();
    }
    if (!open && el.open) el.close();
  }, [open]);
  useEffect(() => { if (open && step !== 'you' && step !== 'task') titleRef.current?.focus(); }, [open, step]);

  useEffect(() => {
    if (!open) return;
    let live = true;
    window.nimbus?.getBootstrap().then(({ state }) => {
      if (!live) return;
      const bot = state.projects.find((p) => p.id === state.activeProjectId) || state.projects[0];
      if (!bot) return;
      setName(bot.name); setBotId(bot.id);
      const thread = state.threads.find((t) => t.id === state.activeThreadId && t.projectId === bot.id) || state.threads.find((t) => t.projectId === bot.id && !t.team);
      if (thread) setTarget({ projectId: bot.id, threadId: thread.id });
    }).catch(() => {});
    return () => { live = false; };
  }, [open]);

  // Allowing access happens in System Settings: notice it from here
  useEffect(() => {
    if (!open || step !== 'see' || allowed) return;
    const look = () => { void onRefreshPermissions().catch(() => {}); };
    look();
    const id = window.setInterval(look, 1500);
    return () => window.clearInterval(id);
  }, [open, step, allowed]);

  useEffect(() => {
    if (!open || step !== 'shortcut') return;
    setPressed(false);
    return window.nimbus?.onShortcutPressed?.(() => setPressed(true));
  }, [open, step]);
  useEffect(() => {
    if (!choosing) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Tab') return;
      e.preventDefault(); e.stopPropagation();
      if (e.key === 'Escape') { setChoosing(false); return; }
      const keys = pressedShortcut(e);
      if (!keys) return;
      setChoosing(false); setError('');
      onUpdateShortcut(keys).catch(() => setError('That one is taken. Try another.'));
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [choosing]);

  useEffect(() => {
    if (!open || (step !== 'apps' && step !== 'task')) return;
    let live = true;
    const api = window.nimbus;
    if (!api?.getConnectorCatalog) { setApps([]); return; }
    const load = () => api.getConnectorCatalog!().then((list) => { if (live) setApps(list); });
    load().catch(() => { if (live) setApps((cur) => cur ?? []); });
    // Logos and sign-ins come in a moment later
    const again = () => { void load().catch(() => {}); };
    const unsub = api.onConnectorsUpdated?.(again);
    const timer = window.setTimeout(again, 1500);
    return () => { live = false; unsub?.(); window.clearTimeout(timer); };
  }, [open, step]);

  const saveYou = async (): Promise<void> => {
    const api = window.nimbus;
    const clean = name.trim();
    if (!api || !clean || busy) return;
    setBusy(true); setError('');
    try {
      if (botId) await api.updateProject(botId, { name: clean });
      else { const { project, thread } = await api.createProject({ name: clean }); setBotId(project.id); setTarget({ projectId: project.id, threadId: thread.id }); }
      forward();
    } catch { setError('Could not save the name. Try again.'); } finally { setBusy(false); }
  };
  const useApp = async (app: ConnectorCatalogEntry): Promise<void> => {
    const api = window.nimbus;
    if (!api || adding || app.status === 'connected') return;
    setAdding(app.id); setError('');
    try {
      if (app.status === 'needs-sign-in' && api.signInConnector) {
        const res = await api.signInConnector(app.id);
        setError(res?.ok ? 'Finish signing in with your browser, then come back here.' : res?.error || 'Could not open the sign-in. You can do it later in Settings.');
      } else {
        const res = await api.connectConnector?.(app.id);
        if (!res?.ok) throw new Error();
        setApps(await api.getConnectorCatalog?.() || []);
      }
    } catch { setError(`Could not add ${app.name}. You can do it later in Settings.`); } finally { setAdding(''); }
  };
  const land = async (prompt?: string): Promise<void> => {
    if (busy || (prompt && !canAnswer)) return;
    setBusy(true); setError('');
    try {
      await onComplete();
      saveStep(null);
      setLeaving(true);
      await new Promise((r) => setTimeout(r, prefersReducedMotion() ? 0 : 620));
      onClose();
      if (prompt) onFirstTask(prompt, target);
    } catch { setError('Could not finish. Try again.'); } finally { setBusy(false); }
  };

  const accelerator = hotkeyStatus?.globalShortcut?.accelerator || settings.globalShortcut;
  const keys = shortcutKeys(accelerator, isMac);
  const has = (id: string) => apps?.some((a) => a.id === id && a.status === 'connected');
  const ideas = [
    has('agy:gcalendar') && { title: 'Plan my day', prompt: 'Look at my calendar for today and plan my day around it.' },
    has('agy:gmail') && { title: 'Which emails need a reply?', prompt: 'Look through my recent email and tell me which ones need a reply from me. Draft the replies, but don’t send anything.' },
    (!isMac || permissions?.screenRecording) && { title: 'What’s on my screen?', prompt: 'Take a look at my screen and tell me what I have open.' },
    { title: 'Sort my Downloads', prompt: 'Look at my Downloads folder and suggest how to sort it. Don’t move anything until I say so.' },
    { title: 'Find me a good desk lamp', prompt: 'Find three well-reviewed desk lamps under $80, compare them, and tell me which one you would pick.' },
  ].filter((x): x is { title: string; prompt: string } => Boolean(x)).slice(0, 3);

  const shown = name.trim() || 'Nimbus';
  const mood: CloudMascotMood = leaving ? 'success' : step === 'connect' ? (connected ? 'success' : 'idle') : step === 'see' ? (allowed ? 'success' : 'searching') : step === 'shortcut' ? (pressed ? 'success' : 'listening') : step === 'task' ? 'listening' : 'idle';
  const title: Record<Step, string> = {
    hello: 'Meet Nimbus',
    connect: connected ? 'You’re connected' : 'First, sign in',
    you: 'Make it yours',
    see: allowed ? `${shown} can see and help` : `Let ${shown} see and help`,
    shortcut: pressed ? 'That’s it' : 'Call it from anywhere',
    apps: 'Which apps do you use?',
    task: `What should ${shown} do first?`,
  };
  const line: Record<Step, string> = {
    hello: 'Bots that get things done on your computer. You ask, they do it.',
    connect: connected ? 'Your bots are ready to work.' : 'Google’s AI runs your bots. You do this once.',
    you: 'Give your first bot a name and a look.',
    see: 'So it can look at what you mean and click for you. Only while it works on something you asked.',
    shortcut: pressed ? 'Press it in any app and the cloud comes to you.' : 'Try it now. Press these keys together.',
    apps: `${shown} can read and write in them for you. What it may do alone is up to you, in Settings.`,
    task: 'Say it like you would to a person.',
  };

  const primary = (label: string, run: () => void, off = false) => <button type="button" disabled={off || busy} onClick={run} className="nimbus-sky-go">{busy ? <Loader2 className="h-4 w-4 animate-spin motion-reduce:animate-none" aria-label="Please wait" /> : label}</button>;
  const later = (label: string, run: () => void) => <button type="button" disabled={busy} onClick={run} className="nimbus-sky-later">{label}</button>;

  const access = [
    { pane: 'screen' as const, title: 'See the screen', why: 'It finds the right window and button.', ok: Boolean(permissions?.screenRecording), stale: permissions?.previouslyGranted?.screenRecording },
    { pane: 'accessibility' as const, title: 'Click and type', why: 'It does the steps, and you can stop it any time.', ok: Boolean(permissions?.accessibility), stale: permissions?.previouslyGranted?.accessibility },
  ];

  const body: Record<Step, React.ReactNode> = {
    hello: primary('Get started', forward),
    connect: <>
      {open && step === 'connect' && <AntigravitySetup single status={antigravity} onRefresh={onRefreshAntigravity} />}
      {connectOnly ? connected && primary('Done', onClose) : connected ? primary('Continue', forward) : later('Do this later', forward)}
    </>,
    you: <>
      <input aria-label="Bot name" autoFocus maxLength={MASCOT_NAME_MAX} value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); void saveYou(); } }} className="nimbus-sky-name" />
      <div role="radiogroup" aria-label="Look" className="grid grid-cols-6 gap-1.5">
        {MASCOT_SHAPES.map((s) => {
          const on = (look?.shape ?? characterOf(botId)) === s.id;
          return <button key={s.id} type="button" role="radio" aria-checked={on} aria-label={s.label} disabled={!botId} onClick={() => botId && setMascotLook(botId, { shape: s.id, color: undefined })} className="nimbus-sky-look"><CloudMascotAvatar bare noBlink size={40} look={{ shape: s.id }} /></button>;
        })}
      </div>
      {primary('Continue', () => void saveYou(), !name.trim())}
    </>,
    see: <>
      <ul className="w-full max-w-[440px] space-y-1 text-left">
        {access.map((a) => (
          <li key={a.pane} className="flex min-h-[60px] items-center gap-4">
            <span className="min-w-0 flex-1"><span className="block text-[15px] font-medium text-fg">{a.title}</span><span className="block text-[13px] text-fg/70">{a.why}</span></span>
            {a.ok ? <span className="nimbus-sky-ok" role="status"><Check className="h-4 w-4 stroke-[2.5]" aria-label="Allowed" /></span>
              : <button type="button" onClick={() => { setAsked(a.pane); void (a.stale ? window.nimbus?.resetPrivacyPermission?.(a.pane) ?? onOpenPrivacy(a.pane) : onOpenPrivacy(a.pane)); }} className="nimbus-sky-pill">Allow</button>}
          </li>
        ))}
      </ul>
      {asked && !allowed && <p role="status" className="max-w-[46ch] text-[13px] text-fg/70">
        Turn on Nimbus in the list that opened.{asked === 'screen' && !permissions?.screenRecording && window.nimbus?.relaunchApp && <> Your Mac may want a restart of Nimbus for this one. <button type="button" onClick={() => void window.nimbus?.relaunchApp?.()} className="font-medium text-fg underline underline-offset-2">Restart now</button></>}
      </p>}
      {allowed ? primary('Continue', forward) : later('Do this later', forward)}
    </>,
    shortcut: <>
      <div className="flex items-center gap-3 py-1" aria-label={keys.join(' ')} role="img">
        {choosing ? <span className="nimbus-sky-key px-6 text-[17px]">Press new keys…</span> : keys.map((k, i) => <kbd key={`${k}${i}`} data-down={pressed ? '' : undefined} className="nimbus-sky-key" style={{ transitionDelay: `${i * 50}ms` }}>{k}</kbd>)}
      </div>
      {primary('Continue', forward)}
      {later(choosing ? 'Keep the old one' : 'Use other keys', () => { setPressed(false); setChoosing((v) => !v); })}
    </>,
    apps: <>
      {apps === null ? <Loader2 className="h-5 w-5 animate-spin text-fg/60 motion-reduce:animate-none" aria-label="Loading apps" /> : (
        <div className="grid grid-cols-3 gap-x-6 gap-y-4">
          {everyday(apps).map((app) => {
            const on = app.status === 'connected';
            return (
              <button key={app.id} type="button" aria-pressed={on} disabled={Boolean(adding)} onClick={() => void useApp(app)} aria-label={`${on ? 'Added' : app.status === 'needs-sign-in' ? 'Sign in to' : 'Add'} ${app.name}`} className="nimbus-sky-app">
                <span className="relative">
                  <ConnectorLogo name={app.name} logo={app.logo} size={52} />
                  {(on || adding === app.id) && <span className="nimbus-sky-ok absolute -bottom-1.5 -right-1.5 scale-[0.8]">{on ? <Check className="h-4 w-4 stroke-[2.5]" aria-hidden /> : <Loader2 className="h-4 w-4 animate-spin motion-reduce:animate-none" aria-hidden />}</span>}
                </span>
                <span className="text-[13px] text-fg">{app.name}</span>
              </button>
            );
          })}
        </div>
      )}
      {apps !== null && !everyday(apps).length && <p className="text-[13px] text-fg/70">Apps could not be loaded right now. You’ll find them in Settings.</p>}
      {primary('Continue', forward)}
    </>,
    task: <>
      <form onSubmit={(e) => { e.preventDefault(); if (task.trim()) void land(task.trim()); }} className="nimbus-sky-ask">
        <input aria-label="First task" autoFocus value={task} disabled={!canAnswer || busy} onChange={(e) => setTask(e.target.value)} placeholder="Ask for anything" className="min-w-0 flex-1 bg-transparent text-[15px] text-fg outline-none placeholder:text-fg-muted" />
        <button type="submit" aria-label="Send" disabled={!task.trim() || !canAnswer || busy} className="grid h-9 w-9 shrink-0 cursor-pointer place-items-center rounded-full bg-accent text-on-accent transition disabled:opacity-35"><ArrowUp className="h-[18px] w-[18px] stroke-[2.25]" aria-hidden /></button>
      </form>
      {canAnswer
        ? <div className="flex flex-wrap justify-center gap-2">{ideas.map((i) => <button key={i.title} type="button" disabled={busy} onClick={() => void land(i.prompt)} className="nimbus-sky-pill">{i.title}</button>)}</div>
        : <p className="flex items-center gap-3 text-[13px] text-fg">Sign in first, so {shown} can answer.<button type="button" onClick={() => { setSkip((s) => s.filter((x) => x !== 'connect')); go('connect'); }} className="nimbus-sky-pill">Sign in</button></p>}
      {later('Just look around', () => void land())}
    </>,
  };

  return (
    <dialog ref={ref} aria-label={connectOnly ? 'Connect Nimbus' : 'Welcome to Nimbus'} onCancel={(e) => { e.preventDefault(); if (!choosing) onClose(); }} data-leaving={leaving ? '' : undefined} className="nimbus-welcome">
      {open && <>
        <Sky step={leaving ? 'land' : step} depth={connectOnly ? 0.5 : at / Math.max(1, steps.length - 1)} />
        <div className="nimbus-welcome-drag" aria-hidden />
        <button type="button" onClick={onClose} aria-label="Finish later" title="Finish later" className="nimbus-welcome-close"><X className="h-4 w-4" aria-hidden /></button>
        <div className="nimbus-welcome-stage" data-step={step}>
          <div className="nimbus-welcome-fall">
            {step === 'hello' && !leaving && COMPANY.map(([shape, x, y, size], i) => (
              <span key={shape} className="nimbus-welcome-company" style={{ left: `calc(50% + ${x}px)`, top: `calc(50% + ${y}px)`, marginLeft: -size / 2, marginTop: -size / 2, animationDelay: `${260 + i * 90}ms, ${-i * 1.3}s` }}><CloudMascotAvatar bare size={size} look={{ shape: shape as never }} mood={i % 2 ? 'success' : 'idle'} /></span>
            ))}
            <span key={step} className="nimbus-welcome-hero"><span className="nimbus-welcome-sway"><CloudMascotAvatar bare interactive size={step === 'hello' ? 176 : 112} look={look ?? getMascotLook(botId)} seed={botId} mood={mood} /></span></span>
          </div>
          <div key={`${step}-text`} className="nimbus-welcome-text">
            <h1 ref={titleRef} tabIndex={-1}>{title[step]}</h1>
            <p>{line[step]}</p>
            <div className="nimbus-welcome-body">
              {body[step]}
              {error && <p role="status" className="max-w-[46ch] text-[13px] text-fg">{error}</p>}
            </div>
          </div>
        </div>
        {!connectOnly && step !== 'hello' && (
          <div className="nimbus-welcome-foot">
            <button type="button" disabled={busy} onClick={() => go(steps[at - 1] ?? 'hello')} className="nimbus-sky-later">Back</button>
            <div role="progressbar" aria-label="Setup" aria-valuemin={1} aria-valuemax={steps.length - 1} aria-valuenow={at} className="flex items-center gap-1.5">
              {steps.slice(1).map((s, i) => <span key={s} data-on={i + 1 <= at ? '' : undefined} className="nimbus-welcome-dot" />)}
            </div>
            <span className="w-14" aria-hidden />
          </div>
        )}
      </>}
    </dialog>
  );
};
