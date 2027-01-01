import { botsWork } from '../shared/bots-work.ts';
import { splitQuote } from '../shared/quote.ts';
import { waysRoundNote, withConnectLink } from '../shared/ways-round.ts';
import { knowledgeNote } from '../shared/knowledge.ts';
import { ghCliToken } from './github-token.ts';
import { decisionFromText } from './antigravity-bot/approvals.ts';
import { reactionNote } from '../shared/reactions.ts';
import { answerNote } from '../shared/follow-through.ts';
import { MANNER_RULE } from '../shared/manner.ts';
import { moodNote, pickUpNote } from '../shared/reading-you.ts';
import type { FollowThrough } from './follow-through.ts';
import { MemoryCare } from './memory-care.ts';
import { CORRECTION_NOTE, isCorrection, newLessons } from '../shared/learning.ts';
import { collectOutputFiles, type TurnWork } from './output-files.ts';
import { conversationDir } from './antigravity-bot/ls-client.ts';
import type { BotWork } from './antigravity-bot/bot.ts';
import type { FileAttachment } from '../shared/drop-files.ts';
import { signInOf } from '../shared/sign-in.ts';
import { PrFollowThrough } from './pr-follow-through.ts';
import { followUpsReply } from './follow-ups.ts';
import type { RoutineRunPromptResult } from './routines.ts';
import { suggestRoutine } from './routine-suggestions.ts';
import { skillRevision } from './antigravity-bot/skills.ts';
import { isOpenRoutineRun } from '../shared/routine-run.ts';
import { EventEmitter } from 'node:events';
import { nameFromReply, namingReply } from '../shared/intro.ts';
import crypto from 'node:crypto';
import { callLLMWithTools } from './llm-providers.ts';
import type { LlmMessage } from './llm-providers.ts';
import { discoverAntigravityCustomizations } from './antigravity-pro.ts';
import { findMissingConnector, type ConnectorHint } from '../shared/connector-hints.ts';
import { AntigravityBot, BotError } from './antigravity-bot/bot.ts';
import type { AntigravityBotOptions, Approval, ChecklistItem, TokenCounts, WorkLandedEvent, WorkProgressEvent } from './antigravity-bot/bot.ts';
import { foldChecklist, looseChecklist, milestoneLine, stripChecklist } from './antigravity-bot/checklist.ts';
import { buildFollowUpMessage, buildOpeningMessage, buildPersonaPreamble } from './antigravity-bot/persona.ts';
import { isSilentReply } from './antigravity-bot/ls-client.ts';
import { splitNextSteps } from '../shared/next-steps.ts';
import { splitSignIn } from '../shared/sign-in.ts';
import { hashText } from '../mcp-server/memory-file.mjs';
import fs from 'node:fs/promises';
import path from 'node:path';
import { MessageQueueStore } from './message-queue.ts';
import { RESUMED_NOTE, RunLedger, interruptedNote, resumable, type LedgerEntry } from './run-ledger.ts';
import { resumeAfterRestart } from './antigravity-bot/carry-on.ts';
import type { LiveRun } from '../shared/live-run.ts';
import { quickAnswer } from '../shared/quick-answers.ts';
import { tryFastLocalCommand } from './fast-router.ts';
import { REMINDER_OFFER, REMINDER_TOOL_NOTE, asksForReminder } from '../shared/reminders.ts';
import { SHOW_ME_TOOL_NOTE, asksToBeShown } from '../shared/show-me.ts';
import type { FastToolResult } from './fast-router.ts';
import {
  cliFailure,
  runNativeCliAgent,
  writeRuntimeMcpConfig,
  ensureGeminiCliMcpRegistered,
  ensureGrokCliMcpRegistered,
} from './cli-agent-runner.ts';
import type { CliToolStart, CliToolEnd } from './cli-agent-runner.ts';
import type { NimbusStore, Thread, Project, Settings, Message, SteerNote } from './store.ts';
import type { McpHub, HubTool, ToolRisk } from './mcp-hub.ts';
// @ts-ignore -- mcp-server/ stays plain JS without declarations (TS7016); typed via ToolRisk below.
import { classifyToolRisk as classifyToolRiskUntyped } from '../mcp-server/tool-risk.mjs';
import { readTakeover, setTakeover } from '../mcp-server/computer-use.mjs';
import { getDataDir } from './store.ts';
import type { Route, RoutingMode } from './antigravity-bot/model-router.ts';
import type { TurnRouting } from './antigravity-bot/bot.ts';
import { Handoffs, extractHandoffs, relayPrompt, cancelSummary } from './handoffs.ts';
import { ReportStore } from './reports.ts';
import { extractReports, REPORT_TURN_NOTE, wantsVisualReport } from '../shared/report.ts';
import type { HandoffAnswer, HandoffNote, HandoffRequest, HandoffRunResult } from './handoffs.ts';
import { TeamChats, teamNote, type TeamDeps } from './team-chats.ts';
import { extractTeam, looksBigJob, oneLine, teamVisible, wantsOneBot, withoutTeam, type TeamPlan } from '../shared/team-chat.ts';
import { parseSlashSkill } from '../shared/skill-slash.ts';
import { buildSkillReplayPrompt, extractPromptParams, matchSkillForPrompt } from '../shared/skill-match.ts';
import { parseFanoutCommand, runFanout } from './fanout.ts';
import { WorkflowRecorder } from './workflow-recorder.ts';
import { CLOUD_VOICE_RULE, CLOUD_VOICE_EXAMPLES, PREP_VOICE_RULE, RESEARCH_FIRST_RULE, DEFAULT_CLOUD_PERSONA, plainFailureMessage } from '../shared/voice.ts';
import { plainReply } from '../shared/plain-reply.ts';
import { findDisallowedJargon, buildJargonRewritePrompt } from '../shared/jargon.ts';
import { asksAfterJob, asksForProgress, missedChat, NO_ANSWER_NUDGE, pendingConversation, recentChat } from '../shared/chat-context.ts';
import { describeToolStep, plainProgressLabel } from '../shared/humanize-tool.ts';
import { openingLine } from '../shared/progress-line.ts';
import { splitUpdates } from '../shared/updates.ts';
import { buildPrep, checklistFrom, formatPrepReminder } from './antigravity-bot/prep.ts';
import { maxContextTokens } from './antigravity-bot/model-switch.ts';
import {
  activeUncompactedSpan,
  compactThreadContext,
  estimateMessagesTokens,
  listTopicCards,
  type CompactionResult,
  type DistilledTopic,
  type TopicCard,
} from './context-compactor.ts';
import { detectTopicShift, formatRecalledTopicsBlock, recallRelevantTopics } from './topic-recall.ts';
import {
  buildMemoryContext,
  buildMemoryContextUpdate,
  formatRecalledMemoriesBlock,
  MemoryBank,
  type MemoryChange,
  type MemoryContextSnapshot,
  type MemoryEntry,
  type MemoryInclusion,
  type MemorySearchHit,
  type MemorySelectionState,
} from './memory-bank.ts';
import { MemoryReviewer, type ReviewReason, type ReviewRunResult } from './memory-reviewer.ts';
import { isReplyRewritePrompt } from '../shared/reply-rewrite.ts';
import { classifySteer, buildSteerPrompt, type SteerKind } from '../shared/classify-steer.ts';
import { accountOpenTo, appIsOff, googleKey, googlePrograms, serverKey } from '../shared/account-access.ts';
import type { GoogleAccountsStatus, GoogleAccountView } from './google-accounts.ts';
import { asksToStop, followUpPrompt, parseFollowUp, plainFollowUp, type FollowUpJob } from '../shared/follow-up.ts';

const FACTUAL_QUERY_RE =
  /\b(?:news|weather|forecast|temperature|price|stock|market|today|tonight|latest|current|currently|recent|score|winner|election|exchange rate|who is|what is|when did|how much|where is)\b/i;

function isFactualQuery(prompt: string): boolean {
  return FACTUAL_QUERY_RE.test(prompt);
}
import { isAutonomous } from '../mcp-server/autonomous.mjs';
import { endSignInPause, startSignInPause } from '../mcp-server/sign-in-pause.mjs';
import { BOT_TEAMS } from '../shared/bot-teams.ts';
import { isLeadTemplate, isShortQuestion, shouldStartLeadRun } from '../shared/tasks.ts';
import { renamedBots, withOwnNames } from '../shared/bot-names.ts';
import { routeChatgpt } from './chatgpt-engine.ts';
import { CONNECT_APPS, connectNote, connectOffer, splitConnectCards, type ConnectApp } from '../shared/connect-offer.ts';
import { pluginSummary } from '../shared/plugin-auth.ts';

/** The app and account in a Google call's arguments (an object, or JSON text of one). */
function googleArgs(raw: unknown): { app?: string; account?: string } {
  let o: unknown = raw;
  try {
    if (typeof raw === 'string') o = JSON.parse(raw);
  } catch {
    o = null;
  }
  const { app, account } = (o && typeof o === 'object' ? o : {}) as { app?: unknown; account?: unknown };
  return { ...(typeof app === 'string' ? { app } : {}), ...(typeof account === 'string' && account.trim() ? { account: account.trim().toLowerCase() } : {}) };
}

/** Messages the user typed; only these can @mention another bot. */
const USER_SOURCES = new Set(['studio', 'mascot']);
const TEAM_LEAD_IDS = [...new Set(BOT_TEAMS.map((t) => t.lead))];

/** The Antigravity model setting is the routing mode; anything else (legacy aliases) means auto. */
export function routingModeOf(value: string | undefined): RoutingMode {
  return value === 'fast' || value === 'max' ? value : 'auto';
}

const classifyToolRisk: (toolName: string) => ToolRisk = classifyToolRiskUntyped;

export interface AgentInfo {
  id: string;
  name: string;
  role: string;
  emoji: string;
  color: string;
  description: string;
}

export type MascotMood = 'idle' | 'listening' | 'thinking' | 'orchestrating' | 'approval' | 'speaking' | 'success' | 'error';

export interface MascotState {
  mood: MascotMood;
  statusText: string;
  activeAgent: AgentInfo;
  activeTool: string | null;
  lastReplyPreview: string;
}

export type StepStatus = 'running' | 'done' | 'error' | 'denied';

export interface TraceStep {
  id: string;
  agentId: string;
  agentName: string;
  agentEmoji: string;
  agentColor: string;
  serverId: string;
  toolName: string;
  /** Human-readable action description (e.g. "Drafting email in Gmail", "Reading brief.md"). */
  label?: string;
  risk: ToolRisk;
  args: Record<string, unknown>;
  status: StepStatus;
  durationMs: number;
  outputPreview: string;
  /** Internal timing for CLI tool steps; deleted before the step completes. */
  _startedAt?: number;
}

export interface QcCheck {
  label: string;
  ok: boolean;
  detail: string;
}

export interface QcResult {
  status: 'running' | 'verified' | 'warn' | 'error';
  score: number;
  checks: QcCheck[];
  durationMs: number;
}

export interface TraceScreenshot {
  filePath: string;
}

/** Antigravity Bot details recorded on a trace (from a TurnResult, or a work-landed event). */
export interface AntigravityTraceInfo {
  conversationId: string;
  reused?: boolean;
  model?: string | null;
  tokens: TokenCounts;
  pending: boolean;
  question?: boolean;
  approval: Approval | null;
  /** What a job still going in the background is on right now. */
  now?: string;
  silent?: boolean;
  routing?: TurnRouting | null;
  landed?: boolean;
  transcriptStep?: number;
  cancelled?: boolean;
  failed?: boolean;
  signIn?: Awaited<ReturnType<AntigravityBot['runTurn']>>['signIn'];
  /** Apps to connect, shown as Connect cards under the reply (shared/connect-offer.ts). */
  connect?: ConnectApp[];
}

export interface OrchestrationTrace {
  runId: string;
  routineRunId?: string;
  reportError?: string;
  cancelled?: boolean;
  leadJobId?: string;
  source: string;
  provider: string;
  model?: string;
  startedAt: string;
  agentsUsed: string[];
  steps: TraceStep[];
  /** Parts of a long Antigravity job. Shown instead of tool steps. */
  checklist?: ChecklistItem[];
  screenshots: TraceScreenshot[];
  qc: QcResult;
  antigravity?: AntigravityTraceInfo;
  skillReplay?: {
    skillName: string;
    revision?: string;
    directResult?: boolean;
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
  /** What the bot saved to memory in this turn, read from the files afterwards. */
  learned?: string[];
}

export type OrchestratorEvent =
  | { type: 'run_start'; threadId: string; trace: OrchestrationTrace; userMsg: Message | null }
  | { type: 'stream'; threadId: string; text: string; trace: OrchestrationTrace }
  | { type: 'step_start' | 'step_complete'; threadId: string; trace: OrchestrationTrace; step: TraceStep }
  | { type: 'checklist'; threadId: string; trace: OrchestrationTrace }
  | { type: 'run_complete'; threadId: string; trace: OrchestrationTrace; assistantMsg: Message | null }
  | { type: 'run_error'; threadId: string; trace: OrchestrationTrace; assistantMsg: Message | null; error: string }
  | { type: 'handoff_told'; threadId: string }
  /** A line in a team job's group chat, or about it in the chat it was started from. */
  | { type: 'team_message'; threadId: string; assistantMsg: Message | null }
  | { type: 'proactive_message'; threadId: string; assistantMsg: Message | null; watchUpdate?: boolean }
  | { type: 'memory_updated'; botId: string; threadId: string; changes: MemoryChange[]; reason: ReviewReason };

export interface BotNotification {
  threadId: string;
  title: string;
  body: string;
}

interface SteeredRun {
  trace: OrchestrationTrace;
  handoffId?: string;
  message: Message | null;
  pending: SteerNote[];
  text: string;
  accepting: boolean;
  stopped: boolean;
  supported: boolean;
  interrupted: boolean;
  prefix: string;
  suppressOutput: boolean;
  /** What the user asked this run to do, and where they asked it. */
  request: string;
  source: string;
  /** What the reply said when a follow-up came in; the reply is then written again, whole. */
  draft?: string;
  interrupt?: () => void;
}

export type SteerTurnResult =
  | { ok: true; messageId: string; steer: SteerNote & Required<Pick<SteerNote, 'clientId' | 'kind' | 'offset'>> }
  | { ok: false; reason: 'not_running' | 'finishing' | 'unsupported' };

export interface RunPromptOptions {
  prompt: string;
  threadId?: string | null;
  projectId?: string | null;
  /** The user's message is already in the chat (a follow-up that came too late for its run). */
  sentMessageId?: string;
  /** This job was cut off by a restart and goes on: how many times that happened. */
  resumes?: number;
  source?: string;
  /** How this message reached the bot, when that changes how to answer it (a text from a phone). For this turn only. */
  note?: string;
  routineRunId?: string;
  leadJobId?: string;
  /** Set when another bot handed this prompt over; stored on the prompt's message. */
  handoff?: HandoffNote;
  /** A turn in a team job: what the prompt's message shows, and the kind of work for the model pick. */
  team?: { id: string; label: string; route: Route; notModel?: string };
  /** The lead's one answer to the user at the end of this team job. */
  teamFinal?: string;
  /** Files another bot made, shown under this turn's reply. */
  carryFiles?: FileAttachment[];
  /** For Shorter / More detail rewrites: replace this assistant message in place instead of adding a new turn. */
  replaceMessageId?: string;
  rewriteMode?: 'shorter' | 'detail';
}

export interface CancelRunResult {
  stopped: boolean;
  /** A short line for the UI, e.g. "Stopped 3 helper bots." */
  message?: string;
}

export type RunPromptResult =
  | { ok: true; threadId: string; userMsg: Message | null; assistantMsg: Message | null; trace: OrchestrationTrace; pending?: boolean; /** The reply as the bot wrote it, tags included. */ raw?: string }
  | { ok: false; error: string; outcomeUnknown?: boolean; threadId: string; userMsg: Message | null; assistantMsg: Message | null; trace: OrchestrationTrace };

/** Result of a traced MCP tool call (MCP Hub callTool result, or a synthesized error). */
export interface ToolCallResult extends FastToolResult {
  // `parsed` is the tool's JSON payload (third-party MCP output), kept `any` like FastToolResult.
  raw?: unknown;
}

/** Fields the orchestrator keeps on threads/projects beyond the store's base types. */
type OrchestratorThread = Thread & { cliSessions?: Record<string, string> };
type OrchestratorProject = Project & { disabledIntegrationIds?: string[] };

interface TracedToolOptions {
  serverId: string;
  toolName: string;
  args: Record<string, unknown>;
  trace: OrchestrationTrace;
  threadId: string;
}

interface LlmLoopOptions {
  prompt: string;
  thread: Thread;
  project: Project;
  settings: Settings;
  availableTools: HubTool[];
  trace: OrchestrationTrace;
  onPartialText: (text: string) => void;
  prepNote?: string;
}


export const AGENT_ROSTER: AgentInfo[] = [
  {
    id: 'nimbus-core',
    name: 'Nimbus Core',
    role: 'Lead Orchestrator',
    emoji: '',
    color: '#ffffff',
    description: 'Plans tasks, routes to specialists, and synthesizes crisp responses.',
  },
  {
    id: 'os-operator',
    name: 'OS Operator',
    role: 'macOS & Windows Control',
    emoji: '',
    color: '#d4d4d8',
    description: 'Controls apps, windows, screenshots, clipboard, dark mode, voice, and OS scripts.',
  },
  {
    id: 'code-architect',
    name: 'Code Architect',
    role: 'Workspace-Free Coding',
    emoji: '',
    color: '#d4d4d8',
    description: 'Reads, writes, searches code, and runs builds/tests anywhere on disk without locking a folder.',
  },
  {
    id: 'mcp-connector',
    name: 'MCP Connector',
    role: 'Connected MCP Hub',
    emoji: '',
    color: '#d4d4d8',
    description: 'Bridges external MCP servers (Antigravity, GitHub, Gmail, Calendar, Supabase, Slack).',
  },
  {
    id: 'quality-guardian',
    name: 'Quality Guardian',
    role: 'Quality Control',
    emoji: '',
    color: '#34d399',
    description: 'Verifies tool outputs, catches errors, and validates smooth task completion.',
  },
];

/** How long a message waits for an app of the user's to come back before the bot looks for another way. */
const RECONNECT_MS = 8000;
/** Command-line engines get the chat as text each time, so theirs is summed up sooner. */
const CLI_CONTEXT_TOKENS = 90_000;

function assignAgentForTool(serverId: string, toolName: string): AgentInfo {
  if (serverId !== 'nimbus-os-control') return AGENT_ROSTER[3]; // MCP Connector
  if (['os_fs_list', 'os_fs_read', 'os_fs_write', 'os_fs_search', 'os_shell_exec', 'os_search_files'].includes(toolName)) {
    return AGENT_ROSTER[2]; // Code Architect
  }
  return AGENT_ROSTER[1]; // OS Operator
}

function buildSystemPrompt(project: Project, settings: Settings, tools: HubTool[], prepNote = ''): string {
  const toolSummary = tools.map((t) => `- ${t.fullName}: ${t.description || t.name}`).join('\n');

  return [
    `You are Nimbus, a small cloudy mascot on ${process.platform === 'darwin' ? 'macOS' : process.platform === 'win32' ? 'Windows' : process.platform}. ${CLOUD_VOICE_RULE} ${PREP_VOICE_RULE}`,
    `Persona: ${settings.mascotPersona || DEFAULT_CLOUD_PERSONA}`,
    prepNote,
    `Active Project: "${project.name}"`,
    project.instructions ? `Project Instructions:\n${project.instructions}` : '',
    `\nQuality Control Protocol:`,
    `1. Prefer calling real MCP tools rather than guessing OS state or file contents.`,
    `2. For coding tasks, inspect files first, make clean edits, and verify results (syntax, tests, or git status) when relevant.`,
    `3. For everyday OS tasks, execute smoothly and confirm what changed in 1-3 crisp lines.`,
    `4. Never invent tool outputs. If a tool was denied by Smart Guard or errored, state it clearly and offer the next step.`,
    `\nAvailable MCP Tools (${tools.length}):\n${toolSummary || '(none connected)'}`,
    RESEARCH_FIRST_RULE,
    CLOUD_VOICE_EXAMPLES,
    MANNER_RULE,
    CLOUD_VOICE_RULE,
  ]
    .filter(Boolean)
    .join('\n');
}

export class NimbusOrchestrator extends EventEmitter {
  routineResult?: (runId: string, result: RoutineRunPromptResult) => void;
  store: NimbusStore;
  mcpHub: McpHub;
  activeRuns: Map<string, OrchestrationTrace>;
  /** Chat runs in flight, on disk, so one cut off by a crash is reported on the next start. */
  runLedger?: RunLedger;
  _cancelByThread: Map<string, () => void>;
  private _steeredRuns?: Map<string, SteeredRun>;
  mascotState: MascotState;
  agBot: AntigravityBot;
  handoffs: Handoffs;
  /**
   * Set by the app: answers "tell me when <url> changes", "remind me at 5pm to ..." and "tomorrow at 8,
   * do ..." by making the routine, or null when the words are none of those.
   */
  routineFromChat: ((input: { prompt: string; projectId: string; threadId: string }) => Promise<string | null>) | null = null;
  /** Keeps in mind what is coming up for the user and what bots said they would come back to. */
  followThrough: FollowThrough | null = null;
  reports: ReportStore;
  recorder: WorkflowRecorder;
  /** Group chats a lead opens for big jobs. */
  readonly teams: TeamChats;
  /** Other bots' answers each chat's bot still has to pass on. */
  private answers = new Map<string, HandoffAnswer[]>();
  /** Who waits for a chat to be free. */
  private freeWaiters = new Map<string, Array<() => void>>();
  /** Threads with a lead run still in flight. */
  private leadThreads = new Set<string>();
  /** Jobs the last close cut off, waiting for everything to be up. */
  private toResume: LedgerEntry[] = [];
  private closing = false;
  /** Original goal text for a thread's current lead run. */
  private leadGoals = new Map<string, string>();

  /** `botOptions` adjusts the Antigravity Bot (tests pass fast timings). */
  readonly prFollowThrough: PrFollowThrough;
  /** Invisible crash-safe durability store for mid-run follow-ups (<dataDir>/message-queue.json). */
  readonly messageQueue: MessageQueueStore;
  #followUpDrainLocks = new Set<string>();

