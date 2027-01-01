import type { SetupField } from '../shared/mcp-setup.ts';
import type { StandingKind, StandingOrders, StandingUse } from '../shared/standing.ts';
import type { VaultDraft, VaultResult } from '../shared/vault.ts';
import type { SignInRequest } from '../shared/sign-in.ts';
import type { Schedule } from '../shared/schedule.ts';
import type { Roadmap } from '../shared/tasks.ts';
import type { PlanUsage } from '../shared/plan-usage.ts';
import type { FileAttachment } from '../shared/drop-files.ts';
import type { RoutineSuggestion, RoutineSuggestionDecision } from '../shared/routine-suggestion.ts';
import type {
  SkillRunLogEntry,
  SkillVersionEntry,
  TeachPermissionsStatus,
  TeachSessionStatus,
  TeachSkillDraft,
  TeachSkillMeta,
  TranscriptSegment,
} from '../shared/teach-types.ts';
export type { FileAttachment } from '../shared/drop-files.ts';
export type {
  SkillRunLogEntry,
  SkillVersionEntry,
  TeachPermissionsStatus,
  TeachSessionStatus,
  TeachSkillDraft,
  TeachSkillMeta,
  TeachSkillStep,
  TeachParameter,
  TranscriptSegment,
} from '../shared/teach-types.ts';
/** What the main process sends about a running live dictation. */
export type VoiceDictationEvent =
  | { id: string; type: 'partial'; text: string }
  | { id: string; type: 'error'; code: string; message: string };

export type SafetyMode = 'smart' | 'auto' | 'strict';
export type ProviderId =
  | 'cli-agy'
  | 'cli-gemini'
  | 'cli-grok'
  | 'cli-claude'
  | 'cli-codex'
  | 'antigravity-pro'
  | 'xai'
  | 'anthropic'
  | 'openai'
  | 'ollama'
  | 'local';

/** The ChatGPT account bots can run on (backend/chatgpt-engine.ts ChatgptStatus). */
export interface ChatgptAccount {
  installed: boolean;
  signedIn: boolean;
  email?: string;
  plan?: string;
  apiKey?: boolean;
}

export interface CliAgentInfo {
  id: string;
  binary: string;
  name: string;
  tagline: string;
  installed: boolean;
  binPath: string | null;
}
export type MascotMood =
  | 'idle'
  | 'listening'
  | 'thinking'
  | 'orchestrating'
  | 'approval'
  | 'speaking'
  | 'success'
  | 'error';

export interface AgentProfile {
  id: string;
  name: string;
  role: string;
  emoji: string;
  color: string;
  description: string;
}

export interface KnowledgeNote {
  id: string;
  title: string;
  content: string;
}

export interface Project {
  id: string;
  name: string;
  emoji: string;
  accent: string;
  description: string;
  instructions: string;
  knowledgeNotes: KnowledgeNote[];
  pinnedPaths: string[];
  enabledServerIds: string[];
  disabledIntegrationIds?: string[];
  /** Library template this bot was made from. */
  templateId?: string;
  /** What this bot's job covers (device actions and programs); anything else is asked first. */
  scope?: string[];
  /** Canonical single-stream chat thread for this bot (Grok Bot mode). */
  primaryThreadId?: string;
  createdAt: string;
  updatedAt: string;
}

export type ChecklistStatus = 'pending' | 'in_progress' | 'completed' | 'cancelled';

/** One part of a long job. The user sees these, not the tool calls behind them. */
export interface ChecklistItem {
  id: string;
  content: string;
  status: ChecklistStatus;
}

export interface TraceStep {
  id: string;
  agentId: string;
  agentName: string;
  agentEmoji: string;
  agentColor: string;
  serverId: string;
  toolName: string;
  label?: string;
  risk: 'safe' | 'guarded';
  args: Record<string, unknown>;
  status: 'running' | 'done' | 'error' | 'denied';
  durationMs: number;
  outputPreview: string;
}

export interface OrchestrationTrace {
  runId: string;
  leadJobId?: string;
  source: string;
  provider: string;
  model: string;
  startedAt: string;
  agentsUsed: string[];
  steps: TraceStep[];
  /** Parts of a long job. When present, this is the progress UI and the tool steps stay hidden. */
  checklist?: ChecklistItem[];
  /** What the bot saved to memory in this turn. */
  learned?: string[];
  screenshots: { filePath: string }[];
  qc: {
    status: 'running' | 'verified' | 'warn' | 'error';
    score: number;
    checks: { label: string; ok: boolean; detail: string }[];
    durationMs: number;
  };
  antigravity?: AntigravityTurnInfo;
  skillReplay?: {
    skillName: string;
    matchedBy: 'slash' | 'auto';
    parameters: Record<string, string>;
    status?: 'running' | 'succeeded' | 'failed' | 'stopped';
    failedStep?: string;
    offerFix?: boolean;
  };
  skillFixCandidate?: {
    skillName: string;
    reason: string;
  };
}

export interface AntigravityTurnInfo {
  conversationId: string;
  reused?: boolean;
  model?: string | null;
  tokens: { input: number; output: number; cacheRead: number };
  pending?: boolean;
  /** What a job still going in the background is on right now. */
  now?: string;
  landed?: boolean;
  question?: boolean;
  /** An outward-facing action Antigravity is holding until the user allows or denies it. */
  approval?: AntigravityApproval | null;
  /** The bot checked and had nothing worth reporting ([silent]). */
  silent?: boolean;
  cancelled?: boolean;
  failed?: boolean;
  /** Things the bot offers to do next, shown as buttons under its latest answer (shared/next-steps.ts). */
  next?: string[];
  /** Web pages its tools really used for the answer (shared/sources.ts). */
  sources?: { url: string; site: string }[];
  /** A site the user must sign in to themselves before the bot goes on (shared/sign-in.ts). */
  signIn?: SignInRequest | null;
  /** Antigravity plugins the reply pointed at (shown as connector cards). */
  plugins?: string[];
  /** Apps to connect right from the chat (Gmail, Google Calendar...), shown as Connect cards. */
  connect?: string[];
  /** Why this model answered: the router's route and a short reason. */
  routing?: { route: string; reason: string; escalated: boolean; switched: boolean } | null;
}

