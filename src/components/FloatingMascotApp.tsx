import React, { useEffect, useRef, useState } from 'react';
import { Send, Camera, Monitor, Moon, ShieldCheck, ExternalLink, X, Shield, Check, GripHorizontal } from 'lucide-react';
import type { MascotState, McpSnapshot, PendingApproval } from '../types';
import { CloudMascotAvatar } from './CloudMascotAvatar';

export const FloatingMascotApp: React.FC = () => {
  const [hudOpen, setHudOpen] = useState(false);
  const [command, setCommand] = useState('');
  const [busy, setBusy] = useState(false);
  const [mascotState, setMascotState] = useState<MascotState>({
    mood: 'idle',
    statusText: 'Ready on your desktop',
    activeAgent: { id: 'nimbus-core', name: 'Nimbus Core', role: 'Lead', emoji: '☁️', color: '#38bdf8', description: '' },
    activeTool: null,
    lastReplyPreview: '',
  });
  const [approvals, setApprovals] = useState<PendingApproval[]>([]);
  const [toolCount, setToolCount] = useState(24);
  const [replyText, setReplyText] = useState('');

  const dragRef = useRef<{ active: boolean; lastX: number; lastY: number; moved: boolean }>({
    active: false,
    lastX: 0,
    lastY: 0,
    moved: false,
  });
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const api = window.nimbus;
    if (!api) return;

    api.getBootstrap().then((data) => {
      setMascotState(data.mascotState);
      setApprovals(data.mcp.pendingApprovals || []);
      setToolCount(data.mcp.totalTools);
    });

    const unsubs = [
      api.onMascotState((ms) => {
        setMascotState({ ...ms });
        if (ms.lastReplyPreview) setReplyText(ms.lastReplyPreview);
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
        setHudOpen((prev) => (typeof open === 'boolean' ? open : !prev));
        api.setMascotIgnoreMouse(false);
        setTimeout(() => inputRef.current?.focus(), 60);
      }),
    ];

    return () => unsubs.forEach((u) => u());
  }, []);

  const setInteractive = (interactive: boolean) => {
    window.nimbus?.setMascotIgnoreMouse(!interactive);
  };

  const runQuick = async (text: string) => {
    const trimmed = text.trim();
    if (!trimmed || busy || !window.nimbus) return;
    setBusy(true);
    setCommand('');
    setReplyText('Orchestrating…');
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
    if (dx !== 0 || dy !== 0) window.nimbus?.moveMascotBy(dx, dy);
  };

  const onPointerUpCloud = () => {
    const wasMoved = dragRef.current.moved;
    dragRef.current.active = false;
    if (!wasMoved) {
      setHudOpen((v) => !v);
      setTimeout(() => inputRef.current?.focus(), 60);
    }
  };

  return (
    <div className="h-screen w-screen flex flex-col items-end justify-end p-3 pointer-events-none">
      {/* Expandable Floating Cloud Command HUD */}
      {(hudOpen || approvals.length > 0) && (
        <div
          onMouseEnter={() => setInteractive(true)}
          onMouseLeave={() => {
            if (!hudOpen && approvals.length === 0) setInteractive(false);
          }}
          className="pointer-events-auto mb-2.5 w-[372px] rounded-2xl border border-sky-400/35 bg-[#090f1e]/94 backdrop-blur-xl shadow-2xl shadow-black/60 overflow-hidden"
        >
          {/* HUD Top Bar */}
          <div className="flex items-center justify-between px-3 py-2 border-b border-slate-800/80 bg-slate-900/70">
            <div className="flex items-center gap-2 min-w-0">
              <span className="h-2 w-2 rounded-full bg-emerald-400 animate-pulse" />
              <span className="text-xs font-semibold text-white truncate">Nimbus Cloud</span>
              <span className="rounded-full bg-sky-500/15 px-1.5 py-0.5 text-[10px] font-mono text-sky-300">
                {toolCount} MCP
              </span>
            </div>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => window.nimbus?.openStudio()}
                title="Open Full Studio IDE"
                className="inline-flex items-center gap-1 rounded-md bg-slate-800 hover:bg-slate-700 px-2 py-1 text-[10px] font-medium text-sky-300"
              >
                <ExternalLink className="w-3 h-3" /> Studio
              </button>
              <button
                type="button"
                onClick={() => {
                  setHudOpen(false);
                  setInteractive(false);
                }}
                className="p-1 rounded-md hover:bg-slate-800 text-slate-400 hover:text-white"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          {/* Smart Guard Live Approvals right inside the Floating Cloud */}
          {approvals.map((apr) => (
            <div key={apr.id} className="m-2.5 rounded-xl border border-amber-400/50 bg-amber-500/15 p-2.5 space-y-2">
              <div className="flex items-center gap-1.5 text-[11px] font-semibold text-amber-200">
                <Shield className="w-3.5 h-3.5 text-amber-400" />
                Approve <code className="font-mono text-white">{apr.toolName}</code>?
              </div>
              <pre className="text-[10px] font-mono text-amber-100/80 max-h-16 overflow-auto">
                {JSON.stringify(apr.args)}
              </pre>
              <div className="flex gap-1.5">
                <button
                  type="button"
                  onClick={() => window.nimbus?.resolveApproval(apr.id, 'allow')}
                  className="flex-1 inline-flex items-center justify-center gap-1 rounded-lg bg-emerald-500 hover:bg-emerald-400 py-1 text-[11px] font-semibold text-slate-950"
                >
                  <Check className="w-3 h-3" /> Allow
                </button>
                <button
                  type="button"
                  onClick={() => window.nimbus?.resolveApproval(apr.id, 'allow_session')}
                  className="rounded-lg bg-sky-500/20 border border-sky-400/40 px-2 py-1 text-[11px] text-sky-200"
                >
                  Always
                </button>
                <button
                  type="button"
                  onClick={() => window.nimbus?.resolveApproval(apr.id, 'deny')}
                  className="rounded-lg bg-rose-500/20 border border-rose-400/40 px-2.5 py-1 text-[11px] text-rose-200"
                >
                  Deny
                </button>
              </div>
            </div>
          ))}

          {/* Status & Last Reply Bubble */}
          <div className="px-3 pt-2.5 pb-2 space-y-2">
            <div className="flex items-center justify-between text-[11px]">
              <span className="text-sky-300 font-medium truncate">
                {mascotState.activeAgent?.emoji} {mascotState.statusText}
              </span>
            </div>
            {replyText && (
              <div className="rounded-xl bg-slate-900/90 border border-slate-800 px-2.5 py-2 text-[11.5px] text-slate-200 leading-relaxed max-h-24 overflow-y-auto">
                {replyText}
              </div>
            )}

            {/* Quick OS Control Pills */}
            <div className="grid grid-cols-4 gap-1.5">
              {[
                { label: 'Screen', cmd: 'take a screenshot', icon: Camera },
                { label: 'Apps', cmd: 'list apps', icon: Monitor },
                { label: 'Dark', cmd: 'toggle dark mode', icon: Moon },
                { label: 'QC', cmd: '/qc', icon: ShieldCheck },
              ].map((q) => {
                const Icon = q.icon;
                return (
                  <button
                    key={q.label}
                    type="button"
                    disabled={busy}
                    onClick={() => runQuick(q.cmd)}
                    className="flex items-center justify-center gap-1 rounded-lg border border-slate-800 bg-slate-900/90 hover:border-sky-500/50 hover:text-sky-200 py-1.5 text-[10px] font-medium text-slate-300 transition"
                  >
                    <Icon className="w-3 h-3 text-sky-400" />
                    {q.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Grok-Style Quick Command Input */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              runQuick(command);
            }}
            className="flex items-center gap-1.5 p-2.5 pt-1"
          >
            <input
              ref={inputRef}
              value={command}
              onChange={(e) => setCommand(e.target.value)}
              placeholder="Control OS, code, or ask Nimbus…"
              className="flex-1 rounded-xl border border-slate-700/80 bg-slate-950/90 px-3 py-2 text-xs text-white placeholder-slate-500 focus:border-sky-400 focus:outline-none"
            />
            <button
              type="submit"
              disabled={busy || !command.trim()}
              className="rounded-xl bg-sky-500 hover:bg-sky-400 disabled:opacity-40 p-2 text-slate-950 transition"
              aria-label="Send command"
            >
              <Send className="w-3.5 h-3.5" />
            </button>
          </form>
        </div>
      )}

      {/* Draggable Floating Cloud Mascot Pill */}
      <div
        onMouseEnter={() => setInteractive(true)}
        onMouseLeave={() => {
          if (!hudOpen && approvals.length === 0) setInteractive(false);
        }}
        onPointerDown={onPointerDownCloud}
        onPointerMove={onPointerMoveCloud}
        onPointerUp={onPointerUpCloud}
        className="pointer-events-auto group relative flex flex-col items-center cursor-grab active:cursor-grabbing"
        title="Click to open Nimbus Cloud HUD • Drag to move anywhere on desktop"
      >
        {/* Live status micro-badge */}
        <div className="mb-1 flex items-center gap-1 rounded-full border border-sky-400/35 bg-[#090f1e]/90 px-2.5 py-0.5 text-[10px] font-medium text-sky-200 shadow-lg opacity-90 group-hover:opacity-100 transition">
          <GripHorizontal className="w-3 h-3 text-slate-400" />
          <span className="max-w-[140px] truncate">{mascotState.statusText}</span>
        </div>

        <div className="relative">
          <CloudMascotAvatar mood={mascotState.mood} size={88} />
          {approvals.length > 0 && (
            <span className="absolute -top-1 -right-1 flex h-5 w-5 items-center justify-center rounded-full bg-amber-400 text-[10px] font-bold text-slate-950 shadow animate-bounce">
              {approvals.length}
            </span>
          )}
        </div>
      </div>
    </div>
  );
};