  constructor(store: NimbusStore, mcpHub: McpHub, botOptions: Partial<AntigravityBotOptions> = {}, teamOptions?: Pick<TeamDeps, 'limits' | 'tickMs' | 'now'>) {
    super();
    this.store = store;
    this.mcpHub = mcpHub;
    this.messageQueue = new MessageQueueStore(store.dataDir);
    this.prFollowThrough = new PrFollowThrough(store, (threadId, assistantMsg) => {
      this.emit('orchestrator:event', { type: 'proactive_message', threadId, assistantMsg, watchUpdate: true });
      if (store.getState().settings.desktopNotifications) {
        this.emit('bot:notify', { threadId, title: 'PR watch update', body: 'Open Nimbus to see the latest CI result.' });
      }
    }, { updated: () => this.emit('work:updated') });
    this.runLedger = new RunLedger(path.join(store.dataDir, 'runs-in-flight.json'));
    this.activeRuns = new Map();
    this._cancelByThread = new Map();
    this.mascotState = {
      mood: 'idle', // idle | listening | thinking | orchestrating | approval | speaking | success | error
      statusText: 'Ready on your desktop',
      activeAgent: AGENT_ROSTER[0],
      activeTool: null,
      lastReplyPreview: '',
    };

    // Persistent human-like agent on the user's Antigravity (Google AI Pro) plan
    this.agBot = new AntigravityBot({
      dataDir: store.dataDir,
      getSettings: () => this.store.getState().settings,
      ...botOptions,
      accessCheck: (threadKey, step) => this._accessCheck(threadKey, step),
      deliverRoutineResult: (event) => this._onRoutineWorkLanded(event),
    });
    this.agBot.on('work-landed', (ev) => this._onWorkLanded(ev));
    this.agBot.on('work-progress', (ev) => this._onWorkProgress(ev));
    this.reports = new ReportStore(store.dataDir);
    this.recorder = new WorkflowRecorder();
    this.handoffs = new Handoffs({
      store,
      run: async ({ prompt, projectId, threadId, note, cancelled }) => {
        // Wait for the chat's own turn to end, but never for ever: look again every few seconds for a stop
        const waitUntil = Date.now() + 15 * 60 * 1000;
        while (this._runsMap().has(threadId) && !cancelled()) {
          if (Date.now() > waitUntil) return { kind: 'failed', error: 'That bot was busy on something else for too long. Ask again in a moment.' };
          await new Promise<void>((free) => {
            const timer = setTimeout(free, 5000);
            this.freeWaiters.set(threadId, [...(this.freeWaiters.get(threadId) ?? []), () => { clearTimeout(timer); free(); }]);
          });
        }
        if (cancelled()) return { kind: 'failed', error: 'Stopped.' };
        if (this._held(threadId)) return { kind: 'failed', error: 'That bot paused for your input on an earlier request. Open its chat to respond, then try again.' };
        return this._outcome(threadId, handoffOutcome(await this.runPrompt({ prompt, projectId, threadId, source: 'handoff', handoff: note })));
      },
      posted: (threadId, assistantMsg) => this.emit('orchestrator:event', { type: 'proactive_message', threadId, assistantMsg }),
      changed: () => this.emit('work:updated'),
      relay: (answer) => this._passOn(answer),
      held: (threadId) => this._held(threadId),
      join: (threadId, prompt, note, parentId) => {
        const turn = this._steersMap().get(threadId);
        if (!turn?.accepting || turn.handoffId !== parentId || !turn.supported || turn.stopped || this._runsMap().get(threadId) !== turn.trace) return false;
        const message = this.store.appendMessage(threadId, { role: 'user', content: prompt, aside: true, handoff: note });
        if (!message) return false;
        this._noteForRun(turn, threadId, message, 'add');
        return true;
      },
      unattended: () => this._isAutonomous(),
    });
    this.teams = new TeamChats({
      store,
      run: async ({ prompt, label, route, notModel, teamId, projectId, threadId }) => {
        // The user may be talking to the bot in this chat
        if (!(await this._whenFree(threadId))) return { outcome: { kind: 'failed', error: 'That bot was busy on something else for too long.' }, raw: '' };
        // Stopped, or given to someone else, while it waited
        const team = this.teams.get(teamId);
        if (team?.status !== 'active' || !team.jobs.some((j) => team.workThreads[j.botId] === threadId)) return { outcome: { kind: 'failed', error: 'The team moved on.' }, raw: '' };
        const res = await this.runPrompt({ prompt, projectId, threadId, source: 'team', team: { id: teamId, label, route, notModel } });
        return { outcome: handoffOutcome(res), raw: res.ok ? res.raw ?? '' : '', model: (res.ok && res.trace.antigravity?.model) || undefined };
      },
      final: async ({ team, prompt, files }) => {
        const threadId = team.originThreadId;
        if (!(await this._whenFree(threadId, () => this._held(threadId) || Boolean(this._lastTrace(threadId)?.antigravity?.question)))) return false;
        if (team.status !== 'wrapping') return true;
        const res = await this.runPrompt({ prompt, projectId: team.leadId, threadId, source: 'collect', teamFinal: team.id, carryFiles: files as FileAttachment[] });
        return res.ok && !res.trace.cancelled && !res.trace.antigravity?.failed && Boolean(res.assistantMsg?.content.trim());
      },
      cancel: (threadIds) => void this._stopTurns(threadIds),
      posted: (threadId, assistantMsg) => this.emit('orchestrator:event', { type: 'team_message', threadId, assistantMsg }),
      changed: () => this.emit('work:updated'),
      notify: (threadId, title, body) => this.emit('bot:notify', { threadId, title, body }),
      ...(teamOptions ?? {}),
    });
    this.agBot.on('usage', (u) => this.emit('antigravity:usage', u));
    this.agBot.on('approval', ({ threadKey, approval }) => {
      const turn = this._steersMap().get(threadKey);
      if (turn) { turn.accepting = false; turn.interrupt = undefined; }
      const what = 'Review the action in Nimbus before approving it.';
      this.setMascotState({ mood: 'approval', statusText: 'Needs your OK', lastReplyPreview: what.slice(0, 140) });
      this.emit('bot:notify', { threadId: threadKey, title: 'Needs your OK', body: what.slice(0, 180) });
    });
    this.agBot.on('question', ({ threadKey, questions }) => {
      const turn = this._steersMap().get(threadKey);
      if (turn) { turn.accepting = false; turn.interrupt = undefined; }
      this.setMascotState({ mood: 'approval', statusText: 'Needs your decision', lastReplyPreview: questions[0]?.question?.slice(0, 140) || '' });
      this.emit('bot:notify', { threadId: threadKey, title: 'Needs your decision', body: (questions[0]?.question || '').slice(0, 180) });
    });

    this.mcpHub.on('approval:request', (req: { toolName: string }) => {
      this.setMascotState({
        mood: 'approval',
        statusText: 'Needs your OK',
        activeTool: req.toolName,
      });
    });
    this.mcpHub.on('approval:resolved', () => {
      if (this.activeRun) {
        this.setMascotState({
          mood: 'orchestrating',
          statusText: 'Continuing your task',
        });
      }
    });
  }

  private _runsMap(): Map<string, OrchestrationTrace> {
    if (!this.activeRuns) this.activeRuns = new Map();
    return this.activeRuns;
  }

  private _cancelsMap(): Map<string, () => void> {
    if (!this._cancelByThread) this._cancelByThread = new Map();
    return this._cancelByThread;
  }

  private _steersMap(): Map<string, SteeredRun> {
    return this._steeredRuns ??= new Map();
  }

  steerTurn(threadId: string, text: string, options: { clientId?: string; offset?: number } = {}): SteerTurnResult {
    if (typeof threadId !== 'string' || typeof text !== 'string' || !text.trim()) throw new Error('Write a note for the running reply.');
    if (!options || typeof options !== 'object' || Array.isArray(options)) throw new Error('The note options are invalid.');
    const { clientId, offset } = options;
    if (offset !== undefined && (!Number.isSafeInteger(offset) || offset < 0)) throw new Error('The note position is invalid.');
    if (clientId !== undefined && (typeof clientId !== 'string' || !clientId.trim())) throw new Error('The note ID is invalid.');
    const turn = this._steersMap().get(threadId);
    if (!turn || this._runsMap().get(threadId) !== turn.trace || turn.stopped) return { ok: false, reason: 'not_running' };
    if (!turn.accepting) return { ok: false, reason: 'finishing' };
    if (!turn.supported) return { ok: false, reason: 'unsupported' };
    const kind = classifySteer(text);
    const steer = { text: text.trim(), at: new Date().toISOString(), clientId: clientId ?? crypto.randomUUID(), kind, offset: kind === 'redirect' ? 0 : (offset ?? turn.text.length) };
    turn.message ??= this.store.appendMessage(threadId, { role: 'assistant', content: turn.text, orchestration: turn.trace });
    if (!turn.message) return { ok: false, reason: 'not_running' };
    (turn.message.steers ??= []).push(steer);
    turn.pending.push(steer);
    turn.prefix = kind === 'redirect' ? '' : turn.text;
    turn.text = turn.prefix;
    turn.message.content = turn.text;
    turn.suppressOutput = true;
    this.store.scheduleSave();
    this.emit('orchestrator:event', { type: 'stream', threadId, text: turn.text, trace: turn.trace });
    this._interruptForSteer(threadId);
    return { ok: true, messageId: turn.message.id, steer };
  }

  /** Takes a message sent mid-run into the running job: its work pauses, reads the note and goes on. */
  private _noteForRun(turn: SteeredRun, threadId: string, message: Message, kind: SteerKind): void {
    turn.pending.push({ text: message.content, at: message.createdAt, clientId: message.id, kind });
    if (!turn.accepting) return; // finishing: _finishRun picks it up
    // The half-written reply is not kept as it stands: the whole reply comes again with the note in it
    turn.draft = kind === 'redirect' ? undefined : turn.text || turn.draft || '';
    turn.prefix = '';
    turn.text = '';
    if (turn.message) turn.message.content = '';
    turn.suppressOutput = true;
    this.emit('orchestrator:event', { type: 'stream', threadId, text: '', trace: turn.trace });
    this._interruptForSteer(threadId);
  }

  /** What the job in this chat has done so far, as the follow-up reader needs it. */
  private _jobSoFar(thread: OrchestratorThread, request: string, trace: OrchestrationTrace | null, draft = ''): FollowUpJob {
    const projects = this.store.getState().projects;
    return {
      request,
      startedAt: trace?.startedAt ? Date.parse(trace.startedAt) : Date.now(),
      checklist: trace?.checklist,
      steps: trace?.steps,
      draft,
      chat: recentChat(thread.messages.slice(0, -1)),
      helpers: this.handoffs.list().filter((h) => h.fromThreadId === thread.id).slice(-6)
        .map((h) => `${projects.find((p) => p.id === h.toProjectId)?.name || 'A bot'} (${h.status}): ${h.task.slice(0, 200)}${h.result ? `\nTheir reply: ${h.result.slice(0, 600)}` : ''}`),
    };
  }

  /**
   * A message sent while the bot is working. It is answered at once, every time, from what the job has
   * really done, and the job takes it in, switches, stops or carries on untouched.
   */
  private async _followUp(prompt: string, thread: OrchestratorThread, project: OrchestratorProject, source: string): Promise<RunPromptResult> {
    const turn = this._steersMap().get(thread.id);
    const trace = this._runsMap().get(thread.id) ?? null;
    const running = (): boolean => Boolean(turn && !turn.stopped && this._runsMap().get(thread.id) === turn.trace);
    const userMsg = this.store.appendMessage(thread.id, { role: 'user', content: prompt, aside: true });
    this.emit('work:updated');
    // "yes" or "no" while the one job running waits on the one card there is: that is the answer to it
    const [card, ...others] = this.mcpHub.pendingApprovals?.values() ?? [];
    const said = card && !others.length && this._runsMap().size === 1 && running() ? decisionFromText(prompt) : null;
    if (said && said.decision !== 'always' && !said.instruction && !said.editedDraft && !asksToStop(prompt) && this.mcpHub.resolveApproval(card.id, said.decision === 'once' ? 'allow' : 'deny')) {
      const assistantMsg = this.store.appendMessage(thread.id, { role: 'assistant', content: said.decision === 'once' ? 'OK, going ahead.' : 'OK, I won’t do that.', aside: true });
      this.emit('work:updated');
      return { ok: true, pending: true, threadId: thread.id, userMsg, assistantMsg, trace: trace ?? undefined } as RunPromptResult;
    }
    const request = turn?.request || this.leadGoals.get(thread.id) || '';
    const job = this._jobSoFar(thread, request, trace, turn?.text);
    const plain = plainFollowUp(job, prompt);
    const answer = asksToStop(prompt)
      ? plain
      : parseFollowUp(await this._quickText({ key: `follow-up:${thread.id}`, prompt: followUpPrompt(project.name || 'Nimbus', job, prompt), project, settings: this.store.getState().settings, title: 'Follow-up', timeoutMs: 25_000 })) ?? plain;
    let reply = plainReply(answer.reply);
    const last = thread.messages.filter((m) => m.role === 'assistant').at(-1)?.orchestration as OrchestrationTrace | null | undefined;
    const held = !running() && Boolean(last?.antigravity?.approval || last?.antigravity?.question || last?.antigravity?.signIn);
    if (answer.action !== 'answer' && held) reply = 'I need your answer to the question above first. Then send this again.';
    const assistantMsg = this.store.appendMessage(thread.id, { role: 'assistant', content: reply, aside: true });
    this.emit('work:updated');
    let pending = running();
    if (answer.action === 'stop') {
      this.cancelActiveRun(thread.id);
      pending = false;
    } else if (answer.action !== 'answer' && userMsg && !held) {
      // Persist durably so a crash/restart never silently loses this follow-up.
      const saved = await this.messageQueue
        .enqueue({ clientId: userMsg.id, threadId: thread.id, projectId: project.id, text: userMsg.content })
        .catch(() => null);
      if (running() && turn) {
        if (saved) await this.messageQueue.markRunning(saved.id).catch(() => {});
        this._noteForRun(turn, thread.id, userMsg, answer.action === 'change' ? 'redirect' : 'add');
      } else if (turn && !turn.stopped) {
        this._resumeWith(thread.id, [userMsg], source, saved ? [saved.id] : []);
      } else if (saved) {
        await this.messageQueue.remove(saved.id).catch(() => {});
      }
    }
    this.store.scheduleSave();
    return { ok: true, pending, threadId: thread.id, userMsg, assistantMsg, trace: trace ?? undefined } as RunPromptResult;
  }

  /** A bot's own memory and the shared one, as they are on disk. */
  private async _memoryText(botName: string | undefined): Promise<string> {
    if (!this.agBot) return '';
    const read = (file: string) => fs.readFile(file, 'utf8').catch(() => '');
    return (await Promise.all([read(this.agBot.memoryFile(botName || 'Nimbus')), read(this.agBot.aboutMeFile)])).join('\n# Shared\n');
  }

  /** Messages that came too late for the run they were sent to get a turn of their own (serialized per thread). */
  private _resumeWith(threadId: string, messages: Message[], source: string, queueIds: string[] = []): void {
    setTimeout(() => {
      void this._runLateFollowUp(threadId, messages, source, queueIds);
    }, 50);
  }

