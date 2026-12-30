import { ReplyFiles } from './ReplyFile';
import { copyText } from '../lib/copyText';
import { ApprovalCard } from './ApprovalCard';
import { OfferChoices } from './OfferChoices';
import { SignInCard } from './SignInCard';
import { PluginCard } from './PluginCard';
import { ConnectCard } from './ConnectCard';
import { PLUGIN_ID_RE } from '../../shared/plugin-auth.ts';
import { signInOf, signInOutcome } from '../../shared/sign-in.ts';
import { ThemePicker } from './ThemePicker';
import { AccountMenu } from './AccountMenu';
import { engineAccounts } from '../lib/engineAccounts';
import { ThreadHistory } from './ThreadHistory';
import { CommandPalette, type PaletteCommand } from './CommandPalette';
import { Composer } from './Composer';
import { AppIconSync } from './AppIconSync';
import { ToastStack, dismissToast, showToast as pushToast } from './Toast';
import { removeThreadMeta, threadTitle, useThreadMeta } from '../threadMeta';
import {
  loadLastThreadsByBot,
  loadSavedDrawerTab,
  loadSavedDrawerWidth,
  loadSavedRailExpanded,
  saveDrawerTab,
  saveDrawerWidth,
  saveLastThreadForBot,
  savePinnedBotIds,
  saveRailExpanded,
  useDensity,
  usePinnedBotIds,
  useSeasonalEffects,
} from '../layoutPrefs';
import { SeasonalBackdrop } from './SeasonalEffects';
import { SettingsPage, type SettingsSection } from './SettingsPage';
import { BotAvatar } from './BotAvatar';
import { HandoffLine, type LineBot } from './HandoffLine';
import { HandoffTalk, talkBots } from './HandoffTalk';
import { BotMentions } from './BotMentions';
import { Glide } from './Glide';
import { withoutUncheckedNote } from '../../shared/old-notes.ts';
import { SentBubble } from './SentBubble';
import { FindInChat } from './FindInChat';
import { QuoteSelection } from './QuoteSelection';
import { ReactionBadge, ReactionRow } from './Reactions';
import { cleanQuote, splitQuote, withQuote } from '../../shared/quote.ts';
import { readAloud, stopReading, useReading } from '../lib/readAloud';
import { WorkingRow } from './WorkingRow';
import { workScene } from '../../shared/work-scene.ts';
import { isFlying, launchMessage } from '../lib/sendFlight';
import { TeamBoard, TeamCluster, TeamLink, TeamMessages, TeamOpenedLine, TeamTitle } from './TeamChatView';
import { groupThreads, teamLine, teamLinkLabel, teamLive } from '../lib/teamView';
import { handoffLines, handoffStatus, handoffWords, resolveUnifiedBotStream } from '../lib/handoffLines';
import { backgroundJob, botStatus, lastTurnMessage } from '../lib/botStatus';
import { clearSent, showSent, useLiveText, useQuietLiveRuns, useWorkingThreads } from '../lib/useLiveRuns';
import {
  draftKeyFor,
  getDraft,
  updateDraftFiles,
  updateDraftQuote,
  updateDraftText,
  type ThreadDraft,
} from '../lib/threadSessions';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Plus,
  LayoutGrid,
  LayoutList,
  FileText,
  FileSpreadsheet,
  File,
  Shield,
  Check,
  Copy,
  RotateCcw,
  RotateCw,
  Minimize2,
  Maximize2,
  Settings,
  PanelLeft,
  MessageSquare,
  Pin,
  X,
  Inbox,
  Search,
  Monitor,
  Plug,
  AppWindow,
  Pencil,
  MoreHorizontal,
  ArrowDown,
  ArrowUp,
  CalendarClock,
  ChartColumn,
  Files,
  CornerDownLeft,
  CornerDownRight,
  GitBranch,
  Undo2,
  Volume2,
  Square,
  Reply,
  Palette,
  Smile,
  Zap,
  Briefcase,
  History,
  Eraser,
  GripVertical,
  Sparkles,
} from 'lucide-react';
import {
  forkThread,
  resolveSteerKind,
  splitContentByAddSteers,
  type SteerNote,
  type ThreadMessageWithSteers,
  type ThreadWithBranch,
} from '../lib/turnControls';
import type {
  AgentProfile,
  AntigravityStatus,
  BotSkill,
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
  PendingApproval,
  PermissionsStatus,
  Project,
  ChatgptAccount,
  ProviderId,
  TeachPermissionsStatus,
  TeachSessionStatus,
  TeachSkillDraft,
  Thread,
} from '../types';
import { engineChoices, engineOf, switchEngine } from '../lib/engines';
import { CloudMascotAvatar } from './CloudMascotAvatar';
import { DraggableMascot } from './DraggableMascot';
import { assignCharacters, setMascotLook, useAllMascotLooks, useChatColors, useMascotLook } from '../mascot/looks';
import { MarkdownLite } from './MarkdownLite';
import { attachmentsFrom, attachedFilesLine, keepFiles } from '../../shared/drop-files';
import { RightInspector, type InspectorTab } from './RightInspector';
import { RoutineSuggestionCard } from './RoutineSuggestionCard';
import { AddMcpModal, NewProjectModal } from './Modals';
import { TeachTaskModal, type TeachModalMode } from './TeachTaskModal';
import { startTeachMicCapture, type TeachMicController } from '../lib/teachMic';
import { ReportViewer } from './ReportViewer';
import { PhoneMascotSync } from './PhoneMascotSync';
import { nextStepsOf } from '../../shared/next-steps.ts';
import { previewTypeOf } from '../../shared/paste.ts';
import { liveProgressLine } from '../../shared/progress-line.ts';
import { describeToolStep } from '../../shared/humanize-tool.ts';
import { ImagePreview } from './ImagePreview';
import { whyNotPasteable } from '../../shared/paste.ts';
import { SourceList } from './SourceList';
import { FinishedStepsChip } from './OrchestrationCard';
import { LearnedLine } from './LearnedLine';
import { sourcesOf } from '../../shared/sources.ts';
import { ShareBotDialog } from './ShareBotDialog';
import { Overview, type OverviewTab } from './Overview';
import { StillWorking } from './StillWorking';
import { openIdeas, waitingItems } from '../lib/forYou';
import { SOLID, Stage, ownColorOf } from './BotGallery';
import { BotLibraryModal, type BotsTab } from './BotLibraryModal';
import { MascotCustomizer } from './MascotCustomizer';
import { Welcome } from './Welcome';
import { UpdateNotice } from './UpdateNotice';
import { AwayRecapCard } from './AwayRecapCard';
import type { AwayRecap } from '../../shared/away-recap.ts';
import { PlanUsageChip } from './PlanUsageMeter';
import type { PlanUsage } from '../../shared/plan-usage.ts';
import { buildReplyRewriteRequest, isReplyRewritePrompt, type ReplyRewriteMode } from '../../shared/reply-rewrite';
import { botTemplate } from '../../shared/bot-templates.ts';
import { useSmoothText } from '../lib/useSmoothText';
import { MOTION, createBottomFollower, prefersReducedMotion, usePresence, useLastDefined } from '../lib/motion';


function formatBytes(bytes?: number) {
  if (!bytes) return '';
  if (bytes < 1024) return `${bytes}B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)}kB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)}MB`;
}

// Made once: making one takes longer than all the rest of a divider
const TIME = new Intl.DateTimeFormat([], { hour: 'numeric', minute: '2-digit' });
const DAY = new Intl.DateTimeFormat([], { month: 'short', day: 'numeric' });
function formatTimeDivider(iso: string) {
  try {
    const d = new Date(iso);
    const now = new Date();
    const sameDay = d.toDateString() === now.toDateString();
    const t = TIME.format(d);
    return sameDay ? `Today ${t}` : `${DAY.format(d)} ${t}`;
  } catch {
    return '';
  }
}