export interface AntigravityApproval {
  id: string;
  action: string;
  target: string;
  description?: string;
  reason?: string;
  /** Rule saved when the user picks "Always allow", e.g. `command(gmail mutate send)`. */
  pattern?: string;
  requestedAt: string;
  expiresAt: string;
  /** The part the user can rewrite before it goes out (a message body, else the whole action). */
  draft?: string;
  /** What the tool would be called with, when that is not the command itself. */
  details?: string;
  /** Set when this action follows the user's edit: whether it carries their text. */
  draftCheck?: { expected: string; matches: boolean };
}

/** Device permission modes: Always, Ask first, or Never. */
export type DevicePermissionMode = 'always' | 'ask' | 'never';

export interface DevicePermissionCategory {
  id: string;
  label: string;
  note?: string;
  actions: { id: string; label: string; verb: string }[];
}

/** One recorded permission decision (no file contents or message text). */
export interface DevicePermissionAuditEntry {
  at: string;
  source: string;
  tool?: string;
  decision: 'allow' | 'ask' | 'deny' | string;
  code: string;
  key?: string;
  target?: string;
}

export interface DevicePermissions {
  categories: DevicePermissionCategory[];
  /** 'files.read' -> 'always', ... */
  modes: Record<string, DevicePermissionMode>;
  defaults: Record<string, DevicePermissionMode>;
  /** 'locked' = the permissions file could not be read, so everything is Never. */
  source: 'default' | 'file' | 'locked';
  error: string | null;
  recent: DevicePermissionAuditEntry[];
}

export interface AntigravityApprovalRules {
  allow: string[];
  ask: string[];
  deny: string[];
  /** Built-in ask-first actions (read-only). */
  defaults: string[];
  /** What actually applies after the user's rules override the built-in ones. */
  effectiveAllow?: string[];
  effectiveAsk?: string[];
}

export interface AntigravityBotStatus {
  connected: boolean;
  source?: string;
  address?: string;
  lsVersion?: string | null;
  account?: Record<string, string | number | boolean> | null;
  planUsage?: PlanUsage | null;
  sessions: number;
  watching: number;
  usageToday: { input: number; output: number; cacheRead: number; turns: number };
  /** Tokens each bot used looking for ideas on its own: local day, then bot id. */
  checkUsage?: Record<string, Record<string, number>>;
}

export interface TopicDividerMeta {
  topicSlug?: string;
  topicTitle?: string;
  handoverFile?: string;
  summary?: string;
  compactedMessages?: number;
  reason?: 'context-full' | 'topic-shift' | 'manual';
}

export type MemoryInclusion = 'essential' | 'searchable';
export interface MemoryBankEntry {
  id: string;
  botId: string;
  text: string;
  inclusion: MemoryInclusion;
  origin: 'manual' | 'automatic';
  userControlled: boolean;
  revision: number;
  site?: string;
  sourceTurnId?: string;
  createdAt: string;
  updatedAt: string;
}
export interface MemorySelectionState {
  usedBytes: number;
  budgetBytes: number;
  essentialCount: number;
  searchableCount: number;
  totalCount: number;
  limit: number;
}
export interface MemoryReviewRunResult {
  reviewed: boolean;
  usedLlm: boolean;
  excerptCount: number;
  changes: Array<{ action: 'added' | 'updated' | 'forgotten'; memoryId: string; text: string; previousText?: string; inclusion: MemoryInclusion }>;
}

export interface TopicCard {
  id: string;
  botId: string;
  topic: string;
  slug: string;
  status: 'active' | 'completed';
  keywords: string[];
  files: string[];
  handover?: string;
  messageCount: number;
  updatedAt: string;
  summary: string;
  decisions: string[];
  filePath?: string;
}

export interface ThreadMessage {
  prWatch?: import('../shared/pr-watch.ts').PrWatchReceipt;
  routineSuggestion?: RoutineSuggestion;
  id: string;
  role: 'user' | 'assistant' | 'system';
  content: string;
  createdAt: string;
  attachments?: FileAttachment[];
  orchestration?: OrchestrationTrace | null;
  /** Posted by the bot on its own after background work finished (proactive follow-up). */
  proactive?: boolean;
  /** This message sends, receives or reports a handoff between bots. */
  handoff?: HandoffNote;
  /** Part of a team job, and the bot that wrote it. */
  team?: import('../shared/team-chat.ts').TeamNote;
  by?: string;
  /** Sent or answered while a job was running. */
  aside?: boolean;
  /** Inline divider for compaction checkpoints or topic/project boundaries. */
  kind?: 'compaction' | 'topic-break';
  topicMeta?: TopicDividerMeta;
  /** The user's reaction to this reply (shared/reactions.ts), and whether the bot has yet to hear of it. */
  reaction?: string;
  reactionNew?: boolean;
  /** Previous content before an in-place Shorter / More detail rewrite (supports Undo). */
  previousContent?: string;
  rewriteMode?: 'shorter' | 'detail';
  steers?: Array<{ text: string; at: string; clientId?: string; kind?: 'redirect' | 'add'; offset?: number }>;
}

export type HandoffEvent = 'sent' | 'received' | 'reply' | 'waiting' | 'failed' | 'refused';
export interface HandoffNote {
  id: string;
  event: HandoffEvent;
  from: string;
  to: string;
  otherThreadId: string | null;
  /** The asking bot tells this in its own words: about to, or done. */
  relay?: 'pending' | 'done';
}
export interface Handoff {
  id: string;
  initiator: 'user' | 'bot';
  fromProjectId: string;
  fromThreadId: string;
  toProjectId: string | null;
  toThreadId: string | null;
  task: string;
  chain: string[];
  status: 'running' | 'waiting' | 'done' | 'failed' | 'refused';
  waitingOn?: 'background' | 'approval' | 'question';
  joinedTo?: string;
  reason: string | null;
  result: string | null;
  jobId: string | null;
  createdAt: string;
  finishedAt: string | null;
}
export interface LeadJob {
  id: string;
  leadProjectId: string;
  leadThreadId: string;
  goal: string;
  handoffIds: string[];
  status: 'in_progress' | 'for_review' | 'done' | 'canceled';
  update: string;
  createdAt: string;
  finishedAt: string | null;
}
/** How often and about what bots check in on their own (backend/initiative.ts). */
export interface CheckInSettings {
  enabled: boolean;
  at: string;
  maxPerBotPerDay: number;
  wishes?: string;
}

