import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ArrowUp,
  Square,
  ExternalLink,
  Check,
  ChevronDown,
  Search,
  X,
} from 'lucide-react';
import { attachmentsFrom, attachedFilesLine } from '../../shared/drop-files';
import type { BotSkill, FileAttachment, MascotMood, McpSnapshot, NimbusState, PendingApproval, Project } from '../types';
import { botStatus, threadStatus } from '../lib/botStatus';
import { clearSent, showSent, useLiveRuns, useWorkingThreads } from '../lib/useLiveRuns';
import { lastExchange } from '../lib/exchange';
import {
  draftKeyFor,
  getDraft,
  updateDraftFiles,
  updateDraftText,
  type ThreadDraft,
} from '../lib/threadSessions';
import { CloudMascotAvatar } from './CloudMascotAvatar';
import { DictateButton, type VoicePhase } from './DictateButton';
import { matchSlashSuggestions, type SlashSuggestion } from '../../shared/skill-slash.ts';
import { humanizeToolAction } from './OrchestrationCard';
import { Elapsed, LiveLine } from './WorkingRow';
import { eyesOn, isProud, useScenes, WorkProp } from './WorkBuddy';
import { HandoffScene, talkBots, useHandoffTalk } from './HandoffTalk';
import { handoffLines } from '../lib/handoffLines';
import { workScene } from '../../shared/work-scene';
import { MarkdownLite } from './MarkdownLite';
import { describeToolStep } from '../../shared/humanize-tool';
import { liveProgressLine } from '../../shared/progress-line';
import { useFollowSavedTheme } from '../theme';
import { useAllMascotLooks, useMascotLook } from '../mascot/looks';
import { usePinnedBotIds } from '../layoutPrefs';
import { usePresence } from '../lib/motion';
import { useSmoothText } from '../lib/useSmoothText';
import { launchMessage } from '../lib/sendFlight';
import { SentBubble } from './SentBubble';
import { HudContextBar, PasteBackRow } from './HudContextBar';
import { showMePrompt } from '../../shared/show-me.ts';
import { ALL_PARTS, SELECTION_ACTIONS, buildContextPrompt, hasContext, pastableText, type ContextParts, type DesktopContext, type SelectionActionId } from '../../shared/desktop-context.ts';

type PlacementSide = 'above' | 'below' | 'left' | 'right';
type AnchorH = 'left' | 'right';
type AnchorV = 'top' | 'bottom';

interface MascotAnchor {
  h: AnchorH;
  v: AnchorV;
}

interface HudPlacement {
  side: PlacementSide;
  left: number;
  top: number;
  tagBelow: boolean;
  /** Where the cloud's middle is, from the bar's left edge: the bar opens out of it. */
  originX: number;
  /** The bar's lower edge, from the window's bottom: what holds still while it grows upwards. */
  bottom: number;
}

/** Work area in renderer coordinates, intersected with the transparent native window. */
function popupBounds() {
  const scr = window.screen as Screen & { availLeft?: number; availTop?: number };
  const x = (scr.availLeft ?? 0) - window.screenX;
  const y = (scr.availTop ?? 0) - window.screenY;
  return {
    left: Math.max(0, x) + EDGE_MARGIN,
    top: Math.max(TOP_CLIP, y) + EDGE_MARGIN,
    right: Math.min(window.innerWidth, x + scr.availWidth) - EDGE_MARGIN,
    bottom: Math.min(window.innerHeight, y + scr.availHeight) - EDGE_MARGIN,
  };
}

function clampPopup(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

const HOVER_COUNT_KEY = 'nimbus.mascot.hoverCount';
const ANCHOR_STORAGE_KEY = 'nimbus.mascot.anchor';
const EDGE_MARGIN = 12;
/** Windows clips this many px off the window's top (MASCOT_TOP_CLIP in electron/main.ts), so nothing may sit there. */
const TOP_CLIP = 32;
const CLOUD_SIZE = 92;
/** Gap between the cloud and a pop-up. */
const POP_GAP = 10;
const DEFAULT_POP_W = 480;
const DEFAULT_POP_H = 180;
/** Room the bar and a short conversation need on one side of the cloud before that side is picked. */
const ROOM_WANTED = 340;

interface QuickSlashItem extends SlashSuggestion {
  prompt?: string;
}

const QUICK_SLASH_ACTIONS: QuickSlashItem[] = [
  { command: '/screen', label: 'screen', description: 'Take a screenshot', kind: 'command', prompt: 'take a screenshot' },
  { command: '/apps', label: 'apps', description: 'List open apps', kind: 'command', prompt: 'list apps' },
  { command: '/dark', label: 'dark', description: 'Toggle dark mode', kind: 'command', prompt: 'toggle dark mode' },
  { command: '/qc', label: 'qc', description: 'Run a quick quality check', kind: 'command', prompt: '/qc' },
];

interface CloudRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

function loadSavedAnchor(): MascotAnchor {
  try {
    const raw = localStorage.getItem(ANCHOR_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if ((parsed?.h === 'left' || parsed?.h === 'right') && (parsed?.v === 'top' || parsed?.v === 'bottom')) {
        return { h: parsed.h, v: parsed.v };
      }
    }
  } catch {
    // ignore storage errors
  }
  return { h: 'right', v: 'bottom' };
}

function saveAnchor(anchor: MascotAnchor): void {
  try {
    localStorage.setItem(ANCHOR_STORAGE_KEY, JSON.stringify(anchor));
  } catch {
    // ignore storage errors
  }
}

function bumpHoverCount(): number {
  try {
    const next = (Number(localStorage.getItem(HOVER_COUNT_KEY)) || 0) + 1;
    localStorage.setItem(HOVER_COUNT_KEY, String(next));
    return next;
  } catch {
    return 1;
  }
}

function readHoverCount(): number {
  try {
    return Number(localStorage.getItem(HOVER_COUNT_KEY)) || 0;
  } catch {
    return 0;
  }
}

/** The cloud sits at the centre of the (fixed-size) window. Its rect in window coords, before it is measured. */
function defaultCloudRect(): { left: number; top: number; right: number; bottom: number; width: number; height: number } {
  const w = window.innerWidth || 720;
  const h = window.innerHeight || 980;
  const left = Math.round((w - CLOUD_SIZE) / 2);
  const top = Math.round((h - CLOUD_SIZE) / 2);
  return { left, top, right: left + CLOUD_SIZE, bottom: top + CLOUD_SIZE, width: CLOUD_SIZE, height: CLOUD_SIZE };
}

/**
 * Which side of the cloud the pop-ups open on so they stay on screen. Only the pop-ups move;
 * the cloud and the window stay put. Prefer rightward and below, then flip to fit.
 */
function pickAnchorForScreen(cloudRect: DOMRect | null, popW: number): MascotAnchor {
  const rect = cloudRect || defaultCloudRect();
  const bounds = popupBounds();
  // Anchor names describe the aligned edge: 'right' extends leftward.
  const h: AnchorH = rect.left + popW <= bounds.right ? 'left' : 'right';
  const below = bounds.bottom - rect.bottom - POP_GAP;
  const above = rect.top - POP_GAP - bounds.top;
  // By the room it may need, not by its height now, so a growing reply never flips it to the other side
  const v: AnchorV = below >= ROOM_WANTED || below >= above ? 'top' : 'bottom';
  return { h, v };
}

/** Where the HUD goes inside the window: beside the cloud on the anchor's side. */
function computePlacement(anchor: MascotAnchor, cloudRect: DOMRect | null, popW: number, popH: number): HudPlacement {
  const bounds = popupBounds();
  const rect = cloudRect || defaultCloudRect();

  const side: PlacementSide = anchor.v === 'top' ? 'below' : 'above';
  const middle = rect.left + rect.width / 2;
  let left = middle - popW / 2;
  let top = anchor.v === 'top' ? rect.bottom + POP_GAP : rect.top - POP_GAP - popH;

  left = clampPopup(left, bounds.left, bounds.right - popW);
  top = clampPopup(top, bounds.top, bounds.bottom - popH);

  return {
    side,
    left: Math.round(left),
    top: Math.round(top),
    tagBelow: anchor.v === 'top',
    bottom: Math.round(window.innerHeight - top - popH),
    originX: Math.round(clampPopup(middle - left, 28, popW - 28)),
  };
}

/** The few short facts you decide on: who it goes to, what it is about. Details has everything. */
function argLines(args: Record<string, unknown> | undefined): [string, string][] {
  return Object.entries(args ?? {})
    .filter((e): e is [string, string] => typeof e[1] === 'string' && Boolean(e[1].trim()) && !/^tool/i.test(e[0]))
    .slice(0, 3)
    .map(([name, value]) => [name.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/_/g, ' ').toLowerCase().replace(/^./, (c) => c.toUpperCase()), value.trim()]);
}

/** A reply at a steady pace while it is written. On its own, so a new word does not draw the whole bar. */
const SteadyReply: React.FC<{ text: string; live: boolean; streaming: boolean }> = ({ text, live, streaming }) => {
  const steady = useSmoothText(text);
  return <MarkdownLite content={live ? steady : text} streaming={streaming} whole />;
};