function extractFileCardsFromText(text: string): FileAttachment[] {
  const matches = text.match(/(?:\/Users\/[^\s`"'()]+|[A-Za-z]:\\[^\s`"'()]+)\.(?:pdf|xlsx|xls|csv|docx|png|jpg|jpeg|gif|webp|zip|md|json|txt)/gi);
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

const PLAIN_TEMPLATE_JOBS: Record<string, string> = {
  nimbus: 'Works with your apps and docs',
  personal: 'Works with your apps and docs',
  assistant: 'Works with your apps and docs',
  desktop: 'Works with your apps and docs',
  inbox: 'Reads, sorts and drafts your email',
  email: 'Reads, sorts and drafts your email',
  research: 'Finds answers and summarizes sources',
  meetings: 'Prepares briefs and meeting notes',
  docs: 'Turns notes into clean documents',
  files: 'Keeps your files tidy and easy to find',
  'chief-of-staff': 'Keeps your team and priorities on track',
  deal: 'Moves your deals and follow-ups forward',
  sales: 'Moves your deals and follow-ups forward',
  code: 'Writes, reviews and explains code',
};

function sanitizePlainWords(raw: string): string {
  return raw
    .replace(/\bMCP(?:\s+(?:servers?|tools?|integrations?))?\b/gi, 'apps')
    .replace(/\s+/g, ' ')
    .trim();
}

function trimAtWordBoundary(text: string, maxChars = 40): string {
  const clean = text.trim();
  if (clean.length <= maxChars) return clean;
  const slice = clean.slice(0, maxChars);
  const lastSpace = slice.lastIndexOf(' ');
  const cut = lastSpace >= Math.floor(maxChars * 0.55) ? slice.slice(0, lastSpace) : slice;
  return `${cut.replace(/[,;:.\-–—\s]+$/, '')}…`;
}

/** Short plain-word job line (capped at ~40 chars, never mentions "MCP"). */
function plainJob(bot: Project): string {
  const tplKey = bot.templateId?.trim().toLowerCase() || '';
  if (tplKey && PLAIN_TEMPLATE_JOBS[tplKey]) return PLAIN_TEMPLATE_JOBS[tplKey];

  const rawDesc = bot.description?.trim() || (bot.templateId ? botTemplate(bot.templateId)?.tagline?.trim() || '' : '');
  const lower = rawDesc.toLowerCase();
  if (/autonomous personal desktop assistant|personal desktop assistant/.test(lower)) {
    return 'Works with your apps and docs';
  }
  const clean = sanitizePlainWords(rawDesc);
  if (!clean) {
    const nameKey = bot.name?.trim().toLowerCase() || '';
    if (PLAIN_TEMPLATE_JOBS[nameKey]) return PLAIN_TEMPLATE_JOBS[nameKey];
    return '';
  }
  return trimAtWordBoundary(clean, 40);
}

function botJobLine(bot: Project): string {
  return plainJob(bot);
}

function stripReplyPreviewMarkdown(text: string): string {
  return sanitizePlainWords(
    text
      .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
      .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
      .replace(/```[\s\S]*?```/g, ' ')
      .replace(/`([^`]+)`/g, '$1')
      .replace(/^#{1,6}\s+/gm, '')
      .replace(/(\*\*|__)(.*?)\1/g, '$2')
      .replace(/(\*|_)(.*?)\1/g, '$2')
      .replace(/\*\*|__|~~/g, '')
      .replace(/^\s*[-*+]\s+/gm, '')
      .replace(/^\s*\d+\.\s+/gm, ''),
  );
}

function latestBotReplyPreview(botId: string, threads: Thread[]): string {
  let latestTs = -1;
  let latestText = '';
  for (const t of threads) {
    if (t.projectId !== botId || t.team || !t.messages?.length) continue;
    for (let i = t.messages.length - 1; i >= 0; i -= 1) {
      const m = t.messages[i];
      if (m.role !== 'assistant' || !m.content?.trim()) continue;
      const ts = m.createdAt ? Date.parse(m.createdAt) : 0;
      const cmp = Number.isFinite(ts) ? ts : 0;
      if (cmp >= latestTs) {
        latestTs = cmp;
        latestText = m.content;
      }
      break;
    }
  }
  return stripReplyPreviewMarkdown(latestText);
}

function formatRunningElapsed(startedAt?: number, now = Date.now()): string {
  if (!startedAt) return 'Running';
  const mins = Math.floor(Math.max(0, now - startedAt) / 60_000);
  if (mins < 1) return 'Running · <1m';
  if (mins < 60) return `Running · ${mins}m`;
  const hrs = Math.floor(mins / 60);
  return `Running · ${hrs}h`;
}

/** An approval button's answer, as a line in the chat instead of a message you never typed. */
const ANSWERED: Record<string, string> = { 'Allow once': 'You allowed this once', 'Always allow': 'You always allow this', Deny: 'You said no' };

const NO_NAMES: ReadonlySet<string> = new Set();
/** A bot nobody has talked to for this long naps in the list. */
const RESTING_AFTER = 24 * 3600_000;

const ReplyBodyWithSteers: React.FC<{
  content: string;
  steers: SteerNote[];
  streaming?: boolean;
  whole?: boolean;
}> = ({ content, steers, streaming = false, whole = false }) => {
  const redirectSteers = steers.filter((s) => resolveSteerKind(s) === 'redirect');
  const addSteers = steers.filter((s) => resolveSteerKind(s) === 'add');
  const segments = splitContentByAddSteers(content, addSteers);
  let lastTextIdx = -1;
  for (let i = segments.length - 1; i >= 0; i -= 1) {
    if (segments[i].type === 'text') {
      lastTextIdx = i;
      break;
    }
  }
  return (
    <>
      {Boolean(content.trim()) &&
        redirectSteers.map((steer, idx) => (
          <div key={steer.clientId || `${steer.at}-r-${idx}`} className="nimbus-steer-redirect">
            <CornerDownRight className="h-3 w-3 shrink-0 opacity-75 self-center" aria-hidden />
            <span>Changed to: {steer.text}</span>
          </div>
        ))}
      {segments.length === 0 && content ? (
        <div className="nimbus-bot-bubble"><MarkdownLite content={content} streaming={streaming} whole={whole} /></div>
      ) : (
        segments.map((seg, idx) =>
          seg.type === 'text' ? (
            <div key={`t-${idx}`} className="nimbus-bot-bubble"><MarkdownLite content={seg.content} streaming={streaming && idx === lastTextIdx} whole={whole} /></div>
          ) : (
            <div key={seg.steer.clientId || `${seg.steer.at}-a-${idx}`} className="nimbus-steer-note">
              <CornerDownLeft className="h-3.5 w-3.5 shrink-0 text-fg-muted self-center" aria-hidden />
              <span className="font-medium text-fg-muted shrink-0">you:</span>
              <span className="text-fg-muted break-words">{seg.steer.text}</span>
            </div>
          ),
        )
      )}
    </>
  );
};

/**
 * The words of a reply while it is written, at a steady pace instead of in the bursts they arrive in.
 * It listens by itself, so a new word draws this bubble and not the whole window.
 */
const LiveWords: React.FC<{ threadId: string; steers: SteerNote[]; bots: LineBot[]; about: ReadonlySet<string> }> = ({ threadId, steers, bots, about }) => {
  const text = useSmoothText(useLiveText(threadId));
  return <BotMentions value={{ bots, about }}><ReplyBodyWithSteers content={text} steers={steers} streaming /></BotMentions>;
};
/** The same before the reply is saved in the chat. `said`: what the chat shows already, so it is not there twice. */
const LiveReply: React.FC<{ threadId: string; said?: string }> = ({ threadId, said }) => {
  const live = useLiveText(threadId);
  const text = useSmoothText(live);
  if (!live || (said && said === live.trim())) return null;
  return (
    <div className="nimbus-density-transition nimbus-reply-settle w-full space-y-1 text-fg" style={{ fontSize: 'var(--d-text, 15px)', lineHeight: 'var(--d-leading, 1.52)' }}>
      <ReplyBodyWithSteers content={text} steers={NO_STEERS} streaming />
    </div>
  );
};
const NO_STEERS: SteerNote[] = [];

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

/** A file in a message: the picture itself for images, a file card for everything else. Click shows it in its folder. */
const AttachmentCard: React.FC<{ file: FileAttachment }> = ({ file }) => {
  const reveal = () => file.path && window.nimbus?.callMcpTool('nimbus-os-control', 'os_reveal_file', { targetPath: file.path });
  const card = <FileCard file={file} onOpen={reveal} />;
  return file.path && previewTypeOf(file.name) ? <ImagePreview path={file.path} name={file.name} onOpen={reveal} fallback={card} /> : card;
};

/** Messages drawn when a chat opens, and how many more each time you near the top. */
const MESSAGES_AT_FIRST = 16;
const MESSAGES_MORE = 24;

export const StudioApp: React.FC = () => {
  const [state, setState] = useState<NimbusState | null>(null);
  const [bootstrapError, setBootstrapError] = useState('');
  const [bootstrapAttempt, setBootstrapAttempt] = useState(0);
  const [mcp, setMcp] = useState<McpSnapshot | null>(null);
  const [agents, setAgents] = useState<AgentProfile[]>([]);
  const [cliAgents, setCliAgents] = useState<CliAgentInfo[]>([]);
  const [gateway, setGateway] = useState<GatewayInfo | null>(null);
  const [modelCatalog, setModelCatalog] = useState<Record<string, ModelOption[]>>({});
  const [mascotState, setMascotState] = useState<MascotState | null>(null);
  const [antigravity, setAntigravity] = useState<AntigravityStatus | null>(null);
  // Signed in to ChatGPT: with Antigravity too, the user can switch which one bots run on
  const [chatgptAccount, setChatgptAccount] = useState<ChatgptAccount | null>(null);
  const chatgptReady = Boolean(chatgptAccount?.signedIn);
  // On ChatGPT, the plan meter shows ChatGPT's session and weekly limits instead of Antigravity's
  const [chatgptUsage, setChatgptUsage] = useState<PlanUsage | null>(null);
  const onChatgpt = state?.settings.provider === 'cli-codex';
  useEffect(() => {
    if (!onChatgpt) return;
    let cancel = false;
    const pull = () => void window.nimbus?.chatgptUsage?.().then((u) => { if (!cancel) setChatgptUsage(u ?? null); }).catch(() => {});
    pull();
    const id = window.setInterval(pull, 60_000);
    window.addEventListener('focus', pull);
    return () => { cancel = true; window.clearInterval(id); window.removeEventListener('focus', pull); };
  }, [onChatgpt]);
  useEffect(() => {
    const check = () => void window.nimbus?.chatgptStatus?.().then((s) => setChatgptAccount(s ?? null)).catch(() => {});
    check();
    // Signing in happens in the browser: look again when the user comes back
    window.addEventListener('focus', check);
    return () => window.removeEventListener('focus', check);
  }, []);
  const [mcpBusyId, setMcpBusyId] = useState<string | null>(null);
  const [planUsage, setPlanUsage] = useState<PlanUsage | null>(null);
  const [accountEmail, setAccountEmail] = useState('');
  /** null until the first quota read comes back. */
  const [planConnected, setPlanConnected] = useState<boolean | null>(null);
  const shownUsage = onChatgpt ? chatgptUsage : planUsage;
  const shownUsageConnected = onChatgpt ? (chatgptUsage ? true : null) : planConnected;
  const [installStatus, setInstallStatus] = useState<InstallStatus | null>(null);
  const [permissions, setPermissions] = useState<PermissionsStatus | null>(null);
  const [hotkeyStatus, setHotkeyStatus] = useState<HotkeyStatus | null>(null);
  const [awayRecap, setAwayRecap] = useState<AwayRecap | null>(null);
  useEffect(() => {
    const api = window.nimbus;
    if (!api?.onAwayRecap) return;
    void api.getAwayRecap?.().then((r) => setAwayRecap(r ?? null)).catch(() => {});
    return api.onAwayRecap((r) => setAwayRecap(r ?? null));
  }, []);
  const [platform, setPlatform] = useState<string>(() => window.nimbus?.platform || '');

  const [draftsByKey, setDraftsByKey] = useState<Record<string, ThreadDraft>>({});
  const [isDraggingFile, setIsDraggingFile] = useState(false);
  /** Lead jobs in the background are kept apart: their chat stays free, and still says what they are doing. */
  const { runs: runsByThread, background: backgroundRuns } = useQuietLiveRuns();
  const inFlightThreadsRef = useRef<Set<string>>(new Set());
  const [copiedMsgId, setCopiedMsgId] = useState<string | null>(null);
  const [petIndex, setPetIndex] = useState(0);
  const [heroDragging, setHeroDragging] = useState(false);
  const [botOrder, setBotOrder] = useState<string[]>(() => {
    try {
      const raw = localStorage.getItem('nimbus.botOrder.v1');
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed.filter((id): id is string => typeof id === 'string') : [];
    } catch {
      return [];
    }
  });
  const [railDrag, setRailDrag] = useState<{
    botId: string;
    targetIndex: number;
  } | null>(null);
  const railGhostRef = useRef<HTMLDivElement>(null);
  const railDragRef = useRef<{
    active: boolean;
    moved: boolean;
    botId: string;
    startX: number;
    startY: number;
    latestX: number;
    latestY: number;
    renderX: number;
    renderY: number;
    offsetX: number;
    offsetY: number;
    tilt: number;
    targetIndex: number;
    zone: 'pinned' | 'recent' | null;
    overPinnedId: string | null;
    rafId: number | null;
  } | null>(null);
  const suppressBotClickUntilRef = useRef(0);
  const botSlotRefs = useRef(new Map<string, HTMLDivElement>());
  const pinnedZoneRef = useRef<HTMLDivElement>(null);
  const recentZoneRef = useRef<HTMLDivElement>(null);
  const [drawerTab, setDrawerTab] = useState<InspectorTab | null>(() => loadSavedDrawerTab());
  const [drawerWidth, setDrawerWidth] = useState<number>(() => loadSavedDrawerWidth());
  const [creatingThread, setCreatingThread] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [panelTarget, setPanelTarget] = useState<'skills' | 'routines' | null>(null);
  const metadata = useThreadMeta();
  const [historyPinned, setHistoryPinned] = useState(() => {
    try { return localStorage.getItem('nimbus.historyPinned') === 'true'; } catch { return false; }
  });
  const [historyOpen, setHistoryOpen] = useState(false);
  const [railExpanded, setRailExpanded] = useState<boolean>(() => loadSavedRailExpanded());
  const toggleRailExpanded = React.useCallback(() => {
    setRailExpanded((prev) => {
      const next = !prev;
      saveRailExpanded(next);
      return next;
    });
  }, []);
  const { pinnedIds, togglePin } = usePinnedBotIds();
  const pinnedIdsRef = useRef<string[]>(pinnedIds);
  pinnedIdsRef.current = pinnedIds;
  const { seasonalEffects } = useSeasonalEffects();
  const [sendShakeCount, setSendShakeCount] = useState(0);
  const [botSearch, setBotSearch] = useState('');
  const [showAllRecentBots, setShowAllRecentBots] = useState(false);
  const [botContextMenu, setBotContextMenu] = useState<{ botId: string; x: number; y: number } | null>(null);
  const botContextMenuRef = useRef<HTMLDivElement>(null);
  const [renamingBot, setRenamingBot] = useState<{ id: string; value: string } | null>(null);
  const [confirmDeleteBot, setConfirmDeleteBot] = useState<{ botId: string; x: number; y: number } | null>(null);
  const [botSelectMode, setBotSelectMode] = useState(false);
  const [selectedBotIds, setSelectedBotIds] = useState<Set<string>>(() => new Set());
  const [confirmBulkDeleteBots, setConfirmBulkDeleteBots] = useState(false);
  const [bulkDeletingBots, setBulkDeletingBots] = useState(false);
  const [botRunStartedAt, setBotRunStartedAt] = useState<Record<string, number>>({});
  const waitingCountRef = useRef(0);
  const [overviewTab, setOverviewTab] = useState<OverviewTab | null>(null);
  const [runNowTick, setRunNowTick] = useState(() => Date.now());
  const [draggingBotId, setDraggingBotId] = useState<string | null>(null);
  const [dragOverPinnedId, setDragOverPinnedId] = useState<string | null>(null);
  const [dragOverZone, setDragOverZone] = useState<'pinned' | 'recent' | null>(null);
  const [openMsgMenuId, setOpenMsgMenuId] = useState<string | null>(null);
  /** The menu opens upwards when the text box is too close below. */
  const [msgMenuUp, setMsgMenuUp] = useState(false);
  const toggleMsgMenu = (id: string, button: HTMLElement) => {
    const floor = scrollContainerRef.current?.getBoundingClientRect().bottom ?? window.innerHeight;
    setMsgMenuUp(floor - button.getBoundingClientRect().bottom < 290);
    setOpenMsgMenuId((cur) => (cur === id ? null : id));
  };
  const [pendingThreadIds, setPendingThreadIds] = useState<Set<string>>(new Set());
  const [pendingRoutineIds, setPendingRoutineIds] = useState<Set<string>>(new Set());
  const [pendingServerIds, setPendingServerIds] = useState<Set<string>>(new Set());
  const deleteTimers = useRef(new Map<string, { timer: number; toastId: string }>());
  const routineTimers = useRef(new Map<string, { timer: number; toastId: string }>());
  const serverTimers = useRef(new Map<string, { timer: number; toastId: string }>());
  /** Chats with a turn running now, across every bot; leads at work in the background; and both, for the bot list. */
  const { waiting: runningThreads, background: backgroundThreads, busy: busyThreads } = useWorkingThreads();
  const runningThreadsRef = useRef(runningThreads);
  runningThreadsRef.current = runningThreads;
  useDensity();

  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsSection, setSettingsSection] = useState<SettingsSection>('account');
  const [installOpen, setInstallOpen] = useState(false);
  /** Setup opened again after it was finished: only the connecting is left. */
  const [connectOnly, setConnectOnly] = useState(false);
  const openSetup = () => { setConnectOnly(Boolean(state?.settings.onboardingCompleted)); setInstallOpen(true); };
  const [newProjectOpen, setNewProjectOpen] = useState(false);
  const [botManagerBusy, setBotManagerBusy] = useState(false);
  const [manageMenuBotId, setManageMenuBotId] = useState<string | null>(null);
  const [confirmRemoveBotId, setConfirmRemoveBotId] = useState<string | null>(null);
  const [manageView, setManageView] = useState<'list' | 'grid'>(() => {
    try {
      return localStorage.getItem('nimbus.layout.manageView') === 'grid' ? 'grid' : 'list';
    } catch {
      return 'list';
    }
  });
  const setPersistedManageView = (next: 'list' | 'grid') => {
    setManageView(next);
    try {
      localStorage.setItem('nimbus.layout.manageView', next);
    } catch {
      // ignore storage errors
    }
  };
  const [shareBotId, setShareBotId] = useState<string | null>(null);
  const [libraryOpen, setLibraryOpen] = useState(false);
  const [botsInitialTab, setBotsInitialTab] = useState<BotsTab>('library');
  const [mascotPopoverBotId, setMascotPopoverBotId] = useState<string | null>(null);
  const mascotPopoverRef = useRef<HTMLDivElement>(null);
  const mascotPortalRef = useRef<HTMLDivElement>(null);
  const [addMcpOpen, setAddMcpOpen] = useState(false);
  const [teachModalOpen, setTeachModalOpen] = useState(false);
  const [teachModalMode, setTeachModalMode] = useState<TeachModalMode>('start');
  const [teachStatus, setTeachStatus] = useState<TeachSessionStatus | null>(null);
  const [teachPerms, setTeachPerms] = useState<TeachPermissionsStatus | null>(null);
  const [teachDraft, setTeachDraft] = useState<TeachSkillDraft | null>(null);
  const [teachEditingSkillName, setTeachEditingSkillName] = useState<string | null>(null);
  const [teachBusy, setTeachBusy] = useState(false);
  const [teachError, setTeachError] = useState<string | null>(null);
  const [skillsVersion, setSkillsVersion] = useState(0);
  const teachMicRef = useRef<TeachMicController | null>(null);
  const teachPausedRef = useRef(false);
  const teachStartMsRef = useRef(0);

  const bottomRef = useRef<HTMLDivElement>(null);
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const messageListRef = useRef<HTMLDivElement>(null);
  const composerDockRef = useRef<HTMLDivElement>(null);
  const botListRef = useRef<HTMLElement>(null);
  const [composerHeight, setComposerHeight] = useState(96);
  const stickToBottomRef = useRef(true);
  const [showLatestBtn, setShowLatestBtn] = useState(false);
  const composerRef = useRef<HTMLTextAreaElement>(null);
  const dragDepthRef = useRef(0);
  const [modelBusy, setModelBusy] = useState(false);
  const historySearchRef = useRef<HTMLInputElement>(null);
  const historyToggleRef = useRef<HTMLButtonElement>(null);
  const themePickerRef = useRef<HTMLDivElement>(null);
  const inspectorRef = useRef<HTMLDivElement>(null);

  const [reportId, setReportId] = useState<string | null>(null);
  // Exit motion: these stay mounted for a beat after closing so they can fade out (src/lib/motion.ts)
  const drawerPresence = usePresence(Boolean(drawerTab));
  const shownDrawerTab = useLastDefined(drawerTab);
  const reportPresence = usePresence(Boolean(reportId));
  const shownReportId = useLastDefined(reportId);
  const deletePresence = usePresence(Boolean(confirmDeleteBot));
  const shownConfirmDelete = useLastDefined(confirmDeleteBot);
  const [stubThreads, setStubThreads] = useState<ThreadWithBranch[]>([]);
  const [activeStubThreadId, setActiveStubThreadId] = useState<string | null>(null);
  const wasRunningByThreadRef = useRef<Record<string, boolean>>({});
  const runStartMsgCountRef = useRef<Record<string, number>>({});
  const savedRunUserMsgIdRef = useRef<Record<string, string>>({});
  const showToast = (msg: string) => {
    pushToast({ text: msg });
  };

  useEffect(() => {
    teachPausedRef.current = teachStatus?.state === 'paused';
    if (teachStatus?.state === 'recording') {
      teachStartMsRef.current = Date.now() - (teachStatus.elapsedMs || 0);
      const id = window.setInterval(() => {
        setTeachStatus((cur) =>
          cur && cur.state === 'recording'
            ? { ...cur, elapsedMs: Math.max(0, Date.now() - teachStartMsRef.current) }
            : cur,
        );
      }, 1000);
      return () => window.clearInterval(id);
    }
  }, [teachStatus?.state]);

  const flushTeachMic = async () => {
    const mic = teachMicRef.current;
    teachMicRef.current = null;
    if (!mic || !window.nimbus?.teachAttachAudio) return undefined;
    try {
      const segments = mic.stopAndFlush();
      if (segments.length) {
        const res = await window.nimbus.teachAttachAudio({ segments });
        return res?.transcript;
      }
    } catch {
      /* optional narration failure should never block saving */
    }
    return undefined;
  };

  useEffect(() => {
    if (!window.nimbus) return;
    void window.nimbus.getTeachStatus?.().then((st) => st && setTeachStatus(st)).catch(() => {});
    const offStatus = window.nimbus.onTeachStatus?.((st) => {
      setTeachStatus(st);
      if (st.state === 'idle') {
        teachMicRef.current?.cancel();
        teachMicRef.current = null;
      }
    });
    const offStopReq = window.nimbus.onTeachStopRequested?.(() => {
      void (async () => {
        setTeachModalMode('analyzing');
        setTeachModalOpen(true);
        const transcript = await flushTeachMic();
        const res = await window.nimbus?.teachStop?.({ transcript });
        if (res?.ok && res.draft) {
          setTeachDraft(res.draft);
          setTeachEditingSkillName(null);
          setTeachError(null);
          setTeachModalMode('review');
          setTeachModalOpen(true);
        } else if (res && !res.ok) {
          setTeachModalOpen(false);
          showToast(res.error || 'Could not draft skill.');
        }
      })();
    });
    const offDraftReady = window.nimbus.onTeachDraftReady?.((res) => {
      if (res?.ok && res.draft) {
        setTeachDraft(res.draft);
        setTeachEditingSkillName(null);
        setTeachError(null);
        setTeachModalMode('review');
        setTeachModalOpen(true);
      } else if (res && !res.ok) {
        setTeachModalOpen(false);
        showToast(res.error || 'Could not draft skill.');
      }
    });
    return () => {
      offStatus?.();
      offStopReq?.();
      offDraftReady?.();
    };
  }, []);

  const refreshTeachPermissions = async () => {
    if (!window.nimbus?.getTeachPermissions) return;
    const p = await window.nimbus.getTeachPermissions().catch(() => null);
    if (p) setTeachPerms(p);
  };

  const handleStopTeach = async () => {
    if (!window.nimbus?.teachStop) return;
    setTeachBusy(true);
    setTeachError(null);
    setTeachModalMode('analyzing');
    setTeachModalOpen(true);
    try {
      const transcript = await flushTeachMic();
      const res = await window.nimbus.teachStop({ transcript });
      if (res?.ok && res.draft) {
        setTeachDraft(res.draft);
        setTeachEditingSkillName(null);
        setTeachModalMode('review');
      } else {
        setTeachModalOpen(false);
        showToast(res?.error || 'No actions were captured.');
      }
    } finally {
      setTeachBusy(false);
    }
  };

  const openTeachStartOrStop = () => {
    if (teachStatus?.state === 'recording' || teachStatus?.state === 'paused') {
      void handleStopTeach();
      return;
    }
    setTeachEditingSkillName(null);
    setTeachDraft(null);
    setTeachError(null);
    setTeachModalMode('start');
    setTeachModalOpen(true);
    void refreshTeachPermissions();
  };

  const openEditExistingSkill = async (skill: BotSkill) => {
    const bare = skill.name.replace(/^nimbus-/, '');
    const meta = skill.meta;
    const draft: TeachSkillDraft = meta
      ? {
          name: bare.replace(/-/g, ' '),
          slug: bare,
          useWhen: meta.useWhen || skill.description,
          parameters: meta.parameters || [],
          steps: meta.steps || [],
          successCheck: meta.successCheck || 'Verify the final result matches the goal.',
          stopRules: meta.stopRules || ['Ask before sending, deleting, paying, or publishing.'],
          deleteRawOnSave: false,
        }
      : {
          name: bare.replace(/-/g, ' '),
          slug: bare,
          useWhen: skill.description,
          parameters: [],
          steps: [
            {
              id: 'step_1',
              intent: skill.body,
              action: 'other',
              expectedState: 'Skill finishes cleanly',
            },
          ],
          successCheck: 'Verify the final result matches the goal.',
          stopRules: ['Ask before sending, deleting, paying, or publishing.'],
          deleteRawOnSave: false,
        };
    setTeachEditingSkillName(skill.name);
    setTeachDraft(draft);
    setTeachError(null);
    setTeachModalMode('review');
    setTeachModalOpen(true);
  };

  const handleProposeSkillFix = async (skillName: string) => {
    if (!activeThread?.id || !window.nimbus?.proposeSkillFix) return;
    setTeachBusy(true);
    setTeachError(null);
    setTeachModalMode('analyzing');
    setTeachModalOpen(true);
    try {
      const res = await window.nimbus.proposeSkillFix({ skillName, threadId: activeThread.id });
      if (res?.ok && res.draft) {
        setTeachEditingSkillName(skillName);
        setTeachDraft(res.draft);
        setTeachModalMode('review');
      } else {
        setTeachModalOpen(false);
        showToast(res?.error || 'Could not draft a skill update.');
      }
    } finally {
      setTeachBusy(false);
    }
  };

  /** Antigravity is missing or signed out: nothing sent now can be answered, so say so before it is sent. */
  const cannotAnswer = Boolean(
    state && ['antigravity-pro', 'cli-agy'].includes(state.settings.provider) &&
    antigravity && !antigravity.conversationServiceReady && (antigravity.signedOut || (!antigravity.agyInstalled && !antigravity.agyPath)),
  );
  // Signed in somewhere else meanwhile (a browser, a terminal): the line goes by itself
  useEffect(() => {
    const api = window.nimbus;
    if (!cannotAnswer || !api) return;
    const look = () => { void api.getAntigravityStatus().then((s) => { if (s) setAntigravity(s); }).catch(() => {}); };
    const off = api.onAntigravityAccount?.(look);
    window.addEventListener('focus', look);
    return () => { off?.(); window.removeEventListener('focus', look); };
  }, [cannotAnswer]);
  const showActionError = (msg: string) => {
    // The line above the text box already says it, with the button to fix it
    if (cannotAnswer && /antigravity/i.test(msg)) return;
    const lower = msg.toLowerCase();
    if (/antigravity.*(not installed|could not start)|could not start antigravity/.test(lower)) {
      pushToast({ text: 'Antigravity isn’t set up yet, so your bots can’t answer.', tone: 'danger', durationMs: 12000, action: { label: 'Set up', onClick: () => openSetup() } });
      return;
    }
    if (/antigravity.*not running|launch antigravity|antigravity isn|start antigravity|sign in to antigravity|not answering/.test(lower)) {
      pushToast({
        text: msg,
        tone: 'danger',
        durationMs: 7000,
        action: { label: /sign in/.test(lower) ? 'Sign in' : 'Connect', onClick: () => { void window.nimbus?.launchAntigravity(); } },
      });
      return;
    }
    if (/not connected|connect|session|mcp/.test(lower)) {
      pushToast({
        text: msg,
        tone: 'danger',
        durationMs: 7000,
        action: { label: 'Reconnect', onClick: () => { void handleRegisterAntigravity(); } },
      });
      return;
    }
    pushToast({ text: msg, tone: 'danger', durationMs: 6000 });
  };

  const useEngine = async (id: ProviderId) => {
    if (!window.nimbus || !state) return;
    setModelBusy(true);
    try {
      const settings = await window.nimbus.updateSettings(switchEngine(id, state.settings.model));
      setState((current) => current ? { ...current, settings } : current);
      showToast(`Bots run on ${id === 'cli-codex' ? 'ChatGPT' : 'Antigravity'}`);
    } catch { showToast('Could not switch. Try again.'); }
    finally { setModelBusy(false); }
  };

  const refreshAccounts = async () => {
    const api = window.nimbus;
    if (!api) return;
    const [agy, bot, gpt, gptUsage] = await Promise.all([
      api.getAntigravityStatus().catch(() => null),
      api.getAntigravityBotStatus().catch(() => null),
      api.chatgptStatus?.().catch(() => null),
      api.chatgptUsage?.().catch(() => null),
    ]);
    if (agy) setAntigravity(agy);
    if (bot) {
      setPlanConnected(Boolean(bot.connected));
      setPlanUsage(bot.planUsage ?? null);
      setAccountEmail(typeof bot.account?.email === 'string' ? bot.account.email : '');
    }
    if (gpt) setChatgptAccount(gpt);
    setChatgptUsage(gptUsage ?? null);
  };

  const openSettings = (sec: SettingsSection = 'account') => {
    setSettingsSection(sec);
    setSettingsOpen(true);
  };

  // "Connect Gmail" and other nimbus://connect/… links in a reply open Tools & MCP, where apps are connected
  useEffect(() => {
    const onNavigate = (e: Event) => {
      const url = String((e as CustomEvent<string>).detail || '');
      if (url.startsWith('nimbus://connect/')) openSettings('mcp');
      else if (url.startsWith('nimbus://report/')) setReportId(decodeURIComponent(url.slice('nimbus://report/'.length)));
    };
    window.addEventListener('nimbus:navigate', onNavigate);
    return () => window.removeEventListener('nimbus:navigate', onNavigate);
  }, []);

  useEffect(() => {
    const api = window.nimbus;
    if (!api?.getAntigravityBotStatus) {
      setPlanConnected(false);
      return;
    }
    let cancel = false;
    const pull = () => {
      void api.getAntigravityBotStatus().then((s) => {
        if (cancel || !s) return;
        setPlanConnected(Boolean(s.connected));
        setPlanUsage(s.planUsage ?? null);
        setAccountEmail(typeof s.account?.email === 'string' ? s.account.email : '');
      }).catch(() => {
        if (!cancel) setPlanConnected(false);
      });
    };
    pull();
    const id = window.setInterval(pull, 60_000);
    window.addEventListener('focus', pull);
    const offAccount = api.onAntigravityAccount?.(pull);
    return () => {
      cancel = true;
      offAccount?.();
      window.clearInterval(id);
      window.removeEventListener('focus', pull);
    };
  }, []);

  useEffect(() => { saveDrawerTab(drawerTab); }, [drawerTab]);
  useEffect(() => { saveDrawerWidth(drawerWidth); }, [drawerWidth]);

  useEffect(() => {
    if (!botContextMenu) return;
    const close = () => setBotContextMenu(null);
    const onDown = (e: MouseEvent) => {
      // The ⋯ button toggles the menu itself; closing here too would reopen it on the same click
      if ((e.target as Element | null)?.closest?.('[data-bot-menu-btn]')) return;
      if (botContextMenuRef.current && !botContextMenuRef.current.contains(e.target as Node)) {
        setBotContextMenu(null);
      }
    };
    document.addEventListener('mousedown', onDown);
    window.addEventListener('blur', close);
    window.addEventListener('resize', close);
    return () => {
      document.removeEventListener('mousedown', onDown);
      window.removeEventListener('blur', close);
      window.removeEventListener('resize', close);
    };
  }, [botContextMenu]);

  useEffect(() => {
    if (!state) return;
    const workingBotIds = new Set<string>();
    for (const bot of state.projects) {
      if (botStatus(bot.id, state.threads, busyThreads).status === 'working') {
        workingBotIds.add(bot.id);
      }
    }
    setBotRunStartedAt((prev) => {
      let changed = false;
      const next: Record<string, number> = {};
      const now = Date.now();
      for (const id of workingBotIds) {
        if (prev[id]) next[id] = prev[id];
        else { next[id] = now; changed = true; }
      }
      if (Object.keys(prev).length !== Object.keys(next).length) changed = true;
      return changed ? next : prev;
    });

    if (workingBotIds.size === 0) return;
    setRunNowTick(Date.now());
    const id = window.setInterval(() => setRunNowTick(Date.now()), 15_000);
    return () => window.clearInterval(id);
  }, [state, busyThreads]);

  // Close message "⋯" action menu on outside click or Escape
  useEffect(() => {
    if (!openMsgMenuId) return;
    const onDown = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      if (target?.closest(`[data-msg-menu-wrap="${CSS.escape(openMsgMenuId)}"]`)) return;
      setOpenMsgMenuId(null);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setOpenMsgMenuId(null);
      }
    };
    document.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [openMsgMenuId]);

  useEffect(() => {
    if (!mascotPopoverBotId) return;
    const onDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (mascotPortalRef.current?.contains(target)) return;
      if (mascotPopoverRef.current && !mascotPopoverRef.current.contains(target)) {
        setMascotPopoverBotId(null);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setMascotPopoverBotId(null);
      }
    };
    document.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [mascotPopoverBotId]);

  useEffect(() => {
    // Closing the window during the undo time still finishes the deletes the user asked for.
    const flush = () => {
      for (const [id, { timer }] of deleteTimers.current) { window.clearTimeout(timer); void window.nimbus?.deleteThread(id); }
      for (const [id, { timer }] of routineTimers.current) { window.clearTimeout(timer); void window.nimbus?.removeRoutine(id); }
      deleteTimers.current.clear();
      routineTimers.current.clear();
    };
    window.addEventListener('pagehide', flush);
    return () => window.removeEventListener('pagehide', flush);
  }, []);

  useEffect(() => () => {
    for (const { timer, toastId } of deleteTimers.current.values()) { window.clearTimeout(timer); dismissToast(toastId); }
    for (const { timer, toastId } of routineTimers.current.values()) { window.clearTimeout(timer); dismissToast(toastId); }
    for (const { timer, toastId } of serverTimers.current.values()) { window.clearTimeout(timer); dismissToast(toastId); }
  }, []);

  useEffect(() => {
    const api = window.nimbus;
    if (!api) { setBootstrapError('Open the Nimbus desktop app to continue.'); return; }

    let live = true;
    let retry: number | undefined;
    setBootstrapError('');
    const timeout = window.setTimeout(() => { if (live) setBootstrapError('Nimbus is taking longer to open. Try again.'); }, 12000);
    api.getBootstrap().then((data: NimbusBootstrap) => {
      if (!live) return;
      window.clearTimeout(timeout);
      if (!data.state?.projects?.length || !data.mcp || !data.mascotState) {
        // Once more on its own first: right after an update or a slow start the answer can come up short
        if (bootstrapAttempt < 2) { retry = window.setTimeout(() => setBootstrapAttempt((n) => n + 1), 1500); return; }
        setBootstrapError('Nimbus could not open your bots. Try again, or reopen the app.');
        return;
      }
      setBootstrapError('');
      setState(data.state);
      setMcp(data.mcp);
      setAgents(data.agents);
      setCliAgents(data.cliAgents || []);
      setGateway(data.gateway || null);
      setModelCatalog(data.modelCatalog);
      setMascotState(data.mascotState);
      if (data.antigravity) setAntigravity(data.antigravity);
      if (data.install) setInstallStatus(data.install);
      setPermissions(data.permissions);
      setHotkeyStatus(data.hotkeyStatus);
      setPlatform(data.platform);
      if (!data.state.settings.onboardingCompleted) {
        setInstallOpen(true);
      }
    }).catch(() => {
      if (!live) return;
      window.clearTimeout(timeout);
      if (bootstrapAttempt < 2) { retry = window.setTimeout(() => setBootstrapAttempt((n) => n + 1), 1500); return; }
      setBootstrapError('Nimbus could not open. Try again, or reopen the app.');
    });

    const unsubs = [
      api.onAntigravityStatus?.((s) => { if (s) setAntigravity(s); }) ?? (() => {}),
      ...(api.onBootstrapExtras
        ? [
            api.onBootstrapExtras((extras) => {
              if (!live) return;
              if (extras.modelCatalog) setModelCatalog(extras.modelCatalog);
              if (extras.cliAgents) setCliAgents(extras.cliAgents);
              if (extras.antigravity) setAntigravity(extras.antigravity);
              if (extras.install) setInstallStatus(extras.install);
            }),
          ]
        : []),
      api.onStateUpdate((s) => setState({ ...s })),
      api.onMcpStatus((snap) => setMcp({ ...snap })),
      api.onMascotState((ms) => setMascotState({ ...ms })),
      api.onOrchestratorEvent((ev) => {
        if (ev.type === 'lead_ack' && ev.threadId) inFlightThreadsRef.current.delete(ev.threadId);
      }),
    ];
    return () => { live = false; window.clearTimeout(timeout); window.clearTimeout(retry); unsubs.forEach((u) => u()); };
  }, [bootstrapAttempt]);

  const activeBot = state?.projects.find((p) => p.id === state.activeProjectId) || state?.projects[0];
  // The empty-chat home, header, composer, and rail reflect each bot's customized mascot look and name.
  const allMascotLooks = useAllMascotLooks();
  const activeLook = useMascotLook(activeBot?.id);
  const chatColors = useChatColors(activeBot?.id);
  const displayNameOf = (bot: { id: string; name: string }) => allMascotLooks[bot.id]?.name || bot.name;
  const commitBotRename = async (bot: { id: string; name: string }) => {
    const cur = renamingBot;
    if (!cur || cur.id !== bot.id) return;
    setRenamingBot(null);
    const next = cur.value.trim();
    if (!next || next === displayNameOf(bot)) return;
    try {
      if (allMascotLooks[bot.id]?.name) setMascotLook(bot.id, { name: next });
      await window.nimbus?.updateProject(bot.id, { name: next });
    } catch {
      showToast('Could not rename this bot. Try again.');
    }
  };
  const allThreads: ThreadWithBranch[] = React.useMemo(() => {
    const real = ((state?.threads || []) as ThreadWithBranch[]);
    const realIds = new Set(real.map((t) => t.id));
    return [...real, ...stubThreads.filter((t) => !realIds.has(t.id))];
  }, [state?.threads, stubThreads]);
  // Team chats have a place of their own; they are never a bot's ordinary chat
  const botThreads = useMemo(() => allThreads.filter((t) => t.projectId === activeBot?.id && !t.team), [allThreads, activeBot?.id]);
  const singleStreamMode = state?.settings.singleStreamMode !== false;
  const primaryBotThread = activeBot?.primaryThreadId
    ? botThreads.find((t) => t.id === activeBot.primaryThreadId)
    : undefined;
  const activeThread: ThreadWithBranch | undefined =
    (activeStubThreadId ? botThreads.find((t) => t.id === activeStubThreadId) : undefined) ||
    allThreads.find((t) => t.id === state?.activeThreadId && t.projectId === activeBot?.id) ||
    primaryBotThread ||
    botThreads[0];
  const activeThreadId = activeThread?.id;
  const activeTeam = activeThread?.team ? state?.teamChats?.find((t) => t.id === activeThread.team!.id) : undefined;
  const groupThread = activeThread?.team?.role === 'group' ? activeThread : undefined;
  const activeTeamLive = Boolean(groupThread && teamLive(activeTeam));
  const unreadReplyId = activeThread?.unread?.kind === 'reply' ? activeThread.unread.messageId : undefined;
  const firstUnreadId = activeThread?.unread?.kind === 'reply' ? activeThread.unread.firstId ?? activeThread.unread.messageId : undefined;
  // Where the replies you have not seen start: kept while this chat stays open, since opening it marks them read.
  // A reply that lands while you are watching is not new to you.
  const [newFrom, setNewFrom] = useState<{ messageId: string; several: boolean } | null>(null);
  const [newAbove, setNewAbove] = useState(false);
  const lastSeenThreadRef = useRef<string | undefined>(undefined);
  useEffect(() => {
    const opened = lastSeenThreadRef.current !== activeThreadId;
    lastSeenThreadRef.current = activeThreadId;
    if (opened) setNewAbove(false);
    if (firstUnreadId && (opened || !document.hasFocus())) setNewFrom({ messageId: firstUnreadId, several: firstUnreadId !== unreadReplyId });
    else if (opened) setNewFrom(null);
  }, [activeThreadId, firstUnreadId, unreadReplyId]);
  useEffect(() => {
    if (!activeThreadId || !unreadReplyId || settingsOpen) return;
    const readVisibleReply = () => {
      if (document.hasFocus() && document.visibilityState === 'visible') {
        void window.nimbus?.setThreadUnread(activeThreadId, false, unreadReplyId).catch(console.error);
      }
    };
    readVisibleReply();
    window.addEventListener('focus', readVisibleReply);
    document.addEventListener('visibilitychange', readVisibleReply);
    return () => {
      window.removeEventListener('focus', readVisibleReply);
      document.removeEventListener('visibilitychange', readVisibleReply);
    };
  }, [activeThreadId, unreadReplyId, settingsOpen]);

  const unreadByBot = React.useMemo(() => {
    const latest = new Map<string, Thread>();
    for (const thread of state?.threads ?? []) {
      if (!thread.unread || thread.team || metadata[thread.id]?.archived || pendingThreadIds.has(thread.id)) continue;
      const current = latest.get(thread.projectId);
      if (!current || thread.updatedAt > current.updatedAt) latest.set(thread.projectId, thread);
    }
    return latest;
  }, [state?.threads, metadata, pendingThreadIds]);

  const parentThread: ThreadWithBranch | null = activeThread?.parentThreadId
    ? allThreads.find((t) => t.id === activeThread.parentThreadId) || null
    : null;
  const activeDraftKey = draftKeyFor(activeThread?.id, activeBot?.id);
  const activeDraft = getDraft(draftsByKey, activeDraftKey);
  const promptInput = activeDraft.text;
  const pendingFiles = activeDraft.files;
  const setPromptInput = (next: string | ((current: string) => string), key = activeDraftKey) => {
    setDraftsByKey((cur) => updateDraftText(cur, key, next));
  };
  const setPendingFiles = (
    next: FileAttachment[] | ((current: FileAttachment[]) => FileAttachment[]),
    key = activeDraftKey,
  ) => {
    setDraftsByKey((cur) => updateDraftFiles(cur, key, next));
  };
  const setQuote = (quote: string, key = activeDraftKey) => setDraftsByKey((cur) => updateDraftQuote(cur, key, quote));
  const askAbout = (text: string) => {
    setQuote(cleanQuote(text));
    requestAnimationFrame(() => composerRef.current?.focus());
  };
  const readingId = useReading();
  useEffect(() => stopReading, [activeThread?.id]);
  const [find, setFind] = useState({ open: false, key: 0 });
  const isThreadRunning = (threadId?: string | null) =>
    Boolean(
      threadId &&
        (inFlightThreadsRef.current.has(threadId) ||
          runsByThread[threadId]?.running ||
          runningThreadsRef.current.has(threadId)),
    );
  const unifiedStream = useMemo(() => resolveUnifiedBotStream({
    singleStreamMode,
    activeThread,
    primaryThreadId: primaryBotThread?.id,
    botThreads,
    isThreadRunning: (id) => Boolean(id && runningThreads.has(id)),
  }), [singleStreamMode, activeThread, primaryBotThread?.id, botThreads, runningThreads]);
  const messages = useMemo(() => unifiedStream.messages.filter(
    (m) => !(m.role === 'user' && isReplyRewritePrompt(m.content || '')) && m.kind !== 'compaction',
  ), [unifiedStream.messages]);
  const handoffs = useMemo(() => handoffLines(messages, unifiedStream.messageThreadIds), [messages, unifiedStream.messageThreadIds]);
  const handoffsById = useMemo(() => new Map(state?.handoffs?.map((handoff) => [handoff.id, handoff])), [state?.handoffs]);
  const threadsById = useMemo(() => new Map(allThreads.map((thread) => [thread.id, thread])), [allThreads]);
  const liveRunThreadId = unifiedStream.liveThreadId;
  const activeRunState = liveRunThreadId ? runsByThread[liveRunThreadId] : undefined;
  /** What a working bot is doing right now, for the bot list ("Reading recorder.ts"); '' when unknown. */
  const botLiveLine = (threadId: string | null): string => {
    if (!threadId) return '';
    const run = runsByThread[threadId] ?? backgroundRuns[threadId];
    if (!run?.running) return backgroundJob(threadsById.get(threadId))?.orchestration?.antigravity?.now ?? '';
    const request = threadsById.get(threadId)?.messages.findLast((m) => m.role === 'user');
    const prompt = request?.handoff?.event === 'received'
      ? handoffWords(request.content, request.handoff)
      : run.optimisticUserText || request?.content || '';
    return liveProgressLine({ checklist: run.trace?.checklist, steps: run.trace?.steps, prompt });
  };
  const isRunning = Boolean(
    activeRunState?.running ||
      (liveRunThreadId && (inFlightThreadsRef.current.has(liveRunThreadId) || runningThreads.has(liveRunThreadId))),
  );
  // A lead bot at work in the background: the chat stays free to type in, but never silent
  const backgroundRun = !isRunning && activeThread?.id ? backgroundRuns[activeThread.id] : undefined;
  const isLive = isRunning || Boolean(backgroundRun);
  const liveRun = backgroundRun ?? activeRunState;
  const liveTrace = liveRun?.trace ?? null;
  /** The opening of the reply being written; LiveReply shows all of it. */
  const liveStreamText = liveRun?.streamText ?? '';
  // Text the chat already showed live (the sent bubble, the streaming reply), so the saved copy
  // that replaces it does not play its entrance a second time
  const liveShownRef = useRef<{ user: string; assistant: string }>({ user: '', assistant: '' });
  const entranceByMsgIdRef = useRef<Map<string, string>>(new Map());
  const entranceFor = (msg: { id: string; role: string; content: string; createdAt: string }): string => {
    const known = entranceByMsgIdRef.current.get(msg.id);
    if (known !== undefined) return known;
    const fresh = Date.now() - new Date(msg.createdAt).getTime() < 8000;
    const shown = liveShownRef.current;
    const content = msg.content.trim();
    const wasLive = msg.role === 'user'
      ? Boolean(shown.user) && content.endsWith(shown.user)
      : Boolean(shown.assistant) && content.startsWith(shown.assistant);
    const cls = !fresh || wasLive || (msg.role === 'user' && isFlying(content)) ? '' : msg.role === 'user' ? 'nimbus-send-rise' : 'nimbus-reply-settle';
    entranceByMsgIdRef.current.set(msg.id, cls);
    return cls;
  };
  const optimisticUserText = activeRunState?.optimisticUserText ?? null;
  const optimisticFiles = activeRunState?.optimisticFiles ?? [];

  useEffect(() => {
    if (activeBot?.id && activeThread?.id) {
      saveLastThreadForBot(activeBot.id, activeThread.id);
    }
  }, [activeBot?.id, activeThread?.id]);

  const scheduleRemoveRoutine = (id: string) => {
    if (routineTimers.current.has(id)) return;
    const target = (state?.routines || []).find((r) => r.id === id);
    setPendingRoutineIds((ids) => new Set(ids).add(id));
    const restore = () => setPendingRoutineIds((ids) => { const next = new Set(ids); next.delete(id); return next; });
    const toastId = pushToast({
      text: `Deleted routine${target ? ` “${target.name}”` : ''}`,
      durationMs: 6000,
      action: {
        label: 'Undo',
        onClick: () => {
          const pending = routineTimers.current.get(id);
          if (!pending) return;
          window.clearTimeout(pending.timer);
          routineTimers.current.delete(id);
          restore();
        },
      },
    });
    const timer = window.setTimeout(async () => {
      routineTimers.current.delete(id);
      dismissToast(toastId);
      try {
        const removed = await window.nimbus?.removeRoutine(id);
        if (removed === false) throw new Error('Delete failed');
      } catch {
        restore();
        showActionError('Could not delete routine. Try again.');
      }
    }, 6000);
    routineTimers.current.set(id, { timer, toastId });
  };

  const scheduleRemoveServer = (id: string) => {
    if (serverTimers.current.has(id)) return;
    const target = mcp?.servers.find((s) => s.id === id);
    setPendingServerIds((ids) => new Set(ids).add(id));
    const restore = () => setPendingServerIds((ids) => { const next = new Set(ids); next.delete(id); return next; });
    const toastId = pushToast({
      text: `Removed app${target ? ` “${target.name}”` : ''}`,
      durationMs: 6000,
      action: {
        label: 'Undo',
        onClick: () => {
          const pending = serverTimers.current.get(id);
          if (!pending) return;
          window.clearTimeout(pending.timer);
          serverTimers.current.delete(id);
          restore();
        },
      },
    });
    const timer = window.setTimeout(async () => {
      serverTimers.current.delete(id);
      dismissToast(toastId);
      try {
        await window.nimbus?.removeMcpServer(id);
      } catch {
        restore();
        showActionError('Could not remove that app. Try again.');
      }
    }, 6000);
    serverTimers.current.set(id, { timer, toastId });
  };

  const closeHistory = () => { setHistoryOpen(false); historyToggleRef.current?.focus(); };
  const openHistory = (focusSearch = false) => {
    if (window.innerWidth < 1280) setDrawerTab(null);
    setHistoryOpen(true);
    if (focusSearch) {
      requestAnimationFrame(() => historySearchRef.current?.focus());
    }
  };
  const openPanel = (tab: InspectorTab) => {
    if (window.innerWidth < 1280) setHistoryOpen(false);
    setDrawerTab(tab);
  };
  const switchBot = async (id: string) => {
    if (creatingThread || !window.nimbus) throw new Error('Bot switching is unavailable');
    setActiveStubThreadId(null);
    const status = botStatus(id, state?.threads ?? [], busyThreads);
    const waitingThreadId = status.status === 'waiting' ? status.threadId : null;
    if (singleStreamMode) {
      const targetBot = state?.projects.find((p) => p.id === id);
      setState(await window.nimbus.setActive(id, waitingThreadId ?? targetBot?.primaryThreadId));
      return;
    }
    const nextThreadId = waitingThreadId ?? unreadByBot.get(id)?.id ?? loadLastThreadsByBot()[id];
    setState(await window.nimbus.setActive(id, nextThreadId));
  };
  /** To the bot above or below in the list, in the order it is on screen; round again at either end. */
  const stepBotRef = useRef<(step: 1 | -1) => void>(() => {});
  stepBotRef.current = (step) => {
    const ids = [...document.querySelectorAll<HTMLElement>('[data-bot-row-btn]')].map((el) => el.dataset.botRowBtn!);
    if (!ids.length || creatingThread) return;
    const at = activeThread?.team?.role === 'group' ? -1 : ids.indexOf(activeBot?.id ?? '');
    const next = ids[at < 0 ? (step > 0 ? 0 : ids.length - 1) : (at + step + ids.length) % ids.length];
    if (next === activeBot?.id && at >= 0) return;
    void switchBot(next).catch(() => showToast('Could not open this bot. Try again.'));
    document.querySelector(`[data-bot-row-btn="${CSS.escape(next)}"]`)?.scrollIntoView({ block: 'nearest' });
  };
  const createChat = async () => {
    if (creatingThread || !window.nimbus || !activeBot) return;
    if (singleStreamMode && window.nimbus.startNewTopic) {
      setCreatingThread(true);
      try {
        const res = await window.nimbus.startNewTopic(activeBot.id);
        if (res?.compacted) {
          showToast(`Saved “${res.card?.topic || 'earlier topic'}” to memory · fresh topic ready.`);
        } else {
          showToast('Already on a fresh topic.');
        }
        if (!historyPinned) setHistoryOpen(false);
        composerRef.current?.focus();
      } catch {
        showToast('Could not start a new topic. Try again.');
      } finally {
        setCreatingThread(false);
      }
      return;
    }
    setCreatingThread(true);
    try {
      setActiveStubThreadId(null);
      await window.nimbus.createThread(activeBot.id, 'New chat');
      if (!historyPinned) setHistoryOpen(false);
      composerRef.current?.focus();
    } catch { showToast('Could not create a chat. Try again.'); }
    finally { setCreatingThread(false); }
  };
  const selectChat = async (thread: Thread) => {
    if (stubThreads.some((t) => t.id === thread.id)) {
      setActiveStubThreadId(thread.id);
      return;
    }
    if (!window.nimbus) throw new Error('Nimbus is unavailable');
    setActiveStubThreadId(null);
    setState(await window.nimbus.setActive(thread.projectId, thread.id));
  };
  const workResult = useRef<{ threadId: string; messageId: string } | null>(null);
  const openWorkChat = async (threadId: string, messageId?: string) => {
    const thread = state?.threads.find((candidate) => candidate.id === threadId);
    if (!thread) {
      showToast('This chat is no longer available.');
      return;
    }
    try {
      workResult.current = messageId ? { threadId, messageId } : null;
      await selectChat(thread);
      setDrawerTab(null);
    } catch {
      workResult.current = null;
      showToast('Could not open the chat. Try again.');
    }
  };
  const scheduleDelete = (thread: Thread) => {
    if (stubThreads.some((t) => t.id === thread.id)) {
      setStubThreads((prev) => prev.filter((t) => t.id !== thread.id));
      if (activeStubThreadId === thread.id) setActiveStubThreadId(null);
      showToast(`Deleted “${threadTitle(thread, metadata[thread.id])}”`);
      return;
    }
    if (deleteTimers.current.has(thread.id)) return;
    if (isThreadRunning(thread.id)) { showToast('This chat is still working. Stop it first, then delete.'); return; }
    setPendingThreadIds((ids) => new Set(ids).add(thread.id));
    const restore = () => setPendingThreadIds((ids) => { const next = new Set(ids); next.delete(thread.id); return next; });
    const toastId = pushToast({
      text: `Deleted “${threadTitle(thread, metadata[thread.id])}”`, durationMs: 8000,
      action: { label: 'Undo', onClick: () => {
        const pending = deleteTimers.current.get(thread.id);
        if (!pending) return;
        window.clearTimeout(pending.timer);
        deleteTimers.current.delete(thread.id);
        restore();
      } },
    });
    const timer = window.setTimeout(async () => {
      deleteTimers.current.delete(thread.id);
      dismissToast(toastId);
      try {
        if (isThreadRunning(thread.id)) throw new Error('A reply is running');
        const deleted = await window.nimbus?.deleteThread(thread.id);
        if (!deleted) throw new Error('Delete failed');
        try { removeThreadMeta(thread.id); } catch { /* Stale metadata cannot restore a deleted chat. */ }
      } catch { restore(); showToast('Chat kept. Could not delete it; try again after any reply finishes.'); }
    }, 8000);
    deleteTimers.current.set(thread.id, { timer, toastId });
  };

  useEffect(() => {
    const shortcut = (event: KeyboardEvent) => {
      if (event.isComposing) return;
      if (event.key === 'Escape' && !event.ctrlKey && !event.metaKey && !event.altKey) {
        if (event.defaultPrevented) return;
        if (document.querySelector('[aria-modal="true"], dialog[open]')) return;
        if (botContextMenu) {
          event.preventDefault();
          setBotContextMenu(null);
          return;
        }
        if (document.querySelector('.nimbus-msg-menu')) return;
        if (historyOpen) {
          event.preventDefault();
          setHistoryOpen(false);
        } else if (drawerTab) {
          event.preventDefault();
          setDrawerTab(null);
        }
        return;
      }
      if ((event.ctrlKey || event.metaKey) && event.altKey && !event.shiftKey && (event.key === 'ArrowUp' || event.key === 'ArrowDown')) {
        if (document.querySelector('[aria-modal="true"], dialog[open]') || settingsOpen) return;
        event.preventDefault();
        stepBotRef.current(event.key === 'ArrowUp' ? -1 : 1);
        return;
      }
      if (!(event.ctrlKey || event.metaKey) || event.altKey) return;
      const key = event.key.toLowerCase();
      if (key === 'e' && event.shiftKey) {
        if (document.querySelector('[aria-modal="true"], dialog[open]') || settingsOpen) return;
        event.preventDefault();
        setOverviewTab(waitingCountRef.current ? 'for-you' : 'files');
        return;
      }
      if (key === 'b' && !event.shiftKey) {
        event.preventDefault();
        if (document.querySelector('[aria-modal="true"], dialog[open]')) return;
        toggleRailExpanded();
        return;
      }
      if (key === 'f' && !event.shiftKey) {
        if (document.querySelector('[aria-modal="true"], dialog[open]') || settingsOpen) return;
        event.preventDefault();
        openFind();
        return;
      }
      if (key === 'j' && !event.shiftKey) {
        if (singleStreamMode) return;
        event.preventDefault();
        if (document.querySelector('[aria-modal="true"], dialog[open]')) return;
        setHistoryOpen((prev) => {
          if (!prev && window.innerWidth < 1280) setDrawerTab(null);
          return !prev;
        });
        return;
      }
      if (key === '.' && !event.shiftKey) {
        event.preventDefault();
        if (document.querySelector('[aria-modal="true"], dialog[open]')) return;
        setDrawerTab((tab) => (tab ? null : 'mcp'));
        return;
      }
      if ((key === 'k' && !event.shiftKey) || (key === 'o' && event.shiftKey) || (key === 'p' && !event.shiftKey)) {
        event.preventDefault();
        if (document.querySelector('[aria-modal="true"], dialog[open]')) return;
        if (key === 'k') {
          if (singleStreamMode) setPaletteOpen(true);
          else openHistory(true);
        }
        else if (key === 'p') setPaletteOpen(true);
        else void createChat();
      }
    };
    window.addEventListener('keydown', shortcut);
    return () => window.removeEventListener('keydown', shortcut);
  // openFind changes every render; it reads only the chat on screen, which is listed here
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeBot?.id, activeThread?.id, activeThread?.messages.length, settingsOpen, drawerTab, creatingThread, historyPinned, historyOpen, botContextMenu, toggleRailExpanded, singleStreamMode]);

  useEffect(() => {
    const narrow = window.matchMedia('(max-width: 1279px)');
    const fit = () => { if (narrow.matches && drawerTab) setHistoryOpen(false); };
    fit(); narrow.addEventListener('change', fit);
    return () => narrow.removeEventListener('change', fit);
  }, [drawerTab]);

  useEffect(() => {
    if (!panelTarget || drawerTab !== 'agents') return;
    const heading = Array.from(inspectorRef.current?.querySelectorAll<HTMLElement>('button span') || [])
      .find((element) => element.textContent?.trim().toLowerCase() === panelTarget)?.closest('button');
    if (heading) { heading.scrollIntoView({ block: 'start' }); heading.focus({ preventScroll: true }); }
    setPanelTarget(null);
  }, [panelTarget, drawerTab]);

  // One follower glides the chat to the bottom for new turns and streamed text alike, so a
  // wrapping line eases into view instead of jumping (src/lib/motion.ts)
  const bottomFollower = React.useMemo(() => createBottomFollower(() => scrollContainerRef.current), []);
  const userScrollAtRef = useRef(0);
  useEffect(() => () => bottomFollower.stop(), [bottomFollower]);
  const scrollToBottom = React.useCallback((behavior: ScrollBehavior = 'auto') => {
    bottomFollower.follow(behavior === 'instant');
  }, [bottomFollower]);
  /** What slides when the chat changes: each message, the working row, and the text box (last). */
  const chatItems = () => [
    ...[...(messageListRef.current?.children ?? [])].filter((el) => !el.matches('[data-live], [aria-hidden]')),
    ...(messageListRef.current?.querySelectorAll('[data-working]') ?? []),
    ...(composerDockRef.current?.querySelectorAll('form') ?? []),
  ];
  // The user taking the wheel (or keys, or a finger) always wins over following
  const noteUserScroll = (e: React.WheelEvent | React.TouchEvent | React.KeyboardEvent) => {
    if ('key' in e && !['ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', 'Home', 'End', ' '].includes(e.key)) return;
    userScrollAtRef.current = performance.now();
    if (!('deltaY' in e) || e.deltaY < 0) bottomFollower.stop();
  };

  // A long chat opens with its latest messages; older ones join as you scroll up to them
  const [shownMessages, setShownMessages] = useState<{ threadId?: string; count: number }>({ count: MESSAGES_AT_FIRST });
  const shownCount = shownMessages.threadId === activeThread?.id ? shownMessages.count : MESSAGES_AT_FIRST;
  const fromBottomRef = useRef<number | null>(null);
  const showOlder = (count = shownCount + MESSAGES_MORE) => {
    const el = scrollContainerRef.current;
    if (el) fromBottomRef.current = el.scrollHeight - el.scrollTop;
    setShownMessages({ threadId: activeThread?.id, count });
  };
  /** Finding looks through the whole chat, so the older messages join first. */
  const openFind = () => {
    if (!unifiedStream.messages.length) return;
    if (shownCount < unifiedStream.messages.length) showOlder(unifiedStream.messages.length);
    setFind((f) => ({ open: true, key: f.key + 1 }));
  };
  useEffect(() => { setFind((f) => (f.open ? { ...f, open: false } : f)); }, [activeThread?.id]);
  // What you are reading stays where it is while older messages appear above it
  React.useLayoutEffect(() => {
    const el = scrollContainerRef.current;
    if (el && fromBottomRef.current !== null) el.scrollTop = el.scrollHeight - fromBottomRef.current;
    fromBottomRef.current = null;
  }, [shownCount]);
  // Too few to fill the window: nothing to scroll, so bring the older ones in at once
  useEffect(() => {
    const el = scrollContainerRef.current;
    if (el && el.clientHeight > 0 && el.scrollHeight < el.clientHeight + 900 && unifiedStream.messages.length > shownCount) showOlder();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeThread?.id, shownCount, unifiedStream.messages.length]);

  const handleStreamScroll = () => {
    const el = scrollContainerRef.current;
    if (!el) return;
    if (el.scrollTop < 900 && !bottomFollower.isAuto() && unifiedStream.messages.length > shownCount) showOlder();
    if (bottomFollower.isAuto() && performance.now() - userScrollAtRef.current > 250) return;
    const distFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    const nearBottom = distFromBottom <= 120;
    stickToBottomRef.current = nearBottom;
    setShowLatestBtn(!nearBottom);
    if (!nearBottom) setNewAbove(false);
  };

  // Opening a chat always jumps to the bottom and resumes following. Done before paint, so the
  // new chat never shows a frame at the old chat's scroll position; the list then fades up
  // (transform and opacity only, no remount, cheap for long chats).
  const switchedThreadRef = useRef<string | undefined>(undefined);
  React.useLayoutEffect(() => {
    const previous = switchedThreadRef.current;
    switchedThreadRef.current = activeThread?.id;
    if (workResult.current && workResult.current.threadId === activeThread?.id) return;
    stickToBottomRef.current = true;
    setShowLatestBtn(false);
    scrollToBottom('instant');
    const list = messageListRef.current;
    if (previous !== undefined && previous !== activeThread?.id && list && !prefersReducedMotion()) {
      list.animate(
        [{ opacity: 0, transform: 'translateY(6px)' }, { opacity: 1, transform: 'none' }],
        { duration: MOTION.base, easing: MOTION.easeEnter },
      );
    }
  }, [activeThread?.id, scrollToBottom]);

  useEffect(() => {
    const result = workResult.current;
    if (!result || result.threadId !== activeThread?.id || drawerTab) return;
    workResult.current = null;
    const target = document.getElementById(`message-${result.messageId}`);
    if (!target && shownCount < unifiedStream.messages.length && unifiedStream.messages.some((m) => m.id === result.messageId)) {
      workResult.current = result; // further up: show the whole chat, then go there
      setShownMessages({ threadId: activeThread?.id, count: Infinity });
      return;
    }
    if (!target) {
      scrollToBottom();
      return;
    }
    stickToBottomRef.current = false;
    target.scrollIntoView({ block: 'start' });
    target.focus({ preventScroll: true });
  }, [activeThread?.id, drawerTab, scrollToBottom, shownCount]);

  // New replies that start above what is on screen get a way up to where they begin
  useEffect(() => {
    if (!newFrom) return;
    const timer = window.setTimeout(() => {
      const box = scrollContainerRef.current;
      const el = document.getElementById(`message-${newFrom.messageId}`);
      const further = !el && unifiedStream.messages.some((m) => m.id === newFrom.messageId);
      setNewAbove(Boolean(box && stickToBottomRef.current && (further || (el && el.getBoundingClientRect().top < box.getBoundingClientRect().top - 8))));
    }, 300);
    return () => window.clearTimeout(timer);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [newFrom]);
  const jumpToNew = () => {
    if (!newFrom || !activeThread) return;
    setNewAbove(false);
    stickToBottomRef.current = false;
    bottomFollower.stop();
    const target = document.getElementById(`message-${newFrom.messageId}`);
    if (target) {
      target.scrollIntoView({ block: 'start', behavior: prefersReducedMotion() ? 'auto' : 'smooth' });
      target.focus({ preventScroll: true });
    } else {
      workResult.current = { threadId: activeThread.id, messageId: newFrom.messageId };
      setShownMessages({ threadId: activeThread.id, count: Infinity });
    }
  };

  // Follow new turns smoothly only when user is near the bottom.
  useEffect(() => {
    if (!stickToBottomRef.current) return;
    scrollToBottom(isLive && liveStreamText ? 'auto' : 'smooth');
  }, [activeThread?.messages.length, optimisticUserText, scrollToBottom]);

  // While streaming text, keep scroll pinned instantaneously when sticking.
  useEffect(() => {
    if (!stickToBottomRef.current) return;
    scrollToBottom('auto');
  }, [liveStreamText, liveTrace, scrollToBottom]);

  // Measure composer dock height + watch message list & composer height changes.
  useEffect(() => {
    if (typeof ResizeObserver === 'undefined') return;
    const dockEl = composerDockRef.current;
    const listEl = messageListRef.current;
    const isEmpty = !activeThread?.messages.length && !isRunning && !optimisticUserText;
    const observer = new ResizeObserver((entries) => {
      for (const entry of entries) {
        if (entry.target === dockEl && !isEmpty) {
          const nextH = Math.min(Math.ceil(entry.contentRect.height), 320);
          if (nextH > 0) setComposerHeight((prev) => (prev === nextH ? prev : nextH));
        }
      }
      if (stickToBottomRef.current) {
        scrollToBottom('auto');
      }
    });
    if (dockEl && !isEmpty) observer.observe(dockEl);
    if (listEl) observer.observe(listEl);
    return () => observer.disconnect();
  }, [activeThread?.id, activeThread?.messages.length, isRunning, optimisticUserText, scrollToBottom]);

  const attachFiles = (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    const added = attachmentsFrom(fileList, (f) => window.nimbus!.pathForFile(f as unknown as File));
    void keepFiles(added, window.nimbus?.keepAttached).then((kept) => setPendingFiles((prev) => [...prev, ...kept]));
    composerRef.current?.focus();
  };

  /** Something picked on screen joins this message as a picture. */
  const pointAtScreen = async () => {
    const res = await window.nimbus?.pointAtScreen?.('studio');
    if (res?.ok) setPendingFiles((prev) => [...prev, res.file]);
    else if (res?.error) pushToast({ tone: 'warning', text: res.error });
    composerRef.current?.focus();
  };

  /** Pasted files: real files keep their path; an image with no file is saved first, then attached. */
  const pasteFiles = async (files: File[]) => {
    const added: FileAttachment[] = [];
    for (const file of files) {
      let path = '';
      try {
        path = window.nimbus?.pathForFile(file) || '';
      } catch {
        path = '';
      }
      if (path) {
        added.push(...attachmentsFrom([file] as unknown as FileList, () => path));
        continue;
      }
      const why = whyNotPasteable(file.type, file.size);
      const saved = why || !window.nimbus?.savePasted ? null : await window.nimbus.savePasted(file.type, new Uint8Array(await file.arrayBuffer()));
      if (saved?.ok) added.push({ name: saved.name, path: saved.path, size: saved.size, ext: saved.name.split('.').pop()?.toLowerCase() || '' });
      else pushToast({ tone: 'warning', text: why || (saved && !saved.ok ? saved.error : 'Pasting images needs the Nimbus app.') });
    }
    if (added.length) {
      const kept = await keepFiles(added, window.nimbus?.keepAttached);
      setPendingFiles((prev) => [...prev, ...kept]);
    }
    composerRef.current?.focus();
  };

  /** Starter prompt from setup, sent once the bot it was picked for is active (see effect below). */
  const [pendingStarter, setPendingStarter] = useState<{ prompt: string; threadId: string } | null>(null);
  useEffect(() => {
    if (!pendingStarter || activeThread?.id !== pendingStarter.threadId) return;
    const { prompt } = pendingStarter;
    setPendingStarter(null);
    void sendPrompt(prompt);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingStarter, activeThread?.id]);

  const threadMessages = activeThread?.messages || [];
  const latestVisibleAssistantIdx = React.useMemo(() => {
    for (let i = threadMessages.length - 1; i >= 0; i -= 1) {
      if (threadMessages[i].role !== 'assistant') continue;
      const prev = i > 0 ? threadMessages[i - 1] : null;
      const showDiv =
        !prev || new Date(threadMessages[i].createdAt).getTime() - new Date(prev.createdAt).getTime() > 15 * 60 * 1000;
      const hidden = !showDiv && i > 0 && threadMessages[i - 1].role === 'assistant';
      if (!hidden) return i;
    }
    return -1;
  }, [threadMessages]);

  const sendPrompt = async (
    customText?: string,
    {
      preserveDraft = false,
      projectId: overrideProjectId,
      threadId: overrideThreadId,
      replaceMessageId,
      rewriteMode,
      hideOptimisticUser = false,
    }: {
      preserveDraft?: boolean;
      projectId?: string;
      threadId?: string;
      replaceMessageId?: string;
      rewriteMode?: ReplyRewriteMode;
      hideOptimisticUser?: boolean;
    } = {},
  ) => {
    const targetProjectId = overrideProjectId ?? activeBot?.id;
    const targetThreadId = overrideThreadId ?? unifiedStream.replyTargetThreadId ?? activeThread?.id;
    const targetDraftKey = overrideThreadId ? draftKeyFor(overrideThreadId, targetProjectId) : activeDraftKey;
    const targetDraft = getDraft(draftsByKey, targetDraftKey);
    const quote = customText || preserveDraft ? '' : targetDraft.quote ?? '';
    const typed = (customText ?? targetDraft.text).trim();
    const rawText = typed || quote ? withQuote(typed || 'What about this?', quote) : '';
    const attachedFiles = preserveDraft ? [] : targetDraft.files;
    if (
      (!rawText && attachedFiles.length === 0) ||
      isThreadRunning(targetThreadId) ||
      modelBusy ||
      !window.nimbus
    ) {
      return;
    }

    const filesPrefix = preserveDraft ? '' : attachedFilesLine(attachedFiles);
    const finalPrompt = `${filesPrefix}${rawText || 'Inspect the attached file(s).'}`.trim();

    // The words lift off from where they are: the text box, or the button that says them
    if (!hideOptimisticUser) {
      const pressed = customText ? document.activeElement?.closest<HTMLElement>('main button') : null;
      launchMessage(rawText, pressed ?? composerRef.current);
    }
    if (!customText && !preserveDraft) {
      setPromptInput('', targetDraftKey);
      setQuote('', targetDraftKey);
    }
    if (!preserveDraft) setPendingFiles([], targetDraftKey);
    // Shown at once, as the saved message will show it: the files first, then the words
    const optimisticLabel = hideOptimisticUser ? '' : rawText || (attachedFiles.length ? 'Inspect the attached file(s).' : '');
    if (targetThreadId) {
      const targetThread = allThreads.find((t) => t.id === targetThreadId);
      runStartMsgCountRef.current[targetThreadId] = targetThread?.messages.length ?? 0;
      delete savedRunUserMsgIdRef.current[targetThreadId];
      inFlightThreadsRef.current.add(targetThreadId);
      showSent(targetThreadId, optimisticLabel, hideOptimisticUser ? [] : attachedFiles);
    }
    stickToBottomRef.current = true;
    setShowLatestBtn(false);
    requestAnimationFrame(() => scrollToBottom('smooth'));
    try {
      const result = await window.nimbus.runPrompt({
        prompt: finalPrompt,
        projectId: targetProjectId,
        threadId: targetThreadId,
        source: 'studio',
        ...(replaceMessageId ? { replaceMessageId, rewriteMode } : {}),
      });
      if (!result.ok) throw new Error(result.error || 'The reply failed');
    } catch (err: any) {
      if (!customText && !preserveDraft) {
        setPromptInput((current) => current || typed, targetDraftKey);
        if (quote) setQuote(quote, targetDraftKey);
      }
      if (!preserveDraft && attachedFiles.length > 0) {
        setPendingFiles((current) => [...attachedFiles, ...current], targetDraftKey);
      }
      const detail = err?.message || 'Could not complete the reply.';
      if (/antigravity/i.test(detail)) {
        showActionError(detail);
      } else {
        pushToast({
          text: detail,
          tone: 'danger',
          durationMs: 7000,
          action: {
            label: 'Retry',
            onClick: () => {
              void sendPrompt(rawText, {
                preserveDraft,
                projectId: targetProjectId,
                threadId: targetThreadId,
                replaceMessageId,
                rewriteMode,
                hideOptimisticUser,
              });
            },
          },
        });
      }
    } finally {
      if (targetThreadId) {
        inFlightThreadsRef.current.delete(targetThreadId);
        clearSent(targetThreadId);
      }
    }
  };

  const rewriteReply = (messageId: string, mode: ReplyRewriteMode) => {
    const request = buildReplyRewriteRequest(
      activeThread?.messages || [],
      messageId,
      mode,
      isThreadRunning(activeThread?.id) || modelBusy,
    );
    if (request) {
      void sendPrompt(request.prompt, {
        ...request,
        replaceMessageId: messageId,
        rewriteMode: mode,
        hideOptimisticUser: true,
      });
    }
  };

  /** A message while the bot works: it answers right away and takes it into the job. */
  const handleFollowUp = async () => {
    const threadId = liveRunThreadId ?? activeThread?.id;
    const key = activeDraftKey;
    const files = pendingFiles;
    const typed = promptInput.trim();
    const quote = activeDraft.quote ?? '';
    const text = typed || quote ? withQuote(typed || 'What about this?', quote) : '';
    if (!threadId || !window.nimbus || (!text && !files.length)) return;
    launchMessage(text, composerRef.current);
    setPromptInput('', key);
    setQuote('', key);
    setPendingFiles([], key);
    stickToBottomRef.current = true;
    setShowLatestBtn(false);
    try {
      const res = await window.nimbus.runPrompt({ prompt: `${attachedFilesLine(files)}${text || 'Look at the attached file(s).'}`.trim(), projectId: activeBot?.id, threadId, source: 'studio' });
      if (!res.ok) throw new Error(res.error || '');
    } catch {
      setPromptInput((cur) => cur || typed, key);
      if (quote) setQuote(quote, key);
      setPendingFiles((cur) => [...files, ...cur], key);
      showActionError('That message didn’t get through. Try again.');
    }
  };

  const handleStop = () => {
    const threadId = liveRunThreadId ?? activeThread?.id;
    window.nimbus?.cancelRun(threadId).then((res) => { if (res?.message) showToast(res.message); }).catch(() => showToast('Could not stop the reply. Try again.'));
  };

  const react = (threadId: string | undefined, messageId: string, reaction: string | null) => {
    const call = threadId && window.nimbus?.reactToMessage?.(threadId, messageId, reaction);
    if (!call) return;
    call.then((msg) => { if (!msg) showToast('This reply is no longer in the chat.'); }).catch(() => showToast('Could not save your reaction. Try again.'));
  };

  const handleBranch = async (messageId: string) => {
    if (!activeThread) return;
    try {
      const resolvedTitle = threadTitle(activeThread, metadata[activeThread.id]);
      const { newThreadId, stubThread } = await forkThread(activeThread, messageId, resolvedTitle);
      if (stubThread) {
        setStubThreads((prev) => [stubThread, ...prev]);
        setActiveStubThreadId(stubThread.id);
      } else if (newThreadId && window.nimbus) {
        setActiveStubThreadId(null);
        setState(await window.nimbus.setActive(activeThread.projectId, newThreadId));
      }
      showToast('Branched chat');
      requestAnimationFrame(() => composerRef.current?.focus());
    } catch {
      showActionError('Could not branch this chat. Try again.');
    }
  };

  useEffect(() => {
    const threadId = activeThread?.id;
    if (!threadId) return;
    if (wasRunningByThreadRef.current[threadId] && !isRunning) delete savedRunUserMsgIdRef.current[threadId];
    wasRunningByThreadRef.current[threadId] = isRunning;
  }, [activeThread?.id, isRunning]);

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
      showToast(`Imported ${res.importedCount} connected app(s)`);
    } else {
      showToast(res.error || `No ${source === 'claude' ? 'Claude' : 'Antigravity'} app config found`);
    }
  };

  const handleSetAntigravityMcp = async (id: string, connected: boolean) => {
    if (!window.nimbus) return;
    setMcpBusyId(id);
    try {
      const res = await window.nimbus.setAntigravityMcp(id, connected);
      setAntigravity(res.status);
      setMcp(res.snapshot);
      const name = res.status.mcpOptions?.find((option) => option.id === id)?.name || 'App';
      showToast(res.ok ? (connected ? `${name} connected` : `${name} disconnected`) : (res.error || 'Could not change that app'));
    } catch {
      showToast('Could not change that app');
    } finally {
      setMcpBusyId(null);
    }
  };

  const orderedProjectsRef = useRef<Project[]>([]);
  const computeOrderedProjects = (projects: Project[], order: string[]): Project[] => {
    if (!order.length) return projects;
    const rank = new Map(order.map((id, i) => [id, i]));
    return [...projects].sort((a, b) => {
      const ra = rank.has(a.id) ? rank.get(a.id)! : Number.MAX_SAFE_INTEGER;
      const rb = rank.has(b.id) ? rank.get(b.id)! : Number.MAX_SAFE_INTEGER;
      return ra - rb;
    });
  };
  orderedProjectsRef.current = state ? computeOrderedProjects(state.projects, botOrder) : [];
  // Before anything is drawn, so a new bot is born with its own mascot
  const botIds = state?.projects.map((p) => p.id).join() ?? '';
  useMemo(() => assignCharacters((state?.projects ?? []).map((p) => ({ id: p.id, templateId: p.templateId }))), [botIds]);

  useEffect(() => {
    const updateGhost = () => {
      const s = railDragRef.current;
      if (!s || !s.active) return;
      if (s.moved && railGhostRef.current) {
        const targetX = s.latestX - s.offsetX;
        const targetY = s.latestY - s.offsetY;
        const vx = targetX - s.renderX;
        s.renderX += vx * 0.36;
        s.renderY += (targetY - s.renderY) * 0.36;
        s.tilt = s.tilt * 0.72 + Math.max(-10, Math.min(10, vx * 0.42)) * 0.28;
        railGhostRef.current.style.transform = `translate3d(${s.renderX.toFixed(1)}px, ${s.renderY.toFixed(1)}px, 0) translate(-50%, -50%) scale(1.06) rotate(${s.tilt.toFixed(2)}deg)`;
      }
      s.rafId = requestAnimationFrame(updateGhost);
    };

    const onMove = (e: PointerEvent) => {
      const s = railDragRef.current;
      if (!s || !s.active) return;
      s.latestX = e.clientX;
      s.latestY = e.clientY;
      const dx = e.clientX - s.startX;
      const dy = e.clientY - s.startY;
      const justStarted = !s.moved;
      if (justStarted) {
        if (Math.hypot(dx, dy) <= 6) return;
        s.moved = true;
        s.renderX = e.clientX - s.offsetX;
        s.renderY = e.clientY - s.offsetY;
        document.body.style.cursor = 'grabbing';
        setDraggingBotId(s.botId);
        setRailDrag({ botId: s.botId, targetIndex: 0 });
        if (s.rafId === null) s.rafId = requestAnimationFrame(updateGhost);
      }

      const navRect = botListRef.current?.getBoundingClientRect();
      const insideRail = navRect ? e.clientX >= navRect.left - 36 && e.clientX <= navRect.right + 56 : true;
      let nextZone: 'pinned' | 'recent' | null = null;
      let nextOverPinnedId: string | null = null;

      if (insideRail) {
        const pRect = pinnedZoneRef.current?.getBoundingClientRect();
        const rRect = recentZoneRef.current?.getBoundingClientRect();
        const pinnedCount = pinnedIdsRef.current.length;
        const pinBottom = pinnedCount === 0 && navRect
          ? Math.max(pRect?.bottom ?? 0, navRect.top + 76)
          : (pRect?.bottom ?? 0) + 12;

        if ((pRect || navRect) && e.clientY <= pinBottom) {
          nextZone = 'pinned';
          for (const id of pinnedIdsRef.current) {
            if (id === s.botId) continue;
            const el = botSlotRefs.current.get(id);
            if (!el) continue;
            const r = el.getBoundingClientRect();
            if (e.clientY < r.top + r.height / 2) {
              nextOverPinnedId = id;
              break;
            }
          }
        } else if (rRect && e.clientY >= rRect.top - 8) {
          nextZone = 'recent';
        }
      }

      if (s.zone !== nextZone) {
        s.zone = nextZone;
        setDragOverZone(nextZone);
      }
      if (s.overPinnedId !== nextOverPinnedId) {
        s.overPinnedId = nextOverPinnedId;
        setDragOverPinnedId(nextOverPinnedId);
      }
    };

    const onUp = () => {
      const s = railDragRef.current;
      if (!s || !s.active) return;
      if (s.rafId !== null) cancelAnimationFrame(s.rafId);
      document.body.style.cursor = '';
      railDragRef.current = null;
      setRailDrag(null);
      setDraggingBotId(null);
      setDragOverPinnedId(null);
      setDragOverZone(null);
      if (!s.moved) return;
      suppressBotClickUntilRef.current = Date.now() + 250;
      const curPinned = pinnedIdsRef.current;
      if (s.zone === 'pinned') {
        const list = curPinned.filter((id) => id !== s.botId);
        if (s.overPinnedId) {
          const toIdx = list.indexOf(s.overPinnedId);
          if (toIdx >= 0) list.splice(toIdx, 0, s.botId);
          else list.push(s.botId);
        } else {
          list.push(s.botId);
        }
        savePinnedBotIds(list);
      } else if (s.zone === 'recent' && curPinned.includes(s.botId)) {
        savePinnedBotIds(curPinned.filter((id) => id !== s.botId));
      }
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
    return () => {
      document.body.style.cursor = '';
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
      if (railDragRef.current?.rafId) cancelAnimationFrame(railDragRef.current.rafId);
    };
  }, []);

  useEffect(() => {
    const syncVisibility = () => {
      const inactive = document.hidden || !document.hasFocus();
      document.documentElement.classList.toggle('nimbus-window-hidden', inactive);
    };
    syncVisibility();
    document.addEventListener('visibilitychange', syncVisibility);
    window.addEventListener('blur', syncVisibility);
    window.addEventListener('focus', syncVisibility);
    return () => {
      document.removeEventListener('visibilitychange', syncVisibility);
      window.removeEventListener('blur', syncVisibility);
      window.removeEventListener('focus', syncVisibility);
      document.documentElement.classList.remove('nimbus-window-hidden');
    };
  }, []);

  if (!state || !mcp || !activeBot || !mascotState) {
    return (
      <div className="nimbus-splash h-full flex flex-col items-center justify-center gap-4 p-6 text-fg">
        <CloudMascotAvatar mood={bootstrapError ? 'idle' : 'thinking'} size={64} />
        <p role="status" className="text-sm text-fg-muted">{bootstrapError || 'Opening your bots…'}</p>
        {bootstrapError && <button onClick={() => setBootstrapAttempt(n => n + 1)} className="rounded-full border border-hairline px-4 py-2 text-sm hover:bg-hover focus-visible:ring-2 focus-visible:ring-accent">Try again</button>}
      </div>
    );
  }

  const accent = activeBot.accent || 'var(--accent)';
  const botDisplayName = activeLook?.name || activeBot.name;
  const botShortName = botDisplayName;
  const activeBotJob = botJobLine(activeBot);
  const activeStatus = botStatus(activeBot.id, state.threads, busyThreads);
  const isDriveMatch = (text?: string | null) =>
    Boolean(text && /\b(gdrive|google[\s_-]*drive)\b/i.test(text));
  const driveConnected = Boolean(
    antigravity?.integrations?.some(
      (i) => i.connected && (isDriveMatch(i.id) || isDriveMatch(i.name)),
    ) ||
      antigravity?.mcpOptions?.some(
        (o) =>
          o.connected &&
          (isDriveMatch(o.id) || isDriveMatch(o.name) || isDriveMatch(o.pluginId) || isDriveMatch(o.serverName)),
      ) ||
      mcp.servers.some(
        (s) => s.status === 'connected' && (isDriveMatch(s.id) || isDriveMatch(s.name)),
      ),
  );
  const handleTakeScreenshot = () => {
    const fallbackScreenshot = () => {
      if (!isRunning) {
        void sendPrompt('Take a screenshot of my screen.');
      } else {
        setPromptInput((cur) =>
          cur.trim() ? `${cur}\nTake a screenshot of my screen.` : 'Take a screenshot of my screen.',
        );
        composerRef.current?.focus();
      }
    };
    const osServer = mcp.servers.find((s) => s.id === 'nimbus-os-control' && s.status === 'connected');
    const captureTool = osServer?.tools?.find((t) => t.name === 'os_screen_capture');
    if (window.nimbus?.callMcpTool && captureTool) {
      void window.nimbus
        .callMcpTool('nimbus-os-control', 'os_screen_capture', {})
        .then((res) => {
          if (res?.denied || res?.isError) {
            fallbackScreenshot();
            return;
          }
          const rawPath =
            (typeof res?.parsed?.filePath === 'string' && res.parsed.filePath) ||
            (typeof res?.parsed?.path === 'string' && res.parsed.path) ||
            (typeof res?.text === 'string' &&
              res.text.match(/(?:\/[^\s"'`]+|[A-Za-z]:\\[^\s"'`]+)\.(?:png|jpe?g|webp)/i)?.[0]) ||
            '';
          if (rawPath) {
            const name = rawPath.split(/[\\/]/).pop() || 'screenshot.png';
            const ext = name.split('.').pop()?.toLowerCase() || 'png';
            setPendingFiles((prev) => [...prev, { name, path: rawPath, ext }]);
            composerRef.current?.focus();
          } else {
            fallbackScreenshot();
          }
        })
        .catch(() => fallbackScreenshot());
      return;
    }
    fallbackScreenshot();
  };
  const pendingApprovals: PendingApproval[] = mcp.pendingApprovals || [];
  const isMac = platform === 'darwin';
  const lineBot = (name: string, threadId: string | null): LineBot => {
    const thread = threadId ? threadsById.get(threadId) : undefined;
    const p = state.projects.find((x) => thread ? x.id === thread.projectId : x.name === name);
    return { id: p?.id, name: p?.name || name, accent: p?.accent, threadId: thread?.id ?? null };
  };
  const mentionBots = (state?.projects ?? []).filter((p) => p.id !== activeThread?.projectId).map((p) =>
    lineBot(p.name, messages.findLast((m) => m.handoff?.to === p.name && m.handoff.event !== 'received')?.handoff?.otherThreadId ?? null));
  const effectiveMascotMood: MascotState['mood'] = isLive
    ? liveStreamText
      ? 'speaking'
      : liveTrace?.steps.some((s) => s.status === 'running') ||
          liveTrace?.checklist?.some((i) => i.status === 'in_progress')
        ? 'orchestrating'
        : 'thinking'
    : activeStatus.status === 'waiting'
      ? 'approval'
      : promptInput.trim().length > 0
        ? 'listening'
        : 'idle';

  const petGreetings = [
    `Ready whenever you are!`,
    `Hey there — what should we tackle?`,
    `Hehe, all ears!`,
    `Drop a file or ask me anything.`,
  ];

  const handleCopyMessage = async (msgId: string, content: string) => {
    if (!(await copyText(content))) {
      pushToast({ text: 'Could not copy. Select the text and copy it instead.', tone: 'danger' });
      return;
    }
    setCopiedMsgId(msgId);
    window.setTimeout(() => setCopiedMsgId((cur) => (cur === msgId ? null : cur)), 1600);
  };
  /** From one bot's work to its group; from the group to the chat it came from. */
  const backFromTeam = (groupThread ? activeTeam?.originThreadId : activeTeam?.threadId ?? state.threads.find((t) => t.team?.role === 'group' && t.team.id === activeThread?.team?.id)?.id) ?? primaryBotThread?.id ?? '';
  const openThread = (threadId: string) => {
    const thread = state?.threads.find((t) => t.id === threadId);
    if (thread) void selectChat(thread).catch(() => showToast('Could not open the chat. Try again.'));
    else showToast('This chat is no longer available.');
  };
  const waitingForYou = waitingItems(state.threads, busyThreads);
  const ideas = openIdeas(state.offers ?? [], new Set(state.projects.map((p) => p.id)));
  waitingCountRef.current = waitingForYou.length + ideas.length;
  const longJob = isLive ? undefined : backgroundJob(activeThread);
  const isEmptyChat = messages.length === 0 && !optimisticUserText && !isRunning;
  const mod = isMac ? '⌘' : 'Ctrl ';
  const commands: PaletteCommand[] = [
    { id: 'new', icon: <Sparkles />, label: singleStreamMode ? 'New topic' : 'New chat', keys: isMac ? '⇧⌘O' : 'Ctrl Shift O', disabled: creatingThread, run: createChat },
    ...(isEmptyChat ? [] : [{ id: 'find', icon: <Search />, label: 'Find in chat', keys: `${mod}F`, run: openFind }]),
    ...state.projects.map((bot) => ({ id: `bot:${bot.id}`, group: 'Bots', icon: <BotAvatar botId={bot.id} accent={bot.accent} status="idle" size={30} />, label: displayNameOf(bot), current: bot.id === activeBot.id, disabled: creatingThread, run: () => switchBot(bot.id) })),
    { id: 'for-you', group: 'Go to', icon: <Inbox />, label: 'For you', detail: waitingForYou.length ? `${waitingForYou.length} waiting` : undefined, run: () => setOverviewTab('for-you') },
    { id: 'all-files', group: 'Go to', icon: <Files />, label: 'Files from all bots', run: () => setOverviewTab('files') },
    { id: 'schedule', group: 'Go to', icon: <CalendarClock />, label: 'Schedule', run: () => setOverviewTab('schedule') },
    { id: 'usage-by-bot', group: 'Go to', icon: <ChartColumn />, label: 'Usage by bot', run: () => setOverviewTab('usage') },
    { id: 'work', group: 'Go to', icon: <Briefcase />, label: 'Work', run: () => openPanel('work') },
    { id: 'routines', group: 'Go to', icon: <Zap />, label: 'Routines', run: () => { openPanel('agents'); setPanelTarget('routines'); } },
    { id: 'skills', group: 'Go to', icon: <LayoutGrid />, label: 'Skills', run: () => { openPanel('agents'); setPanelTarget('skills'); } },
    { id: 'mcp', group: 'Go to', icon: <Plug />, label: 'Connected apps', run: () => openPanel('mcp') },
    { id: 'history', group: 'Go to', icon: <History />, label: 'History', run: () => openPanel('history') },
    { id: 'settings', group: 'Go to', icon: <Settings />, label: 'Settings', run: () => setSettingsOpen(true) },
    { id: 'mascot', group: 'Change', icon: <Smile />, label: `${botDisplayName}'s look`, run: () => { setMascotPopoverBotId(activeBot.id); } },
    { id: 'theme', group: 'Change', icon: <Palette />, label: 'Light or dark', run: () => { themePickerRef.current?.querySelector<HTMLButtonElement>('[data-theme-trigger]')?.click(); } },
    ...(singleStreamMode && activeThread && window.nimbus?.compactThread
      ? [
          {
            id: 'compact',
            group: 'Change',
            icon: <Eraser />,
            label: 'Free up chat memory',
            disabled: creatingThread || isRunning,
            run: async () => {
              if (!activeThread || !window.nimbus?.compactThread) return;
              const res = await window.nimbus.compactThread(activeThread.id);
              showToast(res?.compacted ? `${res.compactedMessages || 0} older messages are now a short summary for the bot. You still see them all.` : 'Nothing to free up yet.');
            },
          },
        ]
      : []),
  ];

  return (
    <div
      className="h-full flex flex-col bg-canvas text-fg overflow-hidden"
      onDragEnter={(e) => {
        if (!e.dataTransfer.types.includes('Files')) return;
        e.preventDefault();
        dragDepthRef.current += 1;
        setIsDraggingFile(true);
      }}
      onDragOver={(e) => {
        if (!e.dataTransfer.types.includes('Files')) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = 'copy';
      }}
      onDragLeave={(e) => {
        if (!e.dataTransfer.types.includes('Files')) return;
        dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
        if (!dragDepthRef.current) setIsDraggingFile(false);
      }}
      onDragEnd={() => { dragDepthRef.current = 0; setIsDraggingFile(false); }}
      onDrop={(e) => {
        e.preventDefault();
        dragDepthRef.current = 0;
        setIsDraggingFile(false);
        attachFiles(e.dataTransfer.files);
      }}
    >
      <div className="flex flex-1 min-h-0 overflow-hidden">
      {/* LEFT BOT LIST. One grid: 12px gutter, 10px row padding, a 50px column for mascots and icons, 13px, then text. */}
      <aside
        aria-label="Bots sidebar"
        className={`nimbus-rail-transition shrink-0 bg-rail flex flex-col pb-2.5 select-none ${
          railExpanded ? 'w-[clamp(250px,30vw,330px)] items-stretch' : `${isMac ? 'w-[78px]' : 'w-[60px]'} items-center`
        }`}
      >
        {/* The window has no bar of its own: on a Mac its buttons sit here, level with the chat header */}
        <div aria-hidden className={`app-drag w-full shrink-0 ${isMac ? 'h-[54px]' : 'h-3'}`} />
        {/* Search bots: shown only when expanded and there are more than 6 bots */}
        {railExpanded && state.projects.length > 6 && (
          <div className="shrink-0 px-3 pb-2">
            <div className="flex h-9 items-center gap-2 rounded-xl bg-subtle px-2.5 transition-[box-shadow] focus-within:ring-2 focus-within:ring-accent">
              <Search aria-hidden className="h-4 w-4 shrink-0 stroke-[1.75] text-fg-muted" />
              <input
                type="text"
                value={botSearch}
                onChange={(e) => setBotSearch(e.target.value)}
                aria-label="Search bots"
                placeholder="Search bots"
                className="min-w-0 flex-1 bg-transparent text-[13px] text-fg placeholder:text-fg-muted focus:outline-none"
              />
              {botSearch && (
                <button
                  type="button"
                  aria-label="Clear bot search"
                  onClick={() => setBotSearch('')}
                  className="rounded-full text-fg-muted hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent cursor-pointer"
                >
                  <X aria-hidden className="h-4 w-4 stroke-[1.75]" />
                </button>
              )}
            </div>
          </div>
        )}

        {/* Scrollable middle: Pinned + Recent bots */}
        {(() => {
          const RECENT_LIMIT = 9;
          const pinnedSet = new Set(pinnedIds);
          const q = botSearch.trim().toLowerCase();

          // Latest activity timestamp per bot (from its threads' updatedAt / createdAt)
          const lastActivityByBot = new Map<string, number>();
          for (const t of state.threads) {
            const raw = t.updatedAt || t.createdAt;
            const ts = raw ? Date.parse(raw) : 0;
            if (!Number.isFinite(ts)) continue;
            const prev = lastActivityByBot.get(t.projectId) ?? 0;
            if (ts > prev) lastActivityByBot.set(t.projectId, ts);
          }

          const matchesSearch = (bot: Project) => {
            if (!q) return true;
            const name = displayNameOf(bot).toLowerCase();
            const job = botJobLine(bot).toLowerCase();
            return name.includes(q) || job.includes(q);
          };

          const allBots = orderedProjectsRef.current;
          const pinnedBots = pinnedIds
            .map((id) => allBots.find((b) => b.id === id))
            .filter((b): b is Project => Boolean(b && matchesSearch(b)));

          const recentBotsAll = allBots
            .filter((b) => !pinnedSet.has(b.id) && matchesSearch(b))
            .sort((a, b) => {
              const ta = lastActivityByBot.get(a.id) ?? 0;
              const tb = lastActivityByBot.get(b.id) ?? 0;
              return tb - ta;
            });

          const collapseRecent = !q && !showAllRecentBots && recentBotsAll.length > RECENT_LIMIT;
          const visibleRecentBots = collapseRecent ? recentBotsAll.slice(0, RECENT_LIMIT) : recentBotsAll;
          const hiddenRecentCount = recentBotsAll.length - visibleRecentBots.length;

          const movePinnedByDelta = (botId: string, delta: -1 | 1) => {
            const list = [...pinnedIds];
            const idx = list.indexOf(botId);
            const targetIdx = idx + delta;
            if (idx < 0 || targetIdx < 0 || targetIdx >= list.length) return;
            const [moved] = list.splice(idx, 1);
            list.splice(targetIdx, 0, moved);
            savePinnedBotIds(list);
            requestAnimationFrame(() => {
              botSlotRefs.current.get(botId)?.querySelector<HTMLButtonElement>('button[data-bot-row-btn]')?.focus();
            });
          };

          const renderBotRow = (bot: Project, isPinnedRow = false) => {
            const active = bot.id === activeBot.id && !groupThread;
            const st = botStatus(bot.id, state.threads, busyThreads);
            const isBotRunning = st.status === 'working';
            const hasUnread = unreadByBot.has(bot.id);
            const popoverOpen = mascotPopoverBotId === bot.id;
            const job = botJobLine(bot);
            const latestReply = latestBotReplyPreview(bot.id, state.threads);
            const runningElapsed = formatRunningElapsed(botRunStartedAt[bot.id], runNowTick);
            const subLine = isBotRunning
              ? botLiveLine(st.threadId) || runningElapsed
              : st.status === 'waiting' ? st.label : latestReply || job;
            const tooltip = [displayNameOf(bot), subLine].filter(Boolean).join(' · ');
            const canDrag = !q && !botSelectMode && renamingBot?.id !== bot.id;
            const isDragTarget = isPinnedRow && dragOverPinnedId === bot.id && draggingBotId && draggingBotId !== bot.id;

            return (
              <div
                key={bot.id}
                ref={(node) => {
                  if (node) botSlotRefs.current.set(bot.id, node);
                  else botSlotRefs.current.delete(bot.id);
                  if (popoverOpen) (mascotPopoverRef as React.MutableRefObject<HTMLDivElement | null>).current = node;
                }}
                data-pinned-bot={isPinnedRow ? bot.id : undefined}
                className={`group/bot relative flex flex-col transition-[margin,opacity] duration-150 ${railExpanded ? 'w-full' : 'items-center'} ${
                  draggingBotId === bot.id ? 'opacity-35 scale-[0.98]' : ''
                }`}
              >
                <div
                  aria-hidden="true"
                  className={`w-full overflow-hidden transition-[height,opacity,margin] duration-150 ${
                    isDragTarget ? 'h-1.5 mb-1 opacity-100' : 'h-0 mb-0 opacity-0'
                  }`}
                >
                  <div className="mx-2 h-full rounded-full bg-fg/65" />
                </div>
                <div className={`relative flex items-center ${railExpanded ? 'w-full' : 'justify-center'}`}>
                {railExpanded && renamingBot?.id === bot.id ? (
                  <div className="flex w-full items-center gap-[13px] rounded-[13px] bg-rail-selected px-2.5 py-2">
                    <span className="flex shrink-0"><BotAvatar botId={bot.id} accent={bot.accent} status={st.status} size={50} /></span>
                    <input
                      autoFocus
                      aria-label={`Rename ${displayNameOf(bot)}`}
                      value={renamingBot.value}
                      maxLength={60}
                      onChange={(e) => setRenamingBot({ id: bot.id, value: e.target.value })}
                      onFocus={(e) => e.currentTarget.select()}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') { e.preventDefault(); void commitBotRename(bot); }
                        else if (e.key === 'Escape') { e.preventDefault(); setRenamingBot(null); }
                      }}
                      onBlur={() => void commitBotRename(bot)}
                      className="min-w-0 flex-1 rounded-md border border-accent bg-surface px-1.5 py-1 -ml-[7px] text-[15px] font-medium text-fg focus:outline-none"
                    />
                  </div>
                ) : (
                <button
                  type="button"
                  data-bot-row-btn={bot.id}
                  onPointerDown={canDrag ? (e) => {
                    if (e.button !== 0) return;
                    const rect = e.currentTarget.getBoundingClientRect();
                    const rawOffX = e.clientX - (rect.left + rect.width / 2);
                    const rawOffY = e.clientY - (rect.top + rect.height / 2);
                    const offsetX = Math.max(-28, Math.min(28, rawOffX * 0.35));
                    const offsetY = Math.max(-14, Math.min(14, rawOffY * 0.35));
                    railDragRef.current = {
                      active: true,
                      moved: false,
                      botId: bot.id,
                      startX: e.clientX,
                      startY: e.clientY,
                      latestX: e.clientX,
                      latestY: e.clientY,
                      renderX: e.clientX - offsetX,
                      renderY: e.clientY - offsetY,
                      offsetX,
                      offsetY,
                      tilt: 0,
                      targetIndex: 0,
                      zone: null,
                      overPinnedId: null,
                      rafId: null,
                    };
                  } : undefined}
                  onClick={(e) => {
                    if (Date.now() < suppressBotClickUntilRef.current) {
                      e.preventDefault();
                      return;
                    }
                    if (botSelectMode || ((e.ctrlKey || e.metaKey || e.shiftKey) && state.projects.length > 1 && window.nimbus?.deleteProject)) {
                      e.preventDefault();
                      setBotContextMenu(null);
                      if (!railExpanded) toggleRailExpanded();
                      if (!botSelectMode) setBotSelectMode(true);
                      setConfirmBulkDeleteBots(false);
                      setSelectedBotIds((prev) => {
                        const next = new Set(prev);
                        if (next.has(bot.id)) {
                          next.delete(bot.id);
                        } else if (next.size < state.projects.length - 1) {
                          next.add(bot.id);
                        } else {
                          showToast('Keep at least one bot.');
                        }
                        return next;
                      });
                      return;
                    }
                    void switchBot(bot.id)
                      .then(() => openHistory())
                      .catch(() => showToast('Could not open this bot. Try again.'));
                  }}
                  onKeyDown={isPinnedRow && !q ? (e) => {
                    if (e.metaKey || e.ctrlKey) return; // with ⌘ or Ctrl too, it goes to the next bot
                    if (e.altKey && e.key === 'ArrowUp') {
                      e.preventDefault();
                      movePinnedByDelta(bot.id, -1);
                    } else if (e.altKey && e.key === 'ArrowDown') {
                      e.preventDefault();
                      movePinnedByDelta(bot.id, 1);
                    }
                  } : undefined}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    const menuW = 140;
                    const menuH = 44;
                    const x = Math.min(e.clientX, window.innerWidth - menuW - 8);
                    const y = Math.min(e.clientY, window.innerHeight - menuH - 8);
                    setBotContextMenu({ botId: bot.id, x: Math.max(8, x), y: Math.max(8, y) });
                  }}
                  title={
                    !q
                      ? isPinnedRow
                        ? `${tooltip} · Drag to reorder or down to unpin · Alt+↑/↓`
                        : `${tooltip} · Drag up to pin`
                      : tooltip
                  }
                  aria-label={`${displayNameOf(bot)}${isPinnedRow ? ', pinned' : ''}${subLine ? `, ${subLine}` : ''}${hasUnread ? ', unread chat' : ''}`}
                  aria-current={active ? 'true' : undefined}
                  className={`nimbus-press-row relative flex transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent cursor-pointer ${
                    railExpanded
                      ? 'w-full items-center gap-[13px] rounded-[13px] px-2.5 py-2 text-left'
                      : 'h-11 w-11 items-center justify-center rounded-[13px] leading-none'
                  } ${
                    active
                      ? 'bg-rail-selected text-fg'
                      : 'text-fg-muted hover:bg-hover hover:text-fg'
                  }`}
                >
                  <span
                    className="relative flex shrink-0"
                  >
                    {botSelectMode && railExpanded && (
                      <span
                        aria-hidden="true"
                        className={`absolute -left-0.5 -top-0.5 z-20 flex h-5 w-5 items-center justify-center rounded-full border transition-colors ${
                          selectedBotIds.has(bot.id)
                            ? 'border-accent bg-accent text-on-accent'
                            : 'border-fg-faint/70 bg-rail'
                        }`}
                      >
                        {selectedBotIds.has(bot.id) && <Check className="h-3 w-3 stroke-[2.5]" />}
                      </span>
                    )}
                    <BotAvatar
                      botId={bot.id}
                      accent={bot.accent}
                      status={st.status}
                      size={railExpanded ? 50 : 38}
                      resting={!active && !hasUnread && Date.now() - (lastActivityByBot.get(bot.id) ?? 0) > RESTING_AFTER}
                    />
                    {!railExpanded && hasUnread && (
                      <span
                        data-unread-dot="true"
                        aria-hidden="true"
                        className="absolute right-0 top-0 h-2.5 w-2.5 rounded-full bg-accent ring-2 ring-rail"
                      />
                    )}
                  </span>
                  {railExpanded && (
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center gap-1.5">
                        <span className="min-w-0 flex-1 truncate text-[15px] font-medium leading-[1.35] text-fg">
                          {displayNameOf(bot)}
                        </span>
                        {isPinnedRow && (
                          <Pin
                            data-pinned-indicator="true"
                            aria-hidden="true"
                            className="h-3 w-3 shrink-0 rotate-45 text-fg-faint"
                          />
                        )}
                        {hasUnread && (
                          <span
                            data-unread-dot="true"
                            aria-hidden="true"
                            className="h-2.5 w-2.5 shrink-0 rounded-full bg-accent"
                          />
                        )}
                      </span>
                      {subLine && (
                        <span
                          className="block truncate text-[13.5px] leading-normal text-fg-muted"
                        >
                          {subLine}
                        </span>
                      )}
                    </span>
                  )}
                </button>
                )}

                {railExpanded && renamingBot?.id !== bot.id && !botSelectMode && (
                  <div
                    style={{
                      background: active
                        ? 'linear-gradient(90deg, transparent 0%, color-mix(in srgb, var(--bg-rail) 92%, var(--fg) 8%) 48%, color-mix(in srgb, var(--bg-rail) 92%, var(--fg) 8%) 100%)'
                        : 'linear-gradient(90deg, transparent 0%, color-mix(in srgb, var(--bg-rail) 90%, var(--fg) 10%) 48%, color-mix(in srgb, var(--bg-rail) 90%, var(--fg) 10%) 100%)',
                    }}
                    className={`pointer-events-none absolute inset-y-0 right-0 flex items-center rounded-r-[13px] pl-12 pr-1.5 transition-opacity duration-150 motion-reduce:transition-none ${
                      botContextMenu?.botId === bot.id
                        ? 'opacity-100'
                        : 'opacity-0 group-hover/bot:opacity-100 group-focus-within/bot:opacity-100'
                    }`}
                  >
                    <button
                      type="button"
                      data-bot-menu-btn={bot.id}
                      aria-label={`Actions for ${displayNameOf(bot)}`}
                      aria-haspopup="menu"
                      aria-expanded={botContextMenu?.botId === bot.id}
                      onClick={(e) => {
                        e.stopPropagation();
                        if (botContextMenu?.botId === bot.id) { setBotContextMenu(null); return; }
                        const r = e.currentTarget.getBoundingClientRect();
                        const menuW = 160;
                        const menuH = 140;
                        setConfirmDeleteBot(null);
                        setBotContextMenu({
                          botId: bot.id,
                          x: Math.max(8, Math.min(r.right - menuW, window.innerWidth - menuW - 8)),
                          y: Math.max(8, Math.min(r.bottom + 4, window.innerHeight - menuH - 8)),
                        });
                      }}
                      className={`flex h-7 w-7 items-center justify-center rounded-lg text-fg-muted transition-colors hover:bg-hover hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent cursor-pointer ${
                        botContextMenu?.botId === bot.id
                          ? 'pointer-events-auto bg-hover text-fg'
                          : 'pointer-events-none group-hover/bot:pointer-events-auto group-focus-within/bot:pointer-events-auto'
                      }`}
                    >
                      <MoreHorizontal aria-hidden className="h-4 w-4" />
                    </button>
                  </div>
                )}

                {active && (
                  <button
                    type="button"
                    aria-label={`Customize ${displayNameOf(bot)} mascot`}
                    title="Customize mascot"
                    aria-haspopup="dialog"
                    aria-expanded={popoverOpen}
                    onClick={(e) => {
                      e.stopPropagation();
                      setMascotPopoverBotId((cur) => (cur === bot.id ? null : bot.id));
                    }}
                    className={`absolute ${railExpanded ? 'left-[6px] top-1.5' : 'right-0 top-0'} z-20 flex h-5 w-5 items-center justify-center rounded-full border-[0.8px] shadow-sm transition-[opacity,background-color,color,border-color] duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent cursor-pointer ${
                      popoverOpen
                        ? 'opacity-100 border-accent bg-accent text-on-accent'
                        : 'opacity-0 group-hover/bot:opacity-100 group-focus-within/bot:opacity-100 border-hairline bg-surface text-fg hover:border-accent hover:bg-accent hover:text-on-accent focus-visible:border-accent focus-visible:bg-accent focus-visible:text-on-accent'
                    }`}
                  >
                    <Pencil className="h-3 w-3 stroke-[1.75]" aria-hidden />
                  </button>
                )}

                {popoverOpen && (() => {
                  const slot = botSlotRefs.current.get(bot.id);
                  const r = slot?.getBoundingClientRect();
                  const left = Math.max(8, Math.min(r ? r.right + 12 : 80, window.innerWidth - 348));
                  const drop = r ? Math.max(0, r.top - 8) : 72;
                  return createPortal(
                    <div
                      ref={mascotPortalRef}
                      className="nimbus-rollout app-no-drag pointer-events-none fixed inset-y-2 z-[200] flex flex-col"
                      style={{ left }}
                    >
                      {/* Level with its row; gives way when the card needs the height, so the card always fits */}
                      <div aria-hidden style={{ flex: `0 1 ${drop}px` }} />
                      <MascotCustomizer
                        botId={bot.id}
                        bots={state.projects.map((p) => ({ id: p.id, name: p.name }))}
                        showBotPicker={false}
                        className="pointer-events-auto max-h-full shrink-0 overflow-y-auto"
                        onClose={() => setMascotPopoverBotId(null)}
                      />
                    </div>,
                    document.body,
                  );
                })()}
                </div>
              </div>
            );
          };

          // Groups sit in the same list. Ones at work always show; finished ones make room
          const groupRows = (railExpanded ? groupThreads(state.threads, state.teamChats) : [])
            .filter(({ thread, team }, i) => (q ? (team?.name ?? thread.title).toLowerCase().includes(q) : teamLive(team) || i < 4))
            .map(({ thread, team }) => ({
              id: thread.id,
              at: Date.parse(thread.updatedAt || thread.createdAt) || 0,
              row: (
                <button
                  key={thread.id}
                  type="button"
                  onClick={() => openThread(thread.id)}
                  aria-current={groupThread?.id === thread.id ? 'true' : undefined}
                  className={`nimbus-press-row flex w-full items-center gap-[13px] rounded-[13px] px-2.5 py-2 text-left transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent cursor-pointer ${
                    groupThread?.id === thread.id ? 'bg-rail-selected' : 'hover:bg-hover'
                  }`}
                >
                  <TeamCluster team={team} bots={state.projects} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[15px] font-medium leading-[1.35] text-fg">{team?.name ?? thread.title}</span>
                    {team && <span className="block truncate text-[13.5px] leading-normal text-fg-muted">{teamLine(team)}</span>}
                  </span>
                </button>
              ),
            }));

          const recentRows = [...visibleRecentBots.map((bot) => ({ id: bot.id, at: lastActivityByBot.get(bot.id) ?? 0, row: renderBotRow(bot) })), ...groupRows]
            .sort((a, b) => b.at - a.at);

          return (
            <nav
              ref={botListRef}
              aria-label="Bots"
              // overflow-x-hidden: a working bot's pulsing status dot reaches past the edge; without it
              // a sideways scrollbar flickers on and off just above the + button
              className={`flex-1 min-h-0 overflow-y-auto overflow-x-hidden flex flex-col w-full ${
                railExpanded ? 'gap-1 px-3 pb-2' : 'items-center px-1 pb-2 gap-1'
              }`}
            >
              {(() => {
                const draggingUnpinned = Boolean(draggingBotId && !pinnedSet.has(draggingBotId));
                const draggingPinned = Boolean(draggingBotId && pinnedSet.has(draggingBotId));
                return (
                  <>
                    <div
                      ref={pinnedZoneRef}
                      data-pinned-zone="true"
                      className={`flex flex-col rounded-2xl transition-[background-color,box-shadow] duration-200 ${
                        railExpanded ? 'gap-1' : 'items-center gap-1.5'
                      } ${
                        draggingUnpinned && dragOverZone === 'pinned'
                          ? 'bg-fg/[0.07] ring-1 ring-fg/25'
                          : ''
                      }`}
                    >
                      {railExpanded && pinnedBots.length > 0 && (
                        <div className="flex items-center gap-1 px-2.5 pt-0.5 text-[11px] font-medium text-fg-faint select-none">
                          <Pin aria-hidden="true" className="h-2.5 w-2.5 rotate-45" />
                          <span>Pinned</span>
                        </div>
                      )}
                      {pinnedBots.map((bot) => renderBotRow(bot, true))}
                      <div
                        className={`grid w-full transition-[grid-template-rows,opacity] duration-200 ease-out ${
                          draggingUnpinned ? 'grid-rows-[1fr] opacity-100' : 'grid-rows-[0fr] opacity-0 pointer-events-none'
                        }`}
                      >
                        <div className="overflow-hidden">
                          <div
                            data-pin-drop-hint="true"
                            className={`flex items-center justify-center gap-2 rounded-[14px] border-[1.5px] border-dashed text-[13px] font-medium transition-[background-color,border-color,color,box-shadow] duration-150 ${
                              railExpanded ? 'h-14 w-full px-3' : 'mx-auto h-11 w-11'
                            } ${
                              dragOverZone === 'pinned'
                                ? 'border-fg/70 bg-fg/[0.14] text-fg shadow-sm'
                                : 'border-fg/25 bg-fg/[0.04] text-fg-muted'
                            }`}
                          >
                            <Pin aria-hidden="true" className="h-4 w-4 rotate-45 shrink-0" />
                            {railExpanded && <span>{dragOverZone === 'pinned' ? 'Release to pin' : 'Drop to pin'}</span>}
                          </div>
                        </div>
                      </div>
                    </div>

                    {pinnedBots.length > 0 && visibleRecentBots.length + groupRows.length > 0 && (
                      <div
                        role="separator"
                        aria-label="Pinned bots"
                        className={railExpanded ? 'mx-2.5 my-1 border-t border-hairline' : 'my-0.5 w-5 border-t border-hairline'}
                      />
                    )}

                    {(visibleRecentBots.length + groupRows.length > 0 || draggingPinned) && (
                      <div
                        ref={recentZoneRef}
                        data-recent-zone="true"
                        className={`flex flex-1 flex-col rounded-2xl transition-[background-color,box-shadow] duration-200 ${
                          railExpanded ? 'gap-1' : 'items-center gap-1.5'
                        } ${
                          draggingPinned && dragOverZone === 'recent'
                            ? 'bg-fg/[0.07] ring-1 ring-fg/25'
                            : ''
                        }`}
                      >
                        <div
                          className={`grid w-full transition-[grid-template-rows,opacity] duration-200 ease-out ${
                            draggingPinned ? 'grid-rows-[1fr] opacity-100' : 'grid-rows-[0fr] opacity-0 pointer-events-none'
                          }`}
                        >
                          <div className="overflow-hidden">
                            <div
                              data-unpin-drop-hint="true"
                              className={`flex items-center justify-center gap-2 rounded-[14px] border-[1.5px] border-dashed text-[13px] font-medium transition-[background-color,border-color,color,box-shadow] duration-150 ${
                                railExpanded ? 'h-14 w-full px-3' : 'mx-auto h-11 w-11'
                              } ${
                                dragOverZone === 'recent'
                                  ? 'border-fg/70 bg-fg/[0.14] text-fg shadow-sm'
                                  : 'border-fg/25 bg-fg/[0.04] text-fg-muted'
                              }`}
                            >
                              {railExpanded ? <span>{dragOverZone === 'recent' ? 'Release to unpin' : 'Drop here to unpin'}</span> : <span className="text-[10px]">Unpin</span>}
                            </div>
                          </div>
                        </div>
                        {recentRows.map((x) => x.row)}
                        {railExpanded && hiddenRecentCount > 0 && (
                          <button
                            type="button"
                            onClick={() => setShowAllRecentBots(true)}
                            className="flex h-9 w-full items-center rounded-[13px] pl-[73px] pr-2.5 text-left text-[13px] font-medium text-fg-muted transition hover:bg-hover hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent cursor-pointer"
                          >
                            {hiddenRecentCount} more
                          </button>
                        )}
                        {railExpanded && showAllRecentBots && !q && recentBotsAll.length > RECENT_LIMIT && (
                          <button
                            type="button"
                            onClick={() => setShowAllRecentBots(false)}
                            className="flex h-9 w-full items-center rounded-[13px] pl-[73px] pr-2.5 text-left text-[13px] font-medium text-fg-muted transition hover:bg-hover hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent cursor-pointer"
                          >
                            Show less
                          </button>
                        )}
                      </div>
                    )}
                  </>
                );
              })()}

              {railExpanded && q && pinnedBots.length === 0 && visibleRecentBots.length === 0 && groupRows.length === 0 && (
                <div className="px-2 py-4 text-center text-[12px] text-fg-muted">
                  Nothing matches “{botSearch.trim()}”
                </div>
              )}
              <Glide
                scope={`${q} ${railExpanded} ${showAllRecentBots}`}
                signal={[...pinnedBots, ...recentRows].map((x) => x.id).join(' ')}
                items={() => [...(botListRef.current?.querySelectorAll(':scope > div > *') ?? [])]}
              />
            </nav>
          );
        })()}

        {/* Bottom pinned controls: New bot, account menu (with Settings), Theme */}
        <div
          role="group"
          aria-label="App controls"
          className={`shrink-0 border-t border-hairline/60 pt-2 flex ${
            railExpanded ? 'flex-col px-3' : 'flex-col items-center gap-1'
          }`}
        >
          <UpdateNotice expanded={railExpanded} onNote={showToast} />
          <button
            type="button"
            onClick={() => setOverviewTab(waitingForYou.length || ideas.length ? 'for-you' : 'files')}
            title="Overview"
            aria-label={waitingForYou.length ? `Overview, ${waitingForYou.length} waiting for you` : 'Overview'}
            className={`relative text-fg-muted hover:text-fg hover:bg-hover flex items-center transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent cursor-pointer shrink-0 ${
              railExpanded ? 'w-full h-10 rounded-[13px] px-2.5 gap-[13px] justify-start' : 'w-10 h-10 rounded-full justify-center'
            }`}
          >
            <span className={`flex shrink-0 justify-center ${railExpanded ? 'w-[50px]' : ''}`}><Inbox aria-hidden className="h-[18px] w-[18px] stroke-[1.75]" /></span>
            {railExpanded && <span className="min-w-0 flex-1 truncate text-left text-[14px] font-medium">Overview</span>}
            {waitingForYou.length > 0 && (
              <span key={waitingForYou.length} aria-hidden className={`nimbus-enter-pop flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-accent px-1 text-[11px] font-semibold tabular-nums text-on-accent ${railExpanded ? '' : 'absolute -right-0.5 -top-0.5'}`}>{waitingForYou.length}</span>
            )}
          </button>
          <button
            type="button"
            onClick={() => {
              setBotsInitialTab('library');
              setLibraryOpen(true);
            }}
            title="New bot"
            aria-label="New bot"
            className={`text-fg-muted hover:text-fg hover:bg-hover flex items-center transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent cursor-pointer shrink-0 ${
              railExpanded
                ? 'w-full h-10 rounded-[13px] px-2.5 gap-[13px] justify-start'
                : 'w-10 h-10 rounded-full justify-center'
            }`}
          >
            <span className={`flex shrink-0 justify-center ${railExpanded ? 'w-[50px]' : ''}`}><Plus aria-hidden className="h-[18px] w-[18px] stroke-[1.75]" /></span>
            {railExpanded && <span className="text-[14px] font-medium truncate">New bot</span>}
          </button>

          <div className={`flex items-center ${railExpanded ? 'justify-between gap-1' : 'flex-col gap-1'}`}>
            <AccountMenu
              expanded={railExpanded}
              accounts={engineAccounts({
                provider: state.settings.provider,
                antigravityReady: antigravity ? Boolean(antigravity.ready) : null,
                antigravityEmail: accountEmail,
                chatgpt: chatgptAccount,
              })}
              usage={shownUsage}
              onUse={useEngine}
              onRefresh={refreshAccounts}
              onOpenSettings={openSettings}
              onNote={showToast}
            />

            <div ref={themePickerRef} className="flex w-10 h-10 items-center justify-center shrink-0">
              <ThemePicker />
            </div>
          </div>
        </div>
        {botSelectMode && railExpanded && (
          <div className="mt-2 -mb-2.5 shrink-0 border-t border-hairline bg-surface px-2.5 pb-2.5 pt-3 space-y-2">
            {!confirmBulkDeleteBots ? (
              <>
                <div className="flex items-center justify-between text-[11.5px]">
                  <span className="font-medium text-fg tabular-nums">
                    {selectedBotIds.size} selected
                  </span>
                  {state.projects.length > 1 && (
                    <button
                      type="button"
                      onClick={() => {
                        const maxSelectable = state.projects.length - 1;
                        if (selectedBotIds.size >= maxSelectable) {
                          setSelectedBotIds(new Set());
                        } else {
                          const keepId = activeBot?.id ?? state.projects[0]?.id;
                          setSelectedBotIds(new Set(state.projects.filter((p) => p.id !== keepId).map((p) => p.id)));
                        }
                      }}
                      className="text-fg-muted hover:text-fg hover:underline cursor-pointer rounded px-0.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                    >
                      {selectedBotIds.size >= state.projects.length - 1 ? 'Deselect all' : 'Select all'}
                    </button>
                  )}
                </div>
                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    onClick={() => { setBotSelectMode(false); setSelectedBotIds(new Set()); setConfirmBulkDeleteBots(false); }}
                    className="rounded-lg bg-subtle py-1.5 text-[12px] font-medium text-fg hover:bg-hover cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    disabled={selectedBotIds.size === 0}
                    onClick={() => setConfirmBulkDeleteBots(true)}
                    className="rounded-lg bg-danger-tint py-1.5 text-[12px] font-semibold text-danger-text hover:bg-hover disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                  >
                    {selectedBotIds.size > 0 ? `Delete (${selectedBotIds.size})` : 'Delete'}
                  </button>
                </div>
              </>
            ) : (
              <>
                <div className="text-[11.5px] font-medium text-danger-text">
                  Delete {selectedBotIds.size} {selectedBotIds.size === 1 ? 'bot' : 'bots'} &amp; chats?
                </div>
                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    disabled={bulkDeletingBots}
                    onClick={() => setConfirmBulkDeleteBots(false)}
                    className="rounded-lg bg-subtle py-1.5 text-[12px] font-medium text-fg hover:bg-hover cursor-pointer"
                  >
                    Back
                  </button>
                  <button
                    type="button"
                    disabled={bulkDeletingBots}
                    onClick={async () => {
                      const ids = Array.from(selectedBotIds);
                      setBulkDeletingBots(true);
                      let deleted = 0;
                      try {
                        for (const id of ids) {
                          await window.nimbus?.deleteProject(id);
                          deleted += 1;
                        }
                        if (deleted > 0) showToast(`Deleted ${deleted} ${deleted === 1 ? 'bot' : 'bots'}`);
                      } catch {
                        showToast('Could not delete all selected bots. Try again.');
                      } finally {
                        setBulkDeletingBots(false);
                        setConfirmBulkDeleteBots(false);
                        setBotSelectMode(false);
                        setSelectedBotIds(new Set());
                      }
                    }}
                    className="rounded-lg bg-danger-tint py-1.5 text-[12px] font-semibold text-danger-text hover:bg-hover disabled:opacity-50 cursor-pointer"
                  >
                    {bulkDeletingBots ? 'Deleting…' : 'Delete'}
                  </button>
                </div>
              </>
            )}
          </div>
        )}
      </aside>

      {/* Bot actions menu (⋯ button or right-click), same look as the chat menu */}
      {botContextMenu && (() => {
        const menuBot = state.projects.find((p) => p.id === botContextMenu.botId);
        if (!menuBot) return null;
        const isPinned = pinnedIds.includes(menuBot.id);
        const items = [
          { label: 'Rename', danger: false, action: () => { setBotContextMenu(null); setRenamingBot({ id: menuBot.id, value: displayNameOf(menuBot) }); } },
          { label: isPinned ? 'Unpin' : 'Pin', danger: false, action: () => { togglePin(menuBot.id); setBotContextMenu(null); } },
          ...(state.projects.length > 1 && window.nimbus?.deleteProject
            ? [
                {
                  label: 'Select bots',
                  danger: false,
                  action: () => {
                    setBotContextMenu(null);
                    if (!railExpanded) toggleRailExpanded();
                    setBotSelectMode(true);
                    setSelectedBotIds(new Set([menuBot.id]));
                    setConfirmBulkDeleteBots(false);
                  },
                },
                { label: 'Delete', danger: true, action: () => { setConfirmDeleteBot(botContextMenu); setBotContextMenu(null); } },
              ]
            : []),
        ];
        return (
          <div
            ref={botContextMenuRef}
            role="menu"
            aria-label={`Actions for ${displayNameOf(menuBot)}`}
            style={{ left: botContextMenu.x, top: botContextMenu.y }}
            onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); setBotContextMenu(null); } }}
            className="[--menu-origin:top_left] fixed z-50 w-40 rounded-xl border border-hairline bg-surface p-1 shadow-lg"
          >
            {items.map((item, i) => (
              <button
                key={item.label}
                type="button"
                role="menuitem"
                autoFocus={i === 0}
                onClick={item.action}
                className={`w-full rounded-lg px-3 py-2 text-left text-sm transition hover:bg-hover focus-visible:bg-hover focus-visible:outline-none cursor-pointer ${item.danger ? 'text-danger-text' : 'text-fg'}`}
              >
                {item.label}
              </button>
            ))}
          </div>
        );
      })()}

      {deletePresence.mounted && shownConfirmDelete && (() => {
        const delBot = state.projects.find((p) => p.id === shownConfirmDelete.botId);
        if (!delBot) return null;
        const name = displayNameOf(delBot);
        return (
          <div data-state={deletePresence.closing ? 'closing' : 'open'} className="nimbus-overlay fixed inset-0 z-[60] flex items-center justify-center bg-black/40" onMouseDown={(e) => { if (e.target === e.currentTarget) setConfirmDeleteBot(null); }}>
            <div
              role="alertdialog"
              aria-modal="true"
              aria-label={`Delete ${name}?`}
              onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); setConfirmDeleteBot(null); } }}
              className="nimbus-sheet w-[320px] rounded-2xl border border-hairline bg-surface p-5 shadow-xl"
            >
              <h2 className="text-[15px] font-semibold text-fg">Delete {name}?</h2>
              <p className="mt-1.5 text-[13px] leading-relaxed text-fg-muted">This removes the bot and its chats. It can't be undone.</p>
              <div className="mt-4 flex justify-end gap-2">
                <button type="button" autoFocus onClick={() => setConfirmDeleteBot(null)} className="rounded-full border border-hairline px-3.5 py-1.5 text-[13px] text-fg hover:bg-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent cursor-pointer">Cancel</button>
                <button
                  type="button"
                  onClick={async () => {
                    setConfirmDeleteBot(null);
                    try {
                      await window.nimbus?.deleteProject(delBot.id);
                      showToast(`Deleted ${name}`);
                    } catch {
                      showToast('Could not delete this bot. Try again.');
                    }
                  }}
                  className="rounded-full bg-danger-tint px-3.5 py-1.5 text-[13px] font-medium text-danger-text hover:bg-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent cursor-pointer"
                >
                  Delete bot
                </button>
              </div>
            </div>
          </div>
        );
      })()}

      {!singleStreamMode && (
        <ThreadHistory
          key={activeBot.id}
          open={historyOpen}
          pinned={historyPinned}
          onPinnedChange={(pinned) => {
            setHistoryPinned(pinned);
            try { localStorage.setItem('nimbus.historyPinned', String(pinned)); } catch { showToast('Sidebar preference could not be saved.'); }
          }}
          onClose={closeHistory}
          searchRef={historySearchRef}
          threads={botThreads.filter((thread) => !pendingThreadIds.has(thread.id))}
          metadata={metadata}
          activeThreadId={activeThread?.id}
          botName={botDisplayName}
          disabled={creatingThread}
          onSelect={selectChat}
          onSetUnread={async (thread) => {
            if (!window.nimbus) throw new Error('Nimbus is unavailable');
            await window.nimbus.setThreadUnread(thread.id, !thread.unread);
          }}
          onNewChat={() => void createChat()}
          onDelete={scheduleDelete}
          onError={showToast}
        />
      )}

      {/* CHAT CANVAS */}
      <main style={chatColors} className="flex-1 flex flex-col min-w-0 relative bg-canvas overflow-hidden">
        <SeasonalBackdrop enabled={seasonalEffects} paused={isRunning} />
        <AwayRecapCard
          recap={awayRecap}
          accentOf={(id) => state?.projects.find((p) => p.id === id)?.accent}
          onOpenThread={(threadId) => {
            const thread = state?.threads.find((t) => t.id === threadId);
            setAwayRecap(null);
            void window.nimbus?.dismissAwayRecap?.();
            if (thread) void selectChat(thread);
          }}
          onDismiss={() => {
            setAwayRecap(null);
            void window.nimbus?.dismissAwayRecap?.();
          }}
        />

        {/* Drag-and-drop file overlay */}
        {isDraggingFile && (
          <div className="pointer-events-none absolute inset-4 z-40 rounded-3xl border-2 border-dashed border-accent bg-canvas/90 flex items-center justify-center text-[15px] font-medium text-fg">
            Drop files anywhere to send to {botShortName}
          </div>
        )}

        {/* The chat header floats: messages scroll under it (data-chat-header in index.css) */}
        <div data-chat-header className={`z-30 h-[54px] nimbus-density-transition shrink-0 relative grid grid-cols-[minmax(max-content,1fr)_minmax(0,auto)_minmax(max-content,1fr)] items-center gap-2 pl-3 app-drag ${isMac || drawerTab ? 'pr-4' : 'pr-36'}`}>
            <div className="flex items-center gap-0.5 justify-self-start app-no-drag">
              <button
                type="button"
                aria-label="Toggle bots sidebar"
                aria-pressed={railExpanded}
                title={isMac ? 'Bots (⌘B)' : 'Bots (Ctrl+B)'}
                onClick={toggleRailExpanded}
                className={`h-9 w-9 rounded-full border border-hairline bg-surface hover:bg-hover inline-flex items-center justify-center transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent cursor-pointer ${
                  railExpanded ? 'text-fg' : 'text-fg-muted hover:text-fg'
                }`}
              >
                <PanelLeft aria-hidden className="h-4 w-4 stroke-[1.75]" />
              </button>
              {!singleStreamMode && (
                <button
                  ref={historyToggleRef}
                  type="button"
                  aria-label="Toggle chats panel"
                  aria-pressed={historyOpen}
                  aria-controls="chat-history"
                  title={isMac ? 'Chats (⌘J)' : 'Chats (Ctrl+J)'}
                  onClick={() => (historyOpen ? closeHistory() : openHistory())}
                  className={`h-8 w-8 rounded-lg inline-flex items-center justify-center transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent cursor-pointer ${
                    historyOpen ? 'bg-subtle text-fg' : 'text-fg-muted hover:bg-hover hover:text-fg'
                  }`}
                >
                  <MessageSquare aria-hidden className="h-4 w-4 stroke-[1.75]" />
                </button>
              )}
            </div>
          <div className="flex min-w-0 items-center justify-center app-no-drag">
            {groupThread ? (
              <TeamTitle
                key={groupThread.id}
                name={activeTeam?.name ?? groupThread.title}
                team={activeTeam}
                bots={state.projects}
                nameOf={displayNameOf}
                onRename={(name) => {
                  void Promise.resolve(window.nimbus?.renameTeam?.(groupThread.id, name))
                    .then((ok) => { if (!ok) showToast('Could not rename this group. Try again.'); })
                    .catch(() => showToast('Could not rename this group. Try again.'));
                }}
              />
            ) : (
            <button
              type="button"
              onClick={() => (drawerTab === 'agents' ? setDrawerTab(null) : openPanel('agents'))}
              aria-expanded={drawerTab === 'agents'}
              aria-label={`${botDisplayName}, ${activeStatus.label}. Open this bot's details`}
              title={activeStatus.label}
              className="nimbus-name-pill"
            >
              <CloudMascotAvatar size={28} mood={effectiveMascotMood} look={activeLook} accent={accent} seed={activeBot.id} bare />
              <span className="truncate">{botDisplayName}</span>
            </button>
            )}
          </div>

          <div className="flex items-center gap-1.5 justify-self-end app-no-drag">
            {singleStreamMode && primaryBotThread && activeThread && activeThread.id !== primaryBotThread.id && (
              <button
                type="button"
                onClick={() => (activeThread.team ? openThread(backFromTeam) : void selectChat(primaryBotThread))}
                title={activeThread.team ? undefined : "Return to this bot's live single-stream chat"}
                className="h-8 inline-flex items-center justify-center gap-1.5 rounded-full border border-accent bg-accent-tint px-3 text-[12.5px] font-medium text-accent-text hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent cursor-pointer"
              >
                <span>{!activeThread.team ? 'Back to live chat' : groupThread ? 'Back to chat' : 'Back to group'}</span>
              </button>
            )}
            {singleStreamMode && (!primaryBotThread || activeThread?.id === primaryBotThread.id) && messages.some((m) => m.role === 'user' || m.role === 'assistant') && !isRunning && (
              <button
                type="button"
                disabled={creatingThread}
                onClick={() => void createChat()}
                title="Archive current topic to memory and start a clean context window in this chat"
                aria-label="New topic"
                className="h-8 inline-flex items-center justify-center gap-1.5 rounded-full border border-hairline bg-surface px-3 text-[12.5px] font-medium text-fg-muted nimbus-density-transition hover:bg-hover hover:border-fg-faint hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent active:scale-[0.97] disabled:opacity-50 cursor-pointer"
              >
                <Sparkles aria-hidden className="h-3.5 w-3.5 stroke-[1.75]" />
                <span className="nimbus-comfortable-only">New topic</span>
              </button>
            )}
            <PlanUsageChip usage={shownUsage} connected={shownUsageConnected} />
            {!state.settings.onboardingCompleted && (
              <button
                type="button"
                onClick={() => openSetup()}
                title="Setup"
                aria-label="Setup"
                className="h-9 min-w-9 inline-flex items-center justify-center gap-1.5 rounded-full border border-hairline bg-surface px-[var(--d-pad-x)] text-[var(--d-ui-text)] font-medium text-fg-muted nimbus-density-transition hover:bg-hover hover:border-fg-faint hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-canvas focus-visible:text-fg active:scale-[0.97] active:bg-subtle cursor-pointer"
              >
                <span className="h-1.5 w-1.5 rounded-full bg-accent animate-pulse" />
                <Plug className="nimbus-compact-only h-[var(--d-icon)] w-[var(--d-icon)] stroke-[1.75]" aria-hidden />
                <span className="nimbus-comfortable-only">Setup</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => (drawerTab ? setDrawerTab(null) : openPanel('mcp'))}
              title={`${drawerTab ? 'Hide' : 'Show'} tools & agents panel · Ctrl+.`}
              aria-label="Tools and agents panel"
              aria-pressed={!!drawerTab}
              className={`h-9 w-9 inline-flex items-center justify-center rounded-full border nimbus-density-transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-canvas active:scale-[0.97] cursor-pointer ${
                drawerTab
                  ? 'border-transparent bg-accent-tint text-accent-text'
                  : 'border-hairline bg-surface text-fg-muted hover:bg-hover hover:border-fg-faint hover:text-fg'
              }`}
            >
              <LayoutGrid className="h-[var(--d-icon)] w-[var(--d-icon)] stroke-[1.75]" />
            </button>
          </div>
        </div>

        {/* Smart Guard Approval (only if user switches out of Full Auto) */}
        {pendingApprovals.length > 0 && (
          <div className="shrink-0 px-6 pt-2 max-w-2xl mx-auto w-full space-y-2">
            {pendingApprovals.map((apr) => (
              <div
                key={apr.id}
                className="nimbus-enter-rise rounded-2xl border-[0.8px] border-warning bg-warning-tint px-4 py-2.5 flex items-center justify-between gap-3"
              >
                <div className="text-[13px] text-warning-text flex items-center gap-2 truncate">
                  <Shield className="w-3.5 h-3.5 shrink-0" />
                  <span className="truncate">{describeToolStep(apr.toolName, apr.args, true)}. Allow it?</span>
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

        {groupThread && activeTeam && <TeamBoard key={activeTeam.id} team={activeTeam} bots={state.projects} nameOf={displayNameOf} onOpenThread={openThread} />}

        <FindInChat
          open={find.open}
          focusKey={find.key}
          onClose={() => { setFind((f) => ({ ...f, open: false })); composerRef.current?.focus({ preventScroll: true }); }}
          listRef={messageListRef}
          scrollerRef={scrollContainerRef}
          signal={`${activeThread?.id} ${messages.length} ${shownCount} ${isRunning}`}
          onSearch={() => { bottomFollower.stop(); stickToBottomRef.current = false; }}
        />
        <QuoteSelection listRef={messageListRef} onQuote={askAbout} />

        {/* MESSAGE STREAM (hidden on the empty state, where the composer is centred) */}
        <div
          ref={scrollContainerRef}
          data-message-stream
          onScroll={handleStreamScroll}
          onWheel={noteUserScroll}
          onTouchMove={noteUserScroll}
          onKeyDown={noteUserScroll}
          className={isEmptyChat ? 'hidden' : 'relative z-10 flex-1 overflow-y-auto px-6 sm:px-10 py-4'}
        >
          <div ref={messageListRef} className="nimbus-message-list max-w-[760px] mx-auto w-full">
            {activeThread?.parentThreadId && (
              <div className="mb-3 flex items-center">
                <button
                  type="button"
                  disabled={!parentThread}
                  onClick={() => parentThread && void selectChat(parentThread)}
                  title={parentThread ? `Go back to ${threadTitle(parentThread, metadata[parentThread.id])}` : 'Original chat'}
                  className="inline-flex items-center gap-1.5 rounded-full border border-hairline bg-surface px-2.5 py-1 text-xs font-medium text-fg-muted transition hover:bg-hover hover:text-fg disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent cursor-pointer"
                >
                  <GitBranch className="h-3.5 w-3.5 shrink-0 text-accent-text" aria-hidden />
                  <span className="truncate max-w-[320px]">
                    Branched from {parentThread ? threadTitle(parentThread, metadata[parentThread.id]) : 'original chat'}
                  </span>
                </button>
              </div>
            )}
            {groupThread && <TeamMessages team={activeTeam} messages={messages} bots={state.projects} nameOf={displayNameOf} onOpenThread={openThread} entranceFor={entranceFor} />}
            {!groupThread && messages.map((msg, idx) => {
              if (idx < messages.length - shownCount) return null;
              const prev = idx > 0 ? messages[idx - 1] : null;
              const showDivider =
                !prev ||
                new Date(msg.createdAt).getTime() - new Date(prev.createdAt).getTime() > 60 * 60 * 1000;

              if (handoffs.hidden.has(msg.id)) return null;
              if (msg.team?.event === 'opened') {
                return (
                  <div key={msg.id} id={`message-${msg.id}`} tabIndex={-1} className={entranceFor(msg)}>
                    <TeamOpenedLine team={state.teamChats?.find((t) => t.id === msg.team!.id)} fallback={msg.content} bots={state.projects} nameOf={displayNameOf} onOpen={() => openThread(msg.team!.threadId ?? '')} />
                  </div>
                );
              }
              // In a bot's own chat for a team job: what it was asked, not the whole brief
              if (msg.team?.event === 'brief') {
                return <div key={msg.id} id={`message-${msg.id}`} className={`py-4 text-center text-[13px] text-fg-muted ${entranceFor(msg)}`}>{msg.team.label}</div>;
              }
              // The card above already says how it was answered
              const asked = msg.role === 'user' && signInOf(prev?.orchestration);
              if (asked && signInOutcome(asked, msg.content)) return null;
              const above = (handoffs.lines.get(msg.id) ?? []).map((line) => {
                const key = line.notes[0].id;
                if (line.kind !== 'sent') return <HandoffLine key={key} before="Message from" onOpen={openThread} bots={line.notes.map((n) => ({ ...lineBot(n.to, n.otherThreadId), handoffId: n.id }))} />;
                return <HandoffTalk key={key} from={lineBot(line.notes[0].from, null)} onOpen={openThread} bots={talkBots(line.notes, { handoffs: handoffsById, threads: threadsById, isBusy: (id) => busyThreads.has(id), bot: (n) => lineBot(n.to, n.otherThreadId), doing: botLiveLine })} />;
              });
              if (handoffs.alone.has(msg.id)) {
                return (
                  <div key={msg.id} id={`message-${msg.id}`} tabIndex={-1} className={entranceFor(msg)}>
                    {above}
                  </div>
                );
              }
              const note = msg.handoff;

              // Strip internal `[Attached files: ...]` prefix from rendered user bubble and show clean FileCards
              let displayContent = note ? handoffWords(msg.content, note) : msg.role === 'assistant' ? withoutUncheckedNote(msg.content) : msg.content;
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

              // Files found when the reply was made; replies from older versions only have the paths in their text
              const outputFiles = msg.role !== 'assistant' ? [] : msg.attachments?.length ? msg.attachments : extractFileCardsFromText(msg.content);

              const ag = msg.orchestration?.antigravity;
              const notes = [
                msg.proactive ? 'Follow-up' : '',
                ag?.question ? 'Waiting for your reply' : '',
                ag?.approval ? 'Waiting for your OK' : '',
              ].filter(Boolean);
              const isLatestFinished = !isRunning && idx === latestVisibleAssistantIdx;
              // A reply still being written (e.g. after a steer) gets no Copy/Retry/Shorter/More actions yet.
              const replyStillWorking =
                isRunning &&
                msg.role === 'assistant' &&
                Boolean(activeThread?.id) &&
                !msg.aside &&
                (runStartMsgCountRef.current[activeThread!.id] !== undefined &&
                    (activeThread?.messages || []).slice(runStartMsgCountRef.current[activeThread!.id]).some((m) => m.id === msg.id));
              let prevUserPrompt = '';
              if (msg.role === 'assistant') {
                for (let k = idx - 1; k >= 0; k -= 1) {
                  if (messages[k].role === 'user' && messages[k].content.trim()) {
                    prevUserPrompt = messages[k].content.trim();
                    break;
                  }
                }
              }
              const rewriteDisabled = !buildReplyRewriteRequest(messages, msg.id, 'shorter', isRunning || modelBusy);
              const pendingReply = messages.at(-1)?.orchestration?.antigravity;
              const userActionsDisabled = !displayContent.trim() || isRunning || modelBusy || Boolean(pendingReply?.pending || pendingReply?.approval || pendingReply?.question);
              const marginTop = !prev ? 0 : msg.role === 'user' ? 'var(--d-turn-gap)' : 'var(--d-intra-turn-gap)';

              return (
                <div key={msg.id} id={`message-${msg.id}`} tabIndex={-1} className="nimbus-density-transition" style={{ marginTop }}>
                  {showDivider && (
                    <div className="my-3 text-center text-[12.5px] text-fg-muted">
                      {formatTimeDivider(msg.createdAt)}
                    </div>
                  )}
                  {newFrom?.several && newFrom.messageId === msg.id && (
                    <div role="separator" aria-label="New replies" className="my-3 flex items-center gap-3 text-[12px] font-medium text-accent-text">
                      <span aria-hidden className="h-px flex-1 bg-accent/25" />New<span aria-hidden className="h-px flex-1 bg-accent/25" />
                    </div>
                  )}

                  {msg.role === 'system' && msg.kind === 'topic-break' ? (
                    <div className="my-5 text-center text-[12.5px] text-fg-muted">{msg.topicMeta?.topicTitle ? `New topic: ${msg.topicMeta.topicTitle}` : 'New topic'}</div>
                  ) : msg.role === 'user' && prev?.orchestration?.antigravity?.approval && ANSWERED[msg.content.trim()] ? (
                    <div className={`text-center text-[12.5px] text-fg-muted ${entranceFor(msg)}`}>{ANSWERED[msg.content.trim()]}</div>
                  ) : msg.role === 'user' ? (
                    <div className={`group/msg relative flex flex-col items-end gap-2 ${entranceFor(msg)}`}>
                      {attachedCards.map((f, i) => (
                        <AttachmentCard key={i} file={f} />
                      ))}
                      {note && (
                        <div className="self-center">
                          <HandoffLine before="Message from" bots={[lineBot(note.from, note.otherThreadId)]} onOpen={openThread} />
                        </div>
                      )}
                      {displayContent && (
                        <SentBubble text={displayContent} />
                      )}
                      <div
                        role="toolbar"
                        aria-label="Message actions"
                        data-open={openMsgMenuId === msg.id || copiedMsgId === msg.id || undefined}
                        data-side="left"
                        className="nimbus-msg-actions"
                      >
                        <button
                          type="button"
                          onClick={() => handleCopyMessage(msg.id, displayContent || msg.content)}
                          title={copiedMsgId === msg.id ? 'Copied' : 'Copy'}
                          aria-label={copiedMsgId === msg.id ? 'Copied' : 'Copy message'}
                          className={`nimbus-reply-action-btn ${copiedMsgId === msg.id ? 'nimbus-reply-action-btn--copied' : ''}`}
                        >
                          {copiedMsgId === msg.id ? (
                            <Check className="h-3.5 w-3.5 stroke-[1.75]" aria-hidden />
                          ) : (
                            <Copy className="h-3.5 w-3.5 stroke-[1.75]" aria-hidden />
                          )}
                        </button>
                        <div className="relative" data-msg-menu-wrap={msg.id}>
                          <button
                            type="button"
                            aria-label="More message actions"
                            title="More actions"
                            aria-haspopup="menu"
                            aria-expanded={openMsgMenuId === msg.id}
                            onClick={(e) => toggleMsgMenu(msg.id, e.currentTarget)}
                            className="nimbus-reply-action-btn"
                          >
                            <MoreHorizontal className="h-3.5 w-3.5 stroke-[1.75]" aria-hidden />
                          </button>
                          {openMsgMenuId === msg.id && (
                            <div
                              role="menu"
                              aria-label="More message actions"
                              data-up={msgMenuUp || undefined}
                              className="nimbus-msg-menu"
                            >
                              <div className="px-2.5 pb-1 pt-1.5 text-[11.5px] text-fg-muted">{formatTimeDivider(msg.createdAt)}</div>
                              <button
                                type="button"
                                role="menuitem"
                                disabled={userActionsDisabled}
                                onClick={() => {
                                  setOpenMsgMenuId(null);
                                  if (userActionsDisabled || isThreadRunning(activeThread?.id)) return;
                                  const said = splitQuote(displayContent);
                                  setPromptInput(said.text);
                                  setQuote(said.quote);
                                  composerRef.current?.focus();
                                }}
                                className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs text-fg hover:bg-hover disabled:opacity-45 cursor-pointer disabled:cursor-default focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                              >
                                <Pencil className="h-3.5 w-3.5 stroke-[1.75] text-fg-muted" aria-hidden />
                                <span>Edit</span>
                              </button>
                              <button
                                type="button"
                                role="menuitem"
                                disabled={userActionsDisabled}
                                onClick={() => {
                                  setOpenMsgMenuId(null);
                                  if (userActionsDisabled || isThreadRunning(activeThread?.id)) return;
                                  void sendPrompt(displayContent, { preserveDraft: true });
                                }}
                                className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs text-fg hover:bg-hover disabled:opacity-45 cursor-pointer disabled:cursor-default focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                              >
                                <RotateCw className="h-3.5 w-3.5 stroke-[1.75] text-fg-muted" aria-hidden />
                                <span>Resend</span>
                              </button>
                              <button
                                type="button"
                                role="menuitem"
                                onClick={() => {
                                  setOpenMsgMenuId(null);
                                  void handleBranch(msg.id);
                                }}
                                className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs text-fg hover:bg-hover cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                              >
                                <GitBranch className="h-3.5 w-3.5 stroke-[1.75] text-fg-muted" aria-hidden />
                                <span>Branch</span>
                              </button>
                            </div>
                          )}
                        </div>
                      </div>
                    </div>
                  ) : (
                    <div className={`group/msg relative flex flex-col items-start ${entranceFor(msg)}`}>
                      <div
                        className="nimbus-density-transition w-full space-y-2 bg-transparent p-0 text-fg"
                        style={{
                          fontSize: 'var(--d-text, 15px)',
                          lineHeight: 'var(--d-leading, 1.52)',
                        }}
                      >
                        {above}
                        {note && (
                          <HandoffLine
                            onOpen={openThread}
                            before={note.event === 'reply' ? 'Message from' : ''}
                            bots={[lineBot(note.to, note.otherThreadId)]}
                            after={note.event === 'reply' ? '' : note.event === 'waiting' ? 'needs you' : note.event === 'failed' ? 'couldn’t finish' : note.event === 'refused' ? 'wasn’t asked' : ''}
                            mood={note.event === 'waiting' ? 'approval' : note.event === 'failed' ? 'error' : 'idle'}
                          />
                        )}
                        {(() => {
                          const runStartIdx = activeThread?.id ? runStartMsgCountRef.current[activeThread.id] : undefined;
                          const inThisRun =
                            runStartIdx !== undefined &&
                            (activeThread?.messages || []).slice(runStartIdx).some((m) => m.id === msg.id);
                          const isInProgressAssistant = Boolean(
                            isRunning && !msg.aside && inThisRun && idx === messages.length - 1,
                          );
                          const backendSteers = (msg as ThreadMessageWithSteers).steers || [];
                          if (isInProgressAssistant && liveStreamText) return <LiveWords threadId={liveRunThreadId ?? ''} steers={(msg as ThreadMessageWithSteers).steers || []} bots={mentionBots} about={handoffs.names.get(msg.id) ?? NO_NAMES} />;
                          const effectiveContent = isInProgressAssistant ? msg.content : displayContent;
                          if (isInProgressAssistant && !effectiveContent.trim()) return null;
                          return (
                            <BotMentions value={{ bots: mentionBots, about: handoffs.names.get(msg.id) ?? NO_NAMES }}>
                            <ReplyBodyWithSteers
                              content={effectiveContent}
                              whole={Boolean(msg.orchestration?.antigravity?.approval)}
                              steers={backendSteers}
                              streaming={isInProgressAssistant}
                            />
                            </BotMentions>
                          );
                        })()}
                        {!replyStillWorking && outputFiles.length > 0 && (
                          <ReplyFiles files={outputFiles} quietIfMissing={!msg.attachments?.length} />
                        )}
                        {msg.team?.threadId && <div className="pl-4"><TeamLink label={teamLinkLabel(msg.team)} onClick={() => openThread(msg.team!.threadId!)} /></div>}
                        {!replyStillWorking && <SourceList sources={sourcesOf(msg.orchestration)} />}
                        {!replyStillWorking && <LearnedLine lessons={msg.orchestration?.learned} />}
                        {!replyStillWorking && <FinishedStepsChip trace={msg.orchestration} />}
                        {(() => {
                          const msgThreadId = unifiedStream.messageThreadIds.get(msg.id) ?? activeThread?.id;
                          const signIn = signInOf(msg.orchestration);
                          return (
                            <>
                              {msg.orchestration?.antigravity?.approval && (
                                <ApprovalCard
                                  approval={msg.orchestration.antigravity.approval}
                                  active={idx === messages.length - 1}
                                  disabled={isRunning}
                                  onDecide={(d) => sendPrompt(d, { threadId: msgThreadId })}
                                />
                              )}
                              {signIn ? (
                                <SignInCard
                                  request={signIn}
                                  onSubmit={async (input) => (msgThreadId && (await window.nimbus?.vaultForm?.({ threadId: msgThreadId, messageId: msg.id, input }))) || { ok: false, text: 'Reopen this chat and try again.' }}
                                  onOpenVault={() => openSettings('vault')}
                                  reply={messages[idx + 1]?.role === 'user' ? messages[idx + 1].content : undefined}
                                  onOpen={async () => { if (msgThreadId) await window.nimbus?.openSignIn(msgThreadId, msg.id); }}
                                  active={idx === messages.length - 1}
                                  disabled={isRunning}
                                  onAnswer={(text) => void sendPrompt(text, { threadId: msgThreadId })}
                                />
                              ) : null}
                              {(msg.orchestration?.antigravity?.connect || []).slice(0, 3).map((app) => (
                                <ConnectCard
                                  key={`connect-${app}`}
                                  app={app}
                                  active={idx === messages.length - 1}
                                  disabled={isRunning}
                                  onAnswer={(text) => void sendPrompt(text, { threadId: msgThreadId })}
                                />
                              ))}
                              {(msg.orchestration?.antigravity?.plugins || [])
                                .filter((p) => PLUGIN_ID_RE.test(p))
                                .slice(0, 3)
                                .map((p) => (
                                  <PluginCard
                                    key={p}
                                    plugin={p}
                                    active={idx === messages.length - 1}
                                    disabled={isRunning}
                                    onAnswer={(text) => void sendPrompt(text, { threadId: msgThreadId })}
                                  />
                                ))}
                            </>
                          );
                        })()}
                      </div>
                      {!replyStillWorking && msg.reaction && <ReactionBadge value={msg.reaction} onRemove={() => react(unifiedStream.messageThreadIds.get(msg.id) ?? activeThread?.id, msg.id, null)} />}
                      {!replyStillWorking && <div
                        role="toolbar"
                        aria-label="Reply actions"
                        data-open={openMsgMenuId === msg.id || copiedMsgId === msg.id || readingId === msg.id || undefined}
                        data-side="right"
                        className="nimbus-msg-actions"
                      >
                        <button
                          type="button"
                          onClick={() => handleCopyMessage(msg.id, msg.content)}
                          title={copiedMsgId === msg.id ? 'Copied' : 'Copy'}
                          aria-label={copiedMsgId === msg.id ? 'Copied' : 'Copy reply'}
                          className={`nimbus-reply-action-btn ${copiedMsgId === msg.id ? 'nimbus-reply-action-btn--copied' : ''}`}
                        >
                          {copiedMsgId === msg.id ? (
                            <Check className="h-4 w-4 stroke-[1.75]" aria-hidden />
                          ) : (
                            <Copy className="h-4 w-4 stroke-[1.75]" aria-hidden />
                          )}
                        </button>
                        {readingId === msg.id && (
                          <button type="button" onClick={stopReading} title="Stop reading" aria-label="Stop reading" className="nimbus-reply-action-btn text-accent-text">
                            <Square className="h-3.5 w-3.5 fill-current stroke-[1.75]" aria-hidden />
                          </button>
                        )}
                        <button
                          type="button"
                          disabled={isRunning || !prevUserPrompt}
                          onClick={() => prevUserPrompt && void sendPrompt(prevUserPrompt)}
                          title="Retry"
                          aria-label="Retry"
                          className="nimbus-reply-action-btn"
                        >
                          <RotateCcw className="h-4 w-4 stroke-[1.75]" aria-hidden />
                        </button>
                        <div className="relative" data-msg-menu-wrap={msg.id}>
                          <button
                            type="button"
                            aria-label="More reply actions"
                            title="More actions"
                            aria-haspopup="menu"
                            aria-expanded={openMsgMenuId === msg.id}
                            onClick={(e) => toggleMsgMenu(msg.id, e.currentTarget)}
                            className="nimbus-reply-action-btn"
                          >
                            <MoreHorizontal className="h-4 w-4 stroke-[1.75]" aria-hidden />
                          </button>
                          {openMsgMenuId === msg.id && (
                            <div
                              role="menu"
                              aria-label="More reply actions"
                              data-up={msgMenuUp || undefined}
                              className="nimbus-msg-menu"
                            >
                              <ReactionRow value={msg.reaction} onReact={(r) => { setOpenMsgMenuId(null); react(unifiedStream.messageThreadIds.get(msg.id) ?? activeThread?.id, msg.id, r); }} />
                              <div className="px-2.5 pb-1 pt-0.5 text-[11.5px] text-fg-muted">{[formatTimeDivider(msg.createdAt), ...notes].join(' · ')}</div>
                              <button type="button" role="menuitem" onClick={() => { setOpenMsgMenuId(null); askAbout(displayContent); }} className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs text-fg hover:bg-hover cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent">
                                <Reply className="h-3.5 w-3.5 stroke-[1.75] text-fg-muted" aria-hidden />
                                <span>Reply</span>
                              </button>
                              <button type="button" role="menuitem" onClick={() => { setOpenMsgMenuId(null); if (readingId === msg.id) stopReading(); else readAloud(msg.id, displayContent, showToast); }} className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs text-fg hover:bg-hover cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent">
                                {readingId === msg.id ? <Square className="h-3.5 w-3.5 stroke-[1.75] text-fg-muted" aria-hidden /> : <Volume2 className="h-3.5 w-3.5 stroke-[1.75] text-fg-muted" aria-hidden />}
                                <span>{readingId === msg.id ? 'Stop reading' : 'Read aloud'}</span>
                              </button>
                              {msg.previousContent !== undefined && activeThread?.id && (
                                <button
                                  type="button"
                                  role="menuitem"
                                  onClick={() => {
                                    setOpenMsgMenuId(null);
                                    void window.nimbus?.undoMessageRewrite?.(activeThread.id, msg.id);
                                  }}
                                  className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs text-fg hover:bg-hover cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                                >
                                  <Undo2 className="h-3.5 w-3.5 stroke-[1.75] text-fg-muted" aria-hidden />
                                  <span>{msg.rewriteMode === 'detail' ? 'Undo longer' : 'Undo shorter'}</span>
                                </button>
                              )}
                              <button
                                type="button"
                                role="menuitem"
                                disabled={rewriteDisabled}
                                onClick={() => {
                                  setOpenMsgMenuId(null);
                                  rewriteReply(msg.id, 'shorter');
                                }}
                                className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs text-fg hover:bg-hover disabled:opacity-45 cursor-pointer disabled:cursor-default focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                              >
                                <Minimize2 className="h-3.5 w-3.5 stroke-[1.75] text-fg-muted" aria-hidden />
                                <span>Shorter</span>
                              </button>
                              <button
                                type="button"
                                role="menuitem"
                                disabled={rewriteDisabled}
                                onClick={() => {
                                  setOpenMsgMenuId(null);
                                  rewriteReply(msg.id, 'detail');
                                }}
                                className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs text-fg hover:bg-hover disabled:opacity-45 cursor-pointer disabled:cursor-default focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                              >
                                <Maximize2 className="h-3.5 w-3.5 stroke-[1.75] text-fg-muted" aria-hidden />
                                <span>Longer</span>
                              </button>
                              <button
                                type="button"
                                role="menuitem"
                                onClick={() => {
                                  setOpenMsgMenuId(null);
                                  void handleBranch(msg.id);
                                }}
                                className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs text-fg hover:bg-hover cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                              >
                                <GitBranch className="h-3.5 w-3.5 stroke-[1.75] text-fg-muted" aria-hidden />
                                <span>Branch</span>
                              </button>
                            </div>
                          )}
                        </div>
                      </div>}
                      {msg.routineSuggestion && activeThread && (
                        <RoutineSuggestionCard
                          suggestion={msg.routineSuggestion}
                          threadId={activeThread.id}
                          messageId={msg.id}
                          onAdded={() => {
                            showToast('Routine draft saved. Open it to test before enabling.');
                            openPanel('agents');
                            setPanelTarget('routines');
                          }}
                        />
                      )}
                      {/* Offer to update a taught skill after a failed replay or user fix */}
                      {isLatestFinished && idx === messages.length - 1 && !modelBusy && (() => {
                        const fixSkill =
                          (msg.orchestration?.skillReplay?.offerFix && msg.orchestration.skillReplay.skillName) ||
                          msg.orchestration?.skillFixCandidate?.skillName ||
                          null;
                        if (!fixSkill) return null;
                        const bare = fixSkill.replace(/^nimbus-/, '');
                        return (
                          <div className="mt-2.5 flex flex-wrap gap-2 animate-nimbus-msg-in">
                            <button
                              type="button"
                              onClick={() => void handleProposeSkillFix(fixSkill)}
                              className="inline-flex items-center gap-1.5 rounded-full border border-hairline bg-surface px-3 py-1.5 text-xs font-medium text-fg transition hover:bg-hover cursor-pointer"
                            >
                              <Sparkles className="h-3.5 w-3.5 text-accent-text" aria-hidden />
                              <span>Update /{bare} with this fix?</span>
                            </button>
                          </div>
                        );
                      })()}
                      {/* Offers a bot posted on its own (connected-app updates): Yes / Not now for each */}
                      {(() => {
                        const ids = (msg.orchestration as { offers?: unknown } | undefined)?.offers;
                        return Array.isArray(ids) && ids.length ? <OfferChoices ids={ids.map(String)} offers={state?.offers ?? []} /> : null;
                      })()}
                      {/* What the bot offers to do next: only under the latest answer, gone once you reply */}
                      {isLatestFinished && idx === messages.length - 1 && !modelBusy && (() => {
                        const next = nextStepsOf(msg.orchestration);
                        if (!next.length) return null;
                        return (
                          <div role="group" aria-label="Suggested next steps" className="mt-2.5 flex flex-wrap gap-2 animate-nimbus-msg-in">
                            {next.map((step) => (
                              <button
                                key={step}
                                type="button"
                                onClick={() => {
                                  if (isThreadRunning(activeThread?.id)) return;
                                  void sendPrompt(step, { preserveDraft: true });
                                }}
                                className="group/next inline-flex max-w-full items-center gap-1.5 rounded-full border border-hairline bg-surface px-3 py-1.5 text-left text-[13.5px] text-fg transition hover:bg-hover hover:border-fg-faint/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent active:scale-[0.98] cursor-pointer"
                              >
                                <CornerDownRight className="h-3.5 w-3.5 shrink-0 stroke-[1.75] text-fg-muted group-hover/next:text-accent-text" aria-hidden />
                                <span className="truncate">{step}</span>
                              </button>
                            ))}
                          </div>
                        );
                      })()}
                    </div>
                  )}
                </div>
              );
            })}

            {longJob && (
              <StillWorking
                now={longJob.orchestration?.antigravity?.now}
                checklist={longJob.orchestration?.checklist}
                since={activeThread?.messages.slice(0, activeThread.messages.indexOf(longJob)).findLast((m) => m.role === 'user')?.createdAt ?? longJob.createdAt}
              />
            )}
            {/* Optimistic instant user chip — hidden once backend saves the run's user message or any user message after last assistant matches */}
            {(() => {
              if (!optimisticUserText) return null;
              const threadId = activeThread?.id;
              const trimmedOpt = optimisticUserText.trim();
              liveShownRef.current.user = trimmedOpt;
              // runStartMsgCountRef counts the full saved list (including hidden internal prompts), so compare against it, not the filtered `messages`.
              const allMsgs = activeThread?.messages || [];
              const savedId = threadId ? savedRunUserMsgIdRef.current[threadId] : undefined;
              if (savedId && allMsgs.some((m) => m.id === savedId)) return null;

              const runStartIdx = threadId ? runStartMsgCountRef.current[threadId] : undefined;
              const turnMsgs = runStartIdx !== undefined ? allMsgs.slice(runStartIdx) : allMsgs;
              const matchedInTurn = turnMsgs.find(
                (m) => m.role === 'user' && m.content.trim().endsWith(trimmedOpt),
              );
              if (matchedInTurn) {
                if (threadId) savedRunUserMsgIdRef.current[threadId] = matchedInTurn.id;
                return null;
              }

              // Fallback: steering saves the in-progress reply right after the user message, so also look just behind it.
              const trailingUserMatch = allMsgs
                .slice(-3)
                .find((m) => m.role === 'user' && m.content.trim().endsWith(trimmedOpt));
              if (trailingUserMatch) {
                if (threadId) savedRunUserMsgIdRef.current[threadId] = trailingUserMatch.id;
                return null;
              }
              return (
                <div className="nimbus-density-transition flex flex-col items-end gap-1" style={{ marginTop: messages.length ? 'var(--d-turn-gap, 22px)' : 0 }}>
                  {optimisticFiles.map((f, i) => (
                    <AttachmentCard key={i} file={f} />
                  ))}
                  <SentBubble text={optimisticUserText} />
                </div>
              );
            })()}

            {/* Live thinking, searching, switching, working, & streaming response */}
            {!groupThread &&
              (() => {
                const threadId = activeThread?.id;
                const runStartIdx = threadId ? runStartMsgCountRef.current[threadId] : undefined;
                const turnMsgs = runStartIdx !== undefined ? (activeThread?.messages || []).slice(runStartIdx) : [];
                const persistedRunAssistant = [...turnMsgs].reverse().find((m) => m.role === 'assistant' && !m.aside);
                // A background run can follow other replies in the same stretch: only its own words count as shown
                const lastSaid = (activeThread?.messages || []).findLast((m) => m.role === 'assistant' && !m.aside)?.content.trim();
                const alreadyRenderedInList = !backgroundRun && Boolean(persistedRunAssistant);
                if (liveStreamText.trim()) liveShownRef.current.assistant = liveStreamText.trim().slice(0, 60);

                const runningStep = liveTrace?.steps.find((s) => s.status === 'running');
                const liveWorking =
                  Boolean(runningStep) ||
                  Boolean(liveTrace?.checklist?.some((i) => i.status === 'in_progress'));
                const stepHint = `${runningStep?.label ?? ''} ${runningStep?.toolName ?? ''}`.toLowerCase();
                const isSearching = /\b(search|web|fetch|browse|read|find|grep|glob|lookup|look up|query)\b/.test(stepHint);
                const liveMascotMood: MascotState['mood'] = isSearching
                    ? 'thinking'
                    : liveWorking
                      ? 'orchestrating'
                      : liveStreamText
                        ? 'speaking'
                        : 'thinking';
                const livePrompt = optimisticUserText || turnMsgs.find((m) => m.role === 'user' && !m.aside)?.content || [...(activeThread?.messages || [])].reverse().find((m) => m.role === 'user')?.content || '';
                const liveStatusPhrase = liveProgressLine({ checklist: liveTrace?.checklist, steps: liveTrace?.steps, prompt: livePrompt });
                const liveScene = workScene({ steps: liveTrace?.steps, prompt: livePrompt, talking: Boolean(liveStreamText.trim()) });
                return (
                  <div data-live className="nimbus-density-transition flex flex-col items-start gap-2" style={{ marginTop: isLive ? 'var(--d-intra-turn-gap)' : 0 }}>
                    {isLive && !alreadyRenderedInList && liveStreamText && (
                      <LiveReply threadId={(backgroundRun ? threadId : liveRunThreadId) ?? ''} said={backgroundRun || messages.at(-1)?.role === 'assistant' ? lastSaid : undefined} />
                    )}
                    <WorkingRow key={threadId} show={isLive} text={liveStatusPhrase} mood={liveMascotMood} scene={liveScene} look={activeLook} accent={accent} seed={activeBot.id} since={liveRun?.startedAt} />
                  </div>
                );
              })()}

            <div ref={bottomRef} aria-hidden style={{ height: `${composerHeight + 24}px` }} />
          </div>
        </div>

        {/* Pill composer and empty-chat greeting */}
        <div
          ref={composerDockRef}
          className={
            isEmptyChat
              ? 'relative z-10 flex-1 overflow-y-auto px-6 sm:px-10 pb-5 pt-[12vh] bg-transparent'
              : 'relative z-10 shrink-0 px-6 sm:px-10 pb-5 pt-2 bg-transparent'
          }
        >
          {newAbove && !showLatestBtn && !isEmptyChat && (
            <div className="pointer-events-none absolute -top-16 left-0 right-0 z-20 flex h-16 items-end justify-center pb-2.5">
              <button
                type="button"
                onClick={jumpToNew}
                className="nimbus-enter-pop pointer-events-auto inline-flex h-8 items-center gap-1.5 rounded-full border border-hairline bg-surface px-3 text-xs font-medium text-fg shadow-md transition hover:bg-hover active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent cursor-pointer"
              >
                <ArrowUp className="h-3.5 w-3.5 stroke-[1.75]" aria-hidden />
                <span>Jump to new</span>
              </button>
            </div>
          )}
          {showLatestBtn && !isEmptyChat && !/^\/[\w-]*$/.test(promptInput) && (
            <div
              data-latest-fade="true"
              className="nimbus-chat-bottom-fade pointer-events-none absolute -top-16 left-0 right-0 z-20 flex h-16 items-end justify-center pb-2.5"
            >
              <button
                type="button"
                onClick={() => {
                  stickToBottomRef.current = true;
                  setShowLatestBtn(false);
                  scrollToBottom('smooth');
                }}
                aria-label="Scroll to latest messages"
                className="pointer-events-auto inline-flex h-8 items-center gap-1.5 rounded-full border border-hairline bg-surface px-3 text-xs font-medium text-fg shadow-md transition hover:bg-hover active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent cursor-pointer"
              >
                <ArrowDown className="h-3.5 w-3.5 stroke-[1.75]" aria-hidden />
                <span>Latest</span>
              </button>
            </div>
          )}
          <div className="max-w-[760px] mx-auto space-y-2">
            {isEmptyChat && (
              <div className="flex flex-col items-center text-center pb-[41px] animate-nimbus-msg-in">
                <div className="relative">
                  <div
                    aria-hidden
                    className="nimbus-brand-glow pointer-events-none absolute -inset-6 rounded-full"
                  />
                  <div className="relative">
                    <DraggableMascot
                      mode="spring-back"
                      maxRadius={120}
                      ariaLabel={`Drag or click ${botDisplayName}`}
                      onDragStart={() => setHeroDragging(true)}
                      onDragEnd={(info) => {
                        setHeroDragging(false);
                        if (info.distance >= 28) {
                          const msg = petGreetings[petIndex % petGreetings.length];
                          setPetIndex((i) => i + 1);
                          showToast(msg);
                        }
                      }}
                    >
                      <CloudMascotAvatar
                        mood={heroDragging ? 'speaking' : effectiveMascotMood}
                        size={108}
                        interactive
                        hovered={heroDragging}
                        accent={accent}
                        look={activeLook}
                        seed={activeBot.id}
                      />
                    </DraggableMascot>
                  </div>
                </div>
                <h1 className="mt-4 text-2xl font-semibold tracking-tight text-fg">
                  {new Date().getHours() < 12 ? 'Good morning' : new Date().getHours() < 18 ? 'Good afternoon' : 'Good evening'}. What should {botShortName} do?
                </h1>
                <p className="mt-1.5 max-w-lg text-[13.5px] text-fg-muted leading-relaxed">
                  <span className="font-medium text-fg">{botDisplayName}</span>
                  {activeBotJob && (
                    <>
                      <span aria-hidden className="mx-1.5 text-fg-faint">·</span>
                      <span>{activeBotJob}</span>
                    </>
                  )}
                </p>

                {/* Suggestion cards with icons (V1) */}
                <div className="grid w-full max-w-xl grid-cols-1 gap-2 pt-5 sm:grid-cols-2">
                  {[
                    {
                      label: 'See what’s on my screen',
                      sub: 'Summarize open windows and tabs',
                      prompt: 'Take a quick look at my screen and summarize what I have open.',
                      Icon: Monitor,
                    },
                    {
                      label: 'Check connected apps',
                      sub: 'See your connected apps',
                      prompt: 'Which apps are connected right now?',
                      Icon: Plug,
                    },
                    {
                      label: 'Organize my open apps',
                      sub: 'List running apps and windows',
                      prompt: 'List my running apps and open windows.',
                      Icon: AppWindow,
                    },
                    {
                      label: 'Summarize a file',
                      sub: 'Drop any PDF, doc, or sheet here',
                      prompt: 'Help me summarize a document on my Desktop.',
                      Icon: FileText,
                    },
                  ].map((card) => {
                    const Icon = card.Icon;
                    return (
                      <button
                        key={card.label}
                        type="button"
                        onClick={() => sendPrompt(card.prompt)}
                        className="flex items-start gap-3 rounded-2xl border border-hairline bg-surface p-3 text-left transition hover:bg-hover hover:border-fg-faint/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent active:scale-[0.98] cursor-pointer"
                      >
                        <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-raised text-accent-text">
                          <Icon className="h-4 w-4 stroke-[1.75]" aria-hidden />
                        </span>
                        <span className="min-w-0">
                          <span className="block text-sm font-medium text-fg truncate">{card.label}</span>
                          <span className="block text-xs text-fg-muted truncate">{card.sub}</span>
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
            <div
              onMouseDownCapture={(e) => {
                if (historyOpen && composerRef.current && (e.target === composerRef.current || composerRef.current.contains(e.target as Node))) {
                  setHistoryOpen(false);
                }
              }}
            >
            {cannotAnswer && (
              <div role="status" className="nimbus-enter-fade mx-auto mb-2 flex w-full max-w-3xl items-center justify-between gap-3 px-4 text-[13px] text-fg-muted">
                <span>{antigravity?.signedOut ? 'Sign in with Google so your bots can answer.' : 'One step left before your bots can answer.'}</span>
                <button type="button" onClick={() => openSetup()} className="shrink-0 cursor-pointer rounded-full bg-fg px-3.5 py-1.5 text-[13px] font-medium text-canvas hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent">{antigravity?.signedOut ? 'Sign in' : 'Connect'}</button>
              </div>
            )}
            <Composer
              inputRef={composerRef}
              value={promptInput}
              onChange={(v) => setPromptInput(v)}
              botName={groupThread ? 'the group' : botShortName}
              files={pendingFiles}
              onFiles={attachFiles}
              onPasteFiles={(files) => void pasteFiles(files)}
              quote={activeDraft.quote}
              onRemoveQuote={() => setQuote('')}
              onRemoveFile={(index) => setPendingFiles((files) => files.filter((_, i) => i !== index))}
              driveConnected={driveConnected}
              onTakeScreenshot={handleTakeScreenshot}
              onPoint={window.nimbus?.pointAtScreen ? () => void pointAtScreen() : undefined}
              running={isRunning}
              canStop={activeTeamLive || Boolean(activeThread?.id && backgroundThreads.has(activeThread.id))}
              backgroundStatusText={(() => {
                if (activeTeamLive) return 'Stop the team';
                if (!activeThread?.id || !backgroundThreads.has(activeThread.id)) return undefined;
                const run = backgroundRuns[activeThread.id];
                const prompt = [...(activeThread.messages || [])].reverse().find((m) => m.role === 'user')?.content || '';
                return `${liveProgressLine({ checklist: run?.trace?.checklist, steps: run?.trace?.steps, prompt })}…`;
              })()}
              onStopBackground={() => {
                window.nimbus?.cancelRun(activeTeamLive ? groupThread?.id : undefined)
                  .then((res) => { if (res?.message) showToast(res.message); })
                  .catch(() => showToast('Could not stop the reply. Try again.'));
              }}
              dragging={isDraggingFile}
              onSend={() => {
                setSendShakeCount((c) => c + 1);
                if (isRunning) void handleFollowUp();
                else void sendPrompt();
              }}
              seasonalEffects={seasonalEffects}
              sendShakeCount={sendShakeCount}
              onStop={handleStop}
              model={state.settings.model}
              engine={engineOf(state.settings.provider) || undefined}
              engines={engineOf(state.settings.provider) ? engineChoices({ antigravity: Boolean(antigravity?.ready), chatgpt: chatgptReady }) : []}
              onEngineChange={(id) => useEngine(id as ProviderId)}
              models={state.settings.provider === 'antigravity-pro' ? [
                { id: 'auto', label: 'Auto' },
                { id: 'fast', label: 'Fast' },
                { id: 'max', label: 'Max' },
              ] : modelCatalog[state.settings.provider] || []}
              modelBusy={modelBusy}
              onModelChange={async (model) => {
                if (!window.nimbus) return;
                setModelBusy(true);
                try {
                  const settings = await window.nimbus.updateSettings({ model });
                  setState((current) => current ? { ...current, settings } : current);
                } catch { showToast('Could not change the reply speed. Try again.'); }
                finally { setModelBusy(false); }
              }}
              onTeachTask={openTeachStartOrStop}
              teachStatus={teachStatus}
              onTeachPauseToggle={() => void window.nimbus?.teachPauseToggle?.()}
              onTeachStop={() => void handleStopTeach()}
              onTeachCancel={() => {
                teachMicRef.current?.cancel();
                teachMicRef.current = null;
                void window.nimbus?.teachCancel?.();
              }}
              skillsVersion={skillsVersion}
            />
            </div>
          </div>
        </div>
        <Glide
          scope={activeThread?.id}
          signal={`${messages.length} ${isRunning} ${Boolean(optimisticUserText)} ${Boolean(liveStreamText)}`}
          items={chatItems}
          settle={() => { if (stickToBottomRef.current) scrollToBottom('instant'); }}
          staggerMs={14}
        />
      </main>

      {/* ON-DEMAND SLIDE-OVER DRAWER (MCP, Files, Routines, Project Brain) */}
      {drawerPresence.mounted && shownDrawerTab && (
        <div
          ref={inspectorRef}
          className="nimbus-panel-wrap"
          data-state={drawerPresence.closing ? 'closing' : 'open'}
          inert={drawerPresence.closing}
          style={{ '--panel-w': `${drawerWidth}px` } as React.CSSProperties}
        >
        <RightInspector
          activeTab={shownDrawerTab}
          onTabChange={setDrawerTab}
          onClose={() => setDrawerTab(null)}
          platform={platform}
          width={drawerWidth}
          onWidthChange={setDrawerWidth}
          agents={agents}
          cliAgents={cliAgents}
          gateway={gateway}
          routines={(state.routines || []).filter((r) => !pendingRoutineIds.has(r.id))}
          prWatches={state.prWatches ?? []}
          workThreads={state.threads}
          workJobs={state.jobs ?? []}
          workHandoffs={state.handoffs ?? []}
          onOpenWorkChat={(threadId, messageId) => void openWorkChat(threadId, messageId)}
          onWatchPullRequest={(url, readiness) => window.nimbus!.watchPullRequest({ url, readiness, threadId: state.activeThreadId })}
          activeThreadId={activeThread?.id}
          mascotState={mascotState}
          mcp={{ ...mcp, servers: mcp.servers.filter((s) => !pendingServerIds.has(s.id)) }}
          antigravity={antigravity}
          project={activeBot}
          activeModelTier={state.settings.model}
          onSelectAntigravityTier={async (tier) => {
            // The speed applies to the engine in use; ChatGPT keeps running on ChatGPT
            await window.nimbus?.updateSettings({ provider: state.settings.provider === 'cli-codex' ? 'cli-codex' : 'antigravity-pro', model: tier });
            showToast(`Model routing · ${tier}`);
          }}
          onOpenAddMcp={() => setAddMcpOpen(true)}
          onRegisterAntigravity={handleRegisterAntigravity}
          onImportMcp={handleImportMcp}
          onSetAntigravityMcp={handleSetAntigravityMcp}
          mcpBusyId={mcpBusyId}
          onToggleServer={async (id, en) => {
            await window.nimbus?.toggleMcpServer(id, en);
          }}
          onReconnectServer={async (id) => {
            await window.nimbus?.reconnectMcpServer(id);
          }}
          onRemoveServer={async (id) => {
            scheduleRemoveServer(id);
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
            scheduleRemoveRoutine(id);
          }}
          onOpenConnectorsDirectory={() => openSettings('mcp')}
          onOpenSettings={(tab) => openSettings(tab)}
          panelTarget={panelTarget}
          onTeachTask={openTeachStartOrStop}
          onEditSkill={(skill) => void openEditExistingSkill(skill)}
          skillsVersion={skillsVersion}
        />
        </div>
      )}
      </div>

      <CommandPalette
        open={paletteOpen}
        onClose={() => setPaletteOpen(false)}
        commands={commands}
        threads={state.threads.filter((thread) => thread.team?.role !== 'work' && !pendingThreadIds.has(thread.id) && (thread.messages.length || thread.id === activeThread?.id))}
        projects={state.projects}
        metadata={metadata}
        disabled={creatingThread}
        onSelect={selectChat}
        onError={showToast}
      />
      <ToastStack />
      <PhoneMascotSync bots={state.projects} />
      {reportPresence.mounted && shownReportId && <ReportViewer id={shownReportId} closing={reportPresence.closing} onClose={() => setReportId(null)} onToast={showToast} />}
      <Overview
        tab={overviewTab}
        onTab={setOverviewTab}
        onClose={() => setOverviewTab(null)}
        threads={state.threads}
        routines={state.routines || []}
        waiting={waitingForYou}
        ideas={ideas}
        bots={state.projects}
        nameOf={displayNameOf}
        onOpen={(threadId, messageId) => void openWorkChat(threadId, messageId)}
        onOpenRoutines={(botId) => void switchBot(botId).then(() => { openPanel('agents'); setPanelTarget('routines'); }, () => showToast('Could not open this bot. Try again.'))}
      />
      <ShareBotDialog
        bot={state.projects.find((p) => p.id === shareBotId) || null}
        routines={state.routines || []}
        onClose={() => setShareBotId(null)}
        onToast={showToast}
      />
      <AppIconSync look={activeLook} />
      {/* Unified Settings Page (U6) */}
      <SettingsPage
        open={settingsOpen}
        initialSection={settingsSection}
        onClose={() => setSettingsOpen(false)}
        platform={platform}
        settings={state.settings}
        modelCatalog={modelCatalog}
        antigravity={antigravity}
        install={installStatus}
        permissions={permissions}
        projects={state.projects}
        activeProject={activeBot}
        mcp={{ ...mcp, servers: mcp.servers.filter((s) => !pendingServerIds.has(s.id)) }}
        routines={(state.routines || []).filter((r) => !pendingRoutineIds.has(r.id))}
        hasSentMessage={state.threads.some((t) => t.messages.length > 0)}
        planUsage={shownUsage}
        accountEmail={accountEmail}
        planConnected={shownUsageConnected}
        onSaveSettings={async (patch) => {
          await window.nimbus?.updateSettings(patch);
          showToast('Saved');
        }}
        onRegisterAntigravity={handleRegisterAntigravity}
        onRefreshAntigravity={async () => {
          if (!window.nimbus) return;
          setAntigravity(await window.nimbus.getAntigravityStatus());
        }}
        onOpenOnboarding={() => { setConnectOnly(false); setInstallOpen(true); }}
        onInstallApp={async () => {
          if (!window.nimbus) return;
          const res = await window.nimbus.installNativeApp();
          setInstallStatus(res);
          showToast(isMac ? 'Nimbus added to Applications' : 'Nimbus added to Start Menu & Desktop');
        }}
        onCheckPermissions={async () => {
          if (window.nimbus) setPermissions(await window.nimbus.getPermissionsStatus());
        }}
        onOpenBotLibrary={() => {
          setBotsInitialTab('library');
          setLibraryOpen(true);
        }}
        onOpenBotMascot={() => {
          setBotsInitialTab('mascot');
          setLibraryOpen(true);
        }}
        onConfigureBot={async (botId) => {
          await switchBot(botId);
          openPanel('brain');
        }}
        onDeleteBot={async (botId) => {
          const bot = state.projects.find((p) => p.id === botId);
          try {
            await window.nimbus?.deleteProject(botId);
            showToast(`Removed ${bot ? displayNameOf(bot) : 'bot'}`);
          } catch {
            showToast('Could not remove this bot. Try again.');
          }
        }}
        onOpenAddMcp={() => setAddMcpOpen(true)}
        onImportMcp={handleImportMcp}
        onSetAntigravityMcp={handleSetAntigravityMcp}
        mcpBusyId={mcpBusyId}
        onToggleServer={async (id, en) => {
          await window.nimbus?.toggleMcpServer(id, en);
        }}
        onReconnectServer={async (id) => {
          await window.nimbus?.reconnectMcpServer(id);
          showToast('Reconnected');
        }}
        onRemoveServer={scheduleRemoveServer}
        onUpdateProject={async (patch) => {
          await window.nimbus?.updateProject(activeBot.id, patch);
          showToast('Updated');
        }}
        onCreateRoutine={async (payload) => {
          await window.nimbus?.createRoutine({ ...payload, projectId: activeBot.id });
          showToast('Routine saved');
        }}
        onToggleRoutine={async (id, enabled) => {
          await window.nimbus?.updateRoutine(id, { enabled });
        }}
        onRunRoutine={async (id) => {
          showToast('Running routine…');
          await window.nimbus?.runRoutine(id);
        }}
        onRemoveRoutine={scheduleRemoveRoutine}
      />
      <BotLibraryModal
        open={libraryOpen}
        initialTab={botsInitialTab}
        onClose={() => setLibraryOpen(false)}
        owned={Object.fromEntries(
          state.projects.filter((p) => p.templateId).map((p) => [p.templateId!, { id: p.id, name: displayNameOf(p) }]).reverse()
        )}
        onOpenBot={switchBot}
        onScratch={() => setNewProjectOpen(true)}
        onAddTeam={async (teamId) => {
          const res = await window.nimbus?.addBotTeam?.(teamId);
          if (!res) return;
          // Open the lead's thread: the person talks to the lead
          if (res.threadId) setState(await window.nimbus!.setActive(res.projectId, res.threadId));
          setPromptInput(res.firstRun, draftKeyFor(res.threadId, res.projectId));
          const joined = res.reused.length ? ` ${res.reused.join(', ')} joined from your bots.` : '';
          showToast(`Team ready: ${res.added.join(', ') || 'no new bots'}.${joined} Try the first request below.`);
          setTimeout(() => composerRef.current?.focus(), 60);
        }}
        onAddFromCard={async (card) => {
          const res = await window.nimbus?.addBotFromCard?.(card);
          if (!res) return;
          if (!res.ok) throw new Error(res.error);
          setState(await window.nimbus!.setActive(res.project.id, res.thread.id));
          const off = res.routines.length ? ` Its ${res.routines.length === 1 ? 'routine is' : `${res.routines.length} routines are`} off until you turn ${res.routines.length === 1 ? 'it' : 'them'} on.` : '';
          showToast(`Added ${res.project.name} from the link.${off}`);
        }}
        onAdd={async (templateId) => {
          const res = await window.nimbus?.addBotFromTemplate(templateId);
          if (!res) return;
          setPromptInput(res.firstRun, draftKeyFor(res.thread?.id, res.project?.id));
          showToast(`Added ${res.project.name}. Try the first request below.`);
          setTimeout(() => composerRef.current?.focus(), 60);
        }}
        renderMascot={() => (
          <MascotCustomizer
            botId={activeBot.id}
            bots={state.projects.map((p) => ({ id: p.id, name: p.name }))}
            layout="wide"
          />
        )}
        renderManage={(openLibrary) => (
          <div>
            <header className="mb-8 flex flex-wrap items-center gap-3">
              <div className="min-w-0 flex-1">
                <h2 className="text-[28px] font-medium leading-tight tracking-[-0.025em] text-fg">Your bots</h2>
                <p className="text-[14px] text-fg-muted">
                  {state.projects.length} {state.projects.length === 1 ? 'bot' : 'bots'}. Open one to talk, or use its menu to change it.
                </p>
              </div>
              <div
                role="radiogroup"
                aria-label="Bots view"
                data-manage-view-toggle="true"
                className="inline-flex items-center rounded-full"
              >
                <button
                  type="button"
                  role="radio"
                  aria-checked={manageView === 'list'}
                  onClick={() => setPersistedManageView('list')}
                  className={`inline-flex items-center gap-1.5 rounded-full h-8 px-3 text-[13px] transition cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent ${
                    manageView === 'list' ? 'bg-subtle font-medium text-fg' : 'text-fg-muted hover:text-fg'
                  }`}
                >
                  <LayoutList aria-hidden className="h-3.5 w-3.5" />
                  <span>List</span>
                </button>
                <button
                  type="button"
                  role="radio"
                  aria-checked={manageView === 'grid'}
                  onClick={() => setPersistedManageView('grid')}
                  className={`inline-flex items-center gap-1.5 rounded-full h-8 px-3 text-[13px] transition cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent ${
                    manageView === 'grid' ? 'bg-subtle font-medium text-fg' : 'text-fg-muted hover:text-fg'
                  }`}
                >
                  <LayoutGrid aria-hidden className="h-3.5 w-3.5" />
                  <span>Grid</span>
                </button>
              </div>
              <button type="button" disabled={botManagerBusy} onClick={openLibrary} className={`${SOLID} h-9 px-4 text-[13.5px]`}>
                Add a bot
              </button>
            </header>
            <ul
              data-manage-view={manageView}
              className={manageView === 'grid' ? 'grid grid-cols-2 gap-4 md:grid-cols-3' : 'grid grid-cols-1 gap-x-12 gap-y-1 md:grid-cols-2'}
            >
              {state.projects.map((bot) => {
                const st = botStatus(bot.id, state.threads, busyThreads);
                const template = bot.templateId ? botTemplate(bot.templateId) : undefined;
                const own = bot.description?.replace(/\s+/g, ' ').trim();
                const about = template && (!own || own === template.tagline) ? template.profile.summary : own || plainJob(bot) || 'Helps with whatever you ask.';
                const status = st.status === 'working' ? botLiveLine(st.threadId) || 'Working…' : st.status === 'waiting' ? st.label : '';
                const menuOpen = manageMenuBotId === bot.id;
                const openChat = async () => {
                  setManageMenuBotId(null);
                  setBotManagerBusy(true);
                  try {
                    await switchBot(bot.id);
                    setLibraryOpen(false);
                  } catch {
                    showToast('Could not open this bot. Try again.');
                  } finally {
                    setBotManagerBusy(false);
                  }
                };
                const name = (
                  <button
                    type="button"
                    disabled={creatingThread || botManagerBusy}
                    onClick={openChat}
                    className="block max-w-full truncate text-left text-[14.5px] font-medium leading-5 text-fg cursor-pointer after:absolute after:inset-0 after:rounded-[inherit] focus-visible:outline-none focus-visible:after:ring-2 focus-visible:after:ring-accent"
                  >
                    {displayNameOf(bot)}
                  </button>
                );
                const words = (
                  <>
                    {status && (
                      <p title={status} className={`mt-0.5 truncate text-[12.5px] ${st.status === 'waiting' ? 'text-warning-text' : 'text-accent-text'}`}>{status}</p>
                    )}
                    <p className="mt-1 line-clamp-2 text-[13.5px] leading-[1.5] text-fg-muted">{about}</p>
                  </>
                );
                const menu = (
                    <div className="relative z-10 shrink-0">
                      <button
                        type="button"
                        disabled={creatingThread || botManagerBusy}
                        aria-label={`More actions for ${displayNameOf(bot)}`}
                        aria-haspopup="menu"
                        aria-expanded={menuOpen}
                        onClick={() => { setConfirmRemoveBotId(null); setManageMenuBotId((cur) => (cur === bot.id ? null : bot.id)); }}
                        className="flex h-8 w-8 items-center justify-center rounded-full text-fg-muted transition hover:bg-hover hover:text-fg disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent cursor-pointer"
                      >
                        <MoreHorizontal aria-hidden className="h-4 w-4 stroke-[1.75]" />
                      </button>
                      {menuOpen && (
                        <div
                          role="menu"
                          aria-label={`${displayNameOf(bot)} actions`}
                          className="[--menu-origin:top_right] absolute right-0 top-full z-30 mt-1 w-36 rounded-xl border border-hairline bg-surface p-1 shadow-lg"
                        >
                          <button
                            type="button"
                            role="menuitem"
                            onClick={async () => {
                              setManageMenuBotId(null);
                              setBotManagerBusy(true);
                              try {
                                await switchBot(bot.id);
                                setLibraryOpen(false);
                                openPanel('brain');
                              } catch {
                                showToast('Could not open this bot. Try again.');
                              } finally {
                                setBotManagerBusy(false);
                              }
                            }}
                            className="flex w-full items-center rounded-lg px-2.5 py-1.5 text-left text-xs font-medium text-fg transition hover:bg-hover cursor-pointer"
                          >
                            Configure
                          </button>
                          <button
                            type="button"
                            role="menuitem"
                            onClick={async () => {
                              setManageMenuBotId(null);
                              setBotManagerBusy(true);
                              try {
                                await switchBot(bot.id);
                                setLibraryOpen(false);
                              } catch {
                                showToast('Could not open this chat. Try again.');
                              } finally {
                                setBotManagerBusy(false);
                              }
                            }}
                            className="flex w-full items-center rounded-lg px-2.5 py-1.5 text-left text-xs font-medium text-fg transition hover:bg-hover cursor-pointer"
                          >
                            Open chat
                          </button>
                          <button
                            type="button"
                            role="menuitem"
                            onClick={() => {
                              setManageMenuBotId(null);
                              setShareBotId(bot.id);
                            }}
                            className="flex w-full items-center rounded-lg px-2.5 py-1.5 text-left text-xs font-medium text-fg transition hover:bg-hover cursor-pointer"
                          >
                            Share bot
                          </button>
                          {state.projects.length > 1 && window.nimbus?.deleteProject && (
                            <button
                              type="button"
                              role="menuitem"
                              onClick={async () => {
                                if (confirmRemoveBotId !== bot.id) {
                                  setConfirmRemoveBotId(bot.id);
                                  return;
                                }
                                setConfirmRemoveBotId(null);
                                setManageMenuBotId(null);
                                setBotManagerBusy(true);
                                try {
                                  await window.nimbus?.deleteProject(bot.id);
                                  showToast(`Removed ${displayNameOf(bot)}`);
                                } catch {
                                  showToast('Could not remove this bot. Try again.');
                                } finally {
                                  setBotManagerBusy(false);
                                }
                              }}
                              className="flex w-full items-center rounded-lg px-2.5 py-1.5 text-left text-xs font-medium text-danger-text transition hover:bg-danger-tint cursor-pointer"
                            >
                              {confirmRemoveBotId === bot.id ? 'Confirm remove' : 'Remove'}
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                );
                return manageView === 'grid' ? (
                  <li key={bot.id} data-manage-grid-card={bot.id} className={`nimbus-gallery-card group relative rounded-[22px] border border-hairline bg-surface p-2.5 ${menuOpen ? 'z-20' : ''}`}>
                    <Stage color={ownColorOf(bot.id)} className="h-[132px] rounded-[14px]">
                      <span className="nimbus-gallery-mascot"><BotAvatar botId={bot.id} accent={bot.accent} status={st.status} size={78} /></span>
                    </Stage>
                    <div className="flex items-start gap-2 px-1.5 pb-1 pt-3">
                      <div className="min-w-0 flex-1">
                        {name}
                        {words}
                      </div>
                      {menu}
                    </div>
                  </li>
                ) : (
                  <li key={bot.id} className={`group relative -mx-3 flex items-start gap-3.5 rounded-2xl px-3 py-3 transition hover:bg-hover/60 ${menuOpen ? 'z-20' : ''}`}>
                    <BotAvatar botId={bot.id} accent={bot.accent} status={st.status} size={44} />
                    <div className="min-w-0 flex-1">
                      {name}
                      {words}
                    </div>
                    {menu}
                  </li>
                );
              })}
            </ul>
          </div>
        )}
      />

      <NewProjectModal
        open={newProjectOpen}
        onClose={() => setNewProjectOpen(false)}
        onCreate={async (payload) => {
          const palette = ['--accent', '--success', '--warning', '--danger', '--accent-text'];
          const accentPick = getComputedStyle(document.documentElement).getPropertyValue(palette[state.projects.length % palette.length]).trim();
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
      <TeachTaskModal
        open={teachModalOpen}
        mode={teachModalMode}
        draft={teachDraft}
        editingSkillName={teachEditingSkillName}
        permissions={teachPerms}
        busy={teachBusy}
        error={teachError}
        onClose={() => {
          if (teachModalMode === 'review' && teachDraft?.sessionId) {
            void window.nimbus?.teachCancel?.();
          }
          setTeachModalOpen(false);
        }}
        onRefreshPermissions={refreshTeachPermissions}
        onOpenPrivacy={async (pane) => {
          await window.nimbus?.openPrivacyPane(pane);
        }}
        onStartRecording={async ({ title, micEnabled, lowFpsEnabled }) => {
          if (!window.nimbus?.startTeach) return;
          setTeachBusy(true);
          setTeachError(null);
          try {
            if (micEnabled) {
              const mic = await startTeachMicCapture(() => teachPausedRef.current);
              if (mic) {
                teachMicRef.current = mic;
              } else {
                showToast('Microphone unavailable; recording screen steps without voice.');
              }
            }
            const res = await window.nimbus.startTeach({ title, micEnabled: Boolean(teachMicRef.current), lowFpsEnabled });
            if (res?.ok && res.status) {
              setTeachStatus(res.status);
              setTeachModalOpen(false);
            } else {
              teachMicRef.current?.cancel();
              teachMicRef.current = null;
              setTeachError(res?.error || 'Could not start recording.');
            }
          } finally {
            setTeachBusy(false);
          }
        }}
        onDraftChange={(next) => setTeachDraft(next)}
        onSave={async (draft, { deleteRaw, runAfter }) => {
          if (!window.nimbus?.saveTaughtSkill) return;
          setTeachBusy(true);
          setTeachError(null);
          try {
            const res = await window.nimbus.saveTaughtSkill({
              draft,
              deleteRaw,
              note: teachEditingSkillName ? (draft.note || 'Updated skill') : 'Taught via recording',
            });
            if (res?.ok && res.skill) {
              const bare = res.skill.name.replace(/^nimbus-/, '');
              setSkillsVersion((v) => v + 1);
              setTeachModalOpen(false);
              setTeachDraft(null);
              setTeachEditingSkillName(null);
              showToast(`Saved /${bare}`);
              if (runAfter) {
                void sendPrompt(`/${bare}`, { preserveDraft: true });
              }
            } else {
              setTeachError(res?.error || 'Could not save skill.');
            }
          } finally {
            setTeachBusy(false);
          }
        }}
        onRollbackVersion={async (skillName, versionId) => {
          if (!window.nimbus?.rollbackSkill) return;
          setTeachBusy(true);
          setTeachError(null);
          try {
            const restored = await window.nimbus.rollbackSkill(skillName, versionId);
            setSkillsVersion((v) => v + 1);
            showToast(`Restored /${restored.name.replace(/^nimbus-/, '')}`);
            const detailed = await window.nimbus.listSkillsDetailed?.();
            const found = detailed?.find((s) => s.name === restored.name) || restored;
            await openEditExistingSkill(found);
          } catch (err) {
            setTeachError((err as Error).message || 'Could not restore version.');
          } finally {
            setTeachBusy(false);
          }
        }}
      />
      <Welcome
        open={installOpen}
        connectOnly={connectOnly}
        onClose={() => setInstallOpen(false)}
        platform={platform}
        settings={state.settings}
        permissions={permissions}
        hotkeyStatus={hotkeyStatus}
        antigravity={antigravity}
        onFirstTask={async (prompt, target) => {
          if (!target || !window.nimbus) {
            void sendPrompt(prompt);
            return;
          }
          // Send once the bot's own chat is the one on screen
          setState(await window.nimbus.setActive(target.projectId, target.threadId));
          setPendingStarter({ prompt, threadId: target.threadId });
        }}
        onUpdateShortcut={async (globalShortcut) => {
          if (!window.nimbus) return;
          const status = await window.nimbus.updateHotkeys({ globalShortcut });
          setHotkeyStatus(status);
          if (!status.globalShortcut.registered || status.globalShortcut.accelerator !== globalShortcut) throw new Error('taken');
        }}
        onRefreshPermissions={async () => {
          if (!window.nimbus) return;
          setPermissions(await window.nimbus.getPermissionsStatus());
        }}
        onOpenPrivacy={async (pane) => {
          await window.nimbus?.openPrivacyPane(pane);
        }}
        onRefreshAntigravity={async () => {
          if (!window.nimbus) return;
          setAntigravity(await window.nimbus.getAntigravityStatus());
        }}
        onComplete={async () => {
          await window.nimbus?.updateSettings({ onboardingCompleted: true });
        }}
      />

      {railDrag && (() => {
        const draggedBot = orderedProjectsRef.current.find((p) => p.id === railDrag.botId);
        if (!draggedBot) return null;
        const st = botStatus(draggedBot.id, state.threads, busyThreads);
        const initX = railDragRef.current?.renderX ?? railDragRef.current?.latestX ?? 0;
        const initY = railDragRef.current?.renderY ?? railDragRef.current?.latestY ?? 0;
        const overPin = dragOverZone === 'pinned';
        return (
          <div
            ref={railGhostRef}
            aria-hidden
            style={{
              position: 'fixed',
              left: 0,
              top: 0,
              transform: `translate3d(${initX}px, ${initY}px, 0) translate(-50%, -50%) scale(1.06)`,
              pointerEvents: 'none',
              willChange: 'transform',
              zIndex: 9999,
            }}
            className={`flex items-center gap-2 rounded-2xl border bg-canvas/95 p-1.5 pr-3 shadow-2xl backdrop-blur-xl transition-colors duration-150 ${
              overPin ? 'border-fg/50' : 'border-hairline'
            }`}
          >
            <BotAvatar
              botId={draggedBot.id}
              accent={draggedBot.accent}
              status={st.status}
              size={36}
              moodOverride={overPin ? 'success' : 'speaking'}
            />
            <span className="text-xs font-semibold text-fg">{displayNameOf(draggedBot)}</span>
            {overPin && <Pin aria-hidden="true" className="h-3 w-3 rotate-45 text-fg" />}
          </div>
        );
      })()}
    </div>
  );
};
