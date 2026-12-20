import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  X,
  AlertTriangle,
  Check,
  Sparkles,
  ArrowRight,
  ArrowLeft,
  Play,
  RefreshCw,
  MessageSquare,
  Layers,
  Cloud,
  Search,
  Keyboard,
  Move,
  FileUp,
  ShieldCheck,
  Monitor,
  Terminal,
  Pencil,
  GripVertical,
} from 'lucide-react';
import type {
  AntigravityStatus,
  HotkeyStatus,
  InstallStatus,
  NimbusSettings,
  PermissionsStatus,
} from '../types';
import { BOT_TEMPLATES } from '../../shared/bot-templates.ts';
import { getMascotLook } from '../mascot/looks';
import { CloudMascotAvatar } from './CloudMascotAvatar';
import { DraggableMascot } from './DraggableMascot';
import { tint } from './BotAvatar';
import { Skeleton } from './Skeleton';
import { ConnectorLogo } from './ConnectorLogo';
import { AntigravitySetup } from './AntigravitySetup';
import type { ConnectorCatalogEntry } from '../types';

interface Props {
  open: boolean;
  /** Only the connecting step, for someone who finished setup without it. */
  connectOnly?: boolean;
  onClose: () => void;
  platform: string;
  settings: NimbusSettings;
  install: InstallStatus | null;
  permissions: PermissionsStatus | null;
  hotkeyStatus: HotkeyStatus | null;
  antigravity: AntigravityStatus | null;
  onInstallApp: () => Promise<void>;
  onUpdateHotkeys: (payload: { globalShortcut?: string; studioShortcut?: string }) => Promise<void>;
  onToggleLoginItem: (enabled: boolean) => Promise<void>;
  onRefreshPermissions: () => Promise<void>;
  onOpenPrivacy: (pane: 'accessibility' | 'screen') => Promise<void>;
  onRegisterAntigravity: () => Promise<void>;
  onRefreshAntigravity: () => Promise<void>;
  onRunLiveTest: () => Promise<string>;
  onCompleteOnboarding: () => Promise<void>;
  /** Adds the bot and returns where its first thread lives, so the starter prompt runs on it. */
  onAddBotTemplate?: (templateId: string) => Promise<AddedBot | void>;
  /** Runs a starter prompt; with a target, on that bot's thread instead of the active one. */
  onTryPrompt?: (prompt: string, target?: AddedBot) => void;
}

export interface AddedBot {
  projectId: string;
  threadId: string;
}

const TOTAL_STEPS = 6;

type IntroStep = 'connect' | 'name' | 'apps' | 'task';
const introTitles: Record<IntroStep, string> = {
  connect: 'Connect Antigravity',
  name: 'Name your bot',
  apps: 'Connect your apps',
  task: 'Try one task',
};

/** The apps most people use, offered first. Everything else is in Settings. */
const EVERYDAY_APPS = ['agy:gmail', 'agy:gcalendar', 'agy:gdrive', 'agy:gdocs', 'agy:notion', 'agy:trello', 'agy:dropbox', 'agy:canva'];

function introApps(list: ConnectorCatalogEntry[]): ConnectorCatalogEntry[] {
  return EVERYDAY_APPS.flatMap((id) => list.filter((app) => app.id === id && (app.connectable || app.status === 'connected' || app.status === 'needs-sign-in'))).slice(0, 5);
}

const STARTER_PROMPTS = [
  {
    title: 'See what’s on my screen',
    desc: 'Take a quick look and summarize what is open.',
    prompt: 'Take a quick look at my screen and summarize what I have open.',
  },
  {
    title: 'Check connected apps',
    desc: 'See your connected apps.',
    prompt: 'Which apps are connected right now?',
  },
  {
    title: 'Organize my open apps',
    desc: 'Show running apps and open windows cleanly.',
    prompt: 'List my running apps and open windows.',
  },
];

function formatShortcutKeys(accelerator: string, isMac: boolean): string[] {
  const raw = accelerator.trim();
  if (!raw) return isMac ? ['⌘', 'I'] : ['Ctrl', 'I'];
  return raw
    .split('+')
    .map((part) => part.trim())
    .filter(Boolean)
    .map((part) => {
      const lower = part.toLowerCase();
      if (lower === 'commandorcontrol' || lower === 'cmdorctrl') return isMac ? '⌘' : 'Ctrl';
      if (lower === 'command' || lower === 'cmd' || lower === 'meta' || lower === 'super') {
        return isMac ? '⌘' : 'Win';
      }
      if (lower === 'control' || lower === 'ctrl') return isMac ? '⌃' : 'Ctrl';
      if (lower === 'alt' || lower === 'option') return isMac ? '⌥' : 'Alt';
      if (lower === 'shift') return isMac ? '⇧' : 'Shift';
      if (part.length === 1) return part.toUpperCase();
      return part;
    });
}

