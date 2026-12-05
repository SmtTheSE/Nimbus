import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowUp,
  Square,
  ExternalLink,
  X,
  Shield,
  Check,
  Camera,
  AppWindow,
  Moon,
  Sparkles,
} from 'lucide-react';
import { attachmentsFrom, attachedFilesLine } from '../../shared/drop-files';
import type { FileAttachment, MascotMood, MascotState, McpSnapshot, NimbusState, PendingApproval } from '../types';
import { BotAvatar } from './BotAvatar';
import { botStatus } from '../lib/botStatus';
import { useRunningThreads } from '../lib/useRunningThreads';
import {
  applyOrchestratorEventToRuns,
  draftKeyFor,
  finishThreadRun,
  getDraft,
  startThreadRun,
  updateDraftFiles,
  updateDraftText,
  type ThreadDraft,
  type ThreadRunState,
} from '../lib/threadSessions';
import { CloudMascotAvatar } from './CloudMascotAvatar';
import { DictateButton } from './DictateButton';
import { appendTranscript } from '../../shared/prompt-voice.ts';
import { LiveThinkingStatus, OrchestrationCard, ThinkingDots, humanizeToolAction } from './OrchestrationCard';
import { isBareCloudAck } from '../../shared/humanize-tool';
import { useFollowSavedTheme } from '../theme';
import { useAllMascotLooks, useMascotLook } from '../mascot/looks';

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
}

const HOVER_COUNT_KEY = 'nimbus.mascot.hoverCount';
const ANCHOR_STORAGE_KEY = 'nimbus.mascot.anchor';
const EDGE_MARGIN = 12;
/** Windows clips this many px off the window's top (MASCOT_TOP_CLIP in electron/main.ts), so nothing may sit there. */
const TOP_CLIP = 32;
const CLOUD_SIZE = 92;
/** Gap between the cloud and a pop-up. */
const POP_GAP = 10;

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
 * the cloud and the window stay put. Prefers the default (up and to the left of the cloud).
 */
function pickAnchorForScreen(cloudRect: DOMRect | null, popW: number, popH: number): MascotAnchor {
  const rect = cloudRect || defaultCloudRect();
  const scr = window.screen as Screen & { availLeft?: number; availTop?: number };
  const availLeft = typeof scr.availLeft === 'number' ? scr.availLeft : 0;
  const availTop = typeof scr.availTop === 'number' ? scr.availTop : 0;
  const availRight = availLeft + (scr.availWidth || window.screen.width);
  const sx = window.screenX || 0;
  const sy = window.screenY || 0;

  // 'right': the pop-up's right edge lines up with the cloud's and it extends left.
  const fitsLeftward = sx + rect.right - popW >= availLeft + EDGE_MARGIN;
  const fitsRightward = sx + rect.left + popW <= availRight - EDGE_MARGIN;
  const h: AnchorH = fitsLeftward || !fitsRightward ? 'right' : 'left';
  // 'bottom': the pop-up opens above the cloud.
  const fitsAbove = sy + rect.top - POP_GAP - popH >= availTop + EDGE_MARGIN;
  const v: AnchorV = fitsAbove ? 'bottom' : 'top';
  return { h, v };
}

/** Where the HUD goes inside the window: beside the cloud on the anchor's side. */
function computePlacement(anchor: MascotAnchor, cloudRect: DOMRect | null, popW: number, popH: number): HudPlacement {
  const winW = window.innerWidth || 720;
  const winH = window.innerHeight || 980;
  const rect = cloudRect || defaultCloudRect();

  const side: PlacementSide = anchor.v === 'top' ? 'below' : 'above';
  let left = anchor.h === 'left' ? rect.left : rect.right - popW;
  let top = anchor.v === 'top' ? rect.bottom + POP_GAP : rect.top - POP_GAP - popH;

  left = Math.max(EDGE_MARGIN, Math.min(winW - popW - EDGE_MARGIN, left));
  top = Math.max(TOP_CLIP + EDGE_MARGIN, Math.min(winH - popH - EDGE_MARGIN, top));

  return {
    side,
    left: Math.round(left),
    top: Math.round(top),
    tagBelow: anchor.v === 'top',
  };
}