export interface HandoffSettings {
  enabled: boolean;
  maxDepth: number;
  maxParallel: number;
}
export interface RoadmapSave {
  hash: string;
  roadmap: Roadmap;
  ok?: boolean;
  conflict?: boolean;
  file?: string;
  text?: string;
}
export interface AutonomousState {
  enabled: boolean;
  enabledAt: string | null;
}
export interface CancelRunResult {
  stopped: boolean;
  message?: string;
}
export type UpdateStatus =
  | { state: 'current'; version: string; checkedAt: string }
  | { state: 'available'; version: string; latest: string; page: string; file: string | null; checkedAt: string; error?: string }
  | { state: 'downloading'; version: string; latest: string; page: string; checkedAt: string; percent?: number }
  | { state: 'ready'; version: string; latest: string; page: string; checkedAt: string; asksAgain?: boolean }
  | { state: 'error'; version: string; error: string; checkedAt: string };
export interface WorkspaceService {
  id: 'gmail' | 'gcalendar' | 'gdrive' | 'gdocs' | 'gsheets';
  label: string;
  state: 'ready' | 'signed-out' | 'not-allowed' | 'missing-commands' | 'not-installed' | 'error';
  signedInVia: 'nimbus' | 'shell' | 'antigravity' | null;
  /** Google accounts in Nimbus this bot may use for the service. */
  accounts?: string[];
  missing: string[];
  next: string;
}
export interface WorkspaceReport {
  checkedAt: string;
  via: 'local' | 'antigravity';
  tokens: number;
  services: WorkspaceService[];
}
export interface BotMemory {
  path: string;
  text: string;
  /** Version of `text`; pass it back to setMemory so a bot's newer change is never overwritten. */
  hash: string;
}
/** ok: saved. conflict: someone changed it since you loaded it; `text`/`hash` are their version. */
export type MemorySave = BotMemory & ({ ok: true } | { ok: false; conflict: true });
export interface Offer {
  id: string;
  projectId: string;
  key: string;
  title: string;
  action: string;
  why: string;
  createdAt: string;
  status: 'open' | 'accepted' | 'dismissed' | 'expired';
  decidedAt: string | null;
  threadId?: string | null;
}

export interface Thread {
  id: string;
  projectId: string;
  title: string;
  createdAt: string;
  updatedAt: string;
  messages: ThreadMessage[];
  /** A group chat the lead opened, or one bot's own chat for its part in it. */
  team?: { id: string; role: 'group' | 'work' };
  unread?: import('../shared/thread-unread.ts').ThreadUnread;
  parentThreadId?: string;
  forkedFromMessageId?: string;
  activeTopic?: string;
  activeTopicStartedAt?: string;
  lastCompactedAt?: string;
  lastCompactedMessageId?: string;
}

export interface McpToolInfo {
  name: string;
  fullName: string;
  description?: string;
  serverId: string;
  serverName: string;
  risk: 'safe' | 'guarded';
  inputSchema?: {
    type?: string;
    properties?: Record<string, { type?: string; description?: string; enum?: string[]; default?: unknown }>;
    required?: string[];
  };
}

export interface McpServerStatus {
  id: string;
  name: string;
  transport: 'stdio' | 'http';
  builtin?: boolean;
  enabled: boolean;
  command?: string;
  args?: string[];
  url?: string;
  /** Set on an extra account of the same app (its own sign-in). */
  account?: string;
  description?: string;
  status: 'connected' | 'connecting' | 'disconnected' | 'disabled' | 'error';
  error?: string | null;
  toolCount: number;
  tools: McpToolInfo[];
  /** The server refused for lack of a sign-in. */
  needsSignIn?: boolean;
  /** The program the server runs is missing. */
  missingProgram?: boolean;
  /** What Nimbus sends: a pasted token, a browser sign-in, or nothing. */
  signIn?: 'token' | 'oauth' | null;
  /** Who it is signed in as (GitHub: the login and avatar), once connected. */
  signedInAs?: { name: string; avatar?: string } | null;
  /** Values it needs from the person (an address, a key), and which ones are saved. */
  setup?: SetupField[];
  setupSaved?: string[];
  needsSetup?: boolean;
}

export interface PendingApproval {
  id: string;
  serverId: string;
  toolName: string;
  args: Record<string, unknown>;
  risk: string;
  agentName: string;
  createdAt: string;
}

export interface McpSnapshot {
  servers: McpServerStatus[];
  totalTools: number;
  pendingApprovals: PendingApproval[];
  exportSnippet: Record<string, unknown>;
}

export interface ConnectorCatalogEntry {
  id: string;            // stable: 'agy:<pluginId>' | 'mcp:<serverId>' | 'builtin:nimbus-os-control'
  name: string;          // displayName
  description: string;   // one line, trimmed to ~90 chars
  details?: string;      // full description
  logo?: string;         // data URL (may be missing at first, see C4)
  section: string;       // 'Connected' | 'Google' | 'Developer tools' | 'Partners' | 'Science' | …
  keywords: string[];    // for search
  source: 'antigravity' | 'mcp' | 'builtin';
  status: 'connected' | 'off' | 'available' | 'needs-sign-in' | 'error';
  connectable: boolean;
  homepage?: string;
  /** Its servers in Nimbus, once added (some apps have several). */
  serverIds?: string[];
}

export interface AntigravityIntegration {
  id: string;
  name: string;
  category: string;
  kind: 'plugin-cli' | 'plugin' | 'mcp';
  cli: string | null;
  transport?: string;
  connected: boolean;
  /** Data URL of the connector's own logo; render only via <img>. */
  logo?: string;
}

/** One Antigravity MCP server, connected or not. No launch command or secrets. */
export interface AntigravityMcpOption {
  id: string;
  name: string;
  pluginId: string | null;
  serverName: string | null;
  category: string;
  transport: 'stdio' | 'http' | null;
  connected: boolean;
  installed: boolean;
  manageable: boolean;
  /** The plugin is on, and this HTTP server still has no saved sign-in. */
  needsSignIn?: boolean;
}

export interface AntigravityStatus {
  agyInstalled: boolean;
  /** The Antigravity app is here; bots also need its engine (`agy`), a separate download. */
  appInstalled?: boolean;
  agyPath: string | null;
  conversationServiceReady: boolean;
  lsAddress: string | null;
  lsSource?: string | null;
  lsVersion?: string | null;
  conversationServiceError?: string | null;
  /** Antigravity needs a one-time Google sign-in (the app itself never needs to be open). */
  signedOut?: boolean;
  mcpConfigPath: string;
  mcpRegistered: boolean;
  existingServers: string[];
  integrations?: AntigravityIntegration[];
  mcpOptions?: AntigravityMcpOption[];
  builtinMcpPath: string;
  externalStopHooks?: string[];
  ready: boolean;
}

