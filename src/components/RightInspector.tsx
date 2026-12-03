import React, { useEffect, useRef, useState } from 'react';
import {
  X,
  RefreshCw,
  Plus,
  Play,
  Trash2,
  Download,
  FileCode2,
  Folder,
  Save,
  ExternalLink,
  Check,
  Plug,
  Clock,
} from 'lucide-react';
import { AntigravityMcpList } from './AntigravityMcpList';
import { McpServerSignIn } from './McpServerSignIn';
import type {
  AgentProfile,
  AntigravityStatus,
  CliAgentInfo,
  GatewayInfo,
  MascotState,
  McpSnapshot,
  McpToolInfo,
  Project,
  Routine,
} from '../types';
import { CloudMascotAvatar } from './CloudMascotAvatar';
import { useMascotLook } from '../mascot/looks';
import { RoutineCard } from './RoutineCard';
import { SchedulePicker } from './SchedulePicker';
import type { Schedule } from '../../shared/schedule.ts';
import { SkillsPanel } from './SkillsPanel';
import { ApprovalGateToggle } from './ApprovalGateToggle';
import { PermissionsPanel } from './PermissionsPanel';
import { BackgroundRunnerToggle } from './BackgroundRunnerToggle';
import { TeamworkPanel } from './TeamworkPanel';
import { ConnectorLogo } from './ConnectorLogo';

export type InspectorTab = 'mcp' | 'explorer' | 'agents' | 'brain';

interface Props {
  activeTab: InspectorTab;
  onTabChange: (tab: InspectorTab) => void;
  onClose: () => void;
  agents: AgentProfile[];
  cliAgents: CliAgentInfo[];
  gateway: GatewayInfo | null;
  routines: Routine[];
  mascotState: MascotState;
  mcp: McpSnapshot;
  antigravity: AntigravityStatus | null;
  project: Project;
  activeModelTier: string;
  onSelectAntigravityTier: (tier: 'auto' | 'fast' | 'max') => Promise<void>;
  onOpenAddMcp: () => void;
  onRegisterAntigravity: () => Promise<void>;
  onImportMcp: (source: 'antigravity' | 'claude') => Promise<void>;
  onSetAntigravityMcp: (id: string, connected: boolean) => Promise<void>;
  mcpBusyId: string | null;
  onToggleServer: (serverId: string, enabled: boolean) => Promise<void>;
  onReconnectServer: (serverId: string) => Promise<void>;
  onRemoveServer: (serverId: string) => Promise<void>;
  onCallTool: (serverId: string, toolName: string, args: Record<string, unknown>) => Promise<any>;
  onUpdateProject: (patch: Partial<Project>) => Promise<void>;
  onCreateRoutine: (payload: { name: string; prompt: string; schedule: Schedule; enabled: boolean }) => Promise<void>;
  onToggleRoutine: (id: string, enabled: boolean) => Promise<void>;
  onRunRoutine: (id: string) => Promise<void>;
  onRemoveRoutine: (id: string) => Promise<void>;
  /** Thread shown in Studio, for "Save this thread as a skill". */
  activeThreadId?: string;
  /** Host OS platform (e.g. 'darwin', 'win32', 'linux') for titlebar caption clearance. */
  platform?: string;
  /** Resizable drawer width (300–560px). */
  width?: number;
  onWidthChange?: (width: number) => void;
  /** titleBar:separate — when true, the inspector sits below TitleStrip and needs no window-button clearance. */
  separateTitleBar?: boolean;
}

