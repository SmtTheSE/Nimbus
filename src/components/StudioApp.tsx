import { ApprovalCard } from './ApprovalCard';
import { ThemePicker } from './ThemePicker';
import { BotAvatar } from './BotAvatar';
import { botStatus } from '../lib/botStatus';
import { useRunningThreads } from '../lib/useRunningThreads';
import React, { useEffect, useRef, useState } from 'react';
import {
  Plus,
  LayoutGrid,
  ArrowUp,
  Square,
  FileText,
  FileSpreadsheet,
  File,
  X,
  Shield,
  Check,
  Copy,
  Mic,
  Settings,
} from 'lucide-react';
import type {
  AgentProfile,
  AntigravityStatus,
  CliAgentInfo,
  FileAttachment,
  GatewayInfo,
  HotkeyStatus,
  InstallStatus,
  MascotState,
  McpSnapshot,
  ModelOption,
  NimbusBootstrap,
  NimbusState,
  ChecklistItem,
  OrchestrationTrace,
  PendingApproval,
  PermissionsStatus,
} from '../types';
import { CloudMascotAvatar } from './CloudMascotAvatar';
import { MarkdownLite } from './MarkdownLite';
import { LiveThinkingStatus, OrchestrationCard } from './OrchestrationCard';
import { RightInspector, type InspectorTab } from './RightInspector';
import { AddMcpModal, NewProjectModal, SettingsModal } from './Modals';
import { BotLibraryModal } from './BotLibraryModal';
import { InstallWizardModal } from './InstallWizardModal';

/** 'gemini-4-neon-high' -> 'Gemini 4 Neon High'; 'claude-sonnet-5-5-medium' -> 'Claude Sonnet 5.5 Medium'. */
function modelLabel(id: string): string {
  if (/^MODEL_PLACEHOLDER/.test(id)) return '';
  return id
    .replace(/-(\d+)-(\d+)(?=-|$)/, ' $1.$2')
    .split(/[-_ ]/)
    .filter(Boolean)
    .map((w) => (/^\d/.test(w) ? w : w[0].toUpperCase() + w.slice(1)))
    .join(' ')
    .replace(/^Gemini Pro Orchestrator/, 'Orchestrator');
}

function formatBytes(bytes?: number) {
  if (!bytes) return '';
  if (bytes < 1024) return `${bytes}B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)}kB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)}MB`;
}

function formatTimeDivider(iso: string) {
  try {
    const d = new Date(iso);
    const now = new Date();
    const sameDay = d.toDateString() === now.toDateString();
    const t = d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
    return sameDay ? `Today ${t}` : `${d.toLocaleDateString([], { month: 'short', day: 'numeric' })} ${t}`;
  } catch {
    return '';
  }
}