export const InstallWizardModal: React.FC<Props> = ({
  open,
  connectOnly = false,
  onClose,
  platform,
  settings,
  install,
  permissions,
  hotkeyStatus,
  antigravity,
  onInstallApp,
  onUpdateHotkeys,
  onToggleLoginItem,
  onRefreshPermissions,
  onOpenPrivacy,
  onRegisterAntigravity,
  onRefreshAntigravity,
  onRunLiveTest,
  onCompleteOnboarding,
  onAddBotTemplate,
  onTryPrompt,
}) => {
  const ref = useRef<HTMLDialogElement>(null);
  const primaryBtnRef = useRef<HTMLButtonElement>(null);
  const titleRef = useRef<HTMLHeadingElement>(null);

  const [simple, setSimple] = useState(true);
  const needsAntigravity = settings.provider === 'antigravity-pro' || settings.provider === 'cli-agy';
  /** The quick setup's steps. Connecting comes first: nothing else works without it. */
  const introSteps: IntroStep[] = connectOnly ? ['connect'] : needsAntigravity ? ['connect', 'name', 'apps', 'task'] : ['name', 'apps', 'task'];
  const [savedStep, setIntroStep] = useState(0);
  // The list gets shorter when another engine is chosen halfway
  const introStep = Math.min(savedStep, introSteps.length - 1);
  const introKey = introSteps[introStep] ?? 'task';
  const [botName, setBotName] = useState('Nimbus');
  const [introTarget, setIntroTarget] = useState<AddedBot>();
  const [introProjectId, setIntroProjectId] = useState<string>();
  const [introBusy, setIntroBusy] = useState(false);
  const [introLoaded, setIntroLoaded] = useState(false);
  const [introError, setIntroError] = useState('');
  const [connectingApp, setConnectingApp] = useState('');
  const [apps, setApps] = useState<ConnectorCatalogEntry[] | null>(null);
  useEffect(() => {
    if (!open) return;
    let live = true;
    setIntroLoaded(false);
    window.nimbus?.getBootstrap().then(({ state }) => {
      if (!live) return;
      const bot = state.projects.find(p => p.id === state.activeProjectId) || state.projects[0];
      if (bot) { setBotName(bot.name); setIntroProjectId(bot.id); }
      const thread = state.threads.find(t => t.id === state.activeThreadId && t.projectId === bot?.id) || state.threads.find(t => t.projectId === bot?.id && !t.team);
      if (bot && thread) setIntroTarget({ projectId: bot.id, threadId: thread.id });
      setIntroLoaded(true);
    }).catch(() => { if (live) setIntroError('Could not load your bot. Try opening setup again.'); });
    return () => { live = false; };
  }, [open]);
  useEffect(() => {
    if (!open || !simple || introKey !== 'apps') return;
    let live = true;
    const api = window.nimbus;
    if (!api?.getConnectorCatalog) { setApps([]); return; }
    const load = () => api.getConnectorCatalog!().then(list => { if (live) setApps(list); });
    load().catch(() => { if (live) setApps([]); });
    // Logos and sign-ins come in a moment later
    const again = () => { void load().catch(() => {}); };
    const unsub = api.onConnectorsUpdated?.(again);
    const timer = window.setTimeout(again, 1500);
    return () => { live = false; unsub?.(); window.clearTimeout(timer); };
  }, [open, simple, introKey]);
  const saveIntroName = async () => {
    const api = window.nimbus;
    if (!api || !introLoaded || !botName.trim() || introBusy) return;
    setIntroBusy(true); setIntroError('');
    try {
      if (introProjectId) await api.updateProject(introProjectId, { name: botName.trim() });
      else { const { project, thread } = await api.createProject({ name: botName.trim() }); setIntroProjectId(project.id); setIntroTarget({ projectId: project.id, threadId: thread.id }); }
      setIntroStep(step => step + 1);
    } catch { setIntroError('Could not save the name. Try again.'); }
    finally { setIntroBusy(false); }
  };
  const connectIntroApp = async (id: string) => {
    if (!window.nimbus?.connectConnector || introBusy) return;
    setIntroBusy(true); setConnectingApp(id); setIntroError('');
    try {
      const result = await window.nimbus.connectConnector(id);
      if (!result.ok) throw new Error();
      setApps(await window.nimbus.getConnectorCatalog?.() || []);
    } catch { setIntroError('Could not connect that app. Try again, or connect it later in Settings.'); }
    finally { setIntroBusy(false); setConnectingApp(''); }
  };
  const signInIntroApp = async (id: string) => {
    if (introBusy) return;
    setIntroBusy(true); setIntroError('');
    try {
      const res = await window.nimbus?.signInConnector?.(id);
      setIntroError(res?.ok ? 'Finish signing in with your browser, then come back here.' : res?.error || 'Could not open the sign-in. You can do it later in Settings.');
    } catch { setIntroError('Could not open the sign-in. You can do it later in Settings.'); }
    finally { setIntroBusy(false); }
  };
  const finishIntro = async (prompt?: string) => {
    if (introBusy || (prompt && !canTryTask)) return;
    setIntroBusy(true); setIntroError('');
    try { await onCompleteOnboarding(); onClose(); if (prompt) onTryPrompt?.(prompt, introTarget); }
    catch { setIntroError('Could not finish setup. Try again.'); }
    finally { setIntroBusy(false); }
  };
  const [step, setStep] = useState(0);
  const [slideDir, setSlideDir] = useState<'forward' | 'back'>('forward');
  const [connecting, setConnecting] = useState(false);
  const [addingBotId, setAddingBotId] = useState<string | null>(null);
  /** Template the user has selected on step 4 (not added until they continue). */
  const [pickedBotId, setPickedBotId] = useState<string | null>(null);
  /** Templates already added in this wizard run, so going back never adds a duplicate. */
  const [addedBots, setAddedBots] = useState<Record<string, AddedBot>>({});
  /** Furthest step reached; the progress segments only allow going back to visited steps. */
  const [maxStep, setMaxStep] = useState(0);

  // Drag-and-drop (Bich): drag the mascot on Welcome, drag a bot onto the team dock, drag a prompt onto Nimbus.
  // Live x/y/tilt are written straight to dragGhostRef in rAF, so a pointer move causes no React re-render.
  const teamDockRef = useRef<HTMLDivElement>(null);
  const promptDockRef = useRef<HTMLDivElement>(null);
  const [triedDragMascot, setTriedDragMascot] = useState(false);
  const [mascotDragging, setMascotDragging] = useState(false);
  const [dragCard, setDragCard] = useState<{
    kind: 'bot' | 'prompt';
    id: string;
    label: string;
    accent?: string;
    overTarget: boolean;
  } | null>(null);
  const dragGhostRef = useRef<HTMLDivElement>(null);
  const suppressClickUntilRef = useRef(0);
  const pickTemplateRef = useRef<(id: string) => Promise<void>>(async () => {});
  const runStarterRef = useRef<(prompt: string) => Promise<void>>(async () => {});
  const dragSessionRef = useRef<{
    active: boolean;
    moved: boolean;
    kind: 'bot' | 'prompt';
    id: string;
    label: string;
    prompt?: string;
    accent?: string;
    startX: number;
    startY: number;
    latestX: number;
    latestY: number;
    prevFrameX: number;
    tilt: number;
    overTarget: boolean;
    rafId: number | null;
  } | null>(null);

  useEffect(() => {
    const isOverEl = (el: HTMLElement | null, x: number, y: number): boolean => {
      if (!el) return false;
      const r = el.getBoundingClientRect();
      return x >= r.left - 12 && x <= r.right + 12 && y >= r.top - 12 && y <= r.bottom + 12;
    };

    const updateGhost = () => {
      const s = dragSessionRef.current;
      if (!s || !s.active) return;
      if (s.moved && dragGhostRef.current) {
        const vx = s.latestX - s.prevFrameX;
        s.prevFrameX = s.latestX;
        s.tilt = s.tilt * 0.65 + Math.max(-12, Math.min(12, vx * 0.55)) * 0.35;
        const scale = s.overTarget ? 1.06 : 1.02;
        dragGhostRef.current.style.transform = `translate3d(${s.latestX.toFixed(1)}px, ${s.latestY.toFixed(1)}px, 0) translate(-50%, -50%) scale(${scale}) rotate(${s.tilt.toFixed(2)}deg)`;
      }
      s.rafId = requestAnimationFrame(updateGhost);
    };

    const onMove = (e: PointerEvent) => {
      const s = dragSessionRef.current;
      if (!s || !s.active) return;
      s.latestX = e.clientX;
      s.latestY = e.clientY;
      const justStarted = !s.moved;
      if (justStarted) {
        if (Math.hypot(e.clientX - s.startX, e.clientY - s.startY) <= 6) return;
        s.moved = true;
        s.prevFrameX = e.clientX;
        if (s.rafId === null) s.rafId = requestAnimationFrame(updateGhost);
      }
      const targetEl = s.kind === 'bot' ? teamDockRef.current : promptDockRef.current;
      const overTarget = isOverEl(targetEl, e.clientX, e.clientY);
      if (justStarted || overTarget !== s.overTarget) {
        s.overTarget = overTarget;
        setDragCard({ kind: s.kind, id: s.id, label: s.label, accent: s.accent, overTarget });
      }
    };

    const onUp = (e: PointerEvent) => {
      const s = dragSessionRef.current;
      if (!s || !s.active) return;
      if (s.rafId !== null) cancelAnimationFrame(s.rafId);
      dragSessionRef.current = null;
      setDragCard(null);
      if (!s.moved) return;
      suppressClickUntilRef.current = Date.now() + 220;
      const targetEl = s.kind === 'bot' ? teamDockRef.current : promptDockRef.current;
      if (isOverEl(targetEl, e.clientX, e.clientY)) {
        if (s.kind === 'bot') void pickTemplateRef.current(s.id);
        else if (s.prompt) void runStarterRef.current(s.prompt);
      }
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
      if (dragSessionRef.current?.rafId) cancelAnimationFrame(dragSessionRef.current.rafId);
    };
  }, []);

  const startCardDrag = (
    e: React.PointerEvent,
    payload: { kind: 'bot' | 'prompt'; id: string; label: string; prompt?: string; accent?: string }
  ) => {
    if (e.button !== 0 || addingBotId !== null) return;
    if (dragSessionRef.current?.rafId) cancelAnimationFrame(dragSessionRef.current.rafId);
    dragSessionRef.current = {
      active: true,
      moved: false,
      ...payload,
      startX: e.clientX,
      startY: e.clientY,
      latestX: e.clientX,
      latestY: e.clientY,
      prevFrameX: e.clientX,
      tilt: 0,
      overTarget: false,
      rafId: null,
    };
  };

  // Step 3 (Permissions / system check) state
  const [permPollKey, setPermPollKey] = useState(0);
  const [openedAccessibilityPrivacy, setOpenedAccessibilityPrivacy] = useState(false);
  const [openedScreenPrivacy, setOpenedScreenPrivacy] = useState(false);
  const [resettingPane, setResettingPane] = useState<'accessibility' | 'screen' | null>(null);
  const [installingApp, setInstallingApp] = useState(false);
  const [loginItemEnabled, setLoginItemEnabled] = useState(Boolean(settings.launchAtLogin));
  const [togglingLogin, setTogglingLogin] = useState(false);
  const [testingLive, setTestingLive] = useState(false);
  const [liveTestResult, setLiveTestResult] = useState<{ ok: boolean; text: string } | null>(null);

  // Step 4 (Pick a bot) state
  const [showAllBots, setShowAllBots] = useState(false);
  const [botQuery, setBotQuery] = useState('');

  // Step 5 (Floating cloud) shortcut editor state
  const [editingShortcut, setEditingShortcut] = useState(false);
  const [shortcutDraft, setShortcutDraft] = useState('');
  const [savingShortcut, setSavingShortcut] = useState(false);
  const [shortcutError, setShortcutError] = useState<string | null>(null);

  const isMac = platform === 'darwin';
  const stepLabels = useMemo(
    () => [
      'Welcome',
      'Connect Antigravity',
      isMac ? 'Permissions' : 'System check',
      'Pick a bot',
      'Floating cloud',
      'All set',
    ],
    [isMac]
  );

  // Only a live conversation service means chats will work. `ready` is also true when Antigravity is
  // merely installed, and `mcpRegistered` only means Nimbus is listed in its config.
  const agReady = Boolean(antigravity?.conversationServiceReady);
  const canTryTask = !needsAntigravity || agReady;
  const agMcpRegistered = Boolean(antigravity?.mcpRegistered);
  const pickedBot = pickedBotId ? addedBots[pickedBotId] : undefined;

  const currentAccelerator =
    hotkeyStatus?.globalShortcut?.accelerator ||
    settings.globalShortcut ||
    (isMac ? 'CommandOrControl+I' : 'Ctrl+I');
  const shortcutKeys = useMemo(
    () => formatShortcutKeys(currentAccelerator, isMac),
    [currentAccelerator, isMac]
  );

  useEffect(() => {
    setLoginItemEnabled(Boolean(settings.launchAtLogin));
  }, [settings.launchAtLogin]);

  const goTo = (next: number) => {
    setSlideDir(next >= step ? 'forward' : 'back');
    setStep(next);
    setMaxStep((m) => Math.max(m, next));
  };

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (open && !el.open) {
      // Not connected yet: that is what to fix first
      if (needsAntigravity && !agReady) { setIntroStep(0); setStep(0); setSimple(true); }
      if (connectOnly) { setIntroStep(0); setSimple(true); }
      // Resume where the user left off; a fresh wizard starts at step 1 anyway.
      el.showModal();
      // Start at the heading, not with the close button lit up
      titleRef.current?.focus();
    }
    if (!open && el.open) el.close();
  }, [open]);

  // Focus the primary button whenever the step changes or the dialog opens.
  useEffect(() => {
    if (!open) return;
    const frame = window.requestAnimationFrame(() => {
      primaryBtnRef.current?.focus();
    });
    return () => window.cancelAnimationFrame(frame);
  }, [open, step]);

  // Poll macOS permissions every 3 s while on step 3 (index 2), stopping after 60 s.
  useEffect(() => {
    if (!open || simple || !isMac || step !== 2) return;
    if (permissions?.accessibility && permissions?.screenRecording) return;
    const refreshNow = () => {
      onRefreshPermissions().catch(() => {});
    };
    const onVisibility = () => {
      if (document.visibilityState === 'visible') refreshNow();
    };
    refreshNow();
    const id = window.setInterval(refreshNow, 1500);
    window.addEventListener('focus', refreshNow);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.clearInterval(id);
      window.removeEventListener('focus', refreshNow);
      document.removeEventListener('visibilitychange', onVisibility);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, simple, isMac, step, permissions?.accessibility, permissions?.screenRecording, permPollKey]);

  const checkPermissionsAgain = () => {
    setPermPollKey((k) => k + 1);
    onRefreshPermissions().catch(() => {});
  };

  /** Close without finishing: setup opens again next launch and stays in the header. */
  const closeForNow = () => onClose();

  const skipAndClose = async () => {
    await onCompleteOnboarding();
    onClose();
  };

  const handleConnect = async () => {
    setConnecting(true);
    try {
      await onRegisterAntigravity();
      await onRefreshAntigravity();
    } finally {
      setConnecting(false);
    }
  };

  const handleInstallApp = async () => {
    setInstallingApp(true);
    try {
      await onInstallApp();
    } finally {
      setInstallingApp(false);
    }
  };

  const handleToggleLogin = async () => {
    const next = !loginItemEnabled;
    setTogglingLogin(true);
    setLoginItemEnabled(next);
    try {
      await onToggleLoginItem(next);
    } catch {
      setLoginItemEnabled(!next);
    } finally {
      setTogglingLogin(false);
    }
  };

  const handleLiveTest = async () => {
    setTestingLive(true);
    setLiveTestResult(null);
    try {
      const text = await onRunLiveTest();
      setLiveTestResult({ ok: true, text: text || 'System check passed.' });
    } catch (err) {
      setLiveTestResult({
        ok: false,
        text: err instanceof Error ? err.message : 'Quick test failed.',
      });
    } finally {
      setTestingLive(false);
    }
  };

  /** Selecting a card only marks it; the bot is added when the user continues. */
  const handleSelectTemplate = (templateId: string) => {
    setPickedBotId((cur) => (cur === templateId ? null : templateId));
  };

  /** Adds the bot (once) and moves on. `id` comes from a drop on the team dock; else the selection. */
  const handleContinueFromBots = async (id: string | null = pickedBotId) => {
    if (id) setPickedBotId(id);
    if (!id || addedBots[id] || !onAddBotTemplate) {
      goTo(4);
      return;
    }
    setAddingBotId(id);
    try {
      const added = await onAddBotTemplate(id);
      if (added) setAddedBots((m) => ({ ...m, [id]: added }));
      goTo(4);
    } finally {
      setAddingBotId(null);
    }
  };

  const handleSaveShortcut = async () => {
    const trimmed = shortcutDraft.trim();
    if (!trimmed) {
      setShortcutError('Enter a shortcut such as Ctrl+I or Alt+Space.');
      return;
    }
    setSavingShortcut(true);
    setShortcutError(null);
    try {
      await onUpdateHotkeys({ globalShortcut: trimmed });
      setEditingShortcut(false);
    } catch (err) {
      setShortcutError(err instanceof Error ? err.message : 'Could not update shortcut.');
    } finally {
      setSavingShortcut(false);
    }
  };

  const handleRunStarter = async (prompt: string) => {
    await onCompleteOnboarding();
    onClose();
    onTryPrompt?.(prompt, pickedBot);
  };
  pickTemplateRef.current = (id) => handleContinueFromBots(id);
  runStarterRef.current = handleRunStarter;

  const visibleBots = useMemo(() => {
    const base = showAllBots ? BOT_TEMPLATES : BOT_TEMPLATES.slice(0, 6);
    const q = botQuery.trim().toLowerCase();
    if (!showAllBots || !q) return base;
    return base.filter(
      (t) =>
        t.name.toLowerCase().includes(q) ||
        t.tagline.toLowerCase().includes(q) ||
        t.integrations.some((i) => i.toLowerCase().includes(q))
    );
  }, [showAllBots, botQuery]);

  const systemReady = isMac
    ? Boolean(permissions?.accessibility && permissions?.screenRecording)
    : Boolean(install?.appInstalled);

  const checklist = [
    {
      label: 'Connect Antigravity',
      done: agReady,
      actionLabel: 'Connect',
      targetStep: 1,
    },
    {
      label: isMac ? 'Permissions ready' : 'App ready on Windows',
      done: systemReady,
      actionLabel: isMac ? 'Grant' : 'Set up',
      targetStep: 2,
    },
    {
      label: 'Pick a bot',
      done: Boolean(pickedBotId),
      actionLabel: 'Pick a bot',
      targetStep: 3,
    },
  ];

  const handleDialogKeyDown = (e: React.KeyboardEvent<HTMLDialogElement>) => {
    if (e.key !== 'Enter' || e.shiftKey || e.ctrlKey || e.metaKey || e.altKey) return;
    const target = e.target as HTMLElement | null;
    if (!target) return;
    const tag = target.tagName;
    // Never hijack Enter when typing in an input/textarea or activating another interactive control.
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'BUTTON' || tag === 'A') return;
    e.preventDefault();
    primaryBtnRef.current?.click();
  };

  const stepAnimClass =
    slideDir === 'forward' ? 'animate-nimbus-wizard-forward' : 'animate-nimbus-wizard-back';

  const pickedTemplate = pickedBotId ? BOT_TEMPLATES.find((b) => b.id === pickedBotId) : null;

  return (
    <dialog
      ref={ref}
      aria-label="Nimbus Setup"
      onCancel={(e) => {
        // Esc closes for now; it never marks setup as done.
        e.preventDefault();
        closeForNow();
      }}
      onKeyDown={simple ? undefined : handleDialogKeyDown}
      className="nimbus-dialog nimbus-dialog-wizard max-w-[720px]"
    >
      {simple ? <div className="flex h-[min(680px,calc(100dvh-64px))] flex-col p-7">
        <div className="flex items-center justify-between gap-4"><p className="text-xs text-fg-muted">{connectOnly ? '' : `Step ${introStep + 1} of ${introSteps.length}`}</p><button onClick={closeForNow} aria-label="Close setup (finish later)" title="Finish later" className="rounded-full p-2 hover:bg-hover"><X className="h-4 w-4" /></button></div>
        {!connectOnly && <div role="progressbar" aria-label="Setup progress" aria-valuemin={0} aria-valuemax={introSteps.length} aria-valuenow={introStep + 1} className="mt-3 h-1 overflow-hidden rounded-full bg-hover"><div className="h-full rounded-full bg-fg transition-[width] motion-reduce:transition-none" style={{ width: `${(introStep + 1) / introSteps.length * 100}%` }} /></div>}
        <div key={introKey} className="nimbus-enter-fade -mx-2 min-h-0 flex-1 overflow-y-auto px-2 pb-4 pt-8">
          <CloudMascotAvatar bare size={72} look={getMascotLook(introProjectId)} seed={introProjectId} mood={introKey === 'task' ? 'success' : 'idle'} className="mb-5" />
          <h2 ref={titleRef} tabIndex={-1} className="mb-2 text-2xl font-semibold text-fg outline-none">{introTitles[introKey]}</h2>
          {introKey === 'connect' && <>
            <p className="mb-5 text-sm text-fg-muted">Google’s AI runs your bots. You set it up once.</p>
            {open && <AntigravitySetup status={antigravity} onRefresh={onRefreshAntigravity} />}
          </>}
          {introKey !== 'connect' && needsAntigravity && !agReady && <div role="status" className="mb-5 flex items-center justify-between gap-3">
            <p className="flex min-w-0 items-center gap-2.5 text-xs text-fg"><AlertTriangle className="h-4 w-4 shrink-0 stroke-2 text-warning-text" aria-hidden /><span>Antigravity isn’t connected, so your bots can’t answer yet.</span></p>
            <button onClick={() => { setIntroError(''); setIntroStep(0); }} className="shrink-0 rounded-full border border-hairline bg-surface px-3 py-1.5 text-xs font-medium text-fg hover:bg-hover">Connect</button>
          </div>}

          {introKey === 'name' && <><p className="mb-6 text-sm text-fg-muted">You can change it any time.</p><label className="block text-sm text-fg"><span className="sr-only">Bot name</span><input autoFocus disabled={!introLoaded || introBusy} maxLength={80} value={botName} onChange={e => setBotName(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); void saveIntroName(); } }} className="block w-full rounded-xl bg-hover px-4 py-3 text-base text-fg focus:outline-none focus:ring-2 focus:ring-accent" /></label></>}
          {introKey === 'apps' && <>
            <p className="mb-4 text-sm text-fg-muted">Pick any you use. If one needs a sign-in, your bot asks the first time. You’ll find more in Settings.</p>
            {apps === null ? <Skeleton avatar lines={3} label="Loading apps" /> : <ul>{introApps(apps).map(app => {
              const added = app.status === 'connected';
              const signIn = app.status === 'needs-sign-in' && Boolean(window.nimbus?.signInConnector);
              return <li key={app.id} className="flex min-h-[52px] items-center gap-3">
                <ConnectorLogo name={app.name} logo={app.logo} size={32} />
                <span className="min-w-0 flex-1 truncate text-sm text-fg">{app.name}</span>
                {added
                  ? <span className="inline-flex items-center gap-1 px-3 text-xs text-success-text"><Check className="h-3.5 w-3.5" aria-hidden />Added</span>
                  : <button disabled={introBusy} onClick={() => void (signIn ? signInIntroApp(app.id) : connectIntroApp(app.id))} aria-label={`${signIn ? 'Sign in to' : 'Add'} ${app.name}`} className="rounded-full bg-hover px-3.5 py-1.5 text-xs font-medium text-fg disabled:opacity-50">{connectingApp === app.id ? 'Adding…' : signIn ? 'Sign in' : 'Add'}</button>}
              </li>;
            })}</ul>}
            {apps !== null && introApps(apps).length === 0 && <p className="text-sm text-fg-muted">Apps could not be loaded right now. You can add them later in Settings.</p>}
          </>}
          {introKey === 'task' && <><p className="mb-5 text-sm text-fg-muted">Pick one to start your first chat.</p><div className="-mx-3">{STARTER_PROMPTS.map(task => <button key={task.title} disabled={introBusy || !onTryPrompt || !canTryTask} onClick={() => void finishIntro(task.prompt)} className="block w-full rounded-xl px-3 py-2.5 text-left text-sm text-fg hover:bg-hover disabled:opacity-50"><span className="block font-medium">{task.title}</span><span className="text-xs text-fg-muted">{task.desc}</span></button>)}</div></>}
          {introError && <p role="status" className="mt-4 text-sm text-fg-muted">{introError}</p>}
        </div>
        <div className="flex items-center justify-between gap-3 pt-3">
          <button disabled={introBusy || introStep === 0} onClick={() => { setIntroError(''); setIntroStep(s => s - 1); }} className={`rounded-full px-4 py-2 text-sm text-fg hover:bg-hover ${introStep === 0 ? 'invisible' : ''}`}>Back</button>
          <div className="flex items-center gap-2">
            {!connectOnly && (introKey === 'apps' || (introKey === 'connect' && !agReady)) && <button disabled={introBusy} onClick={() => { setIntroError(''); setIntroStep(s => s + 1); }} className="rounded-full px-4 py-2 text-sm text-fg-muted hover:bg-hover hover:text-fg">{introKey === 'connect' ? 'Set up later' : 'Skip for now'}</button>}
            <button disabled={introBusy || (introKey === 'connect' && !agReady && !connectOnly) || (introKey === 'name' && (!introLoaded || !botName.trim()))} onClick={() => { if (connectOnly) onClose(); else if (introKey === 'name') void saveIntroName(); else if (introKey === 'task') void finishIntro(); else { setIntroError(''); setIntroStep(s => s + 1); } }} className="rounded-full bg-fg px-5 py-2 text-sm text-canvas disabled:opacity-50">{introBusy ? 'Please wait…' : connectOnly ? (agReady ? 'Done' : 'Close') : introKey === 'task' ? (canTryTask ? 'Finish' : 'Finish without connecting') : 'Next'}</button>
          </div>
        </div>
        {!connectOnly && <button onClick={() => setSimple(false)} className="mx-auto mt-4 text-xs text-fg-muted hover:text-fg">More setup</button>}
      </div> : <><button onClick={() => setSimple(true)} className="m-4 text-sm text-fg-muted underline">Back to quick setup</button>
      <div className="flex min-h-[560px] flex-col overflow-x-hidden">
        {/* Top bar: Step N of 6 · label | 6-segment progress bar | Close (finish later) */}
        <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-4 border-b border-hairline px-8 py-4">
          <span className="text-xs font-medium text-fg-muted truncate">
            Step {step + 1} of {TOTAL_STEPS} · {stepLabels[step]}
          </span>

          <div
            className="flex items-center gap-1.5"
            role="tablist"
            aria-label="Setup steps"
          >
            {stepLabels.map((label, idx) => {
              const isCurrent = step === idx;
              const isDone = idx < step;
              const canVisit = idx <= maxStep;
              return (
                <button
                  key={label}
                  type="button"
                  role="tab"
                  aria-selected={isCurrent}
                  aria-label={`Step ${idx + 1}: ${label}`}
                  title={`Step ${idx + 1}: ${label}`}
                  disabled={!canVisit}
                  onClick={() => goTo(idx)}
                  className={`h-1.5 w-8 rounded-full transition duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-1 ${
                    canVisit ? 'cursor-pointer' : 'cursor-default'
                  } ${
                    isCurrent
                      ? 'bg-accent'
                      : isDone
                        ? 'bg-fg-muted'
                        : idx <= maxStep
                          ? 'bg-fg-faint'
                          : 'bg-hover'
                  }`}
                />
              );
            })}
          </div>

          <div className="flex justify-end">
            <button
              type="button"
              onClick={closeForNow}
              aria-label="Close setup (finish later)"
              title="Finish later"
              className="flex h-8 w-8 items-center justify-center rounded-full text-fg-muted hover:bg-hover hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent transition cursor-pointer"
            >
              <X className="h-4 w-4 stroke-[1.75]" />
            </button>
          </div>
        </div>

        {/* Step body */}
        <div
          key={step}
          className={`flex flex-1 flex-col justify-between px-8 py-7 ${stepAnimClass}`}
        >
          {/* STEP 0: Welcome */}
          {step === 0 && (
            <>
              <div className="flex flex-1 flex-col items-center justify-center space-y-6 text-center">
                <div className="flex flex-col items-center gap-2">
                  <DraggableMascot
                    mode="spring-back"
                    maxRadius={90}
                    ariaLabel="Drag Nimbus around to try its floating physics"
                    onDragStart={() => setMascotDragging(true)}
                    onDragEnd={(info) => {
                      setMascotDragging(false);
                      if (info.distance >= 20) setTriedDragMascot(true);
                    }}
                  >
                    <CloudMascotAvatar
                      mood={mascotDragging ? 'speaking' : triedDragMascot ? 'success' : 'idle'}
                      size={120}
                      interactive
                      hovered={mascotDragging}
                    />
                  </DraggableMascot>
                  <span
                    className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-medium transition ${
                      triedDragMascot
                        ? 'border-success/40 bg-success-tint text-success-text'
                        : 'border-hairline bg-raised text-fg-muted'
                    }`}
                  >
                    {triedDragMascot ? (
                      <>
                        <Check className="h-3 w-3 stroke-[2.5]" />
                        Nice flight. Drag Nimbus to any corner of your screen
                      </>
                    ) : (
                      'Try grabbing & dragging Nimbus around'
                    )}
                  </span>
                </div>
                <div className="space-y-2 max-w-md">
                  <h2 className="text-2xl font-semibold tracking-tight text-fg">Meet Nimbus</h2>
                  <p className="text-sm text-fg-muted">
                    Your AI that lives on your desktop and works with your apps.
                  </p>
                </div>

                <div className="grid w-full grid-cols-1 gap-3 pt-2 text-left sm:grid-cols-3">
                  <div className="rounded-2xl border border-hairline bg-raised p-4 space-y-2">
                    <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-accent-tint text-accent-text">
                      <MessageSquare className="h-4 w-4 stroke-[1.75]" />
                    </span>
                    <div className="text-sm font-semibold text-fg">Chat &amp; ask</div>
                    <p className="text-xs text-fg-muted">
                      Ask questions, draft replies, and organize work without switching tabs.
                    </p>
                  </div>

                  <div className="rounded-2xl border border-hairline bg-raised p-4 space-y-2">
                    <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-success-tint text-success-text">
                      <Layers className="h-4 w-4 stroke-[1.75]" />
                    </span>
                    <div className="text-sm font-semibold text-fg">Works with your apps</div>
                    <p className="text-xs text-fg-muted">
                      Connects to your local tools, files, and Antigravity integrations safely.
                    </p>
                  </div>

                  <div className="rounded-2xl border border-hairline bg-raised p-4 space-y-2">
                    <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-warning-tint text-warning-text">
                      <Cloud className="h-4 w-4 stroke-[1.75]" />
                    </span>
                    <div className="text-sm font-semibold text-fg">Floating cloud</div>
                    <p className="text-xs text-fg-muted">
                      Summon Nimbus from any window with one shortcut or drop files onto it.
                    </p>
                  </div>
                </div>
              </div>

              <div className="flex items-center justify-between pt-6">
                <button
                  type="button"
                  onClick={() => void skipAndClose()}
                  className="rounded-full px-3 py-1.5 text-sm font-medium text-fg-muted hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent transition cursor-pointer"
                >
                  Skip for now
                </button>
                <button
                  ref={primaryBtnRef}
                  type="button"
                  onClick={() => goTo(1)}
                  className="inline-flex items-center gap-2 rounded-full bg-accent px-6 py-2.5 text-sm font-semibold text-on-accent hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 transition cursor-pointer"
                >
                  <span>Get started</span>
                  <ArrowRight className="h-4 w-4 stroke-[1.75]" />
                </button>
              </div>
            </>
          )}

          {/* STEP 1: Connect Antigravity */}
          {step === 1 && (
            <>
              <div className="space-y-5">
                <div className="space-y-1">
                  <h2 className="text-2xl font-semibold tracking-tight text-fg">
                    Connect Antigravity
                  </h2>
                  <p className="text-sm text-fg-muted">
                    Nimbus uses your signed-in Antigravity account and connected tools automatically.
                  </p>
                </div>

                {open && <AntigravitySetup status={antigravity} onRefresh={onRefreshAntigravity} />}

                <ol className="space-y-2.5">
                  <li className="flex items-center justify-between gap-4 rounded-2xl border border-hairline bg-raised px-4 py-3.5">
                    <div className="flex items-center gap-3 min-w-0">
                      <span
                        className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-semibold ${
                          agMcpRegistered
                            ? 'bg-success-tint text-success-text'
                            : 'bg-surface border border-hairline text-fg'
                        }`}
                      >
                        {agMcpRegistered ? <Check className="h-4 w-4 stroke-[2.25]" /> : '+'}
                      </span>
                      <div className="min-w-0">
                        <div className="text-sm font-medium text-fg">Nimbus tools in Antigravity <span className="font-normal text-fg-muted">· optional</span></div>
                        <div className="text-xs text-fg-muted">
                          {agMcpRegistered
                            ? 'Nimbus is registered with Antigravity.'
                            : 'Registers Nimbus tools in your Antigravity config.'}
                        </div>
                      </div>
                    </div>
                    <button
                      type="button"
                      disabled={connecting}
                      onClick={() => void handleConnect()}
                      className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-hairline bg-surface px-4 py-2 text-xs font-semibold text-fg hover:bg-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent transition cursor-pointer disabled:opacity-60"
                    >
                      <Sparkles className="h-3.5 w-3.5 stroke-[1.75]" />
                      {connecting ? 'Connecting…' : agMcpRegistered ? 'Re-sync' : 'Connect Nimbus'}
                    </button>
                  </li>

                </ol>
              </div>

              <div className="flex items-center justify-between gap-4 pt-6">
                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    onClick={() => goTo(0)}
                    className="inline-flex items-center gap-1.5 rounded-full px-3.5 py-2 text-sm font-medium text-fg-muted hover:bg-hover hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent transition cursor-pointer"
                  >
                    <ArrowLeft className="h-4 w-4 stroke-[1.75]" /> Back
                  </button>
                  <button
                    type="button"
                    onClick={() => void skipAndClose()}
                    className="rounded-full px-2.5 py-1.5 text-xs font-medium text-fg-muted hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent transition cursor-pointer"
                  >
                    Skip for now
                  </button>
                </div>

                <div className="flex items-center gap-3">
                  {!agReady && (
                    <span className="text-xs text-fg-muted">
                      You can connect later in Settings
                    </span>
                  )}
                  <button
                    ref={primaryBtnRef}
                    type="button"
                    onClick={() => goTo(2)}
                    className="inline-flex items-center gap-2 rounded-full bg-accent px-6 py-2.5 text-sm font-semibold text-on-accent hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 transition cursor-pointer"
                  >
                    <span>Continue</span>
                    <ArrowRight className="h-4 w-4 stroke-[1.75]" />
                  </button>
                </div>
              </div>
            </>
          )}

          {/* STEP 2: Permissions / System check */}
          {step === 2 && (
            <>
              <div className="space-y-5">
                <div className="space-y-1">
                  <h2 className="text-2xl font-semibold tracking-tight text-fg">
                    {isMac ? 'Permissions' : 'System check'}
                  </h2>
                  <p className="text-sm text-fg-muted">
                    {isMac
                      ? 'Grant macOS permissions so Nimbus can see your screen and help with open apps.'
                      : 'Finish setting up Nimbus on Windows and run a quick check.'}
                  </p>
                </div>

                <div className="space-y-2.5">
                  {isMac ? (
                    <>
                      {/* macOS Accessibility */}
                      <div className="rounded-2xl border border-hairline bg-raised px-4 py-3.5 space-y-2.5">
                        <div className="flex items-center justify-between gap-4">
                          <div className="flex items-center gap-3 min-w-0">
                            <span
                              className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${
                                permissions?.accessibility
                                  ? 'bg-success-tint text-success-text'
                                  : 'bg-surface border border-hairline text-fg-muted'
                              }`}
                            >
                              {permissions?.accessibility ? (
                                <Check className="h-4 w-4 stroke-[2.25]" />
                              ) : (
                                <ShieldCheck className="h-4 w-4 stroke-[1.75]" />
                              )}
                            </span>
                            <div className="min-w-0">
                              <div className="text-sm font-semibold text-fg">Accessibility</div>
                              <div className="text-xs text-fg-muted">
                                {permissions?.accessibility
                                  ? 'Granted'
                                  : permissions?.previouslyGranted?.accessibility
                                    ? 'Previously allowed — macOS needs a quick refresh after the update.'
                                    : 'Lets Nimbus interact with windows when you ask.'}
                              </div>
                            </div>
                          </div>
                          {permissions?.accessibility ? (
                            <span className="rounded-full bg-success-tint px-3 py-1 text-xs font-semibold text-success-text">
                              Granted
                            </span>
                          ) : (
                            <div className="flex shrink-0 items-center gap-2">
                              {(permissions?.previouslyGranted?.accessibility || openedAccessibilityPrivacy) &&
                                window.nimbus?.resetPrivacyPermission && (
                                  <button
                                    type="button"
                                    disabled={resettingPane === 'accessibility'}
                                    onClick={async () => {
                                      setResettingPane('accessibility');
                                      setOpenedAccessibilityPrivacy(true);
                                      try {
                                        await window.nimbus?.resetPrivacyPermission?.('accessibility');
                                      } finally {
                                        setResettingPane(null);
                                      }
                                    }}
                                    className="inline-flex shrink-0 items-center gap-1 rounded-full border border-hairline bg-surface px-3 py-2 text-xs font-medium text-fg-muted hover:bg-hover hover:text-fg transition cursor-pointer disabled:opacity-60"
                                  >
                                    {resettingPane === 'accessibility' ? 'Resetting…' : 'Reset stale entry'}
                                  </button>
                                )}
                              <button
                                type="button"
                                onClick={() => {
                                  setOpenedAccessibilityPrivacy(true);
                                  void onOpenPrivacy('accessibility');
                                }}
                                className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-hairline bg-surface px-4 py-2 text-xs font-semibold text-fg hover:bg-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent transition cursor-pointer"
                              >
                                Grant
                              </button>
                            </div>
                          )}
                        </div>
                        {!permissions?.accessibility && (permissions?.previouslyGranted?.accessibility || openedAccessibilityPrivacy) && (
                          <p className="text-[11.5px] leading-snug text-fg-muted pl-12">
                            If <span className="font-semibold text-fg">Nimbus</span> already looks toggled ON in System Settings after an update, click <span className="font-semibold text-fg">Reset stale entry</span> to clear the old signature and re-enable it cleanly.
                          </p>
                        )}
                      </div>

                      {/* macOS Screen Recording */}
                      <div className="rounded-2xl border border-hairline bg-raised px-4 py-3.5 space-y-2.5">
                        <div className="flex items-center justify-between gap-4">
                          <div className="flex items-center gap-3 min-w-0">
                            <span
                              className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${
                                permissions?.screenRecording
                                  ? 'bg-success-tint text-success-text'
                                  : 'bg-surface border border-hairline text-fg-muted'
                              }`}
                            >
                              {permissions?.screenRecording ? (
                                <Check className="h-4 w-4 stroke-[2.25]" />
                              ) : (
                                <Monitor className="h-4 w-4 stroke-[1.75]" />
                              )}
                            </span>
                            <div className="min-w-0">
                              <div className="text-sm font-semibold text-fg">Screen Recording</div>
                              <div className="text-xs text-fg-muted">
                                {permissions?.screenRecording
                                  ? 'Granted'
                                  : permissions?.previouslyGranted?.screenRecording
                                    ? 'Previously allowed — macOS needs a quick refresh after the update.'
                                    : 'Lets Nimbus see what is on your screen when requested.'}
                              </div>
                            </div>
                          </div>
                          {permissions?.screenRecording ? (
                            <span className="rounded-full bg-success-tint px-3 py-1 text-xs font-semibold text-success-text">
                              Granted
                            </span>
                          ) : (
                            <div className="flex shrink-0 items-center gap-2">
                              {(permissions?.previouslyGranted?.screenRecording || openedScreenPrivacy) &&
                                window.nimbus?.resetPrivacyPermission && (
                                  <button
                                    type="button"
                                    disabled={resettingPane === 'screen'}
                                    onClick={async () => {
                                      setResettingPane('screen');
                                      setOpenedScreenPrivacy(true);
                                      try {
                                        await window.nimbus?.resetPrivacyPermission?.('screen');
                                      } finally {
                                        setResettingPane(null);
                                      }
                                    }}
                                    className="inline-flex shrink-0 items-center gap-1 rounded-full border border-hairline bg-surface px-3 py-2 text-xs font-medium text-fg-muted hover:bg-hover hover:text-fg transition cursor-pointer disabled:opacity-60"
                                  >
                                    {resettingPane === 'screen' ? 'Resetting…' : 'Reset stale entry'}
                                  </button>
                                )}
                              {openedScreenPrivacy && window.nimbus?.relaunchApp && (
                                <button
                                  type="button"
                                  onClick={() => void window.nimbus?.relaunchApp?.()}
                                  className="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-accent px-3.5 py-2 text-xs font-semibold text-on-accent hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent transition cursor-pointer"
                                >
                                  Restart to apply
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => {
                                  setOpenedScreenPrivacy(true);
                                  void onOpenPrivacy('screen');
                                }}
                                className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-hairline bg-surface px-4 py-2 text-xs font-semibold text-fg hover:bg-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent transition cursor-pointer"
                              >
                                Grant
                              </button>
                            </div>
                          )}
                        </div>
                        {!permissions?.screenRecording && (permissions?.previouslyGranted?.screenRecording || openedScreenPrivacy) && (
                          <p className="text-[11.5px] leading-snug text-fg-muted pl-12">
                            Toggle <span className="font-semibold text-fg">Nimbus</span> ON in System Settings → Screen Recording (use <span className="font-semibold text-fg">Reset stale entry</span> if it already looks ON from an older build), then click <span className="font-semibold text-fg">Restart to apply</span>.
                          </p>
                        )}
                      </div>

                      <div className="flex justify-end">
                        <button
                          type="button"
                          onClick={checkPermissionsAgain}
                          className="inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-medium text-fg-muted hover:bg-hover hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent transition cursor-pointer"
                        >
                          <RefreshCw className="h-3.5 w-3.5 stroke-[1.75]" /> Check again
                        </button>
                      </div>
                    </>
                  ) : (
                    /* Windows: Start Menu & Desktop shortcut */
                    <div className="flex items-center justify-between gap-4 rounded-2xl border border-hairline bg-raised px-4 py-3.5">
                      <div className="flex items-center gap-3 min-w-0">
                        <span
                          className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${
                            install?.appInstalled
                              ? 'bg-success-tint text-success-text'
                              : 'bg-surface border border-hairline text-fg-muted'
                          }`}
                        >
                          {install?.appInstalled ? (
                            <Check className="h-4 w-4 stroke-[2.25]" />
                          ) : (
                            <Monitor className="h-4 w-4 stroke-[1.75]" />
                          )}
                        </span>
                        <div className="min-w-0">
                          <div className="text-sm font-semibold text-fg">
                            Add Nimbus to Start Menu &amp; Desktop
                          </div>
                          <div className="text-xs text-fg-muted">
                            {install?.appInstalled
                              ? 'Shortcuts are installed.'
                              : 'Creates shortcuts so Nimbus is easy to launch anytime.'}
                          </div>
                        </div>
                      </div>
                      {install?.appInstalled ? (
                        <span className="rounded-full bg-success-tint px-3 py-1 text-xs font-semibold text-success-text">
                          Added
                        </span>
                      ) : (
                        <button
                          type="button"
                          disabled={installingApp}
                          onClick={() => void handleInstallApp()}
                          className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-hairline bg-surface px-4 py-2 text-xs font-semibold text-fg hover:bg-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent transition cursor-pointer disabled:opacity-60"
                        >
                          {installingApp ? 'Adding…' : 'Add'}
                        </button>
                      )}
                    </div>
                  )}

                  {/* Start Nimbus when I sign in (Mac & Windows) */}
                  <div className="flex items-center justify-between gap-4 rounded-2xl border border-hairline bg-raised px-4 py-3.5">
                    <div className="min-w-0">
                      <div className="text-sm font-semibold text-fg">
                        Start Nimbus when I sign in
                      </div>
                      <div className="text-xs text-fg-muted">
                        Keeps the floating cloud ready in the background after restart.
                      </div>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={loginItemEnabled}
                      aria-label="Start Nimbus when I sign in"
                      disabled={togglingLogin}
                      onClick={() => void handleToggleLogin()}
                      className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full border transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent cursor-pointer disabled:opacity-60 ${
                        loginItemEnabled
                          ? 'border-accent bg-accent'
                          : 'border-hairline bg-surface'
                      }`}
                    >
                      <span
                        className={`inline-block h-4 w-4 transform rounded-full transition-transform ${
                          loginItemEnabled
                            ? 'translate-x-5 bg-on-accent'
                            : 'translate-x-1 bg-fg-muted'
                        }`}
                      />
                    </button>
                  </div>

                  {/* Run a quick test (Mac & Windows) */}
                  <div className="rounded-2xl border border-hairline bg-raised px-4 py-3.5 space-y-3">
                    <div className="flex items-center justify-between gap-4">
                      <div className="flex items-center gap-3 min-w-0">
                        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-surface border border-hairline text-fg-muted">
                          <Terminal className="h-4 w-4 stroke-[1.75]" />
                        </span>
                        <div className="min-w-0">
                          <div className="text-sm font-semibold text-fg">Quick system test</div>
                          <div className="text-xs text-fg-muted">
                            Verifies that Nimbus can read basic system info locally.
                          </div>
                        </div>
                      </div>
                      <button
                        type="button"
                        disabled={testingLive}
                        onClick={() => void handleLiveTest()}
                        className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-hairline bg-surface px-4 py-2 text-xs font-semibold text-fg hover:bg-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent transition cursor-pointer disabled:opacity-60"
                      >
                        <Play className="h-3.5 w-3.5 stroke-[1.75]" />
                        {testingLive ? 'Testing…' : 'Run a quick test'}
                      </button>
                    </div>

                    {liveTestResult && (
                      <div
                        className={`rounded-xl border border-hairline px-3 py-2 text-xs font-mono whitespace-pre-wrap break-words max-h-24 overflow-y-auto ${
                          liveTestResult.ok
                            ? 'bg-surface text-fg'
                            : 'bg-danger-tint text-danger-text'
                        }`}
                      >
                        {liveTestResult.text}
                      </div>
                    )}
                  </div>
                </div>
              </div>

              <div className="flex items-center justify-between gap-4 pt-6">
                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    onClick={() => goTo(1)}
                    className="inline-flex items-center gap-1.5 rounded-full px-3.5 py-2 text-sm font-medium text-fg-muted hover:bg-hover hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent transition cursor-pointer"
                  >
                    <ArrowLeft className="h-4 w-4 stroke-[1.75]" /> Back
                  </button>
                  <button
                    type="button"
                    onClick={() => void skipAndClose()}
                    className="rounded-full px-2.5 py-1.5 text-xs font-medium text-fg-muted hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent transition cursor-pointer"
                  >
                    Skip for now
                  </button>
                </div>

                <button
                  ref={primaryBtnRef}
                  type="button"
                  onClick={() => goTo(3)}
                  className="inline-flex items-center gap-2 rounded-full bg-accent px-6 py-2.5 text-sm font-semibold text-on-accent hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 transition cursor-pointer"
                >
                  <span>Continue</span>
                  <ArrowRight className="h-4 w-4 stroke-[1.75]" />
                </button>
              </div>
            </>
          )}

          {/* STEP 3: Pick a bot */}
          {step === 3 && (
            <>
              <div className="space-y-4">
                <div className="flex items-start justify-between gap-4">
                  <div className="space-y-1">
                    <h2 className="text-2xl font-semibold tracking-tight text-fg">Pick a bot</h2>
                    <p className="text-sm text-fg-muted">
                      Add a specialist bot with its own tools and memory, or start with default Nimbus.
                    </p>
                  </div>
                  {BOT_TEMPLATES.length > 6 && (
                    <button
                      type="button"
                      onClick={() => {
                        setShowAllBots((v) => !v);
                        setBotQuery('');
                      }}
                      className="shrink-0 rounded-full border border-hairline bg-raised px-3.5 py-1.5 text-xs font-semibold text-fg hover:bg-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent transition cursor-pointer"
                    >
                      {showAllBots ? 'Show fewer' : `Show all (${BOT_TEMPLATES.length})`}
                    </button>
                  )}
                </div>

                {showAllBots && (
                  <div className="relative">
                    <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-fg-muted stroke-[1.75]" />
                    <input
                      type="text"
                      value={botQuery}
                      onChange={(e) => setBotQuery(e.target.value)}
                      placeholder="Search bots by name or app…"
                      aria-label="Search bots"
                      className="w-full rounded-full border border-hairline bg-input py-2 pl-10 pr-4 text-sm text-fg placeholder:text-fg-faint focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent-tint"
                    />
                  </div>
                )}

                <div className="grid max-h-[300px] grid-cols-1 gap-2.5 overflow-y-auto pr-1 sm:grid-cols-2">
                  {visibleBots.map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      aria-pressed={pickedBotId === t.id}
                      disabled={addingBotId !== null}
                      onPointerDown={(e) => startCardDrag(e, { kind: 'bot', id: t.id, label: t.name, accent: t.accent })}
                      onClick={() => {
                        if (Date.now() < suppressClickUntilRef.current) return;
                        handleSelectTemplate(t.id);
                      }}
                      className={`group flex items-start gap-3 rounded-2xl border p-3.5 text-left transition hover:bg-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:opacity-50 select-none ${
                        dragCard?.kind === 'bot' && dragCard.id === t.id ? 'opacity-40 scale-[0.98] cursor-grabbing' : 'cursor-grab'
                      } ${
                        pickedBotId === t.id
                          ? 'border-accent bg-accent-tint'
                          : 'border-hairline bg-raised'
                      }`}
                    >
                      <span
                        className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl"
                        style={{ backgroundColor: tint(t.accent, 0.16) }}
                      >
                        <CloudMascotAvatar size={34} accent={t.accent} />
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-1">
                        <div className="text-sm font-semibold text-fg truncate">
                          {addingBotId === t.id
                            ? `Adding ${t.name}…`
                            : addedBots[t.id]
                              ? `${t.name} (added)`
                              : t.name}
                        </div>
                          <GripVertical className="h-3.5 w-3.5 shrink-0 text-fg-faint opacity-60 group-hover:opacity-100" aria-hidden />
                        </div>
                        <div className="text-xs text-fg-muted line-clamp-2">{t.tagline}</div>
                      </div>
                    </button>
                  ))}
                  {visibleBots.length === 0 && (
                    <div className="col-span-full rounded-2xl border border-hairline bg-raised px-4 py-6 text-center text-sm text-fg-muted">
                      No bots match “{botQuery}”.
                    </div>
                  )}
                </div>

                {/* Team dock: drop a bot here to add it and continue */}
                <div
                  ref={teamDockRef}
                  className={`mt-3 flex items-center justify-center gap-2.5 rounded-2xl border-2 border-dashed px-4 py-3 text-xs font-medium transition-all duration-150 ${
                    dragCard?.kind === 'bot' && dragCard.overTarget
                      ? 'border-accent bg-accent-tint text-accent-text scale-[1.01]'
                      : dragCard?.kind === 'bot'
                        ? 'border-accent/50 bg-raised text-fg'
                        : 'border-hairline bg-surface text-fg-muted'
                  }`}
                >
                  <CloudMascotAvatar
                    mood={dragCard?.kind === 'bot' && dragCard.overTarget ? 'success' : dragCard?.kind === 'bot' ? 'listening' : 'idle'}
                    size={28}
                    accent={dragCard?.accent}
                    bare
                  />
                  <span>
                    {dragCard?.kind === 'bot' && dragCard.overTarget
                      ? `Drop to add ${dragCard.label} to your team!`
                      : dragCard?.kind === 'bot'
                        ? `Drag ${dragCard.label} here to hire it`
                        : 'Or drag a bot here to add it to your team'}
                  </span>
                </div>
              </div>

              <div className="flex items-center justify-between gap-4 pt-6">
                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    onClick={() => goTo(2)}
                    className="inline-flex items-center gap-1.5 rounded-full px-3.5 py-2 text-sm font-medium text-fg-muted hover:bg-hover hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent transition cursor-pointer"
                  >
                    <ArrowLeft className="h-4 w-4 stroke-[1.75]" /> Back
                  </button>
                  <button
                    type="button"
                    onClick={() => void skipAndClose()}
                    className="rounded-full px-2.5 py-1.5 text-xs font-medium text-fg-muted hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent transition cursor-pointer"
                  >
                    Skip for now
                  </button>
                </div>

                {pickedBotId ? (
                  <button
                    ref={primaryBtnRef}
                    type="button"
                    disabled={addingBotId !== null}
                    onClick={() => void handleContinueFromBots()}
                    className="inline-flex items-center gap-2 rounded-full bg-accent px-6 py-2.5 text-sm font-semibold text-on-accent hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 transition cursor-pointer disabled:opacity-60"
                  >
                    <span>
                      {addedBots[pickedBotId]
                        ? 'Continue'
                        : `Add ${pickedTemplate?.name ?? 'bot'} & continue`}
                    </span>
                    <ArrowRight className="h-4 w-4 stroke-[1.75]" />
                  </button>
                ) : (
                  <button
                    ref={primaryBtnRef}
                    type="button"
                    disabled={addingBotId !== null}
                    onClick={() => void handleContinueFromBots()}
                    className="inline-flex items-center gap-1.5 rounded-full px-4 py-2 text-sm font-medium text-fg-muted hover:bg-hover hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent transition cursor-pointer"
                  >
                    <span>Keep default Nimbus</span>
                    <ArrowRight className="h-4 w-4 stroke-[1.75]" />
                  </button>
                )}
              </div>
            </>
          )}

          {/* STEP 4: Meet the floating cloud */}
          {step === 4 && (
            <>
              <div className="space-y-5">
                <div className="space-y-1">
                  <h2 className="text-2xl font-semibold tracking-tight text-fg">
                    Meet the floating cloud
                  </h2>
                  <p className="text-sm text-fg-muted">
                    Nimbus stays within reach on your desktop whenever you need a quick hand.
                  </p>
                </div>

                {/* Shortcut keycaps card */}
                <div className="rounded-2xl border border-hairline bg-raised p-5 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-4">
                    <div className="space-y-1">
                      <div className="text-xs font-semibold uppercase tracking-wider text-fg-muted">
                        Global shortcut
                      </div>
                      <div className="flex items-center gap-1.5 pt-1">
                        {shortcutKeys.map((k, i) => (
                          <React.Fragment key={`${k}-${i}`}>
                            {i > 0 && <span className="text-xs text-fg-faint">+</span>}
                            <kbd className="inline-flex min-w-[36px] items-center justify-center rounded-xl border border-hairline bg-surface px-3 py-1.5 text-sm font-semibold text-fg shadow-xs">
                              {k}
                            </kbd>
                          </React.Fragment>
                        ))}
                      </div>
                    </div>

                    {!editingShortcut && (
                      <button
                        type="button"
                        onClick={() => {
                          setShortcutDraft(currentAccelerator);
                          setShortcutError(null);
                          setEditingShortcut(true);
                        }}
                        className="inline-flex items-center gap-1.5 rounded-full border border-hairline bg-surface px-4 py-2 text-xs font-semibold text-fg hover:bg-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent transition cursor-pointer"
                      >
                        <Pencil className="h-3.5 w-3.5 stroke-[1.75]" />
                        Change shortcut
                      </button>
                    )}
                  </div>

                  {editingShortcut && (
                    <div className="space-y-2 border-t border-hairline pt-3">
                      <div className="flex flex-wrap items-center gap-2">
                        <input
                          type="text"
                          value={shortcutDraft}
                          onChange={(e) => setShortcutDraft(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              void handleSaveShortcut();
                            } else if (e.key === 'Escape') {
                              e.stopPropagation();
                              setEditingShortcut(false);
                            }
                          }}
                          placeholder={isMac ? 'CommandOrControl+I' : 'Ctrl+I'}
                          aria-label="Global shortcut accelerator"
                          autoFocus
                          className="flex-1 min-w-[180px] rounded-full border border-hairline bg-input px-4 py-2 text-sm text-fg placeholder:text-fg-faint focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent-tint"
                        />
                        <button
                          type="button"
                          disabled={savingShortcut}
                          onClick={() => void handleSaveShortcut()}
                          className="rounded-full bg-accent px-4 py-2 text-xs font-semibold text-on-accent hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent transition cursor-pointer disabled:opacity-60"
                        >
                          {savingShortcut ? 'Saving…' : 'Save'}
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditingShortcut(false)}
                          className="rounded-full px-3 py-2 text-xs font-medium text-fg-muted hover:bg-hover hover:text-fg transition cursor-pointer"
                        >
                          Cancel
                        </button>
                      </div>
                      {shortcutError && (
                        <div className="text-xs text-danger-text">{shortcutError}</div>
                      )}
                    </div>
                  )}
                </div>

                {/* Three tips */}
                <div className="space-y-2.5">
                  <div className="flex items-center gap-3.5 rounded-2xl border border-hairline bg-raised px-4 py-3.5">
                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-accent-tint text-accent-text">
                      <Keyboard className="h-4 w-4 stroke-[1.75]" />
                    </span>
                    <div className="min-w-0">
                      <div className="text-sm font-medium text-fg">
                        Press the shortcut to summon it anywhere
                      </div>
                      <div className="text-xs text-fg-muted">
                        Opens the quick chat pop-up right above whatever app you are using.
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-3.5 rounded-2xl border border-hairline bg-raised px-4 py-3.5">
                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-success-tint text-success-text">
                      <Move className="h-4 w-4 stroke-[1.75]" />
                    </span>
                    <div className="min-w-0">
                      <div className="text-sm font-medium text-fg">
                        Drag the cloud anywhere — it stays on screen
                      </div>
                      <div className="text-xs text-fg-muted">
                        Park it in any corner; the pop-up flips automatically to fit.
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-3.5 rounded-2xl border border-hairline bg-raised px-4 py-3.5">
                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-warning-tint text-warning-text">
                      <FileUp className="h-4 w-4 stroke-[1.75]" />
                    </span>
                    <div className="min-w-0">
                      <div className="text-sm font-medium text-fg">Drop files on it</div>
                      <div className="text-xs text-fg-muted">
                        Drag PDFs, images, or notes straight onto the cloud to ask about them.
                      </div>
                    </div>
                  </div>
                </div>
              </div>

              <div className="flex items-center justify-between gap-4 pt-6">
                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    onClick={() => goTo(3)}
                    className="inline-flex items-center gap-1.5 rounded-full px-3.5 py-2 text-sm font-medium text-fg-muted hover:bg-hover hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent transition cursor-pointer"
                  >
                    <ArrowLeft className="h-4 w-4 stroke-[1.75]" /> Back
                  </button>
                  <button
                    type="button"
                    onClick={() => void skipAndClose()}
                    className="rounded-full px-2.5 py-1.5 text-xs font-medium text-fg-muted hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent transition cursor-pointer"
                  >
                    Skip for now
                  </button>
                </div>

                <button
                  ref={primaryBtnRef}
                  type="button"
                  onClick={() => goTo(5)}
                  className="inline-flex items-center gap-2 rounded-full bg-accent px-6 py-2.5 text-sm font-semibold text-on-accent hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 transition cursor-pointer"
                >
                  <span>Continue</span>
                  <ArrowRight className="h-4 w-4 stroke-[1.75]" />
                </button>
              </div>
            </>
          )}

          {/* STEP 5: All set */}
          {step === 5 && (
            <>
              <div className="space-y-5">
                <div className="flex flex-col items-center text-center space-y-2">
                  <CloudMascotAvatar mood="success" size={88} interactive />
                  <h2 className="text-2xl font-semibold tracking-tight text-fg">
                    You’re all set
                  </h2>
                  <p className="text-sm text-fg-muted">
                    Try a starter prompt right away, or open Studio to begin.
                  </p>
                </div>

                {/* Live Setup Checklist with links back to open steps */}
                <div className="rounded-2xl border border-hairline bg-raised px-4 py-3.5 space-y-2.5">
                  <div className="text-xs font-semibold uppercase tracking-wider text-fg-muted">
                    Setup checklist
                  </div>
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                    {checklist.map((c) => (
                      <div
                        key={c.label}
                        className="flex items-center justify-between gap-2 rounded-xl border border-hairline bg-surface px-3 py-2"
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <span
                            className={`flex h-4 w-4 shrink-0 items-center justify-center rounded-full ${
                              c.done
                                ? 'bg-success-tint text-success-text'
                                : 'border border-hairline bg-raised'
                            }`}
                          >
                            {c.done && <Check className="h-3 w-3 stroke-[2.5]" />}
                          </span>
                          <span
                            className={`text-xs truncate ${
                              c.done ? 'text-fg-muted' : 'font-medium text-fg'
                            }`}
                          >
                            {c.label}
                          </span>
                        </div>
                        {!c.done && (
                          <button
                            type="button"
                            onClick={() => goTo(c.targetStep)}
                            className="shrink-0 text-xs font-semibold text-accent-text hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent rounded cursor-pointer"
                          >
                            {c.actionLabel}
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                </div>

                {/* Starter prompts */}
                <div className="space-y-2">
                  {STARTER_PROMPTS.map((item) => (
                    <button
                      key={item.title}
                      type="button"
                      onPointerDown={(e) => startCardDrag(e, { kind: 'prompt', id: item.title, label: item.title, prompt: item.prompt })}
                      onClick={() => {
                        if (Date.now() < suppressClickUntilRef.current) return;
                        void handleRunStarter(item.prompt);
                      }}
                      className={`group flex w-full items-center justify-between gap-3 rounded-2xl border border-hairline bg-raised px-4 py-3 text-left transition hover:bg-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent select-none ${
                        dragCard?.kind === 'prompt' && dragCard.id === item.title ? 'opacity-40 scale-[0.98] cursor-grabbing' : 'cursor-grab'
                      }`}
                    >
                      <div className="flex min-w-0 items-center gap-2.5">
                        <GripVertical className="h-3.5 w-3.5 shrink-0 text-fg-faint opacity-50 group-hover:opacity-100" aria-hidden />
                        <div className="min-w-0">
                          <div className="text-sm font-semibold text-fg">{item.title}</div>
                          <div className="text-xs text-fg-muted truncate">{item.desc}</div>
                        </div>
                      </div>
                      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-accent-tint text-accent-text">
                        <Play className="h-4 w-4 stroke-[1.75]" />
                      </span>
                    </button>
                  ))}
                </div>

                {/* Drop a starter request on Nimbus */}
                <div
                  ref={promptDockRef}
                  className={`mt-3 flex items-center gap-3 rounded-2xl border-2 border-dashed px-4 py-2.5 transition-all duration-150 ${
                    dragCard?.kind === 'prompt' && dragCard.overTarget
                      ? 'border-accent bg-accent-tint scale-[1.01]'
                      : dragCard?.kind === 'prompt'
                        ? 'border-accent/50 bg-raised'
                        : 'border-hairline bg-surface'
                  }`}
                >
                  <CloudMascotAvatar
                    mood={dragCard?.kind === 'prompt' && dragCard.overTarget ? 'orchestrating' : dragCard?.kind === 'prompt' ? 'listening' : 'idle'}
                    size={40}
                    bare
                  />
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-fg">
                      {dragCard?.kind === 'prompt' && dragCard.overTarget
                        ? `Drop to run “${dragCard.label}”`
                        : 'Or drop a request on Nimbus'}
                    </div>
                    <div className="text-[11px] text-fg-muted">
                      Just like dropping files or tasks onto the floating mascot on your desktop.
                    </div>
                  </div>
                </div>
              </div>

              <div className="flex items-center justify-between gap-4 pt-6">
                <button
                  type="button"
                  onClick={() => goTo(4)}
                  className="inline-flex items-center gap-1.5 rounded-full px-3.5 py-2 text-sm font-medium text-fg-muted hover:bg-hover hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent transition cursor-pointer"
                >
                  <ArrowLeft className="h-4 w-4 stroke-[1.75]" /> Back
                </button>
                <button
                  ref={primaryBtnRef}
                  type="button"
                  onClick={() => void skipAndClose()}
                  className="inline-flex items-center gap-2 rounded-full bg-accent px-6 py-2.5 text-sm font-semibold text-on-accent hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 transition cursor-pointer"
                >
                  <span>Open Studio</span>
                  <ArrowRight className="h-4 w-4 stroke-[1.75]" />
                </button>
              </div>
            </>
          )}
        </div>
      </div>

      {/* Lifted drag ghost while dragging a bot or prompt card */}
      {dragCard && (
        <div
          ref={dragGhostRef}
          aria-hidden
          style={{
            position: 'fixed',
            left: 0,
            top: 0,
            transform: `translate3d(${dragSessionRef.current?.latestX ?? 0}px, ${dragSessionRef.current?.latestY ?? 0}px, 0) translate(-50%, -50%) scale(${dragCard.overTarget ? 1.06 : 1.02})`,
            pointerEvents: 'none',
            willChange: 'transform',
            zIndex: 9999,
          }}
          className={`inline-flex items-center gap-2 rounded-2xl border px-3.5 py-2 text-xs font-semibold shadow-2xl backdrop-blur-xl transition ${
            dragCard.overTarget ? 'border-accent bg-accent text-on-accent' : 'border-hairline bg-canvas/95 text-fg'
          }`}
        >
          <CloudMascotAvatar mood={dragCard.overTarget ? 'success' : 'speaking'} size={24} accent={dragCard.accent} bare />
          <span>{dragCard.label}</span>
        </div>
      )}
     </>}
    </dialog>
  );
};