  private async _runLateFollowUp(threadId: string, messages: Message[], source: string, queueIds: string[]): Promise<void> {
    if (this.closing || !messages.length) return;
    if (this.#followUpDrainLocks.has(threadId) || this._runsMap().has(threadId)) {
      // Another follow-up or turn is active: wait briefly until the thread is free so nothing collides.
      if (!(await this._whenFree(threadId))) return;
    }
    if (this.closing || this.#followUpDrainLocks.has(threadId)) return;
    const thread = this.store.getState().threads.find((t) => t.id === threadId);
    const last = thread?.messages.filter((m) => m.role === 'assistant' && !m.aside).at(-1)?.orchestration as OrchestrationTrace | null | undefined;
    // A step or question is waiting: keep the follow-up parked (never sent as the approval answer, never dropped).
    if (!thread) {
      for (const id of queueIds) await this.messageQueue.remove(id).catch(() => {});
      return;
    }
    if (last?.antigravity?.approval || last?.antigravity?.question || last?.antigravity?.signIn) {
      for (const id of queueIds) await this.messageQueue.markQueued(id).catch(() => {});
      return;
    }
    this.#followUpDrainLocks.add(threadId);
    try {
      for (const id of queueIds) await this.messageQueue.markRunning(id).catch(() => {});
      await this.runPrompt({ prompt: messages.map((m) => m.content).join('\n'), threadId, source, sentMessageId: messages.at(-1)!.id });
      this.emit('work:updated');
    } catch (err) {
      console.warn('[orchestrator] follow-up could not start:', (err as Error).message);
    } finally {
      this.#followUpDrainLocks.delete(threadId);
      if (!this.closing) {
        for (const id of queueIds) await this.messageQueue.remove(id).catch(() => {});
      }
    }
  }

  private _registerCancel(threadId: string, trace: OrchestrationTrace, cancel: () => void): void {
    const turn = this._steersMap().get(threadId);
    if (!turn || turn.trace !== trace) return;
    turn.interrupt = cancel;
    turn.interrupted = false;
    if (turn.stopped) { cancel(); return; }
    this._cancelsMap().set(threadId, () => { turn.stopped = true; cancel(); });
    this._interruptForSteer(threadId);
  }

  /** A "Sign in once" card is up: no bot sees or controls the screen until the user answers it. */
  private _startSignInPause(threadId: string, site: string): void {
    try {
      startSignInPause(this.store.dataDir, { site, threadId });
    } catch (err) {
      console.warn('[orchestrator] sign-in pause not saved:', (err as Error).message);
    }
  }

  private _clearProviderCancel(threadId: string, trace: OrchestrationTrace): void {
    const turn = this._steersMap().get(threadId);
    if (!turn || turn.trace !== trace) return;
    turn.interrupt = undefined;
    if (!turn.stopped) this._cancelsMap().set(threadId, () => { turn.stopped = true; });
  }

  private _interruptForSteer(threadId: string): void {
    const turn = this._steersMap().get(threadId);
    if (turn?.pending.length && turn.accepting && !turn.stopped && !turn.interrupted && turn.interrupt) {
      turn.interrupted = true;
      turn.interrupt();
    }
  }

  private _finishRun(threadId: string, trace: OrchestrationTrace): void {
    if (this._runsMap().get(threadId) !== trace) return;
    this._runsMap().delete(threadId);
    this.runLedger?.finish(threadId);
    this._cancelsMap().delete(threadId);
    const turn = this._steersMap().get(threadId);
    this._steersMap().delete(threadId);
    for (const free of this.freeWaiters?.get(threadId) ?? []) free();
    this.freeWaiters?.delete(threadId);
    if (this.answers?.has(threadId)) this._passOnSoon(threadId);
    const held = Boolean(trace.antigravity?.approval || trace.antigravity?.question || trace.antigravity?.signIn);
    if (held) {
      // Turn paused for an approval/question/sign-in card: park any unconsumed follow-ups as 'queued'
      // so they are never fed as the approval answer AND are automatically applied once the hold clears.
      const toPark = this.messageQueue.snapshot(threadId).items.filter((i) => i.state === 'running');
      for (const item of toPark) {
        void this.messageQueue.markQueued(item.id).catch(() => {});
      }
      return;
    }
    if (turn && !turn.stopped && turn.pending.length) {
      const late = this.store.getState().threads.find((t) => t.id === threadId)?.messages.filter((m) => m.aside && turn.pending.some((note) => note.clientId === m.id)) ?? [];
      if (late.length) {
        const snap = this.messageQueue.snapshot(threadId);
        const lateIds = snap.items.filter((i) => late.some((m) => m.id === i.clientId)).map((i) => i.id);
        this._resumeWith(threadId, late, turn.source, lateIds);
        return;
      }
    }
    // Clear any in-flight follow-up items absorbed by this turn (leave on disk if closing so restart recovers them).
    if (!this.closing) {
      const absorbed = this.messageQueue.snapshot(threadId).items.filter((i) => i.state === 'running');
      for (const item of absorbed) {
        void this.messageQueue.remove(item.id).catch(() => {});
      }
    }
  }

  /**
   * After a crash or restart, any follow-up that was still waiting on disk is surfaced naturally
   * in its bot's chat (never silently dropped, never blindly auto-re-sent) and cleared from disk.
   */
  async reportRecoveredFollowUps(): Promise<number> {
    const threads = this.store.getState().threads;
    let reported = 0;
    for (const thread of threads) {
      const snap = this.messageQueue.snapshot(thread.id);
      if (!snap.items.length) continue;
      const lines = snap.items.map((item) => `“${item.text.trim().slice(0, 200)}”`);
      const content =
        lines.length === 1
          ? `Nimbus restarted before I got to your follow-up: ${lines[0]}. Say **go ahead** if you still want me to handle it.`
          : `Nimbus restarted before I got to ${lines.length} follow-ups:\n${lines.map((l) => `- ${l}`).join('\n')}\nSay **go ahead** if you still want me to handle them.`;
      const note = this.store.appendMessage(thread.id, { role: 'assistant', content, proactive: true });
      this.emit('orchestrator:event', { type: 'proactive_message', threadId: thread.id, assistantMsg: note });
      for (const item of snap.items) {
        await this.messageQueue.remove(item.id).catch(() => {});
      }
      if (snap.paused) await this.messageQueue.setPaused(thread.id, false).catch(() => {});
      reported += snap.items.length;
    }
    if (reported > 0) this.store.scheduleSave();
    return reported;
  }

  /**
   * Call once the store is loaded: each chat run that was cut off when Nimbus last stopped gets a note in
   * its thread (and on the phone, for a phone thread). The ones that can go on are kept for
   * resumeInterruptedRuns; the others are only reported, never lost in silence.
   */
  reportInterruptedRuns(canResume = true): number {
    const threads = new Set(this.store.getState().threads.map((t) => t.id));
    const engine = String(this.store.getState().settings.provider || '');
    let n = 0;
    for (const entry of this.runLedger?.leftovers.splice(0) ?? []) {
      if (!threads.has(entry.threadId)) continue;
      if (canResume && resumable(entry) && (engine === 'antigravity-pro' || engine.startsWith('cli-'))) {
        this.toResume.push(entry);
        const note = this.store.appendMessage(entry.threadId, { role: 'assistant', content: RESUMED_NOTE, proactive: true });
        this.emit('orchestrator:event', { type: 'proactive_message', threadId: entry.threadId, assistantMsg: note });
        n++;
        continue;
      }
      const assistantMsg = this.store.appendMessage(entry.threadId, { role: 'assistant', content: interruptedNote(entry), proactive: true });
      this.emit('orchestrator:event', { type: 'proactive_message', threadId: entry.threadId, assistantMsg });
      n++;
    }
    return n;
  }

  /** Call once everything is up: the jobs that were cut off go on, each in its own chat. */
  resumeInterruptedRuns(): number {
    const jobs = this.toResume.splice(0);
    for (const entry of jobs) {
      if (this._runsMap().has(entry.threadId)) continue; // the user already wrote there
      const thread = this.store.getState().threads.find((t) => t.id === entry.threadId);
      if (!thread) continue;
      // The whole request, not the ledger's short copy
      const asked = [...thread.messages].reverse().find((m) => m.role === 'user' && !m.aside && m.content.startsWith(entry.prompt))?.content ?? entry.prompt;
      void this.runPrompt({ prompt: asked, threadId: entry.threadId, source: entry.source, resumes: (entry.resumes ?? 0) + 1 })
        .then((res) => {
          // A phone hears it as news: the message it answered to is long gone
          if (entry.source === 'remote' && res.assistantMsg) this.emit('orchestrator:event', { type: 'proactive_message', threadId: entry.threadId, assistantMsg: res.assistantMsg });
        })
        .catch((err: Error) => console.warn('[orchestrator] job could not go on:', err.message));
    }
    return jobs.length;
  }

  /** Nimbus is closing: runs that fall over from here on are not failures, they go on next time. */
  beginShutdown(): void {
    this.closing = true;
  }

  /** What every working bot is doing at this moment, for a window that opens in the middle of it. */
  liveRuns(): LiveRun<OrchestrationTrace>[] {
    return [...this._runsMap()].map(([threadId, trace]) => {
      const turn = this._steersMap().get(threadId);
      return { threadId, trace, startedAt: Date.parse(trace.startedAt) || Date.now(), text: turn?.text ?? '', background: this.leadThreads.has(threadId) };
    });
  }

  /** Most recent active run (backwards-compatible view over `activeRuns`). */
  get activeRun(): OrchestrationTrace | null {
    let last: OrchestrationTrace | null = null;
    for (const trace of this._runsMap().values()) last = trace;
    return last;
  }

  getMascotState(): MascotState {
    return this.mascotState;
  }

  /** True once the chat's running turn is over; false when it takes too long. */
  private async _whenFree(threadId: string, alsoBusy: () => boolean = () => false): Promise<boolean> {
    const until = Date.now() + 15 * 60 * 1000;
    while (this._runsMap().has(threadId) || alsoBusy()) {
      if (Date.now() > until) return false;
      await new Promise<void>((free) => {
        const timer = setTimeout(free, this._runsMap().has(threadId) ? 5000 : 1000);
        if (this._runsMap().has(threadId)) this.freeWaiters.set(threadId, [...(this.freeWaiters.get(threadId) ?? []), () => { clearTimeout(timer); free(); }]);
      });
    }
    return true;
  }

  /** Ends the turns running in these chats, and nothing else. */
  private _stopTurns(ids: Iterable<string>): boolean {
    const cancels = this._cancelsMap();
    let stopped = false;
    const stopLead = (id: string): boolean => {
      if (!this.leadThreads.has(id)) return false;
      this._releaseLead(id);
      return true;
    };
    for (const id of new Set(ids)) {
      const turn = this._steersMap().get(id);
      if (turn) turn.stopped = true;
      if (stopLead(id)) stopped = true;
      const cancel = cancels.get(id);
      if (typeof cancel !== 'function') continue;
      cancels.delete(id);
      stopped = true;
      try {
        cancel();
      } catch {
        /* it was ending anyway */
      }
    }
    return stopped;
  }

  cancelActiveRun(threadId?: string): CancelRunResult {
    if (threadId) {
      for (const item of this.messageQueue.snapshot(threadId).items) {
        void this.messageQueue.remove(item.id).catch(() => {});
      }
    }
    const teams = this.teams?.stopFor(threadId) ?? 0;
    const res = this._cancelRuns(threadId);
    return teams ? { ...res, stopped: true } : res;
  }

  private _cancelRuns(threadId?: string): CancelRunResult {
    const cancels = this._cancelsMap();
    const stopLead = (id: string) => {
      if (!this.leadThreads.has(id)) return false;
      this.leadThreads.delete(id);
      this.leadGoals.delete(id);
      this.emit('orchestrator:event', { type: 'lead_done', threadId: id });
      return true;
    };
    const announce = (id: string | undefined, message: string): void => {
      if (!message || !id) return;
      if (!this.store.getState().threads.some((th) => th.id === id)) return;
      const assistantMsg = this.store.appendMessage(id, { role: 'assistant', content: message, proactive: true });
      this.emit('orchestrator:event', { type: 'proactive_message', threadId: id, assistantMsg });
    };

    for (const id of threadId ? [threadId] : [...(this.answers?.keys() ?? [])]) {
      for (const a of this.answers?.get(id) ?? []) delete a.note.relay;
      this.answers?.delete(id);
    }
    if (threadId) {
      const report = this.handoffs.cancelForThread(threadId);
      const message = cancelSummary(report);
      const stopped = this._stopTurns([threadId, ...report.threadIds]);
      announce(threadId, message);
      if (stopped && this._runsMap().size <= 1) {
        this.setMascotState({ mood: 'idle', statusText: 'Stopped' });
      }
      return message ? { stopped, message } : { stopped };
    }

    const report = this.handoffs.cancelAllInFlight();
    const message = cancelSummary(report);
    let stopped = false;
    const fns = Array.from(cancels.values());
    for (const turn of this._steersMap().values()) turn.stopped = true;
    cancels.clear();
    for (const fn of fns) {
      try {
        fn();
        stopped = true;
      } catch {
        // best-effort cancel all active runs
      }
    }
    if (report.jobs.length || report.handoffs.length) stopped = true;
    for (const id of [...this.leadThreads]) if (stopLead(id)) stopped = true;
    if (stopped) this.setMascotState({ mood: 'idle', statusText: 'Stopped' });
    return message ? { stopped, message } : { stopped };
  }

  setMascotState(patch: Partial<MascotState>): void {
    this.mascotState = { ...this.mascotState, ...patch };
    this.emit('mascot:state', this.mascotState);
  }

  /**
   * Main entrypoint for both Studio IDE and Floating Cloud Mascot.
   */
  /**
   * A reminder going off: the text is said in the chat (no model, no tokens) and a notification goes
   * out that shows even with banners off, because you asked for it.
   */
  remind({ text, projectId, threadId, title, alarm }: { text: string; projectId: string; threadId: string | undefined; title: string; alarm?: { routineId: string } }): { ok: boolean; threadId?: string; error?: string; assistantMsg?: Message | null } {
    const state = this.store.getState();
    const thread =
      (threadId && state.threads.find((t) => t.id === threadId)) ||
      (projectId && typeof this.store.getOrCreatePrimaryThread === 'function'
        ? this.store.getOrCreatePrimaryThread(projectId, { activate: false })
        : undefined) ||
      state.threads.find((t) => t.projectId === projectId && !t.team) ||
      this.store.createThread(projectId, 'Reminders', { activate: false });
    if (!thread) return { ok: false, error: 'No chat to say the reminder in.' };
    // In the chat the bot comes to you and asks, so "in 10 minutes" or "done" answers it
    const assistantMsg = this.store.appendMessage(thread.id, { role: 'assistant', content: `${text}\n\n${REMINDER_OFFER}`, proactive: true });
    this.emit('orchestrator:event', { type: 'proactive_message', threadId: thread.id, assistantMsg });
    const bot = state.projects.find((p) => p.id === projectId)?.name;
    this.emit('bot:notify', { threadId: thread.id, title: bot ? `${title} · ${bot}` : title, body: text.slice(0, 180), reminder: true, ...(alarm ? { alarm } : {}) });
    return { ok: true, threadId: thread.id, assistantMsg };
  }

  /** The bot asks about something you had coming up, in the chat where you mentioned it. */
  checkIn({ id, projectId, threadId }: { id: string; projectId: string; threadId: string }, text: string): boolean {
    const state = this.store.getState();
    if (!state.threads.some((t) => t.id === threadId)) return false;
    const assistantMsg = this.store.appendMessage(threadId, { role: 'assistant', content: text, proactive: true, orchestration: { checkIn: id } });
    this.emit('orchestrator:event', { type: 'proactive_message', threadId, assistantMsg });
    this.emit('bot:notify', { threadId, title: state.projects.find((p) => p.id === projectId)?.name || 'Nimbus', body: text.slice(0, 180) });
    return true;
  }

  async runPrompt({ prompt, threadId, projectId, source = 'studio', routineRunId, leadJobId, handoff, team, teamFinal, carryFiles, replaceMessageId, rewriteMode, sentMessageId, note = '', resumes = 0 }: RunPromptOptions): Promise<RunPromptResult> {
    const rewriteOnly = isReplyRewritePrompt(prompt);
    const state = this.store.getState();
    const resolvedThread =
      (threadId ? state.threads.find((t) => t.id === threadId) : undefined) ||
      (projectId && typeof this.store.getOrCreatePrimaryThread === 'function'
        ? this.store.getOrCreatePrimaryThread(projectId, { activate: false })
        : undefined) ||
      (projectId
        ? state.threads.find((t) => t.projectId === projectId && !t.team) ||
          this.store.createThread(projectId, 'New Thread', { activate: false })
        : undefined) ||
      state.threads.find((t) => t.id === state.activeThreadId) ||
      state.threads[0];
    const thread: OrchestratorThread = resolvedThread;
    const project: OrchestratorProject =
      state.projects.find((p) => p.id === (projectId || thread?.projectId || state.activeProjectId)) ||
      state.projects[0];

    const settings = state.settings;
    // A group of bots is not one bot's chat: the team reads what you write there
    if (thread.team?.role === 'group') {
      const userMsg = this.teams.fromUser(thread.id, prompt);
      if (!userMsg) throw new Error('This group chat is closed. Ask in the main chat of the bot that leads it.');
      return { ok: true, threadId: thread.id, userMsg, assistantMsg: null, trace: quietTrace(settings, source) };
    }
    if (this._runsMap().has(thread.id)) {
      if (!rewriteOnly && !sentMessageId && (USER_SOURCES.has(source) || source === 'remote')) return this._followUp(prompt, thread, project, source);
      throw new Error('A reply is already running in this chat. Wait for it to finish.');
    }
    if (source === 'handoff' && handoff) thread.handoffId = handoff.id;
    const openRoutine = (state.routines ?? []).map((routine) => routine.history?.[0])
      .find((run) => run?.threadId === thread.id && isOpenRoutineRun(run.status) && run.id !== routineRunId);
    const userTurn = USER_SOURCES.has(source) || source === 'remote';
    const followUpsCommand = userTurn && /^\/follow-ups(?:\s|$)/i.test(prompt.trim());
    const resumingRoutine = Boolean(openRoutine && userTurn && !rewriteOnly && !followUpsCommand &&
      (openRoutine.status === 'needs_approval' || openRoutine.status === 'needs_input'));
    const lastReply = thread.messages.at(-1);
    const signInTrace = lastReply?.role === 'assistant' ? lastReply.orchestration as OrchestrationTrace | null : null;
    const waitingOnSignIn = userTurn && !rewriteOnly && signInOf(signInTrace);
    const requiredConversationId = waitingOnSignIn ? signInTrace?.antigravity?.conversationId : undefined;
    if (waitingOnSignIn && (!requiredConversationId || settings.provider !== 'antigravity-pro')) {
      throw new Error('This sign-in can only continue in its original Antigravity conversation.');
    }
    if (openRoutine && !resumingRoutine && !followUpsCommand) throw new Error('This routine is still working. Use /follow-ups to see its status.');
    if (resumingRoutine && settings.provider !== 'antigravity-pro') throw new Error('Select Antigravity to continue the waiting routine.');
    if (resumingRoutine) routineRunId = openRoutine?.id;
    const resumingHeldTurn = resumingRoutine || Boolean(requiredConversationId);
    if (source === 'studio' || source === 'mascot') {
      state.lastUserActivityAt = new Date().toISOString(); // routines pause when the user is away
      // The user took over the computer earlier; a new message from them hands the controls back
      try {
        if (!rewriteOnly && readTakeover(getDataDir()).active) setTakeover(getDataDir(), false);
      } catch {
        /* a missing data dir means there is nothing to clear */
      }
    }
    // A sign-in card was waiting in this chat: any message from the user (signed in, skipped, or
    // something else) ends the screen pause, so the bot can carry on
    if (!rewriteOnly) {
      try {
        endSignInPause(this.store.dataDir, thread.id);
      } catch {
        /* nothing to clear */
      }
    }
    const runId = `run_${crypto.randomBytes(4).toString('hex')}`;
    const startedAt = Date.now();
    const asked = source === 'collect' ? 'Passing on what another bot sent' : prompt;

    const visible = source !== 'collect' && !resumes;
    const userMsg = rewriteOnly || !visible
      ? null
      : sentMessageId ? thread.messages.find((m) => m.id === sentMessageId) ?? null : this.store.appendMessage(thread.id, {
          role: 'user',
          content: prompt,
          ...(handoff ? { handoff } : {}),
          ...(team ? { team: { id: team.id, event: 'brief' as const, label: team.label } } : {}),
        });

    if (userMsg && userTurn && !thread.team && !followUpsCommand) this.followThrough?.heard({ text: splitQuote(prompt).text, projectId: project.id, threadId: thread.id });

    const trace: OrchestrationTrace = {
      runId,
      ...(routineRunId ? { routineRunId } : {}),
      ...(leadJobId ? { leadJobId } : {}),
      source: rewriteOnly ? 'reply-rewrite' : source,
      provider: settings.provider,
      model: settings.model,
      startedAt: new Date(startedAt).toISOString(),
      agentsUsed: ['nimbus-core'],
      steps: [],
      screenshots: [],
      qc: {
        status: 'running',
        score: 100,
        checks: [],
        durationMs: 0,
      },
    };

    this._runsMap().set(thread.id, trace);
    if (USER_SOURCES.has(source) || source === 'remote') this.runLedger?.start({ threadId: thread.id, prompt, source, ...(resumes ? { resumes } : {}) });
    const steered: SteeredRun = {
      handoffId: handoff?.id,
      trace, message: null, pending: [], text: '', accepting: !rewriteOnly, stopped: false, interrupted: false, prefix: '', suppressOutput: false, request: asked, source,
      supported: settings.provider === 'antigravity-pro' || String(settings.provider).startsWith('cli-') || settings.provider === 'ollama' || (settings.provider !== 'local' && Boolean(settings.apiKeys?.[settings.provider as keyof typeof settings.apiKeys])),
    };
    this._steersMap().set(thread.id, steered);
    this._cancelsMap().set(thread.id, () => { steered.stopped = true; });
    this.emit('orchestrator:event', { type: 'run_start', threadId: thread.id, trace, userMsg });
    this.setMascotState({
      mood: 'thinking',
      statusText: teamFinal ? 'Putting the answer together' : source === 'collect' ? 'Reading the answer' : team?.label ?? openingLine(prompt),
      activeAgent: AGENT_ROSTER[0],
      activeTool: null,
    });

    // "@Inbox Bot …": the mentioned bot takes this message in a thread of its own; this bot does not run
    const handedOff = !resumingHeldTurn && !rewriteOnly && USER_SOURCES.has(source) && userMsg ? this.handoffs.fromUser({ threadId: thread.id, projectId: project.id, prompt, messageId: userMsg.id }) : null;
    if (handedOff) {
      trace.qc = { status: 'verified', score: 100, checks: [], durationMs: Date.now() - startedAt };
      this._finishRun(thread.id, trace);
      const assistantMsg = thread.messages[thread.messages.length - 1] ?? null;
      this.setMascotState({ mood: 'success', statusText: handedOff.status === 'refused' ? 'Not handed off' : 'Handed off', activeTool: null });
      this.emit('orchestrator:event', { type: 'run_complete', threadId: thread.id, trace, assistantMsg });
      return { ok: true, threadId: thread.id, userMsg, assistantMsg, trace };
    }

    // A team is on a job from this chat: "stop", "how is it going?" and the answer it waits for are for the team
    const teamSaid = !resumingHeldTurn && !rewriteOnly && userMsg && userTurn ? this._teamCommand(thread.id, prompt) : null;
    if (teamSaid) {
      trace.qc = { status: 'verified', score: 100, checks: [], durationMs: Date.now() - startedAt };
      this._finishRun(thread.id, trace);
      const assistantMsg = this.store.appendMessage(thread.id, { role: 'assistant', content: teamSaid });
      this.setMascotState({ mood: 'idle', statusText: 'Answered', activeTool: null });
      this.emit('orchestrator:event', { type: 'run_complete', threadId: thread.id, trace, assistantMsg });
      return { ok: true, threadId: thread.id, userMsg, assistantMsg, trace };
    }

    // These explicit user commands read or update Nimbus-owned follow-ups without a model.
    const followUp = !resumingHeldTurn && !rewriteOnly && userMsg && userTurn
      ? followUpsReply(prompt, state, thread.id) ?? await this.prFollowThrough?.fromChat(prompt, thread.id).catch(() => 'I couldn’t save the PR watch change. Try again.')
      : null;
    if (followUp) {
      trace.qc = { status: 'verified', score: 100, checks: [], durationMs: Date.now() - startedAt };
      this._finishRun(thread.id, trace);
      const assistantMsg = this.store.appendMessage(thread.id, { role: 'assistant', content: followUp });
      this.setMascotState({ mood: 'idle', statusText: 'Follow-ups', activeTool: null });
      this.emit('orchestrator:event', { type: 'run_complete', threadId: thread.id, trace, assistantMsg });
      return { ok: true, threadId: thread.id, userMsg, assistantMsg, trace };
    }

    // A new bot asked "Want to give me a name?": a name, "keep it" or "yes" is answered here, no model turn
    const naming = !resumingHeldTurn && !rewriteOnly && USER_SOURCES.has(source) && userMsg ? this._namingAnswer(thread, project, prompt, userMsg.id) : null;
    if (naming) {
      trace.qc = { status: 'verified', score: 100, checks: [], durationMs: Date.now() - startedAt };
      this._finishRun(thread.id, trace);
      const assistantMsg = this.store.appendMessage(thread.id, { role: 'assistant', content: naming.text, ...(naming.askAgain ? { orchestration: { intro: 'name' } } : {}) });
      this.setMascotState({ mood: 'success', statusText: 'Named', activeTool: null });
      this.emit('orchestrator:event', { type: 'run_complete', threadId: thread.id, trace, assistantMsg });
      return { ok: true, threadId: thread.id, userMsg, assistantMsg, trace };
    }

    // "tell me when <url> drops below $500", "remind me at 5pm to ...": Nimbus sets it up itself, no model turn
    // "what's 15% of 240", "5 km in miles", "time in Tokyo", "days until Christmas": answered at once, no model turn
    const quick = !resumingHeldTurn && !rewriteOnly && USER_SOURCES.has(source) && userMsg ? quickAnswer(prompt) : null;
    // "progress?" while a job runs: said at once, without disturbing it
    const status = !resumingHeldTurn && !rewriteOnly && userTurn && userMsg && asksAfterJob(prompt) && pendingConversation(thread.messages)
      ? await this.agBot?.progressOf?.(thread.id).catch(() => null) ?? null
      : null;
    const watched = quick ?? status ?? (!resumingHeldTurn && !rewriteOnly && USER_SOURCES.has(source) && userMsg && this.routineFromChat ? await this.routineFromChat({ prompt, projectId: project.id, threadId: thread.id }).catch(() => null) : null);
    if (watched) {
      trace.qc = { status: 'verified', score: 100, checks: [], durationMs: Date.now() - startedAt };
      this._finishRun(thread.id, trace);
      const assistantMsg = this.store.appendMessage(thread.id, { role: 'assistant', content: watched });
      this.setMascotState({ mood: 'success', statusText: quick || status ? 'Answered' : 'Set up', activeTool: null });
      this.emit('orchestrator:event', { type: 'run_complete', threadId: thread.id, trace, assistantMsg });
      return { ok: true, threadId: thread.id, userMsg, assistantMsg, trace };
    }

    const leadRun =
      !resumingHeldTurn &&
      !rewriteOnly &&
      USER_SOURCES.has(source) &&
      !thread.team &&
      shouldStartLeadRun({
        isLead: isLeadTemplate(project.templateId, TEAM_LEAD_IDS),
        autonomous: this._isAutonomous(),
        prompt,
        source,
      });

    const collect = isLeadTemplate(project.templateId, TEAM_LEAD_IDS);

    const execute = (): Promise<RunPromptResult> => this._runTurn({ prompt: resumes ? resumeAfterRestart(prompt) : prompt, resuming: Boolean(resumes), thread, project, source, settings, trace, startedAt, userMsg, collect, rewriteOnly, steered, carryFiles, replaceMessageId, rewriteMode, resumingHeldTurn, requiredConversationId, team, teamFinal, note });

    if (leadRun) {
      this.leadThreads.add(thread.id);
      this.leadGoals.set(thread.id, prompt);
      // No canned "I'll work on it" reply: the chat shows the live progress line until the real answer lands.
      this.emit('orchestrator:event', { type: 'lead_ack', threadId: thread.id, trace });
      this.setMascotState({ mood: 'orchestrating', statusText: openingLine(prompt), activeTool: null });
      void execute().finally(() => this._releaseLead(thread.id));
      return { ok: true, pending: true, threadId: thread.id, userMsg, assistantMsg: null, trace };
    }

    return execute();
  }

  private async _runTurn({
    prompt,
    thread,
    project,
    source,
    settings,
    trace,
    startedAt,
    userMsg,
    collect,
    rewriteOnly,
    steered,
    resuming,
    carryFiles,
    replaceMessageId,
    rewriteMode,
    resumingHeldTurn,
    requiredConversationId,
    team,
    teamFinal,
    note,
  }: {
    prompt: string;
    thread: OrchestratorThread;
    project: OrchestratorProject;
    source: string;
    settings: Settings;
    trace: OrchestrationTrace;
    startedAt: number;
    userMsg: Message | null;
    collect: boolean;
    rewriteOnly: boolean;
    steered: SteeredRun;
    resuming: boolean;
    carryFiles?: FileAttachment[];
    replaceMessageId?: RunPromptOptions['replaceMessageId'];
    rewriteMode?: RunPromptOptions['rewriteMode'];
    resumingHeldTurn: boolean;
    requiredConversationId?: string;
    team?: RunPromptOptions['team'];
    teamFinal?: string;
    note: string;
  }): Promise<RunPromptResult> {
    let activeSkillName: string | null = null;
    try {
      const allowedServers = project.enabledServerIds?.length ? project.enabledServerIds : null;
      const openTools = (): HubTool[] => rewriteOnly ? [] : this.mcpHub.getAllTools(allowedServers).filter((t) => this._serverOpen(project, t.serverId));
      let availableTools = openTools();

      // 1. Sub-100ms Local Natural-Language Daily & Coding Router (never touches slow cloud!)
      const instantReply = resuming || resumingHeldTurn || rewriteOnly || source === 'collect' || source === 'team' ? null : await tryFastLocalCommand({
        prompt,
        store: this.store,
        mcpHub: this.mcpHub,
        execTool: (serverId: string, toolName: string, args: Record<string, unknown>) =>
          this._executeTracedTool({ serverId, toolName, args, trace, threadId: thread.id }),
      });

      const userTurn = USER_SOURCES.has(source) || source === 'remote';
      const memoryBefore = userTurn && !rewriteOnly ? await this._memoryText(project.name) : null;
      let finalReply = '';
      let botReply = '';
      let work = null as BotWork | null;
      let continuing = false;
      let currentText = '';
      let ag = trace.antigravity;
      let requests: ReturnType<typeof extractHandoffs>['requests'] = [];
      let teamPlan: TeamPlan | null = null;
      const emitStream = (partialText: string): void => {
        if (rewriteOnly || steered.suppressOutput) return;
        currentText = partialText;
        steered.text = plainReply([steered.prefix, thread.team ? teamVisible(partialText).replace(/<\/?[a-z]*$/i, '').trimEnd() : withoutTeam(withoutHandoffs(partialText))].filter(Boolean).join('\n\n'));
        if (steered.message) {
          steered.message.content = steered.text;
          this.store.scheduleSave();
        }
        this.emit('orchestrator:event', { type: 'stream', threadId: thread.id, text: steered.text, trace });
      };

      // Resolve `/skill-name [args]` or auto-match taught skills against the user's request
      const slashSkill = !resumingHeldTurn && !rewriteOnly && instantReply === null && prompt.trimStart().startsWith('/')
        ? parseSlashSkill(prompt, (await this.agBot?.skills?.list?.().catch(() => [])) || [])
        : null;
      const lastAssistantMsg = [...(thread.messages || [])].reverse().find((m) => m.role === 'assistant');
      const lastReplay = (lastAssistantMsg?.orchestration as OrchestrationTrace | null | undefined)?.skillReplay;
      const recentReplaySkill = !rewriteOnly && !slashSkill && USER_SOURCES.has(source)
        ? [...(thread.messages || [])]
            .reverse()
            .slice(0, 6)
            .map((m) => (m.orchestration as OrchestrationTrace | null | undefined)?.skillReplay?.skillName)
            .find((s): s is string => Boolean(s)) || null
        : null;

      let effectivePrompt = prompt;
      if (slashSkill) {
        const meta = (await this.agBot?.skills?.getMeta?.(slashSkill.skill.name).catch(() => null)) || null;
        const fullSkill = (await this.agBot?.skills?.get?.(slashSkill.skill.name).catch(() => null)) || null;
        const userPart = slashSkill.args || prompt;
        const { inferred, missing } = extractPromptParams(userPart, meta?.parameters || []);
        effectivePrompt = fullSkill
          ? buildSkillReplayPrompt({
              skillName: fullSkill.name,
              description: fullSkill.description,
              body: fullSkill.body,
              userPrompt: userPart,
              matchedBy: 'slash',
              meta,
              inferredParams: inferred,
              missingParams: missing,
            })
          : slashSkill.expandedPrompt;
        activeSkillName = slashSkill.skill.name;
        trace.skillReplay = {
          skillName: slashSkill.skill.name,
          ...(fullSkill ? { revision: skillRevision({ ...fullSkill, meta }) } : {}),
          matchedBy: 'slash',
          parameters: inferred,
          status: 'running',
        };
      } else if (!resumingHeldTurn && !rewriteOnly && instantReply === null && !prompt.trimStart().startsWith('/') && USER_SOURCES.has(source)) {
        const detailedSkills = (await this.agBot?.skills?.listDetailed?.().catch(() => [])) || [];
        const autoMatch = matchSkillForPrompt(prompt, detailedSkills);
        const skipBecauseJustFailed = Boolean(autoMatch && lastReplay?.offerFix && lastReplay.skillName === autoMatch.skill.name);
        if (autoMatch && !skipBecauseJustFailed) {
          effectivePrompt = buildSkillReplayPrompt({
            skillName: autoMatch.skill.name,
            description: autoMatch.skill.description,
            body: autoMatch.skill.body,
            userPrompt: prompt,
            matchedBy: 'auto',
            meta: autoMatch.skill.meta,
            inferredParams: autoMatch.inferredParams,
            missingParams: autoMatch.missingParams,
          });
          activeSkillName = autoMatch.skill.name;
          trace.skillReplay = {
            skillName: autoMatch.skill.name,
            revision: skillRevision(autoMatch.skill),
            matchedBy: 'auto',
            parameters: autoMatch.inferredParams,
            status: 'running',
          };
        }
      }

      // A reminder in words Nimbus could not read itself: the bot sets it with its tool, never by waiting
      if (!resumingHeldTurn && !rewriteOnly && !activeSkillName && USER_SOURCES.has(source) && asksForReminder(prompt)) effectivePrompt = `${prompt}\n\n${REMINDER_TOOL_NOTE}`;
      // "Show me": the bot points on screen (os_show_me) instead of listing steps
      if (!resumingHeldTurn && !rewriteOnly && !activeSkillName && USER_SOURCES.has(source) && asksToBeShown(prompt)) effectivePrompt = `${effectivePrompt}\n\n${SHOW_ME_TOOL_NOTE}`;
      // A report: the bot writes the sketch-style block for Nimbus to draw and share, never a website it deploys
      if (!resumingHeldTurn && !rewriteOnly && !activeSkillName && USER_SOURCES.has(source)) {
        const before = [...(thread.messages || [])].reverse().find((m) => m.role === 'assistant' && m.id !== userMsg?.id);
        if (wantsVisualReport(prompt, String(before?.content || ''))) effectivePrompt = `${effectivePrompt}\n\n${REPORT_TURN_NOTE}`;
      }
      if (this._linkedReport(trace.routineRunId, thread.id)?.reportId) {
        effectivePrompt += `\n\nThis routine updates a linked Nimbus report. Refresh the facts and return exactly one complete report block. ${REPORT_TURN_NOTE}`;
      }
      if (requiredConversationId) effectivePrompt += '\n\nContinue the held step. Verify the status of any earlier actions before trying them again.';
      const ownWords = splitQuote(prompt).text;
      // A lead may put a team on a job that is too big for one bot; while one works, it knows where it stands
      const mayOpenTeam = collect && userMsg !== null && !thread.team && !resumingHeldTurn && !rewriteOnly && !activeSkillName && !trace.routineRunId && instantReply === null &&
        (USER_SOURCES.has(source) || source === 'remote') && !prompt.trimStart().startsWith('/') && !isShortQuestion(ownWords) && !wantsOneBot(ownWords) && this.handoffs.targetsFor(project.id).length >= 2;
      const teamBusy = rewriteOnly || thread.team ? '' : this.teams.noteFor(thread.id);
      const big = mayOpenTeam && !teamBusy && looksBigJob(ownWords);
      const teamWork = teamBusy || (mayOpenTeam ? teamNote(this.handoffs.targetsFor(project.id), big, this.teams.pastWork(this.store.getState().projects.filter((p) => p.id !== project.id).map((p) => p.id))) : '');
      const corrected = !rewriteOnly && userTurn && thread.messages.some((m) => m.role === 'assistant') && isCorrection(prompt);
      const reactions = userTurn && !rewriteOnly && instantReply === null && !thread.team ? reactionNote(this.store.takeReactions(project.id)) : '';
      // The person behind the message: how they seem, how long it has been, and what the bot had just asked them
      const earlier = userTurn && !rewriteOnly && instantReply === null && !thread.team ? thread.messages.filter((m) => m.id !== userMsg?.id) : [];
      const answering = this.followThrough?.answering(thread.id, earlier.findLast((m) => m.role !== 'system'));
      const person = earlier.length ? [moodNote(ownWords, earlier), answering ? answerNote(answering) : pickUpNote(earlier, new Date())] : [];
      const leadNote = [teamWork, rewriteOnly ? '' : note, corrected ? CORRECTION_NOTE : '', reactions, ...person].filter(Boolean).join('\n');
      // Splitting a big job well is thinking work, even when the words ask for a build
      const route = team?.route ?? (teamFinal || big ? 'deep' as const : undefined);
      const handoffTargets = rewriteOnly || thread.team ? [] : this.handoffs.targetsFor(project.id);
      const keptNote = rewriteOnly ? '' : knowledgeNote(project);
      const bareFanout = !resumingHeldTurn && instantReply === null && !slashSkill && /^\/fanout\s*$/i.test(prompt.trim());
      const fanoutCmd = !resumingHeldTurn && instantReply === null && !slashSkill && !bareFanout ? parseFanoutCommand(prompt) : null;

      // A job the person typed for an app that is not connected (Gmail, Sheets, Slack…): say so with a
      // connect link. Hand-offs and routines run as they are; their own errors say what failed.
      const missing = !resumingHeldTurn && !rewriteOnly && instantReply === null && !bareFanout && !fanoutCmd && USER_SOURCES.has(source)
        ? await this._missingApp(project, effectivePrompt).catch(() => null)
        : null;
      // The connection may have come back just now
      availableTools = openTools();
      const appNote = missing ? waysRoundNote(missing, { ghCli: missing.service.id === 'github' && Boolean(ghCliToken()) }) : '';

      // Intelligence Layers 1 & 2 (Grok Bot single-stream compaction, topic-shift isolation & contextual recall)
      let recalledContext = '';
      if (!resumingHeldTurn && !rewriteOnly && instantReply === null && !bareFanout && !fanoutCmd && !trace.routineRunId) {
        const priorForCheck = (thread.messages || []).filter(
          (m) => m.id !== userMsg?.id && m.id !== steered.message?.id && m.handoff?.relay !== 'pending',
        );
        const agSession = typeof this.agBot?.getSession === 'function' ? this.agBot.getSession(thread.id) : null;
        const isHolding = Boolean(requiredConversationId || agSession?.pendingApproval || agSession?.pendingQuestion);
        const singleStream = settings.singleStreamMode !== false;

        const excludeCardIds: string[] = [];
        if (!isHolding && singleStream && USER_SOURCES.has(source)) {
          const shift = detectTopicShift(prompt, priorForCheck);
          if (shift.shifted) {
            const shifted = await this.compactThread(thread.id, 'topic-shift', {
              topicTitle: shift.suggestedTopic,
              beforeMessageId: userMsg?.id,
              resetBackingSession: true,
            }).catch(() => null);
            if (shifted?.card?.id) excludeCardIds.push(shifted.card.id);
          }
        }

        // Provider-agnostic token-cap auto-compaction for CLI & direct LLM loops (Antigravity also hooks rollover)
        if (!isHolding && settings.provider !== 'antigravity-pro') {
          const cap = Math.min(maxContextTokens(settings.antigravityMaxContextTokens), CLI_CONTEXT_TOKENS);
          const uncompacted = activeUncompactedSpan(
            (thread.messages || []).filter((m) => m.id !== userMsg?.id && m.id !== steered.message?.id),
          );
          if (uncompacted.length >= 6 && estimateMessagesTokens(uncompacted) >= cap) {
            const compacted = await this.compactThread(thread.id, 'context-full', {
              beforeMessageId: userMsg?.id,
              resetBackingSession: true,
            }).catch(() => null);
            if (compacted?.card?.id) excludeCardIds.push(compacted.card.id);
          }
        }

        // Intelligence Layer 2: fast (<10ms, $0) local topic recall + tiered MemoryBank recall & delta injection
        const recalled = await recallRelevantTopics(this.store.dataDir, project.id, effectivePrompt, { excludeIds: excludeCardIds }).catch(() => []);
        const topicsBlock = formatRecalledTopicsBlock(recalled);

        let essentialBlock = '';
        let searchableMemBlock = '';
        const bank = this._memoryBank();
        if (bank) {
          try {
            const allEntries = await bank.list(project.id);
            const currentCtx = buildMemoryContext(allEntries, bank.limit);
            const deliveredMap = this._deliveredMemoriesMap();
            const delta = buildMemoryContextUpdate(deliveredMap.get(thread.id) ?? null, currentCtx);
            if (delta) {
              essentialBlock = delta;
              deliveredMap.set(thread.id, currentCtx);
            }
            const memHits = await bank.search(project.id, effectivePrompt, { searchableOnly: true, limit: 4 });
            searchableMemBlock = formatRecalledMemoriesBlock(memHits);
          } catch {
            // Memory bank read failure never blocks a live turn
          }
        }
        // Asked about its teammates: what they really did, from their own chats
        const mates = userTurn && !thread.team ? this.handoffs.targetsFor(project.id) : [];
        const othersBlock = mates.length
          ? botsWork({
              prompt,
              selfId: project.id,
              bots: this.store.getState().projects.filter((p) => mates.includes(p.name)),
              threads: this.store.getState().threads,
              isWorking: (id) => id !== thread.id && this._runsMap().has(id),
              now: Date.now(),
            })
          : '';
        recalledContext = [essentialBlock, searchableMemBlock, topicsBlock, othersBlock].filter(Boolean).join('\n');
      }

      const continueWithSteers = (): boolean => {
        const hold = trace.antigravity;
        if (steered.stopped || hold?.pending || hold?.approval || hold?.question || hold?.signIn) return false;
        // If an earlier turn paused on an approval/question card with a follow-up parked in messageQueue,
        // absorb it now that the hold has cleared so the final reply includes the user's follow-up cleanly.
        let jobOriginal = prompt;
        if (!steered.pending.length && !rewriteOnly) {
          const parked = this.messageQueue.snapshot(thread.id).items.filter((i) => i.state === 'queued');
          if (parked.length) {
            for (const item of parked) {
              steered.pending.push({ text: item.text, at: item.createdAt, clientId: item.clientId, kind: classifySteer(item.text) });
              void this.messageQueue.markRunning(item.id).catch(() => {});
            }
            if (steered.draft === undefined) steered.draft = finalReply || steered.text || '';
            const prevUser = [...thread.messages]
              .reverse()
              .find((m) => m.role === 'user' && !m.aside && m.id !== userMsg?.id);
            if (prevUser && decisionFromText(prompt)) jobOriginal = prevUser.content;
          }
        }
        if (!steered.pending.length) return false;
        const notes = steered.pending.splice(0);
        effectivePrompt = buildSteerPrompt(notes, jobOriginal, steered.prefix, steered.draft);
        steered.suppressOutput = false;
        continuing = true;
        trace.antigravity = undefined;
        return true;
      };

      do {
      currentText = '';
      steered.interrupted = false;
      if (!continuing && instantReply !== null) {
        finalReply = instantReply;
      } else if (!continuing && bareFanout) {
        finalReply = `Try \`/fanout <topic>\` or \`/fanout task 1; task 2; task 3\` (up to 4 parallel read-only tracks).`;
      } else if (!continuing && fanoutCmd) {
        // Optional parallel read-only fan-out: runs up to MAX_FANOUT isolated read-only workers concurrently
        // and merges their findings while keeping Nimbus's human checkpoint before any outward write.
        this.setMascotState({
          mood: 'orchestrating',
          statusText: `Fanning out ${fanoutCmd.tasks.length} read-only tracks…`,
          activeAgent: AGENT_ROSTER[0],
        });
        const items: ChecklistItem[] = fanoutCmd.tasks.map((t) => ({ id: t.id, content: t.label, status: 'in_progress' }));
        trace.checklist = items;
        this.emit('orchestrator:event', { type: 'checklist', threadId: thread.id, trace });

        let cancelled = false;
        const cancelFns: Array<() => void> = [];
        this._registerCancel(thread.id, trace, () => {
          cancelled = true;
          for (const fn of cancelFns) {
            try { fn(); } catch { /* ignore */ }
          }
        });

        const activeIntegrations =
          settings.provider === 'antigravity-pro'
            ? (await discoverAntigravityCustomizations())
                .filter((i) => i.connected && !new Set(project.disabledIntegrationIds || []).has(i.id))
                .map((i) => (i.cli ? `${i.name} (${i.cli})` : i.name))
            : [];
        const mcpConfigPath = String(settings.provider || '').startsWith('cli-')
          ? await writeRuntimeMcpConfig(this.store.dataDir, this.store, this.mcpHub.getBuiltinMcpPath())
          : '';
        const readOnlyTools = availableTools.filter((t) => t.risk === 'safe');
        const hasLlmKey =
          settings.provider === 'ollama' ||
          (settings.provider !== 'local' && Boolean((settings.apiKeys as unknown as Record<string, string | undefined>)?.[settings.provider]));

        try {
          const summary = await runFanout({
            topic: fanoutCmd.topic,
            tasks: fanoutCmd.tasks,
            runWorker: async (task, workerPrompt) => {
              if (cancelled) throw new Error('Cancelled by user.');
              if (settings.provider === 'antigravity-pro') {
                const res = await this.agBot.runTurn({
                  threadKey: `fanout:${trace.runId}:${task.id}`,
                  prompt: workerPrompt,
                  botName: `${project.name || 'Nimbus'} (${task.label})`,
                  persona: settings.mascotPersona || '',
                  instructions: `${project.instructions || ''}\nRead-only fan-out worker: inspect and analyze only; do not write files or perform outward actions.`.trim(),
                  integrations: activeIntegrations,
                  scope: ['read-only research and inspection'],
                  routing: routingModeOf(settings.model),
                  title: `Fan-out · ${task.label}`,
                });
                return res.text;
              }
              if (String(settings.provider || '').startsWith('cli-')) {
                const res = await runNativeCliAgent({
                  engineId: settings.provider,
                  prompt: workerPrompt,
                  systemInstructions: `${project.instructions || ''}\nRead-only fan-out worker: inspect and analyze only; do not write files or run destructive commands.`.trim(),
                  safetyMode: 'strict',
                  sessionId: null,
                  mcpConfigPath,
                  model: settings.model || 'default',
                  registerCancel: (fn) => cancelFns.push(fn),
                });
                return res.text;
              }
              if (hasLlmKey) {
                return this._runAutonomousLlmLoop({
                  prompt: workerPrompt,
                  thread,
                  project,
                  settings,
                  availableTools: readOnlyTools,
                  trace,
                  onPartialText: () => {},
                });
              }
              throw new Error('Connect Antigravity Pro, a CLI engine, or an LLM provider in Settings to run /fanout.');
            },
            onWorkerDone: (res) => {
              const item = items.find((c) => c.id === res.id);
              if (item) item.status = res.status === 'done' ? 'completed' : 'cancelled';
              trace.checklist = [...items];
              this.emit('orchestrator:event', { type: 'checklist', threadId: thread.id, trace });
            },
          });
          finalReply = summary.markdown;
        } finally {
          this._clearProviderCancel(thread.id, trace);
        }
      } else if (String(settings.provider || '').startsWith('cli-')) {
        // Native Signed-In Streaming CLI Bot (Antigravity agy / Gemini / Grok / Claude Code)
        // Runs 100% INSIDE Nimbus with live streaming text, live MCP tool trace, and per-thread --resume!
        this.setMascotState({
          mood: 'orchestrating',
          statusText: 'Looking into it',
          activeAgent: AGENT_ROSTER[0],
        });

        const mcpConfigPath = rewriteOnly ? '' : await writeRuntimeMcpConfig(
          this.store.dataDir,
          this.store,
          this.mcpHub.getBuiltinMcpPath()
        );
        if (!rewriteOnly && settings.provider === 'cli-gemini') {
          await ensureGeminiCliMcpRegistered(this.mcpHub.getBuiltinMcpPath());
        } else if (!rewriteOnly && settings.provider === 'cli-grok') {
          await ensureGrokCliMcpRegistered(this.mcpHub.getBuiltinMcpPath(), this.store.dataDir);
        }

        const existingSessionId = thread.cliSessions?.[settings.provider] || null;
        const stepByToolId = new Map<string, TraceStep>();

        const prepNote = await this._prepNote(project, thread, availableTools);
        // The same Nimbus bot on every engine: its name, job, memory, teammates for hand-offs, the earlier
        // chat and Nimbus's reply style, sent the way Antigravity gets them (a full brief when the engine
        // starts a new session, then only what changed)
        const cliBotName = project.name || 'Nimbus';
        const cliPrior = (thread.messages || []).filter((message) => message.id !== userMsg?.id && message.id !== steered.message?.id && message.handoff?.relay !== 'pending');
        const cliConnected = this._connectedApps(project, []);
        const cliExtra = rewriteOnly ? '' : [this._accountsNote(project), connectNote(CONNECT_APPS.filter((a) => !cliConnected.has(a))), this._waitingAppsNote(), this._vaultNote(project)].filter(Boolean).join('\n');
        const cliPrep = [prepNote, cliExtra, keptNote, appNote, leadNote, recalledContext].filter(Boolean).join('\n');
        let cliPrompt = effectivePrompt;
        if (!rewriteOnly) {
          if (!existingSessionId) {
            const [memory, aboutMe, memoryRaw, aboutMeRaw] = await Promise.all([
              this.agBot.readMemory(cliBotName).catch(() => ''),
              this.agBot.readAboutMe().catch(() => ''),
              fs.readFile(this.agBot.memoryFile(cliBotName), 'utf8').catch(() => ''),
              fs.readFile(this.agBot.aboutMeFile, 'utf8').catch(() => ''),
            ]);
            const brief = (history: string, mem: string) =>
              buildOpeningMessage({
                preamble: buildPersonaPreamble({
                  engine: 'cli',
                  botName: cliBotName,
                  persona: settings.mascotPersona || '',
                  instructions: withOwnNames(project.instructions || '', renamedBots(this.store.getState().projects)),
                  integrations: this.store.getState().mcpServers.filter((m) => m.enabled).map((m) => m.name),
                  memoryFile: this.agBot.memoryFile(cliBotName),
                  memory: mem,
                  memoryHash: hashText(memoryRaw),
                  aboutMeFile: this.agBot.aboutMeFile,
                  aboutMe,
                  aboutMeHash: hashText(aboutMeRaw),
                  handoffTargets,
                  handoffRoles: thread.team ? {} : this.handoffs.rolesFor(project.id),
                  autonomous: isAutonomous(this.store.dataDir),
                }),
                historyContext: history,
                prompt: effectivePrompt,
                prep: cliPrep,
              });
            cliPrompt = brief(recentChat(cliPrior), memory);
            // Engines that take the message on the command line: Windows allows 32,767 characters there
            const onCommandLine = process.platform === 'win32' && !['cli-codex', 'cli-claude'].includes(settings.provider);
            if (onCommandLine && cliPrompt.length > 26000) cliPrompt = brief('', memory);
            if (onCommandLine && cliPrompt.length > 26000) cliPrompt = brief('', memory.slice(-2000));
          } else {
            cliPrompt = buildFollowUpMessage({ prompt: effectivePrompt, prep: cliPrep, missed: continuing ? undefined : missedChat(cliPrior, existingSessionId) });
          }
        }
        const cliChecklist = (items: ChecklistItem[]) => {
          if (!items.length) return;
          const next = items.map((item) => ({ ...item, content: plainProgressLabel(item.content, item.status !== 'completed') }));
          if (JSON.stringify(next) === JSON.stringify(trace.checklist || [])) return;
          trace.checklist = next;
          this.emit('orchestrator:event', { type: 'checklist', threadId: thread.id, trace });
          const line = milestoneLine(trace.checklist);
          if (line) this.setMascotState({ mood: 'orchestrating', statusText: line, activeTool: null });
        };
        const cliShown = (txt: string) => splitSignIn(splitConnectCards(splitNextSteps(stripChecklist(txt, trace.checklist || [])).text).text).text;
        // ChatGPT: Auto picks the model and how hard it thinks for each message, like Antigravity's routing
        const chatgptRoute = settings.provider === 'cli-codex' ? routeChatgpt({ prompt: effectivePrompt, setting: settings.model, team: handoffTargets.length > 0, route }) : null;
        if (chatgptRoute) console.log('[nimbus] chatgpt route', chatgptRoute.route, chatgptRoute.model, chatgptRoute.effort, chatgptRoute.reason);
        const cliRun = (cliIn: string, cliSession: string | null | undefined) => runNativeCliAgent({
          engineId: settings.provider,
          prompt: cliIn,
          // The job, memory and prep are in the brief; a rewrite keeps the short rules
          systemInstructions: rewriteOnly ? project.instructions || '' : '',
          prepNote: rewriteOnly ? prepNote : '',
          safetyMode: settings.safetyMode || 'smart',
          sessionId: cliSession || undefined,
          mcpConfigPath,
          model: chatgptRoute?.model ?? (settings.model || 'default'),
          ...(chatgptRoute ? { effort: chatgptRoute.effort } : {}),
          route,
          onPartialText: (txt: string) => {
            cliChecklist(foldChecklist([txt]));
            const { text: answerSoFar, update } = splitUpdates(txt);
            const shown = cliShown(answerSoFar);
            emitStream(shown || update);
            if (!shown) {
              if (update) this.setMascotState({ mood: 'speaking', lastReplyPreview: update.slice(-140) });
              return;
            }
            this.setMascotState({
              mood: 'speaking',
              statusText: 'Writing reply…',
              lastReplyPreview: shown.slice(-140),
            });
          },
          onChecklist: (items) => {
            // ChatGPT's own to-do list: the first open one is in progress
            const firstOpen = items.findIndex((t) => !t.done);
            cliChecklist(items.map((t, i) => ({ id: `todo-${i + 1}`, content: t.content, status: t.done ? 'completed' : i === firstOpen ? 'in_progress' : 'pending' })));
          },
          onToolStart: (tool: CliToolStart) => {
            const agent = assignAgentForTool('nimbus-os-control', tool.name);
            if (!trace.agentsUsed.includes(agent.id)) trace.agentsUsed.push(agent.id);
            const label = describeToolStep(tool.name, tool.args || {}, true);
            const step: TraceStep = {
              id: tool.id || `step_${crypto.randomBytes(3).toString('hex')}`,
              agentId: agent.id,
              agentName: agent.name,
              agentEmoji: '',
              agentColor: agent.color,
              serverId: settings.provider,
              toolName: tool.name,
              label,
              risk: classifyToolRisk(tool.name),
              args: tool.args || {},
              status: 'running',
              durationMs: 0,
              outputPreview: '',
              _startedAt: Date.now(),
            };
            stepByToolId.set(step.id, step);
            trace.steps.push(step);
            this.emit('orchestrator:event', { type: 'step_start', threadId: thread.id, trace, step });
            this.setMascotState({
              mood: 'orchestrating',
              statusText: label,
              activeAgent: agent,
              activeTool: tool.name,
            });
          },
          onToolEnd: (res: CliToolEnd) => {
            const step =
              (res.id && stepByToolId.get(res.id)) ||
              trace.steps.slice().reverse().find((s) => s.status === 'running');
            if (step) {
              step.status = res.status || 'done';
              step.label = step.status === 'error' ? 'Could not finish this step' : describeToolStep(step.toolName, step.args, false);
              step.durationMs = step._startedAt ? Date.now() - step._startedAt : 0;
              step.outputPreview = String(res.output || '').slice(0, 2000);
              delete step._startedAt;
              if (step.status === 'done') this.recorder.record({ toolName: step.toolName, label: step.label, args: step.args, risk: step.risk });
              this.emit('orchestrator:event', { type: 'step_complete', threadId: thread.id, trace, step });
              this._interruptForSteer(thread.id);
            }
          },
          registerCancel: (fn: () => void) => {
            this._registerCancel(thread.id, trace, fn);
          },
        });
        // A failure is said the way an Antigravity bot says it, and a busy service or dropped line gets one more try
        const cliFailed = (err: unknown) => {
          const failure = cliFailure(settings.provider, (err as Error | undefined)?.message || err);
          return { failure, error: new BotError(failure.kind, failure.text, (err as Error | undefined)?.message || String(err)) };
        };
        let cliRes: Awaited<ReturnType<typeof runNativeCliAgent>>;
        try {
          cliRes = await cliRun(cliPrompt, existingSessionId);
        } catch (err) {
          const { failure, error } = cliFailed(err);
          if (!failure.retry || steered.stopped) throw error;
          this.setMascotState({ mood: 'orchestrating', statusText: 'Trying again', activeTool: null });
          await new Promise((resolve) => setTimeout(resolve, 3000));
          try {
            cliRes = await cliRun(cliPrompt, existingSessionId);
          } catch (again) {
            throw cliFailed(again).error;
          }
        }

        this._clearProviderCancel(thread.id, trace);
        if (cliRes.sessionId) {
          thread.cliSessions = { ...(thread.cliSessions || {}), [settings.provider]: cliRes.sessionId };
          this.store.scheduleSave();
        }
        if (rewriteOnly) {
          finalReply = cliRes.text;
        } else {
          // The same clean-up as an Antigravity reply: progress lists, next steps and sign-in cards
          // are not part of the answer, and "nothing to say" stays quiet
          const cleaned = (raw: string) => {
            const { text } = splitUpdates(raw);
            const folded = foldChecklist([text], trace.checklist || []);
            cliChecklist(folded.length ? folded : looseChecklist(text));
            const { text: withoutNext, next } = splitNextSteps(stripChecklist(text, trace.checklist || []));
            const { text: withoutConnect, apps } = splitConnectCards(withoutNext);
            if (apps.length) offeredApps = apps;
            const { text: answer, signIn } = splitSignIn(withoutConnect);
            return { answer, next, signIn };
          };
          let offeredApps: ConnectApp[] = [];
          let { answer, next, signIn } = cleaned(cliRes.text);
          // Only a step list or nothing came back: ask once for the answer, as an Antigravity bot does
          if (!answer && !cliRes.cancelled && !steered.stopped) {
            const asked = await cliRun(NO_ANSWER_NUDGE, cliRes.sessionId || existingSessionId).catch(() => null);
            if (asked && !asked.cancelled) {
              ({ answer, next, signIn } = cleaned(asked.text));
              if (asked.sessionId) cliRes = { ...cliRes, sessionId: asked.sessionId };
            }
          }
          // Files it says it wrote are looked for on disk and sends are read back, as for an Antigravity bot
          if (answer && !cliRes.cancelled && !isSilentReply(answer)) {
            answer = await this.agBot.checkEngineReply(thread.id, answer, trace.steps, startedAt).catch(() => answer);
          }
          const silent = isSilentReply(answer) && !cliRes.cancelled;
          finalReply = silent
            ? 'Checked: nothing needs your attention.'
            : answer || (cliRes.cancelled ? 'Stopped.' : 'No answer came back. Please try again.');
          trace.antigravity = {
            // The engine's session, so the chat can tell what this bot has not seen yet
            conversationId: cliRes.sessionId || '',
            tokens: { input: 0, output: 0, cacheRead: 0 },
            pending: false,
            approval: null,
            silent,
            cancelled: cliRes.cancelled,
            ...(next.length && !silent ? { next } : {}),
            ...(signIn && !silent ? { signIn } : {}),
          } as AntigravityTraceInfo;
          const cliOffer = silent || cliRes.cancelled ? [] : connectOffer({ prompt, offered: offeredApps, connected: cliConnected, steps: trace.steps.map((st) => ({ toolName: st.toolName, args: st.args, failed: st.status === 'error' || st.status === 'denied' })) });
          if (cliOffer.length) trace.antigravity.connect = cliOffer;
          // "Sign in below": the same sign-in card and pause as an Antigravity bot
          if (signIn && !silent) this._startSignInPause(thread.id, signIn.site);
          if (!silent && !cliRes.cancelled && finalReply) void this.agBot._logWork(cliBotName, prompt, finalReply).catch(() => {});
        }
      } else if (settings.provider === 'antigravity-pro') {
        this.setMascotState({
          mood: 'orchestrating',
          statusText: 'Looking into it',
          activeAgent: AGENT_ROSTER[0],
        });
        const allCustomizations = rewriteOnly ? [] : await discoverAntigravityCustomizations();
        const disabledIds = new Set(project.disabledIntegrationIds || []);
        const activeIntegrations = allCustomizations
          .filter((i) => i.connected && !disabledIds.has(i.id))
          .map((i) => (i.cli ? `${i.name} (${i.cli})` : i.name));

        const priorMessages = (thread.messages || []).filter((message) => message.id !== userMsg?.id && message.id !== steered.message?.id && message.handoff?.relay !== 'pending');
        const historyContext = recentChat(priorMessages);
        const userWaiting = !rewriteOnly && !trace.routineRunId && (USER_SOURCES.has(source) || source === 'remote');

        // Google apps this bot can use now: Nimbus's own Google accounts, and Antigravity's signed-in plugins
        const agyReady = rewriteOnly ? [] : await this.agBot.pluginAuth().then((auth) => (auth ? pluginSummary(auth).ready : []), () => []);
        const agyConnected = this._connectedApps(project, agyReady);
        /** The turn of the engine each step belongs to. */
        const turnOf = new WeakMap<TraceStep, number>();
        const agyRes = await this.agBot.runTurn({
          threadKey: thread.id,
          routineRunId: trace.routineRunId,
          requiredConversationId,
          prompt: effectivePrompt,
          botName: project.name || 'Nimbus',
          persona: settings.mascotPersona || '',
          // Template text names bots by the template's names; the user's names are used instead
          instructions: withOwnNames(project.instructions || '', renamedBots(this.store.getState().projects)),
          integrations: activeIntegrations,
          accountsNote: rewriteOnly ? '' : [this._accountsNote(project), connectNote(CONNECT_APPS.filter((a) => !agyConnected.has(a))), this._waitingAppsNote(), this._vaultNote(project), keptNote, appNote, leadNote].filter(Boolean).join('\n'),
          scope: project.scope?.length ? project.scope : null,
          handoffTargets,
          route,
          notModel: team?.notModel,
          handoffRoles: rewriteOnly || thread.team ? {} : this.handoffs.rolesFor(project.id),
          recalledContext: rewriteOnly ? '' : recalledContext,
          onBeforeRollover: rewriteOnly
            ? undefined
            : async ({ handoverFile }) => {
                const res = await this.compactThread(thread.id, 'context-full', {
                  beforeMessageId: userMsg?.id,
                  existingHandoverPath: handoverFile,
                  resetBackingSession: false,
                }).catch(() => null);
                return res?.checkpointSummary || null;
              },
          historyContext,
          missedIn: rewriteOnly || continuing ? undefined : (id) => missedChat(priorMessages, id),
          userWaiting,
          // Waiting for helpers or a team is not an open end
          finishOpen: () => this._isAutonomous() && !thread.team && !this.closing && !this.handoffs.outstanding(thread.id).length && !this.teams.running().some((t) => t.originThreadId === thread.id),
          routing: routingModeOf(settings.model),
          title: thread.title || project.name || 'Nimbus',
          onText: (txt, update) => {
            emitStream(txt);
            if (update) {
              this.setMascotState({ mood: 'speaking', lastReplyPreview: txt.slice(-140) }); // the status keeps saying what it is on
              return;
            }
            this.setMascotState({
              mood: 'speaking',
              statusText: 'Writing reply…',
              lastReplyPreview: txt.slice(-140),
            });
          },
          onToolCall: (tc) => {
            // Mark the steps of earlier turns done as soon as Antigravity advances. Calls of one turn run together
            for (const prev of trace.steps) {
              if (prev.status === 'running' && turnOf.get(prev) !== tc.step) {
                prev.status = 'done';
                prev.label = describeToolStep(prev.toolName, prev.args, false);
                prev.durationMs = prev._startedAt ? Date.now() - prev._startedAt : prev.durationMs;
                delete prev._startedAt;
                this.emit('orchestrator:event', { type: 'step_complete', threadId: thread.id, trace, step: prev });
              }
            }
            const agent = assignAgentForTool('antigravity-pro', tc.name);
            if (!trace.agentsUsed.includes(agent.id)) trace.agentsUsed.push(agent.id);
            const label = describeToolStep(tc.name, tc.args || {}, true);
            const step: TraceStep = {
              id: tc.id || `ag_${crypto.randomBytes(3).toString('hex')}`,
              agentId: agent.id,
              agentName: agent.name,
              agentEmoji: '',
              agentColor: agent.color,
              serverId: 'antigravity-pro',
              toolName: tc.name,
              label,
              risk: classifyToolRisk(tc.name),
              args: tc.args || {},
              status: 'running',
              durationMs: 0,
              outputPreview: '',
              _startedAt: Date.now(),
            };
            turnOf.set(step, tc.step);
            trace.steps.push(step);
            this.emit('orchestrator:event', { type: 'step_start', threadId: thread.id, trace, step });
            const activeChecklistLine = trace.checklist?.length ? milestoneLine(trace.checklist) : '';
            this.setMascotState({
              mood: 'orchestrating',
              statusText: activeChecklistLine || label,
              activeAgent: agent,
              activeTool: tc.name,
            });
          },
          onToolResult: (tr) => {
            const own = trace.steps.findLast((s) => s.id === tr.callId && turnOf.has(s));
            // Only the end of a background command comes after its step was closed
            const running = own ?? (tr.callId ? undefined : trace.steps.find((s) => s.status === 'running'));
            if (!running) return;
            if (tr.status === 'running') {
              running.outputPreview = String(tr.output || '').slice(0, 1200);
              return;
            }
            running.status = tr.status === 'error' ? 'error' : 'done';
            running.label = tr.status === 'error' ? 'Could not finish this step' : describeToolStep(running.toolName, running.args, false);
            running.durationMs = running._startedAt ? Date.now() - running._startedAt : running.durationMs;
            running.outputPreview = String(tr.error || tr.output || '').slice(0, 1200);
            delete running._startedAt;
            if (running.status === 'done') this.recorder.record({ toolName: running.toolName, label: running.label, args: running.args, risk: running.risk });
            this.emit('orchestrator:event', { type: 'step_complete', threadId: thread.id, trace, step: running });
            this._interruptForSteer(thread.id);
          },
          onChecklist: (items) => {
            trace.checklist = items.map((item) => ({ ...item, content: plainProgressLabel(item.content, item.status !== 'completed') }));
            this.emit('orchestrator:event', { type: 'checklist', threadId: thread.id, trace });
            const line = milestoneLine(trace.checklist);
            if (line) {
              this.setMascotState({ mood: 'orchestrating', statusText: line, activeTool: null });
            }
          },
          registerCancel: (fn: () => void) => {
            this._registerCancel(thread.id, trace, fn);
          },
        });
        this._clearProviderCancel(thread.id, trace);
        for (const s of trace.steps) {
          if (s.status === 'running') {
            s.status = 'done';
            s.label = describeToolStep(s.toolName, s.args, false);
            s.durationMs = s._startedAt ? Date.now() - s._startedAt : s.durationMs;
            delete s._startedAt;
          }
        }
        if (agyRes.checklist.length) trace.checklist = agyRes.checklist.map((item) => ({ ...item, content: plainProgressLabel(item.content, item.status !== 'completed') }));
        work = agyRes.work ?? null;
        const agyCards = splitConnectCards(agyRes.text);
        finalReply = agyRes.silent ? 'Checked: nothing needs your attention.' : agyCards.text;
        const agyOffer = agyRes.silent || agyRes.cancelled || rewriteOnly ? [] : connectOffer({ prompt, offered: agyCards.apps, connected: agyConnected, steps: trace.steps.map((st) => ({ toolName: st.toolName, args: st.args, failed: st.status === 'error' || st.status === 'denied' })) });
        trace.antigravity = {
          conversationId: agyRes.conversationId,
          reused: agyRes.reused,
          model: agyRes.model,
          tokens: agyRes.tokens,
          pending: agyRes.pending,
          ...(agyRes.now ? { now: agyRes.now } : {}),
          question: Boolean(agyRes.question),
          approval: agyRes.approval || null,
          silent: Boolean(agyRes.silent),
          cancelled: agyRes.cancelled,
          failed: agyRes.failed,
          routing: agyRes.routing || null,
          ...(agyRes.next?.length && !agyRes.silent ? { next: agyRes.next } : {}),
          ...(agyRes.sources?.length && !agyRes.silent ? { sources: agyRes.sources } : {}),
          ...(agyRes.signIn && !agyRes.silent ? { signIn: agyRes.signIn } : {}),
          ...(agyRes.plugins?.length && !agyRes.silent ? { plugins: agyRes.plugins } : {}),
          ...(agyOffer.length ? { connect: agyOffer } : {}),
        };
        if (agyRes.signIn && !agyRes.silent) this._startSignInPause(thread.id, agyRes.signIn.site);
      } else {
        const hasLlmKey =
          settings.provider === 'ollama' ||
          (settings.provider !== 'local' && Boolean((settings.apiKeys as unknown as Record<string, string | undefined>)?.[settings.provider]));

        if (hasLlmKey) {
          const prepNote = [await this._prepNote(project, thread, availableTools), keptNote, appNote, leadNote, recalledContext].filter(Boolean).join('\n');
          finalReply = await this._runAutonomousLlmLoop({
            prompt: effectivePrompt,
            thread,
            project,
            settings,
            availableTools,
            trace,
            prepNote,
            onPartialText: emitStream,
          });
        } else {
          finalReply = this._buildLocalHelpMessage(availableTools);
        }
      }

      if (continueWithSteers()) continue;
      if (steered.interrupted && !steered.stopped) finalReply = currentText;
      if (missing && !trace.antigravity?.approval) finalReply = withConnectLink(finalReply, missing);
      // What the bot wrote, before any clean-up: its file tags and paths are read from here
      botReply = work?.reply || finalReply;
      // Quality Guardian verification pass
      this._runQualityGuardian(trace, startedAt);

      // Hand-off blocks are for Nimbus, not the user: post the reply without them, then start them
      if (thread.team) {
        requests = [];
        finalReply = teamVisible(finalReply) || 'Done.';
      } else {
        const parsedTeam = rewriteOnly ? { text: finalReply, plan: null } : extractTeam(finalReply);
        const parsedHandoffs = rewriteOnly ? { text: finalReply, requests: [] } : extractHandoffs(parsedTeam.text);
        teamPlan = teamFinal ? null : parsedTeam.plan;
        requests = teamFinal ? [] : parsedHandoffs.requests;
        finalReply = parsedHandoffs.text || (teamPlan ? 'I\'m putting a team on this.' : requests.length ? 'Passing this on.' : finalReply);
      }
      ag = trace.antigravity;
      // One quiet jargon rewrite if the drafted reply uses technical words the user didn't use first.
      if (!trace.routineRunId && !rewriteOnly && !thread.team && !ag?.approval && !ag?.question && !ag?.silent && finalReply) {
        // Words the user has used anywhere in this chat are theirs too ("repo" in a coding chat is fine)
        const earlier = (thread.messages || []).filter((m) => m.role === 'user').slice(-20).map((m) => String(m.content || ''));
        const jargon = findDisallowedJargon(finalReply, [...earlier, prompt, ...(steered.message?.steers || []).map((note) => note.text)].join('\n'));
        if (jargon.length > 0) {
          const rewritten = await this._rewriteJargonOnce({
            reply: finalReply,
            jargon,
            project,
            thread,
            settings,
          });
          if (rewritten) finalReply = rewritten;
        }
      }
      // Report blocks become stored pages with an "Open report" link
      if (!this._linkedReport(trace.routineRunId, thread.id)?.reportId) {
        finalReply = this._publishReports(finalReply, project.id, thread.id);
      }
      if (!ag?.approval) {
        finalReply = plainReply(finalReply);
      }
      if (!continueWithSteers()) break;
      } while (true);
      const files = rewriteOnly ? [] : this._outputFiles({
        // A reply asking for an OK quotes what it wants to run; the paths in that are not results
        reply: ag?.approval ? '' : [botReply, finalReply].join('\n'), prompt, sinceMs: startedAt, conversationId: ag?.conversationId,
        calls: [...trace.steps.filter((s) => s.status === 'done').map((s) => ({ name: s.toolName, args: s.args })), ...(work?.calls ?? [])],
        results: [...trace.screenshots.map((s) => s.filePath), ...trace.steps.filter((s) => s.status === 'done').map((s) => s.outputPreview), ...(work?.results ?? [])],
      });
      for (const file of carryFiles ?? []) if (!files.some((x) => x.path === file.path)) files.push(file);
      // Only what the bot really wrote with the memory tool, and only if it is in the file now
      if (memoryBefore !== null && trace.steps.some((s) => s.status === 'done' && `${s.toolName} ${JSON.stringify(s.args)}`.includes('os_memory_write'))) {
        const learned = newLessons(memoryBefore, await this._memoryText(project.name));
        if (learned.length) trace.learned = learned;
      }
      steered.accepting = false;
      finalReply = [steered.prefix, finalReply].filter(Boolean).join('\n\n');
      if (steered.stopped) trace.cancelled = true;
      const linkedReport = this._linkedReport(trace.routineRunId, thread.id);
      if (linkedReport?.reportId) {
        finalReply = this._refreshRoutineReport(linkedReport, finalReply, thread.projectId, trace,
          Boolean(trace.cancelled || ag?.cancelled || ag?.pending || ag?.approval || ag?.question || ag?.signIn || ag?.silent || ag?.failed || trace.qc.status === 'error'),
          requests.length > 0);
      }
      const replaced =
        rewriteOnly && replaceMessageId && typeof this.store.replaceMessageContent === 'function'
          ? this.store.replaceMessageContent(thread.id, replaceMessageId, finalReply, rewriteMode)
          : null;
      if (steered.message) {
        steered.message.content = finalReply;
        steered.message.orchestration = trace;
        if (files.length) steered.message.attachments = files;
        this.store.scheduleSave();
      }
      const assistantMsg =
        replaced || steered.message ||
        this.store.appendMessage(thread.id, {
          role: 'assistant',
          content: finalReply,
          orchestration: trace,
          ...(files.length ? { attachments: files } : {}),
        });
      if (teamFinal && assistantMsg) {
        assistantMsg.team = { id: teamFinal, event: 'final', threadId: this.teams.get(teamFinal)?.threadId };
        this.store.scheduleSave();
      }
      // Notify OpenBot-style async Background Memory Reviewer (20-turn interval & 15-min idle timer)
      if (!rewriteOnly && !trace.routineRunId && !trace.cancelled && !ag?.pending && !ag?.approval && !ag?.question && userTurn) {
        this._memoryReviewer()?.onTurnEnded(project.id, thread.id);
        if (!thread.team) {
          this.followThrough?.said({
            reply: finalReply,
            projectId: project.id,
            threadId: thread.id,
            planned: trace.steps.some((s) => /os_reminder_set|os_follow_up/.test(`${s.toolName} ${JSON.stringify(s.args ?? '')}`)),
          });
          void this._careForMemory(project.id, thread.id, splitQuote(prompt).text);
        }
      }
      if (activeSkillName && trace.skillReplay) {
        const hadStepError = trace.steps.some((s) => s.status === 'error');
        const replyFailed = /\b(could not find|state mismatch|did not match|mismatch|stopped here|unable to find)\b/i.test(finalReply);
        const isPendingHold = Boolean(ag?.pending || ag?.approval || ag?.question || ag?.signIn);
        if (!isPendingHold) {
          const failed = hadStepError || replyFailed || trace.qc.status === 'error' || Boolean(ag?.failed);
          const status = trace.cancelled || ag?.cancelled ? 'stopped' : failed ? 'failed' : 'succeeded';
          const failedStep = trace.steps.find((s) => s.status === 'error')?.label || (failed ? finalReply.slice(0, 140) : undefined);
          let screenshotPath: string | null = trace.screenshots.at(-1)?.filePath || null;
          if (!screenshotPath) {
            const shotStep = [...trace.steps].reverse().find((s) => s.toolName === 'os_screenshot' || s.toolName.endsWith('_os_screenshot'));
            if (shotStep?.outputPreview) {
              try {
                const parsed = JSON.parse(shotStep.outputPreview) as { filePath?: string };
                if (typeof parsed.filePath === 'string') screenshotPath = parsed.filePath;
              } catch { /* ignore */ }
            }
          }
          await this.agBot?.skills?.logRun?.(activeSkillName, {
            threadId: thread.id,
            startedAt: trace.startedAt,
            finishedAt: new Date().toISOString(),
            status,
            failedStep: failedStep || null,
            error: failed ? (failedStep || 'Replay did not finish cleanly') : null,
            screenshotPath,
          })?.catch(() => {});
          trace.skillReplay = {
            ...trace.skillReplay,
            status,
            directResult: Boolean(finalReply.trim() && (ag || trace.steps.some((step) => step.status === 'done')) &&
              !ag?.silent && !requests.length && !trace.steps.some((step) => step.status === 'denied')),
            ...(failedStep ? { failedStep } : {}),
            ...(failed ? { offerFix: true } : {}),
          };
          const suggestion = assistantMsg && suggestRoutine(this.store.getState(), project.id, assistantMsg);
          if (assistantMsg && suggestion) assistantMsg.routineSuggestion = suggestion;
          this.store.scheduleSave();
        }
      } else if (
        recentReplaySkill &&
        !rewriteOnly &&
        !ag?.pending &&
        !ag?.approval &&
        !ag?.question &&
        trace.qc.status !== 'error' &&
        lastReplay?.offerFix &&
        lastReplay.skillName === recentReplaySkill
      ) {
        trace.skillFixCandidate = {
          skillName: recentReplaySkill,
          reason: 'You adjusted how this task ran.',
        };
        this.store.scheduleSave();
      }

      if (assistantMsg && !trace.cancelled) requests = this._openTeam({ plan: teamPlan, requests, request: prompt, thread, projectId: project.id, may: mayOpenTeam, big: mayOpenTeam && big });
      if (requests.length && assistantMsg) this.handoffs.fromReply({ threadId: thread.id, projectId: project.id, requests, messageId: assistantMsg.id, collect, goal: this.leadGoals.get(thread.id) || (source === 'collect' ? '' : prompt) });
      const result: RunPromptResult = { ok: true, threadId: thread.id, userMsg, assistantMsg, trace, ...(trace.antigravity?.pending ? { pending: true } : {}), raw: botReply };
      // A user's answer can leave the worker running, waiting for another answer, or finished.
      if (thread.team && source !== 'team') this.teams.landed(thread.id, { outcome: handoffOutcome(result), raw: botReply });
      if (!rewriteOnly && source !== 'handoff' && !thread.team) this.handoffs.landed(thread.id, this._outcome(thread.id, handoffOutcome(result)));
      await this._saveRoutineOutcome(result);
      this._finishRun(thread.id, trace);

      const shortPreview = finalReply.replace(/[#`*]/g, '').split('\n').find((l) => l.trim()) || 'Done';
      // Say what is really true: a turn still running, or held for the user, is not "Done"
      const left = trace.antigravity;
      this.setMascotState({
        mood: trace.qc.status === 'warn' ? 'speaking' : 'success',
        statusText: left?.approval ? 'Needs your OK' : left?.question ? 'Needs your answer' : left?.pending ? 'Still working in the background' : 'Done',
        activeAgent: AGENT_ROSTER[4],
        activeTool: null,
        lastReplyPreview: shortPreview.slice(0, 140),
      });

      setTimeout(() => {
        if (this._runsMap().size === 0) {
          this.setMascotState({
            mood: 'idle',
            statusText: 'Ready on your desktop',
            activeAgent: AGENT_ROSTER[0],
          });
        }
      }, 4500);

      this.emit('orchestrator:event', { type: 'run_complete', threadId: thread.id, trace, assistantMsg });
      // pending: the bot keeps working and its reply lands later (as a proactive message)
      return result;
    } catch (err) {
      if (steered.stopped) trace.cancelled = true;
      // Nimbus is closing: the job goes on when it opens again, so this is not a failure to show
      if (this.closing && !trace.cancelled) {
        this.runLedger?.keep(thread.id);
        return { ok: false, error: 'Nimbus is closing.', threadId: thread.id, userMsg, assistantMsg: steered.message, trace };
      }
      const errorMessage = (err as Error | undefined)?.message || String(err);
      trace.qc = {
        status: 'error',
        score: 0,
        checks: [{ label: 'Execution failed', ok: false, detail: errorMessage }],
        durationMs: Date.now() - startedAt,
      };
      // Antigravity Bot errors are already written for the user (quota, signed out, not running, ...)
      const content = plainReply(
        err instanceof BotError
          ? err.message
          : plainFailureMessage(errorMessage),
      );
      if (steered.message) {
        steered.message.content = content;
        steered.message.orchestration = trace;
        this.store.scheduleSave();
      }
      const assistantMsg = steered.message || this.store.appendMessage(thread.id, {
        role: 'assistant',
        content,
        orchestration: trace,
      });
      const result: RunPromptResult = {
        ok: false, error: errorMessage, outcomeUnknown: err instanceof BotError && err.kind === 'dispatch_unknown',
        threadId: thread.id, userMsg, assistantMsg, trace,
      };
      await this._saveRoutineOutcome(result).catch((saveErr) => console.error('[orchestrator] routine outcome not saved:', saveErr));
      this._finishRun(thread.id, trace);
      // A team job that waited for the user and then broke down: the team hears of it and tries again
      if (thread.team && source !== 'team') this.teams.landed(thread.id, { outcome: handoffOutcome(result), raw: '' });
      if (!rewriteOnly && source !== 'handoff' && !thread.team) this.handoffs.landed(thread.id, handoffOutcome(result));
      this.setMascotState({
        mood: 'error',
        statusText: 'Could not finish',
        lastReplyPreview: content.slice(0, 120),
      });
      this.emit('orchestrator:event', { type: 'run_error', threadId: thread.id, trace, assistantMsg, error: errorMessage });
      if (activeSkillName && trace.skillReplay) {
        trace.skillReplay = {
          ...trace.skillReplay,
          status: 'failed',
          failedStep: errorMessage.slice(0, 140),
          offerFix: true,
        };
        await this.agBot?.skills?.logRun?.(activeSkillName, {
          threadId: thread.id,
          startedAt: trace.startedAt,
          finishedAt: new Date().toISOString(),
          status: 'failed',
          failedStep: errorMessage.slice(0, 140),
          error: errorMessage,
          screenshotPath: null,
        })?.catch(() => {});
        this.store.scheduleSave();
      }
      return result;
    }
  }

  /** Files from work that finished after its turn: the ones made since the thread last heard from it. */
  private _landedFiles(event: Pick<WorkLandedEvent, 'text' | 'conversationId' | 'approval' | 'work'>, since: Message | undefined, prompt = ''): FileAttachment[] {
    const { text, conversationId, approval, work } = event;
    return this._outputFiles({
      reply: approval ? '' : [work?.reply, text].join('\n'), prompt, calls: work?.calls, results: work?.results, conversationId,
      sinceMs: since ? Date.parse(since.createdAt) : Date.now(),
    });
  }

  /** The files a turn made for the user, to show under its reply. */
  private _outputFiles({ conversationId, ...work }: Omit<TurnWork, 'dataDir' | 'brainDir'> & { conversationId?: string | null }): FileAttachment[] {
    return collectOutputFiles({ ...work, dataDir: this.store.dataDir, brainDir: conversationId ? conversationDir(conversationId) : null });
  }

  private _isAutonomous(): boolean {
    try {
      return isAutonomous(this.store.dataDir);
    } catch {
      return false;
    }
  }

  private _releaseLead(threadId: string): void {
    this.leadThreads.delete(threadId);
    this.leadGoals.delete(threadId);
    this.emit('orchestrator:event', { type: 'lead_done', threadId });
  }

  /** The chat waits for something only the user may say: an OK or a sign-in. */
  private _held(threadId: string): boolean {
    if (this.agBot?.pendingApprovals?.().some((a) => a.threadKey === threadId)) return true;
    const ag = this._lastTrace(threadId)?.antigravity;
    return Boolean(ag?.approval || ag?.signIn);
  }

  private _lastTrace(threadId: string): OrchestrationTrace | null | undefined {
    return this.store.getState().threads.find((t) => t.id === threadId)?.messages.findLast((m) => m.role === 'assistant' && !m.aside && !m.handoff)?.orchestration as OrchestrationTrace | null | undefined;
  }

  /** A chat whose own bots are still at work, or whose answers are not passed on yet, is not finished. */
  private _outcome(threadId: string, outcome: HandoffRunResult): HandoffRunResult {
    const busy = this.handoffs.outstanding(threadId).length || this.answers.get(threadId)?.length;
    return outcome.kind === 'reply' && busy ? { kind: 'waiting', on: 'background', text: outcome.text } : outcome;
  }

  /**
   * Opens the group chat the lead asked for, or makes one out of hand-offs that split a big job. Returns
   * the hand-offs still to start: all of them when there is no group.
   */
  private _openTeam({ plan, requests, request, thread, projectId, may, big }: { plan: TeamPlan | null; requests: HandoffRequest[]; request: string; thread: OrchestratorThread; projectId: string; may: boolean; big: boolean }): HandoffRequest[] {
    const split = new Set(requests.map((r) => r.to.toLowerCase())).size >= 2;
    const wanted = plan ?? (big && split
      ? { name: '', goal: '', say: '', pieces: requests.map((r) => ({ to: r.to, title: oneLine(r.task, 60), brief: r.task, after: [], check: '' })) }
      : null);
    if (!wanted || thread.team) return requests;
    // Only for something the user asked: passing on an answer never starts a new group by itself
    const opened = !may ? { ok: false as const, reason: 'not asked for by the user' } : this.handoffs.settings().enabled ? this.teams.open({ plan: wanted, request, leadId: projectId, originThreadId: thread.id }) : { ok: false as const, reason: 'hand-offs are switched off' };
    if (opened.ok) return [];
    console.log('[team] not opened:', opened.reason);
    // No group: the work is still handed on, one bot at a time
    return plan ? [...requests, ...plan.pieces.map((p) => ({ to: p.to, task: p.brief }))] : requests;
  }

  /** What a message in the chat a team was started from means for that team; null when it is an ordinary one. */
  private _teamCommand(threadId: string, prompt: string): string | null {
    const team = this.teams.fromOrigin(threadId);
    if (!team) return null;
    if (asksToStop(prompt)) {
      return this.teams.stop(team.id, { quiet: true });
    }
    if (asksForProgress(prompt)) return this.teams.progress(threadId);
    return this.teams.answer(threadId, prompt) ? 'Thanks, the team goes on with that.' : null;
  }

  /** Another bot answered: the bot that asked tells the user, now or as soon as its chat is free. */
  private _passOn(answer: HandoffAnswer): boolean {
    const threadId = answer.handoff.fromThreadId;
    // These words would be read as the answer to its own question or approval card
    if (this._held(threadId) || this._lastTrace(threadId)?.antigravity?.question) return false;
    this.answers.set(threadId, [...(this.answers.get(threadId) ?? []), answer]);
    this._passOnSoon(threadId);
    return true;
  }

  /** Answers that arrive together are told together; a moment's wait also lets the chat's last turn close. */
  private _passOnSoon(threadId: string): void {
    setTimeout(() => void this._passOnAnswers(threadId), 400).unref?.();
  }

  private async _passOnAnswers(threadId: string): Promise<void> {
    if (this._runsMap().has(threadId)) return; // _finishRun comes back here
    const answers = this.answers.get(threadId) ?? [];
    const thread = this.store.getState().threads.find((t) => t.id === threadId);
    this.answers.delete(threadId);
    if (!answers.length || !thread) return;
    const settle = (done: boolean): void => {
      for (const a of answers) {
        if (done) a.note.relay = 'done';
        else delete a.note.relay; // the answer itself is shown instead
      }
      this.store.scheduleSave();
      this.emit('orchestrator:event', { type: 'handoff_told', threadId });
    };
    if (this._held(threadId) || this._lastTrace(threadId)?.antigravity?.question) return settle(false);
    try {
      const res = await this.runPrompt({
        prompt: relayPrompt(answers, [...new Set(this.handoffs.outstanding(threadId))]),
        projectId: thread.projectId, threadId, source: 'collect',
        leadJobId: answers.find((a) => a.handoff.jobId)?.handoff.jobId ?? undefined,
        carryFiles: answers.flatMap((a) => a.files as FileAttachment[]),
      });
      settle(res.ok && !res.trace.cancelled && !res.trace.antigravity?.failed);
      // This bot was itself asked by another, which still waits
      if (!res.ok) this.handoffs.landed(threadId, this._outcome(threadId, { kind: 'failed', error: res.error }));
    } catch (err) {
      console.warn('[handoff] could not pass on an answer:', (err as Error).message);
      settle(false);
      this.handoffs.landed(threadId, this._outcome(threadId, { kind: 'reply', text: answers.map((a) => a.text).join('\n\n') }));
    }
  }

  /** A long job is still going: its message says what it is on now, in place, with no new message. */
  _onWorkProgress({ threadKey, conversationId, now, checklist }: WorkProgressEvent): void {
    const thread = this.store.getState().threads.find((t) => t.id === threadKey);
    const trace = thread?.messages.findLast((m) => (m.orchestration as OrchestrationTrace | null | undefined)?.antigravity?.conversationId === conversationId)?.orchestration as OrchestrationTrace | undefined;
    if (!trace?.antigravity?.pending) return;
    if (now) trace.antigravity.now = now;
    if (checklist.length) trace.checklist = checklist.map((item) => ({ ...item, content: plainProgressLabel(item.content, item.status !== 'completed') }));
    this.store.scheduleSave();
    this.emit('work:updated');
  }

  /**
   * Background work finished after the turn ended ("work landed"): post it into the thread
   * like a human colleague following up, and ask the host to notify the user.
   */
  _onWorkLanded({ threadKey, botName, text, tokens, conversationId, approval, question, signIn, failed, checklist, work }: WorkLandedEvent): void {
    const state = this.store.getState();
    const thread = state.threads.find((t) => t.id === threadKey);
    if (!thread || !text) return;
    // Use the saved conversation's origin, not whichever chat turn happens to be newest now.
    const originIndex = thread.messages.findLastIndex((message) => message.role === 'assistant' && (message.orchestration as OrchestrationTrace | null | undefined)?.antigravity?.conversationId === conversationId);
    const origin = thread.messages[originIndex];
    const originTrace = origin?.orchestration as OrchestrationTrace | null | undefined;
    const request = thread.messages.slice(0, originIndex < 0 ? undefined : originIndex).findLast((message) => message.role === 'user');
    const rewriteOnly = originTrace?.source === 'reply-rewrite' || isReplyRewritePrompt(request?.content || '');
    const waiting = Boolean(approval || question || signIn);
    if (signIn) this._startSignInPause(thread.id, signIn.site);
    const { text: unteamed, plan: teamPlan } = rewriteOnly || thread.team ? { text, plan: null } : extractTeam(text);
    const { text: shown, requests } = rewriteOnly ? { text, requests: [] } : thread.team ? { text: teamVisible(text), requests: [] } : extractHandoffs(unteamed);
    const raw = work?.reply || text;
    const rawContent = (rewriteOnly ? shown : this._publishReports(shown, thread.projectId, thread.id)) || (teamPlan ? 'I\'m putting a team on this.' : 'Passing this on.');
    const content = approval ? rawContent : plainReply(rawContent);
    const last = thread.messages[thread.messages.length - 1];
    if (last?.role === 'assistant' && last.content === content) {
      // Already shown: only settle it, so the chat stops showing "working" and a waiting lead hears back
      const ag = (last.orchestration as OrchestrationTrace | null | undefined)?.antigravity;
      if (ag?.pending && !waiting) { ag.pending = false; this.store.scheduleSave(); this.emit('work:updated'); }
      if (thread.team && !waiting) this.teams.landed(thread.id, { outcome: failed ? { kind: 'failed', error: shown } : { kind: 'reply', text: shown }, raw });
      if (!rewriteOnly && shown && !waiting) this.handoffs.landed(thread.id, this._outcome(thread.id, failed ? { kind: 'failed', error: shown } : { kind: 'reply', text: shown }));
      return;
    }
    const files = rewriteOnly ? [] : this._landedFiles({ text, conversationId, approval, work }, origin, request?.content);
    const assistantMsg = this.store.appendMessage(thread.id, {
      role: 'assistant',
      content,
      proactive: true,
      ...(files.length ? { attachments: files } : {}),
      orchestration: {
        runId: `landed_${crypto.randomBytes(3).toString('hex')}`,
        ...(originTrace?.leadJobId ? { leadJobId: originTrace.leadJobId } : {}),
        source: rewriteOnly ? 'reply-rewrite' : 'antigravity-bot',
        provider: 'antigravity-pro',
        startedAt: new Date().toISOString(),
        agentsUsed: ['nimbus-core'],
        steps: [],
        ...(checklist?.length ? { checklist: checklist.map((item) => ({ ...item, content: plainProgressLabel(item.content, item.status !== 'completed') })) } : {}),
        screenshots: [],
        qc: { status: failed ? 'error' : 'warn', score: 0, checks: [], durationMs: 0 },
        antigravity: { conversationId, tokens, pending: false, landed: true, approval: approval || null, question, signIn, failed },
      },
    });
    this.emit('orchestrator:event', { type: 'proactive_message', threadId: thread.id, assistantMsg });
    const lead = teamPlan && isLeadTemplate(state.projects.find((p) => p.id === thread.projectId)?.templateId, TEAM_LEAD_IDS);
    const handOn = !waiting && !failed && assistantMsg ? this._openTeam({ plan: lead ? teamPlan : null, requests, request: request?.content || shown, thread, projectId: thread.projectId, may: originTrace?.source !== 'collect', big: false }) : [];
    if (handOn.length && assistantMsg) this.handoffs.fromReply({ threadId: thread.id, projectId: thread.projectId, requests: handOn, messageId: assistantMsg.id, collect: isLeadTemplate(state.projects.find((p) => p.id === thread.projectId)?.templateId, TEAM_LEAD_IDS), goal: shown });
    if (!rewriteOnly && shown) {
      const outcome: HandoffRunResult = waiting ? { kind: 'waiting', on: approval ? 'approval' : 'question', text: shown }
        : failed ? { kind: 'failed', error: shown } : { kind: 'reply', text: shown, files: assistantMsg?.attachments };
      if (thread.team) this.teams.landed(thread.id, { outcome, raw });
      else this.handoffs.landed(thread.id, this._outcome(thread.id, outcome));
    }
    if (thread.team) return; // the group tells the user
    const preview = content.replace(/[#`*_>]/g, '').split('\n').find((l) => l.trim()) || 'Done';
    if (!waiting && !failed && this._runsMap().size === 0) {
      this.setMascotState({ mood: 'success', statusText: 'Done', lastReplyPreview: preview.slice(0, 140) });
    }
    if (!approval) this.emit('bot:notify', { threadId: thread.id, title: botName || 'Nimbus', body: preview.slice(0, 180), done: !waiting && !failed });
  }

  private async _saveRoutineOutcome(result: RunPromptResult): Promise<void> {
    const id = result.trace.routineRunId;
    if (!id || !this.routineResult) return;
    this.routineResult(id, result);
    // The engine already received the request. A write failure can be retried locally without
    // reporting that the operation failed or sending the request to the engine again.
    await this.store.saveNow().catch((err: Error) => {
      console.error('[routine] could not save result:', err.message);
      this.store.scheduleSave();
    });
  }

  async _onRoutineWorkLanded(event: WorkLandedEvent): Promise<void> {
    const { threadKey, routineRunId, conversationId, transcriptStep, approval, question, signIn, silent, failed, tokens, checklist } = event;
    const state = this.store.getState();
    const thread = state.threads.find((candidate) => candidate.id === threadKey);
    if (!thread || !routineRunId || transcriptStep === undefined) return;

    const latestReceipt = thread.messages.findLast((message) => {
      const trace = message.orchestration as OrchestrationTrace | undefined;
      return trace?.routineRunId === routineRunId && trace.antigravity?.landed &&
        trace.antigravity.conversationId === conversationId;
    });
    const lastStep = (latestReceipt?.orchestration as OrchestrationTrace | undefined)?.antigravity?.transcriptStep ?? -1;
    if (lastStep >= transcriptStep) {
      // The previous attempt may have appended the result and then failed to write it.
      await this.store.saveNow();
      return;
    }
    const run = this._linkedReport(routineRunId, threadKey);
    if (!run) return;

    const waiting = Boolean(approval || question || signIn);
    const { text, requests } = extractHandoffs(event.text);
    const trace: OrchestrationTrace = {
      runId: crypto.randomUUID(),
      routineRunId,
      source: 'routine',
      provider: 'antigravity-pro',
      startedAt: new Date().toISOString(),
      agentsUsed: ['nimbus-core'],
      steps: [],
      checklist: checklist?.map((item) => ({ ...item, content: plainProgressLabel(item.content, item.status !== 'completed') })),
      screenshots: [],
      qc: { status: failed ? 'error' : 'warn', score: 0, checks: [], durationMs: 0 },
      antigravity: { conversationId, tokens, pending: false, landed: true, transcriptStep, approval: approval ?? null, question, signIn, silent, failed },
    };
    const content = silent ? 'Checked: nothing needs your attention.'
      : run.reportId ? this._refreshRoutineReport(run, text, thread.projectId, trace, waiting || Boolean(failed), requests.length > 0)
      : this._publishReports(text, thread.projectId, thread.id) || (requests.length && !waiting && !failed ? 'Passing this on.' : 'The routine could not confirm an outcome.');
    const before = thread.messages.findLast((m) => (m.orchestration as OrchestrationTrace | undefined)?.antigravity?.conversationId === conversationId);
    const files = this._landedFiles(event, before, thread.messages.findLast((m) => m.role === 'user')?.content);
    const assistantMsg = this.store.appendMessage(thread.id, { role: 'assistant', content, proactive: true, orchestration: trace, ...(files.length ? { attachments: files } : {}) });
    this.routineResult?.(routineRunId, { ok: !failed, proactive: true, threadId: thread.id, assistantMsg, trace });
    await this.store.saveNow();
    if (signIn) this._startSignInPause(thread.id, signIn.site);
    if (!waiting && !failed && assistantMsg && requests.length) {
      this.handoffs.fromReply({ threadId: thread.id, projectId: thread.projectId, requests, messageId: assistantMsg.id });
    }
    this.emit('orchestrator:event', { type: 'proactive_message', threadId: thread.id, assistantMsg });
    if (!silent && !approval) {
      const body = content.replace(/[#`*_>]/g, '').split('\n').find((line) => line.trim()) || content;
      this.emit('bot:notify', { threadId: thread.id, title: event.botName || 'Nimbus', body: body.slice(0, 180), done: !waiting && !failed });
    }
  }

  private _linkedReport(runId: string | undefined, threadId: string) {
    if (!runId) return;
    return (this.store.getState().routines ?? []).map((routine) => routine.history?.[0])
      .find((run) => run?.id === runId && run.threadId === threadId &&
        (isOpenRoutineRun(run.status) || run.status === 'interrupted'));
  }

  private _refreshRoutineReport(
    run: NonNullable<ReturnType<NimbusOrchestrator['_linkedReport']>>,
    reply: string,
    projectId: string,
    trace: OrchestrationTrace,
    incomplete: boolean,
    delegated: boolean,
  ): string {
    if (incomplete) return extractReports(reply).text || 'The linked report is waiting for a completed result.';
    try {
      if (delegated || !run.reportId) throw new Error('The routine did not produce a finished report.');
      return this.reports.refreshFromReply(run.reportId, projectId, run.id, reply, run.source === 'test');
    } catch (error) {
      trace.reportError = error instanceof Error ? error.message : 'Could not update the linked report.';
      return [extractReports(reply).text, trace.reportError].filter(Boolean).join('\n\n');
    }
  }

  /** Stores the report blocks in a reply and puts "Open report" links in their place. Never breaks a reply. */
  _publishReports(text: string, projectId: string | null, threadId: string): string {
    try {
      // Drawn only when the user asked for a visual report (or said yes to the offer)
      const messages = this.store.getState().threads.find((t) => t.id === threadId)?.messages || [];
      const lastUser = messages.reduce((at, m, i) => (m.role === 'user' ? i : at), -1);
      const prompt = lastUser >= 0 ? String(messages[lastUser].content || '') : '';
      const before = messages.slice(0, Math.max(0, lastUser)).reverse().find((m) => m.role === 'assistant');
      const asked = wantsVisualReport(prompt, String(before?.content || ''));
      return this.reports.publishFromReply(text, { projectId, threadId, asked }).text;
    } catch (err) {
      console.warn('[reports] could not store a report:', (err as Error).message);
      return text;
    }
  }

  /** The user's answer to a new bot's "Want to give me a name?", or null when this message is about something else. */
  private _namingAnswer(thread: Thread, project: Project, prompt: string, userMsgId: string): { text: string; askAgain: boolean } | null {
    const msgs = thread.messages || [];
    const at = msgs.findIndex((m) => m.id === userMsgId);
    const asked = at > 0 ? msgs[at - 1] : null;
    if (asked?.role !== 'assistant' || (asked.orchestration as { intro?: unknown } | undefined)?.intro !== 'name') return null;
    const answer = nameFromReply(prompt);
    if (!answer) return null;
    if (answer.kind === 'name') this.store.updateProject(project.id, { name: answer.name });
    return { text: namingReply(answer, project.name), askAgain: answer.kind === 'ask' };
  }

  /**
   * The prep note for a Grok (or other CLI / API) turn: which important prep is done, which is still open.
   * Antigravity builds its own fuller note inside the bot. A missing memory file just leaves those lines open.
   */
  private async _prepNote(project: Project, thread: Thread, tools: HubTool[]): Promise<string> {
    const botName = project.name || 'Nimbus';
    const [memory, aboutMe] = await Promise.all([
      this.agBot.readMemory(botName).catch(() => ''),
      this.agBot.readAboutMe().catch(() => ''),
    ]);
    let lastList: ReturnType<typeof checklistFrom> = undefined;
    for (const message of [...(thread.messages || [])].reverse()) {
      const rows = checklistFrom(message.orchestration);
      if (rows?.length) {
        lastList = rows;
        break;
      }
    }
    const continuing = (thread.messages || []).some((m) => m.role === 'assistant');
    return formatPrepReminder(
      buildPrep({
        memory,
        aboutMe,
        integrations: tools.slice(0, 8).map((t) => t.name),
        checklist: lastList,
        prompt: String([...(thread.messages || [])].reverse().find((m) => m.role === 'user')?.content || ''),
      }),
      { compact: true, continuing },
    );
  }

  async resetAntigravityThread(threadId: string): Promise<void> {
    this._deliveredMemoriesMap().delete(threadId);
    await this.agBot.resetThread(threadId);
  }

  private _bank?: MemoryBank;
  private _reviewer?: MemoryReviewer;
  private _deliveredMemories?: Map<string, MemoryContextSnapshot>;
  private _compactionFailures?: Map<string, number>;

  private _deliveredMemoriesMap(): Map<string, MemoryContextSnapshot> {
    return (this._deliveredMemories ||= new Map());
  }

  private _compactionFailuresMap(): Map<string, number> {
    return (this._compactionFailures ||= new Map());
  }

  private _memoryBank(): MemoryBank | null {
    const dir = this.store?.dataDir;
    if (!dir) return null;
    if (!this._bank) this._bank = new MemoryBank(dir);
    return this._bank;
  }

  private _memoryReviewer(): MemoryReviewer | null {
    const bank = this._memoryBank();
    if (!bank) return null;
    if (!this._reviewer) {
      this._reviewer = new MemoryReviewer({
        dataDir: this.store.dataDir,
        bank,
        liveDeterministic: true,
        getMessages: (_botId, threadId) => this.store.getState().threads.find((t) => t.id === threadId)?.messages ?? [],
        getBotProfile: (botId) => {
          const p = this.store.getState().projects.find((x) => x.id === botId);
          return p ? { name: p.name, description: p.description } : null;
        },
        isTurnActive: (_botId, threadId) => this._runsMap().has(threadId),
        runLlmReview: async (botId, prompt) => {
          const state = this.store.getState();
          const settings = state.settings;
          // Only use fast direct API/Ollama models for background LLM review; CLI & Antigravity use <3ms deterministic extractor
          if (
            settings.provider === 'local' ||
            settings.provider === 'antigravity-pro' ||
            String(settings.provider || '').startsWith('cli-')
          ) {
            return null;
          }
          const project = state.projects.find((p) => p.id === botId);
          if (!project) return null;
          return this._quickText({
            key: `memrev:${botId}`,
            prompt,
            project,
            settings,
            title: `Memory review · ${project.name}`,
            timeoutMs: 8000,
          });
        },
        onChanges: ({ botId, threadId, changes, reason }) => {
          this.emit('orchestrator:event', { type: 'memory_updated', botId, threadId, changes, reason });
        },
      });
    }
    return this._reviewer;
  }

  private _care?: MemoryCare;

  /** Who the user mentioned, and a daily look through the bot's memories for what is no longer true. */
  private async _careForMemory(botId: string, threadId: string, said: string): Promise<void> {
    const bank = this._memoryBank();
    if (!bank) return;
    try {
      const changes = await (this._care ??= new MemoryCare(bank)).afterTurn(botId, said);
      if (changes.length) this.emit('orchestrator:event', { type: 'memory_updated', botId, threadId, changes, reason: 'idle' });
    } catch (err) {
      console.warn('[memory] tidy failed:', (err as Error).message);
    }
  }

  /** Lists all tiered memory entries and byte-budget status for a bot. */
  async listBotMemories(projectId: string): Promise<{ entries: MemoryEntry[]; selection: MemorySelectionState }> {
    const bank = this._memoryBank();
    if (!bank) {
      return {
        entries: [],
        selection: { usedBytes: 0, budgetBytes: 8_192, essentialCount: 0, searchableCount: 0, totalCount: 0, limit: 200 },
      };
    }
    const [entries, selection] = await Promise.all([bank.list(projectId), bank.selectionState(projectId)]);
    return { entries, selection };
  }

  async addBotMemory(projectId: string, text: string, opts?: { inclusion?: MemoryInclusion; site?: string | null }): Promise<MemoryEntry> {
    const bank = this._memoryBank();
    if (!bank) throw new Error('Memory bank is unavailable.');
    return bank.createManual(projectId, text, opts);
  }

  async updateBotMemory(
    projectId: string,
    memoryId: string,
    patch: { text?: string; inclusion?: MemoryInclusion; site?: string | null; expectedRevision?: number },
  ): Promise<MemoryEntry> {
    const bank = this._memoryBank();
    if (!bank) throw new Error('Memory bank is unavailable.');
    return bank.updateManual(projectId, memoryId, patch);
  }

  async setBotMemoryInclusion(
    projectId: string,
    memoryId: string,
    inclusion: MemoryInclusion,
    expectedRevision?: number,
  ): Promise<MemoryEntry> {
    const bank = this._memoryBank();
    if (!bank) throw new Error('Memory bank is unavailable.');
    return bank.setInclusion(projectId, memoryId, inclusion, 'user', expectedRevision);
  }

  async deleteBotMemory(projectId: string, memoryId: string): Promise<boolean> {
    const bank = this._memoryBank();
    if (!bank) return false;
    return bank.delete(projectId, memoryId);
  }

  async clearBotMemories(projectId: string): Promise<number> {
    const bank = this._memoryBank();
    if (!bank) return 0;
    return bank.clear(projectId);
  }

  async searchBotMemories(projectId: string, query: string): Promise<MemorySearchHit[]> {
    const bank = this._memoryBank();
    if (!bank) return [];
    return bank.search(projectId, query);
  }

  async runMemoryReview(projectId: string): Promise<ReviewRunResult> {
    const reviewer = this._memoryReviewer();
    if (!reviewer) return { reviewed: false, usedLlm: false, excerptCount: 0, changes: [] };
    const thread =
      typeof this.store.getOrCreatePrimaryThread === 'function'
        ? this.store.getOrCreatePrimaryThread(projectId, { activate: false })
        : this.store.getState().threads.find((t) => t.projectId === projectId && !t.team);
    if (!thread) return { reviewed: false, usedLlm: false, excerptCount: 0, changes: [] };
    return reviewer.reviewNow(projectId, thread.id);
  }

  async forgetBotMemoryState(projectId: string): Promise<void> {
    await this._reviewer?.forgetBot(projectId).catch(() => {});
    for (const t of this.store.getState().threads) {
      if (t.projectId === projectId) this._deliveredMemoriesMap().delete(t.id);
    }
  }

  /** Lists distilled Topic Cards stored on disk for a bot (newest first). */
  async listBotTopics(projectId: string): Promise<TopicCard[]> {
    return listTopicCards(this.store.dataDir, projectId);
  }

  /**
   * Seals the current topic/project in a bot's single stream into a Topic Card on disk,
   * appends an inline topic-break divider, and rotates the backing LLM session so the new
   * topic starts with a clean, unbloated context window.
   */
  async startNewTopic(projectId: string, topicTitle?: string): Promise<CompactionResult> {
    const thread =
      typeof this.store.getOrCreatePrimaryThread === 'function'
        ? this.store.getOrCreatePrimaryThread(projectId, { activate: false })
        : this.store.getState().threads.find((t) => t.projectId === projectId && !t.team);
    if (!thread) {
      return { compacted: false, card: null, cardPath: null, handoverPath: null, divider: null, checkpointSummary: '', compactedMessages: 0 };
    }
    return this.compactThread(thread.id, 'manual', { topicTitle, resetBackingSession: true });
  }

  private _compacting = new Set<string>();

  /**
   * Runs Intelligence Layer 1 compaction/distillation for a thread (context-full, topic-shift, or manual).
   * Writes a durable Topic Card + handover file, appends an inline divider, and optionally resets the backing session.
   */
  async compactThread(
    threadId: string,
    reason: 'context-full' | 'topic-shift' | 'manual' = 'manual',
    opts: { topicTitle?: string; beforeMessageId?: string; existingHandoverPath?: string | null; resetBackingSession?: boolean; useLlmDistill?: boolean } = {},
  ): Promise<CompactionResult> {
    const empty: CompactionResult = { compacted: false, card: null, cardPath: null, handoverPath: null, divider: null, checkpointSummary: '', compactedMessages: 0 };
    const failures = this._compactionFailuresMap();
    if (reason === 'manual') failures.delete(threadId);
    // OpenBot 2-strike compaction circuit breaker: prevents infinite auto-compaction retry loops
    if (reason === 'context-full' && (failures.get(threadId) || 0) >= 2) return empty;
    const compacting = (this._compacting ||= new Set<string>());
    if (compacting.has(threadId)) return empty;
    compacting.add(threadId);
    try {
      const state = this.store.getState();
      const thread = state.threads.find((t) => t.id === threadId);
      if (!thread) return empty;
      // Flush unreviewed durable facts from the retiring span into the Memory Bank BEFORE rotating context
      await this._memoryReviewer()?.onContextReset(thread.projectId, thread.id, opts.beforeMessageId).catch(() => {});
      const project = state.projects.find((p) => p.id === thread.projectId);
      const settings = state.settings;
      const resetBacking = opts.resetBackingSession ?? true;

      const allowLlmDistill =
        opts.useLlmDistill ??
        (reason === 'manual' &&
          settings.provider !== 'local' &&
          settings.provider !== 'antigravity-pro' &&
          !String(settings.provider || '').startsWith('cli-'));

      const result = await compactThreadContext({
        dataDir: this.store.dataDir,
        botId: thread.projectId,
        botName: project?.name,
        thread,
        reason,
        topicTitle: opts.topicTitle,
        beforeMessageId: opts.beforeMessageId,
        existingHandoverPath: opts.existingHandoverPath,
        summarizeWithLlm:
          allowLlmDistill && project
            ? (transcript, fallback) => this._distillWithFastLlm(transcript, fallback, project, settings)
            : undefined,
        appendDivider:
          typeof this.store.appendSystemDivider === 'function'
            ? (tid, content, kind, meta, beforeId) => this.store.appendSystemDivider(tid, content, kind, meta, beforeId)
            : undefined,
      });

      if (result.compacted) {
        failures.delete(threadId);
        if (resetBacking) {
          this._deliveredMemoriesMap().delete(thread.id);
          if (thread.cliSessions) {
            thread.cliSessions = {};
            this.store.scheduleSave();
          }
          if (typeof this.agBot?.resetThread === 'function') {
            await this.agBot.resetThread(thread.id).catch(() => {});
          }
        }
      }

      return result;
    } catch (err) {
      failures.set(threadId, (failures.get(threadId) || 0) + 1);
      throw err;
    } finally {
      compacting.delete(threadId);
    }
  }

  private async _distillWithFastLlm(
    transcript: string,
    fallback: DistilledTopic,
    project: OrchestratorProject,
    settings: Settings,
  ): Promise<Partial<DistilledTopic> | null> {
    // Skip slow external calls when running under local/no-key mode
    if (settings.provider === 'local') return null;
    const distillPrompt = [
      'Distill this earlier conversation into compact JSON for future recall. Return ONLY valid JSON with keys: topic (string, <=60 chars), summary (string, 2-3 concise sentences), decisions (array of <=4 short strings), keywords (array of <=10 lowercase keywords).',
      '',
      transcript.slice(0, 14_000),
    ].join('\n');
    const raw = await this._quickText({
      key: `distill:${project.id}`,
      prompt: distillPrompt,
      project,
      settings,
      title: `Distill · ${project.name || 'Nimbus'}`,
      timeoutMs: 8000,
    });
    if (!raw) return null;
    try {
      const jsonMatch = raw.match(/\{[\s\S]*\}/);
      if (!jsonMatch) return null;
      const parsed = JSON.parse(jsonMatch[0]) as Partial<DistilledTopic>;
      return {
        topic: typeof parsed.topic === 'string' && parsed.topic.trim() ? parsed.topic.trim().slice(0, 72) : fallback.topic,
        summary: typeof parsed.summary === 'string' && parsed.summary.trim() ? parsed.summary.trim().slice(0, 900) : fallback.summary,
        decisions: Array.isArray(parsed.decisions) ? parsed.decisions.map(String).filter(Boolean).slice(0, 6) : fallback.decisions,
        keywords: Array.isArray(parsed.keywords) ? parsed.keywords.map((k) => String(k).toLowerCase()).filter(Boolean).slice(0, 12) : fallback.keywords,
      };
    } catch {
      return null;
    }
  }

  getAntigravityApprovalRules() {
    return this.agBot.getApprovalRules();
  }

  // ---- which bot may use which account and app (shared/account-access.ts) ---------------------

  /** Google accounts signed in in Nimbus; set by the app. */
  googleStatus?: () => GoogleAccountsStatus;
  /** Google calls just allowed, and the bot each is for: the tool itself cannot say which bot runs it. */
  private _googleCalls: { botId: string | null; app?: string; account?: string; at: number }[] = [];

  private _noteGoogleCall(botId: string | null, raw: unknown): void {
    const args = googleArgs(raw);
    this._googleCalls = [...this._googleCalls.filter((c) => Date.now() - c.at < 60_000), { botId, ...args, at: Date.now() }].slice(-50);
  }

  /** Who may be calling Google now. With two bots at it at once, only what both may use is open. */
  googleOpen(call?: { app: string; account?: string }): (email: string) => boolean {
    const access = this.store.getState().accountBots;
    const same = (a: string | undefined, b: string | undefined): boolean => !a || !b || a.toLowerCase() === b.toLowerCase();
    const live = this._googleCalls.filter((c) => Date.now() - c.at < 60_000 && (!call || (same(c.app, call.app) && same(c.account, call.account))));
    const bots = live.length ? [...new Set(live.map((c) => c.botId))] : [null];
    if (call && live[0]) this._googleCalls.splice(this._googleCalls.indexOf(live[0]), 1);
    return (email) => bots.every((id) => accountOpenTo(access, googleKey(email), id));
  }

  private _serverOpen(project: OrchestratorProject, serverId: string): boolean {
    return accountOpenTo(this.store.getState().accountBots, serverKey(serverId), project.id) && !appIsOff(project.disabledIntegrationIds, serverId);
  }

  /** The Google accounts this bot may use, for one app or any. */
  private _googleFor(project: OrchestratorProject, app?: string): GoogleAccountView[] {
    const access = this.store.getState().accountBots;
    return (this.googleStatus?.().accounts ?? []).filter((a) => (!app || a.apps.includes(app)) && accountOpenTo(access, googleKey(a.email), project.id));
  }

  /** The Vault's items a bot may use, one line each and no secrets; set by the app. */
  vaultNote?: (bot: { id: string; name: string }) => string;
  /** Vault calls just allowed, and the bot each is for. */
  private _vaultCalls: { tool: string; botId: string; at: number }[] = [];
  /** True while Nimbus fills in a page; set by the app. */
  vaultBusy?: () => boolean;
  /** Whether anything is kept in the Vault; set by the app. */
  vaultInUse?: () => boolean;

  /** The bot now calling the Vault. When that is not clear, only what every bot may use is open. */
  vaultCaller(tool: string): { bot: { id: string; name: string } | null; ask(what: string): Promise<boolean> } {
    const { projects } = this.store.getState();
    const recent = this._vaultCalls.filter((c) => Date.now() - c.at < 60_000);
    const mine = recent.filter((c) => c.tool === tool);
    const ids = [...new Set(mine.map((c) => c.botId))];
    this._vaultCalls = ids.length === 1 ? recent.filter((c) => c !== mine[0]) : recent;
    const bot = ids.length === 1 ? projects.find((p) => p.id === ids[0]) : undefined;
    return {
      bot: bot ? { id: bot.id, name: bot.name } : null,
      ask: async (what) => {
        const answer = await this.mcpHub._requestApproval({ serverId: 'Vault', toolName: what, args: {}, risk: 'guarded', agentName: bot?.name ?? 'Nimbus' });
        return answer === 'allow' || answer === 'allow_session';
      },
    };
  }

  _vaultNote(project: OrchestratorProject): string {
    const lines = this.vaultNote?.({ id: project.id, name: project.name });
    return lines ? `In my Vault, for you to use (you never see passwords or card numbers; notes are mine):\n${lines}` : '';
  }

  /** Google apps this bot can use now: through a Google account in Nimbus it may use, or an Antigravity plugin signed in. */
  _connectedApps(project: OrchestratorProject, antigravityReady: readonly string[]): Set<string> {
    const apps = new Set<string>(antigravityReady);
    for (const a of this._googleFor(project)) for (const id of a.apps) if (!appIsOff(project.disabledIntegrationIds, id)) apps.add(id);
    return apps;
  }

  /** Apps the user added but has not signed in to yet: the bot says so instead of failing or guessing. */
  _waitingAppsNote(): string {
    const waiting = this.mcpHub.waitingApps?.() ?? [];
    if (!waiting.length) return '';
    return `Added in Nimbus but not signed in yet, so you cannot use them now: ${waiting.slice(0, 12).join(', ')}. If the user asks for something one of these does, say in one line that it needs a sign-in in Settings → Connected apps, and do what you can without it.`;
  }

  _accountsNote(project: OrchestratorProject): string {
    const all = this.googleStatus?.().accounts ?? [];
    if (!all.length) return '';
    const mine = this._googleFor(project)
      .map((a) => ({ email: a.email, apps: a.apps.filter((id) => !appIsOff(project.disabledIntegrationIds, id)) }))
      .filter((a) => a.apps.length);
    if (!mine.length) return 'Google accounts in Nimbus: none are given to you.';
    return `Google accounts in Nimbus you may use now (always use os_google_read / os_google_act with "account", never shell gmail/gdrive/gcalendar or AGY_ACCOUNT): ${mine.map((a) => `${a.email} (${a.apps.join(', ')})`).join('; ')}.`;
  }

  /** Why the bot in this chat may not take a step, or null. Every command and app call passes here first. */
  _accessCheck(threadKey: string, step: { action: string; target: string; args?: unknown }): string | null {
    const { threads, projects, accountBots } = this.store.getState();
    const threadId = /thr_\w+/.exec(threadKey)?.[0] ?? threadKey;
    const project = projects.find((p) => p.id === threads.find((t) => t.id === threadId)?.projectId) ?? null;
    const off = (name: string): string => `The user has turned ${name} off for this bot. Do not try another way; tell them they can turn it on in Settings → Connected apps.`;
    if (step.action === 'mcp') {
      const at = step.target.indexOf('/');
      const server = at < 0 ? step.target : step.target.slice(0, at);
      const tool = at < 0 ? '' : step.target.slice(at + 1);
      if (/nimbus-os-control$/.test(server) && tool.startsWith('os_vault_')) {
        if (project) this._vaultCalls = [...this._vaultCalls.slice(-50), { tool: { os_vault_sign_in: 'sign-in', os_vault_new_login: 'new-login', os_vault_card: 'card' }[tool] ?? 'list', botId: project.id, at: Date.now() }];
        return null;
      }
      if (/chrome|devtools|browser|playwright|puppeteer/i.test(server)) {
        if (this.vaultBusy?.()) return 'Nimbus is filling in a page with the Vault. Wait a moment, then try again.';
        // These show what a page sent, and what is in its memory: the password just filled in among it
        if (this.vaultInUse?.() && /get_network_request|heap|memory|performance|screencast|trace/i.test(tool)) return 'Not available while the user keeps logins in the Vault: it could show a saved password. Use the page itself instead.';
      }
      if (/nimbus-os-control$/.test(server) && tool.startsWith('os_google_')) {
        const { app, account } = googleArgs(step.args);
        if (app && appIsOff(project?.disabledIntegrationIds, app)) return off(app);
        if (account && !accountOpenTo(accountBots, googleKey(account), project?.id ?? null)) {
          const mine = project ? this._googleFor(project, app).map((a) => a.email) : [];
          return `The user has not given this bot ${account}.${mine.length ? ` It may use ${mine.join(', ')}.` : ''} They can change that in Settings → Connected apps.`;
        }
        this._noteGoogleCall(project?.id ?? null, step.args);
        return null;
      }
      const hub = /nimbus-hub$/.test(server);
      const serverId = hub ? this.mcpHub.bridgeTools?.().find((t) => t.name === tool)?.serverId : server;
      if (!serverId) return null;
      if (!accountOpenTo(accountBots, serverKey(serverId), project?.id ?? null) || appIsOff(project?.disabledIntegrationIds, serverId)) return off(this.store.getState().mcpServers.find((s) => s.id === serverId)?.name || serverId);
      return null;
    }
    if (step.action === 'command') {
      const limited = (this.googleStatus?.().accounts ?? []).filter((a) => !accountOpenTo(accountBots, googleKey(a.email), project?.id ?? null));
      for (const app of googlePrograms(step.target)) {
        if (appIsOff(project?.disabledIntegrationIds, app)) return off(app);
        const named = /\bAGY_ACCOUNT\s*=\s*["']?([^\s"';]+)/i.exec(step.target)?.[1]?.toLowerCase();
        const inNimbus = named && this.googleStatus?.().accounts.some((a) => a.email === named && a.apps.includes(app));
        // The program itself signs in as Antigravity's account, so it cannot keep to the user's choice of account
        if (inNimbus || limited.some((a) => a.apps.includes(app))) {
          const mine = project ? this._googleFor(project, app).map((a) => a.email) : [];
          return mine.length ? `Use os_google_read or os_google_act with app "${app}" and account ${mine.join(' or ')} instead of running ${app}.` : `The user has given this bot no ${app} account. They can in Settings → Connected apps.`;
        }
      }
    }
    return null;
  }

  /** Names, ids and URLs of every connected MCP server and Antigravity integration this bot may use. */
  /**
   * The app this message needs that nothing connected covers. One that is set up but not up right now (still
   * starting, or its connection dropped) is reconnected first: that is Nimbus's job, not the user's.
   */
  async _missingApp(project: OrchestratorProject, prompt: string): Promise<ConnectorHint | null> {
    const hint = findMissingConnector(prompt, await this._connectedNames(project));
    if (!hint) return null;
    const down = this.mcpHub.getSnapshot().servers.filter((s) => s.enabled && s.status !== 'connected' && [s.name, s.id, s.url || ''].some((n) => hint.service.covers.test(n)) && this._serverOpen(project, s.id));
    if (!down.length) return hint;
    const saved = this.store.getState().mcpServers;
    const tries = down.map(async (s) => {
      // One that is connecting already only needs a moment
      if (s.status !== 'connecting') {
        const rec = saved.find((r) => r.id === s.id);
        if (rec) await this.mcpHub.connectServer(rec);
        return;
      }
      for (let i = 0; i < 40 && this.mcpHub.getSnapshot().servers.find((x) => x.id === s.id)?.status === 'connecting'; i++) await new Promise((r) => setTimeout(r, 200));
    });
    let timer: NodeJS.Timeout | undefined;
    await Promise.race([Promise.allSettled(tries), new Promise((r) => { timer = setTimeout(r, RECONNECT_MS); })]);
    clearTimeout(timer);
    return findMissingConnector(prompt, await this._connectedNames(project));
  }

  async _connectedNames(project: OrchestratorProject): Promise<string[]> {
    const names: string[] = [];
    for (const s of this.mcpHub.getSnapshot().servers) {
      if (s.status === 'connected') names.push(s.name, s.id, s.url || '');
    }
    const disabled = new Set(project.disabledIntegrationIds || []);
    const integrations = await discoverAntigravityCustomizations().catch(() => []);
    for (const i of integrations) {
      if (i.connected && !disabled.has(i.id)) names.push(i.name, i.id);
    }
    return names.filter(Boolean);
  }

  setAntigravityApprovalRules(rules: Parameters<AntigravityBot['setApprovalRules']>[0] | null | undefined) {
    return this.agBot.setApprovalRules(rules || {});
  }

  getAntigravityBotStatus() {
    return this.agBot.status();
  }

  /**
   * Quietly asks the active model once to rewrite a drafted reply in everyday words when it
   * contains technical jargon the user did not use. Never loops; returns null on failure.
   */
  async _rewriteJargonOnce({
    reply,
    jargon,
    project,
    thread,
    settings,
  }: {
    reply: string;
    jargon: string[];
    project: OrchestratorProject;
    thread: OrchestratorThread;
    settings: Settings;
  }): Promise<string | null> {
    const text = await this._quickText({ key: `jargon-rewrite:${thread.id}`, prompt: buildJargonRewritePrompt(reply, jargon), project, settings, title: `Plain rewrite · ${project.name || 'Nimbus'}` });
    return text ? plainReply(text) : null;
  }

  /** One short answer from the user's own provider, off to the side of the chat. Null when there is none. */
  private async _quickText({ key, prompt, project, settings, title, timeoutMs }: { key: string; prompt: string; project: OrchestratorProject; settings: Settings; title: string; timeoutMs?: number }): Promise<string | null> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    let stop: (() => void) | undefined;
    const ask = async (): Promise<string | null> => {
      if (settings.provider === 'antigravity-pro' && this.agBot && typeof this.agBot.runTurn === 'function') {
        const res = await this.agBot.runTurn({ threadKey: key, prompt, botName: project.name || 'Nimbus', routing: 'fast', title, registerCancel: (fn) => { stop = fn; } });
        return res.text && !res.silent ? res.text : null;
      }
      if (String(settings.provider || '').startsWith('cli-')) {
        const cliRes = await runNativeCliAgent({ engineId: settings.provider, prompt, systemInstructions: CLOUD_VOICE_RULE, safetyMode: 'strict', model: settings.model || 'default' });
        return cliRes.text || null;
      }
      const apiKey = (settings.apiKeys as unknown as Record<string, string | undefined>)?.[settings.provider];
      if (settings.provider !== 'ollama' && (settings.provider === 'local' || !apiKey)) return null;
      const res = await callLLMWithTools({ provider: settings.provider, model: settings.model, apiKey, ollamaBaseUrl: settings.ollamaBaseUrl, systemPrompt: CLOUD_VOICE_RULE, messages: [{ role: 'user', content: prompt }], tools: [], temperature: 0.2 });
      return res.text || null;
    };
    try {
      const asked = ask();
      asked.catch(() => {});
      if (!timeoutMs) return await asked;
      return await Promise.race([asked, new Promise<null>((resolve) => { timer = setTimeout(() => { stop?.(); resolve(null); }, timeoutMs); })]);
    } catch {
      return null; // the caller has a plain fallback
    } finally {
      clearTimeout(timer);
    }
  }

  async _runAutonomousLlmLoop({ prompt, thread, project, settings, availableTools, trace, onPartialText, prepNote = '' }: LlmLoopOptions): Promise<string> {
    const systemPrompt = buildSystemPrompt(project, settings, availableTools, prepNote);
    // Respect single-stream topic-break and compaction checkpoints (never leak prior projects into direct LLM loops)
    const steered = this._steersMap().get(thread.id);
    const allMsgs = thread.messages.filter((message) => message !== steered?.message);
    let sliceStart = 0;
    let compactSummary = '';
    for (let i = allMsgs.length - 1; i >= 0; i--) {
      if (allMsgs[i]?.kind === 'topic-break') {
        sliceStart = i + 1;
        break;
      }
      if (!compactSummary && allMsgs[i]?.kind === 'compaction') {
        compactSummary = String(allMsgs[i].topicMeta?.summary || allMsgs[i].content || '').trim();
        sliceStart = i + 1;
        break;
      }
    }
    const convMessages: LlmMessage[] = [];
    if (compactSummary) {
      convMessages.push({ role: 'user', content: `[Earlier compacted checkpoint for this topic]: ${compactSummary}` });
    }
    for (const m of allMsgs.slice(sliceStart).filter((x) => x.role === 'user' || x.role === 'assistant').slice(-14)) {
      convMessages.push({ role: m.role as 'user' | 'assistant', content: m.content });
    }
    const lastMsg = convMessages[convMessages.length - 1];
    if (!lastMsg || lastMsg.role !== 'user' || lastMsg.content !== prompt) {
      convMessages.push({ role: 'user', content: prompt });
    }

    const toolLookup = new Map(availableTools.map((t) => [t.fullName, t]));
    const maxTurns = 8;
    const temperature = isFactualQuery(prompt) ? 0.1 : undefined;

    for (let turn = 0; turn < maxTurns; turn++) {
      if (steered?.stopped) return 'Stopped.';
      const notes = steered?.pending.splice(0) || [];
      if (notes.length) {
        const instruction: LlmMessage = { role: 'user', content: buildSteerPrompt(notes, prompt, steered?.prefix, steered?.draft) };
        if (notes.some((note) => (note.kind || classifySteer(note.text)) === 'redirect')) convMessages.splice(0, convMessages.length, instruction);
        else convMessages.push(instruction);
        steered!.suppressOutput = false;
        steered!.interrupted = false;
      }
      this.setMascotState({
        mood: turn === 0 ? 'thinking' : 'orchestrating',
        statusText: turn === 0 ? 'Thinking' : 'Working on the next step',
        activeAgent: AGENT_ROSTER[0],
      });

      const controller = new AbortController();
      this._registerCancel(thread.id, trace, () => controller.abort());
      let response: Awaited<ReturnType<typeof callLLMWithTools>>;
      try {
      response = await callLLMWithTools({
        provider: settings.provider,
        model: settings.model,
        apiKey: (settings.apiKeys as unknown as Record<string, string | undefined>)?.[settings.provider],
        ollamaBaseUrl: settings.ollamaBaseUrl,
        systemPrompt,
        messages: convMessages,
        tools: availableTools,
        temperature,
        onPartialText,
        signal: controller.signal,
      });
      } catch (error) {
        if (controller.signal.aborted && steered?.pending.length && !steered.stopped) continue;
        if (steered?.stopped) return 'Stopped.';
        throw error;
      } finally {
        if (!steered?.pending.length) this._clearProviderCancel(thread.id, trace);
      }

      if (!response.toolCalls || response.toolCalls.length === 0) {
        if (steered?.pending.length && !steered.stopped) {
          convMessages.push({ role: 'assistant', content: response.text || '' });
          continue;
        }
        return response.text || 'Completed.';
      }

      convMessages.push({
        role: 'assistant',
        content: response.text || '',
        toolCalls: response.toolCalls,
      });

      for (const tc of response.toolCalls) {
        if (steered?.pending.length || steered?.stopped) {
          convMessages.push({ role: 'tool', toolCallId: tc.id, name: tc.name, content: 'Not executed: the user changed direction or stopped. Reconsider the next step.' });
          continue;
        }
        const meta = toolLookup.get(tc.name);
        if (!meta) {
          convMessages.push({
            role: 'tool',
            toolCallId: tc.id,
            name: tc.name,
            content: `Tool ${tc.name} is not registered.`,
          });
          continue;
        }

        const result: ToolCallResult = await this._executeTracedTool({
          serverId: meta.serverId,
          toolName: meta.name,
          args: tc.args,
          trace,
          threadId: thread.id,
        });

        // Strip large base64 screenshot payloads before sending back to text-only LLM tool responses
        let llmToolText = result.text;
        if (result.parsed?.dataUrl) {
          const { dataUrl, ...light } = result.parsed;
          llmToolText = JSON.stringify({ ...light, previewCaptured: true });
        }

        convMessages.push({
          role: 'tool',
          toolCallId: tc.id,
          name: tc.name,
          content: llmToolText.slice(0, 12000),
        });
      }
    }

    return 'There is more to do. Say “continue” to keep going.';
  }

  async _executeTracedTool({ serverId, toolName, args, trace, threadId }: TracedToolOptions): Promise<ToolCallResult> {
    if (toolName.startsWith('os_google_')) this._noteGoogleCall(this.store.getState().threads.find((t) => t.id === threadId)?.projectId ?? null, args);
    const agent = assignAgentForTool(serverId, toolName);
    if (!trace.agentsUsed.includes(agent.id)) trace.agentsUsed.push(agent.id);

    const step: TraceStep = {
      id: `step_${crypto.randomBytes(3).toString('hex')}`,
      agentId: agent.id,
      agentName: agent.name,
      agentEmoji: agent.emoji,
      agentColor: agent.color,
      serverId,
      toolName,
      label: describeToolStep(toolName, args, true),
      risk: classifyToolRisk(toolName),
      args,
      status: 'running',
      durationMs: 0,
      outputPreview: '',
    };
    trace.steps.push(step);
    this.emit('orchestrator:event', { type: 'step_start', threadId, trace, step });
    this.setMascotState({
      mood: 'orchestrating',
      statusText: describeToolStep(toolName, args, true),
      activeAgent: agent,
      activeTool: toolName,
    });

    try {
      const res: ToolCallResult = await this.mcpHub.callTool(serverId, toolName, args, { agentName: agent.name });
      step.durationMs = res.durationMs || 0;
      step.status = res.denied ? 'denied' : res.isError ? 'error' : 'done';
      step.label = res.denied ? 'Not approved' : res.isError ? 'Could not finish this step' : describeToolStep(toolName, args, false);
      if (!res.isError && toolName === 'os_screenshot' && typeof res.parsed?.filePath === 'string') trace.screenshots.push({ filePath: res.parsed.filePath });
      step.outputPreview = (res.text || '').slice(0, 2400);
      if (step.status === 'done') {
        this.recorder.record({ toolName: step.toolName, label: step.label, args: step.args, risk: step.risk });
      }
      this.emit('orchestrator:event', { type: 'step_complete', threadId, trace, step });
      return res;
    } catch (err) {
      step.status = 'error';
      step.label = 'Could not finish this step';
      step.outputPreview = (err as Error | undefined)?.message || String(err);
      this.emit('orchestrator:event', { type: 'step_complete', threadId, trace, step });
      return { isError: true, text: step.outputPreview, parsed: null };
    }
  }

  _buildLocalHelpMessage(availableTools: HubTool[]): string {
    return 'I can open apps, find files, take screenshots, and set timers. For other tasks, finish connecting Nimbus in Settings.';
  }

  _runQualityGuardian(trace: OrchestrationTrace, startedAt: number): void {
    if (!trace.agentsUsed.includes('quality-guardian')) {
      trace.agentsUsed.push('quality-guardian');
    }
    const totalSteps = trace.steps.length;
    const errorSteps = trace.steps.filter((s) => s.status === 'error').length;
    const deniedSteps = trace.steps.filter((s) => s.status === 'denied').length;
    const checks: QcCheck[] = [
      {
        label: 'MCP Execution Integrity',
        ok: errorSteps === 0,
        detail: errorSteps === 0 ? `${totalSteps} tool call(s) clean` : `${errorSteps} tool error(s) detected`,
      },
      {
        label: 'Smart Guard Compliance',
        ok: true,
        detail: deniedSteps > 0 ? `${deniedSteps} guarded action(s) safely blocked by user` : 'Policy enforced cleanly',
      },
    ];
    const score = Math.max(40, 100 - errorSteps * 30 - deniedSteps * 10);
    trace.qc = {
      status: errorSteps > 0 ? 'warn' : 'verified',
      score,
      checks,
      durationMs: Date.now() - startedAt,
    };
  }
}

/** For a message a team takes: nothing ran in that chat itself. */
const quietTrace = (settings: Settings, source: string): OrchestrationTrace => ({
  runId: `team_${crypto.randomBytes(4).toString('hex')}`, source, provider: settings.provider, model: settings.model, startedAt: new Date().toISOString(),
  agentsUsed: [], steps: [], screenshots: [], qc: { status: 'verified', score: 100, checks: [], durationMs: 0 },
});

/** A reply still being written, without the part meant for another bot. */
export const withoutHandoffs = (text: string): string => extractHandoffs(text).text.replace(/<(?:h|ha|han|hand|hando|handof|handoff\b[\s\S]*)$/i, '').trimEnd();

/** How a receiving bot's run ended, for the bot that handed it the work. */
export function handoffOutcome(res: RunPromptResult): HandoffRunResult {
  if (!res.ok) return { kind: 'failed', error: res.assistantMsg?.content || res.error };
  const text = res.assistantMsg?.content ?? '';
  const ag = res.trace.antigravity;
  if (res.trace.cancelled || ag?.cancelled) return { kind: 'failed', error: 'Stopped.' };
  if (ag?.failed) return { kind: 'failed', error: text || 'The worker could not finish.' };
  if (ag?.approval) return { kind: 'waiting', on: 'approval', text };
  if (ag?.question || ag?.signIn) return { kind: 'waiting', on: 'question', text };
  if (ag?.pending) return { kind: 'waiting', on: 'background', text };
  return { kind: 'reply', text, files: res.assistantMsg?.attachments };
}
