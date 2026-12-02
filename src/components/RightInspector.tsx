import React, { useEffect, useState } from 'react';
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

export type InspectorTab = 'mcp' | 'explorer' | 'agents' | 'brain';

interface Props {
  activeTab: InspectorTab;
  onTabChange: (tab: InspectorTab) => void;
  onClose: () => void;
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
  onClose,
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
  const [selectedTool, setSelectedTool] = useState<McpToolInfo | null>(null);
  const [toolArgsJson, setToolArgsJson] = useState('{}');
  const [toolOutput, setToolOutput] = useState<string | null>(null);
  const [toolBusy, setToolBusy] = useState(false);

  const [currentDir, setCurrentDir] = useState('~');
  const [dirItems, setDirItems] = useState<{ name: string; path: string; type: string; size: number }[]>([]);
  const [openFile, setOpenFile] = useState<{ filePath: string; content: string; dirty: boolean } | null>(null);
  const [fsStatus, setFsStatus] = useState('');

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
        setFsStatus(res?.text || 'Unable to list directory');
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
    <aside className="w-[370px] shrink-0 border-l border-white/[0.08] bg-[#09090b] flex flex-col h-full">
      {/* Drawer Header */}
      <div className="flex items-center justify-between border-b border-white/[0.08] px-3 py-2">
        <div className="flex items-center gap-1">
          {[
            { id: 'mcp', label: `MCP (${mcp.totalTools})` },
            { id: 'explorer', label: 'Files' },
            { id: 'agents', label: 'Agents' },
            { id: 'brain', label: 'Project' },
          ].map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => onTabChange(t.id as InspectorTab)}
              className={`rounded-lg px-2.5 py-1 text-xs font-medium transition ${
                activeTab === t.id
                  ? 'bg-white text-black'
                  : 'text-zinc-400 hover:text-white hover:bg-white/[0.06]'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
        <button
          type="button"
          onClick={onClose}
          title="Close drawer"
          className="p-1.5 rounded-lg text-zinc-500 hover:text-white hover:bg-white/[0.06] transition"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>

      <div className="flex-1 overflow-y-auto p-3.5 space-y-3.5">
        {activeTab === 'mcp' && (
          <>
            {/* Antigravity Pro Sync */}
            <div className="rounded-2xl border border-white/[0.09] bg-[#111113] p-3.5 space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-white">Antigravity Pro MCP</span>
                {antigravity?.mcpRegistered && (
                  <span className="inline-flex items-center gap-1 text-[11px] text-emerald-400">
                    <Check className="w-3 h-3" /> Synced
                  </span>
                )}
              </div>
              <p className="text-[11.5px] text-zinc-400 leading-relaxed">
                Expose all 24 macOS &amp; Windows OS control tools directly inside your Antigravity Pro account.
              </p>
              <div className="flex flex-wrap gap-1.5">
                <button
                  type="button"
                  onClick={onRegisterAntigravity}
                  className="inline-flex items-center gap-1.5 rounded-full bg-white hover:bg-zinc-200 px-3 py-1.5 text-[11px] font-semibold text-black transition"
                >
                  <Plug className="w-3 h-3" />
                  {antigravity?.mcpRegistered ? 'Re-sync Pro MCP' : 'Connect to Pro'}
                </button>
                <button
                  type="button"
                  onClick={() => onImportMcp('antigravity')}
                  className="inline-flex items-center gap-1 rounded-full border border-white/[0.1] bg-white/[0.03] hover:bg-white/[0.08] px-2.5 py-1.5 text-[11px] text-zinc-300 transition"
                >
                  <Download className="w-3 h-3" /> Import AGY
                </button>
                <button
                  type="button"
                  onClick={() => onImportMcp('claude')}
                  className="inline-flex items-center gap-1 rounded-full border border-white/[0.1] bg-white/[0.03] hover:bg-white/[0.08] px-2.5 py-1.5 text-[11px] text-zinc-300 transition"
                >
                  <Download className="w-3 h-3" /> Import Claude
                </button>
              </div>
            </div>

            <div className="flex items-center justify-between">
              <span className="text-[11px] font-medium uppercase tracking-wider text-zinc-500">
                Servers ({mcp.servers.length})
              </span>
              <button
                type="button"
                onClick={onOpenAddMcp}
                className="inline-flex items-center gap-1 rounded-full border border-white/[0.1] hover:bg-white/[0.07] px-2.5 py-1 text-[11px] text-zinc-200 transition"
              >
                <Plus className="w-3 h-3" /> Add Server
              </button>
            </div>

            <div className="space-y-2">
              {mcp.servers.map((srv) => (
                <div key={srv.id} className="rounded-xl border border-white/[0.08] bg-[#111113] p-3 space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <span
                        className={`h-2 w-2 rounded-full shrink-0 ${
                          srv.status === 'connected'
                            ? 'bg-emerald-400'
                            : srv.status === 'connecting'
                              ? 'bg-zinc-400 animate-pulse'
                              : srv.status === 'error'
                                ? 'bg-rose-400'
                                : 'bg-zinc-600'
                        }`}
                      />
                      <span className="text-xs font-medium text-white truncate">{srv.name}</span>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => onReconnectServer(srv.id)}
                        className="p-1 rounded hover:bg-white/[0.07] text-zinc-500 hover:text-white"
                      >
                        <RefreshCw className="w-3 h-3" />
                      </button>
                      {!srv.builtin && (
                        <button
                          type="button"
                          onClick={() => onRemoveServer(srv.id)}
                          className="p-1 rounded hover:bg-white/[0.07] text-zinc-500 hover:text-rose-400"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      )}
                      <input
                        type="checkbox"
                        checked={srv.enabled}
                        onChange={(e) => onToggleServer(srv.id, e.target.checked)}
                        className="accent-white cursor-pointer"
                      />
                    </div>
                  </div>
                  <div className="flex items-center justify-between text-[11px] text-zinc-500">
                    <span className="font-mono uppercase">{srv.transport}</span>
                    <span>
                      {srv.status} · {srv.toolCount} tools
                    </span>
                  </div>
                  {srv.error && <div className="text-[11px] text-rose-400 font-mono break-all">{srv.error}</div>}
                </div>
              ))}
            </div>

            {/* Direct MCP Tool Runner */}
            <div className="rounded-2xl border border-white/[0.08] bg-[#111113] p-3.5 space-y-2.5">
              <div className="text-[11px] font-medium uppercase tracking-wider text-zinc-500">
                Tool Console ({allTools.length})
              </div>
              <select
                value={selectedTool?.fullName || ''}
                onChange={(e) => {
                  const found = allTools.find((t) => t.fullName === e.target.value) || null;
                  setSelectedTool(found);
                  setToolArgsJson('{}');
                  setToolOutput(null);
                }}
                className="w-full rounded-xl border border-white/[0.1] bg-black px-3 py-2 text-xs text-zinc-200 focus:outline-none"
              >
                <option value="">Choose an MCP tool…</option>
                {allTools.map((t) => (
                  <option key={t.fullName} value={t.fullName}>
                    {t.name} ({t.risk})
                  </option>
                ))}
              </select>

              {selectedTool && (
                <>
                  <p className="text-[11px] text-zinc-400 leading-relaxed">{selectedTool.description}</p>
                  <textarea
                    value={toolArgsJson}
                    onChange={(e) => setToolArgsJson(e.target.value)}
                    rows={3}
                    className="w-full rounded-xl border border-white/[0.1] bg-black p-2.5 font-mono text-[11px] text-zinc-200 focus:outline-none"
                  />
                  <button
                    type="button"
                    disabled={toolBusy}
                    onClick={runDirectTool}
                    className="w-full inline-flex items-center justify-center gap-1.5 rounded-full bg-white hover:bg-zinc-200 disabled:opacity-40 py-2 text-xs font-semibold text-black transition"
                  >
                    <Play className="w-3 h-3" />
                    {toolBusy ? 'Running…' : `Run ${selectedTool.name}`}
                  </button>
                  {toolOutput && (
                    <pre className="max-h-48 overflow-auto rounded-xl border border-white/[0.08] bg-black p-2.5 font-mono text-[11px] text-zinc-300 whitespace-pre-wrap">
                      {toolOutput}
                    </pre>
                  )}
                </>
              )}
            </div>
          </>
        )}

        {activeTab === 'explorer' && (
          <div className="space-y-3">
            <div className="text-[11.5px] text-zinc-400">
              Browse &amp; edit anywhere on disk — no locked workspace path.
            </div>
            <div className="flex gap-1.5">
              <input
                value={currentDir}
                onChange={(e) => setCurrentDir(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && loadDirectory(currentDir)}
                className="flex-1 rounded-xl border border-white/[0.1] bg-black px-3 py-1.5 font-mono text-[11px] text-zinc-200 focus:outline-none"
              />
              <button
                type="button"
                onClick={() => loadDirectory(currentDir)}
                className="rounded-xl bg-white hover:bg-zinc-200 px-3 text-xs font-semibold text-black"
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
                  className="rounded-full border border-white/[0.08] bg-white/[0.03] hover:bg-white/[0.08] px-2.5 py-0.5 font-mono text-[10px] text-zinc-300"
                >
                  {p}
                </button>
              ))}
            </div>
            {fsStatus && <div className="text-[10px] font-mono text-zinc-500">{fsStatus}</div>}

            {openFile ? (
              <div className="rounded-2xl border border-white/[0.1] bg-black overflow-hidden">
                <div className="flex items-center justify-between gap-2 border-b border-white/[0.08] px-3 py-2 bg-[#111113]">
                  <span className="font-mono text-[10.5px] text-zinc-300 truncate">{openFile.filePath}</span>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => onCallTool('nimbus-os-control', 'os_reveal_file', { targetPath: openFile.filePath })}
                      className="p-1 rounded hover:bg-white/[0.08] text-zinc-400 hover:text-white"
                    >
                      <ExternalLink className="w-3 h-3" />
                    </button>
                    <button
                      type="button"
                      onClick={saveOpenFile}
                      className="inline-flex items-center gap-1 rounded-full bg-white px-2.5 py-0.5 text-[10px] font-semibold text-black"
                    >
                      <Save className="w-3 h-3" /> Save
                    </button>
                    <button
                      type="button"
                      onClick={() => setOpenFile(null)}
                      className="rounded-full border border-white/[0.1] px-2 py-0.5 text-[10px] text-zinc-300"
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
                  className="w-full bg-transparent p-3 font-mono text-[11px] leading-relaxed text-zinc-200 focus:outline-none"
                />
              </div>
            ) : (
              <div className="space-y-0.5">
                {dirItems.map((item) => (
                  <button
                    key={item.path}
                    type="button"
                    onClick={() => (item.type === 'directory' ? loadDirectory(item.path) : openFileItem(item.path))}
                    className="w-full flex items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs hover:bg-white/[0.06] transition"
                  >
                    <span className="flex items-center gap-2 min-w-0">
                      {item.type === 'directory' ? (
                        <Folder className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
                      ) : (
                        <FileCode2 className="w-3.5 h-3.5 text-zinc-500 shrink-0" />
                      )}
                      <span className="truncate text-zinc-200">{item.name}</span>
                    </span>
                    {item.type === 'file' && (
                      <span className="text-[10px] font-mono text-zinc-500 shrink-0">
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
          <div className="space-y-3">
            <div className="rounded-2xl border border-white/[0.09] bg-[#111113] p-3.5 flex items-center gap-3">
              <CloudMascotAvatar mood={mascotState.mood} size={58} className="shrink-0" />
              <div className="min-w-0">
                <div className="text-xs font-semibold text-white">Nimbus Live Status</div>
                <div className="text-xs text-zinc-400 truncate mt-0.5">{mascotState.statusText}</div>
              </div>
            </div>

            <div className="space-y-2">
              {agents.map((ag) => {
                const isActive = mascotState.activeAgent?.id === ag.id && mascotState.mood !== 'idle';
                return (
                  <div
                    key={ag.id}
                    className={`rounded-xl border p-3 transition ${
                      isActive ? 'border-white/40 bg-white/[0.07]' : 'border-white/[0.07] bg-[#111113]'
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <div>
                        <div className="text-xs font-semibold text-white">{ag.name}</div>
                        <div className="text-[11px] text-zinc-500">{ag.role}</div>
                      </div>
                      <span
                        className={`text-[10px] font-mono px-2 py-0.5 rounded-full ${
                          isActive ? 'bg-white text-black font-semibold' : 'bg-white/[0.06] text-zinc-400'
                        }`}
                      >
                        {isActive ? 'ACTIVE' : 'STANDBY'}
                      </span>
                    </div>
                    <p className="mt-1.5 text-[11px] text-zinc-400 leading-relaxed">{ag.description}</p>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {activeTab === 'brain' && (
          <div className="space-y-3.5">
            <div className="rounded-2xl border border-white/[0.08] bg-[#111113] p-3.5 space-y-2.5">
              <div className="text-xs font-semibold text-white">{project.name} — Instructions</div>
              <textarea
                value={instructionsDraft}
                onChange={(e) => setInstructionsDraft(e.target.value)}
                rows={4}
                className="w-full rounded-xl border border-white/[0.1] bg-black p-2.5 text-xs text-zinc-200 focus:outline-none"
              />
              <button
                type="button"
                onClick={() => onUpdateProject({ instructions: instructionsDraft })}
                className="rounded-full bg-white hover:bg-zinc-200 px-3.5 py-1.5 text-xs font-semibold text-black"
              >
                Save Instructions
              </button>
            </div>

            <div className="rounded-2xl border border-white/[0.08] bg-[#111113] p-3.5 space-y-2.5">
              <div className="text-xs font-semibold text-white">Knowledge Notes</div>
              {(project.knowledgeNotes || []).map((n) => (
                <div key={n.id} className="rounded-xl border border-white/[0.07] bg-black p-2.5 text-xs space-y-1">
                  <div className="flex items-center justify-between">
                    <span className="font-medium text-white">{n.title}</span>
                    <button
                      type="button"
                      onClick={() =>
                        onUpdateProject({
                          knowledgeNotes: project.knowledgeNotes.filter((x) => x.id !== n.id),
                        })
                      }
                      className="text-zinc-500 hover:text-rose-400"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  </div>
                  <p className="text-[11px] text-zinc-400">{n.content}</p>
                </div>
              ))}
              <input
                value={noteTitle}
                onChange={(e) => setNoteTitle(e.target.value)}
                placeholder="Note title"
                className="w-full rounded-xl border border-white/[0.1] bg-black px-3 py-1.5 text-xs text-zinc-200 focus:outline-none"
              />
              <textarea
                value={noteContent}
                onChange={(e) => setNoteContent(e.target.value)}
                rows={2}
                placeholder="Shared project context…"
                className="w-full rounded-xl border border-white/[0.1] bg-black p-2.5 text-xs text-zinc-200 focus:outline-none"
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
                className="rounded-full border border-white/[0.12] hover:bg-white/[0.07] px-3 py-1 text-xs text-zinc-200"
              >
                + Add Note
              </button>
            </div>

            <div className="rounded-2xl border border-white/[0.08] bg-[#111113] p-3.5 space-y-2">
              <div className="text-xs font-semibold text-white">Optional Pinned Paths</div>
              <div className="flex gap-1.5">
                <input
                  value={pinPathDraft}
                  onChange={(e) => setPinPathDraft(e.target.value)}
                  placeholder="Optional path, e.g. ~/Projects"
                  className="flex-1 rounded-xl border border-white/[0.1] bg-black px-2.5 py-1.5 font-mono text-[11px] text-zinc-200 focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => {
                    if (!pinPathDraft.trim()) return;
                    onUpdateProject({ pinnedPaths: [...(project.pinnedPaths || []), pinPathDraft.trim()] });
                    setPinPathDraft('');
                  }}
                  className="rounded-xl border border-white/[0.12] hover:bg-white/[0.08] px-3 text-xs text-zinc-200"
                >
                  Pin
                </button>
              </div>
              {(project.pinnedPaths || []).map((p) => (
                <div key={p} className="flex items-center justify-between text-[11px] font-mono text-zinc-300 bg-black px-2.5 py-1.5 rounded-lg">
                  <span className="truncate">{p}</span>
                  <button
                    type="button"
                    onClick={() => onUpdateProject({ pinnedPaths: project.pinnedPaths.filter((x) => x !== p) })}
                    className="text-zinc-500 hover:text-rose-400"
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