export const FloatingMascotApp: React.FC = () => {
  useFollowSavedTheme();
  const [hudOpen, setHudOpen] = useState(false);
  const [draftsByKey, setDraftsByKey] = useState<Record<string, ThreadDraft>>({});
  const [dropping, setDropping] = useState(false);
  const live = useLiveRuns();
  const inFlightThreadsRef = useRef<Set<string>>(new Set());
  const [approvals, setApprovals] = useState<PendingApproval[]>([]);
  // The ⌘I bar fades out instead of vanishing; while it leaves it no longer takes clicks
  const hudPresence = usePresence(hudOpen || approvals.length > 0);
  const [nimbusState, setNimbusState] = useState<NimbusState | null>(null);
  const { busy: runningThreads } = useWorkingThreads();
  const runningThreadsRef = useRef(runningThreads);
  runningThreadsRef.current = runningThreads;
  /** How the last message sent from here reads (the chat also holds what was on screen). */
  const [sentByThread, setSentByThread] = useState<Record<string, { label: string; at: number }>>({});
  const [whisperText, setWhisperText] = useState('');
  const [botMenuOpen, setBotMenuOpen] = useState(false);
  const [botQuery, setBotQuery] = useState('');
  // Voice input in the quick prompt: the box is read-only while the live draft streams in.
  const [voicePhase, setVoicePhase] = useState<VoicePhase>('idle');
  const [botMenuIndex, setBotMenuIndex] = useState(0);
  const [skills, setSkills] = useState<BotSkill[]>([]);
  const [slashDismissed, setSlashDismissed] = useState(false);
  const [slashIndex, setSlashIndex] = useState(0);
  const { pinnedIds } = usePinnedBotIds();

  const bots = nimbusState?.projects || [];
  const activeBot = bots.find((p) => p.id === nimbusState?.activeProjectId) || bots[0];
  const activeBotThreads = (nimbusState?.threads || []).filter((t) => t.projectId === activeBot?.id && !t.team);
  const activeThread = activeBotThreads.find((t) => t.id === nimbusState?.activeThreadId) || activeBotThreads.find((t) => t.id === activeBot?.primaryThreadId) || activeBotThreads[0];
  const activeThreadId = activeThread?.id ?? nimbusState?.activeThreadId;
  const activeDraftKey = draftKeyFor(activeThreadId, activeBot?.id);
  const activeDraft = getDraft(draftsByKey, activeDraftKey);
  const command = activeDraft.text;
  const files = activeDraft.files;
  const setCommand = (next: string | ((cur: string) => string), key = activeDraftKey) => {
    setDraftsByKey((cur) => updateDraftText(cur, key, next));
  };
  const setFiles = (next: FileAttachment[] | ((cur: FileAttachment[]) => FileAttachment[]), key = activeDraftKey) => {
    setDraftsByKey((cur) => updateDraftFiles(cur, key, next));
  };
  const activeRun = activeThreadId ? live.runs[activeThreadId] ?? live.background[activeThreadId] : undefined;
  /** The bot at work in this chat, whoever started it and wherever: the chat window says the same. */
  const activeState = activeThread ? threadStatus(activeThread, Boolean(activeRun)) : activeRun ? 'working' : 'idle';
  const busy = activeState === 'working' || Boolean(activeThreadId && inFlightThreadsRef.current.has(activeThreadId));
  const waitingForYou = activeState === 'waiting';
  // Work that went on after its reply keeps that reply's steps
  const restTrace = !activeRun && busy ? activeThread?.messages.at(-1)?.orchestration ?? null : null;
  const liveTrace = activeRun?.trace ?? restTrace;
  const runStartedAt = activeRun?.startedAt ?? (Date.parse(liveTrace?.startedAt ?? '') || Date.now());
  const { asked: lastPrompt, answer: replyText } = lastExchange(activeThread, activeRun, { sent: activeThreadId ? sentByThread[activeThreadId] : undefined });
  /** What was in front when ⌘I or the selection hotkey opened the bar (one prompt's worth). */
  const [deskCtx, setDeskCtx] = useState<DesktopContext | null>(null);
  /** Opened with the Show me key: what you type is sent as "show me …", and the bot points on screen. */
  const [showMeMode, setShowMeMode] = useState(false);
  const [ctxParts, setCtxParts] = useState<ContextParts>(ALL_PARTS);
  /** A reply to text from another app can be pasted back there. */
  const [pasteFor, setPasteFor] = useState<{ threadId: string; app: string; since: number } | null>(null);
  // The latest reply in that chat, once it has landed (cheap: walks back to the last bot message)
  const pasteReply = (() => {
    if (!pasteFor || busy || pasteFor.threadId !== activeThreadId) return null;
    const msgs = activeThread?.messages ?? [];
    for (let i = msgs.length - 1; i >= 0; i--) {
      const m = msgs[i];
      if (m.role !== 'assistant') continue;
      return Date.parse(m.createdAt) >= pasteFor.since - 1000 && m.content.trim() ? m.content : null;
    }
    return null;
  })();
  const [isDragging, setIsDragging] = useState(false);
  const [cloudHovered, setCloudHovered] = useState(false);
  const [hoverTagVisible, setHoverTagVisible] = useState(false);
  const [hoverCount, setHoverCount] = useState(() => readHoverCount());
  const [anchor, setAnchor] = useState<MascotAnchor>(() => loadSavedAnchor());
  const anchorRef = useRef<MascotAnchor>(anchor);
  anchorRef.current = anchor;
  const hudOpenRef = useRef(hudOpen);
  hudOpenRef.current = hudOpen;
  const interactiveRef = useRef<boolean | null>(null);
  const ignoreLeaveUntilRef = useRef<number>(0);
  const lastPointerRef = useRef<{ x: number; y: number } | null>(null);
  const hitRafRef = useRef<number | null>(null);
  const [placement, setPlacement] = useState<HudPlacement>(() => computePlacement(anchor, null, DEFAULT_POP_W, DEFAULT_POP_H));

  const dragRef = useRef<{
    active: boolean;
    startX: number;
    startY: number;
    latestX: number;
    latestY: number;
    sentX: number;
    sentY: number;
    prevFrameX: number;
    tilt: number;
    moved: boolean;
    rafId: number | null;
  }>({
    active: false,
    startX: 0,
    startY: 0,
    latestX: 0,
    latestY: 0,
    sentX: 0,
    sentY: 0,
    prevFrameX: 0,
    tilt: 0,
    moved: false,
    rafId: null,
  });
  const whisperTimerRef = useRef<number | null>(null);
  const hoverTagTimerRef = useRef<number | null>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const cloudRef = useRef<HTMLDivElement>(null);
  const cloudMotionRef = useRef<HTMLDivElement>(null);
  const hudRef = useRef<HTMLDivElement>(null);
  const botMenuWrapRef = useRef<HTMLDivElement>(null);
  const botMenuRef = useRef<HTMLDivElement>(null);
  const botPillRef = useRef<HTMLButtonElement>(null);
  const botSearchRef = useRef<HTMLInputElement>(null);
  const botItemRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const lastReportedRectRef = useRef<CloudRect | null>(null);

  const reportCloudRect = (rect: CloudRect) => {
    const rounded: CloudRect = {
      x: Math.round(rect.x),
      y: Math.round(rect.y),
      width: Math.round(rect.width),
      height: Math.round(rect.height),
    };
    if (rounded.width <= 0 || rounded.height <= 0) return;
    const prev = lastReportedRectRef.current;
    if (
      prev &&
      prev.x === rounded.x &&
      prev.y === rounded.y &&
      prev.width === rounded.width &&
      prev.height === rounded.height
    ) {
      return;
    }
    lastReportedRectRef.current = rounded;
    window.nimbus?.setMascotCloudRect?.(rounded);
  };

  const reportMeasuredCloudRect = () => {
    if (dragRef.current.active) return;
    const r = cloudRef.current?.getBoundingClientRect();
    if (!r) return;
    reportCloudRect({ x: r.left, y: r.top, width: r.width, height: r.height });
  };

  const setInteractive = (next: boolean) => {
    if (!next && (dragRef.current.active || Date.now() < ignoreLeaveUntilRef.current)) return;
    if (interactiveRef.current === next) return;
    interactiveRef.current = next;
    window.nimbus?.setMascotIgnoreMouse(!next);
  };

  const hitTestPoint = (x: number, y: number) => {
    const el = document.elementFromPoint(x, y);
    const overHit = Boolean(el?.closest('[data-mascot-hit]'));
    setInteractive(overHit);
  };

  const moveWindowBy = (dx: number, dy: number) => {
    ignoreLeaveUntilRef.current = Date.now() + 150;
    window.nimbus?.moveMascotBy(dx, dy);
  };

  const recalcPlacement = (nextAnchor: MascotAnchor = anchorRef.current) => {
    const rect = cloudRef.current?.getBoundingClientRect() || null;
    const popW = hudRef.current?.offsetWidth || DEFAULT_POP_W;
    const popH = hudRef.current?.offsetHeight || DEFAULT_POP_H;
    const next = computePlacement(nextAnchor, rect, popW, popH);
    setPlacement((cur) => cur.left === next.left && cur.top === next.top && cur.bottom === next.bottom && cur.side === next.side ? cur : next);
  };

  /** Re-pick which side the pop-ups open on for where the cloud is now. Never moves the cloud or the window. */
  const syncAnchorToScreen = () => {
    const bounds = popupBounds();
    const hud = hudRef.current;
    if (hud) {
      // The native window can straddle a display edge: constrain to its visible intersection too.
      hud.style.maxWidth = `${Math.max(0, bounds.right - bounds.left)}px`;
    }
    const rect = cloudRef.current?.getBoundingClientRect() || null;
    const popW = hudRef.current?.offsetWidth || DEFAULT_POP_W;
    const popH = hudRef.current?.offsetHeight || DEFAULT_POP_H;
    const cur = anchorRef.current;
    const next = pickAnchorForScreen(rect, popW);
    if (next.h !== cur.h || next.v !== cur.v) {
      anchorRef.current = next;
      setAnchor(next);
      saveAnchor(next);
    }
    if (hud && rect) {
      // Never over the cloud: long replies scroll inside instead. Set once: making the bar taller even for a
      // moment would send a scrolled reply back to its top
      const room = next.v === 'top' ? bounds.bottom - rect.bottom - POP_GAP : rect.top - POP_GAP - bounds.top;
      hud.style.maxHeight = `${Math.max(200, Math.min(room, bounds.bottom - bounds.top))}px`;
    }
    const placed = computePlacement(next, rect, popW, hud?.offsetHeight || popH);
    const menu = botMenuRef.current;
    if (menu && hud) {
      // The bot list opens the way the conversation does, right next to the face that opened it
      const row = hud.querySelector('form')?.offsetHeight ?? 56;
      const room = next.v === 'top' ? bounds.bottom - placed.top - row : placed.top + hud.offsetHeight - row - bounds.top;
      menu.style.maxWidth = `${Math.max(0, bounds.right - bounds.left)}px`;
      menu.style.maxHeight = `${Math.max(160, Math.min(380, room))}px`;
      menu.style.left = `${clampPopup(placed.left + 8, bounds.left, bounds.right - menu.offsetWidth)}px`;
      menu.style.top = `${clampPopup(next.v === 'top' ? placed.top + row : placed.top + hud.offsetHeight - row - menu.offsetHeight, bounds.top, bounds.bottom - menu.offsetHeight)}px`;
    }
    setPlacement(cur => cur.left === placed.left && cur.top === placed.top && cur.bottom === placed.bottom && cur.side === placed.side ? cur : placed);
    if (hud) {
      hud.style.left = `${placed.left}px`;
      hud.style.top = placed.side === 'below' ? `${placed.top}px` : 'auto';
      hud.style.bottom = placed.side === 'below' ? 'auto' : `${placed.bottom}px`;
      hud.style.setProperty('--ask-x', `${placed.originX}px`);
    }
  };

  useLayoutEffect(() => {
    if (isDragging || (!hudOpen && approvals.length === 0)) return;
    syncAnchorToScreen();
    const observer = new ResizeObserver(syncAnchorToScreen);
    for (const el of [hudRef.current, botMenuRef.current, cloudRef.current]) {
      if (el) observer.observe(el);
    }
    // Window movement / work-area and DPI changes have no dependable renderer event.
    // Poll only while visible, including after an OS-driven display reclamp.
    const timer = window.setInterval(syncAnchorToScreen, 200);
    window.addEventListener('resize', syncAnchorToScreen);
    window.screen.orientation?.addEventListener('change', syncAnchorToScreen);
    return () => {
      observer.disconnect();
      window.clearInterval(timer);
      window.removeEventListener('resize', syncAnchorToScreen);
      window.screen.orientation?.removeEventListener('change', syncAnchorToScreen);
    };
  }, [hudOpen, approvals.length, isDragging, botMenuOpen]);

  const flashWhisper = (text: string, durationMs = 5500) => {
    if (whisperTimerRef.current) window.clearTimeout(whisperTimerRef.current);
    setWhisperText(text);
    if (durationMs > 0) {
      whisperTimerRef.current = window.setTimeout(() => {
        setWhisperText('');
      }, durationMs);
    }
  };

  /** The start of a finished reply beside the cloud, with the bot's name when it is not the one shown. */
  const tellRef = useRef<(threadId: string, content: string) => void>(() => {});
  tellRef.current = (threadId, content) => {
    const thread = nimbusState?.threads.find((t) => t.id === threadId);
    if (!thread || thread.team) return;
    const line = content.replace(/```[\s\S]*?```/g, ' ').replace(/\[([^\]]+)\]\([^)]*\)/g, '$1').replace(/[*_`#>|]/g, '').split('\n').map((l) => l.trim()).find(Boolean);
    if (!line) return;
    const bot = thread.projectId === activeBot?.id ? '' : allMascotLooks[thread.projectId]?.name || bots.find((b) => b.id === thread.projectId)?.name || '';
    flashWhisper((bot ? `${bot}: ` : '') + line.slice(0, 96), 6000);
  };

  /** A short word on what just happened ("Copied."), in the open bar or beside the cloud. */
  const [notice, setNotice] = useState('');
  useEffect(() => {
    if (!notice) return;
    const id = window.setTimeout(() => setNotice(''), 4000);
    return () => window.clearTimeout(id);
  }, [notice]);
  const say = (text: string) => {
    if (hudOpenRef.current) setNotice(text);
    else flashWhisper(text);
  };

  useEffect(() => {
    const api = window.nimbus;
    if (!api) return;

    api.getBootstrap().then((data) => {
      setNimbusState(data.state);
      setApprovals(data.mcp.pendingApprovals || []);
    });

    const unsubs = [
      api.onStateUpdate((s) => setNimbusState({ ...s })),
      // A bot is done: its first words, beside the cloud
      api.onOrchestratorEvent((ev) => {
        if (ev.type !== 'run_complete' && ev.type !== 'proactive_message') return;
        const msg = ev.assistantMsg;
        const from = ev.trace?.source ?? msg?.orchestration?.source;
        if (!msg?.content || msg.aside || msg.handoff?.relay || msg.orchestration?.antigravity?.silent || from === 'handoff' || from === 'team') return;
        tellRef.current(ev.threadId, msg.content);
      }),
      api.onMcpStatus((snap: McpSnapshot) => {
        setApprovals(snap.pendingApprovals || []);
      }),
      api.onApprovalRequest(() => {
        setHudOpen(true);
        setInteractive(true);
      }),
      api.onMascotCommandToggle(({ open, context, mode }) => {
        const next = typeof open === 'boolean' ? open : !hudOpenRef.current;
        setHudOpen(next);
        setShowMeMode(next && mode === 'showme');
        if (next) {
          setDeskCtx(context ?? null);
          setCtxParts(ALL_PARTS);
          setInteractive(true);
          window.setTimeout(() => inputRef.current?.focus(), 60);
        } else if (lastPointerRef.current) {
          const pt = lastPointerRef.current;
          requestAnimationFrame(() => hitTestPoint(pt.x, pt.y));
        }
      }),
    ];

    const onResize = () => {
      if (dragRef.current.active) return;
      recalcPlacement(anchorRef.current);
      reportMeasuredCloudRect();
    };
    window.addEventListener('resize', onResize);

    return () => {
      window.removeEventListener('resize', onResize);
      if (whisperTimerRef.current) window.clearTimeout(whisperTimerRef.current);
      if (hoverTagTimerRef.current) window.clearTimeout(hoverTagTimerRef.current);
      if (dragRef.current.rafId !== null) cancelAnimationFrame(dragRef.current.rafId);
      unsubs.forEach((u) => u());
    };
  }, []);

  // E3: single rAF-throttled document mousemove hit-test (works even while click-through is enabled)
  useEffect(() => {
    const onMove = (e: MouseEvent) => {
      lastPointerRef.current = { x: e.clientX, y: e.clientY };
      if (hitRafRef.current !== null) return;
      hitRafRef.current = requestAnimationFrame(() => {
        hitRafRef.current = null;
        if (lastPointerRef.current) {
          hitTestPoint(lastPointerRef.current.x, lastPointerRef.current.y);
        }
      });
    };
    document.addEventListener('mousemove', onMove);
    return () => {
      document.removeEventListener('mousemove', onMove);
      if (hitRafRef.current !== null) {
        cancelAnimationFrame(hitRafRef.current);
        hitRafRef.current = null;
      }
    };
  }, []);

  // K2: report cloud rect on mount, resize, and any cloud layout change
  useEffect(() => {
    reportMeasuredCloudRect();
    const onResize = () => {
      reportMeasuredCloudRect();
      syncAnchorToScreen();
    };
    window.addEventListener('resize', onResize);

    const el = cloudRef.current;
    let ro: ResizeObserver | null = null;
    if (el && typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(() => reportMeasuredCloudRect());
      ro.observe(el);
    }

    return () => {
      window.removeEventListener('resize', onResize);
      ro?.disconnect();
    };
  }, []);

  useEffect(() => {
    if (hudOpen || approvals.length > 0) {
      syncAnchorToScreen();
      requestAnimationFrame(() => {
        reportMeasuredCloudRect();
        recalcPlacement();
      });
    } else if (lastPointerRef.current) {
      const pt = lastPointerRef.current;
      requestAnimationFrame(() => hitTestPoint(pt.x, pt.y));
    }
  }, [hudOpen, approvals.length, replyText]);
  const onCloudEnter = () => {
    setCloudHovered(true);
    recalcPlacement();
    if (hoverTagTimerRef.current) window.clearTimeout(hoverTagTimerRef.current);
    hoverTagTimerRef.current = window.setTimeout(() => {
      if (!dragRef.current.active) {
        setHoverCount(bumpHoverCount());
        setHoverTagVisible(true);
      }
    }, 250);
  };

  const onCloudLeave = () => {
    if (dragRef.current.active || Date.now() < ignoreLeaveUntilRef.current) return;
    setCloudHovered(false);
    setHoverTagVisible(false);
    if (hoverTagTimerRef.current) {
      window.clearTimeout(hoverTagTimerRef.current);
      hoverTagTimerRef.current = null;
    }
  };

  const runQuick = async (text: string, action?: SelectionActionId) => {
    const targetProjectId = activeBot?.id;
    const targetThreadId = activeThreadId;
    const targetDraftKey = draftKeyFor(targetThreadId, targetProjectId);
    const targetDraft = getDraft(draftsByKey, targetDraftKey);
    const trimmed = text.trim();
    const attached = targetDraft.files;
    if ((!trimmed && attached.length === 0 && !action) || !window.nimbus) return;
    // While the bot works, what you add goes into the job; the chat is not cleared for a new one
    const adding = Boolean(targetThreadId && (inFlightThreadsRef.current.has(targetThreadId) || runningThreadsRef.current.has(targetThreadId)));
    const ctx = deskCtx && hasContext(deskCtx, ctxParts) ? deskCtx : null;
    const wanted = showMeMode && !action ? showMePrompt(trimmed) : trimmed;
    const asked = ctx ? buildContextPrompt(wanted, ctx, ctxParts, action) : wanted;
    const prompt = `${attachedFilesLine(attached)}${asked || 'Inspect the attached file(s).'}`.trim();
    const actionLabel = action ? SELECTION_ACTIONS.find((a) => a.id === action)?.label : '';
    const label = [actionLabel, wanted].filter(Boolean).join(': ') || attached.map((f) => f.name).join(', ');
    launchMessage(label, inputRef.current);
    setDeskCtx(null);
    setShowMeMode(false);
    setPasteFor(ctx?.app && ctx.selectedText && ctxParts.selection && targetThreadId ? { threadId: targetThreadId, app: ctx.app, since: Date.now() } : null);
    setCommand('', targetDraftKey);
    setFiles([], targetDraftKey);
    if (targetThreadId) {
      setSentByThread((cur) => ({ ...cur, [targetThreadId]: { label, at: Date.now() } }));
      if (!adding) {
        inFlightThreadsRef.current.add(targetThreadId);
        showSent(targetThreadId, label);
      }
    }
    try {
      const res = await window.nimbus.runPrompt({
        prompt,
        projectId: targetProjectId,
        threadId: targetThreadId,
        source: 'mascot',
      });
      if (!res.ok && res.error) {
        if (!res.assistantMsg) say(res.error); // otherwise the chat says what went wrong
        if (attached.length > 0) setFiles((cur) => [...attached, ...cur], targetDraftKey);
      }
    } catch {
      // Nothing typed is lost, and it says so
      setCommand((cur) => cur || trimmed, targetDraftKey);
      if (attached.length > 0) setFiles((cur) => [...attached, ...cur], targetDraftKey);
      say('That did not go through. Try again.');
    } finally {
      if (targetThreadId && !adding) {
        inFlightThreadsRef.current.delete(targetThreadId);
        clearSent(targetThreadId);
      }
    }
  };

  /** Main-process drag (smooth, no per-move IPC) when the bridge supports it; else the per-frame moveBy fallback. */
  const nativeDrag = typeof window.nimbus?.mascotDragStart === 'function';

  const stopDragLoop = () => {
    if (dragRef.current.rafId !== null) {
      cancelAnimationFrame(dragRef.current.rafId);
      dragRef.current.rafId = null;
    }
  };

  const runDragFrame = () => {
    const d = dragRef.current;
    if (!d.active) {
      d.rafId = null;
      return;
    }
    if (d.moved && nativeDrag) {
      // The main process moves the window; the page only animates the lean.
      const vx = d.latestX - d.prevFrameX;
      const rawTilt = Math.max(-8, Math.min(8, vx * 0.45));
      d.tilt = d.tilt * 0.65 + rawTilt * 0.35;
      cloudMotionRef.current?.style.setProperty('--cloud-tilt', `${d.tilt.toFixed(2)}deg`);
    } else if (d.moved) {
      const targetX = Math.round(d.latestX - d.startX);
      const targetY = Math.round(d.latestY - d.startY);
      const stepX = targetX - d.sentX;
      const stepY = targetY - d.sentY;
      if (stepX !== 0 || stepY !== 0) {
        moveWindowBy(stepX, stepY);
        d.sentX += stepX;
        d.sentY += stepY;
      }
      const vx = d.latestX - d.prevFrameX;
      const rawTilt = Math.max(-8, Math.min(8, vx * 0.45));
      d.tilt = d.tilt * 0.65 + rawTilt * 0.35;
      cloudMotionRef.current?.style.setProperty('--cloud-tilt', `${d.tilt.toFixed(2)}deg`);
    }
    d.prevFrameX = d.latestX;
    d.rafId = requestAnimationFrame(runDragFrame);
  };

  const onPointerDownCloud = (e: React.PointerEvent) => {
    stopDragLoop();
    dragRef.current = {
      active: true,
      startX: e.screenX,
      startY: e.screenY,
      latestX: e.screenX,
      latestY: e.screenY,
      sentX: 0,
      sentY: 0,
      prevFrameX: e.screenX,
      tilt: 0,
      moved: false,
      rafId: null,
    };
    cloudMotionRef.current?.style.setProperty('--cloud-tilt', '0deg');
    setHoverTagVisible(false);
    if (hoverTagTimerRef.current) {
      window.clearTimeout(hoverTagTimerRef.current);
      hoverTagTimerRef.current = null;
    }
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    if (nativeDrag) window.nimbus?.mascotDragStart?.();
    dragRef.current.rafId = requestAnimationFrame(runDragFrame);
  };

  const onPointerMoveCloud = (e: React.PointerEvent) => {
    const d = dragRef.current;
    if (!d.active) return;
    d.latestX = e.screenX;
    d.latestY = e.screenY;
    if (!d.moved && Math.hypot(e.screenX - d.startX, e.screenY - d.startY) > 3) {
      d.moved = true;
      setIsDragging(true);
    }
  };

  const finishDrag = async (allowClick: boolean) => {
    const d = dragRef.current;
    if (!d.active) return;
    stopDragLoop();
    let wasMoved = d.moved;
    if (nativeDrag) {
      d.active = false;
      ignoreLeaveUntilRef.current = Date.now() + 180;
      // Main moved the window; it stays exactly where it was dropped.
      const res = await window.nimbus?.mascotDragEnd?.().catch(() => false);
      wasMoved = wasMoved || (typeof res === 'boolean' ? res : Boolean(res?.moved));
    } else if (wasMoved) {
      const targetX = Math.round(d.latestX - d.startX);
      const targetY = Math.round(d.latestY - d.startY);
      const stepX = targetX - d.sentX;
      const stepY = targetY - d.sentY;
      if (stepX !== 0 || stepY !== 0) {
        moveWindowBy(stepX, stepY);
        d.sentX += stepX;
        d.sentY += stepY;
      }
    }
    d.active = false;
    d.tilt = 0;
    cloudMotionRef.current?.style.setProperty('--cloud-tilt', '0deg');
    setIsDragging(false);

    if (wasMoved) {
      // Only the pop-ups' side can change; nothing moves.
      syncAnchorToScreen();
    } else if (allowClick) {
      syncAnchorToScreen();
      const next = !hudOpenRef.current;
      setHudOpen(next);
      if (next) {
        window.setTimeout(() => inputRef.current?.focus(), 60);
      }
    }
  };

  const onPointerUpCloud = () => { void finishDrag(true); };
  const onPointerCancelCloud = () => { void finishDrag(false); };

  const effectiveMood: MascotMood = busy
    ? activeRun?.streamText
      ? 'speaking'
      : liveTrace?.steps.some((s) => s.status === 'running') ||
          liveTrace?.checklist?.some((i) => i.status === 'in_progress')
        ? 'orchestrating'
        : 'thinking'
    : approvals.length > 0 || waitingForYou
      ? 'approval'
      : command.trim().length > 0
        ? 'listening'
        : 'idle';

  // Per-bot mascot look and name (set in the Mascot customizer; updates live via the storage event).
  const allMascotLooks = useAllMascotLooks();
  const mascotLook = useMascotLook(activeBot?.id);
  const botName = mascotLook?.name || activeBot?.name || 'Nimbus';

  // Ordered bots: Pinned first (in pin order), then Recent (sorted by last activity), matching the sidebar.
  const lastActivityByBot = useMemo(() => {
    const map = new Map<string, number>();
    for (const t of nimbusState?.threads || []) {
      const ts = Date.parse(t.updatedAt || t.createdAt || '') || 0;
      if (ts > (map.get(t.projectId) ?? 0)) map.set(t.projectId, ts);
    }
    return map;
  }, [nimbusState?.threads]);

  const { pinnedBots, recentBots, orderedBots } = useMemo(() => {
    const pinnedSet = new Set(pinnedIds);
    const byId = new Map(bots.map((b) => [b.id, b]));
    const pinned: Project[] = [];
    for (const id of pinnedIds) {
      const found = byId.get(id);
      if (found) pinned.push(found);
    }
    const recent = bots
      .filter((b) => !pinnedSet.has(b.id))
      .sort((a, b) => {
        const diff = (lastActivityByBot.get(b.id) ?? 0) - (lastActivityByBot.get(a.id) ?? 0);
        return diff !== 0 ? diff : a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' });
      });
    return { pinnedBots: pinned, recentBots: recent, orderedBots: [...pinned, ...recent] };
  }, [bots, pinnedIds, lastActivityByBot]);

  const showBotSearch = bots.length > 6;
  const normalizedBotQuery = showBotSearch ? botQuery.trim().toLowerCase() : '';
  const matchesBotQuery = useCallback(
    (bot: Project) => {
      if (!normalizedBotQuery) return true;
      const customName = allMascotLooks[bot.id]?.name || '';
      return (
        customName.toLowerCase().includes(normalizedBotQuery) ||
        bot.name.toLowerCase().includes(normalizedBotQuery)
      );
    },
    [normalizedBotQuery, allMascotLooks],
  );

  const visiblePinnedBots = useMemo(() => pinnedBots.filter(matchesBotQuery), [pinnedBots, matchesBotQuery]);
  const visibleRecentBots = useMemo(() => recentBots.filter(matchesBotQuery), [recentBots, matchesBotQuery]);
  const visibleMenuBots = useMemo(
    () => [...visiblePinnedBots, ...visibleRecentBots],
    [visiblePinnedBots, visibleRecentBots],
  );
  // Last menu item is always "Open Studio".
  const menuItemCount = visibleMenuBots.length + 1;

  const selectBot = useCallback(
    (bot: Project) => {
      const st = botStatus(bot.id, nimbusState?.threads || [], runningThreadsRef.current);
      window.nimbus?.setActive(bot.id, st.status === 'waiting' && st.threadId ? st.threadId : undefined);
    },
    [nimbusState?.threads],
  );

  const closeBotMenu = useCallback((returnFocusTo: 'pill' | 'input' | 'none' = 'none') => {
    setBotMenuOpen(false);
    setBotQuery('');
    if (returnFocusTo === 'pill') {
      requestAnimationFrame(() => botPillRef.current?.focus());
    } else if (returnFocusTo === 'input') {
      requestAnimationFrame(() => inputRef.current?.focus());
    }
  }, []);

  const openBotMenu = useCallback(() => {
    setBotQuery('');
    const currentIdx = activeBot ? orderedBots.findIndex((b) => b.id === activeBot.id) : 0;
    setBotMenuIndex(currentIdx >= 0 ? currentIdx : 0);
    setBotMenuOpen(true);
  }, [activeBot, orderedBots]);

  // Autofocus textarea when popup opens; close bot menu when popup closes.
  useEffect(() => {
    if (hudOpen) {
      const id = window.setTimeout(() => inputRef.current?.focus(), 40);
      return () => window.clearTimeout(id);
    }
    setBotMenuOpen(false);
    setBotQuery('');
  }, [hudOpen]);

  // Auto-grow spotlight textarea up to 5 lines (136px).
  // Keep empty input locked to one line so long placeholders never wrap and stretch the bar.
  useLayoutEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    if (!command) {
      el.style.height = '40px';
      el.style.overflowY = 'hidden';
      return;
    }
    el.style.height = 'auto';
    const maxH = 136;
    el.style.height = `${Math.min(el.scrollHeight, maxH)}px`;
    el.style.overflowY = el.scrollHeight > maxH ? 'auto' : 'hidden';
  }, [command, hudOpen]);

  // Focus search input (when > 6 bots) or active item when bot menu opens.
  useEffect(() => {
    if (!botMenuOpen) return;
    const id = requestAnimationFrame(() => {
      if (showBotSearch) {
        botSearchRef.current?.focus();
      } else {
        botItemRefs.current[botMenuIndex]?.focus();
      }
    });
    return () => cancelAnimationFrame(id);
  }, [botMenuOpen, showBotSearch]);

  // Keep botMenuIndex within bounds when search filters the list.
  useEffect(() => {
    if (!botMenuOpen) return;
    if (botMenuIndex >= menuItemCount) {
      setBotMenuIndex(Math.max(0, menuItemCount - 1));
    }
  }, [botMenuOpen, botMenuIndex, menuItemCount]);

  // Scroll highlighted bot menu item into view.
  useEffect(() => {
    if (!botMenuOpen) return;
    const item = botItemRefs.current[botMenuIndex];
    item?.scrollIntoView({ block: 'nearest' });
    if (!showBotSearch) item?.focus();
  }, [botMenuOpen, botMenuIndex, showBotSearch]);

  // Load saved skills when popup opens or when user types `/`.
  useEffect(() => {
    if (!hudOpen) return;
    window.nimbus?.listSkills?.().then((list) => Array.isArray(list) && setSkills(list)).catch(() => {});
  }, [hudOpen]);

  useEffect(() => {
    if (/^\/[a-z0-9_-]*$/i.test(command)) {
      setSlashDismissed(false);
      if (command === '/') {
        window.nimbus?.listSkills?.().then((list) => Array.isArray(list) && setSkills(list)).catch(() => {});
      }
    }
  }, [command]);

  const slashSuggestions = useMemo<QuickSlashItem[]>(() => {
    if (busy || slashDismissed) return [];
    const m = /^\/([a-z0-9_-]*)$/i.exec(command);
    if (!m) return [];
    const q = m[1].toLowerCase();
    const skillItems: QuickSlashItem[] = matchSlashSuggestions(command, skills);
    const seen = new Set(skillItems.map((s) => s.command.toLowerCase()));
    const quickItems = QUICK_SLASH_ACTIONS.filter((item) => {
      if (seen.has(item.command.toLowerCase())) return false;
      if (!q) return true;
      return item.label.includes(q) || item.description.toLowerCase().includes(q);
    });
    return [...skillItems, ...quickItems].slice(0, 8);
  }, [busy, slashDismissed, command, skills]);

  useEffect(() => {
    setSlashIndex(0);
  }, [slashSuggestions.length, command]);

  const applySlashItem = (item: QuickSlashItem | undefined) => {
    if (!item) return;
    setSlashDismissed(true);
    if (item.prompt) {
      void runQuick(item.prompt);
      return;
    }
    setCommand(`${item.command} `);
    requestAnimationFrame(() => inputRef.current?.focus());
  };

  // Click outside closes bot menu (if open inside HUD) or closes popup.
  useEffect(() => {
    if (!hudOpen) return;
    const onMouseDown = (e: MouseEvent) => {
      const target = e.target as Node | null;
      if (!target) return;
      if (botMenuOpen && botMenuWrapRef.current && !botMenuWrapRef.current.contains(target) && !botMenuRef.current?.contains(target)) {
        setBotMenuOpen(false);
        setBotQuery('');
      }
      if (
        hudRef.current &&
        !hudRef.current.contains(target) &&
        !botMenuRef.current?.contains(target) &&
        (!cloudRef.current || !cloudRef.current.contains(target))
      ) {
        setBotMenuOpen(false);
        setBotQuery('');
        setHudOpen(false);
      }
    };
    document.addEventListener('mousedown', onMouseDown);
    return () => document.removeEventListener('mousedown', onMouseDown);
  }, [hudOpen, botMenuOpen]);

  // Global keyboard shortcuts while popup is open:
  // - Escape closes bot menu first, then slash list, then popup.
  // - Ctrl+Tab / Ctrl+Shift+Tab cycles bots in pinned -> recent order without opening the menu.
  useEffect(() => {
    if (!hudOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Tab' && e.ctrlKey && !e.altKey && !e.metaKey) {
        if (orderedBots.length <= 1) return;
        e.preventDefault();
        const curIdx = activeBot ? orderedBots.findIndex((b) => b.id === activeBot.id) : 0;
        const step = e.shiftKey ? -1 : 1;
        const nextIdx = ((curIdx < 0 ? 0 : curIdx) + step + orderedBots.length) % orderedBots.length;
        const nextBot = orderedBots[nextIdx];
        if (nextBot) selectBot(nextBot);
        return;
      }
      if (e.key === 'Escape') {
        if (e.defaultPrevented) return;
        e.preventDefault();
        if (botMenuOpen) {
          closeBotMenu('pill');
        } else if (slashSuggestions.length > 0) {
          setSlashDismissed(true);
        } else {
          setHudOpen(false);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [hudOpen, botMenuOpen, slashSuggestions.length, orderedBots, activeBot, selectBot, closeBotMenu]);

  const triggerBotMenuItem = (idx: number) => {
    if (idx < visibleMenuBots.length) {
      const picked = visibleMenuBots[idx];
      if (picked) selectBot(picked);
      closeBotMenu('input');
    } else {
      closeBotMenu('none');
      window.nimbus?.openStudio();
    }
  };

  const onBotMenuKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      closeBotMenu('pill');
      return;
    }
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setBotMenuIndex((i) => (i + 1) % menuItemCount);
      return;
    }
    if (e.key === 'ArrowUp') {
      e.preventDefault();
      setBotMenuIndex((i) => (i - 1 + menuItemCount) % menuItemCount);
      return;
    }
    if (e.key === 'Home') {
      if (e.target === botSearchRef.current && botQuery.length > 0) return;
      e.preventDefault();
      setBotMenuIndex(0);
      return;
    }
    if (e.key === 'End') {
      if (e.target === botSearchRef.current && botQuery.length > 0) return;
      e.preventDefault();
      setBotMenuIndex(Math.max(0, menuItemCount - 1));
      return;
    }
    if (e.key === 'Enter') {
      e.preventDefault();
      e.stopPropagation();
      triggerBotMenuItem(botMenuIndex);
    }
  };

  const onInputKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.nativeEvent.isComposing) return;
    if (slashSuggestions.length > 0) {
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        setSlashIndex((i) => (i + 1) % slashSuggestions.length);
        return;
      }
      if (e.key === 'ArrowUp') {
        e.preventDefault();
        setSlashIndex((i) => (i - 1 + slashSuggestions.length) % slashSuggestions.length);
        return;
      }
      if (e.key === 'Tab' || (e.key === 'Enter' && !e.shiftKey)) {
        e.preventDefault();
        applySlashItem(slashSuggestions[slashIndex]);
        return;
      }
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        setSlashDismissed(true);
        return;
      }
    }
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      void runQuick(command);
    }
  };

  const isWorkingMood = busy;
  // The last hand-off of this chat, while the other bots are on it
  const handed = useMemo(() => [...handoffLines(activeThread?.messages ?? []).lines.values()].flat().findLast((l) => l.kind === 'sent')?.notes ?? [], [activeThread?.messages]);
  const helpers = talkBots(handed, {
    handoffs: new Map(nimbusState?.handoffs?.map((h) => [h.id, h])),
    threads: new Map(nimbusState?.threads.map((t) => [t.id, t])),
    isBusy: (id) => runningThreads.has(id),
    bot: (n) => {
      const thread = nimbusState?.threads.find((t) => t.id === n.otherThreadId);
      const p = bots.find((b) => (thread ? b.id === thread.projectId : b.name === n.to));
      return { id: p?.id, name: p?.name ?? n.to, accent: p?.accent, threadId: null };
    },
    doing: (id) => {
      const trace = (live.runs[id] ?? live.background[id])?.trace;
      return trace ? liveProgressLine({ checklist: trace.checklist, steps: trace.steps, prompt: '' }) : '';
    },
  });
  const talk = useHandoffTalk(helpers);
  const talkScene = talk && <HandoffScene small talk={talk} from={{ id: activeBot?.id, name: botName, accent: activeBot?.accent, threadId: null }} bots={helpers} />;
  // The cloud acts out the work itself, with the thing on the side that has room
  const cloudHopRef = useRef<HTMLDivElement>(null);
  const propSide = anchor.h === 'left' ? 'right' : 'left';
  const waitsForYou = approvals.length > 0 || waitingForYou;
  const acted = useScenes(
    waitsForYou || talk ? null : busy ? workScene({ steps: liveTrace?.steps, prompt: lastPrompt, talking: Boolean(activeRun?.streamText?.trim()) }) : null,
    cloudHopRef,
  );
  const showWhisper = !isDragging && !hudOpen && approvals.length === 0 && !hoverTagVisible && (isWorkingMood || Boolean(talk) || Boolean(whisperText));

  // K2: re-measure and report cloud rect after anchor or whisper layout changes commit
  useEffect(() => {
    reportMeasuredCloudRect();
  }, [anchor.h, anchor.v, showWhisper]);
  const statusWord = approvals.length > 0 || waitingForYou ? 'waiting for you' : isWorkingMood ? 'working' : 'idle';
  const checklistItems = liveTrace?.checklist || [];
  const currentStepLabel = busy ? liveProgressLine({ checklist: checklistItems, steps: liveTrace?.steps, prompt: lastPrompt }) : '';
  /** The other bots, in one line: who needs you first, then who is at work. */
  const othersLine = (() => {
    const named = (want: 'waiting' | 'working') => bots.filter((b) => b.id !== activeBot?.id && botStatus(b.id, (nimbusState?.threads || []).filter((t) => !t.team), runningThreads).status === want).map((b) => allMascotLooks[b.id]?.name || b.name);
    const waiting = named('waiting');
    if (waiting.length) return waiting.length === 1 ? `${waiting[0]} needs you` : `${waiting.length} other bots need you`;
    const working = named('working');
    return !working.length ? '' : working.length === 1 ? `${working[0]} is working too` : `${working.length} other bots are working`;
  })();
  const determinateRatio =
    checklistItems.length > 0
      ? checklistItems.filter((i) => i.status === 'completed').length / checklistItems.length
      : null;

  // The cloud is pinned to the window's centre; the whisper sits just above or below it, on the anchor's side.
  const cloudOffset = `calc(50% - ${CLOUD_SIZE / 2}px)`;
  const besideCloud = `calc(50% + ${CLOUD_SIZE / 2 + 6}px)`;
  const whisperStyle: React.CSSProperties = {
    position: 'absolute',
    ...(anchor.h === 'left' ? { left: cloudOffset } : { right: cloudOffset }),
    ...(anchor.v === 'top' ? { top: besideCloud } : { bottom: besideCloud }),
  };

  // The conversation follows the reply as it grows, unless you scrolled up to read
  const talkRef = useRef<HTMLDivElement>(null);
  const followRef = useRef(true);
  const lastScrollRef = useRef({ top: 0, height: 0 });
  useLayoutEffect(() => {
    if (lastPrompt) followRef.current = true;
  }, [lastPrompt]);
  useLayoutEffect(() => {
    const el = talkRef.current;
    if (el && followRef.current && !slashSuggestions.length) el.scrollTop = el.scrollHeight;
  });

  const stopRun = () => {
    window.nimbus?.cancelRun(activeThreadId)
      .then((res) => { if (res?.message) say(res.message); })
      .catch(() => say('Could not stop it. Try again.'));
  };
  const copyReply = (text: string) => {
    void window.nimbus?.copyText?.(text).then((ok) => say(ok ? 'Copied.' : 'Could not copy.')).catch(() => say('Could not copy.'));
  };

  const hasInputContent = Boolean(command.trim() || files.length > 0);
  const showBelowBar =
    files.length > 0 ||
    Boolean(deskCtx) ||
    showMeMode ||
    Boolean(pasteReply) ||
    slashSuggestions.length > 0 ||
    approvals.length > 0 ||
    Boolean(notice || lastPrompt || isWorkingMood || replyText || talk);

  const renderBotMenuRow = (bot: Project, flatIdx: number) => {
    const st = botStatus(bot.id, nimbusState?.threads || [], runningThreads);
    const isCurrent = bot.id === activeBot?.id;
    const isHighlighted = flatIdx === botMenuIndex;
    const label = allMascotLooks[bot.id]?.name || bot.name;
    const isRunning = st.status === 'working';
    return (
      <button
        key={bot.id}
        ref={(el) => {
          botItemRefs.current[flatIdx] = el;
        }}
        type="button"
        role="menuitemradio"
        aria-checked={isCurrent}
        onMouseEnter={() => setBotMenuIndex(flatIdx)}
        onClick={() => triggerBotMenuItem(flatIdx)}
        className={`flex w-full cursor-pointer items-center gap-3 rounded-[14px] px-2.5 py-1.5 text-left text-[13.5px] text-fg focus-visible:outline-none ${isHighlighted ? 'bg-hover' : ''}`}
      >
        <CloudMascotAvatar
          size={30}
          bare
          mood={st.status === 'waiting' ? 'approval' : isRunning ? 'thinking' : 'idle'}
          accent={bot.accent}
          look={allMascotLooks[bot.id]}
          seed={bot.id}
          className="shrink-0"
        />
        <span className="min-w-0 flex-1 truncate">{label}</span>
        {isRunning && (
          <span
            className="h-2 w-2 rounded-full bg-success shrink-0"
            title="Running"
            aria-label="Running"
          />
        )}
        {isCurrent && <Check aria-hidden className="h-3.5 w-3.5 shrink-0 text-fg-muted" />}
      </button>
    );
  };

  return (
    <div className="relative h-screen w-screen pointer-events-none">
      {/* The bar you ask in. It opens out of the cloud, and the conversation unfolds on its far side, so the line
          you type in always stays next to the cloud. */}
      {!isDragging && hudPresence.mounted && (
        <div
          ref={hudRef}
          data-mascot-hit={hudPresence.closing ? undefined : ''}
          data-state={hudPresence.closing ? 'closing' : 'open'}
          data-side={placement.side}
          style={{
            position: 'fixed',
            left: placement.left,
            ...(placement.side === 'below' ? { top: placement.top } : { bottom: placement.bottom }),
            '--ask-x': `${placement.originX}px`,
          } as unknown as React.CSSProperties}
          className={`nimbus-ask z-30 flex w-[480px] max-w-[calc(100vw-24px)] text-fg ${anchor.v === 'top' ? 'flex-col' : 'flex-col-reverse'} ${
            hudPresence.closing ? 'pointer-events-none' : 'pointer-events-auto'
          }`}
        >
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void runQuick(command);
            }}
            className="flex shrink-0 items-end gap-1 p-2"
          >
            {/* The bot you are talking to: its face opens the list of bots */}
            <div ref={botMenuWrapRef} className="relative shrink-0">
              <button
                ref={botPillRef}
                type="button"
                aria-haspopup="menu"
                aria-expanded={botMenuOpen}
                aria-label={`Switch bot, current bot ${botName}`}
                title={`${botName} (Ctrl+Tab to switch)`}
                onClick={() => (botMenuOpen ? closeBotMenu('pill') : openBotMenu())}
                onKeyDown={(e) => {
                  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
                    e.preventDefault();
                    openBotMenu();
                  }
                }}
                className="flex h-10 cursor-pointer items-center gap-0.5 rounded-full pl-1 pr-1.5 hover:bg-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
              >
                <span key={activeBot?.id} className="nimbus-ask-face">
                  <CloudMascotAvatar mood={effectiveMood} size={34} bare seed={activeBot?.id} accent={activeBot?.accent} look={mascotLook} />
                </span>
                <ChevronDown aria-hidden className={`h-3 w-3 shrink-0 text-fg-faint transition-transform ${botMenuOpen ? 'rotate-180' : ''}`} />
              </button>

              {botMenuOpen && createPortal(
                <div
                  ref={botMenuRef}
                  data-mascot-hit
                  role="menu"
                  aria-label="Switch bot"
                  onKeyDown={onBotMenuKeyDown}
                  style={{ transformOrigin: anchor.v === 'top' ? '24px 0' : '24px 100%' }}
                  className="nimbus-ask-menu fixed pointer-events-auto overflow-y-auto overscroll-contain z-40 w-[248px] p-1.5 text-fg"
                >
                  {showBotSearch && (
                    <div className="relative mb-1.5 px-0.5">
                      <Search
                        aria-hidden
                        className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-fg-faint"
                      />
                      <input
                        ref={botSearchRef}
                        type="text"
                        value={botQuery}
                        onChange={(e) => {
                          setBotQuery(e.target.value);
                          setBotMenuIndex(0);
                        }}
                        placeholder="Search bots"
                        aria-label="Search bots"
                        className="w-full rounded-[14px] bg-subtle py-2 pl-9 pr-3 text-[13.5px] text-fg placeholder:text-fg-muted focus:outline-none"
                      />
                    </div>
                  )}

                  <div className="space-y-0.5 pr-0.5">
                    {visiblePinnedBots.length > 0 && (
                      <>
                        {visibleRecentBots.length > 0 && (
                          <div className="px-2.5 pt-1 pb-0.5 text-[12px] text-fg-faint">
                            Pinned
                          </div>
                        )}
                        {visiblePinnedBots.map((bot, i) => renderBotMenuRow(bot, i))}
                      </>
                    )}

                    {visibleRecentBots.length > 0 && (
                      <>
                        {visiblePinnedBots.length > 0 && (
                          <div className="px-2.5 pt-1.5 pb-0.5 text-[12px] text-fg-faint">
                            Recent
                          </div>
                        )}
                        {visibleRecentBots.map((bot, i) =>
                          renderBotMenuRow(bot, visiblePinnedBots.length + i),
                        )}
                      </>
                    )}

                    {visibleMenuBots.length === 0 && (
                      <div className="px-2.5 py-3 text-center text-[13px] text-fg-muted">
                        No matching bots
                      </div>
                    )}
                  </div>

                  <div className="mt-1">
                    <button
                      ref={(el) => {
                        botItemRefs.current[visibleMenuBots.length] = el;
                      }}
                      type="button"
                      role="menuitem"
                      onMouseEnter={() => setBotMenuIndex(visibleMenuBots.length)}
                      onClick={() => triggerBotMenuItem(visibleMenuBots.length)}
                      className={`flex w-full cursor-pointer items-center gap-3 rounded-[14px] px-2.5 py-2 text-left text-[13.5px] text-fg-muted focus-visible:outline-none ${
                        botMenuIndex === visibleMenuBots.length ? 'bg-hover text-fg' : ''
                      }`}
                    >
                      <span className="grid w-[30px] shrink-0 place-items-center"><ExternalLink aria-hidden className="h-4 w-4 stroke-[1.75]" /></span>
                      <span>Open Nimbus</span>
                    </button>
                  </div>
                </div>, document.body,
              )}
            </div>

            <textarea
              ref={inputRef}
              rows={1}
              value={command}
              readOnly={voicePhase !== 'idle'}
              onChange={(e) => setCommand(e.target.value)}
              onKeyDown={onInputKeyDown}
              placeholder={voicePhase !== 'idle' ? 'Listening…' : showMeMode ? 'What should I show you?' : deskCtx?.selectedText && ctxParts.selection ? 'Ask about the selected text' : busy ? `${botName} is on it` : `Ask ${botName}`}
              aria-label={`Ask ${botName} anything`}
              className={`nimbus-ask-input min-w-0 flex-1 resize-none bg-transparent px-1 py-2 text-[15px] leading-6 text-fg placeholder:text-fg-muted focus:outline-none ${command ? '' : 'whitespace-nowrap'}`}
            />

            <div className="flex h-10 shrink-0 items-center">
              {!busy && (
                <DictateButton
                  inputRef={inputRef}
                  compact
                  onPhaseChange={setVoicePhase}
                  onText={setCommand}
                  className="flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-full text-fg-muted hover:bg-hover hover:text-fg"
                />
              )}
              {/* Send pops in once there is something to send; while the bot works an empty box offers Stop */}
              <span className="nimbus-ask-send" data-on={busy || hasInputContent ? '' : undefined}>
                {busy && !hasInputContent ? (
                  <button
                    type="button"
                    onClick={stopRun}
                    aria-label="Stop"
                    className="grid h-9 w-9 shrink-0 cursor-pointer place-items-center rounded-full bg-fg text-canvas hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                  >
                    <Square aria-hidden className="h-3 w-3 fill-current" />
                  </button>
                ) : (
                  <button
                    type="submit"
                    aria-label="Send"
                    disabled={!hasInputContent}
                    className="grid h-9 w-9 shrink-0 cursor-pointer place-items-center rounded-full bg-accent text-on-accent hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                  >
                    <ArrowUp aria-hidden className="h-[18px] w-[18px] stroke-[2.25]" />
                  </button>
                )}
              </span>
            </div>
          </form>

          {showBelowBar && (
            <div
              ref={talkRef}
              onScroll={(e) => {
                const el = e.currentTarget;
                const last = lastScrollRef.current;
                if (el.scrollHeight - el.scrollTop - el.clientHeight < 8) followRef.current = true;
                // Moved up by hand (scrollbar, keys, wheel), not because the content got shorter
                else if (el.scrollTop < last.top - 2 && el.scrollHeight >= last.height) followRef.current = false;
                lastScrollRef.current = { top: el.scrollTop, height: el.scrollHeight };
              }}
              onWheel={(e) => { if (e.deltaY < 0) followRef.current = false; }}
              className={`nimbus-ask-talk min-h-0 space-y-3 overflow-y-auto overscroll-contain px-4 ${anchor.v === 'top' ? 'pb-4 pt-1.5' : 'pb-1.5 pt-4'}`}
            >
              {/* Opened with the Show me key */}
              {showMeMode && (
                <div className="nimbus-enter-rise flex items-center gap-2 text-[13px] text-fg-muted">
                  <span className="min-w-0 flex-1 truncate">{botName} points on your screen. You do the clicking.</span>
                  <button
                    type="button"
                    onClick={() => setShowMeMode(false)}
                    className="shrink-0 cursor-pointer rounded-full px-2.5 py-1 text-fg hover:bg-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                  >
                    Ask normally
                  </button>
                </div>
              )}

              {/* What was on screen when the bar opened */}
              {deskCtx && (
                <HudContextBar
                  ctx={deskCtx}
                  parts={ctxParts}
                  onParts={setCtxParts}
                  onClear={() => setDeskCtx(null)}
                  onAction={(id) => void runQuick(command, id)}
                  disabled={busy}
                />
              )}

              {/* Attached files */}
              {files.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {files.map((f, i) => (
                    <span key={`${f.path || f.name}-${i}`} className="nimbus-enter-pop inline-flex max-w-[220px] items-center gap-1 rounded-full bg-subtle py-1 pl-3 pr-1 text-[12.5px] text-fg">
                      <span className="truncate">{f.name}</span>
                      <button
                        type="button"
                        aria-label={`Remove ${f.name}`}
                        className="grid h-5 w-5 shrink-0 cursor-pointer place-items-center rounded-full text-fg-muted hover:bg-hover hover:text-fg"
                        onClick={() => setFiles((cur) => cur.filter((_, j) => j !== i))}
                      >
                        <X aria-hidden className="h-3 w-3" />
                      </button>
                    </span>
                  ))}
                </div>
              )}

              {/* Skills and quick actions, when the line starts with / */}
              {slashSuggestions.length > 0 && (
                <div role="listbox" aria-label="Slash skills and quick actions" className="-mx-2">
                  {slashSuggestions.map((item, idx) => (
                    <button
                      key={item.command}
                      type="button"
                      role="option"
                      aria-selected={idx === slashIndex}
                      ref={(el) => { if (idx === slashIndex) el?.scrollIntoView({ block: 'nearest' }); }}
                      onMouseMove={() => setSlashIndex(idx)}
                      onMouseDown={(e) => {
                        e.preventDefault();
                        applySlashItem(item);
                      }}
                      className={`flex w-full cursor-pointer items-baseline gap-3 rounded-[14px] px-3 py-2 text-left text-[13.5px] ${idx === slashIndex ? 'bg-hover' : ''}`}
                    >
                      <span className="shrink-0 text-fg">{item.command}</span>
                      <span className="min-w-0 flex-1 truncate text-[13px] text-fg-muted">{item.description}</span>
                    </button>
                  ))}
                </div>
              )}

              {(lastPrompt || isWorkingMood || replyText || talk) && slashSuggestions.length === 0 && approvals.length === 0 && (
                <div className="space-y-3">
                  {lastPrompt && (
                    <div key={lastPrompt} className="nimbus-enter-fade flex justify-end">
                      <SentBubble text={lastPrompt} />
                    </div>
                  )}
                  {replyText && (
                    <div className="nimbus-reply-settle nimbus-ask-reply select-text" aria-live="polite">
                      <SteadyReply text={replyText} live={Boolean(activeRun?.streamText)} streaming={busy} />
                    </div>
                  )}
                  {talkScene}
                  {isWorkingMood && !talkScene && (
                    <div className="nimbus-line-in flex items-center gap-2 text-[14px] text-fg-muted">
                      <LiveLine text={currentStepLabel || 'Looking into it'} />
                      <Elapsed key={runStartedAt} since={runStartedAt} />
                    </div>
                  )}
                  {!isWorkingMood && replyText && !pasteReply && (
                    <div className="nimbus-enter-fade -ml-2 flex items-center text-[13px] text-fg-muted">
                      <button type="button" onClick={() => copyReply(replyText)} className="cursor-pointer rounded-full px-2 py-1 hover:bg-hover hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent">Copy</button>
                      <button type="button" onClick={() => void window.nimbus?.openStudio()} className="cursor-pointer rounded-full px-2 py-1 hover:bg-hover hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent">Open chat</button>
                    </div>
                  )}
                </div>
              )}

              {pasteReply && pasteFor && (
                <PasteBackRow
                  app={pasteFor.app}
                  onPaste={() => {
                    const text = pastableText(pasteReply);
                    void window.nimbus?.pasteBack?.(text).then((res) => {
                      if (res?.ok) {
                        setPasteFor(null);
                        setHudOpen(false);
                      } else if (res?.error) say(res.error);
                    }).catch(() => say(`Could not paste into ${pasteFor.app}. Copy it instead.`));
                  }}
                  onCopy={() => copyReply(pastableText(pasteReply))}
                />
              )}

              {/* What needs your yes takes the conversation's place until you have answered */}
              {approvals.map((apr) => (
                <div key={apr.id} role="group" aria-label="Needs your yes" className="nimbus-enter-rise space-y-3 rounded-[20px] bg-subtle p-4">
                  <div className="text-[14px] leading-snug">
                    <div className="font-medium text-fg">This needs your OK</div>
                    <div className="mt-0.5 text-fg-muted">{describeToolStep(apr.toolName, apr.args, true)}</div>
                    {argLines(apr.args).map(([name, value]) => (
                      <div key={name} className="mt-1.5 flex gap-3 text-[13px]">
                        <span className="w-16 shrink-0 truncate text-fg-muted">{name}</span>
                        <span className="line-clamp-2 min-w-0 break-words text-fg">{value}</span>
                      </div>
                    ))}
                  </div>
                  <details className="text-[12.5px] text-fg-muted">
                    <summary className="cursor-pointer select-none">Details</summary>
                    <pre className="mt-2 max-h-24 overflow-auto whitespace-pre-wrap break-all font-mono text-[11.5px]">{JSON.stringify(apr.args, null, 2)}</pre>
                  </details>
                  <div className="flex items-center gap-1 text-[13px] font-medium">
                    <button type="button" onClick={() => window.nimbus?.resolveApproval(apr.id, 'allow')} className="cursor-pointer rounded-full bg-fg px-4 py-2 text-canvas hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent">Allow</button>
                    <button type="button" onClick={() => window.nimbus?.resolveApproval(apr.id, 'allow_session')} className="cursor-pointer rounded-full px-3 py-2 text-fg hover:bg-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent">Always</button>
                    <button type="button" onClick={() => window.nimbus?.resolveApproval(apr.id, 'deny')} className="cursor-pointer rounded-full px-3 py-2 text-danger-text hover:bg-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent">Don't allow</button>
                  </div>
                </div>
              ))}

              {notice && <p role="status" className="nimbus-enter-fade text-[13px] text-fg-muted">{notice}</p>}
            </div>
          )}
        </div>
      )}

      {/* Floating Whisper Pill when HUD is closed (live thinking or fresh reply) */}
      {showWhisper && (
        <button
          type="button"
          data-mascot-hit
          onClick={() => {
            syncAnchorToScreen();
            setHudOpen(true);
            window.setTimeout(() => inputRef.current?.focus(), 60);
          }}
          style={whisperStyle}
          className={`nimbus-ask-whisper overflow-hidden animate-nimbus-hud-in pointer-events-auto w-max cursor-pointer px-4 py-2.5 text-left text-[13px] leading-snug text-fg-muted hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent ${talkScene ? 'max-w-[404px]' : 'max-w-[280px]'}`}
        >
          {talkScene ? talkScene : isWorkingMood ? <LiveLine text={currentStepLabel || 'Looking into it'} /> : <span className="line-clamp-2">{whisperText}</span>}
        </button>
      )}

      {/* Draggable Cute Floating Cloud Mascot (hover area = cloud shape, E2 effects 1, 2, 5, 6, 7) */}
      <div
        ref={cloudRef}
        data-mascot-hit
        onDragOver={(e) => {
          if (!e.dataTransfer.types.includes('Files')) return;
          e.preventDefault();
          e.dataTransfer.dropEffect = 'copy';
          setDropping(true);
        }}
        onDragLeave={() => setDropping(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDropping(false);
          const added = attachmentsFrom(e.dataTransfer.files, (f) => window.nimbus!.pathForFile(f as unknown as File));
          if (!added.length) return;
          setFiles((prev) => [...prev, ...added]);
          syncAnchorToScreen();
          setHudOpen(true);
          window.setTimeout(() => inputRef.current?.focus(), 60);
        }}
        onMouseEnter={onCloudEnter}
        onMouseLeave={onCloudLeave}
        onPointerDown={onPointerDownCloud}
        onPointerMove={onPointerMoveCloud}
        onPointerUp={onPointerUpCloud}
        onPointerCancel={onPointerCancelCloud}
        onLostPointerCapture={() => { if (!nativeDrag) void finishDrag(false); }}
        style={{ position: 'absolute', left: cloudOffset, top: cloudOffset, width: CLOUD_SIZE }}
        className={`pointer-events-auto flex flex-col items-center ${isDragging ? 'cursor-grabbing' : 'cursor-grab'} ${dropping ? 'scale-110' : ''}`}
      >
        {/* E2 #5: Name and status hover tag (250ms delay, flips with anchor corner, pointer-events-none) */}
        {hoverTagVisible && !hudOpen && approvals.length === 0 && !isDragging && (
          <div
            role="status"
            className={`animate-nimbus-hud-in pointer-events-none absolute z-20 whitespace-nowrap rounded-2xl border border-hairline bg-surface px-3 py-1.5 text-left shadow-md ${
              anchor.h === 'left' ? 'left-0' : 'right-0'
            } ${
              placement.tagBelow ? 'top-full mt-2' : 'bottom-full mb-2'
            }`}
          >
            <div className="text-[12px] font-medium leading-snug text-fg">
              {botName} · <span className="text-fg-muted capitalize">{statusWord}</span>
            </div>
            {isWorkingMood && currentStepLabel ? (
              <div className="max-w-[220px] truncate text-[11px] leading-snug text-fg-muted">
                {currentStepLabel.slice(0, 40)}
              </div>
            ) : !isWorkingMood && !othersLine && hoverCount <= 5 ? (
              <div className="text-[11px] leading-snug text-fg-muted">Click to chat · Drag to move</div>
            ) : null}
            {othersLine && <div className="max-w-[220px] truncate text-[11px] leading-snug text-fg-muted">{othersLine}</div>}
          </div>
        )}

        {/* E2 #1 + E4: Hover lift, held scale + smoothed tilt via CSS var, gentle settle on release */}
        <div
          ref={cloudMotionRef}
          data-hovered={cloudHovered && !isDragging ? 'true' : undefined}
          data-dragging={isDragging ? 'true' : undefined}
          className="nimbus-cloud-lift relative"
        >
          {/* E2 #7: Thin 1.5px hover progress ring while working */}
          {cloudHovered && isWorkingMood && (
            <svg
              aria-hidden
              viewBox="0 0 100 100"
              className={`pointer-events-none absolute -inset-1 h-[calc(100%+8px)] w-[calc(100%+8px)] opacity-60 ${
                determinateRatio === null ? 'nimbus-hover-progress' : '-rotate-90'
              }`}
            >
              <defs>
                <linearGradient id="nimbus-hover-ring-grad" x1="0%" y1="0%" x2="100%" y2="100%">
                  <stop offset="0%" stopColor="var(--accent)" />
                  <stop offset="35%" stopColor="var(--success)" />
                  <stop offset="70%" stopColor="var(--warning)" />
                  <stop offset="100%" stopColor="var(--danger)" />
                </linearGradient>
              </defs>
              <circle
                cx="50"
                cy="50"
                r="47"
                fill="none"
                stroke="url(#nimbus-hover-ring-grad)"
                strokeWidth="1.5"
                strokeLinecap="round"
                strokeDasharray={
                  determinateRatio !== null
                    ? `${Math.max(12, Math.round(295 * determinateRatio))} 295`
                    : '110 185'
                }
              />
            </svg>
          )}

          <div ref={cloudHopRef} style={{ transformOrigin: '50% 92%' }}>
          <CloudMascotAvatar
            mood={isProud(acted.shown) ? 'success' : effectiveMood}
            size={92}
            eyeOffset={cloudHovered || isDragging ? undefined : eyesOn(acted.shown, propSide)}
            interactive
            hovered={cloudHovered || isDragging}
            look={mascotLook}
            accent={activeBot?.accent}
            seed={activeBot?.id}
            className={isDragging ? '!cursor-grabbing' : '!cursor-grab'}
          />
          </div>
          <span className={`pointer-events-none absolute bottom-1 ${propSide === 'left' ? 'right-full -mr-2.5' : 'left-full -ml-2.5'}`}>
            <WorkProp shown={acted.shown} leaving={acted.leaving} look={mascotLook} seed={activeBot?.id ?? ''} size={66} side={propSide} />
          </span>
          {approvals.length > 0 && (
            <span className="absolute top-1.5 right-1.5 flex h-5 w-5 items-center justify-center rounded-full bg-warning text-[10px] font-bold text-on-warning shadow ring-2 ring-surface">
              {approvals.length}
            </span>
          )}
        </div>
      </div>
    </div>
  );
};