export interface MascotState {
  mood: MascotMood;
  statusText: string;
  activeAgent: AgentProfile;
  activeTool: string | null;
  lastReplyPreview: string;
}

export interface NimbusSettings {
  provider: ProviderId;
  model: string;
  apiKeys: Record<string, string>;
  ollamaBaseUrl: string;
  safetyMode: SafetyMode;
  mascotVisible: boolean;
  mascotVoice: boolean;
  mascotPersona: string;
  globalShortcut: string;
  studioShortcut?: string;
  launchAtLogin?: boolean;
  onboardingCompleted?: boolean;
  silentAntigravity?: boolean;
  desktopNotifications?: boolean;
  /** Highlight text in any app and press this to ask about it (default CommandOrControl+Shift+E; '' = off). */
  selectionShortcut?: string;
  showMeShortcut?: string;
  /** Point at something on screen and ask about it; '' turns it off. */
  pointShortcut?: string;
  /** ⌘I reads the app, window and page in front as removable chips (default true). */
  hudContext?: boolean;
  /** Show a "while you were away" card when you come back after a while (default true). */
  awayRecap?: boolean;
  /** Grok Bot style: one continuous chat per bot with automatic compaction & topic recall (default true). */
  singleStreamMode?: boolean;
  antigravityMaxContextTokens?: number;
}

export interface InstallStatus {
  platform: string;
  appPath: string;
  cliPath: string;
  appRoot: string;
  appInstalled: boolean;
  cliInstalled: boolean;
  message?: string;
}

export interface PermissionsStatus {
  platform: string;
  accessibility: boolean;
  screenRecording: boolean;
  screenRecordingStatus: string;
  /** True when the user had previously granted this permission (helps spot stale macOS entries after an update). */
  previouslyGranted?: { accessibility: boolean; screenRecording: boolean };
}

export interface HotkeyStatus {
  globalShortcut: { accelerator: string; registered: boolean };
  studioShortcut: { accelerator: string; registered: boolean };
  selectionShortcut?: { accelerator: string; registered: boolean };
  showMeShortcut?: { accelerator: string; registered: boolean };
  pointShortcut?: { accelerator: string; registered: boolean };
}

export interface Routine {
  id: string;
  reportId?: string;
  name: string;
  prompt: string;
  projectId: string;
  schedule: Schedule;
  enabled: boolean;
  lastRunAt: string | null;
  lastStatus: RoutineRunStatus | string | null;
  runCount: number;
  createdAt: string;
  /** When it was last switched on. */
  enabledAt?: string | null;
  /** Skill this routine runs, if it was made from one. */
  skill?: string;
  pinnedSkill?: import('../shared/teach-types.ts').SkillVersionEntry;
  skillTestRequired?: boolean;
  threadId?: string | null;
  /** Set when the routine paused itself (user away, repeated failures). */
  pausedReason?: string | null;
  history?: RoutineRun[];
  /** Page-watch routines: what Nimbus last read from the page. */
  pageWatch?: {
    snapshot: { amount: number | null; holds: boolean } | null;
    failures: number;
    lastCheckAt: string | null;
    lastError: string | null;
  };
}

export type { RoutineRunStatus } from '../shared/routine-run.ts';
import type { RoutineRunStatus } from '../shared/routine-run.ts';

export interface RoutineRun {
  id: string;
  source: string;
  status: RoutineRunStatus;
  startedAt: string;
  finishedAt: string | null;
  reason: string;
  tokens: number;
  threadId?: string;
  resultMessageId?: string;
}

export interface ApprovalGateStatus {
  installed: boolean;
  /** Installed by an older Nimbus; reinstalled automatically on next launch. */
  outdated?: boolean;
  file?: string;
  error?: string;
  rules?: AntigravityApprovalRules;
}

export interface BackgroundRunnerStatus {
  supported: boolean;
  installed: boolean;
  plist?: string;
  loaded?: boolean;
  detail?: string;
}

export interface BotSkill {
  name: string;
  description: string;
  body: string;
  path: string;
  updatedAt: string;
  meta?: TeachSkillMeta | null;
  versionCount?: number;
  recentRuns?: SkillRunLogEntry[];
  failureCount?: number;
}

export interface GatewayInfo {
  running: boolean;
  host: string;
  port: number | null;
  baseUrl: string | null;
  sseClients: number;
  /** File holding the gateway token (mode 0600); every route but /api/health needs the token. */
  tokenFile: string;
}

export interface NimbusState {
  settings: NimbusSettings;
  mcpServers: McpServerStatus[];
  projects: Project[];
  threads: Thread[];
  /** "Want me to…?" offers from Initiative (backend/initiative.ts). */
  offers?: Offer[];
  routines?: Routine[];
  prWatches?: import('../shared/pr-watch.ts').PrWatch[];
  jobs?: LeadJob[];
  teamChats?: import('../shared/team-chat.ts').TeamChat[];
  handoffs?: Handoff[];
  activeProjectId: string;
  activeThreadId: string;
}

export interface ModelOption {
  id: string;
  label: string;
}

export interface NimbusBootstrap {
  state: NimbusState;
  mcp: McpSnapshot;
  agents: AgentProfile[];
  modelCatalog: Record<string, ModelOption[]>;
  cliAgents: CliAgentInfo[];
  mascotState: MascotState;
  antigravity: AntigravityStatus | null;
  install: InstallStatus | null;
  permissions: PermissionsStatus;
  hotkeyStatus: HotkeyStatus;
  gateway: GatewayInfo;
  platform: string;
}

