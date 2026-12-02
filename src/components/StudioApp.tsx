import React, { useEffect, useRef, useState } from 'react';
import {
  Plus,
  Trash2,
  Settings,
  ArrowUp,
  Square,
  Shield,
  Zap,
  Lock,
  Cloud,
  Plug,
  FolderOpen,
  Bot,
  PanelLeft,
  Volume2,
  VolumeX,
  Check,
  X,
  SlidersHorizontal,
  Download,
} from 'lucide-react';
import type {
  AgentProfile,
  AntigravityStatus,
  CliAgentInfo,
  GatewayInfo,
  HotkeyStatus,
  InstallStatus,
  MascotState,
  McpSnapshot,
  ModelOption,
  NimbusBootstrap,
  NimbusState,
  OrchestrationTrace,
  PendingApproval,
  PermissionsStatus,
  ProviderId,
} from '../types';
import { CloudMascotAvatar } from './CloudMascotAvatar';
import { MarkdownLite } from './MarkdownLite';
import { OrchestrationCard } from './OrchestrationCard';
import { RightInspector, type InspectorTab } from './RightInspector';
import { AddMcpModal, NewProjectModal, SettingsModal } from './Modals';
import { InstallWizardModal } from './InstallWizardModal';

const QUICK_CHIPS = [
  { label: 'System status', prompt: 'system status' },
  { label: 'Capture screen', prompt: 'take a screenshot' },
  { label: 'Running apps', prompt: 'list apps' },
  { label: 'Quality check', prompt: '/qc' },
  { label: 'Toggle dark mode', prompt: 'toggle dark mode' },
];

