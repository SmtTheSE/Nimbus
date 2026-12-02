import React, { useEffect, useRef, useState } from 'react';
import {
  Plus,
  MessageSquare,
  Trash2,
  Settings,
  Send,
  Shield,
  Zap,
  Lock,
  Cloud,
  Sparkles,
  Camera,
  Monitor,
  Moon,
  ShieldCheck,
  LayoutGrid,
  Plug,
  Volume2,
  VolumeX,
  Check,
  X,
} from 'lucide-react';
import type {
  AgentProfile,
  AntigravityStatus,
  MascotState,
  McpSnapshot,
  ModelOption,
  NimbusBootstrap,
  NimbusState,
  OrchestrationTrace,
  PendingApproval,
  ProviderId,
} from '../types';
import { CloudMascotAvatar } from './CloudMascotAvatar';
import { MarkdownLite } from './MarkdownLite';
import { OrchestrationCard } from './OrchestrationCard';
import { RightInspector } from './RightInspector';
import { AddMcpModal, NewProjectModal, SettingsModal } from './Modals';

const QUICK_MACROS = [
  { label: 'QC Sweep', prompt: '/qc', icon: ShieldCheck },
  { label: 'System Telemetry', prompt: 'system status', icon: Monitor },
  { label: 'Screenshot', prompt: 'take a screenshot', icon: Camera },
  { label: 'Running Apps', prompt: 'list apps', icon: LayoutGrid },
  { label: 'Toggle Dark Mode', prompt: 'toggle dark mode', icon: Moon },
  { label: 'Connected MCPs', prompt: '/mcp', icon: Plug },
];

