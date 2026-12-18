import { copyText } from '../lib/copyText';
import { MadeByBotsShelf } from './MadeByBotsShelf';
import React, { useEffect, useRef, useState } from 'react';
import {
  X,
  Trash2,
  FileCode2,
  Folder,
  Save,
  ExternalLink,
  Clock,
  ChevronRight,
  Sparkles,
  Users,
  Shield,
  Radio,
  Activity,
  StickyNote,
  Pin,
  Plus,
  ArrowRight,
} from 'lucide-react';
import { Skeleton } from './Skeleton';
import { InspectorMcpView } from './InspectorMcpView';
import type {
  AgentProfile,
  AntigravityStatus,
  BotSkill,
  CliAgentInfo,
  GatewayInfo,
  MascotState,
  McpSnapshot,
  Project,
  Routine,
  Thread,
  Handoff,
  LeadJob,
} from '../types';
import { CloudMascotAvatar } from './CloudMascotAvatar';
import { useMascotLook } from '../mascot/looks';
import { RoutineRow, RoutineDetailDialog } from './RoutineCard';
import { SchedulePicker } from './SchedulePicker';
import type { Schedule } from '../../shared/schedule.ts';
import { SkillsPanel } from './SkillsPanel';
import { ApprovalGateToggle } from './ApprovalGateToggle';
import { PermissionsPanel } from './PermissionsPanel';
import { BackgroundRunnerToggle } from './BackgroundRunnerToggle';
import { TeamworkPanel, BotActivityPanel } from './TeamworkPanel';
import { MemoryPanel } from './MemoryPanel';
import { WorkPanel } from './WorkPanel';
import type { PrWatch } from '../../shared/pr-watch.ts';
import { controlClass } from './settings/ui';

export type InspectorTab = 'mcp' | 'explorer' | 'agents' | 'brain' | 'work';

type VisibleTab = Exclude<InspectorTab, 'brain'>;
type BotRowId = 'skills' | 'teamwork' | 'memory' | 'activity' | 'routines' | 'safety' | 'gateway';
type FilesRowId = 'notes' | 'pinned';
type SettingsSectionId =
  | 'account'
  | 'bots'
  | 'mcp'
  | 'routines'
  | 'appearance'
  | 'permissions'
  | 'phone'
  | 'mascot';

const VISIBLE_TABS: { id: VisibleTab; label: string }[] = [
  { id: 'mcp', label: 'Apps' },
  { id: 'agents', label: 'Bot' },
  { id: 'work', label: 'Work' },
  { id: 'explorer', label: 'Files' },
];

interface Props {
  activeTab: InspectorTab;
  onTabChange: (tab: InspectorTab) => void;
  onClose: () => void;
  agents: AgentProfile[];
  cliAgents: CliAgentInfo[];
  gateway: GatewayInfo | null;
  routines: Routine[];
  prWatches: PrWatch[];
  workThreads: Thread[];
  workJobs: LeadJob[];
  workHandoffs: Handoff[];
  onOpenWorkChat: (threadId: string, messageId?: string) => void;
  onWatchPullRequest: (url: string, readiness: boolean) => Promise<string>;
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
  /** Optional shortcut to open the full Connect Apps directory in Settings. */
  onOpenConnectorsDirectory?: () => void;
  /** Optional deep-link target for the Bot tab (auto-expands matching row). */
  panelTarget?: 'skills' | 'routines' | null;
  /** Optional callback to open a specific Settings section. */
  onOpenSettings?: (section?: SettingsSectionId) => void;
  onTeachTask?: () => void;
  onEditSkill?: (skill: BotSkill) => void;
  skillsVersion?: number;
}