export const StudioApp: React.FC = () => {
  const [state, setState] = useState<NimbusState | null>(null);
  const [mcp, setMcp] = useState<McpSnapshot | null>(null);
  const [agents, setAgents] = useState<AgentProfile[]>([]);
  const [cliAgents, setCliAgents] = useState<CliAgentInfo[]>([]);
  const [gateway, setGateway] = useState<GatewayInfo | null>(null);
  const [modelCatalog, setModelCatalog] = useState<Record<string, ModelOption[]>>({});
  const [mascotState, setMascotState] = useState<MascotState | null>(null);
  const [antigravity, setAntigravity] = useState<AntigravityStatus | null>(null);
  const [installStatus, setInstallStatus] = useState<InstallStatus | null>(null);
  const [permissions, setPermissions] = useState<PermissionsStatus | null>(null);
  const [hotkeyStatus, setHotkeyStatus] = useState<HotkeyStatus | null>(null);
  const [platform, setPlatform] = useState<string>(() => window.nimbus?.platform || '');

  const [promptInput, setPromptInput] = useState('');
  const [isRunning, setIsRunning] = useState(false);
  const [liveTrace, setLiveTrace] = useState<OrchestrationTrace | null>(null);
  const [liveStreamText, setLiveStreamText] = useState('');
  const [optimisticUserText, setOptimisticUserText] = useState<string | null>(null);
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [drawerTab, setDrawerTab] = useState<InspectorTab | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const [settingsOpen, setSettingsOpen] = useState(false);
  const [installOpen, setInstallOpen] = useState(false);
  const [newProjectOpen, setNewProjectOpen] = useState(false);
  const [addMcpOpen, setAddMcpOpen] = useState(false);

  const bottomRef = useRef<HTMLDivElement>(null);

  const showToast = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast((cur) => (cur === msg ? null : cur)), 3200);
  };

  useEffect(() => {
    const api = window.nimbus;
    if (!api) return;

    api.getBootstrap().then((data: NimbusBootstrap) => {
      setState(data.state);
      setMcp(data.mcp);
      setAgents(data.agents);
      setCliAgents(data.cliAgents || []);
      setGateway(data.gateway || null);
      setModelCatalog(data.modelCatalog);
      setMascotState(data.mascotState);
      setAntigravity(data.antigravity);
      setInstallStatus(data.install);
      setPermissions(data.permissions);
      setHotkeyStatus(data.hotkeyStatus);
      setPlatform(data.platform);
      if (data.state.settings.onboardingCompleted === false) {
        setInstallOpen(true);
      }
    });

    const unsubs = [
      api.onStateUpdate((s) => setState({ ...s })),
      api.onMcpStatus((snap) => setMcp({ ...snap })),
      api.onMascotState((ms) => setMascotState({ ...ms })),
      api.onOrchestratorEvent((ev) => {
        if (ev.type === 'run_start' || ev.type === 'step_start' || ev.type === 'step_complete') {
          setIsRunning(true);
          setLiveTrace({ ...ev.trace, steps: [...ev.trace.steps] });
        } else if (ev.type === 'stream') {
          setIsRunning(true);
          setLiveStreamText(ev.text || '');
        } else if (ev.type === 'run_complete' || ev.type === 'run_error') {
          setIsRunning(false);
          setLiveTrace(null);
          setLiveStreamText('');
          setOptimisticUserText(null);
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
  }, [activeThread?.messages.length, liveTrace?.steps.length, liveStreamText, optimisticUserText]);

  const sendPrompt = async (customText?: string) => {
    const text = (customText ?? promptInput).trim();
    if (!text || isRunning || !window.nimbus) return;
    if (!customText) setPromptInput('');
    setOptimisticUserText(text);
    setLiveStreamText('');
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
      setLiveStreamText('');
      setOptimisticUserText(null);
    }
  };

  const toggleDrawer = (tab: InspectorTab) => {
    setDrawerTab((cur) => (cur === tab ? null : tab));
  };

  const cycleSafetyMode = async () => {
    if (!state || !window.nimbus) return;
    const order = ['smart', 'auto', 'strict'] as const;
    const next = order[(order.indexOf(state.settings.safetyMode) + 1) % order.length];
    await window.nimbus.updateSettings({ safetyMode: next });
    showToast(`Guard: ${next === 'auto' ? 'Full Auto' : next === 'strict' ? 'Strict' : 'Smart Guard'}`);
  };

  const handleRegisterAntigravity = async () => {
    if (!window.nimbus) return;
    const res = await window.nimbus.registerInAntigravity();
    setAntigravity(res.status);
    showToast('Synced OS Control MCP to Antigravity Pro');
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
      <div className="h-full flex items-center justify-center bg-white text-zinc-500 gap-3">
        <CloudMascotAvatar mood="thinking" size={64} />
        <span className="text-sm font-medium tracking-tight">Starting Nimbus…</span>
      </div>
    );
  }

  const pendingApprovals: PendingApproval[] = mcp.pendingApprovals || [];
  const isMac = platform === 'darwin';
  const messages = activeThread?.messages || [];
  const isEmptyHero = messages.length === 0 && !isRunning;

  const ComposerBox = (
    <div className="w-full max-w-[720px] mx-auto">
      <div className="rounded-[26px] border border-zinc-200/90 bg-white focus-within:border-zinc-400 transition shadow-[0_8px_32px_rgba(9,9,11,0.06),0_1px_3px_rgba(9,9,11,0.04)]">
        <textarea
          value={promptInput}
          onChange={(e) => setPromptInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault();
              sendPrompt();
            }
          }}
          rows={isEmptyHero ? 3 : 2}
          placeholder="Ask Nimbus anything — code anywhere, control your OS, or run MCPs…"
          className="w-full resize-none bg-transparent px-5 pt-4 pb-2 text-[15px] text-zinc-950 placeholder-zinc-400 focus:outline-none"
        />
        <div className="flex items-center justify-between gap-2 px-3.5 pb-3 pt-1">
          <div className="flex items-center gap-1.5 flex-wrap">
            <select
              value={`${state.settings.provider}::${state.settings.model}`}
              onChange={(e) => {
                const [provider, model] = e.target.value.split('::');
                window.nimbus?.updateSettings({ provider: provider as ProviderId, model });
              }}
              className="rounded-full border border-zinc-200 bg-zinc-50 hover:bg-zinc-100 px-3 py-1.5 text-xs font-medium text-zinc-800 focus:outline-none cursor-pointer transition"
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
              onClick={cycleSafetyMode}
              className="inline-flex items-center gap-1 rounded-full border border-zinc-200 bg-zinc-50 hover:bg-zinc-100 px-2.5 py-1.5 text-[11.5px] font-medium text-zinc-700 transition"
              title="Toggle Smart Guard / Full Auto / Strict"
            >
              {state.settings.safetyMode === 'auto' ? (
                <Zap className="w-3 h-3 text-emerald-600" />
              ) : state.settings.safetyMode === 'strict' ? (
                <Lock className="w-3 h-3 text-rose-600" />
              ) : (
                <Shield className="w-3 h-3 text-zinc-600" />
              )}
              {state.settings.safetyMode === 'auto'
                ? 'Auto'
                : state.settings.safetyMode === 'strict'
                  ? 'Strict'
                  : 'Smart Guard'}
            </button>

            <button
              type="button"
              onClick={() => window.nimbus?.updateSettings({ mascotVoice: !state.settings.mascotVoice })}
              className="p-1.5 rounded-full border border-zinc-200 bg-zinc-50 hover:bg-zinc-100 text-zinc-500 hover:text-zinc-950 transition"
              title="Toggle Cloud Mascot voice readout"
            >
              {state.settings.mascotVoice ? <Volume2 className="w-3.5 h-3.5 text-zinc-950" /> : <VolumeX className="w-3.5 h-3.5" />}
            </button>
          </div>

          {isRunning ? (
            <button
              type="button"
              onClick={() => window.nimbus?.cancelRun()}
              aria-label="Stop response"
              title="Stop active agent"
              className="h-9 w-9 rounded-full bg-zinc-950 hover:bg-zinc-800 text-white flex items-center justify-center transition shrink-0"
            >
              <Square className="w-3.5 h-3.5 fill-white" />
            </button>
          ) : (
            <button
              type="button"
              disabled={!promptInput.trim()}
              onClick={() => sendPrompt()}
              aria-label="Send message"
              className="h-9 w-9 rounded-full bg-zinc-950 hover:bg-zinc-800 disabled:bg-zinc-200 disabled:text-zinc-400 text-white flex items-center justify-center transition shrink-0"
            >
              <ArrowUp className="w-4 h-4 stroke-[2.25]" />
            </button>
          )}
        </div>
      </div>
    </div>
  );

  return (
    <div className="h-full flex bg-white text-zinc-950 overflow-hidden">
      {/* SOFT ALABASTER LEFT RAIL */}
      {sidebarOpen && (
        <aside className="w-[252px] shrink-0 border-r border-zinc-200/80 bg-[#f7f7f8] flex flex-col">
          {/* Drag header leaving room for macOS traffic lights */}
          <div className={`h-13 shrink-0 flex items-center justify-between px-3.5 app-drag ${isMac ? 'pl-20' : ''}`}>
            <span className="text-[13.5px] font-semibold tracking-tight text-zinc-950">Nimbus</span>
            <button
              type="button"
              onClick={() => setSidebarOpen(false)}
              className="app-no-drag p-1.5 rounded-lg text-zinc-500 hover:text-zinc-950 hover:bg-zinc-200/70 transition"
              title="Hide sidebar"
            >
              <PanelLeft className="w-4 h-4 stroke-[1.75]" />
            </button>
          </div>

          {/* Primary New Thread Button */}
          <div className="px-3 pb-3">
            <button
              type="button"
              onClick={() => window.nimbus?.createThread(activeProject.id, 'New Thread')}
              className="w-full flex items-center justify-center gap-2 rounded-full border border-zinc-200 bg-white hover:bg-zinc-50 py-2 text-xs font-medium text-zinc-900 shadow-xs transition"
            >
              <Plus className="w-3.5 h-3.5 stroke-[2]" />
              New Thread
            </button>
          </div>

          {/* Workspace-Free Projects */}
          <div className="px-3 pb-3 border-b border-zinc-200/70 space-y-1">
            <div className="flex items-center justify-between px-2 py-1">
              <span className="text-[10.5px] font-semibold uppercase tracking-wider text-zinc-400">Projects</span>
              <button
                type="button"
                onClick={() => setNewProjectOpen(true)}
                className="p-0.5 rounded text-zinc-400 hover:text-zinc-900 transition"
                title="New Project"
              >
                <Plus className="w-3.5 h-3.5" />
              </button>
            </div>
            <div className="space-y-0.5 max-h-40 overflow-y-auto">
              {state.projects.map((p) => {
                const active = p.id === activeProject.id;
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => window.nimbus?.setActive(p.id)}
                    className={`w-full flex items-center gap-2.5 rounded-xl px-2.5 py-1.5 text-left text-[12.5px] transition ${
                      active
                        ? 'bg-zinc-200/80 text-zinc-950 font-medium'
                        : 'text-zinc-600 hover:bg-zinc-200/45 hover:text-zinc-950'
                    }`}
                  >
                    <span className={`h-1.5 w-1.5 rounded-full shrink-0 ${active ? 'bg-zinc-950' : 'bg-zinc-400'}`} />
                    <span className="truncate flex-1">{p.name}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Threads List */}
          <div className="flex-1 overflow-y-auto px-3 py-3 space-y-0.5">
            <div className="px-2 pb-1 text-[10.5px] font-semibold uppercase tracking-wider text-zinc-400">
              Threads
            </div>
            {projectThreads.map((thr) => {
              const active = thr.id === activeThread?.id;
              return (
                <div
                  key={thr.id}
                  onClick={() => window.nimbus?.setActive(activeProject.id, thr.id)}
                  className={`group flex items-center justify-between gap-2 rounded-xl px-2.5 py-2 text-[12.5px] cursor-pointer transition ${
                    active
                      ? 'bg-white text-zinc-950 font-medium shadow-xs border border-zinc-200/70'
                      : 'text-zinc-600 hover:bg-zinc-200/45 hover:text-zinc-950 border border-transparent'
                  }`}
                >
                  <span className="truncate">{thr.title}</span>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      window.nimbus?.deleteThread(thr.id);
                    }}
                    className="opacity-0 group-hover:opacity-100 p-0.5 rounded text-zinc-400 hover:text-rose-600 transition"
                    title="Delete thread"
                  >
                    <Trash2 className="w-3 h-3" />
                  </button>
                </div>
              );
            })}
          </div>

          {/* Minimal Footer */}
          <div className="border-t border-zinc-200/80 p-3 flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={handleRegisterAntigravity}
              className="flex items-center gap-2 text-xs font-medium text-zinc-600 hover:text-zinc-950 transition truncate"
              title="Antigravity Pro MCP sync"
            >
              <span
                className={`h-2 w-2 rounded-full shrink-0 ${
                  antigravity?.mcpRegistered ? 'bg-emerald-500' : 'bg-amber-500'
                }`}
              />
              <span className="truncate">Antigravity Pro</span>
            </button>
            <button
              type="button"
              onClick={() => setSettingsOpen(true)}
              className="p-1.5 rounded-lg text-zinc-500 hover:text-zinc-950 hover:bg-zinc-200/70 transition"
              title="Settings"
            >
              <Settings className="w-4 h-4 stroke-[1.75]" />
            </button>
          </div>
        </aside>
      )}

      {/* PURE WHITE MAIN CANVAS */}
      <div className="flex-1 flex flex-col min-w-0 relative bg-white">
        {/* Clean Minimal Header */}
        <header
          className={`h-13 shrink-0 flex items-center justify-between px-4 border-b border-zinc-100 app-drag ${
            !sidebarOpen && isMac ? 'pl-20' : ''
          } ${!isMac ? 'pr-36' : ''}`}
        >
          <div className="flex items-center gap-2 app-no-drag min-w-0">
            {!sidebarOpen && (
              <button
                type="button"
                onClick={() => setSidebarOpen(true)}
                className="p-1.5 rounded-lg text-zinc-500 hover:text-zinc-950 hover:bg-zinc-100 transition"
              >
                <PanelLeft className="w-4 h-4 stroke-[1.75]" />
              </button>
            )}
            <span className="text-xs font-medium text-zinc-800 truncate">{activeProject.name}</span>
            <span className="text-zinc-300">/</span>
            <span className="text-xs text-zinc-500 truncate max-w-[200px]">{activeThread?.title}</span>
          </div>

          <div className="flex items-center gap-1 app-no-drag">
            {[
              { id: 'mcp' as InspectorTab, label: `MCP ${mcp.totalTools}`, icon: Plug },
              { id: 'explorer' as InspectorTab, label: 'Files', icon: FolderOpen },
              { id: 'agents' as InspectorTab, label: 'Agents', icon: Bot },
              { id: 'brain' as InspectorTab, label: 'Project', icon: SlidersHorizontal },
            ].map((item) => {
              const Icon = item.icon;
              const open = drawerTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => toggleDrawer(item.id)}
                  className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11.5px] font-medium transition ${
                    open
                      ? 'bg-zinc-950 text-white'
                      : 'text-zinc-600 hover:text-zinc-950 hover:bg-zinc-100'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5 stroke-[1.75]" />
                  <span className="hidden md:inline">{item.label}</span>
                </button>
              );
            })}

            <div className="mx-1 h-4 w-px bg-zinc-200" />

            <button
              type="button"
              onClick={() => setInstallOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11.5px] font-medium text-zinc-600 hover:text-zinc-950 hover:bg-zinc-100 transition"
              title="Install Native App & Configure ⌘I Hotkey"
            >
              <Download className="w-3.5 h-3.5 stroke-[1.75]" />
              <span className="hidden lg:inline">{installStatus?.appInstalled ? 'Setup' : 'Install App'}</span>
            </button>

            <button
              type="button"
              onClick={() => window.nimbus?.toggleMascot()}
              className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11.5px] font-medium border transition ${
                state.settings.mascotVisible
                  ? 'border-zinc-300 bg-zinc-100 text-zinc-950'
                  : 'border-transparent text-zinc-500 hover:text-zinc-950 hover:bg-zinc-100'
              }`}
              title={`Show/Hide Floating Cloud Mascot (${isMac ? '⌘I' : 'Ctrl+I'})`}
            >
              <Cloud className="w-3.5 h-3.5 stroke-[1.75]" />
              <span className="hidden sm:inline">Mascot {isMac ? '⌘I' : 'Ctrl+I'}</span>
            </button>
          </div>
        </header>

        {/* Quiet Light Toast */}
        {toast && (
          <div className="fixed top-15 left-1/2 -translate-x-1/2 z-50 rounded-full border border-zinc-200 bg-zinc-950 px-4 py-1.5 text-xs font-medium text-white shadow-xl">
            {toast}
          </div>
        )}

        {/* Smart Guard Approval Strip */}
        {pendingApprovals.length > 0 && (
          <div className="shrink-0 px-6 pt-3 space-y-2 max-w-[720px] mx-auto w-full">
            {pendingApprovals.map((apr) => (
              <div
                key={apr.id}
                className="rounded-2xl border border-amber-300 bg-amber-50/90 px-4 py-3 flex flex-wrap items-center justify-between gap-3"
              >
                <div className="min-w-0 space-y-0.5">
                  <div className="text-xs font-semibold text-amber-950 flex items-center gap-2">
                    <Shield className="w-3.5 h-3.5 text-amber-600" />
                    Approve <code className="font-mono text-zinc-950">{apr.toolName}</code>
                  </div>
                  <pre className="text-[11px] font-mono text-amber-900/75 truncate max-w-md">{JSON.stringify(apr.args)}</pre>
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => window.nimbus?.resolveApproval(apr.id, 'allow')}
                    className="inline-flex items-center gap-1 rounded-full bg-zinc-950 hover:bg-zinc-800 px-3 py-1 text-xs font-semibold text-white"
                  >
                    <Check className="w-3 h-3" /> Allow
                  </button>
                  <button
                    type="button"
                    onClick={() => window.nimbus?.resolveApproval(apr.id, 'allow_session')}
                    className="rounded-full border border-zinc-300 bg-white px-3 py-1 text-xs font-medium text-zinc-800 hover:bg-zinc-100"
                  >
                    Always
                  </button>
                  <button
                    type="button"
                    onClick={() => window.nimbus?.resolveApproval(apr.id, 'deny')}
                    className="inline-flex items-center gap-1 rounded-full border border-rose-200 bg-white px-2.5 py-1 text-xs font-medium text-rose-600 hover:bg-rose-50"
                  >
                    <X className="w-3 h-3" /> Deny
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}

        {/* CENTERED WHITE HERO STATE */}
        {isEmptyHero ? (
          <div className="flex-1 flex flex-col items-center justify-center px-6 pb-16">
            <CloudMascotAvatar mood={mascotState.mood} size={92} className="mb-3" />
            <h1 className="text-2xl sm:text-[28px] font-semibold tracking-tight text-zinc-950 mb-7 text-center">
              What should Nimbus handle?
            </h1>

            {ComposerBox}

            <div className="mt-4 flex flex-wrap items-center justify-center gap-2 max-w-2xl">
              {QUICK_CHIPS.map((c) => (
                <button
                  key={c.label}
                  type="button"
                  onClick={() => sendPrompt(c.prompt)}
                  className="rounded-full border border-zinc-200 bg-white hover:bg-zinc-50 hover:border-zinc-300 px-3.5 py-1.5 text-xs font-medium text-zinc-600 hover:text-zinc-950 transition"
                >
                  {c.label}
                </button>
              ))}
            </div>
          </div>
        ) : (
          <>
            {/* EDITORIAL THREAD STREAM */}
            <div className="flex-1 overflow-y-auto px-6 py-6">
              <div className="max-w-[720px] mx-auto space-y-7">
                {messages.map((msg) => (
                  <div key={msg.id} className={msg.role === 'user' ? 'flex justify-end' : 'flex gap-3.5 items-start'}>
                    {msg.role === 'assistant' && (
                      <div className="mt-0.5 shrink-0">
                        <CloudMascotAvatar mood="idle" size={32} />
                      </div>
                    )}
                    {msg.role === 'user' ? (
                      <div className="max-w-[78%] rounded-3xl bg-zinc-100 px-4 py-2.5 text-[14.5px] leading-relaxed text-zinc-950">
                        {msg.content}
                      </div>
                    ) : (
                      <div className="flex-1 min-w-0">
                        <MarkdownLite content={msg.content} />
                        {msg.orchestration && <OrchestrationCard trace={msg.orchestration} />}
                      </div>
                    )}
                  </div>
                ))}

                {optimisticUserText &&
                  !(messages.length > 0 && messages[messages.length - 1].role === 'user' && messages[messages.length - 1].content === optimisticUserText) && (
                    <div className="flex justify-end">
                      <div className="max-w-[78%] rounded-3xl bg-zinc-100 px-4 py-2.5 text-[14.5px] leading-relaxed text-zinc-950">
                        {optimisticUserText}
                      </div>
                    </div>
                  )}

                {isRunning && (
                  <div className="flex gap-3.5 items-start">
                    <div className="mt-0.5 shrink-0">
                      <CloudMascotAvatar mood={mascotState.mood} size={32} />
                    </div>
                    <div className="flex-1 min-w-0">
                      {liveStreamText ? (
                        <MarkdownLite content={liveStreamText} />
                      ) : (
                        <div className="text-xs font-medium text-zinc-500 py-1">{mascotState.statusText}</div>
                      )}
                      {liveTrace && <OrchestrationCard trace={liveTrace} live />}
                    </div>
                  </div>
                )}
                <div ref={bottomRef} />
              </div>
            </div>

            {/* PINNED BOTTOM COMPOSER */}
            <div className="shrink-0 px-6 pb-5 pt-2 bg-gradient-to-t from-white via-white to-transparent">
              {ComposerBox}
            </div>
          </>
        )}
      </div>

      {/* COLLAPSIBLE RIGHT IDE DRAWER */}
      {drawerTab && (
        <RightInspector
          activeTab={drawerTab}
          onTabChange={setDrawerTab}
          onClose={() => setDrawerTab(null)}
          agents={agents}
          cliAgents={cliAgents}
          gateway={gateway}
          routines={state.routines || []}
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
            showToast('Project saved');
          }}
          onCreateRoutine={async (payload) => {
            await window.nimbus?.createRoutine({ ...payload, projectId: activeProject.id });
            showToast(`Saved routine "${payload.name}"`);
          }}
          onToggleRoutine={async (id, enabled) => {
            await window.nimbus?.updateRoutine(id, { enabled });
          }}
          onRunRoutine={async (id) => {
            showToast('Running routine…');
            await window.nimbus?.runRoutine(id);
          }}
          onRemoveRoutine={async (id) => {
            await window.nimbus?.removeRoutine(id);
          }}
        />
      )}

      {/* White Sheet Modals */}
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
          showToast(`Created "${payload.name}"`);
        }}
      />
      <AddMcpModal
        open={addMcpOpen}
        onClose={() => setAddMcpOpen(false)}
        onAdd={async (cfg) => {
          await window.nimbus?.addMcpServer(cfg);
          showToast(`Connected "${cfg.name}"`);
        }}
      />
      <InstallWizardModal
        open={installOpen}
        onClose={() => setInstallOpen(false)}
        platform={platform}
        settings={state.settings}
        install={installStatus}
        permissions={permissions}
        hotkeyStatus={hotkeyStatus}
        antigravity={antigravity}
        onInstallApp={async () => {
          if (!window.nimbus) return;
          const res = await window.nimbus.installNativeApp();
          setInstallStatus(res);
          showToast(res.message || 'Nimbus installed');
        }}
        onUpdateHotkeys={async (payload) => {
          if (!window.nimbus) return;
          const st = await window.nimbus.updateHotkeys(payload);
          setHotkeyStatus(st);
          showToast('Hotkeys updated live');
        }}
        onToggleLoginItem={async (enabled) => {
          if (!window.nimbus) return;
          await window.nimbus.setLaunchAtLogin(enabled);
          showToast(enabled ? 'Will launch at login' : 'Disabled launch at login');
        }}
        onRefreshPermissions={async () => {
          if (!window.nimbus) return;
          setPermissions(await window.nimbus.getPermissionsStatus());
        }}
        onOpenPrivacy={async (pane) => {
          await window.nimbus?.openPrivacyPane(pane);
        }}
        onRegisterAntigravity={handleRegisterAntigravity}
        onRunLiveTest={async () => {
          if (!window.nimbus) return 'Bridge unavailable';
          const res = await window.nimbus.callMcpTool('nimbus-os-control', 'os_system_info', {});
          return res.text;
        }}
        onCompleteOnboarding={async () => {
          await window.nimbus?.updateSettings({ onboardingCompleted: true });
          showToast(`Ready — press ${isMac ? '⌘I' : 'Ctrl+I'} anytime to summon Nimbus`);
        }}
      />
    </div>
  );
};