export const FloatingMascotApp: React.FC = () => {
  useFollowSavedTheme();
  const [hudOpen, setHudOpen] = useState(false);
  const [draftsByKey, setDraftsByKey] = useState<Record<string, ThreadDraft>>({});
  const [dropping, setDropping] = useState(false);
  const [runsByThread, setRunsByThread] = useState<Record<string, ThreadRunState>>({});
  const inFlightThreadsRef = useRef<Set<string>>(new Set());
  // Threads whose lead bot acknowledged and is now working in the background (not "busy" in the HUD).
  const backgroundLeadThreadsRef = useRef<Set<string>>(new Set());
  const [mascotState, setMascotState] = useState<MascotState>({
    mood: 'idle',
    statusText: 'Ready',
    activeAgent: { id: 'nimbus-core', name: 'Nimbus', role: 'Lead', emoji: '', color: 'var(--accent)', description: '' },
    activeTool: null,
    lastReplyPreview: '',
  });
  const [approvals, setApprovals] = useState<PendingApproval[]>([]);
  const [nimbusState, setNimbusState] = useState<NimbusState | null>(null);
  const runningThreads = useRunningThreads();
  const runningThreadsRef = useRef(runningThreads);
  runningThreadsRef.current = runningThreads;
  const [toolCount, setToolCount] = useState(0);
  const [lastPromptByThread, setLastPromptByThread] = useState<Record<string, string>>({});
  const [replyTextByThread, setReplyTextByThread] = useState<Record<string, string>>({});
  const [whisperText, setWhisperText] = useState('');

  const bots = nimbusState?.projects || [];
  const activeBot = bots.find((p) => p.id === nimbusState?.activeProjectId) || bots[0];
  const activeBotThreads = (nimbusState?.threads || []).filter((t) => t.projectId === activeBot?.id);
  const activeThread = activeBotThreads.find((t) => t.id === nimbusState?.activeThreadId) || activeBotThreads[0];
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
  const activeRun = activeThreadId ? runsByThread[activeThreadId] : undefined;
  const busy = Boolean(
    activeRun?.running ||
      (activeThreadId && (inFlightThreadsRef.current.has(activeThreadId) || runningThreads.has(activeThreadId))),
  );
  const runStartedAt = activeRun?.startedAt ?? Date.now();
  const liveTrace = activeRun?.trace ?? null;
  const lastPrompt = (activeThreadId && (activeRun?.optimisticUserText || lastPromptByThread[activeThreadId])) || '';
  const replyText = (activeThreadId && (activeRun?.streamText.slice(-260) || replyTextByThread[activeThreadId])) || '';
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
  const [placement, setPlacement] = useState<HudPlacement>(() => computePlacement(anchor, null, 380, 340));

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
  const inputRef = useRef<HTMLInputElement>(null);
  const cloudRef = useRef<HTMLDivElement>(null);
  const cloudMotionRef = useRef<HTMLDivElement>(null);
  const hudRef = useRef<HTMLDivElement>(null);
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
    const popW = hudRef.current?.offsetWidth || 380;
    const popH = hudRef.current?.offsetHeight || 340;
    setPlacement(computePlacement(nextAnchor, rect, popW, popH));
  };

  /** Re-pick which side the pop-ups open on for where the cloud is now. Never moves the cloud or the window. */
  const syncAnchorToScreen = () => {
    const rect = cloudRef.current?.getBoundingClientRect() || null;
    const popW = hudRef.current?.offsetWidth || 380;
    const popH = hudRef.current?.offsetHeight || 340;
    const cur = anchorRef.current;
    const next = pickAnchorForScreen(rect, popW, popH);
    if (next.h !== cur.h || next.v !== cur.v) {
      anchorRef.current = next;
      setAnchor(next);
      saveAnchor(next);
    }
    setPlacement(computePlacement(next, rect, popW, popH));
  };

  const flashWhisper = (text: string, durationMs = 5500) => {
    if (whisperTimerRef.current) window.clearTimeout(whisperTimerRef.current);
    setWhisperText(text);
    if (durationMs > 0) {
      whisperTimerRef.current = window.setTimeout(() => {
        setWhisperText('');
      }, durationMs);
    }
  };

  useEffect(() => {
    const api = window.nimbus;
    if (!api) return;

    api.getBootstrap().then((data) => {
      setMascotState(data.mascotState);
      setNimbusState(data.state);
      setApprovals(data.mcp.pendingApprovals || []);
      setToolCount(data.mcp.totalTools);
    });

    const unsubs = [
      api.onStateUpdate((s) => setNimbusState({ ...s })),
      api.onMascotState((ms) => {
        setMascotState({ ...ms });
        if (ms.lastReplyPreview) {
          if (ms.mood === 'success' || ms.mood === 'speaking') {
            flashWhisper(ms.lastReplyPreview.slice(0, 96), 6000);
          }
        }
      }),
      api.onOrchestratorEvent((ev) => {
        if (ev.type === 'lead_ack') {
          if (ev.threadId) {
            backgroundLeadThreadsRef.current.add(ev.threadId);
            setRunsByThread((cur) => finishThreadRun(cur, ev.threadId));
          }
          return;
        }
        if (ev.type === 'lead_done') {
          if (ev.threadId) backgroundLeadThreadsRef.current.delete(ev.threadId);
          return;
        }
        // Background lead work keeps the floating cloud free instead of looking busy.
        if (ev.threadId && backgroundLeadThreadsRef.current.has(ev.threadId) && ev.type !== 'run_complete' && ev.type !== 'run_error') return;
        setRunsByThread((cur) => applyOrchestratorEventToRuns(cur, ev));
        if (ev.threadId && (ev.type === 'run_complete' || ev.type === 'run_error')) {
          const content = ev.assistantMsg?.content;
          if (typeof content === 'string' && content.trim()) {
            setReplyTextByThread((cur) => ({ ...cur, [ev.threadId]: content.slice(-260) }));
          }
        }
      }),
      api.onMcpStatus((snap: McpSnapshot) => {
        setApprovals(snap.pendingApprovals || []);
        setToolCount(snap.totalTools);
      }),
      api.onApprovalRequest(() => {
        setHudOpen(true);
        setInteractive(true);
      }),
      api.onMascotCommandToggle(({ open }) => {
        const next = typeof open === 'boolean' ? open : !hudOpenRef.current;
        setHudOpen(next);
        if (next) {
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

  const runQuick = async (text: string) => {
    const targetProjectId = activeBot?.id;
    const targetThreadId = activeThreadId;
    const targetDraftKey = draftKeyFor(targetThreadId, targetProjectId);
    const targetDraft = getDraft(draftsByKey, targetDraftKey);
    const trimmed = text.trim();
    const attached = targetDraft.files;
    const targetBusy = Boolean(
      targetThreadId &&
        (inFlightThreadsRef.current.has(targetThreadId) ||
          runsByThread[targetThreadId]?.running ||
          runningThreadsRef.current.has(targetThreadId)),
    );
    if ((!trimmed && attached.length === 0) || targetBusy || !window.nimbus) return;
    const prompt = `${attachedFilesLine(attached)}${trimmed || 'Inspect the attached file(s).'}`.trim();
    const label = trimmed || attached.map((f) => f.name).join(', ');
    setCommand('', targetDraftKey);
    setFiles([], targetDraftKey);
    if (targetThreadId) {
      inFlightThreadsRef.current.add(targetThreadId);
      setLastPromptByThread((cur) => ({ ...cur, [targetThreadId]: label }));
      setReplyTextByThread((cur) => ({ ...cur, [targetThreadId]: '' }));
      setRunsByThread((cur) => startThreadRun(cur, targetThreadId, label));
    }
    try {
      const res = await window.nimbus.runPrompt({
        prompt,
        projectId: targetProjectId,
        threadId: targetThreadId,
        source: 'mascot',
      });
      if (!res.ok && res.error) {
        const errThreadId = res.threadId || targetThreadId;
        if (errThreadId) setReplyTextByThread((cur) => ({ ...cur, [errThreadId]: res.error! }));
        if (attached.length > 0) setFiles((cur) => [...attached, ...cur], targetDraftKey);
      }
    } finally {
      if (targetThreadId) {
        inFlightThreadsRef.current.delete(targetThreadId);
        setRunsByThread((cur) => finishThreadRun(cur, targetThreadId));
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
    : approvals.length > 0
      ? 'approval'
      : command.trim().length > 0
        ? 'listening'
        : 'idle';

  // Per-bot mascot look and name (set in the Mascot customizer; updates live via the storage event).
  const allMascotLooks = useAllMascotLooks();
  const mascotLook = useMascotLook(activeBot?.id);
  const botName = mascotLook?.name || activeBot?.name || 'Nimbus';

  const isWorkingMood = busy;
  const showWhisper = !isDragging && !hudOpen && approvals.length === 0 && !hoverTagVisible && (isWorkingMood || Boolean(whisperText));

  // K2: re-measure and report cloud rect after anchor or whisper layout changes commit
  useEffect(() => {
    reportMeasuredCloudRect();
  }, [anchor.h, anchor.v, showWhisper]);
  const statusWord = approvals.length > 0 ? 'waiting' : isWorkingMood ? 'working' : 'idle';
  const checklistItems = liveTrace?.checklist || [];
  const activeChecklistItem = checklistItems.find((i) => i.status === 'in_progress');
  const runningStep = [...(liveTrace?.steps || [])].reverse().find((s) => s.status === 'running');
  const currentStepLabel = activeChecklistItem
    ? activeChecklistItem.content
    : runningStep
      ? runningStep.label || humanizeToolAction(runningStep.toolName, true, runningStep.args)
      : mascotState.statusText && !isBareCloudAck(mascotState.statusText)
        ? mascotState.statusText
        : '';
  const determinateRatio =
    checklistItems.length > 0
      ? checklistItems.filter((i) => i.status === 'completed').length / checklistItems.length
      : null;

  const hudOrigin = `${anchor.v === 'top' ? 'top' : 'bottom'} ${anchor.h}`;
  // The cloud is pinned to the window's centre; the whisper sits just above or below it, on the anchor's side.
  const cloudOffset = `calc(50% - ${CLOUD_SIZE / 2}px)`;
  const besideCloud = `calc(50% + ${CLOUD_SIZE / 2 + 6}px)`;
  const whisperStyle: React.CSSProperties = {
    position: 'absolute',
    ...(anchor.h === 'left' ? { left: cloudOffset } : { right: cloudOffset }),
    ...(anchor.v === 'top' ? { top: besideCloud } : { bottom: besideCloud }),
  };

  return (
    <div className="relative h-screen w-screen pointer-events-none">
      {/* Studio-Matched Floating Spotlight HUD (edge-clamped via E1) */}
      {!isDragging && (hudOpen || approvals.length > 0) && (
        <div
          ref={hudRef}
          data-mascot-hit
          style={{
            position: 'fixed',
            left: placement.left,
            top: placement.top,
            transformOrigin: hudOrigin,
          }}
          className="animate-nimbus-hud-in pointer-events-auto z-30 w-[380px] max-w-[calc(100vw-24px)] rounded-[26px] border border-hairline bg-canvas/95 backdrop-blur-2xl shadow-2xl overflow-hidden text-fg"
        >
          {/* Header with mini live Cloud Mascot */}
          <div className="flex items-center justify-between px-4 py-2.5 border-b border-hairline bg-surface">
            <div className="flex items-center gap-2 min-w-0">
              <CloudMascotAvatar mood={effectiveMood} size={24} className="shrink-0" accent={activeBot?.accent} look={mascotLook} />
              <span className="text-xs font-semibold tracking-tight text-fg">{botName}</span>
              {isWorkingMood ? (
                <span className="inline-flex items-center gap-1.5 text-[10.5px] font-medium text-accent-text truncate">
                  <span className="h-1.5 w-1.5 rounded-full bg-accent animate-pulse shrink-0" />
                  <span className="truncate">{currentStepLabel || 'Looking into it'}</span>
                </span>
              ) : (
                <span className="rounded-full bg-subtle px-2 py-0.5 text-[10px] font-mono text-fg-muted">
                  {toolCount} MCP
                </span>
              )}
            </div>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => window.nimbus?.openStudio()}
                className="inline-flex items-center gap-1 rounded-full border border-hairline bg-raised hover:bg-hover px-2.5 py-1 text-[10.5px] font-medium text-fg-muted hover:text-fg transition active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-tint cursor-pointer"
              >
                <ExternalLink className="w-2.5 h-2.5" /> Studio
              </button>
              <button
                type="button"
                aria-label="Close popup"
                onClick={() => {
                  setHudOpen(false);
                }}
                className="p-1.5 rounded-full text-fg-muted hover:text-fg hover:bg-hover transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-tint cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          {/* Bot switcher: every bot with its status; the one picked answers what you type here */}
          {bots.length > 1 && (
            <div className="flex items-center gap-1.5 overflow-x-auto px-3.5 pt-2.5">
              {bots.map((bot) => {
                const st = botStatus(bot.id, nimbusState?.threads || [], runningThreads);
                const active = bot.id === activeBot?.id;
                const label = allMascotLooks[bot.id]?.name || bot.name;
                return (
                  <button
                    key={bot.id}
                    type="button"
                    onClick={() => window.nimbus?.setActive(bot.id, st.status === 'waiting' && st.threadId ? st.threadId : undefined)}
                    title={`${label} · ${st.label}`}
                    aria-label={`${label}, ${st.label}`}
                    className={`flex shrink-0 items-center gap-1.5 rounded-full py-0.5 pl-0.5 pr-2.5 text-[11px] font-medium transition ${
                      active ? 'bg-accent text-on-accent' : 'bg-subtle text-fg hover:bg-hover'
                    }`}
                  >
                    <BotAvatar botId={bot.id} accent={bot.accent} status={st.status} size={22} active={active} />
                    {label}
                  </button>
                );
              })}
            </div>
          )}

          {/* Smart Guard Approvals */}
          {approvals.map((apr) => (
            <div key={apr.id} className="m-3 rounded-2xl border border-warning/60 bg-warning-tint p-3 space-y-2">
              <div className="flex items-center gap-1.5 text-[11px] font-semibold text-warning-text">
                <Shield className="w-3.5 h-3.5 text-warning-text" />
                Approve <code className="font-mono text-fg">{apr.toolName}</code>?
              </div>
              <pre className="rounded-xl border border-hairline bg-canvas px-2.5 py-1.5 text-[10.5px] font-mono text-fg max-h-16 overflow-auto">
                {JSON.stringify(apr.args)}
              </pre>
              <div className="flex gap-1.5">
                <button
                  type="button"
                  onClick={() => window.nimbus?.resolveApproval(apr.id, 'allow')}
                  className="flex-1 inline-flex items-center justify-center gap-1 rounded-full bg-accent hover:opacity-90 py-1.5 text-[11px] font-semibold text-on-accent transition active:scale-95 cursor-pointer"
                >
                  <Check className="w-3 h-3" /> Allow
                </button>
                <button
                  type="button"
                  onClick={() => window.nimbus?.resolveApproval(apr.id, 'allow_session')}
                  className="rounded-full border border-hairline bg-surface hover:bg-hover px-3 py-1.5 text-[11px] font-medium text-fg transition cursor-pointer"
                >
                  Always
                </button>
                <button
                  type="button"
                  onClick={() => window.nimbus?.resolveApproval(apr.id, 'deny')}
                  className="rounded-full border border-danger/40 bg-surface hover:bg-danger-tint px-3 py-1.5 text-[11px] font-medium text-danger-text transition cursor-pointer"
                >
                  Deny
                </button>
              </div>
            </div>
          ))}

          {/* Message Boxes & Quick Action Pills */}
          <div className="px-3.5 pt-3 pb-2 space-y-2.5">
            {(lastPrompt || isWorkingMood || replyText) && (
              <div className="max-h-44 overflow-y-auto space-y-2 pr-0.5">
                {lastPrompt && (
                  <div className="flex justify-end">
                    <div className="max-w-[85%] rounded-2xl rounded-br-md bg-bubble-user px-3 py-1.5 text-[12px] text-fg leading-snug">
                      {lastPrompt}
                    </div>
                  </div>
                )}
                {(isWorkingMood || replyText) && (
                  <div className="rounded-2xl border border-hairline bg-surface px-3.5 py-2.5 text-xs text-fg leading-relaxed space-y-1.5">
                    {isWorkingMood && (
                      <>
                        <LiveThinkingStatus
                          trace={liveTrace}
                          statusText={mascotState.statusText}
                          mood={mascotState.mood}
                          startedAt={runStartedAt}
                          compact
                        />
                        {liveTrace && (
                          <OrchestrationCard
                            trace={liveTrace}
                            live
                            startedAt={runStartedAt}
                            compact
                            onStop={() => {
                              window.nimbus?.cancelRun?.(activeThreadId).then((res) => { if (res?.message) flashWhisper(res.message); }).catch(() => {});
                            }}
                          />
                        )}
                      </>
                    )}
                    {replyText && (
                      <div className="text-[12.5px] text-fg leading-relaxed whitespace-pre-wrap break-words">
                        {replyText}
                        {isWorkingMood && (
                          <span className="inline-block ml-1 h-3 w-1.5 rounded-full bg-fg-faint align-middle animate-nimbus-caret" />
                        )}
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}

            <div className="grid grid-cols-4 gap-1.5">
              {[
                { label: 'Screen', cmd: 'take a screenshot', icon: Camera },
                { label: 'Apps', cmd: 'list apps', icon: AppWindow },
                { label: 'Dark', cmd: 'toggle dark mode', icon: Moon },
                { label: 'QC', cmd: '/qc', icon: Sparkles },
              ].map((q) => {
                const Icon = q.icon;
                return (
                  <button
                    key={q.label}
                    type="button"
                    disabled={busy}
                    onClick={() => runQuick(q.cmd)}
                    className="inline-flex items-center justify-center gap-1 rounded-full border border-hairline bg-raised hover:bg-hover hover:border-fg-faint/60 disabled:opacity-45 py-1.5 text-[11px] font-medium text-fg-muted hover:text-fg transition active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-tint cursor-pointer"
                  >
                    <Icon className="w-3 h-3 text-fg-muted" />
                    <span>{q.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Studio-Style Pill Composer */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              runQuick(command);
            }}
            className="p-3 pt-1"
          >
            {files.length > 0 && (
              <div className="mb-1.5 flex flex-wrap gap-1.5">
                {files.map((f, i) => (
                  <span key={`${f.path || f.name}-${i}`} className="inline-flex max-w-[170px] items-center gap-1 rounded-full border border-hairline bg-raised px-2 py-0.5 text-[10.5px] text-fg-muted">
                    <span className="truncate">{f.name}</span>
                    <button type="button" aria-label={`Remove ${f.name}`} className="cursor-pointer text-fg-faint hover:text-fg" onClick={() => setFiles((cur) => cur.filter((_, j) => j !== i))}>
                      ×
                    </button>
                  </span>
                ))}
              </div>
            )}
            <div className="relative flex items-center gap-1.5 rounded-full border border-hairline bg-input pl-3.5 pr-1.5 py-1.5 transition focus-within:border-accent focus-within:ring-2 focus-within:ring-accent-tint">
              <input
                ref={inputRef}
                value={command}
                onChange={(e) => setCommand(e.target.value)}
                placeholder={`Ask ${botName} anything…`}
                className="min-w-0 flex-1 bg-transparent text-xs text-fg placeholder:text-fg-muted focus:outline-none"
              />
              {!busy && (
                <DictateButton
                  inputRef={inputRef}
                  compact
                  onTranscript={(spoken) => setCommand((cur) => appendTranscript(cur, spoken))}
                  className="h-7 w-7 rounded-full text-fg-muted hover:text-fg hover:bg-hover flex items-center justify-center transition active:scale-95 shrink-0"
                />
              )}
              {busy ? (
                <button
                  type="button"
                  onClick={() => { window.nimbus?.cancelRun(nimbusState?.activeThreadId).then((res) => { if (res?.message) flashWhisper(res.message); }).catch(() => {}); }}
                  aria-label="Stop"
                  className="h-7 w-7 rounded-full bg-danger hover:opacity-90 text-on-accent flex items-center justify-center transition active:scale-95 shrink-0 cursor-pointer"
                >
                  <Square className="w-3 h-3 fill-current" />
                </button>
              ) : (
                <button
                  type="submit"
                  disabled={!command.trim() && files.length === 0}
                  aria-label="Send"
                  className="h-7 w-7 rounded-full bg-accent hover:opacity-90 disabled:bg-subtle disabled:text-fg-faint text-on-accent flex items-center justify-center transition active:scale-95 shrink-0 cursor-pointer disabled:cursor-not-allowed"
                >
                  <ArrowUp className="w-3.5 h-3.5 stroke-[2.25]" />
                </button>
              )}
            </div>
          </form>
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
          className={`animate-nimbus-hud-in pointer-events-auto w-max max-w-[260px] rounded-2xl border border-hairline bg-surface backdrop-blur-xl px-3.5 py-2 text-left shadow-lg hover:bg-hover transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-tint cursor-pointer ${
            anchor.h === 'left' ? 'rounded-tl-md' : 'rounded-br-md'
          }`}
        >
          {isWorkingMood ? (
            <div className="flex items-center gap-2">
              <span className="nimbus-shimmer-text text-[11.5px] font-medium truncate">
                {currentStepLabel || 'Looking into it'}
              </span>
              {checklistItems.length > 0 && (
                <span className="text-[10px] font-mono tabular-nums text-fg-faint shrink-0">
                  {checklistItems.filter((i) => i.status === 'completed').length}/{checklistItems.length}
                </span>
              )}
              <ThinkingDots />
            </div>
          ) : (
            <div className="text-[11.5px] text-fg-muted line-clamp-2 leading-snug">{whisperText}</div>
          )}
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
            ) : !isWorkingMood && hoverCount <= 5 ? (
              <div className="text-[11px] leading-snug text-fg-muted">Click to chat · Drag to move</div>
            ) : null}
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

          <CloudMascotAvatar
            mood={effectiveMood}
            size={92}
            interactive
            hovered={cloudHovered || isDragging}
            look={mascotLook}
            className={isDragging ? '!cursor-grabbing' : '!cursor-grab'}
          />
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