export const RightInspector: React.FC<Props> = ({
  activeTab,
  onTabChange,
  onClose,
  gateway,
  routines,
  prWatches,
  workThreads,
  workJobs,
  workHandoffs,
  onOpenWorkChat,
  onWatchPullRequest,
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
  onOpenConnectorsDirectory,
  panelTarget,
  onOpenSettings,
  onTeachTask,
  onEditSkill,
  skillsVersion = 0,
}) => {
  const isMac = (platform || window.nimbus?.platform || '') === 'darwin';
  const projectLook = useMascotLook(project?.id);
  const tabRefs = useRef<Record<VisibleTab, HTMLButtonElement | null>>({
    mcp: null,
    agents: null,
    explorer: null,
    work: null,
  });

  const visibleTab: VisibleTab = activeTab === 'brain' ? 'explorer' : activeTab;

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
    tabRefs.current[visibleTab]?.scrollIntoView({ behavior: 'smooth', inline: 'nearest', block: 'nearest' });
  }, [visibleTab]);

  // Bot tab accordion state & lightweight summaries
  const [openBotRow, setOpenBotRow] = useState<BotRowId | null>(() =>
    panelTarget === 'skills' || panelTarget === 'routines' ? panelTarget : null
  );
  const [showNewRoutine, setShowNewRoutine] = useState(false);
  const [routineEditing, setRoutineEditing] = useState(false);
  const [openRoutineId, setOpenRoutineId] = useState<string | null>(null);
  const [deletingRoutine, setDeletingRoutine] = useState<Routine | null>(null);
  const [routineError, setRoutineError] = useState('');
  const [skillCount, setSkillCount] = useState<number | null>(null);
  const [handoffEnabled, setHandoffEnabled] = useState<boolean | null>(null);
  const [safetySummary, setSafetySummary] = useState<string>('Permissions');

  useEffect(() => {
    if (panelTarget === 'skills' || panelTarget === 'routines') {
      setOpenBotRow(panelTarget);
    }
  }, [panelTarget]);

  useEffect(() => {
    if (activeTab !== 'agents') return;
    setSkillCount(window.nimbus?.listSkills ? null : 0);
    let live = true;
    window.nimbus
      ?.listSkills?.()
      .then((list) => {
        if (live) setSkillCount(Array.isArray(list) ? list.length : 0);
      })
      .catch(() => { if (live) setSkillCount(0); });
    window.nimbus
      ?.getHandoffSettings?.()
      .then((s) => {
        if (live && s && typeof s.enabled === 'boolean') setHandoffEnabled(s.enabled);
      })
      .catch(() => {});
    window.nimbus
      ?.getDevicePermissions?.()
      .then((p) => {
        if (!live || !p) return;
        const values = Object.values(p.modes || {});
        if (values.length === 0) setSafetySummary('Permissions');
        else if (values.every((m) => m === 'always')) setSafetySummary('Auto');
        else if (values.every((m) => m === 'never') || (values.some((m) => m === 'never') && !values.some((m) => m === 'always'))) {
          setSafetySummary('Strict');
        } else {
          setSafetySummary('Ask');
        }
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [activeTab, openBotRow]);

  // Files tab state
  const [currentDir, setCurrentDir] = useState('~');
  const [dirItems, setDirItems] = useState<{ name: string; path: string; type: string; size: number }[]>([]);
  const [openFile, setOpenFile] = useState<{ filePath: string; content: string; dirty: boolean; loadedLines: number; totalLines: number } | null>(null);
  const fileRequest = useRef(0);
  const [filePaging, setFilePaging] = useState(false);
  const [fsStatus, setFsStatus] = useState('');
  const [fsLoading, setFsLoading] = useState(false);
  const [openFilesRow, setOpenFilesRow] = useState<FilesRowId | null>(() => (activeTab === 'brain' ? 'notes' : null));
  const notesRowRef = useRef<HTMLDivElement>(null);

  const [noteTitle, setNoteTitle] = useState('');
  const [noteContent, setNoteContent] = useState('');
  const [pinPathDraft, setPinPathDraft] = useState('');
  const [rtnName, setRtnName] = useState('');
  const [rtnPrompt, setRtnPrompt] = useState('');
  const [rtnSchedule, setRtnSchedule] = useState<Schedule | null>(null);
  const rtnNameInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setNoteTitle('');
    setNoteContent('');
    setPinPathDraft('');
    setRtnName('');
    setRtnPrompt('');
    setRtnSchedule(null);
  }, [project.id]);

  useEffect(() => {
    if (activeTab === 'brain') {
      setOpenFilesRow('notes');
      requestAnimationFrame(() => {
        notesRowRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      });
    }
  }, [activeTab]);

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
    if ((activeTab === 'explorer' || activeTab === 'brain') && dirItems.length === 0) {
      loadDirectory('~');
    }
  }, [activeTab]);

  const openFileItem = async (filePath: string) => {
    if (openFile?.dirty && !window.confirm('Discard unsaved changes and open another file?')) return;
    const request = ++fileRequest.current;
    setFilePaging(true); setFsStatus('Opening…');
    try {
      const res = await onCallTool('nimbus-os-control', 'os_fs_read', { filePath, startLine: 1, endLine: 400 });
      if (request !== fileRequest.current) return;
      if (res?.parsed?.content !== undefined) {
        setOpenFile({ filePath: res.parsed.filePath, content: res.parsed.content, dirty: false, loadedLines: res.parsed.range?.[1] ?? Math.min(400, res.parsed.totalLines), totalLines: res.parsed.totalLines });
        setFsStatus('');
      } else setFsStatus(res?.text || 'Could not read this file.');
    } catch { if (request === fileRequest.current) setFsStatus('Could not read this file. Try again.'); }
    finally { if (request === fileRequest.current) setFilePaging(false); }
  };
  const loadMoreFile = async () => {
    if (!openFile || filePaging) return;
    const file = openFile; const request = fileRequest.current;
    setFilePaging(true); setFsStatus('');
    try {
      const res = await onCallTool('nimbus-os-control', 'os_fs_read', { filePath: file.filePath, startLine: file.loadedLines + 1, endLine: file.loadedLines + 400 });
      if (request !== fileRequest.current) return;
      const page = res?.parsed;
      if (typeof page?.content !== 'string' || !page.range || page.range[1] <= file.loadedLines) throw new Error();
      setOpenFile(cur => cur?.filePath === file.filePath ? { ...cur, content: cur.content + '\n' + page.content, loadedLines: page.range[1], totalLines: page.totalLines } : cur);
    } catch { if (request === fileRequest.current) setFsStatus('Could not load more lines. Try again.'); }
    finally { if (request === fileRequest.current) setFilePaging(false); }
  };

  const saveOpenFile = async () => {
    if (!openFile || openFile.loadedLines < openFile.totalLines || filePaging) return;
    setFsStatus('Saving…');
    const res = await onCallTool('nimbus-os-control', 'os_fs_write', {
      filePath: openFile.filePath,
      content: openFile.content,
    });
    if (res?.denied) setFsStatus('Blocked by Smart Guard');
    else if (!res?.isError) {
      setOpenFile(cur => cur?.filePath === openFile.filePath && cur.content === openFile.content ? { ...cur, dirty: false } : cur);
      setFsStatus('Saved');
    } else setFsStatus(res?.text || 'Save error');
  };

  const handleTabKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>, idx: number) => {
    let nextIdx: number | null = null;
    if (e.key === 'ArrowRight') nextIdx = (idx + 1) % VISIBLE_TABS.length;
    else if (e.key === 'ArrowLeft') nextIdx = (idx - 1 + VISIBLE_TABS.length) % VISIBLE_TABS.length;
    else if (e.key === 'Home') nextIdx = 0;
    else if (e.key === 'End') nextIdx = VISIBLE_TABS.length - 1;
    if (nextIdx === null) return;
    e.preventDefault();
    const target = VISIBLE_TABS[nextIdx];
    onTabChange(target.id);
    tabRefs.current[target.id]?.focus();
  };

  const toggleBotRow = (id: BotRowId) => {
    setOpenBotRow((prev) => (prev === id ? null : id));
  };

  const toggleFilesRow = (id: FilesRowId) => {
    setOpenFilesRow((prev) => (prev === id ? null : id));
  };

  const skillsSummary = skillCount === null ? 'Loading…' : skillCount > 0 ? String(skillCount) : 'None';
  const teamworkSummary = handoffEnabled === null ? 'Team' : handoffEnabled ? 'On' : 'Off';
  const routinesSummary = String(routines.length);
  const gatewaySummary = gateway?.baseUrl ? 'On' : 'Off';
  const notesCount = project.knowledgeNotes?.length || 0;
  const pinnedCount = project.pinnedPaths?.length || 0;

  return (
    <>
      <div
        aria-hidden
        onClick={onClose}
        className="fixed inset-0 z-30 bg-fg/20 backdrop-blur-[1px] min-[900px]:hidden"
      />
      <aside
        style={{ width }}
        className="relative shrink-0 border-l border-hairline bg-surface flex flex-col h-full min-h-0 overflow-hidden max-[899px]:fixed max-[899px]:inset-y-0 max-[899px]:right-0 max-[899px]:z-40 max-[899px]:max-w-[92vw] max-[899px]:shadow-2xl"
      >
        {onWidthChange && (
          <div
            role="separator"
            aria-orientation="vertical"
            aria-label="Resize inspector panel"
            title="Drag to resize panel"
            onPointerDown={startResize}
            className="hidden min-[900px]:block absolute left-0 inset-y-0 z-20 w-1.5 cursor-col-resize hover:bg-accent/40 active:bg-accent/60 transition"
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

        {/* One soft segmented bar: Apps · Bot · Work · Files */}
        <div className="relative z-10 shrink-0 bg-surface px-3 pb-3">
          <div className="min-w-0">
            <div className="flex w-full items-center gap-0.5 rounded-full bg-subtle p-0.5" role="tablist" aria-label="Inspector sections">
              {VISIBLE_TABS.map((t, idx) => {
                const isSelected = visibleTab === t.id;
                return (
                  <button
                    key={t.id}
                    ref={(el) => {
                      tabRefs.current[t.id] = el;
                    }}
                    type="button"
                    role="tab"
                    tabIndex={isSelected ? 0 : -1}
                    aria-selected={isSelected}
                    onClick={() => onTabChange(t.id)}
                    onKeyDown={(e) => handleTabKeyDown(e, idx)}
                    className={`min-w-0 flex-1 whitespace-nowrap rounded-full px-2 py-1.5 text-[12.5px] font-medium transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent cursor-pointer ${
                      isSelected
                        ? 'bg-surface text-fg shadow-[0_1px_2px_rgba(0,0,0,0.08)]'
                        : 'text-fg-muted hover:text-fg'
                    }`}
                  >
                    {t.label}
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        <div className={`flex-1 min-h-0 overflow-y-auto ${activeTab === 'mcp' ? 'px-4 py-4' : 'px-4 py-3.5'}`}>
          {activeTab === 'work' && <WorkPanel routines={routines} watches={prWatches} threads={workThreads} jobs={workJobs} handoffs={workHandoffs} onOpenChat={onOpenWorkChat} onOpenConnections={onOpenConnectorsDirectory} onWatchPullRequest={onWatchPullRequest} />}
          {activeTab === 'mcp' && (
            <InspectorMcpView
              mcp={mcp}
              antigravity={antigravity}
              project={project}
              activeModelTier={activeModelTier}
              mcpBusyId={mcpBusyId}
              onSelectAntigravityTier={onSelectAntigravityTier}
              onOpenAddMcp={onOpenAddMcp}
              onRegisterAntigravity={onRegisterAntigravity}
              onImportMcp={onImportMcp}
              onSetAntigravityMcp={onSetAntigravityMcp}
              onToggleServer={onToggleServer}
              onReconnectServer={onReconnectServer}
              onRemoveServer={onRemoveServer}
              onUpdateProject={onUpdateProject}
              onCallTool={onCallTool}
              onOpenConnectorsDirectory={onOpenConnectorsDirectory}
            />
          )}

          {activeTab === 'agents' && (
            <div className="flex flex-col">
              {/* Quiet bot identity header */}
              <div className="flex items-center gap-3 px-1 pb-4 pt-1">
                <CloudMascotAvatar
                  mood={mascotState.mood}
                  size={40}
                  look={projectLook}
                  accent={project?.accent}
                  className="shrink-0"
                />
                <div className="min-w-0 flex-1">
                  <div className="text-[15px] font-semibold tracking-[-0.01em] text-fg truncate">{project?.name || 'Nimbus'}</div>
                  <div className="text-xs text-fg-muted truncate">{mascotState.statusText}</div>
                </div>
              </div>

              {/* Hairline-divided accordion rows */}
              <div className="-mx-1.5 space-y-0.5">
                {/* Skills */}
                <div>
                  <button
                    type="button"
                    aria-expanded={openBotRow === 'skills'}
                    onClick={() => toggleBotRow('skills')}
                    className="w-full flex min-h-[38px] items-center justify-between gap-2 rounded-xl px-2.5 py-2 text-left transition-colors duration-150 hover:bg-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent cursor-pointer"
                  >
                    <span className="flex items-center gap-2.5 min-w-0">
                      <Sparkles className="w-4 h-4 text-fg-muted shrink-0" />
                      <span className="text-[13px] font-medium text-fg truncate">Skills</span>
                    </span>
                    <span className="flex items-center gap-1.5 shrink-0">
                      {skillCount === null ? (
                        <div className="min-w-20 text-[11.5px] text-fg-muted">
                          <Skeleton lines={1} label="Loading bot skills" />
                        </div>
                      ) : (
                        <span className="text-[11.5px] text-fg-muted">{skillsSummary}</span>
                      )}
                      <ChevronRight
                        className={`w-3.5 h-3.5 text-fg-faint transition-transform ${
                          openBotRow === 'skills' ? 'rotate-90' : ''
                        }`}
                      />
                    </span>
                  </button>
                  {openBotRow === 'skills' && (
                    <div className="px-1.5 pb-3.5 pt-1">
                      <SkillsPanel
                        activeThreadId={activeThreadId}
                        projectId={project?.id}
                        onTeachTask={onTeachTask}
                        onEditSkill={onEditSkill}
                        skillsVersion={skillsVersion}
                      />
                    </div>
                  )}
                </div>

                {/* Teamwork */}
                <div>
                  <button
                    type="button"
                    aria-expanded={openBotRow === 'teamwork'}
                    onClick={() => toggleBotRow('teamwork')}
                    className="w-full flex min-h-[38px] items-center justify-between gap-2 rounded-xl px-2.5 py-2 text-left transition-colors duration-150 hover:bg-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent cursor-pointer"
                  >
                    <span className="flex items-center gap-2.5 min-w-0">
                      <Users className="w-4 h-4 text-fg-muted shrink-0" />
                      <span className="text-[13px] font-medium text-fg truncate">Teamwork</span>
                    </span>
                    <span className="flex items-center gap-1.5 shrink-0">
                      <span className="text-[11.5px] text-fg-muted">{teamworkSummary}</span>
                      <ChevronRight
                        className={`w-3.5 h-3.5 text-fg-faint transition-transform ${
                          openBotRow === 'teamwork' ? 'rotate-90' : ''
                        }`}
                      />
                    </span>
                  </button>
                  {openBotRow === 'teamwork' && (
                    <div className="px-1.5 pb-3.5 pt-1">
                      <TeamworkPanel projectId={project?.id} botName={project?.name || 'This bot'} />
                    </div>
                  )}
                </div>

                {(['memory', 'activity'] as const).map(row => <div key={row}><button type="button" aria-expanded={openBotRow === row} onClick={() => toggleBotRow(row)} className="w-full flex min-h-[38px] items-center justify-between gap-2 rounded-xl px-2.5 py-2 text-left transition-colors duration-150 hover:bg-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent cursor-pointer"><span className="flex items-center gap-2.5 min-w-0 text-[13px] font-medium text-fg">{row === 'memory' ? <StickyNote className="w-4 h-4 text-fg-muted shrink-0" /> : <Activity className="w-4 h-4 text-fg-muted shrink-0" />}{row === 'memory' ? 'Memory' : 'Activity'}</span><ChevronRight className={`h-3.5 w-3.5 shrink-0 text-fg-faint transition-transform ${openBotRow === row ? 'rotate-90' : ''}`} /></button>{openBotRow === row && <div className="px-1.5 pb-3 pt-1">{row === 'memory' ? <MemoryPanel projectId={project.id} botName={project.name} /> : <BotActivityPanel projectId={project.id} />}</div>}</div>)}
                {/* Routines */}
                <div>
                  <button
                    type="button"
                    aria-expanded={openBotRow === 'routines'}
                    onClick={() => toggleBotRow('routines')}
                    className="w-full flex min-h-[38px] items-center justify-between gap-2 rounded-xl px-2.5 py-2 text-left transition-colors duration-150 hover:bg-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent cursor-pointer"
                  >
                    <span className="flex items-center gap-2.5 min-w-0">
                      <Clock className="w-4 h-4 text-fg-muted shrink-0" />
                      <span className="text-[13px] font-medium text-fg truncate">Routines</span>
                    </span>
                    <span className="flex items-center gap-1.5 shrink-0">
                      <span className="text-[11.5px] text-fg-muted">{routinesSummary}</span>
                      <ChevronRight
                        className={`w-3.5 h-3.5 text-fg-faint transition-transform ${
                          openBotRow === 'routines' ? 'rotate-90' : ''
                        }`}
                      />
                    </span>
                  </button>
                  {openBotRow === 'routines' && (
                    <div className="px-1.5 pb-3.5 pt-1.5 space-y-3">
                      <BackgroundRunnerToggle />
                      {routineError && <p role="alert" className="text-xs text-danger-text">{routineError}</p>}
                      {deletingRoutine && (
                        <div role="alertdialog" aria-label="Delete routine" className="space-y-3 rounded-2xl bg-raised p-4" onKeyDown={(event) => { if (event.key === 'Escape') { event.stopPropagation(); setDeletingRoutine(null); } }}>
                          <p className="text-sm text-fg">Delete “{deletingRoutine.name}”?</p>
                          <p className="text-xs text-fg-muted">This removes the routine and its run history.</p>
                          <div className="flex justify-end gap-2">
                            <button type="button" autoFocus onClick={() => setDeletingRoutine(null)} className={controlClass}>Cancel</button>
                            <button
                              type="button"
                              className={`${controlClass} bg-danger-tint text-danger-text`}
                              onClick={() => {
                                const target = deletingRoutine;
                                setDeletingRoutine(null);
                                setRoutineError('');
                                onRemoveRoutine(target.id).catch(() => setRoutineError('Could not delete the routine. Try again.'));
                              }}
                            >
                              Delete routine
                            </button>
                          </div>
                        </div>
                      )}
                      {routines.length > 0 ? (
                        <div className="-mx-1 space-y-0.5">
                          {routines.map((r) => (
                            <RoutineRow key={r.id} routine={r} onOpen={id => { setRoutineEditing(false); setOpenRoutineId(id); }} onToggle={(id, enabled) => onToggleRoutine(id, enabled)} onRun={onRunRoutine} onTest={id => window.nimbus?.testRoutine(id)} onEdit={routine => { setRoutineEditing(true); setOpenRoutineId(routine.id); }} onRemove={routine => { setRoutineError(''); setDeletingRoutine(routine); }} />
                          ))}
                        </div>
                      ) : (
                        <div className="flex flex-col items-center gap-2 rounded-xl border border-dashed border-hairline bg-raised/50 px-3 py-4 text-center">
                          <span className="flex h-8 w-8 items-center justify-center rounded-full bg-accent-tint text-accent-text">
                            <Clock className="h-4 w-4" />
                          </span>
                          <p className="text-[11.5px] text-fg-muted">No routines yet — schedule a recurring check.</p>
                          <button
                            type="button"
                            onClick={() => {
                              setShowNewRoutine(true);
                              requestAnimationFrame(() => rtnNameInputRef.current?.focus());
                            }}
                            className="rounded-full border border-hairline bg-surface px-3 py-1 text-[11px] font-semibold text-fg transition hover:bg-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-tint cursor-pointer"
                          >
                            Create routine
                          </button>
                        </div>
                      )}

                      <div className="pt-1 border-t border-hairline">
                        <button
                          type="button"
                          aria-expanded={showNewRoutine}
                          onClick={() => {
                            setShowNewRoutine((prev) => {
                              const next = !prev;
                              if (next) requestAnimationFrame(() => rtnNameInputRef.current?.focus());
                              return next;
                            });
                          }}
                          className="inline-flex items-center gap-1.5 py-1 text-xs font-medium text-fg-muted hover:text-fg transition cursor-pointer"
                        >
                          <Plus className="w-3.5 h-3.5" />
                          {showNewRoutine ? 'Hide new routine' : 'New routine'}
                        </button>

                        {showNewRoutine && (
                          <div className="mt-2 space-y-2.5">
                            <div className="space-y-2">
                              <input
                                ref={rtnNameInputRef}
                                value={rtnName}
                                onChange={(e) => setRtnName(e.target.value)}
                                placeholder="New routine name (e.g. Morning Check)"
                                className="w-full rounded-xl border border-hairline bg-input px-3 py-2 text-xs text-fg placeholder:text-fg-faint transition hover:border-fg-faint/60 focus:outline-none focus:border-accent focus:ring-2 focus:ring-accent-tint"
                              />
                              <input
                                value={rtnPrompt}
                                onChange={(e) => setRtnPrompt(e.target.value)}
                                placeholder="Command or prompt (e.g. git status)"
                                className="w-full rounded-xl border border-hairline bg-input px-3 py-2 text-xs text-fg placeholder:text-fg-faint transition hover:border-fg-faint/60 focus:outline-none focus:border-accent focus:ring-2 focus:ring-accent-tint"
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
                                setShowNewRoutine(false);
                              }}
                              className="w-full rounded-full bg-accent px-4 py-2 text-xs font-semibold text-on-accent transition hover:opacity-90 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-tint disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed"
                            >
                              + Save Routine
                            </button>
                          </div>
                        )}
                      </div>
                    </div>
                  )}
                </div>

                {/* Safety */}
                <div>
                  <button
                    type="button"
                    aria-expanded={openBotRow === 'safety'}
                    onClick={() => toggleBotRow('safety')}
                    className="w-full flex min-h-[38px] items-center justify-between gap-2 rounded-xl px-2.5 py-2 text-left transition-colors duration-150 hover:bg-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent cursor-pointer"
                  >
                    <span className="flex items-center gap-2.5 min-w-0">
                      <Shield className="w-4 h-4 text-fg-muted shrink-0" />
                      <span className="text-[13px] font-medium text-fg truncate">Safety</span>
                    </span>
                    <span className="flex items-center gap-1.5 shrink-0">
                      <span className="text-[11.5px] text-fg-muted">{safetySummary}</span>
                      <ChevronRight
                        className={`w-3.5 h-3.5 text-fg-faint transition-transform ${
                          openBotRow === 'safety' ? 'rotate-90' : ''
                        }`}
                      />
                    </span>
                  </button>
                  {openBotRow === 'safety' && (
                    <div className="px-1.5 pb-3.5 pt-1.5 space-y-2.5">
                      <PermissionsPanel />
                      <ApprovalGateToggle />
                    </div>
                  )}
                </div>

                {/* Gateway (only if gateway is present) */}
                {gateway && (
                  <div>
                    <button
                      type="button"
                      aria-expanded={openBotRow === 'gateway'}
                      onClick={() => toggleBotRow('gateway')}
                      className="w-full flex min-h-[38px] items-center justify-between gap-2 rounded-xl px-2.5 py-2 text-left transition-colors duration-150 hover:bg-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent cursor-pointer"
                    >
                      <span className="flex items-center gap-2.5 min-w-0">
                        <Radio className="w-4 h-4 text-fg-muted shrink-0" />
                        <span className="text-[13px] font-medium text-fg truncate">Gateway</span>
                      </span>
                      <span className="flex items-center gap-1.5 shrink-0">
                        <span className="text-[11.5px] text-fg-muted">{gatewaySummary}</span>
                        <ChevronRight
                          className={`w-3.5 h-3.5 text-fg-faint transition-transform ${
                            openBotRow === 'gateway' ? 'rotate-90' : ''
                          }`}
                        />
                      </span>
                    </button>
                    {openBotRow === 'gateway' && (
                      <div className="px-1.5 pb-3.5 pt-1.5 space-y-2.5">
                        {gateway.baseUrl ? (
                          <>
                            <div className="inline-flex items-center gap-1.5 rounded-full bg-subtle px-2.5 py-1 font-mono text-[10.5px] text-fg-muted">
                              <span className="h-1.5 w-1.5 rounded-full bg-success" />
                              {gateway.baseUrl} · SSE
                            </div>
                            <div className="grid grid-cols-2 gap-2">
                              <button
                                type="button"
                                title="The command reads the token from its 0600 file, so the token itself is not copied"
                                onClick={() => {
                                  // Single-quote the path for the shell (it can contain spaces, e.g. Application Support)
                                  const tokenFile = `'${gateway.tokenFile.replace(/'/g, `'\\''`)}'`;
                                  void copyText(
                                      `curl -s -X POST ${gateway.baseUrl}/api/run -H "Authorization: Bearer $(cat ${tokenFile})" -H "Content-Type: application/json" -d '{"prompt":"system status"}'`
                                  );
                                }}
                                className="rounded-xl border border-hairline bg-raised hover:bg-hover py-1.5 text-[11px] font-medium text-fg-muted transition cursor-pointer"
                              >
                                Copy curl Trigger
                              </button>
                              <button
                                type="button"
                                title="For an Apple Shortcut or Raycast: send it as the X-Nimbus-Token header. Anyone with it can run the bot."
                                onClick={() => {
                                  window.nimbus
                                    ?.getGatewayToken()
                                    .then(({ token }) => copyText(token))
                                    .catch(() => {});
                                }}
                                className="rounded-xl border border-hairline bg-raised hover:bg-hover py-1.5 text-[11px] font-medium text-fg-muted transition cursor-pointer"
                              >
                                Copy Gateway Token
                              </button>
                            </div>
                          </>
                        ) : (
                          <div className="text-[11.5px] text-fg-muted">Gateway is not running.</div>
                        )}
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* Footer shortcut to Settings */}
              <div className="pt-3.5">
                <button
                  type="button"
                  onClick={() => (onOpenSettings ? onOpenSettings('bots') : onOpenConnectorsDirectory?.())}
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-fg-muted hover:text-fg transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent rounded-md py-1 cursor-pointer"
                >
                  <span>Manage in Settings</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          )}

          {(activeTab === 'explorer' || activeTab === 'brain') && (
            <div className="space-y-4">
              <MadeByBotsShelf onOpenFile={path => { void openFileItem(path); }} />
              {/* Folder browser */}
              <div className="space-y-3">
                <div className="text-[11.5px] text-fg-muted">
                  Browse and edit your files.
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
                    className="rounded-xl bg-accent hover:opacity-90 px-3 text-xs font-semibold text-on-accent cursor-pointer"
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
                      className="rounded-full border border-hairline bg-surface hover:bg-hover px-2.5 py-0.5 font-mono text-[10px] text-fg-muted cursor-pointer"
                    >
                      {p}
                    </button>
                  ))}
                </div>
                {fsStatus && <div className="text-[10px] font-mono text-fg-faint">{fsStatus}</div>}

                {openFile ? (
                  <div className="rounded-2xl border border-hairline bg-surface overflow-hidden">
                    <div className="flex items-center justify-between gap-2 border-b border-hairline px-3 py-2 bg-raised">
                      <span className="font-mono text-[10.5px] text-fg-muted truncate">{openFile.filePath}</span><span className="shrink-0 text-[10px] text-fg-muted">{openFile.loadedLines} / {openFile.totalLines} lines</span>
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => onCallTool('nimbus-os-control', 'os_reveal_file', { targetPath: openFile.filePath })}
                          className="p-1 rounded hover:bg-hover text-fg-muted hover:text-fg cursor-pointer"
                        >
                          <ExternalLink className="w-3 h-3" />
                        </button>
                        <button
                          type="button"
                          disabled={filePaging || openFile.loadedLines < openFile.totalLines}
                          title={openFile.loadedLines < openFile.totalLines ? 'Load the whole file before saving, so unread lines are kept.' : 'Save file'}
                          onClick={saveOpenFile}
                          className="inline-flex items-center gap-1 rounded-full bg-accent px-2.5 py-0.5 text-[10px] font-semibold text-on-accent cursor-pointer"
                        >
                          <Save className="w-3 h-3" /> Save
                        </button>
                        <button
                          type="button"
                          onClick={() => { if (openFile.dirty && !window.confirm('Discard unsaved changes?')) return; fileRequest.current++; setFilePaging(false); setOpenFile(null); }}
                          className="rounded-full border border-hairline bg-surface px-2 py-0.5 text-[10px] text-fg-muted cursor-pointer"
                        >
                          Close
                        </button>
                      </div>
                    </div>
                    <textarea
                      disabled={filePaging}
                      value={openFile.content}
                      onChange={(e) => setOpenFile({ ...openFile, content: e.target.value, dirty: true })}
                      rows={18}
                      spellCheck={false}
                      className="w-full bg-transparent p-3 font-mono text-[11px] leading-relaxed text-fg focus:outline-none focus:border-accent focus:ring-2 focus:ring-accent-tint"
                    />
                    {openFile.loadedLines < openFile.totalLines && <button disabled={filePaging} onClick={() => void loadMoreFile()} className="w-full border-t border-hairline p-3 text-xs text-fg hover:bg-hover disabled:opacity-50">{filePaging ? 'Loading…' : `Load more (${Math.min(400, openFile.totalLines - openFile.loadedLines)} lines)`}</button>}
                  </div>
                ) : fsLoading ? (
                  <Skeleton lines={4} label="Loading files" />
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

              {/* Hairline-divided folded rows: Notes & Pinned folders */}
              <div className="-mx-1.5 space-y-0.5">
                {/* Notes */}
                <div ref={notesRowRef}>
                  <button
                    type="button"
                    aria-expanded={openFilesRow === 'notes'}
                    onClick={() => toggleFilesRow('notes')}
                    className="w-full flex min-h-[38px] items-center justify-between gap-2 rounded-xl px-2.5 py-2 text-left transition-colors duration-150 hover:bg-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent cursor-pointer"
                  >
                    <span className="flex items-center gap-2.5 min-w-0">
                      <StickyNote className="w-4 h-4 text-fg-muted shrink-0" />
                      <span className="text-[13px] font-medium text-fg truncate">Notes</span>
                    </span>
                    <span className="flex items-center gap-1.5 shrink-0">
                      <span className="text-[11.5px] text-fg-muted">{notesCount > 0 ? String(notesCount) : 'None'}</span>
                      <ChevronRight
                        className={`w-3.5 h-3.5 text-fg-faint transition-transform ${
                          openFilesRow === 'notes' ? 'rotate-90' : ''
                        }`}
                      />
                    </span>
                  </button>
                  {openFilesRow === 'notes' && (
                    <div className="px-1.5 pb-3.5 pt-1.5 space-y-2.5">
                      {(project.knowledgeNotes || []).map((n) => (
                        <div key={n.id} className="rounded-xl border border-hairline bg-raised p-2.5 text-xs space-y-1">
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-semibold text-fg">{n.title}</span>
                            <button
                              type="button"
                              aria-label={`Delete note ${n.title}`}
                              onClick={() =>
                                onUpdateProject({
                                  knowledgeNotes: project.knowledgeNotes.filter((x) => x.id !== n.id),
                                })
                              }
                              className="text-fg-faint hover:text-danger-text cursor-pointer"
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
                        className="rounded-full border border-hairline bg-surface hover:bg-hover px-3 py-1 text-xs font-medium text-fg cursor-pointer"
                      >
                        + Add Note
                      </button>
                    </div>
                  )}
                </div>

                {/* Pinned folders */}
                <div>
                  <button
                    type="button"
                    aria-expanded={openFilesRow === 'pinned'}
                    onClick={() => toggleFilesRow('pinned')}
                    className="w-full flex min-h-[38px] items-center justify-between gap-2 rounded-xl px-2.5 py-2 text-left transition-colors duration-150 hover:bg-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent cursor-pointer"
                  >
                    <span className="flex items-center gap-2.5 min-w-0">
                      <Pin className="w-4 h-4 text-fg-muted shrink-0" />
                      <span className="text-[13px] font-medium text-fg truncate">Pinned folders</span>
                    </span>
                    <span className="flex items-center gap-1.5 shrink-0">
                      <span className="text-[11.5px] text-fg-muted">{pinnedCount > 0 ? String(pinnedCount) : 'None'}</span>
                      <ChevronRight
                        className={`w-3.5 h-3.5 text-fg-faint transition-transform ${
                          openFilesRow === 'pinned' ? 'rotate-90' : ''
                        }`}
                      />
                    </span>
                  </button>
                  {openFilesRow === 'pinned' && (
                    <div className="px-1.5 pb-3.5 pt-1.5 space-y-2">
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
                          className="rounded-xl border border-hairline bg-surface hover:bg-hover px-3 text-xs font-medium text-fg cursor-pointer"
                        >
                          Pin
                        </button>
                      </div>
                      {(project.pinnedPaths || []).map((p) => (
                        <div
                          key={p}
                          className="flex items-center justify-between gap-2 text-[11px] font-mono text-fg-muted bg-raised border border-hairline px-2.5 py-1.5 rounded-lg"
                        >
                          <button
                            type="button"
                            onClick={() => loadDirectory(p)}
                            className="truncate text-left hover:text-fg transition cursor-pointer"
                            title={`Open ${p}`}
                          >
                            {p}
                          </button>
                          <button
                            type="button"
                            aria-label={`Unpin ${p}`}
                            onClick={() => onUpdateProject({ pinnedPaths: project.pinnedPaths.filter((x) => x !== p) })}
                            className="text-fg-faint hover:text-danger-text shrink-0 cursor-pointer"
                          >
                            ✕
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}
        </div>
      </aside>
      <RoutineDetailDialog
        routine={routines.find((r) => r.id === openRoutineId) || null}
        initialEditing={routineEditing}
        baseUrl={gateway?.baseUrl}
        onClose={() => setOpenRoutineId(null)}
        onRun={onRunRoutine}
        onTest={(id, sample) => window.nimbus?.testRoutine(id, sample)}
        onToggle={(id, enabled) => onToggleRoutine(id, enabled)}
        onRemove={onRemoveRoutine}
        onUpdate={async (id, patch) => {
          await window.nimbus?.updateRoutine(id, patch);
        }}
      />
    </>
  );
};