export const StudioApp: React.FC = () => {
  const [state, setState] = useState<NimbusState | null>(null);
  const [mcp, setMcp] = useState<McpSnapshot | null>(null);
  const [agents, setAgents] = useState<AgentProfile[]>([]);
  const [modelCatalog, setModelCatalog] = useState<Record<string, ModelOption[]>>({});
  const [mascotState, setMascotState] = useState<MascotState | null>(null);
  const [antigravity, setAntigravity] = useState<AntigravityStatus | null>(null);
  const [platform, setPlatform] = useState<string>('darwin');

  const [promptInput, setPromptInput] = useState('');
  const [isRunning, setIsRunning] = useState(false);
  const [liveTrace, setLiveTrace] = useState<OrchestrationTrace | null>(null);
  const [inspectorTab, setInspectorTab] = useState<'agents' | 'mcp' | 'explorer' | 'brain'>('agents');
  const [toast, setToast] = useState<string | null>(null);

  const [settingsOpen, setSettingsOpen] = useState(false);
  const [newProjectOpen, setNewProjectOpen] = useState(false);
  const [addMcpOpen, setAddMcpOpen] = useState(false);

  const bottomRef = useRef<HTMLDivElement>(null);

  const showToast = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast((cur) => (cur === msg ? null : cur)), 3400);
  };

  useEffect(() => {
    const api = window.nimbus;
    if (!api) return;

    api.getBootstrap().then((data: NimbusBootstrap) => {
      setState(data.state);
      setMcp(data.mcp);
      setAgents(data.agents);
      setModelCatalog(data.modelCatalog);
      setMascotState(data.mascotState);
      setAntigravity(data.antigravity);
      setPlatform(data.platform);
    });

    const unsubs = [
      api.onStateUpdate((s) => setState({ ...s })),
      api.onMcpStatus((snap) => setMcp({ ...snap })),
      api.onMascotState((ms) => setMascotState({ ...ms })),
      api.onOrchestratorEvent((ev) => {
        if (ev.type === 'run_start' || ev.type === 'step_start' || ev.type === 'step_complete') {
          setIsRunning(true);
          setLiveTrace({ ...ev.trace, steps: [...ev.trace.steps] });
        } else if (ev.type === 'run_complete' || ev.type === 'run_error') {
          setIsRunning(false);
          setLiveTrace(null);
        }
      }),
    ];
    return () => unsubs.forEach((u) => u());
  }, []);

  const activeProject = state?.projects.find((p) => p.id === state.activeProjectId) || state?.projects[0];
  const projectThreads = (state?.threads || []).filter((t) => t.projectId === activeProject?.id);
  const activeThread =
    projectThreads.find((t) => t.id === state?.activeThreadId) || projectThreads[0] || state?.threads[0];

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [activeThread?.messages.length, liveTrace?.steps.length]);

  const sendPrompt = async (customText?: string) => {
    const text = (customText ?? promptInput).trim();
    if (!text || isRunning || !window.nimbus) return;
    if (!customText) setPromptInput('');
    setIsRunning(true);
    try {
      await window.nimbus.runPrompt({
        prompt: text,
        projectId: activeProject?.id,
        threadId: activeThread?.id,
        source: 'studio',
      });
    } finally {
      setIsRunning(false);
      setLiveTrace(null);
    }
  };

  const cycleSafetyMode = async () => {
    if (!state || !window.nimbus) return;
    const order = ['smart', 'auto', 'strict'] as const;
    const next = order[(order.indexOf(state.settings.safetyMode) + 1) % order.length];
    await window.nimbus.updateSettings({ safetyMode: next });
    showToast(`Safety Mode: ${next === 'auto' ? 'Full Auto ⚡' : next === 'strict' ? 'Strict 🔒' : 'Smart Guard 🛡️'}`);
  };

  const handleRegisterAntigravity = async () => {
    if (!window.nimbus) return;
    const res = await window.nimbus.registerInAntigravity();
    setAntigravity(res.status);
    showToast(`Registered Nimbus OS Control MCP into ${res.configPath}`);
  };

  const handleImportMcp = async (source: 'antigravity' | 'claude') => {
    if (!window.nimbus) return;
    const res = await window.nimbus.importMcpConfig(source);
    if (res.ok) {
      setMcp(res.snapshot);
      showToast(`Imported ${res.importedCount} MCP server(s) from ${source}`);
    } else {
      showToast(res.error || `No ${source} MCP config found`);
    }
  };

  if (!state || !mcp || !activeProject || !mascotState) {
    return (
      <div className="h-full flex items-center justify-center bg-[#070b14] text-slate-300 gap-3">
        <CloudMascotAvatar mood="thinking" size={64} />
        <div className="text-sm font-medium">Booting Nimbus Cloud Orchestrator &amp; OS Control MCP…</div>
      </div>
    );
  }

  const pendingApprovals: PendingApproval[] = mcp.pendingApprovals || [];
  const isMac = platform === 'darwin';

  return (
    <div className="h-full flex flex-col overflow-hidden">
      {/* Custom Cross-Platform Frameless Titlebar */}
      <header
        className={`h-11 shrink-0 border-b border-slate-800/80 bg-[#070b14]/95 flex items-center justify-between px-3 app-drag ${
          isMac ? 'pl-20' : 'pr-36'
        }`}
      >
        <div className="flex items-center gap-2.5 app-no-drag">
          <div className="flex items-center gap-1.5">
            <Cloud className="w-4 h-4 text-sky-400" />
            <span className="text-xs font-bold tracking-wide text-white">NIMBUS</span>
          </div>
          <span className="rounded-full bg-sky-500/12 border border-sky-500/30 px-2 py-0.5 text-[10px] font-medium text-sky-300">
            Workspace-Free IDE • {isMac ? 'macOS' : 'Windows'} MCP
          </span>
          <span className="hidden md:inline-flex items-center gap-1 rounded-full bg-emerald-500/12 border border-emerald-500/30 px-2 py-0.5 text-[10px] font-medium text-emerald-300">
            <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
            {mcp.totalTools} Live MCP Tools
          </span>
        </div>

        <div className="flex items-center gap-1.5 app-no-drag">
          {/* Safety Mode Pill */}
          <button
            type="button"
            onClick={cycleSafetyMode}
            title="Click to switch Safety Mode (Smart Guard / Full Auto / Strict)"
            className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-semibold border transition ${
              state.settings.safetyMode === 'auto'
                ? 'bg-violet-500/20 border-violet-400/50 text-violet-200'
                : state.settings.safetyMode === 'strict'
                  ? 'bg-rose-500/15 border-rose-400/40 text-rose-200'
                  : 'bg-amber-500/15 border-amber-400/40 text-amber-200'
            }`}
          >
            {state.settings.safetyMode === 'auto' ? (
              <Zap className="w-3 h-3" />
            ) : state.settings.safetyMode === 'strict' ? (
              <Lock className="w-3 h-3" />
            ) : (
              <Shield className="w-3 h-3" />
            )}
            {state.settings.safetyMode === 'auto'
              ? 'Full Auto'
              : state.settings.safetyMode === 'strict'
                ? 'Strict'
                : 'Smart Guard'}
          </button>

          {/* Floating Cloud Mascot Toggle */}
          <button
            type="button"
            onClick={() => window.nimbus?.toggleMascot()}
            className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-medium border transition ${
              state.settings.mascotVisible
                ? 'bg-sky-500/20 border-sky-400/50 text-sky-200'
                : 'bg-slate-800/80 border-slate-700 text-slate-400 hover:text-white'
            }`}
          >
            <Cloud className="w-3.5 h-3.5" />
            Floating Mascot
          </button>

          <button
            type="button"
            onClick={() => setSettingsOpen(true)}
            className="inline-flex items-center gap-1 rounded-lg bg-slate-800/90 hover:bg-slate-700 border border-slate-700 px-2.5 py-1 text-[11px] text-slate-200 transition"
          >
            <Settings className="w-3.5 h-3.5" />
            Settings
          </button>
        </div>
      </header>

      {/* Toast Notification */}
      {toast && (
        <div className="fixed top-14 left-1/2 -translate-x-1/2 z-50 rounded-full border border-sky-400/40 bg-slate-900/95 px-4 py-1.5 text-xs text-sky-200 shadow-2xl">
          {toast}
        </div>
      )}

      {/* Main 3-Pane Studio Body */}
      <div className="flex-1 flex min-h-0">
        {/* LEFT RAIL: Workspace-Free Claude-Style Projects & Threads */}
        <aside className="w-[260px] shrink-0 border-r border-slate-800/80 bg-[#090e1a]/95 flex flex-col">
          {/* Projects Section */}
          <div className="p-3 border-b border-slate-800/80 space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                Projects (No Folder Lock)
              </span>
              <button
                type="button"
                onClick={() => setNewProjectOpen(true)}
                title="New Project"
                className="p-1 rounded-md hover:bg-slate-800 text-sky-400"
              >
                <Plus className="w-3.5 h-3.5" />
              </button>
            </div>
            <div className="space-y-1 max-h-44 overflow-y-auto">
              {state.projects.map((p) => {
                const active = p.id === activeProject.id;
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => window.nimbus?.setActive(p.id)}
                    className={`w-full flex items-center gap-2 rounded-xl px-2.5 py-2 text-left text-xs transition ${
                      active
                        ? 'bg-slate-800/90 text-white border border-slate-700/80 shadow-sm'
                        : 'text-slate-400 hover:bg-slate-800/40 hover:text-slate-200 border border-transparent'
                    }`}
                  >
                    <span className="text-sm">{p.emoji}</span>
                    <span className="truncate font-medium flex-1">{p.name}</span>
                    <span
                      className="h-2 w-2 rounded-full shrink-0"
                      style={{ backgroundColor: p.accent }}
                    />
                  </button>
                );
              })}
            </div>
          </div>

          {/* Threads Section */}
          <div className="flex-1 flex flex-col min-h-0 p-3 space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                Threads
              </span>
              <button
                type="button"
                onClick={() => window.nimbus?.createThread(activeProject.id, 'New Thread')}
                className="inline-flex items-center gap-1 rounded-md bg-sky-500/15 hover:bg-sky-500/25 px-2 py-0.5 text-[11px] font-medium text-sky-300 transition"
              >
                <Plus className="w-3 h-3" /> Thread
              </button>
            </div>
            <div className="flex-1 overflow-y-auto space-y-1">
              {projectThreads.map((thr) => {
                const active = thr.id === activeThread?.id;
                return (
                  <div
                    key={thr.id}
                    className={`group flex items-center gap-1.5 rounded-xl px-2.5 py-2 text-xs transition cursor-pointer ${
                      active
                        ? 'bg-sky-500/15 text-sky-200 border border-sky-500/30'
                        : 'text-slate-400 hover:bg-slate-800/50 hover:text-slate-200 border border-transparent'
                    }`}
                    onClick={() => window.nimbus?.setActive(activeProject.id, thr.id)}
                  >
                    <MessageSquare className="w-3.5 h-3.5 shrink-0 opacity-70" />
                    <span className="truncate flex-1">{thr.title}</span>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        window.nimbus?.deleteThread(thr.id);
                      }}
                      className="opacity-0 group-hover:opacity-100 p-0.5 rounded hover:bg-rose-500/20 text-slate-400 hover:text-rose-300"
                      title="Delete thread"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Antigravity Pro Connection Footer */}
          <div className="p-3 border-t border-slate-800/80 bg-[#070b14]/80 space-y-2">
            <div className="flex items-center justify-between text-[11px]">
              <span className="inline-flex items-center gap-1.5 font-semibold text-sky-200">
                <Sparkles className="w-3.5 h-3.5 text-sky-400" />
                Antigravity Pro
              </span>
              <span
                className={`text-[10px] font-mono ${
                  antigravity?.ready || antigravity?.mcpRegistered ? 'text-emerald-400' : 'text-amber-300'
                }`}
              >
                {antigravity?.ready ? 'LINKED' : antigravity?.mcpRegistered ? 'MCP SYNCED' : 'CONNECT'}
              </span>
            </div>
            <button
              type="button"
              onClick={handleRegisterAntigravity}
              className="w-full rounded-lg border border-sky-500/35 bg-sky-500/12 hover:bg-sky-500/22 py-1.5 text-[11px] font-medium text-sky-200 transition"
            >
              {antigravity?.mcpRegistered ? '✓ OS MCP Connected to Pro' : 'Connect OS MCP → Antigravity Pro'}
            </button>
          </div>
        </aside>

        {/* CENTER WORKSPACE: Grok-Bot Smooth Thread & Multi-Agent Orchestrator */}
        <main className="flex-1 flex flex-col min-w-0 bg-[#070b14]/40">
          {/* Thread Header + Instant Everyday/Coding Macros */}
          <div className="shrink-0 border-b border-slate-800/80 px-5 py-2.5 flex flex-wrap items-center justify-between gap-2 bg-[#090e1a]/60">
            <div className="flex items-center gap-2 min-w-0">
              <span className="text-base">{activeProject.emoji}</span>
              <div className="min-w-0">
                <div className="text-xs font-semibold text-white truncate">{activeThread?.title}</div>
                <div className="text-[10px] text-slate-400 truncate">{activeProject.name} • Zero-path thread</div>
              </div>
            </div>
            <div className="flex items-center gap-1.5 flex-wrap">
              {QUICK_MACROS.map((m) => {
                const Icon = m.icon;
                return (
                  <button
                    key={m.label}
                    type="button"
                    disabled={isRunning}
                    onClick={() => sendPrompt(m.prompt)}
                    className="inline-flex items-center gap-1 rounded-full border border-slate-700/80 bg-slate-900/80 hover:border-sky-500/50 hover:text-sky-200 px-2.5 py-1 text-[11px] text-slate-300 transition disabled:opacity-40"
                  >
                    <Icon className="w-3 h-3 text-sky-400" />
                    {m.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Pending Smart Guard Approvals */}
          {pendingApprovals.length > 0 && (
            <div className="shrink-0 px-5 pt-3 space-y-2">
              {pendingApprovals.map((apr) => (
                <div
                  key={apr.id}
                  className="rounded-xl border border-amber-400/50 bg-amber-500/12 p-3 flex flex-wrap items-center justify-between gap-3 shadow-lg"
                >
                  <div className="space-y-0.5 min-w-0">
                    <div className="flex items-center gap-2 text-xs font-semibold text-amber-200">
                      <Shield className="w-4 h-4 text-amber-400" />
                      Smart Guard Approval — {apr.agentName} wants to run <code className="font-mono text-white">{apr.toolName}</code>
                    </div>
                    <pre className="text-[11px] font-mono text-amber-100/80 truncate max-w-xl">
                      {JSON.stringify(apr.args)}
                    </pre>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => window.nimbus?.resolveApproval(apr.id, 'allow')}
                      className="inline-flex items-center gap-1 rounded-lg bg-emerald-500 hover:bg-emerald-400 px-3 py-1.5 text-xs font-semibold text-slate-950"
                    >
                      <Check className="w-3.5 h-3.5" /> Allow Once
                    </button>
                    <button
                      type="button"
                      onClick={() => window.nimbus?.resolveApproval(apr.id, 'allow_session')}
                      className="rounded-lg bg-sky-500/20 border border-sky-400/40 hover:bg-sky-500/30 px-2.5 py-1.5 text-xs font-medium text-sky-200"
                    >
                      Always (Session)
                    </button>
                    <button
                      type="button"
                      onClick={() => window.nimbus?.resolveApproval(apr.id, 'deny')}
                      className="inline-flex items-center gap-1 rounded-lg bg-rose-500/20 border border-rose-400/40 hover:bg-rose-500/30 px-2.5 py-1.5 text-xs font-medium text-rose-200"
                    >
                      <X className="w-3.5 h-3.5" /> Deny
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}

          {/* Messages Stream */}
          <div className="flex-1 overflow-y-auto px-5 py-4 space-y-4">
            {(activeThread?.messages || []).length === 0 && (
              <div className="h-full flex flex-col items-center justify-center text-center max-w-md mx-auto space-y-3">
                <CloudMascotAvatar mood={mascotState.mood} size={96} />
                <h3 className="text-lg font-semibold text-white">Ready in {activeProject.name}</h3>
                <p className="text-xs text-slate-400 leading-relaxed">
                  Ask Nimbus to inspect code anywhere on disk, control macOS/Windows apps &amp; windows, capture screenshots, or orchestrate all your connected MCP servers.
                </p>
              </div>
            )}

            {(activeThread?.messages || []).map((msg) => (
              <div
                key={msg.id}
                className={`flex gap-3 ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}
              >
                {msg.role === 'assistant' && (
                  <div className="shrink-0 mt-0.5">
                    <CloudMascotAvatar mood="idle" size={34} />
                  </div>
                )}
                <div
                  className={`max-w-[82%] rounded-2xl px-4 py-3 ${
                    msg.role === 'user'
                      ? 'bg-gradient-to-br from-sky-500/25 to-indigo-500/20 border border-sky-400/30 text-white'
                      : 'bg-[#0d1424]/90 border border-slate-800/90 text-slate-200'
                  }`}
                >
                  <MarkdownLite content={msg.content} />
                  {msg.orchestration && <OrchestrationCard trace={msg.orchestration} />}
                </div>
              </div>
            ))}

            {/* Live Orchestration Trace while Running */}
            {isRunning && liveTrace && (
              <div className="flex gap-3 justify-start">
                <div className="shrink-0 mt-0.5">
                  <CloudMascotAvatar mood={mascotState.mood} size={34} />
                </div>
                <div className="w-full max-w-[82%] rounded-2xl px-4 py-3 bg-[#0d1424]/90 border border-sky-500/35">
                  <div className="text-xs font-medium text-sky-300 flex items-center gap-2">
                    <span>{mascotState.activeAgent?.emoji || '☁️'}</span>
                    <span>{mascotState.statusText}</span>
                  </div>
                  <OrchestrationCard trace={liveTrace} live />
                </div>
              </div>
            )}
            <div ref={bottomRef} />
          </div>

          {/* Grok-Style Bottom Command Composer */}
          <div className="shrink-0 p-4 border-t border-slate-800/80 bg-[#080d18]/90">
            <div className="max-w-4xl mx-auto rounded-2xl border border-slate-700/80 bg-[#0d1424] focus-within:border-sky-400/70 transition shadow-xl">
              <textarea
                value={promptInput}
                onChange={(e) => setPromptInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    sendPrompt();
                  }
                }}
                rows={2}
                placeholder="Ask Nimbus to code, control macOS/Windows, run MCPs, or type /qc, /snap, /apps, /sys…"
                className="w-full resize-none bg-transparent px-4 pt-3 pb-2 text-sm text-white placeholder-slate-500 focus:outline-none"
              />
              <div className="flex items-center justify-between gap-2 px-3 pb-2.5 pt-1 border-t border-slate-800/60">
                <div className="flex items-center gap-2 flex-wrap">
                  <select
                    value={`${state.settings.provider}::${state.settings.model}`}
                    onChange={(e) => {
                      const [provider, model] = e.target.value.split('::');
                      window.nimbus?.updateSettings({ provider: provider as ProviderId, model });
                    }}
                    className="rounded-lg border border-slate-700/80 bg-slate-900 px-2 py-1 text-[11px] text-sky-200 focus:outline-none"
                  >
                    {Object.entries(modelCatalog).map(([prov, models]) => (
                      <optgroup key={prov} label={prov.toUpperCase()}>
                        {models.map((m) => (
                          <option key={`${prov}::${m.id}`} value={`${prov}::${m.id}`}>
                            {m.label}
                          </option>
                        ))}
                      </optgroup>
                    ))}
                  </select>
                  <button
                    type="button"
                    onClick={() => window.nimbus?.updateSettings({ mascotVoice: !state.settings.mascotVoice })}
                    title="Toggle Cloud Mascot voice readout"
                    className={`p-1.5 rounded-lg border text-xs transition ${
                      state.settings.mascotVoice
                        ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
                        : 'border-slate-800 text-slate-400 hover:text-white'
                    }`}
                  >
                    {state.settings.mascotVoice ? <Volume2 className="w-3.5 h-3.5" /> : <VolumeX className="w-3.5 h-3.5" />}
                  </button>
                </div>

                <button
                  type="button"
                  disabled={isRunning || !promptInput.trim()}
                  onClick={() => sendPrompt()}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-sky-500 hover:bg-sky-400 disabled:opacity-40 px-4 py-1.5 text-xs font-semibold text-slate-950 transition"
                >
                  <Send className="w-3.5 h-3.5" />
                  {isRunning ? 'Orchestrating…' : 'Send'}
                </button>
              </div>
            </div>
          </div>
        </main>

        {/* RIGHT INSPECTOR: Agents, MCP Hub, Workspace-Free OS Files, Project Brain */}
        <RightInspector
          activeTab={inspectorTab}
          onTabChange={setInspectorTab}
          agents={agents}
          mascotState={mascotState}
          mcp={mcp}
          antigravity={antigravity}
          project={activeProject}
          onOpenAddMcp={() => setAddMcpOpen(true)}
          onRegisterAntigravity={handleRegisterAntigravity}
          onImportMcp={handleImportMcp}
          onToggleServer={async (id, en) => {
            await window.nimbus?.toggleMcpServer(id, en);
          }}
          onReconnectServer={async (id) => {
            await window.nimbus?.reconnectMcpServer(id);
          }}
          onRemoveServer={async (id) => {
            await window.nimbus?.removeMcpServer(id);
          }}
          onCallTool={(serverId, toolName, args) => window.nimbus!.callMcpTool(serverId, toolName, args)}
          onUpdateProject={async (patch) => {
            await window.nimbus?.updateProject(activeProject.id, patch);
            showToast('Project updated');
          }}
        />
      </div>

      {/* Native <dialog> Modals */}
      <SettingsModal
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        settings={state.settings}
        modelCatalog={modelCatalog}
        antigravity={antigravity}
        onSave={async (patch) => {
          await window.nimbus?.updateSettings(patch);
          showToast('Settings saved');
        }}
        onRegisterAntigravity={handleRegisterAntigravity}
      />
      <NewProjectModal
        open={newProjectOpen}
        onClose={() => setNewProjectOpen(false)}
        onCreate={async (payload) => {
          await window.nimbus?.createProject(payload);
          showToast(`Created project "${payload.name}"`);
        }}
      />
      <AddMcpModal
        open={addMcpOpen}
        onClose={() => setAddMcpOpen(false)}
        onAdd={async (cfg) => {
          await window.nimbus?.addMcpServer(cfg);
          showToast(`Connected MCP server "${cfg.name}"`);
        }}
      />
    </div>
  );
};
