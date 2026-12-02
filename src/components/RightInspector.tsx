import React, { useEffect, useState } from 'react';
import {
  Bot,
  Plug,
  FolderOpen,
  Brain,
  RefreshCw,
  Plus,
  Play,
  Trash2,
  Download,
  FileCode2,
  Folder,
  Save,
  ExternalLink,
  CheckCircle2,
  Sparkles,
} from 'lucide-react';
import type {
  AgentProfile,
  AntigravityStatus,
  MascotState,
  McpSnapshot,
  McpToolInfo,
  Project,
} from '../types';
import { CloudMascotAvatar } from './CloudMascotAvatar';

interface Props {
  activeTab: 'agents' | 'mcp' | 'explorer' | 'brain';
  onTabChange: (tab: 'agents' | 'mcp' | 'explorer' | 'brain') => void;
  agents: AgentProfile[];
  mascotState: MascotState;
  mcp: McpSnapshot;
  antigravity: AntigravityStatus | null;
  project: Project;
  onOpenAddMcp: () => void;
  onRegisterAntigravity: () => Promise<void>;
  onImportMcp: (source: 'antigravity' | 'claude') => Promise<void>;
  onToggleServer: (serverId: string, enabled: boolean) => Promise<void>;
  onReconnectServer: (serverId: string) => Promise<void>;
  onRemoveServer: (serverId: string) => Promise<void>;
  onCallTool: (serverId: string, toolName: string, args: Record<string, unknown>) => Promise<any>;
  onUpdateProject: (patch: Partial<Project>) => Promise<void>;
}