function extractFileCardsFromText(text: string): FileAttachment[] {
  const matches = text.match(/(?:\/Users\/[^\s`"'()]+|[A-Za-z]:\\[^\s`"'()]+)\.(?:pdf|xlsx|xls|csv|docx|png|jpg|jpeg|zip|md|json|txt)/gi);
  if (!matches) return [];
  const seen = new Set<string>();
  const list: FileAttachment[] = [];
  for (const full of matches) {
    if (seen.has(full)) continue;
    seen.add(full);
    const parts = full.split(/[\\/]/);
    const name = parts[parts.length - 1] || full;
    const ext = name.split('.').pop()?.toLowerCase() || '';
    list.push({ name, path: full, ext });
  }
  return list.slice(0, 3);
}

const FileCard: React.FC<{ file: FileAttachment; onOpen?: () => void }> = ({ file, onOpen }) => {
  const ext = (file.ext || file.name.split('.').pop() || '').toLowerCase();
  const isSheet = ['xlsx', 'xls', 'csv'].includes(ext);
  const isPdf = ext === 'pdf';
  return (
    <button
      type="button"
      onClick={onOpen}
      title={file.path || file.name}
      className="flex items-center gap-3 rounded-2xl border-[0.8px] border-hairline bg-raised hover:bg-hover px-3.5 py-2.5 text-left transition max-w-[300px]"
    >
      <div
        className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
          isSheet
            ? 'bg-success-tint text-success-text'
            : isPdf
              ? 'bg-danger-tint text-danger-text'
              : 'bg-subtle text-fg-muted'
        }`}
      >
        {isSheet ? (
          <FileSpreadsheet className="w-4 h-4" />
        ) : isPdf ? (
          <FileText className="w-4 h-4" />
        ) : (
          <File className="w-4 h-4" />
        )}
      </div>
      <div className="min-w-0 flex-1">
        <div className="text-[13px] font-medium text-fg truncate">{file.name}</div>
        <div className="text-[11px] text-fg-muted">
          {file.size ? formatBytes(file.size) : ext ? ext.toUpperCase() : 'File'}
        </div>
      </div>
    </button>
  );
};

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
  const [pendingFiles, setPendingFiles] = useState<FileAttachment[]>([]);
  const [isDraggingFile, setIsDraggingFile] = useState(false);
  const [isRunning, setIsRunning] = useState(false);
  const [runStartedAt, setRunStartedAt] = useState<number>(Date.now());
  const [liveTrace, setLiveTrace] = useState<OrchestrationTrace | null>(null);
  const [liveStreamText, setLiveStreamText] = useState('');
  const [optimisticUserText, setOptimisticUserText] = useState<string | null>(null);
  const [copiedMsgId, setCopiedMsgId] = useState<string | null>(null);
  const [petIndex, setPetIndex] = useState(0);
  const [drawerTab, setDrawerTab] = useState<InspectorTab | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  /** Threads with a turn running now, across every bot (drives each bot's status). */
  const runningThreads = useRunningThreads();

  const [settingsOpen, setSettingsOpen] = useState(false);
  const [installOpen, setInstallOpen] = useState(false);
  const [newProjectOpen, setNewProjectOpen] = useState(false);
  const [libraryOpen, setLibraryOpen] = useState(false);
  const [addMcpOpen, setAddMcpOpen] = useState(false);

  const bottomRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const composerRef = useRef<HTMLInputElement>(null);

  const showToast = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast((cur) => (cur === msg ? null : cur)), 2800);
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
      if (!data.state.settings.onboardingCompleted) {
        setInstallOpen(true);
      }
    });

    const unsubs = [
      api.onStateUpdate((s) => setState({ ...s })),
      api.onMcpStatus((snap) => setMcp({ ...snap })),
      api.onMascotState((ms) => setMascotState({ ...ms })),
      api.onOrchestratorEvent((ev) => {
        if (ev.type === 'run_start' || ev.type === 'step_start' || ev.type === 'step_complete' || ev.type === 'checklist') {
          if (ev.type === 'run_start') setRunStartedAt(Date.now());
          setIsRunning(true);
          setLiveTrace({
            ...ev.trace,
            steps: [...(ev.trace.steps || [])],
            checklist: ev.trace.checklist?.map((item: ChecklistItem) => ({ ...item })),
          });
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

  const activeBot = state?.projects.find((p) => p.id === state.activeProjectId) || state?.projects[0];
  const botThreads = (state?.threads || []).filter((t) => t.projectId === activeBot?.id);
  const activeThread = botThreads.find((t) => t.id === state?.activeThreadId) || botThreads[0] || state?.threads[0];

  useEffect(() => {
    // The list grows before any reply text arrives. Follow it, or the current part sits under the composer.
    bottomRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [activeThread?.messages.length, liveStreamText, optimisticUserText, liveTrace]);

  const attachFiles = (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    const added: FileAttachment[] = [];
    for (const f of Array.from(fileList)) {
      const electronPath = (f as any).path as string | undefined;
      added.push({
        name: f.name,
        path: electronPath,
        size: f.size,
        ext: f.name.split('.').pop()?.toLowerCase() || '',
      });
    }
    setPendingFiles((prev) => [...prev, ...added]);
    composerRef.current?.focus();
  };

  const sendPrompt = async (customText?: string) => {
    const rawText = (customText ?? promptInput).trim();
    if ((!rawText && pendingFiles.length === 0) || isRunning || !window.nimbus) return;

    const filesPrefix =
      pendingFiles.length > 0
        ? `[Attached files: ${pendingFiles.map((f) => f.path || f.name).join(', ')}]\n`
        : '';
    const finalPrompt = `${filesPrefix}${rawText || 'Inspect the attached file(s).'}`.trim();

    if (!customText) {
      setPromptInput('');
      setPendingFiles([]);
    }
    setOptimisticUserText(rawText || pendingFiles.map((f) => f.name).join(', '));
    setLiveStreamText('');
    setRunStartedAt(Date.now());
    setIsRunning(true);
    try {
      await window.nimbus.runPrompt({
        prompt: finalPrompt,
        projectId: activeBot?.id,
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

  const handleRegisterAntigravity = async () => {
    if (!window.nimbus) return;
    const res = await window.nimbus.registerInAntigravity();
    setAntigravity(res.status);
    showToast('Connected to Antigravity');
  };

  const handleImportMcp = async (source: 'antigravity' | 'claude') => {
    if (!window.nimbus) return;
    const res = await window.nimbus.importMcpConfig(source);
    if (res.ok) {
      setMcp(res.snapshot);
      showToast(`Imported ${res.importedCount} MCP server(s)`);
    } else {
      showToast(res.error || `No ${source} MCP config found`);
    }
  };

  if (!state || !mcp || !activeBot || !mascotState) {
    return (
      <div className="h-full flex items-center justify-center bg-canvas">
        <CloudMascotAvatar mood="thinking" size={64} />
      </div>
    );
  }

  const accent = activeBot.accent || '#0284c7';
  const botShortName = activeBot.name.toLowerCase();
  const activeStatus = botStatus(activeBot.id, state.threads, runningThreads);
  const pendingApprovals: PendingApproval[] = mcp.pendingApprovals || [];
  const isMac = platform === 'darwin';
  const messages = activeThread?.messages || [];
  const effectiveMascotMood =
    !isRunning && promptInput.trim().length > 0 && mascotState.mood === 'idle' ? 'listening' : mascotState.mood;

  const petGreetings = [
    `Ready whenever you are!`,
    `Hey there — what should we tackle?`,
    `Hehe, all ears!`,
    `Drop a file or ask me anything.`,
  ];

  const handleCopyMessage = async (msgId: string, content: string) => {
    try {
      await navigator.clipboard.writeText(content);
      setCopiedMsgId(msgId);
      window.setTimeout(() => setCopiedMsgId((cur) => (cur === msgId ? null : cur)), 1600);
    } catch {
      // ignore clipboard errors
    }
  };
  const isEmptyChat = messages.length === 0 && !optimisticUserText && !isRunning;

  return (
    <div
      className="h-full flex bg-canvas text-fg overflow-hidden"
      onDragOver={(e) => {
        e.preventDefault();
        setIsDraggingFile(true);
      }}
      onDragLeave={() => setIsDraggingFile(false)}
      onDrop={(e) => {
        e.preventDefault();
        setIsDraggingFile(false);
        attachFiles(e.dataTransfer.files);
      }}
    >
      {/* SLIM LEFT ICON RAIL */}
      <aside className="w-[62px] shrink-0 border-r-[0.8px] border-hairline bg-rail flex flex-col items-center justify-between pb-4 select-none">
        {/* Bot switcher: quiet tiles, bot colour only as a small dot, active = accent ring */}
        <nav aria-label="Bots" className={`flex flex-col items-center gap-2 w-full ${isMac ? 'pt-11' : 'pt-4'}`}>
          {state.projects.map((bot) => {
            const active = bot.id === activeBot.id;
            const st = botStatus(bot.id, state.threads, runningThreads);
            return (
              <button
                key={bot.id}
                type="button"
                onClick={() => {
                  window.nimbus?.setActive(bot.id, st.status === 'waiting' && st.threadId ? st.threadId : undefined);
                }}
                title={`${bot.name} · ${st.label}`}
                aria-label={`${bot.name}, ${st.label}`}
                aria-current={active ? 'true' : undefined}
                className={`relative rounded-2xl transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent ${active ? 'scale-105' : 'opacity-85 hover:opacity-100 hover:scale-105'}`}
              >
                <BotAvatar accent={bot.accent} status={st.status} active={active} />
              </button>
            );
          })}
        </nav>

        {/* Bottom Minimal Controls (+ New Bot, Apps/MCP Drawer, Settings) */}
        <div className="flex flex-col items-center gap-2">
          <button
            type="button"
            onClick={() => setLibraryOpen(true)}
            title="Add a bot"
            aria-label="Add a bot"
            className="w-9 h-9 rounded-full hover:bg-hover text-fg-muted hover:text-fg flex items-center justify-center transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          >
            <Plus className="w-4 h-4 stroke-[1.75]" />
          </button>

          <button
            type="button"
            onClick={() => setDrawerTab((cur) => (cur ? null : 'mcp'))}
            title="MCP Hub, Files & 24/7 Routines"
            aria-label="MCP Hub, Files & 24/7 Routines"
            aria-pressed={!!drawerTab}
            className={`w-9 h-9 rounded-full flex items-center justify-center transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent ${
              drawerTab ? 'bg-accent-tint text-accent-text' : 'hover:bg-hover text-fg-muted hover:text-fg'
            }`}
          >
            <LayoutGrid className="w-4 h-4 stroke-[1.75]" />
          </button>

          <ThemePicker />

          <button
            type="button"
            onClick={() => setSettingsOpen(true)}
            title="Settings & Install"
            aria-label="Settings & Install"
            className="w-9 h-9 rounded-full hover:bg-hover text-fg-muted hover:text-fg flex items-center justify-center transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          >
            <Settings className="w-4 h-4 stroke-[1.75]" />
          </button>
        </div>
      </aside>

      {/* CHAT CANVAS */}
      <main className="flex-1 flex flex-col min-w-0 relative bg-canvas">
        {/* Subtle Drag Strip + Floating Center Bot Name Pill */}
        <div className="h-12 shrink-0 relative flex items-center justify-center px-4 app-drag">
          <button
            type="button"
            onClick={() => window.nimbus?.createThread(activeBot.id, 'New Thread')}
            title="Click to start a fresh thread with this bot"
            className="app-no-drag h-9 inline-flex items-center gap-2 rounded-full border-[0.8px] border-hairline bg-transparent hover:bg-hover px-3 transition active:scale-[0.98]"
          >
            <BotAvatar accent={accent} status={activeStatus.status} size={20} />
            <span className="text-[14px] font-medium text-fg">{botShortName}</span>
            <span
              className={`text-[11px] font-normal ${
                activeStatus.status === 'waiting' ? 'text-warning-text' : activeStatus.status === 'working' ? 'text-accent-text' : 'text-fg-faint'
              }`}
            >
              · {activeStatus.label.toLowerCase()}
            </span>
          </button>

          <div className="absolute right-4 flex items-center gap-1.5 app-no-drag">
            <button
              type="button"
              onClick={() => setInstallOpen(true)}
              className="h-9 inline-flex items-center gap-1.5 rounded-full border-[0.8px] border-hairline bg-transparent hover:bg-hover px-3 text-[14px] font-medium text-fg-muted hover:text-fg transition active:scale-95"
            >
              {!state.settings.onboardingCompleted && (
                <span className="h-1.5 w-1.5 rounded-full bg-accent animate-pulse" />
              )}
              <span>Setup</span>
            </button>
          </div>
        </div>

        {/* Drag-and-drop file overlay */}
        {isDraggingFile && (
          <div className="pointer-events-none absolute inset-4 z-40 rounded-3xl border-2 border-dashed border-accent bg-canvas/90 flex items-center justify-center text-[15px] font-medium text-fg">
            Drop files anywhere to send to {botShortName}
          </div>
        )}

        {/* Quiet Toast */}
        {toast && (
          <div className="fixed top-14 left-1/2 -translate-x-1/2 z-50 rounded-full bg-fg px-3.5 py-1 text-xs text-canvas shadow-lg">
            {toast}
          </div>
        )}

        {/* Smart Guard Approval (only if user switches out of Full Auto) */}
        {pendingApprovals.length > 0 && (
          <div className="shrink-0 px-6 pt-2 max-w-2xl mx-auto w-full space-y-2">
            {pendingApprovals.map((apr) => (
              <div
                key={apr.id}
                className="rounded-2xl border-[0.8px] border-warning bg-warning-tint px-4 py-2.5 flex items-center justify-between gap-3"
              >
                <div className="text-[13px] text-warning-text flex items-center gap-2 truncate">
                  <Shield className="w-3.5 h-3.5 shrink-0" />
                  <span className="truncate">Allow {apr.toolName.replace(/^os_/, '').replace(/_/g, ' ')}?</span>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => window.nimbus?.resolveApproval(apr.id, 'allow')}
                    className="inline-flex items-center gap-1 rounded-full bg-accent hover:opacity-90 px-3 py-1 text-xs font-medium text-on-accent transition"
                  >
                    <Check className="w-3 h-3" /> Allow
                  </button>
                  <button
                    type="button"
                    onClick={() => window.nimbus?.resolveApproval(apr.id, 'deny')}
                    className="rounded-full border-[0.8px] border-hairline bg-canvas hover:bg-danger-tint px-2.5 py-1 text-xs font-medium text-danger-text transition"
                  >
                    Deny
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}

        {/* MESSAGE STREAM (hidden on the empty state, where the composer is centred) */}
        <div className={isEmptyChat ? 'hidden' : 'flex-1 overflow-y-auto px-6 sm:px-10 py-4'}>
          <div className="max-w-[764px] mx-auto space-y-4 pb-6">

            {messages.map((msg, idx) => {
              const prev = idx > 0 ? messages[idx - 1] : null;
              const showDivider =
                !prev ||
                new Date(msg.createdAt).getTime() - new Date(prev.createdAt).getTime() > 15 * 60 * 1000;

              // Strip internal `[Attached files: ...]` prefix from rendered user bubble and show clean FileCards
              let displayContent = msg.content;
              let attachedCards: FileAttachment[] = msg.attachments || [];
              const attachMatch = msg.content.match(/^\[Attached files:\s*([^\]]+)\]\n?/);
              if (attachMatch) {
                displayContent = msg.content.slice(attachMatch[0].length).trim();
                attachedCards = attachMatch[1]
                  .split(',')
                  .map((p) => p.trim())
                  .filter(Boolean)
                  .map((p) => {
                    const name = p.split(/[\\/]/).pop() || p;
                    return { name, path: p, ext: name.split('.').pop()?.toLowerCase() || '' };
                  });
              }

              const outputFiles = msg.role === 'assistant' ? extractFileCardsFromText(msg.content) : [];

              return (
                <React.Fragment key={msg.id}>
                  {showDivider && (
                    <div className="py-2 text-center text-[11px] font-medium text-fg-faint">
                      {formatTimeDivider(msg.createdAt)}
                    </div>
                  )}

                  {msg.role === 'user' ? (
                    <div className="flex flex-col items-end gap-1.5 animate-nimbus-msg-in">
                      {attachedCards.map((f, i) => (
                        <FileCard
                          key={i}
                          file={f}
                          onOpen={() =>
                            f.path && window.nimbus?.callMcpTool('nimbus-os-control', 'os_reveal_file', { targetPath: f.path })
                          }
                        />
                      ))}
                      {displayContent && (
                        <div className="max-w-[74%] whitespace-pre-wrap rounded-[22px] rounded-br-[8px] bg-bubble-user px-4 py-2.5 text-[15px] leading-relaxed text-fg">
                          {displayContent}
                        </div>
                      )}
                    </div>
                  ) : (
                    <div className="group/msg flex flex-col items-start gap-1.5 animate-nimbus-msg-in">
                      {outputFiles.map((f, i) => (
                        <FileCard
                          key={i}
                          file={f}
                          onOpen={() =>
                            f.path && window.nimbus?.callMcpTool('nimbus-os-control', 'os_reveal_file', { targetPath: f.path })
                          }
                        />
                      ))}
                      <div className="max-w-[85%] min-w-0 rounded-[22px] rounded-bl-[8px] border-[0.8px] border-hairline bg-raised px-4 py-3 text-[15px] text-fg">
                        <MarkdownLite content={msg.content} />
                        {msg.orchestration && <OrchestrationCard trace={msg.orchestration} />}
                        {msg.orchestration?.antigravity?.approval && (
                          <ApprovalCard
                            approval={msg.orchestration.antigravity.approval}
                            active={idx === messages.length - 1}
                            disabled={isRunning}
                            onDecide={(d) => sendPrompt(d)}
                          />
                        )}
                      </div>
                      <div className="flex items-center gap-2 pl-1">
                        {msg.orchestration?.antigravity && (
                          <div className="text-[11px] text-fg-faint">
                            {msg.proactive ? 'Follow-up · ' : ''}
                            Antigravity{msg.orchestration.antigravity.model ? ` · ${modelLabel(msg.orchestration.antigravity.model)}` : ''}
                            {msg.orchestration.antigravity.routing ? ` (${msg.orchestration.antigravity.routing.reason})` : ''} ·{' '}
                            {(
                              msg.orchestration.antigravity.tokens.input + msg.orchestration.antigravity.tokens.output
                            ).toLocaleString()}{' '}
                            plan tokens
                            {msg.orchestration.antigravity.pending ? ' · still working in the background' : ''}
                            {msg.orchestration.antigravity.question ? ' · needs your decision' : ''}
                            {msg.orchestration.antigravity.approval ? ' · waiting for your OK' : ''}
                          </div>
                        )}
                        <button
                          type="button"
                          onClick={() => handleCopyMessage(msg.id, msg.content)}
                          className="opacity-0 group-hover/msg:opacity-100 focus:opacity-100 inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] text-fg-faint hover:text-fg hover:bg-hover transition"
                          title="Copy reply"
                        >
                          {copiedMsgId === msg.id ? (
                            <>
                              <Check className="w-3 h-3 text-success-text" />
                              <span className="text-success-text">Copied</span>
                            </>
                          ) : (
                            <>
                              <Copy className="w-3 h-3" />
                              <span>Copy</span>
                            </>
                          )}
                        </button>
                      </div>
                    </div>
                  )}
                </React.Fragment>
              );
            })}

            {/* Optimistic instant user bubble */}
            {optimisticUserText &&
              !(
                messages.length > 0 &&
                messages[messages.length - 1].role === 'user' &&
                messages[messages.length - 1].content.endsWith(optimisticUserText)
              ) && (
                <div className="flex justify-end animate-nimbus-msg-in">
                  <div className="max-w-[74%] whitespace-pre-wrap rounded-[22px] rounded-br-[8px] bg-bubble-user px-4 py-2.5 text-[15px] leading-relaxed text-fg">
                    {optimisticUserText}
                  </div>
                </div>
              )}

            {/* Live GrokBot-inspired thinking & streaming response bubble */}
            {isRunning && (
              <div className="flex flex-col items-start gap-2 animate-nimbus-msg-in">
                <div className="max-w-[85%] min-w-0 rounded-[22px] rounded-bl-[8px] border-[0.8px] border-hairline bg-raised px-4 py-3 text-[15px] text-fg space-y-2">
                  {(!liveStreamText || (liveTrace && liveTrace.steps.some((s) => s.status === 'running'))) && (
                    <LiveThinkingStatus
                      trace={liveTrace}
                      statusText={mascotState.statusText}
                      mood={mascotState.mood}
                      startedAt={runStartedAt}
                    />
                  )}
                  {liveStreamText && (
                    <div className="text-fg">
                      <MarkdownLite content={liveStreamText} />
                      <span className="inline-block ml-1 h-3.5 w-1.5 rounded-full bg-fg-faint align-middle animate-nimbus-caret" />
                    </div>
                  )}
                  {liveTrace && <OrchestrationCard trace={liveTrace} live />}
                </div>
              </div>
            )}

            <div ref={bottomRef} />
          </div>
        </div>

        {/* PILL COMPOSER (58px, hairline border, themed) */}
        <div
          className={
            isEmptyChat
              ? 'flex-1 overflow-y-auto px-6 sm:px-10 pb-5 pt-[12vh] bg-canvas'
              : 'shrink-0 px-6 sm:px-10 pb-5 pt-2 bg-canvas'
          }
        >
          <div className="max-w-[764px] mx-auto space-y-2">
            {isEmptyChat && (
              <div className="flex flex-col items-center text-center pb-[41px] animate-nimbus-msg-in">
                <div className="relative">
                  <div
                    aria-hidden
                    className="nimbus-brand-glow pointer-events-none absolute -inset-6 rounded-full"
                  />
                  <div className="relative">
                    <CloudMascotAvatar
                      mood={effectiveMascotMood}
                      size={108}
                      interactive
                      accent={accent}
                      onPet={() => {
                        const msg = petGreetings[petIndex % petGreetings.length];
                        setPetIndex((i) => i + 1);
                        showToast(msg);
                      }}
                    />
                  </div>
                </div>
                <h1 className="mt-4 text-[28px] font-[525] tracking-tight text-fg">Hey, I&apos;m {botShortName}</h1>
                <p className="mt-2 text-[14px] text-fg-muted max-w-sm leading-relaxed">
                  {activeBot.description ||
                    `Drop a file or ask anything. I handle your ${isMac ? 'Mac' : 'computer'} and connected apps.`}
                </p>

                {/* Lightweight starter chips */}
                <div className="flex flex-wrap items-center justify-center gap-2 pt-4 max-w-md">
                  {[
                    { label: 'See what’s on my screen', prompt: 'Take a quick look at my screen and summarize what I have open.' },
                    { label: 'Check connected apps', prompt: 'What Google & MCP integrations are connected right now?' },
                    { label: 'Organize my open apps', prompt: 'List my running apps and open windows.' },
                  ].map((chip) => (
                    <button
                      key={chip.label}
                      type="button"
                      onClick={() => sendPrompt(chip.prompt)}
                      className="rounded-full border-[0.8px] border-hairline bg-transparent hover:bg-hover px-3.5 py-1.5 text-[13px] font-medium text-fg-muted hover:text-fg transition active:scale-95"
                    >
                      {chip.label}
                    </button>
                  ))}
                </div>
              </div>
            )}
            {/* Attached file pills */}
            {pendingFiles.length > 0 && (
              <div className="flex flex-wrap gap-1.5 px-2">
                {pendingFiles.map((f, idx) => (
                  <span
                    key={idx}
                    className="inline-flex items-center gap-1.5 rounded-full border-[0.8px] border-hairline bg-raised px-3 py-1 text-xs text-fg"
                  >
                    <span className="truncate max-w-[180px]">{f.name}</span>
                    <button
                      type="button"
                      onClick={() => setPendingFiles((prev) => prev.filter((_, i) => i !== idx))}
                      aria-label={`Remove ${f.name}`}
                      className="text-fg-muted hover:text-fg"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </span>
                ))}
              </div>
            )}

            <form
              onSubmit={(e) => {
                e.preventDefault();
                sendPrompt();
              }}
              className="h-[58px] flex items-center gap-2 rounded-[29px] border-[0.8px] border-hairline bg-input p-3 focus-within:border-accent focus-within:ring-2 focus-within:ring-accent-tint transition"
            >
              <input
                ref={fileInputRef}
                type="file"
                multiple
                className="hidden"
                onChange={(e) => {
                  attachFiles(e.target.files);
                  e.target.value = '';
                }}
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                title="Attach file"
                aria-label="Attach file"
                className="w-8 h-8 rounded-full bg-subtle hover:bg-hover text-fg flex items-center justify-center transition active:scale-95 shrink-0"
              >
                <Plus className="w-4 h-4 stroke-[2]" />
              </button>

              <input
                ref={composerRef}
                value={promptInput}
                onChange={(e) => setPromptInput(e.target.value)}
                placeholder={`Message ${botShortName}`}
                className="flex-1 min-w-0 bg-transparent px-1.5 text-[15px] text-fg placeholder:text-fg-muted focus:outline-none"
              />

              <button
                type="button"
                onClick={() => window.nimbus?.updateSettings({ mascotVoice: !state.settings.mascotVoice })}
                title={state.settings.mascotVoice ? 'Voice reply ON' : 'Voice reply OFF'}
                aria-label={state.settings.mascotVoice ? 'Voice reply on' : 'Voice reply off'}
                aria-pressed={!!state.settings.mascotVoice}
                className={`w-8 h-8 rounded-full flex items-center justify-center transition active:scale-95 shrink-0 ${
                  state.settings.mascotVoice
                    ? 'bg-accent-tint text-accent-text'
                    : 'hover:bg-hover text-fg-muted hover:text-fg'
                }`}
              >
                <Mic className="w-4 h-4 stroke-[1.75]" />
              </button>

              {isRunning ? (
                <button
                  type="button"
                  onClick={() => window.nimbus?.cancelRun()}
                  aria-label="Stop"
                  title="Stop"
                  className="w-8 h-8 rounded-full bg-danger text-on-accent hover:opacity-90 flex items-center justify-center transition active:scale-95 shrink-0"
                >
                  <Square className="w-3 h-3 fill-current" />
                </button>
              ) : (
                <button
                  type="submit"
                  disabled={!promptInput.trim() && pendingFiles.length === 0}
                  aria-label="Send"
                  title="Send"
                  className="w-8 h-8 rounded-full bg-accent text-on-accent hover:opacity-90 disabled:bg-transparent disabled:text-fg-faint disabled:hover:opacity-100 flex items-center justify-center transition active:scale-95 shrink-0"
                >
                  <ArrowUp className="w-4 h-4 stroke-[2.25]" />
                </button>
              )}
            </form>
          </div>
        </div>
      </main>

      {/* ON-DEMAND SLIDE-OVER DRAWER (MCP, Files, Routines, Project Brain) */}
      {drawerTab && (
        <RightInspector
          activeTab={drawerTab}
          onTabChange={setDrawerTab}
          onClose={() => setDrawerTab(null)}
          agents={agents}
          cliAgents={cliAgents}
          gateway={gateway}
          routines={state.routines || []}
          activeThreadId={activeThread?.id}
          mascotState={mascotState}
          mcp={mcp}
          antigravity={antigravity}
          project={activeBot}
          activeModelTier={state.settings.model}
          onSelectAntigravityTier={async (tier) => {
            await window.nimbus?.updateSettings({ provider: 'antigravity-pro', model: tier });
            showToast(`Model routing · ${tier}`);
          }}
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
            await window.nimbus?.updateProject(activeBot.id, patch);
            showToast('Saved');
          }}
          onCreateRoutine={async (payload) => {
            await window.nimbus?.createRoutine({ ...payload, projectId: activeBot.id });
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

      {/* Sheets */}
      <SettingsModal
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        settings={state.settings}
        modelCatalog={modelCatalog}
        antigravity={antigravity}
        onSave={async (patch) => {
          await window.nimbus?.updateSettings(patch);
          showToast('Saved');
        }}
        onRegisterAntigravity={handleRegisterAntigravity}
      />
      <BotLibraryModal
        open={libraryOpen}
        onClose={() => setLibraryOpen(false)}
        onScratch={() => setNewProjectOpen(true)}
        onAdd={async (templateId) => {
          const res = await window.nimbus?.addBotFromTemplate(templateId);
          if (!res) return;
          setPromptInput(res.firstRun);
          showToast(`Added ${res.project.name}. Try the first request below.`);
          setTimeout(() => composerRef.current?.focus(), 60);
        }}
      />

      <NewProjectModal
        open={newProjectOpen}
        onClose={() => setNewProjectOpen(false)}
        onCreate={async (payload) => {
          const palette = ['#c02678', '#0284c7', '#0d9488', '#7c3aed', '#ea580c'];
          const accentPick = palette[state.projects.length % palette.length];
          await window.nimbus?.createProject({ ...payload, accent: accentPick });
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
          showToast(isMac ? 'Nimbus added to Applications' : 'Nimbus added to Start Menu & Desktop');
        }}
        onUpdateHotkeys={async (payload) => {
          if (!window.nimbus) return;
          const st = await window.nimbus.updateHotkeys(payload);
          setHotkeyStatus(st);
          showToast('Shortcut updated');
        }}
        onToggleLoginItem={async (enabled) => {
          if (!window.nimbus) return;
          await window.nimbus.setLaunchAtLogin(enabled);
        }}
        onRefreshPermissions={async () => {
          if (!window.nimbus) return;
          setPermissions(await window.nimbus.getPermissionsStatus());
        }}
        onOpenPrivacy={async (pane) => {
          await window.nimbus?.openPrivacyPane(pane);
        }}
        onRegisterAntigravity={handleRegisterAntigravity}
        onRefreshAntigravity={async () => {
          if (!window.nimbus) return;
          setAntigravity(await window.nimbus.getAntigravityStatus());
        }}
        onLaunchAntigravity={async () => {
          if (!window.nimbus) return;
          const res = await window.nimbus.launchAntigravity?.().catch(() => ({ ok: false }));
          if (!res?.ok) {
            await window.nimbus
              .callMcpTool('nimbus-os-control', 'os_open_app', { appName: 'Antigravity' })
              .catch(() => {});
          }
          showToast('Opening Antigravity…');
        }}
        onRunLiveTest={async () => {
          if (!window.nimbus) return 'Unavailable';
          const res = await window.nimbus.callMcpTool('nimbus-os-control', 'os_system_info', {});
          return res.text;
        }}
        onCompleteOnboarding={async () => {
          await window.nimbus?.updateSettings({ onboardingCompleted: true });
          showToast('Nimbus is ready!');
        }}
      />
    </div>
  );
};
