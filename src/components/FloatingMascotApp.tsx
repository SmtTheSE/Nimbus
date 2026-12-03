import React, { useEffect, useRef, useState } from 'react';
import { ArrowUp, Square, ExternalLink, X, Shield, Check } from 'lucide-react';
import type { MascotState, McpSnapshot, PendingApproval } from '../types';
import { CloudMascotAvatar } from './CloudMascotAvatar';

export const FloatingMascotApp: React.FC = () => {
  const [hudOpen, setHudOpen] = useState(false);
  const [command, setCommand] = useState('');
  const [busy, setBusy] = useState(false);
  const [mascotState, setMascotState] = useState<MascotState>({
    mood: 'idle',
    statusText: 'Ready',
    activeAgent: { id: 'nimbus-core', name: 'Nimbus', role: 'Lead', emoji: '', color: '#09090b', description: '' },
    activeTool: null,
    lastReplyPreview: '',
  });
  const [approvals, setApprovals] = useState<PendingApproval[]>([]);
  const [toolCount, setToolCount] = useState(0);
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
      api.onOrchestratorEvent((ev) => {
        if (ev.type === 'stream' && ev.text) {
          setReplyText(ev.text.slice(-260));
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
    setReplyText('Working…');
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
      {/* Frosted White Apple/Grok Spotlight HUD */}
      {(hudOpen || approvals.length > 0) && (
        <div
          onMouseEnter={() => setInteractive(true)}
          onMouseLeave={() => {
            if (!hudOpen && approvals.length === 0) setInteractive(false);
          }}
          className="pointer-events-auto mb-2 w-[368px] rounded-[24px] border border-zinc-200/90 bg-white/94 backdrop-blur-2xl shadow-[0_24px_70px_rgba(9,9,11,0.18),0_2px_10px_rgba(9,9,11,0.06)] overflow-hidden text-zinc-950"
        >
          {/* Minimal Header */}
          <div className="flex items-center justify-between px-4 py-2.5 border-b border-zinc-100">
            <div className="flex items-center gap-2 min-w-0">
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
              <span className="text-xs font-semibold tracking-tight text-zinc-950">Nimbus</span>
              {mascotState.statusText && mascotState.statusText !== 'Ready' ? (
                <span className="truncate text-[10.5px] text-zinc-500">{mascotState.statusText}</span>
              ) : (
                <span className="text-[10.5px] font-mono text-zinc-400">{toolCount} MCP</span>
              )}
            </div>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => window.nimbus?.openStudio()}
                className="inline-flex items-center gap-1 rounded-full border border-zinc-200 bg-zinc-50 hover:bg-zinc-100 px-2.5 py-0.5 text-[10.5px] font-medium text-zinc-700 hover:text-zinc-950 transition"
              >
                <ExternalLink className="w-2.5 h-2.5" /> Studio
              </button>
              <button
                type="button"
                onClick={() => {
                  setHudOpen(false);
                  setInteractive(false);
                }}
                className="p-1 rounded-full text-zinc-400 hover:text-zinc-950 hover:bg-zinc-100"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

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
                  className="flex-1 inline-flex items-center justify-center gap-1 rounded-full bg-zinc-950 hover:bg-zinc-800 py-1 text-[11px] font-semibold text-white"
                >
                  <Check className="w-3 h-3" /> Allow
                </button>
                <button
                  type="button"
                  onClick={() => window.nimbus?.resolveApproval(apr.id, 'allow_session')}
                  className="rounded-full border border-zinc-300 bg-white px-2.5 py-1 text-[11px] font-medium text-zinc-800"
                >
                  Always
                </button>
                <button
                  type="button"
                  onClick={() => window.nimbus?.resolveApproval(apr.id, 'deny')}
                  className="rounded-full border border-rose-200 bg-white px-2.5 py-1 text-[11px] font-medium text-rose-600"
                >
                  Deny
                </button>
              </div>
            </div>
          ))}

          {/* Reply & Quick Actions */}
          <div className="px-3.5 pt-3 pb-2 space-y-2.5">
            {replyText && (
              <div className="rounded-2xl bg-zinc-50 border border-zinc-200/80 px-3 py-2 text-xs text-zinc-800 leading-relaxed max-h-24 overflow-y-auto">
                {replyText}
              </div>
            )}

            <div className="grid grid-cols-4 gap-1.5">
              {[
                { label: 'Screen', cmd: 'take a screenshot' },
                { label: 'Apps', cmd: 'list apps' },
                { label: 'Dark', cmd: 'toggle dark mode' },
                { label: 'QC', cmd: '/qc' },
              ].map((q) => (
                <button
                  key={q.label}
                  type="button"
                  disabled={busy}
                  onClick={() => runQuick(q.cmd)}
                  className="rounded-full border border-zinc-200 bg-white hover:bg-zinc-50 py-1.5 text-[11px] font-medium text-zinc-700 hover:text-zinc-950 transition"
                >
                  {q.label}
                </button>
              ))}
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
              placeholder="Ask Nimbus…"
              className="flex-1 rounded-full border border-zinc-200 bg-zinc-50 px-3.5 py-2 text-xs text-zinc-950 placeholder-zinc-400 focus:border-zinc-400 focus:bg-white focus:outline-none transition"
            />
            {busy ? (
              <button
                type="button"
                onClick={() => window.nimbus?.cancelRun()}
                aria-label="Stop"
                className="h-8 w-8 rounded-full bg-zinc-950 hover:bg-zinc-800 text-white flex items-center justify-center transition shrink-0"
              >
                <Square className="w-3 h-3 fill-white" />
              </button>
            ) : (
              <button
                type="submit"
                disabled={!command.trim()}
                aria-label="Send"
                className="h-8 w-8 rounded-full bg-zinc-950 hover:bg-zinc-800 disabled:bg-zinc-200 disabled:text-zinc-400 text-white flex items-center justify-center transition shrink-0"
              >
                <ArrowUp className="w-3.5 h-3.5 stroke-[2.25]" />
              </button>
            )}
          </form>
        </div>
      )}

      {/* Draggable Floating Cloud Mascot */}
      <div
        onMouseEnter={() => setInteractive(true)}
        onMouseLeave={() => {
          if (!hudOpen && approvals.length === 0) setInteractive(false);
        }}
        onPointerDown={onPointerDownCloud}
        onPointerMove={onPointerMoveCloud}
        onPointerUp={onPointerUpCloud}
        className="pointer-events-auto group relative flex flex-col items-center cursor-grab active:cursor-grabbing"
        title="Click to command Nimbus • Drag anywhere on screen"
      >
        <div className="relative">
          <CloudMascotAvatar mood={mascotState.mood} size={88} />
          {approvals.length > 0 && (
            <span className="absolute top-1 right-1 flex h-5 w-5 items-center justify-center rounded-full bg-amber-500 text-[10px] font-bold text-white shadow">
              {approvals.length}
            </span>
          )}
        </div>
      </div>
    </div>
  );
};