export const RightInspector: React.FC<Props> = ({
  activeTab,
  onTabChange,
  agents,
  mascotState,
  mcp,
  antigravity,
  project,
  onOpenAddMcp,
  onRegisterAntigravity,
  onImportMcp,
  onToggleServer,
  onReconnectServer,
  onRemoveServer,
  onCallTool,
  onUpdateProject,
}) => {
  // MCP Tool Runner state
  const [selectedTool, setSelectedTool] = useState<McpToolInfo | null>(null);
  const [toolArgsJson, setToolArgsJson] = useState('{}');
  const [toolOutput, setToolOutput] = useState<string | null>(null);
  const [toolBusy, setToolBusy] = useState(false);

  // Workspace-free OS Explorer state
  const [currentDir, setCurrentDir] = useState('~');
  const [dirItems, setDirItems] = useState<{ name: string; path: string; type: string; size: number }[]>([]);
  const [openFile, setOpenFile] = useState<{ filePath: string; content: string; dirty: boolean } | null>(null);
  const [fsStatus, setFsStatus] = useState<string>('');

  // Project Brain state
  const [instructionsDraft, setInstructionsDraft] = useState(project.instructions || '');
  const [noteTitle, setNoteTitle] = useState('');
  const [noteContent, setNoteContent] = useState('');
  const [pinPathDraft, setPinPathDraft] = useState('');

  useEffect(() => {
    setInstructionsDraft(project.instructions || '');
  }, [project.id, project.instructions]);

  const loadDirectory = async (dirPath: string) => {
    setFsStatus('Loading…');
    try {
      const res = await onCallTool('nimbus-os-control', 'os_fs_list', { dirPath, showHidden: false });
      if (res?.parsed?.items) {
        setCurrentDir(res.parsed.path);
        setDirItems(res.parsed.items);
        setFsStatus(`${res.parsed.count} items`);
      } else {
        setFsStatus(res?.text || 'Could not list directory');
      }
    } catch (e: any) {
      setFsStatus(e?.message || 'Error');
    }
  };

  useEffect(() => {
    if (activeTab === 'explorer' && dirItems.length === 0) {
      loadDirectory('~');
    }
  }, [activeTab]);

  const openFileItem = async (filePath: string) => {
    setFsStatus('Opening file…');
    const res = await onCallTool('nimbus-os-control', 'os_fs_read', { filePath, startLine: 1, endLine: 400 });
    if (res?.parsed?.content !== undefined) {
      setOpenFile({ filePath: res.parsed.filePath, content: res.parsed.content, dirty: false });
      setFsStatus(`Loaded ${res.parsed.totalLines} lines`);
    } else {
      setFsStatus(res?.text || 'Read failed');
    }
  };

  const saveOpenFile = async () => {
    if (!openFile) return;
    setFsStatus('Saving via Smart Guard…');
    const res = await onCallTool('nimbus-os-control', 'os_fs_write', {
      filePath: openFile.filePath,
      content: openFile.content,
    });
    if (res?.denied) {
      setFsStatus('Save denied by Smart Guard');
    } else if (!res?.isError) {
      setOpenFile({ ...openFile, dirty: false });
      setFsStatus('Saved cleanly');
    } else {
      setFsStatus(res?.text || 'Save error');
    }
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
    <aside className="w-[360px] xl:w-[400px] shrink-0 border-l border-slate-800/80 bg-[#0a0f1c]/90 flex flex-col h-full">
      {/* Tab switcher */}
      <div className="grid grid-cols-4 border-b border-slate-800/80 p-1.5 gap-1 bg-[#080d18]">
        {[
          { id: 'agents', label: 'Agents', icon: Bot },
          { id: 'mcp', label: `MCP (${mcp.totalTools})`, icon: Plug },
          { id: 'explorer', label: 'OS Files', icon: FolderOpen },
          { id: 'brain', label: 'Project', icon: Brain },
        ].map((t) => {
          const Icon = t.icon;
          const active = activeTab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => onTabChange(t.id as any)}
              className={`flex items-center justify-center gap-1.5 rounded-lg py-1.5 text-[11px] font-medium transition ${
                active
                  ? 'bg-sky-500/15 text-sky-300 border border-sky-500/30'
                  : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/60 border border-transparent'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              <span>{t.label}</span>
            </button>
          );
        })}
      </div>

      {/* Tab Content */}
      <div className="flex-1 overflow-y-auto p-3 space-y-3">
        {activeTab === 'agents' && (
          <>
            <div className="rounded-2xl border border-slate-800 bg-gradient-to-br from-sky-500/10 via-slate-900/80 to-violet-500/10 p-3.5 flex items-center gap-3">
              <CloudMascotAvatar mood={mascotState.mood} size={74} className="shrink-0" />
              <div className="min-w-0">
                <div className="flex items-center gap-1.5">
                  <span className="h-2 w-2 rounded-full bg-emerald-400 animate-pulse" />
                  <span className="text-xs font-semibold text-white">Nimbus Cloud Live</span>
                </div>
                <p className="text-xs text-sky-300 mt-0.5 truncate">{mascotState.statusText}</p>
                <p className="text-[11px] text-slate-400 mt-1 leading-snug">
                  Synced with your floating desktop mascot. Drag it anywhere on screen or press{' '}
                  <kbd className="rounded bg-slate-800 px-1 py-0.5 font-mono text-[10px] text-slate-200">
                    {window.nimbus?.platform === 'darwin' ? '⌘⇧Space' : 'Ctrl+Shift+Space'}
                  </kbd>
                  .
                </p>
              </div>
            </div>

            <div className="space-y-2">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400 px-1">
                5-Agent Orchestration Team
              </div>
              {agents.map((ag) => {
                const isActive = mascotState.activeAgent?.id === ag.id && mascotState.mood !== 'idle';
                return (
                  <div
                    key={ag.id}
                    className={`rounded-xl border p-2.5 transition ${
                      isActive
                        ? 'border-sky-500/60 bg-sky-500/10 shadow-lg shadow-sky-500/10'
                        : 'border-slate-800/80 bg-slate-900/60'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span
                          className="w-7 h-7 rounded-lg flex items-center justify-center text-sm"
                          style={{ backgroundColor: `${ag.color}22` }}
                        >
                          {ag.emoji}
                        </span>
                        <div>
                          <div className="text-xs font-semibold text-white">{ag.name}</div>
                          <div className="text-[10px] font-medium" style={{ color: ag.color }}>
                            {ag.role}
                          </div>
                        </div>
                      </div>
                      <span
                        className={`text-[10px] font-mono px-2 py-0.5 rounded-full ${
                          isActive ? 'bg-sky-500/20 text-sky-300' : 'bg-slate-800 text-slate-400'
                        }`}
                      >
                        {isActive ? 'ACTIVE' : 'READY'}
                      </span>
                    </div>
                    <p className="mt-1.5 text-[11px] text-slate-400 leading-relaxed">{ag.description}</p>
                  </div>
                );
              })}
            </div>
          </>
        )}

        {activeTab === 'mcp' && (
          <>
            {/* Antigravity Pro 1-click MCP Bridge Card */}
            <div className="rounded-xl border border-sky-500/30 bg-sky-500/8 p-3 space-y-2">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-sky-200">
                  <Sparkles className="w-3.5 h-3.5 text-sky-400" />
                  Antigravity Pro MCP Sync
                </div>
                {antigravity?.mcpRegistered && (
                  <span className="inline-flex items-center gap-1 text-[10px] text-emerald-300">
                    <CheckCircle2 className="w-3 h-3" /> Registered
                  </span>
                )}
              </div>
              <p className="text-[11px] text-slate-300 leading-relaxed">
                Register Nimbus&apos;s 24-tool macOS &amp; Windows Whole-OS Control MCP directly into your Antigravity Pro config.
              </p>
              <div className="flex flex-wrap gap-1.5">
                <button
                  type="button"
                  onClick={onRegisterAntigravity}
                  className="inline-flex items-center gap-1 rounded-lg bg-sky-500 hover:bg-sky-400 px-2.5 py-1.5 text-[11px] font-semibold text-slate-950 transition"
                >
                  <Plug className="w-3 h-3" />
                  {antigravity?.mcpRegistered ? 'Re-sync to Antigravity Pro' : 'Connect to Antigravity Pro'}
                </button>
                <button
                  type="button"
                  onClick={() => onImportMcp('antigravity')}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-800/80 hover:bg-slate-700 px-2 py-1.5 text-[11px] text-slate-200 transition"
                >
                  <Download className="w-3 h-3" /> Import AGY MCPs
                </button>
                <button
                  type="button"
                  onClick={() => onImportMcp('claude')}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-800/80 hover:bg-slate-700 px-2 py-1.5 text-[11px] text-slate-200 transition"
                >
                  <Download className="w-3 h-3" /> Import Claude
                </button>
              </div>
            </div>

            <div className="flex items-center justify-between pt-1">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                Connected Servers ({mcp.servers.length})
              </span>
              <button
                type="button"
                onClick={onOpenAddMcp}
                className="inline-flex items-center gap-1 rounded-lg bg-slate-800 hover:bg-slate-700 px-2 py-1 text-[11px] text-sky-300 border border-slate-700 transition"
              >
                <Plus className="w-3 h-3" /> Add Server
              </button>
            </div>

            <div className="space-y-2">
              {mcp.servers.map((srv) => (
                <div key={srv.id} className="rounded-xl border border-slate-800 bg-slate-900/70 p-2.5 space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <span
                        className={`h-2 w-2 rounded-full shrink-0 ${
                          srv.status === 'connected'
                            ? 'bg-emerald-400'
                            : srv.status === 'connecting'
                              ? 'bg-sky-400 animate-pulse'
                              : srv.status === 'error'
                                ? 'bg-rose-400'
                                : 'bg-slate-500'
                        }`}
                      />
                      <span className="text-xs font-semibold text-white truncate">{srv.name}</span>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => onReconnectServer(srv.id)}
                        title="Reconnect server"
                        className="p-1 rounded hover:bg-slate-800 text-slate-400 hover:text-white"
                      >
                        <RefreshCw className="w-3 h-3" />
                      </button>
                      {!srv.builtin && (
                        <button
                          type="button"
                          onClick={() => onRemoveServer(srv.id)}
                          title="Remove server"
                          className="p-1 rounded hover:bg-rose-500/20 text-slate-400 hover:text-rose-300"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      )}
                      <input
                        type="checkbox"
                        checked={srv.enabled}
                        onChange={(e) => onToggleServer(srv.id, e.target.checked)}
                        aria-label={`Toggle ${srv.name}`}
                        className="accent-sky-400 cursor-pointer"
                      />
                    </div>
                  </div>
                  <div className="flex items-center justify-between text-[10px] text-slate-400">
                    <span className="font-mono uppercase">{srv.transport}</span>
                    <span>
                      {srv.status} • {srv.toolCount} tools
                    </span>
                  </div>
                  {srv.error && <div className="text-[11px] text-rose-300 font-mono break-all">{srv.error}</div>}
                </div>
              ))}
            </div>

            {/* Interactive MCP Tool Runner */}
            <div className="rounded-xl border border-slate-800 bg-[#070c16] p-3 space-y-2">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                Direct MCP Tool Runner ({allTools.length})
              </div>
              <select
                value={selectedTool?.fullName || ''}
                onChange={(e) => {
                  const found = allTools.find((t) => t.fullName === e.target.value) || null;
                  setSelectedTool(found);
                  setToolArgsJson('{}');
                  setToolOutput(null);
                }}
                className="w-full rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs text-slate-200"
              >
                <option value="">Select any connected MCP tool…</option>
                {allTools.map((t) => (
                  <option key={t.fullName} value={t.fullName}>
                    {t.name} ({t.risk})
                  </option>
                ))}
              </select>

              {selectedTool && (
                <>
                  <p className="text-[11px] text-slate-400">{selectedTool.description}</p>
                  <textarea
                    value={toolArgsJson}
                    onChange={(e) => setToolArgsJson(e.target.value)}
                    rows={3}
                    placeholder='{"dirPath": "~"}'
                    className="w-full rounded-lg border border-slate-700 bg-slate-950 p-2 font-mono text-[11px] text-sky-200"
                  />
                  <button
                    type="button"
                    disabled={toolBusy}
                    onClick={runDirectTool}
                    className="w-full inline-flex items-center justify-center gap-1.5 rounded-lg bg-sky-500 hover:bg-sky-400 disabled:opacity-50 py-1.5 text-xs font-semibold text-slate-950 transition"
                  >
                    <Play className="w-3.5 h-3.5" />
                    {toolBusy ? 'Executing…' : `Run ${selectedTool.name}`}
                  </button>
                  {toolOutput && (
                    <pre className="max-h-48 overflow-auto rounded-lg border border-slate-800 bg-black/70 p-2 font-mono text-[11px] text-emerald-300 whitespace-pre-wrap">
                      {toolOutput}
                    </pre>
                  )}
                </>
              )}
            </div>
          </>
        )}

        {activeTab === 'explorer' && (
          <div className="space-y-2.5">
            <div className="text-[11px] text-slate-400 leading-snug">
              Browse &amp; edit <strong className="text-slate-200">anywhere on disk</strong> — no project workspace lock required.
            </div>
            <div className="flex gap-1">
              <input
                value={currentDir}
                onChange={(e) => setCurrentDir(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && loadDirectory(currentDir)}
                className="flex-1 rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 font-mono text-[11px] text-slate-200"
                placeholder="~"
              />
              <button
                type="button"
                onClick={() => loadDirectory(currentDir)}
                className="rounded-lg bg-slate-800 hover:bg-slate-700 px-2.5 text-xs text-sky-300 border border-slate-700"
              >
                Go
              </button>
            </div>
            <div className="flex flex-wrap gap-1">
              {['~', '~/Desktop', '~/Documents', '~/Downloads'].map((p) => (
                <button
                  key={p}
                  type="button"
                  onClick={() => loadDirectory(p)}
                  className="rounded-md bg-slate-800/80 hover:bg-slate-700 px-2 py-0.5 font-mono text-[10px] text-slate-300"
                >
                  {p}
                </button>
              ))}
            </div>
            {fsStatus && <div className="text-[10px] font-mono text-slate-400">{fsStatus}</div>}

            {openFile ? (
              <div className="rounded-xl border border-slate-700/80 bg-[#060a13] overflow-hidden space-y-1">
                <div className="flex items-center justify-between gap-2 border-b border-slate-800 px-2.5 py-1.5 bg-slate-900/90">
                  <span className="font-mono text-[10px] text-sky-300 truncate">{openFile.filePath}</span>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => onCallTool('nimbus-os-control', 'os_reveal_file', { targetPath: openFile.filePath })}
                      title="Reveal in Finder / Explorer"
                      className="p-1 rounded hover:bg-slate-800 text-slate-400 hover:text-white"
                    >
                      <ExternalLink className="w-3 h-3" />
                    </button>
                    <button
                      type="button"
                      onClick={saveOpenFile}
                      className="inline-flex items-center gap-1 rounded bg-sky-500 hover:bg-sky-400 px-2 py-0.5 text-[10px] font-semibold text-slate-950"
                    >
                      <Save className="w-3 h-3" /> Save
                    </button>
                    <button
                      type="button"
                      onClick={() => setOpenFile(null)}
                      className="rounded bg-slate-800 px-1.5 py-0.5 text-[10px] text-slate-300 hover:text-white"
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
                  className="w-full bg-transparent p-2.5 font-mono text-[11px] leading-relaxed text-slate-200 focus:outline-none"
                />
              </div>
            ) : (
              <div className="space-y-1 max-h-[540px] overflow-y-auto pr-1">
                {dirItems.map((item) => (
                  <button
                    key={item.path}
                    type="button"
                    onClick={() => (item.type === 'directory' ? loadDirectory(item.path) : openFileItem(item.path))}
                    className="w-full flex items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-left text-xs hover:bg-slate-800/70 transition"
                  >
                    <span className="flex items-center gap-2 min-w-0">
                      {item.type === 'directory' ? (
                        <Folder className="w-3.5 h-3.5 text-sky-400 shrink-0" />
                      ) : (
                        <FileCode2 className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                      )}
                      <span className="truncate text-slate-200">{item.name}</span>
                    </span>
                    {item.type === 'file' && (
                      <span className="text-[10px] font-mono text-slate-500 shrink-0">
                        {item.size > 1024 ? `${(item.size / 1024).toFixed(1)}K` : `${item.size}B`}
                      </span>
                    )}
                  </button>
                ))}
              </div>
            )}
          </div>
        )}

        {activeTab === 'brain' && (
          <div className="space-y-3">
            <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-3 space-y-2">
              <div className="text-xs font-semibold text-white">
                {project.emoji} {project.name} — Custom Instructions
              </div>
              <p className="text-[11px] text-slate-400">
                Works like Claude Projects: every thread in this project shares these instructions &amp; knowledge notes without needing a locked folder path.
              </p>
              <textarea
                value={instructionsDraft}
                onChange={(e) => setInstructionsDraft(e.target.value)}
                rows={4}
                className="w-full rounded-lg border border-slate-700 bg-slate-950 p-2 text-xs text-slate-200"
              />
              <button
                type="button"
                onClick={() => onUpdateProject({ instructions: instructionsDraft })}
                className="rounded-lg bg-sky-500 hover:bg-sky-400 px-3 py-1 text-xs font-semibold text-slate-950"
              >
                Save Instructions
              </button>
            </div>

            {/* Knowledge Notes */}
            <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-3 space-y-2">
              <div className="text-xs font-semibold text-white">Project Knowledge Notes</div>
              {(project.knowledgeNotes || []).map((n) => (
                <div key={n.id} className="rounded-lg border border-slate-800 bg-[#080d18] p-2 text-xs space-y-1">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-sky-300">{n.title}</span>
                    <button
                      type="button"
                      onClick={() =>
                        onUpdateProject({
                          knowledgeNotes: project.knowledgeNotes.filter((x) => x.id !== n.id),
                        })
                      }
                      className="text-slate-500 hover:text-rose-400"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  </div>
                  <p className="text-[11px] text-slate-400">{n.content}</p>
                </div>
              ))}
              <input
                value={noteTitle}
                onChange={(e) => setNoteTitle(e.target.value)}
                placeholder="Note title (e.g. Deploy Checklist)"
                className="w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-slate-200"
              />
              <textarea
                value={noteContent}
                onChange={(e) => setNoteContent(e.target.value)}
                rows={2}
                placeholder="Knowledge content shared across all threads in this project…"
                className="w-full rounded-lg border border-slate-700 bg-slate-950 p-2 text-xs text-slate-200"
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
                className="rounded-lg bg-slate-800 hover:bg-slate-700 px-3 py-1 text-xs text-sky-300 border border-slate-700"
              >
                + Add Knowledge Note
              </button>
            </div>

            {/* Optional Pinned Paths */}
            <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-3 space-y-2">
              <div className="text-xs font-semibold text-white">Optional Reference Paths (0 Required)</div>
              <div className="flex gap-1.5">
                <input
                  value={pinPathDraft}
                  onChange={(e) => setPinPathDraft(e.target.value)}
                  placeholder="Optional path, e.g. ~/Projects/app"
                  className="flex-1 rounded-lg border border-slate-700 bg-slate-950 px-2 py-1 font-mono text-[11px] text-slate-200"
                />
                <button
                  type="button"
                  onClick={() => {
                    if (!pinPathDraft.trim()) return;
                    onUpdateProject({
                      pinnedPaths: [...(project.pinnedPaths || []), pinPathDraft.trim()],
                    });
                    setPinPathDraft('');
                  }}
                  className="rounded-lg bg-slate-800 hover:bg-slate-700 px-2.5 text-xs text-sky-300"
                >
                  Pin
                </button>
              </div>
              {(project.pinnedPaths || []).map((p) => (
                <div key={p} className="flex items-center justify-between text-[11px] font-mono text-slate-300 bg-slate-950 px-2 py-1 rounded">
                  <span className="truncate">{p}</span>
                  <button
                    type="button"
                    onClick={() =>
                      onUpdateProject({ pinnedPaths: project.pinnedPaths.filter((x) => x !== p) })
                    }
                    className="text-slate-500 hover:text-rose-400"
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
  );
};
