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
import type { MascotMood, MascotState, McpSnapshot, NimbusState, OrchestrationTrace, PendingApproval } from '../types';
import { BotAvatar } from './BotAvatar';
import { botStatus } from '../lib/botStatus';
import { useRunningThreads } from '../lib/useRunningThreads';
import { CloudMascotAvatar } from './CloudMascotAvatar';
import { LiveThinkingStatus, ThinkingDots } from './OrchestrationCard';
import { useFollowSavedTheme } from '../theme';
import { useMascotLook } from '../mascot/looks';

export const FloatingMascotApp: React.FC = () => {
  useFollowSavedTheme();
  const [hudOpen, setHudOpen] = useState(false);
  const [command, setCommand] = useState('');
  const [busy, setBusy] = useState(false);
  const [runStartedAt, setRunStartedAt] = useState<number>(Date.now());
  const [liveTrace, setLiveTrace] = useState<OrchestrationTrace | null>(null);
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
  const [toolCount, setToolCount] = useState(0);
  const [lastPrompt, setLastPrompt] = useState('');
  const [replyText, setReplyText] = useState('');
  const [whisperText, setWhisperText] = useState('');
  const [dragTilt, setDragTilt] = useState(0);

  const dragRef = useRef<{ active: boolean; lastX: number; lastY: number; moved: boolean }>({
    active: false,
    lastX: 0,
    lastY: 0,
    moved: false,
  });
  const whisperTimerRef = useRef<number | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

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
          setReplyText(ms.lastReplyPreview);
          if (ms.mood === 'success' || ms.mood === 'speaking') {
            flashWhisper(ms.lastReplyPreview.slice(0, 96), 6000);
          }
        }
      }),
      api.onOrchestratorEvent((ev) => {
        if (ev.type === 'run_start' || ev.type === 'step_start' || ev.type === 'step_complete' || ev.type === 'checklist') {
          setBusy(true);
          if (ev.type === 'run_start') setRunStartedAt(Date.now());
          if (ev.trace) setLiveTrace({ ...ev.trace });
        } else if (ev.type === 'stream' && ev.text) {
          setBusy(true);
          setReplyText(ev.text.slice(-260));
        } else if (ev.type === 'run_complete' || ev.type === 'run_error') {
          setBusy(false);
          setLiveTrace(null);
        }
      }),
      api.onMcpStatus((snap: McpSnapshot) => {
        setApprovals(snap.pendingApprovals || []);
        setToolCount(snap.totalTools);
      }),
      api.onApprovalRequest(() => {
        setHudOpen(true);
        api.setMascotIgnoreMouse(false);
      }),
      api.onMascotCommandToggle(({ open }) => {
        setHudOpen((prev) => {
          const next = typeof open === 'boolean' ? open : !prev;
          api.setMascotIgnoreMouse(!next);
          if (next) setTimeout(() => inputRef.current?.focus(), 60);
          return next;
        });
      }),
    ];

    return () => {
      if (whisperTimerRef.current) window.clearTimeout(whisperTimerRef.current);
      unsubs.forEach((u) => u());
    };
  }, []);

  const setInteractive = (interactive: boolean) => {
    window.nimbus?.setMascotIgnoreMouse(!interactive);
  };

  const runQuick = async (text: string) => {
    const trimmed = text.trim();
    if (!trimmed || busy || !window.nimbus) return;
    setBusy(true);
    setRunStartedAt(Date.now());
    setLastPrompt(trimmed);
    setCommand('');
    setReplyText('');
    try {
      const res = await window.nimbus.runPrompt({ prompt: trimmed, source: 'mascot' });
      if (!res.ok && res.error) setReplyText(res.error);
    } finally {
      setBusy(false);
    }
  };

  const onPointerDownCloud = (e: React.PointerEvent) => {
    dragRef.current = { active: true, lastX: e.screenX, lastY: e.screenY, moved: false };
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  };

  const onPointerMoveCloud = (e: React.PointerEvent) => {
    if (!dragRef.current.active) return;
    const dx = e.screenX - dragRef.current.lastX;
    const dy = e.screenY - dragRef.current.lastY;
    if (Math.abs(dx) > 2 || Math.abs(dy) > 2) dragRef.current.moved = true;
    dragRef.current.lastX = e.screenX;
    dragRef.current.lastY = e.screenY;
    if (dx !== 0) {
      setDragTilt(Math.max(-11, Math.min(11, dx * 0.75)));
    }
    if (dx !== 0 || dy !== 0) window.nimbus?.moveMascotBy(dx, dy);
  };

  const onPointerUpCloud = () => {
    const wasMoved = dragRef.current.moved;
    dragRef.current.active = false;
    setDragTilt(0);
    if (!wasMoved) {
      setHudOpen((v) => {
        const next = !v;
        setInteractive(next);
        if (next) setTimeout(() => inputRef.current?.focus(), 60);
        return next;
      });
    }
  };

  const effectiveMood: MascotMood =
    !busy && command.trim().length > 0 && mascotState.mood === 'idle' ? 'listening' : mascotState.mood;

  const bots = nimbusState?.projects || [];
  const activeBot = bots.find((p) => p.id === nimbusState?.activeProjectId) || bots[0];
  // Per-bot mascot look and name (set in the Mascot customizer; updates live via the storage event).
  const mascotLook = useMascotLook(activeBot?.id);
  const botName = mascotLook?.name || activeBot?.name || 'Nimbus';

  const isWorkingMood = busy || mascotState.mood === 'thinking' || mascotState.mood === 'orchestrating';
  const showWhisper = !hudOpen && approvals.length === 0 && (isWorkingMood || Boolean(whisperText));

  return (
    <div className="h-screen w-screen flex flex-col items-end justify-end p-3 pointer-events-none">
      {/* Studio-Matched Floating Spotlight HUD */}
      {(hudOpen || approvals.length > 0) && (
        <div
          onMouseEnter={() => setInteractive(true)}
          onMouseLeave={() => {
            if (!hudOpen && approvals.length === 0) setInteractive(false);
          }}
          className="animate-nimbus-hud-in pointer-events-auto mb-2 w-[380px] rounded-[26px] border border-hairline bg-canvas/95 backdrop-blur-2xl shadow-2xl overflow-hidden text-fg"
        >
          {/* Header with mini live Cloud Mascot */}
          <div className="flex items-center justify-between px-4 py-2.5 border-b border-hairline bg-surface">
            <div className="flex items-center gap-2 min-w-0">
              <CloudMascotAvatar mood={effectiveMood} size={24} className="shrink-0" accent={activeBot?.accent} look={mascotLook} />
              <span className="text-xs font-semibold tracking-tight text-fg">{botName}</span>
              {isWorkingMood ? (
                <span className="inline-flex items-center gap-1.5 text-[10.5px] font-medium text-accent-text truncate">
                  <span className="h-1.5 w-1.5 rounded-full bg-accent animate-pulse shrink-0" />
                  <span className="truncate">{mascotState.statusText || 'Thinking'}</span>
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
                  setInteractive(false);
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
                return (
                  <button
                    key={bot.id}
                    type="button"
                    onClick={() => window.nimbus?.setActive(bot.id, st.status === 'waiting' && st.threadId ? st.threadId : undefined)}
                    title={`${bot.name} · ${st.label}`}
                    aria-label={`${bot.name}, ${st.label}`}
                    className={`flex shrink-0 items-center gap-1.5 rounded-full py-0.5 pl-0.5 pr-2.5 text-[11px] font-medium transition ${
                      active ? 'bg-accent text-on-accent' : 'bg-subtle text-fg hover:bg-hover'
                    }`}
                  >
                    <BotAvatar accent={bot.accent} status={st.status} size={22} active={active} />
                    {bot.name}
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
                      <LiveThinkingStatus
                        trace={liveTrace}
                        statusText={mascotState.statusText}
                        mood={mascotState.mood}
                        startedAt={runStartedAt}
                        compact
                      />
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
            <div className="flex items-center gap-2 rounded-full border border-hairline bg-input pl-3.5 pr-1.5 py-1.5 transition focus-within:border-accent focus-within:ring-2 focus-within:ring-accent-tint">
              <input
                ref={inputRef}
                value={command}
                onChange={(e) => setCommand(e.target.value)}
                placeholder={`Ask ${botName} anything…`}
                className="flex-1 bg-transparent text-xs text-fg placeholder:text-fg-muted focus:outline-none"
              />
              {busy ? (
                <button
                  type="button"
                  onClick={() => window.nimbus?.cancelRun()}
                  aria-label="Stop"
                  className="h-7 w-7 rounded-full bg-danger hover:opacity-90 text-on-accent flex items-center justify-center transition active:scale-95 shrink-0 cursor-pointer"
                >
                  <Square className="w-3 h-3 fill-current" />
                </button>
              ) : (
                <button
                  type="submit"
                  disabled={!command.trim()}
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
          onMouseEnter={() => setInteractive(true)}
          onMouseLeave={() => {
            if (!hudOpen && approvals.length === 0) setInteractive(false);
          }}
          onClick={() => {
            setHudOpen(true);
            setInteractive(true);
            setTimeout(() => inputRef.current?.focus(), 60);
          }}
          className="animate-nimbus-hud-in pointer-events-auto mb-1.5 mr-2 max-w-[260px] rounded-2xl rounded-br-md border border-hairline bg-surface backdrop-blur-xl px-3.5 py-2 text-left shadow-lg hover:bg-hover transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-tint cursor-pointer"
        >
          {isWorkingMood ? (
            <div className="flex items-center gap-2">
              <span className="nimbus-shimmer-text text-[11.5px] font-medium truncate">
                {mascotState.statusText && !/^ready/i.test(mascotState.statusText)
                  ? mascotState.statusText
                  : 'Thinking'}
              </span>
              <ThinkingDots />
            </div>
          ) : (
            <div className="text-[11.5px] text-fg-muted line-clamp-2 leading-snug">{whisperText}</div>
          )}
        </button>
      )}

      {/* Draggable Cute Floating Cloud Mascot */}
      <div
        onMouseEnter={() => setInteractive(true)}
        onMouseLeave={() => {
          if (!hudOpen && approvals.length === 0) setInteractive(false);
        }}
        onPointerDown={onPointerDownCloud}
        onPointerMove={onPointerMoveCloud}
        onPointerUp={onPointerUpCloud}
        className="pointer-events-auto group relative flex flex-col items-center cursor-grab active:cursor-grabbing"
        title="Click to talk to Nimbus • Drag anywhere on screen"
      >
        <div
          className="relative transition-transform duration-200 ease-out group-hover:scale-[1.04]"
          style={{ transform: `rotate(${dragTilt}deg)` }}
        >
          <CloudMascotAvatar mood={effectiveMood} size={92} interactive look={mascotLook} />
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