export const RightInspector: React.FC<Props> = ({
  activeTab,
  onTabChange,
  onClose,
  agents,
  cliAgents,
  gateway,
  routines,
  mascotState,
  mcp,
  antigravity,
  project,
  activeModelTier,
  onSelectAntigravityTier,
  onOpenAddMcp,
  onRegisterAntigravity,
  onImportMcp,
  onSetAntigravityMcp,
  mcpBusyId,
  onToggleServer,
  onReconnectServer,
  onRemoveServer,
  onCallTool,
  onUpdateProject,
  onCreateRoutine,
  onToggleRoutine,
  onRunRoutine,
  onRemoveRoutine,
  activeThreadId,
  platform,
  width = 372,
  onWidthChange,
  separateTitleBar = false,
}) => {
  const isMac = (platform || window.nimbus?.platform || '') === 'darwin';
  const projectLook = useMascotLook(project?.id);
  const tabRefs = useRef<Record<string, HTMLButtonElement | null>>({});

  const startResize = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!onWidthChange) return;
    e.preventDefault();
    const startX = e.clientX;
    const startW = width;
    const onMove = (ev: PointerEvent) => {
      const next = Math.min(560, Math.max(300, Math.round(startW + (startX - ev.clientX))));
      onWidthChange(next);
    };
    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  useEffect(() => {
    tabRefs.current[activeTab]?.scrollIntoView({ behavior: 'smooth', inline: 'nearest', block: 'nearest' });
  }, [activeTab]);
  const [selectedTool, setSelectedTool] = useState<McpToolInfo | null>(null);
  const [toolArgsJson, setToolArgsJson] = useState('{}');
  const [toolOutput, setToolOutput] = useState<string | null>(null);
  const [toolBusy, setToolBusy] = useState(false);

  const [currentDir, setCurrentDir] = useState('~');
  const [dirItems, setDirItems] = useState<{ name: string; path: string; type: string; size: number }[]>([]);
  const [openFile, setOpenFile] = useState<{ filePath: string; content: string; dirty: boolean } | null>(null);
  const [fsStatus, setFsStatus] = useState('');
  const [fsLoading, setFsLoading] = useState(false);

  const [instructionsDraft, setInstructionsDraft] = useState(project.instructions || '');
  const [noteTitle, setNoteTitle] = useState('');
  const [noteContent, setNoteContent] = useState('');
  const [pinPathDraft, setPinPathDraft] = useState('');
  const [rtnName, setRtnName] = useState('');
  const [rtnPrompt, setRtnPrompt] = useState('');
  const [rtnSchedule, setRtnSchedule] = useState<Schedule | null>(null);
  const rtnNameInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setInstructionsDraft(project.instructions || '');
  }, [project.id, project.instructions]);

  const loadDirectory = async (dirPath: string) => {
    setFsLoading(true);
    setFsStatus('Loading…');
    try {
      const res = await onCallTool('nimbus-os-control', 'os_fs_list', { dirPath, showHidden: false });
      if (res?.parsed?.items) {
        setCurrentDir(res.parsed.path);
        setDirItems(res.parsed.items);
        setFsStatus(`${res.parsed.count} items`);
      } else {
        setFsStatus(res?.text || 'Unable to list directory');
      }
    } catch (e: any) {
      setFsStatus(e?.message || 'Error');
    } finally {
      setFsLoading(false);
    }
  };

  useEffect(() => {
    if (activeTab === 'explorer' && dirItems.length === 0) {
      loadDirectory('~');
    }
  }, [activeTab]);

  const openFileItem = async (filePath: string) => {
    setFsStatus('Opening…');
    const res = await onCallTool('nimbus-os-control', 'os_fs_read', { filePath, startLine: 1, endLine: 400 });
    if (res?.parsed?.content !== undefined) {
      setOpenFile({ filePath: res.parsed.filePath, content: res.parsed.content, dirty: false });
      setFsStatus(`${res.parsed.totalLines} lines`);
    } else {
      setFsStatus(res?.text || 'Read failed');
    }
  };

  const saveOpenFile = async () => {
    if (!openFile) return;
    setFsStatus('Saving…');
    const res = await onCallTool('nimbus-os-control', 'os_fs_write', {
      filePath: openFile.filePath,
      content: openFile.content,
    });
    if (res?.denied) setFsStatus('Blocked by Smart Guard');
    else if (!res?.isError) {
      setOpenFile({ ...openFile, dirty: false });
      setFsStatus('Saved');
    } else setFsStatus(res?.text || 'Save error');
  };

  const runDirectTool = async () => {
    if (!selectedTool) return;
    setToolBusy(true);
    setToolOutput(null);
    try {
      const parsedArgs = toolArgsJson.trim() ? JSON.parse(toolArgsJson) : {};
      const res = await onCallTool(selectedTool.serverId, selectedTool.name, parsedArgs);
      setToolOutput(res?.text || JSON.stringify(res, null, 2));
    } catch (e: any) {
      setToolOutput(`Error: ${e?.message || String(e)}`);
    } finally {
      setToolBusy(false);
    }
  };

  const allTools = mcp.servers.flatMap((s) => s.tools || []);

  return (
    <>
      <div
        aria-hidden
        onClick={onClose}
        className="fixed inset-0 z-30 bg-fg/20 backdrop-blur-[1px] min-[900px]:hidden"
      />
      <aside
        style={{ width }}
        className="relative shrink-0 border-l border-hairline bg-rail flex flex-col h-full min-h-0 overflow-hidden max-[899px]:fixed max-[899px]:inset-y-0 max-[899px]:right-0 max-[899px]:z-40 max-[899px]:max-w-[92vw] max-[899px]:shadow-2xl"
      >
        {onWidthChange && (
          <div
            role="separator"
            aria-orientation="vertical"
            aria-label="Resize inspector panel"
            title="Drag to resize panel"
            onPointerDown={startResize}
            className="hidden min-[900px]:block absolute left-0 inset-y-0 z-20 w-1.5 cursor-col-resize hover:bg-accent/40 active:bg-accent/60 transition-colors"
          />
        )}
      {/* titleBar:separate */}
      {separateTitleBar ? (
        <div className="relative z-10 shrink-0 flex h-10 items-center justify-between gap-2 bg-surface px-4">
          <span className="min-w-0 truncate text-[13px] font-medium text-fg">Inspector</span>
          <button
            type="button"
            onClick={onClose}
            title="Close drawer"
            aria-label="Close drawer"
            className="shrink-0 p-1.5 rounded-full text-fg-muted hover:text-fg hover:bg-hover transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      ) : (
        /* Title strip: the same height as the window buttons. On Windows/Linux the right padding is the buttons'
           real width (Window Controls Overlay env vars), never less than 150px, so nothing slides under them. */
        <div
          style={{
            height: 'env(titlebar-area-height, 44px)',
            paddingRight: isMac
              ? undefined
              : 'max(150px, calc(100vw - env(titlebar-area-x, 0px) - env(titlebar-area-width, 100vw) + 8px))',
          }}
          className={`relative z-10 shrink-0 flex items-center justify-between gap-2 bg-surface pl-4 app-drag ${isMac ? 'pr-3' : ''}`}
        >
          <span className="min-w-0 truncate text-[13px] font-medium text-fg">Inspector</span>
          <button
            type="button"
            onClick={onClose}
            title="Close drawer"
            aria-label="Close drawer"
            className="app-no-drag shrink-0 p-1.5 rounded-full text-fg-muted hover:text-fg hover:bg-hover transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Tabs get their own full-width row under the title strip. */}
      <div className="relative z-10 shrink-0 border-b border-hairline bg-surface px-2 pb-2">
        <div className="min-w-0 overflow-x-auto nimbus-no-scrollbar nimbus-scroll-fade-x">
          <div className="inline-flex items-center gap-1 px-2 py-1" role="tablist" aria-label="Inspector sections">
            {[
              { id: 'mcp', label: `MCP (${mcp.totalTools})` },
              { id: 'explorer', label: 'Files' },
              { id: 'agents', label: 'Agents' },
              { id: 'brain', label: 'Project' },
            ].map((t) => (
              <button
                key={t.id}
                ref={(el) => {
                  tabRefs.current[t.id] = el;
                }}
                type="button"
                role="tab"
                aria-selected={activeTab === t.id}
                onClick={() => onTabChange(t.id as InspectorTab)}
                className={`shrink-0 whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-medium transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent cursor-pointer ${
                  activeTab === t.id
                    ? 'bg-accent text-on-accent'
                    : 'text-fg-muted hover:text-fg hover:bg-hover'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      <div className="flex-1 min-h-0 overflow-y-auto p-3.5 space-y-3.5">
        {activeTab === 'mcp' && (
          <>
            {/* Antigravity Google AI Pro Plan & Reasoning Tier Selector */}
            <div className="rounded-2xl border border-hairline bg-surface p-3.5 space-y-2.5 shadow-xs">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-fg">Antigravity Google AI Pro</span>
                <span className="inline-flex items-center gap-1 text-[11px] font-medium text-success-text">
                  <Check className="w-3 h-3" /> {antigravity?.ready ? 'Plan Active' : 'MCP Synced'}
                </span>
              </div>
              <p className="text-[11px] text-fg-muted leading-relaxed">
                Auto sends quick asks to Gemini Hydrogen, reasoning and code to Gemini Neon, long jobs to the Orchestrator and writing to Neon Medium. Gemini models only. A correction moves the thread to a stronger model.
              </p>
              <div className="grid grid-cols-3 gap-1.5">
                {[
                  { id: 'auto' as const, label: 'Auto', sub: 'Right model per task' },
                  { id: 'fast' as const, label: 'Fast', sub: 'Hydrogen only' },
                  { id: 'max' as const, label: 'Max', sub: 'Neon or better' },
                ].map((tier) => {
                  const sel = (activeModelTier === 'fast' || activeModelTier === 'max' ? activeModelTier : 'auto') === tier.id;
                  return (
                    <button
                      key={tier.id}
                      type="button"
                      onClick={() => onSelectAntigravityTier(tier.id)}
                      className={`rounded-xl border px-2 py-1.5 text-left transition ${
                        sel
                          ? 'border-accent bg-accent text-on-accent'
                          : 'border-hairline bg-raised text-fg hover:border-fg-faint'
                      }`}
                    >
                      <div className="text-[11px] font-semibold">{tier.label}</div>
                      <div className={`text-[9.5px] ${sel ? 'text-on-accent/75' : 'text-fg-muted'}`}>{tier.sub}</div>
                    </button>
                  );
                })}
              </div>
              <div className="flex flex-wrap gap-1.5 pt-0.5">
                <button
                  type="button"
                  onClick={onRegisterAntigravity}
                  className="inline-flex items-center gap-1.5 rounded-full border border-hairline bg-raised hover:bg-hover px-2.5 py-1 text-[11px] font-medium text-fg transition"
                >
                  <Plug className="w-3 h-3" />
                  {antigravity?.mcpRegistered ? 'Re-sync OS MCP' : 'Sync OS MCP'}
                </button>
                <button
                  type="button"
                  onClick={() => onImportMcp('antigravity')}
                  className="inline-flex items-center gap-1 rounded-full border border-hairline bg-raised hover:bg-hover px-2.5 py-1 text-[11px] font-medium text-fg-muted transition"
                >
                  <Download className="w-3 h-3" /> Import AGY MCPs
                </button>
              </div>
            </div>

            <AntigravityMcpList
              options={antigravity?.mcpOptions || []}
              busyId={mcpBusyId}
              dense
              onToggle={(id, connected) => { void onSetAntigravityMcp(id, connected); }}
            />

            {antigravity?.integrations && antigravity.integrations.length > 0 && (
              <div className="rounded-2xl border border-hairline bg-surface p-3.5 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-[10.5px] font-semibold uppercase tracking-wider text-fg-faint">
                    Customizations for this bot ({antigravity.integrations.length})
                  </span>
                </div>
                <div className="space-y-1.5 max-h-56 overflow-y-auto pr-0.5">
                  {antigravity.integrations.map((item) => {
                    const disabled = (project.disabledIntegrationIds || []).includes(item.id);
                    return (
                      <label
                        key={item.id}
                        className="flex items-center justify-between gap-2 rounded-xl border border-hairline bg-raised hover:bg-hover px-2.5 py-1.5 cursor-pointer transition"
                      >
                        <div className="min-w-0 flex items-center gap-2">
                          <span className={`h-1.5 w-1.5 rounded-full shrink-0 ${item.connected && !disabled ? 'bg-success' : 'bg-fg-faint'}`} />
                          <ConnectorLogo name={item.name} logo={item.logo} builtin={item.id === 'mcp:nimbus-os-control'} size={22} />
                          <div className="min-w-0">
                            <div className="text-xs font-medium text-fg truncate">{item.name}</div>
                            <div className="text-[10px] text-fg-faint truncate">
                              {item.category}
                              {item.cli ? ` · ${item.cli}` : ''}
                              {item.connected ? '' : ' · not connected'}
                            </div>
                          </div>
                        </div>
                        <input
                          type="checkbox"
                          checked={!disabled}
                          onChange={(e) => {
                            const cur = new Set(project.disabledIntegrationIds || []);
                            if (e.target.checked) cur.delete(item.id);
                            else cur.add(item.id);
                            onUpdateProject({ disabledIntegrationIds: Array.from(cur) });
                          }}
                          className="accent-accent cursor-pointer shrink-0"
                        />
                      </label>
                    );
                  })}
                </div>
              </div>
            )}

            <div className="flex items-center justify-between">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-fg-faint">
                Servers ({mcp.servers.length})
              </span>
              <button
                type="button"
                onClick={onOpenAddMcp}
                className="inline-flex items-center gap-1 rounded-full border border-hairline bg-surface hover:bg-hover px-2.5 py-1 text-[11px] font-medium text-fg transition"
              >
                <Plus className="w-3 h-3" /> Add Server
              </button>
            </div>

            <div className="space-y-2">
              {mcp.servers.length === 0 ? (
                <div className="flex flex-col items-center gap-2 rounded-2xl border border-dashed border-hairline bg-surface px-4 py-5 text-center">
                  <span className="flex h-9 w-9 items-center justify-center rounded-full bg-accent-tint text-accent-text">
                    <Plug className="h-4 w-4" />
                  </span>
                  <p className="text-xs text-fg-muted">No MCP servers connected yet.</p>
                  <button
                    type="button"
                    onClick={onOpenAddMcp}
                    className="inline-flex items-center gap-1 rounded-full bg-accent px-3.5 py-1.5 text-xs font-semibold text-on-accent transition hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-tint cursor-pointer"
                  >
                    <Plus className="h-3.5 w-3.5" /> Add Server
                  </button>
                </div>
              ) : (
                mcp.servers.map((srv) => (
                <div key={srv.id} className="rounded-xl border border-hairline bg-surface p-3 space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <span
                        className={`h-2 w-2 rounded-full shrink-0 ${
                          srv.status === 'connected'
                            ? 'bg-success'
                            : srv.status === 'connecting'
                              ? 'bg-fg-faint animate-pulse'
                              : srv.status === 'error'
                                ? 'bg-danger'
                                : 'bg-fg-faint'
                        }`}
                      />
                      <span className="text-xs font-semibold text-fg truncate">{srv.name}</span>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => onReconnectServer(srv.id)}
                        className="p-1 rounded hover:bg-hover text-fg-faint hover:text-fg"
                      >
                        <RefreshCw className="w-3 h-3" />
                      </button>
                      {!srv.builtin && (
                        <button
                          type="button"
                          onClick={() => onRemoveServer(srv.id)}
                          className="p-1 rounded hover:bg-danger-tint text-fg-faint hover:text-danger-text"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      )}
                      <input
                        type="checkbox"
                        checked={srv.enabled}
                        onChange={(e) => onToggleServer(srv.id, e.target.checked)}
                        className="accent-accent cursor-pointer"
                      />
                    </div>
                  </div>
                  <div className="flex items-center justify-between text-[11px] text-fg-muted">
                    <span className="font-mono uppercase">{srv.transport}</span>
                    <span>
                      {srv.status} · {srv.toolCount} tools
                    </span>
                  </div>
                  {srv.error && <div className={`text-[11px] break-all ${srv.needsSignIn ? 'text-fg-muted' : 'text-danger-text font-mono'}`}>{srv.error}</div>}
                  <McpServerSignIn server={srv} dense />
                </div>
              ))
              )}
            </div>

            {/* Direct MCP Tool Console */}
            <div className="rounded-2xl border border-hairline bg-surface p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[10.5px] font-semibold uppercase tracking-wider text-fg-muted">
                  Tool Console
                </span>
                <span className="rounded-full bg-subtle px-2 py-0.5 font-mono text-[10px] text-fg-muted">
                  {allTools.length}
                </span>
              </div>
              <select
                value={selectedTool?.fullName || ''}
                aria-label="Choose an MCP tool"
                onChange={(e) => {
                  const found = allTools.find((t) => t.fullName === e.target.value) || null;
                  setSelectedTool(found);
                  setToolArgsJson('{}');
                  setToolOutput(null);
                }}
                className="w-full rounded-full border border-hairline bg-input px-3.5 py-2 font-mono text-xs text-fg transition hover:border-fg-faint/60 focus:outline-none focus:border-accent focus:ring-2 focus:ring-accent-tint cursor-pointer"
              >
                <option value="">Choose an MCP tool…</option>
                {allTools.map((t) => (
                  <option key={t.fullName} value={t.fullName}>
                    {t.name} ({t.risk})
                  </option>
                ))}
              </select>

              {selectedTool && (
                <div className="space-y-2.5 pt-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate font-mono text-xs font-semibold text-fg">{selectedTool.name}</span>
                    <span
                      className={`shrink-0 rounded-full px-2 py-0.5 font-mono text-[10px] font-medium ${
                        selectedTool.risk === 'guarded'
                          ? 'bg-warning-tint text-warning-text'
                          : 'bg-success-tint text-success-text'
                      }`}
                    >
                      {selectedTool.risk}
                    </span>
                  </div>
                  <p className="text-[11.5px] text-fg-muted leading-relaxed">{selectedTool.description}</p>
                  <div className="space-y-1">
                    <label className="block text-[10.5px] font-medium uppercase tracking-wider text-fg-muted">
                      Arguments (JSON)
                    </label>
                    <textarea
                      value={toolArgsJson}
                      onChange={(e) => setToolArgsJson(e.target.value)}
                      rows={3}
                      spellCheck={false}
                      placeholder="{}"
                      className="w-full rounded-2xl border border-hairline bg-input p-3 font-mono text-[11.5px] leading-relaxed text-fg placeholder:text-fg-faint transition hover:border-fg-faint/60 focus:outline-none focus:border-accent focus:ring-2 focus:ring-accent-tint"
                    />
                  </div>
                  <button
                    type="button"
                    disabled={toolBusy}
                    onClick={runDirectTool}
                    className="w-full inline-flex items-center justify-center gap-1.5 rounded-full bg-accent px-4 py-2 text-xs font-semibold text-on-accent transition hover:opacity-90 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-tint disabled:opacity-40 cursor-pointer"
                  >
                    <Play className="w-3 h-3" />
                    {toolBusy ? 'Running…' : `Run ${selectedTool.name}`}
                  </button>
                  {toolOutput && (
                    <div
                      className={`overflow-hidden rounded-2xl border ${
                        toolOutput.startsWith('Error:')
                          ? 'border-danger/40 bg-danger-tint'
                          : 'border-hairline bg-raised'
                      }`}
                    >
                      <div className="flex items-center justify-between border-b border-hairline px-3 py-1.5">
                        <span
                          className={`text-[10.5px] font-semibold uppercase tracking-wider ${
                            toolOutput.startsWith('Error:') ? 'text-danger-text' : 'text-fg-muted'
                          }`}
                        >
                          {toolOutput.startsWith('Error:') ? 'Error Output' : 'Output'}
                        </span>
                        <button
                          type="button"
                          onClick={() => setToolOutput(null)}
                          className="rounded-full px-2 py-0.5 text-[10.5px] font-medium text-fg-muted transition hover:bg-hover hover:text-fg cursor-pointer"
                        >
                          Clear
                        </button>
                      </div>
                      <pre className="max-h-56 overflow-auto p-3 font-mono text-[11.5px] leading-relaxed text-fg whitespace-pre-wrap break-words select-text">
                        {toolOutput}
                      </pre>
                    </div>
                  )}
                </div>
              )}
            </div>
          </>
        )}

        {activeTab === 'explorer' && (
          <div className="space-y-3">
            <div className="text-[11.5px] text-fg-muted">
              Browse &amp; edit anywhere on disk — no locked workspace path.
            </div>
            <div className="flex gap-1.5">
              <input
                value={currentDir}
                onChange={(e) => setCurrentDir(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && loadDirectory(currentDir)}
                className="flex-1 rounded-xl border-[0.8px] border-hairline bg-input px-3 py-1.5 font-mono text-[11px] text-fg focus:outline-none focus:border-accent focus:ring-2 focus:ring-accent-tint"
              />
              <button
                type="button"
                onClick={() => loadDirectory(currentDir)}
                className="rounded-xl bg-accent hover:opacity-90 px-3 text-xs font-semibold text-on-accent"
              >
                Go
              </button>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {['~', '~/Desktop', '~/Documents', '~/Downloads'].map((p) => (
                <button
                  key={p}
                  type="button"
                  onClick={() => loadDirectory(p)}
                  className="rounded-full border border-hairline bg-surface hover:bg-hover px-2.5 py-0.5 font-mono text-[10px] text-fg-muted"
                >
                  {p}
                </button>
              ))}
            </div>
            {fsStatus && <div className="text-[10px] font-mono text-fg-faint">{fsStatus}</div>}

            {openFile ? (
              <div className="rounded-2xl border border-hairline bg-surface overflow-hidden">
                <div className="flex items-center justify-between gap-2 border-b border-hairline px-3 py-2 bg-raised">
                  <span className="font-mono text-[10.5px] text-fg-muted truncate">{openFile.filePath}</span>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => onCallTool('nimbus-os-control', 'os_reveal_file', { targetPath: openFile.filePath })}
                      className="p-1 rounded hover:bg-hover text-fg-muted hover:text-fg"
                    >
                      <ExternalLink className="w-3 h-3" />
                    </button>
                    <button
                      type="button"
                      onClick={saveOpenFile}
                      className="inline-flex items-center gap-1 rounded-full bg-accent px-2.5 py-0.5 text-[10px] font-semibold text-on-accent"
                    >
                      <Save className="w-3 h-3" /> Save
                    </button>
                    <button
                      type="button"
                      onClick={() => setOpenFile(null)}
                      className="rounded-full border border-hairline bg-surface px-2 py-0.5 text-[10px] text-fg-muted"
                    >
                      Close
                    </button>
                  </div>
                </div>
                <textarea
                  value={openFile.content}
                  onChange={(e) => setOpenFile({ ...openFile, content: e.target.value, dirty: true })}
                  rows={18}
                  spellCheck={false}
                  className="w-full bg-transparent p-3 font-mono text-[11px] leading-relaxed text-fg focus:outline-none focus:border-accent focus:ring-2 focus:ring-accent-tint"
                />
              </div>
            ) : fsLoading ? (
              <div className="space-y-1.5 pt-1" aria-busy="true" aria-label="Loading folder">
                {[0, 1, 2, 3].map((i) => (
                  <div key={i} className="flex items-center justify-between gap-2 rounded-lg px-2.5 py-2">
                    <div className="h-3 w-3/5 rounded-full nimbus-skeleton" />
                    <div className="h-2.5 w-8 rounded-full nimbus-skeleton" />
                  </div>
                ))}
              </div>
            ) : dirItems.length === 0 ? (
              <div className="flex flex-col items-center gap-2 rounded-2xl border border-dashed border-hairline bg-surface px-4 py-5 text-center">
                <span className="flex h-9 w-9 items-center justify-center rounded-full bg-subtle text-fg-muted">
                  <Folder className="h-4 w-4" />
                </span>
                <p className="text-xs text-fg-muted">This folder is empty.</p>
                <button
                  type="button"
                  onClick={() => loadDirectory('~')}
                  className="rounded-full border border-hairline bg-raised px-3.5 py-1 text-xs font-medium text-fg transition hover:bg-hover cursor-pointer"
                >
                  Open Home (~)
                </button>
              </div>
            ) : (
              <div className="space-y-0.5">
                {dirItems.map((item) => (
                  <button
                    key={item.path}
                    type="button"
                    onClick={() => (item.type === 'directory' ? loadDirectory(item.path) : openFileItem(item.path))}
                    className="w-full flex items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs hover:bg-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent transition cursor-pointer"
                  >
                    <span className="flex items-center gap-2 min-w-0">
                      {item.type === 'directory' ? (
                        <Folder className="w-3.5 h-3.5 text-fg-muted shrink-0" />
                      ) : (
                        <FileCode2 className="w-3.5 h-3.5 text-fg-faint shrink-0" />
                      )}
                      <span className="truncate text-fg">{item.name}</span>
                    </span>
                    {item.type === 'file' && (
                      <span className="text-[10px] font-mono text-fg-faint shrink-0">
                        {item.size > 1024 ? `${(item.size / 1024).toFixed(1)}K` : `${item.size}B`}
                      </span>
                    )}
                  </button>
                ))}
              </div>
            )}
          </div>
        )}

        {activeTab === 'agents' && (
          <div className="space-y-3.5">
            {/* Live Mascot + Gateway Server Status */}
            <div className="rounded-2xl border border-hairline bg-surface p-3.5 space-y-2.5">
              <div className="flex items-center gap-3">
                <CloudMascotAvatar mood={mascotState.mood} size={56} look={projectLook} accent={project?.accent} className="shrink-0" />
                <div className="min-w-0 flex-1">
                  <div className="text-xs font-semibold text-fg">Nimbus Bot Gateway</div>
                  <div className="text-[11px] text-fg-muted truncate mt-0.5">{mascotState.statusText}</div>
                  {gateway?.baseUrl && (
                    <div className="mt-1 inline-flex items-center gap-1.5 rounded-full bg-subtle px-2 py-0.5 font-mono text-[10px] text-fg-muted">
                      <span className="h-1.5 w-1.5 rounded-full bg-success" />
                      {gateway.baseUrl} · SSE
                    </div>
                  )}
                </div>
              </div>
              {gateway?.baseUrl && (
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    title="The command reads the token from its 0600 file, so the token itself is not copied"
                    onClick={() => {
                      // Single-quote the path for the shell (it can contain spaces, e.g. Application Support)
                      const tokenFile = `'${gateway.tokenFile.replace(/'/g, `'\\''`)}'`;
                      navigator.clipboard
                        .writeText(
                          `curl -s -X POST ${gateway.baseUrl}/api/run -H "Authorization: Bearer $(cat ${tokenFile})" -H "Content-Type: application/json" -d '{"prompt":"system status"}'`
                        )
                        .catch(() => {});
                    }}
                    className="rounded-xl border border-hairline bg-raised hover:bg-hover py-1.5 text-[11px] font-medium text-fg-muted transition"
                  >
                    Copy curl Trigger
                  </button>
                  <button
                    type="button"
                    title="For an Apple Shortcut or Raycast: send it as the X-Nimbus-Token header. Anyone with it can run the bot."
                    onClick={() => {
                      window.nimbus
                        ?.getGatewayToken()
                        .then(({ token }) => navigator.clipboard.writeText(token))
                        .catch(() => {});
                    }}
                    className="rounded-xl border border-hairline bg-raised hover:bg-hover py-1.5 text-[11px] font-medium text-fg-muted transition"
                  >
                    Copy Gateway Token
                  </button>
                </div>
              )}
            </div>

            {/* Detected Native Signed-In Bot Runtimes */}
            {cliAgents.length > 0 && (
              <div className="rounded-2xl border border-hairline bg-surface p-3 space-y-2">
                <div className="text-[10.5px] font-semibold uppercase tracking-wider text-fg-faint">
                  Native Streaming Bot Runtimes
                </div>
                <div className="space-y-1.5">
                  {cliAgents.map((c) => (
                    <div key={c.id} className="flex items-center justify-between text-xs">
                      <span className="font-medium text-fg">{c.name}</span>
                      <span
                        className={`rounded-full px-2 py-0.5 text-[10px] font-medium ${
                          c.installed ? 'bg-success-tint text-success-text' : 'bg-subtle text-fg-faint'
                        }`}
                      >
                        {c.installed ? 'Ready' : 'Not installed'}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div className="space-y-2.5">
              <div className="px-1 text-[10.5px] font-semibold uppercase tracking-wider text-fg-muted">
                Safety &amp; Permissions
              </div>
              <PermissionsPanel />
              <ApprovalGateToggle />
            </div>

            <div className="space-y-2.5">
              <div className="px-1 text-[10.5px] font-semibold uppercase tracking-wider text-fg-muted">
                Automation
              </div>
              <SkillsPanel activeThreadId={activeThreadId} projectId={project?.id} />
              <TeamworkPanel projectId={project?.id} botName={project?.name || 'This bot'} />

            {/* 24/7 Background Bot Routines */}
            <div className="rounded-2xl border border-hairline bg-surface p-4 space-y-3">
              <div className="text-[10.5px] font-semibold uppercase tracking-wider text-fg-faint">
                24/7 Bot Routines ({routines.length})
              </div>
              <BackgroundRunnerToggle />
              {routines.length > 0 ? (
                <div className="space-y-2">
                  {routines.map((r) => (
                    <RoutineCard
                      key={r.id}
                      routine={r}
                      onRun={onRunRoutine}
                      onTest={(id) => window.nimbus?.testRoutine(id)}
                      onToggle={(id, enabled) => onToggleRoutine(id, enabled)}
                      onRemove={onRemoveRoutine}
                    />
                  ))}
                </div>
              ) : (
                <div className="flex flex-col items-center gap-2 rounded-2xl border border-dashed border-hairline bg-raised px-3 py-4 text-center">
                  <span className="flex h-8 w-8 items-center justify-center rounded-full bg-accent-tint text-accent-text">
                    <Clock className="h-4 w-4" />
                  </span>
                  <p className="text-[11.5px] text-fg-muted">No routines yet — schedule a recurring check.</p>
                  <button
                    type="button"
                    onClick={() => rtnNameInputRef.current?.focus()}
                    className="rounded-full border border-hairline bg-surface px-3 py-1 text-[11px] font-semibold text-fg transition hover:bg-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-tint cursor-pointer"
                  >
                    Create routine
                  </button>
                </div>
              )}
              <div className="space-y-2.5 pt-3 border-t border-hairline">
                <div className="space-y-2">
                  <input
                    ref={rtnNameInputRef}
                    value={rtnName}
                    onChange={(e) => setRtnName(e.target.value)}
                    placeholder="New routine name (e.g. Morning Check)"
                    className="w-full rounded-2xl border border-hairline bg-input px-3.5 py-2 text-xs text-fg placeholder:text-fg-faint transition hover:border-fg-faint/60 focus:outline-none focus:border-accent focus:ring-2 focus:ring-accent-tint"
                  />
                  <input
                    value={rtnPrompt}
                    onChange={(e) => setRtnPrompt(e.target.value)}
                    placeholder="Command or prompt (e.g. git status)"
                    className="w-full rounded-2xl border border-hairline bg-input px-3.5 py-2 text-xs text-fg placeholder:text-fg-faint transition hover:border-fg-faint/60 focus:outline-none focus:border-accent focus:ring-2 focus:ring-accent-tint"
                  />
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <SchedulePicker initialMode="every30" onChange={setRtnSchedule} />
                </div>
                <button
                  type="button"
                  disabled={!rtnName.trim() || !rtnPrompt.trim() || !rtnSchedule}
                  onClick={async () => {
                    if (!rtnName.trim() || !rtnPrompt.trim() || !rtnSchedule) return;
                    await onCreateRoutine({
                      name: rtnName.trim(),
                      prompt: rtnPrompt.trim(),
                      schedule: rtnSchedule,
                      enabled: rtnSchedule.kind !== 'manual',
                    });
                    setRtnName('');
                    setRtnPrompt('');
                  }}
                  className="w-full rounded-full bg-accent px-4 py-2 text-xs font-semibold text-on-accent transition hover:opacity-90 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-tint disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed"
                >
                  + Save Routine
                </button>
              </div>
            </div>

            </div>

            <div className="space-y-2">
              <div className="px-1 text-[10.5px] font-semibold uppercase tracking-wider text-fg-muted">
                Agent Roster ({agents.length})
              </div>
              {agents.map((ag) => {
                const isActive = mascotState.activeAgent?.id === ag.id && mascotState.mood !== 'idle';
                return (
                  <div
                    key={ag.id}
                    className={`rounded-xl border p-3 transition ${
                      isActive ? 'border-accent bg-surface shadow-xs' : 'border-hairline bg-surface'
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <div>
                        <div className="text-xs font-semibold text-fg">{ag.name}</div>
                        <div className="text-[11px] text-fg-muted">{ag.role}</div>
                      </div>
                      <span
                        className={`text-[10px] font-mono px-2 py-0.5 rounded-full ${
                          isActive ? 'bg-accent text-on-accent font-semibold' : 'bg-subtle text-fg-muted'
                        }`}
                      >
                        {isActive ? 'ACTIVE' : 'STANDBY'}
                      </span>
                    </div>
                    <p className="mt-1.5 text-[11px] text-fg-muted leading-relaxed">{ag.description}</p>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {activeTab === 'brain' && (
          <div className="space-y-3.5">
            <div className="rounded-2xl border border-hairline bg-surface p-3.5 space-y-2.5">
              <div className="text-xs font-semibold text-fg">{project.name} — Instructions</div>
              <textarea
                value={instructionsDraft}
                onChange={(e) => setInstructionsDraft(e.target.value)}
                rows={4}
                className="w-full rounded-xl border-[0.8px] border-hairline bg-input p-2.5 text-xs text-fg focus:outline-none focus:border-accent focus:ring-2 focus:ring-accent-tint"
              />
              <button
                type="button"
                onClick={() => onUpdateProject({ instructions: instructionsDraft })}
                className="rounded-full bg-accent hover:opacity-90 px-3.5 py-1.5 text-xs font-semibold text-on-accent"
              >
                Save Instructions
              </button>
            </div>

            <div className="rounded-2xl border border-hairline bg-surface p-3.5 space-y-2.5">
              <div className="text-xs font-semibold text-fg">Knowledge Notes</div>
              {(project.knowledgeNotes || []).map((n) => (
                <div key={n.id} className="rounded-xl border border-hairline bg-raised p-2.5 text-xs space-y-1">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-fg">{n.title}</span>
                    <button
                      type="button"
                      onClick={() =>
                        onUpdateProject({
                          knowledgeNotes: project.knowledgeNotes.filter((x) => x.id !== n.id),
                        })
                      }
                      className="text-fg-faint hover:text-danger-text"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  </div>
                  <p className="text-[11px] text-fg-muted">{n.content}</p>
                </div>
              ))}
              <input
                value={noteTitle}
                onChange={(e) => setNoteTitle(e.target.value)}
                placeholder="Note title"
                className="w-full rounded-xl border-[0.8px] border-hairline bg-input px-3 py-1.5 text-xs text-fg focus:outline-none focus:border-accent focus:ring-2 focus:ring-accent-tint"
              />
              <textarea
                value={noteContent}
                onChange={(e) => setNoteContent(e.target.value)}
                rows={2}
                placeholder="Shared project context…"
                className="w-full rounded-xl border-[0.8px] border-hairline bg-input p-2.5 text-xs text-fg focus:outline-none focus:border-accent focus:ring-2 focus:ring-accent-tint"
              />
              <button
                type="button"
                onClick={() => {
                  if (!noteTitle.trim() || !noteContent.trim()) return;
                  onUpdateProject({
                    knowledgeNotes: [
                      ...(project.knowledgeNotes || []),
                      { id: `note_${Date.now()}`, title: noteTitle.trim(), content: noteContent.trim() },
                    ],
                  });
                  setNoteTitle('');
                  setNoteContent('');
                }}
                className="rounded-full border border-hairline bg-surface hover:bg-hover px-3 py-1 text-xs font-medium text-fg"
              >
                + Add Note
              </button>
            </div>

            <div className="rounded-2xl border border-hairline bg-surface p-3.5 space-y-2">
              <div className="text-xs font-semibold text-fg">Optional Pinned Paths</div>
              <div className="flex gap-1.5">
                <input
                  value={pinPathDraft}
                  onChange={(e) => setPinPathDraft(e.target.value)}
                  placeholder="Optional path, e.g. ~/Projects"
                  className="flex-1 rounded-xl border-[0.8px] border-hairline bg-input px-2.5 py-1.5 font-mono text-[11px] text-fg focus:outline-none focus:border-accent focus:ring-2 focus:ring-accent-tint"
                />
                <button
                  type="button"
                  onClick={() => {
                    if (!pinPathDraft.trim()) return;
                    onUpdateProject({ pinnedPaths: [...(project.pinnedPaths || []), pinPathDraft.trim()] });
                    setPinPathDraft('');
                  }}
                  className="rounded-xl border border-hairline bg-surface hover:bg-hover px-3 text-xs font-medium text-fg"
                >
                  Pin
                </button>
              </div>
              {(project.pinnedPaths || []).map((p) => (
                <div key={p} className="flex items-center justify-between text-[11px] font-mono text-fg-muted bg-raised border border-hairline px-2.5 py-1.5 rounded-lg">
                  <span className="truncate">{p}</span>
                  <button
                    type="button"
                    onClick={() => onUpdateProject({ pinnedPaths: project.pinnedPaths.filter((x) => x !== p) })}
                    className="text-fg-faint hover:text-danger-text"
                  >
                    ✕
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </aside>
    </>
  );
};