export interface NimbusBridge {
  platform: string;
  /** Every bot at work at this moment. */
  getLiveRuns?: () => Promise<import('../shared/live-run.ts').LiveRun<OrchestrationTrace>[]>;
  getBootstrap: () => Promise<NimbusBootstrap>;
  updateSettings: (patch: Partial<NimbusSettings>) => Promise<NimbusSettings>;
  setActive: (projectId?: string, threadId?: string) => Promise<NimbusState>;
  /** Adds a bot from the library; its routines start switched off. Returns the suggested first request. */
  addBotFromTemplate: (templateId: string) => Promise<{ project: Project; thread: Thread; routines: Routine[]; firstRun: string }>;
  openSignIn: (threadId: string, messageId: string) => Promise<void>;
  reconnectMailRoutine: (id: string) => Promise<void>;
  listReports?: () => Promise<{ id: string; title: string; createdAt: string; projectId: string | null; threadId: string | null }[]>;
  getReport?: (id: string, revision?: number) => Promise<import('../shared/report-view.ts').ReportView | null>;
  linkReportRoutine: (id: string, routineId: string | null) => Promise<void>;
  publishReportRevision: (id: string) => Promise<{ ok: boolean; error?: string }>;
  shareReport?: (id: string) => Promise<{ ok: true; url: string } | { ok: false; error: string }>;
  unshareReport?: (id: string) => Promise<{ ok: boolean; error?: string }>;
  openReportInBrowser?: (id: string) => Promise<{ ok: boolean; error?: string }>;
  saveReport?: (id: string, format: 'html' | 'pdf') => Promise<{ ok: boolean; path?: string; canceled?: boolean; error?: string }>;
  showReportFile?: (filePath: string) => Promise<void>;
  removeReport?: (id: string) => Promise<boolean>;
  addBotTeam?: (teamId: string) => Promise<{ projectId: string; threadId: string | null; added: string[]; reused: string[]; firstRun: string }>;
  remoteStatus?: () => Promise<PhoneRemoteStatus>;
  remoteFaces?: (faces: Record<string, { idle: string; thinking: string; small: string }>) => Promise<{ ok: boolean; version?: string; error?: string }>;
  remoteTelegram?: (input: { token?: string; off?: boolean }) => Promise<PhoneRemoteResult>;
  remoteImessage?: (input: { on: boolean }) => Promise<PhoneRemoteResult>;
  remoteWifi?: (input: { on?: boolean; rotate?: boolean }) => Promise<PhoneRemoteResult>;
  remoteVoice?: (input: { apiKey?: string; off?: boolean }) => Promise<PhoneRemoteResult>;
  addBotFromCard?: (card: unknown) => Promise<{ ok: true; project: Project; thread: Thread; routines: Routine[] } | { ok: false; error: string }>;
  createProject: (payload: {
    name: string;
    emoji?: string;
    accent?: string;
    description?: string;
    instructions?: string;
  }) => Promise<{ project: Project; thread: Thread }>;
  updateProject: (projectId: string, patch: Partial<Project>) => Promise<Project>;
  /** Turns connected apps on or off for many bots at once. */
  setAppsForBots?: (request: { botIds: string[]; apps: { integrationIds: string[]; serverIds: string[] }[]; on: boolean }) => Promise<{ ok: boolean; changed: number; error?: string }>;
  deleteProject: (projectId: string) => Promise<boolean>;
  createThread: (projectId?: string, title?: string) => Promise<Thread>;
  getPrimaryThread?: (projectId: string) => Promise<Thread>;
  startNewTopic?: (projectId: string, topicTitle?: string) => Promise<{ compacted: boolean; card?: TopicCard | null; compactedMessages?: number }>;
  /** Gives a group chat the name the user wants. */
  renameTeam?: (threadId: string, name: string) => Promise<boolean>;
  compactThread?: (threadId: string) => Promise<{ compacted: boolean; card?: TopicCard | null; compactedMessages?: number }>;
  listBotTopics?: (projectId: string) => Promise<TopicCard[]>;
  listBotMemories?: (projectId: string) => Promise<{ entries: MemoryBankEntry[]; selection: MemorySelectionState }>;
  addBotMemory?: (projectId: string, text: string, opts?: { inclusion?: MemoryInclusion; site?: string | null }) => Promise<MemoryBankEntry>;
  updateBotMemory?: (projectId: string, memoryId: string, patch: { text?: string; inclusion?: MemoryInclusion; site?: string | null; expectedRevision?: number }) => Promise<MemoryBankEntry>;
  setBotMemoryInclusion?: (projectId: string, memoryId: string, inclusion: MemoryInclusion, expectedRevision?: number) => Promise<MemoryBankEntry>;
  deleteBotMemory?: (projectId: string, memoryId: string) => Promise<boolean>;
  clearBotMemories?: (projectId: string) => Promise<number>;
  searchBotMemories?: (projectId: string, query: string) => Promise<Array<{ entry: MemoryBankEntry; score: number; matchedTerms: string[] }>>;
  runMemoryReview?: (projectId: string) => Promise<MemoryReviewRunResult>;
  deleteThread: (threadId: string) => Promise<boolean>;
  setThreadUnread: (threadId: string, unread: boolean, seenReplyId?: string) => Promise<boolean>;
  forkThread: (threadId: string, messageId: string) => Promise<string>;
  listActivity?: (opts?: { limit?: number }) => Promise<{ ok: boolean; items: any[]; error?: string }>;
  undoActivity?: (id: string, force?: boolean) => Promise<{ ok: boolean; entry?: any; conflict?: boolean; error?: string }>;
  runPrompt: (payload: {
    prompt: string;
    threadId?: string;
    projectId?: string;
    source?: 'studio' | 'mascot';
    replaceMessageId?: string;
    rewriteMode?: 'shorter' | 'detail';
  }) => Promise<{ ok: boolean; error?: string; threadId: string; assistantMsg?: ThreadMessage | null; trace: OrchestrationTrace }>;
  cancelRun: (threadId?: string) => Promise<CancelRunResult>;
  /** React to a bot's reply; null takes the reaction back. */
  reactToMessage?: (threadId: string, messageId: string, reaction: string | null) => Promise<ThreadMessage | null>;
  undoMessageRewrite?: (threadId: string, messageId: string) => Promise<ThreadMessage | null>;
  createRoutine: (payload: { name: string; prompt: string; projectId?: string; schedule: Schedule; enabled?: boolean }) => Promise<Routine>;
  updateRoutine: (id: string, patch: Partial<Routine>) => Promise<Routine>;
  removeRoutine: (id: string) => Promise<boolean>;
  runRoutine: (id: string) => Promise<any>;
  testRoutine: (id: string, sample?: string) => Promise<{ ok?: boolean; error?: string }>;
  watchPullRequest: (payload: { threadId: string; url: string; readiness: boolean }) => Promise<string>;
  getBackgroundRunner: () => Promise<BackgroundRunnerStatus>;
  getApprovalGate: () => Promise<ApprovalGateStatus>;
  getDevicePermissions: () => Promise<DevicePermissions>;
  setDevicePermissions: (modes: Partial<Record<string, DevicePermissionMode>>) => Promise<DevicePermissions>;
  setApprovalGate: (enabled: boolean) => Promise<ApprovalGateStatus>;
  setBackgroundRunner: (enabled: boolean) => Promise<BackgroundRunnerStatus>;
  listSkills: () => Promise<BotSkill[]>;
  listSkillsDetailed?: () => Promise<BotSkill[]>;
  listSkillVersions?: (name: string) => Promise<SkillVersionEntry[]>;
  rollbackSkill?: (name: string, versionId: string) => Promise<BotSkill>;
  listSkillRuns?: (name: string) => Promise<SkillRunLogEntry[]>;
  proposeSkillFix?: (payload: { skillName: string; threadId: string }) => Promise<{ ok: boolean; draft?: TeachSkillDraft; error?: string }>;
  saveSkill: (skill: Pick<BotSkill, 'name' | 'description' | 'body'>) => Promise<BotSkill>;
  removeSkill: (name: string) => Promise<boolean>;
  captureSkill: (threadId: string, hint?: string) => Promise<{ ok: boolean; skill?: BotSkill; error?: string }>;
  promoteSkill: (payload: { name: string; title?: string; projectId?: string; schedule: Schedule }) => Promise<Routine>;
  decideRoutineSuggestion: (payload: RoutineSuggestionDecision) => Promise<RoutineSuggestion>;
  getTeachPermissions?: () => Promise<TeachPermissionsStatus>;
  getTeachStatus?: () => Promise<TeachSessionStatus>;
  startTeach?: (opts?: { title?: string; micEnabled?: boolean; lowFpsEnabled?: boolean }) => Promise<{ ok: boolean; status?: TeachSessionStatus; error?: string }>;
  teachPauseToggle?: () => Promise<TeachSessionStatus>;
  teachAttachAudio?: (payload: { segments: Array<{ tStart: number; tEnd: number; audioBase64: string; mimeType?: string }> }) => Promise<{ ok: boolean; transcript: TranscriptSegment[] }>;
  teachStop?: (opts?: { transcript?: TranscriptSegment[]; fromHud?: boolean }) => Promise<{ ok: boolean; draft?: TeachSkillDraft; sessionId?: string; error?: string }>;
  teachCancel?: () => Promise<TeachSessionStatus>;
  saveTaughtSkill?: (payload: { draft: TeachSkillDraft; deleteRaw?: boolean; note?: string }) => Promise<{ ok: boolean; skill?: BotSkill; error?: string }>;
  getTeachFrame?: (payload: { sessionId?: string; skillName?: string; filename: string }) => Promise<string | null>;
  getRecorderStatus?: () => Promise<{ active: boolean; title: string; startedAt: string | null; stepCount: number }>;
  startRecording?: (title?: string) => Promise<{ active: boolean; title: string; startedAt: string | null; stepCount: number }>;
  stopRecording?: (opts?: { title?: string; description?: string; save?: boolean }) => Promise<{ ok: boolean; skill?: BotSkill; error?: string }>;
  cancelRecording?: () => Promise<{ active: boolean; title: string; startedAt: string | null; stepCount: number }>;
  draftSkillFromThread?: (threadId: string, opts?: { title?: string; save?: boolean }) => Promise<{ ok: boolean; skill?: BotSkill; error?: string }>;
  getConnectorCatalog?: () => Promise<ConnectorCatalogEntry[]>;
  connectConnector?: (id: string) => Promise<{ ok: boolean; error?: string; needsRestart?: boolean; reloaded?: boolean }>;
  /** Opens an Antigravity plugin's sign-in page (Google...) in the browser; the user signs in there. */
  signInConnector?: (id: string) => Promise<{ ok: boolean; error?: string }>;
  disconnectConnector?: (id: string) => Promise<{ ok: boolean; error?: string }>;
  onConnectorsUpdated?: (cb: () => void) => () => void; // event 'nimbus:connectors:updated'
  getMcpSnapshot: () => Promise<McpSnapshot>;
  /** Google accounts signed in in Nimbus itself (any number), and the Google plugins they can use. */
  /** Bots allowed on each account; null opens it to every bot. */
  accountBots?: () => Promise<Record<string, string[]>>;
  setAccountBots?: (key: string, botIds: string[] | null) => Promise<Record<string, string[]>>;
  /** The Vault (shared/vault.ts): values go in, only views come back. */
  vaultList: () => Promise<VaultResult>;
  vaultPut: (draft: VaultDraft) => Promise<VaultResult>;
  vaultRemove: (id: string) => Promise<VaultResult>;
  vaultImport: (text: string) => Promise<VaultResult & { added?: number; skipped?: number }>;
  vaultForm: (input: { threadId: string; messageId: string; input: { username?: string; password?: string; code?: string; values?: Record<string, string>; save?: boolean } }) => Promise<{ ok: boolean; text: string; form?: 'code' }>;
  googleAccounts: () => Promise<GoogleAccountsStatus>;
  /** Adds another account of a connected web app (same server, own sign-in) and opens its sign-in. */
  addMcpAccount: (serverId: string, account: string) => Promise<{ ok: boolean; error?: string; serverId?: string; snapshot?: McpSnapshot }>;
  googleSignIn: (payload: { apps?: string[]; email?: string }) => Promise<({ ok: true; email: string } | { ok: false; error: string }) & { status: GoogleAccountsStatus }>;
  googleRemove: (email: string) => Promise<GoogleAccountsStatus>;
  /** Sets aside saved Google accounts the keychain will not open, so signing in again works. */
  googleStartOver?: () => Promise<GoogleAccountsStatus>;
  addMcpServer: (config: Record<string, unknown>) => Promise<McpSnapshot>;
  removeMcpServer: (serverId: string) => Promise<McpSnapshot>;
  toggleMcpServer: (serverId: string, enabled: boolean) => Promise<McpSnapshot>;
  reconnectMcpServer: (serverId: string) => Promise<McpSnapshot>;
  signInMcpServer: (serverId: string) => Promise<{ ok: boolean; error?: string; pasteToken?: boolean; snapshot: McpSnapshot }>;
  setMcpServerToken: (serverId: string, token: string) => Promise<{ ok: boolean; error?: string; snapshot: McpSnapshot }>;
  setMcpServerValues?: (serverId: string, values: Record<string, string>) => Promise<{ ok: boolean; error?: string; snapshot: McpSnapshot }>;
  cancelMcpSignIn?: (serverId: string) => Promise<void>;
  signOutMcpServer: (serverId: string) => Promise<McpSnapshot>;
  chatgptStatus?: () => Promise<ChatgptAccount>;
  chatgptSignIn?: () => Promise<{ ok: boolean; error?: string; account: ChatgptAccount | null }>;
  chatgptSignOut?: () => Promise<ChatgptAccount>;
  /** ChatGPT's session (5-hour) and weekly limits, shaped like Antigravity's plan usage. */
  chatgptUsage?: () => Promise<import('../shared/plan-usage.ts').PlanUsage | null>;
  callMcpTool: (
    serverId: string,
    toolName: string,
    args?: Record<string, unknown>
  ) => Promise<{ denied?: boolean; isError?: boolean; text: string; parsed?: any; durationMs?: number }>;
  importMcpConfig: (source: 'antigravity' | 'claude') => Promise<{ ok: boolean; error?: string; importedCount?: number; snapshot: McpSnapshot }>;
  resolveApproval: (approvalId: string, decision: 'allow' | 'allow_session' | 'deny') => Promise<boolean>;
  getAntigravityStatus: () => Promise<AntigravityStatus>;
  registerInAntigravity: () => Promise<{ ok: boolean; configPath: string; status: AntigravityStatus }>;
  setAntigravityMcp: (id: string, connected: boolean) => Promise<{ ok: boolean; error?: string; status: AntigravityStatus; snapshot: McpSnapshot }>;
  /** Downloads Antigravity's engine from Google, checks it and puts it in place. */
  installAntigravityEngine?: () => Promise<{ ok: boolean; error?: string }>;
  onEngineInstallProgress?: (cb: (p: { phase: 'downloading' | 'checking'; percent: number | null }) => void) => () => void;
  switchAntigravityAccount?: () => Promise<{ ok: boolean; error?: string }>;
  /** Signs bots out of their Google account; they need a new sign-in before they run on Antigravity again. */
  signOutAntigravity?: () => Promise<{ ok: boolean; error?: string }>;
  onAntigravityAccount?: (cb: () => void) => () => void;
  /** The engine's real status, when it answered after Nimbus opened. */
  onAntigravityStatus?: (cb: (status: AntigravityStatus) => void) => () => void;
  launchAntigravity: () => Promise<{ ok: boolean; error?: string }>;
  getApprovalRules: () => Promise<AntigravityApprovalRules>;
  setApprovalRules: (rules: Partial<Pick<AntigravityApprovalRules, 'allow' | 'ask' | 'deny'>>) => Promise<AntigravityApprovalRules>;
  getAntigravityBotStatus: () => Promise<AntigravityBotStatus>;
  resetAntigravityThread: (threadId: string) => Promise<{ ok: boolean }>;
  getInstallStatus: () => Promise<InstallStatus>;
  installNativeApp: () => Promise<InstallStatus & { ok: boolean }>;
  getPermissionsStatus: () => Promise<PermissionsStatus>;
  getGatewayToken: () => Promise<{ token: string; tokenFile: string }>;
  openPrivacyPane: (pane: 'accessibility' | 'screen' | 'input' | 'microphone' | 'disk' | 'automation') => Promise<boolean>;
  resetPrivacyPermission?: (pane: 'accessibility' | 'screen' | 'input' | 'microphone') => Promise<boolean>;
  relaunchApp?: () => Promise<boolean>;
  updateHotkeys: (payload: { globalShortcut?: string; studioShortcut?: string; selectionShortcut?: string; showMeShortcut?: string; pointShortcut?: string }) => Promise<HotkeyStatus>;
  setLaunchAtLogin: (enabled: boolean) => Promise<{ openAtLogin: boolean }>;
  toggleMascot: (visible?: boolean) => Promise<boolean>;
  openStudio: () => Promise<boolean>;
  checkForUpdate: () => Promise<UpdateStatus>;
  /** Updates in place and relaunches where Nimbus can replace itself; otherwise downloads the checked installer and opens it. Never throws: problems come back as `error`. */
  installUpdate: () => Promise<{ ok: true; version: string; file: string; relaunching?: boolean } | { ok: false; error: string }>;
  getUpdateStatus?: () => Promise<UpdateStatus | null>;
  /** Puts a downloaded update in place and starts Nimbus again. */
  restartToUpdate?: () => Promise<{ ok: true } | { ok: false; error: string } | undefined>;
  onUpdateStatus?: (cb: (status: UpdateStatus) => void) => () => void;
  pathForFile: (file: File) => string;
  /** Saves an image pasted into the chat (it has no file on disk) and returns where. */
  /** What to show for a file a bot made, and opening, finding or saving a copy of it. */
  filePreview?: (file: string) => Promise<import('../shared/output-files.ts').FilePreview>;
  fileView?: (file: string) => Promise<import('../shared/output-files.ts').FileView>;
  openFile?: (file: string) => Promise<{ ok: true } | { ok: false; error: string }>;
  revealFile?: (file: string) => Promise<{ ok: true } | { ok: false; error: string }>;
  saveFile?: (file: string) => Promise<{ ok: true; path: string } | { ok: false; error?: string; canceled?: boolean }>;
  /** A local image as a data URL for showing inline, or null when it can't be shown. */
  imagePreview?: (file: string) => Promise<string | null>;
  /** A file in the temp folder is copied into Nimbus data; returns the path to use. */
  keepAttached?: (file: string) => Promise<string>;
  pointAtScreen?: (into: 'studio' | 'bar') => Promise<void | { ok: true; file: FileAttachment; context: import('../shared/desktop-context.ts').DesktopContext | null } | { ok: false; cancelled?: true; error?: string }>;
  savePasted?: (type: string, bytes: Uint8Array) => Promise<{ ok: true; path: string; name: string; size: number } | { ok: false; error: string }>;
  /** Starts OS dictation (macOS) or returns the key to press. */
  startDictation: () => Promise<{ started: boolean; hint?: string }>;
  /** Requests native microphone permission (macOS) before recording voice in the prompt box. */
  askMicPermission?: () => Promise<boolean>;
  /** Live dictation: starts the speech engine; `live` is false when only the Gemini key can transcribe. */
  voiceStart?: () => Promise<{ ok: true; id: string; live: boolean } | { ok: false; code: string; message: string }>;
  /** Streams 16 kHz mono 16-bit PCM to the running dictation. */
  voiceAudio?: (id: string, pcm: Uint8Array) => void;
  /** Ends the audio and resolves with the final transcript. */
  voiceFinish?: (id: string) => Promise<{ ok: true; text: string } | { ok: false; code: string; message: string }>;
  voiceCancel?: (id: string) => Promise<void>;
  /** Live draft (`partial`) and early stops (`error`) for the running dictation. */
  onVoiceEvent?: (cb: (ev: VoiceDictationEvent) => void) => () => void;
  setMascotIgnoreMouse: (ignore: boolean) => void;  moveMascotBy: (dx: number, dy: number) => void;
  /** Main process follows the cursor until mascotDragEnd; resolves whether the cloud moved. */
  mascotDragStart?: () => void;
  mascotDragEnd?: () => Promise<boolean | { moved: boolean }>;
  /** Tell the main process where the cloud sits inside its window, so moves keep the cloud itself on screen. */
  setMascotCloudRect?: (rect: { x: number; y: number; width: number; height: number }) => void;
  openExternal: (url: string) => Promise<void>;
  /** Recolours the Windows caption buttons to match the Studio theme (optional until main/preload support it). */
  setTitleBarTheme?: (theme: 'light' | 'dark') => void;
  /** Dock / taskbar and menu bar / tray icons from the active bot's mascot (PNG data URLs); null restores the official icons. */
  setAppIcon?: (icons: { dock: string; tray: string } | null) => void;
  listHandoffs: () => Promise<Handoff[]>;
  /** Google Workspace coverage. throughAntigravity costs one fast-model turn. */
  checkWorkspace: (opts?: { throughAntigravity?: boolean; projectId?: string }) => Promise<WorkspaceReport>;
  getHandoffSettings: () => Promise<HandoffSettings>;
  setHandoffSettings: (patch: Partial<HandoffSettings>) => Promise<HandoffSettings>;
  listJobs: () => Promise<LeadJob[]>;
  getRoadmap: (projectId: string) => Promise<{ hash: string; roadmap: Roadmap }>;
  setRoadmap: (projectId: string, roadmap: Roadmap, expectedHash: string) => Promise<RoadmapSave>;
  /** Standing permissions: what each bot may do on its own, per day, and what it did. */
  getStanding?: () => Promise<StandingSnapshot>;
  setStanding?: (bot: string, kind: StandingKind, perDay: number) => Promise<StandingSnapshot>;
  getAutonomous: () => Promise<AutonomousState>;
  setAutonomous: (enabled: boolean, opts?: { keepRunning?: boolean }) => Promise<AutonomousState>;
  /** Omit projectId for the shared "about me" memory. */
  getMemory: (projectId?: string) => Promise<BotMemory>;
  setMemory: (text: string, expectedHash: string, projectId?: string) => Promise<MemorySave>;
  /** What is coming up for you that a bot will ask about (backend/follow-through.ts). */
  getFollowUps?: () => Promise<{ on: boolean; waiting: import('../shared/follow-through.ts').FollowUp[] }>;
  setFollowUps?: (on: boolean) => Promise<boolean>;
  removeFollowUp?: (id: string) => Promise<void>;
  getInitiative: () => Promise<{ settings: CheckInSettings }>;
  setInitiative: (patch: Partial<CheckInSettings>) => Promise<CheckInSettings>;
  listOffers: () => Promise<Offer[]>;
  acceptOffer: (id: string) => Promise<unknown>;
  dismissOffer: (id: string) => Promise<Offer | null>;
  onBootstrapExtras?: (cb: (extras: { modelCatalog: Record<string, ModelOption[]>; cliAgents: CliAgentInfo[]; antigravity: AntigravityStatus; install: InstallStatus }) => void) => () => void;
  onStateUpdate: (cb: (state: NimbusState) => void) => () => void;
  onMcpStatus: (cb: (snap: McpSnapshot) => void) => () => void;
  /** GitHub's one-click sign-in: the code to enter on github.com/login/device (already on the clipboard). */
  onMcpDeviceCode?: (cb: (info: { serverId: string; code: string; url: string }) => void) => () => void;
  /** The shortcut that opens the floating cloud was pressed, in any app. */
  onShortcutPressed?: (cb: () => void) => () => void;
  onOrchestratorEvent: (cb: (ev: any) => void) => () => void;
  onMascotState: (cb: (ms: MascotState) => void) => () => void;
  onAntigravityUsage: (cb: (u: { threadKey: string; tokens: AntigravityTurnInfo['tokens']; totals: AntigravityBotStatus['usageToday'] }) => void) => () => void;
  onApprovalRequest: (cb: (req: PendingApproval) => void) => () => void;
  onMascotCommandToggle: (cb: (payload: { open?: boolean; context?: import('../shared/desktop-context.ts').DesktopContext | null; mode?: 'showme'; pointed?: FileAttachment; notice?: string }) => void) => () => void;
  /** Puts the text on the clipboard and pastes it into the app you were in when you pressed ⌘I or the selection hotkey. */
  pasteBack?: (text: string) => Promise<{ ok: boolean; error?: string; app?: string }>;
  copyText?: (text: string) => Promise<boolean>;
  getAwayRecap?: () => Promise<import('../shared/away-recap.ts').AwayRecap | null>;
  dismissAwayRecap?: () => Promise<boolean>;
  onAwayRecap?: (cb: (recap: import('../shared/away-recap.ts').AwayRecap | null) => void) => () => void;
  onTeachStatus?: (cb: (status: TeachSessionStatus) => void) => () => void;
  onTeachStopRequested?: (cb: (payload: { sessionId: string | null }) => void) => () => void;
  onTeachDraftReady?: (cb: (payload: { ok: boolean; draft?: TeachSkillDraft; sessionId?: string; error?: string }) => void) => () => void;
}

declare global {
  interface Window {
    nimbus?: NimbusBridge;
  }
}

/** Phone remote (backend/remote). */
export interface PhoneRemoteStatus {
  telegram: { on: boolean; botName: string | null; paired: boolean; chatName: string | null; code: string | null; error: string | null };
  /** Missing in an app older than this window. */
  imessage?: { available: boolean; on: boolean; paired: boolean; who: string | null; code: string | null; address: string | null; needs: 'disk' | 'automation' | null; error: string | null };
  wifi: { on: boolean; url: string | null; address: string | null; error: string | null };
  voice?: { on: boolean; maskedKey: string | null; model: string; relayReady: boolean; relayId: string | null; miniAppUrl?: string | null; error: string | null };
}
export type PhoneRemoteResult = { ok: true; status: PhoneRemoteStatus } | { ok: false; error: string; status: PhoneRemoteStatus };

export interface StandingSnapshot {
  orders: StandingOrders;
  /** Newest first. */
  uses: StandingUse[];
}
export type { StandingKind };

export interface GoogleAccountsStatus {
  accounts: { email: string; addedAt: string; apps: string[] }[];
  apps: { id: string; label: string; ready: boolean }[];
  /** Saved accounts exist but the keychain will not open them. */
  locked?: boolean;
}
