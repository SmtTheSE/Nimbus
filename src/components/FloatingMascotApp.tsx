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

export const FloatingMascotApp: React.FC = () => {
  const [hudOpen, setHudOpen] = useState(false);
  const [command, setCommand] = useState('');
  const [busy, setBusy] = useState(false);
  const [runStartedAt, setRunStartedAt] = useState<number>(Date.now());
  const [liveTrace, setLiveTrace] = useState<OrchestrationTrace | null>(null);
  const [mascotState, setMascotState] = useState<MascotState>({
    mood: 'idle',
    statusText: 'Ready',
    activeAgent: { id: 'nimbus-core', name: 'Nimbus', role: 'Lead', emoji: '', color: '#09090b', description: '' },
    activeTool: null,
    lastReplyPreview: '',
  });
  const [approvals, setApprovals] = useState<PendingApproval[]>([]);
  const [nimbusState, setNimbusState] = useState<NimbusState | null>(null);
  const runningThreads = useRunningThreads();
  const [toolCount, setToolCount] = useState(0);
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
  const botName = activeBot?.name || 'Nimbus';

  const isWorkingMood = busy || mascotState.mood === 'thinking' || mascotState.mood === 'orchestrating';
  const showWhisper = !hudOpen && approvals.length === 0 && (isWorkingMood || Boolean(whisperText));

  return (
    <div className="h-screen w-screen flex flex-col items-end justify-end p-3 pointer-events-none">
      {/* Frosted White GrokBot-Inspired Spotlight HUD */}
      {(hudOpen || approvals.length > 0) && (
        <div
          onMouseEnter={() => setInteractive(true)}
          onMouseLeave={() => {
            if (!hudOpen && approvals.length === 0) setInteractive(false);
          }}
          className="animate-nimbus-hud-in pointer-events-auto mb-2 w-[372px] rounded-[26px] border border-zinc-200/90 bg-white/95 backdrop-blur-2xl shadow-[0_24px_70px_rgba(9,9,11,0.16),0_2px_12px_rgba(9,9,11,0.05)] overflow-hidden text-zinc-950"
        >
          {/* Header with mini live Cloud Mascot */}
          <div className="flex items-center justify-between px-4 py-2.5 border-b border-zinc-100">
            <div className="flex items-center gap-2 min-w-0">
              <CloudMascotAvatar mood={effectiveMood} size={24} className="shrink-0" accent={activeBot?.accent} />
              <span className="text-xs font-semibold tracking-tight text-zinc-950">{botName}</span>
              {isWorkingMood ? (
                <span className="inline-flex items-center gap-1.5 text-[10.5px] font-medium text-sky-600 truncate">
                  <span className="h-1.5 w-1.5 rounded-full bg-sky-500 animate-pulse shrink-0" />
                  <span className="truncate">{mascotState.statusText || 'Thinking'}</span>
                </span>
              ) : (
                <span className="text-[10.5px] font-mono text-zinc-400">{toolCount} MCP</span>
              )}
            </div>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => window.nimbus?.openStudio()}
                className="inline-flex items-center gap-1 rounded-full border border-zinc-200 bg-zinc-50 hover:bg-zinc-100 px-2.5 py-0.5 text-[10.5px] font-medium text-zinc-700 hover:text-zinc-950 transition active:scale-95"
              >
                <ExternalLink className="w-2.5 h-2.5" /> Studio
              </button>
              <button
                type="button"
                onClick={() => {
                  setHudOpen(false);
                  setInteractive(false);
                }}
                className="p-1 rounded-full text-zinc-400 hover:text-zinc-950 hover:bg-zinc-100 transition"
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
                      active ? 'bg-zinc-900 text-white' : 'bg-zinc-100 text-zinc-700 hover:bg-zinc-200'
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
            <div key={apr.id} className="m-3 rounded-2xl border border-amber-300 bg-amber-50 p-3 space-y-2">
              <div className="flex items-center gap-1.5 text-[11px] font-semibold text-amber-950">
                <Shield className="w-3.5 h-3.5 text-amber-600" />
                Approve <code className="font-mono text-zinc-950">{apr.toolName}</code>?
              </div>
              <pre className="text-[10px] font-mono text-amber-900/80 max-h-14 overflow-auto">
                {JSON.stringify(apr.args)}
              </pre>
              <div className="flex gap-1.5">
                <button
                  type="button"
                  onClick={() => window.nimbus?.resolveApproval(apr.id, 'allow')}
                  className="flex-1 inline-flex items-center justify-center gap-1 rounded-full bg-zinc-950 hover:bg-zinc-800 py-1 text-[11px] font-semibold text-white transition active:scale-95"
                >
                  <Check className="w-3 h-3" /> Allow
                </button>
                <button
                  type="button"
                  onClick={() => window.nimbus?.resolveApproval(apr.id, 'allow_session')}
                  className="rounded-full border border-zinc-300 bg-white hover:bg-zinc-50 px-2.5 py-1 text-[11px] font-medium text-zinc-800 transition"
                >
                  Always
                </button>
                <button
                  type="button"
                  onClick={() => window.nimbus?.resolveApproval(apr.id, 'deny')}
                  className="rounded-full border border-rose-200 bg-white hover:bg-rose-50 px-2.5 py-1 text-[11px] font-medium text-rose-600 transition"
                >
                  Deny
                </button>
              </div>
            </div>
          ))}

          {/* Live Thinking / Reply & Quick Actions */}
          <div className="px-3.5 pt-3 pb-2 space-y-2.5">
            {(isWorkingMood || replyText) && (
              <div className="rounded-2xl bg-[#f5f5f7] border border-zinc-200/60 px-3.5 py-2.5 text-xs text-zinc-800 leading-relaxed max-h-28 overflow-y-auto space-y-1.5">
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
                  <div className="text-[12.5px] text-zinc-800 leading-relaxed">
                    {replyText}
                    {isWorkingMood && (
                      <span className="inline-block ml-1 h-3 w-1.5 rounded-full bg-zinc-400 align-middle animate-nimbus-caret" />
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
                    className="inline-flex items-center justify-center gap-1 rounded-full border border-zinc-200/90 bg-white hover:bg-zinc-50 hover:border-zinc-300 disabled:opacity-45 py-1.5 text-[11px] font-medium text-zinc-700 hover:text-zinc-950 transition active:scale-95"
                  >
                    <Icon className="w-3 h-3 text-zinc-400" />
                    <span>{q.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* White Pill Input */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              runQuick(command);
            }}
            className="flex items-center gap-2 p-3 pt-1"
          >
            <input
              ref={inputRef}
              value={command}
              onChange={(e) => setCommand(e.target.value)}
              placeholder={`Ask ${botName} anything…`}
              className="flex-1 rounded-full border border-zinc-200 bg-zinc-50/90 px-3.5 py-2 text-xs text-zinc-950 placeholder-zinc-400 focus:border-zinc-400 focus:bg-white focus:outline-none transition"
            />
            {busy ? (
              <button
                type="button"
                onClick={() => window.nimbus?.cancelRun()}
                aria-label="Stop"
                className="h-8 w-8 rounded-full bg-zinc-950 hover:bg-zinc-800 text-white flex items-center justify-center transition active:scale-95 shrink-0"
              >
                <Square className="w-3 h-3 fill-white" />
              </button>
            ) : (
              <button
                type="submit"
                disabled={!command.trim()}
                aria-label="Send"
                className="h-8 w-8 rounded-full bg-zinc-950 hover:bg-zinc-800 disabled:bg-zinc-200 disabled:text-zinc-400 text-white flex items-center justify-center transition active:scale-95 shrink-0"
              >
                <ArrowUp className="w-3.5 h-3.5 stroke-[2.25]" />
              </button>
            )}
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
          className="animate-nimbus-hud-in pointer-events-auto mb-1.5 mr-2 max-w-[260px] rounded-2xl rounded-br-md border border-zinc-200/90 bg-white/95 backdrop-blur-xl px-3 py-1.5 text-left shadow-[0_10px_28px_rgba(9,9,11,0.12)] hover:bg-white transition"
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
            <div className="text-[11.5px] text-zinc-700 line-clamp-2 leading-snug">{whisperText}</div>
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
          <CloudMascotAvatar mood={effectiveMood} size={92} interactive />
          {approvals.length > 0 && (
            <span className="absolute top-1.5 right-1.5 flex h-5 w-5 items-center justify-center rounded-full bg-amber-500 text-[10px] font-bold text-white shadow ring-2 ring-white">
              {approvals.length}
            </span>
          )}
        </div>
      </div>
    </div>
  );
};
