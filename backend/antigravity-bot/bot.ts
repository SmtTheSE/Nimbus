import { MEMORY_LIMITS, checkMemoryText, hashText, readMemoryFile, writeMemoryFile } from '../../mcp-server/memory-file.mjs';
import { appendWorkLog, workLogLine } from '../../shared/work-log.ts';
import { readDurable, sweepTemps, writeDurable } from '../durable-file.ts';
import { standingNote, standingOwner, usedToday } from '../../shared/standing.ts';
import { readOrders, readUses } from '../standing-store.ts';
import { planConversation, maxContextTokens, OLD_MAX_CONTEXT_TOKENS } from './model-switch.ts';
import { writeHandover } from './handover.ts';
import { flagUnverifiedWrites, flagUnconfirmedSends } from './write-check.ts';
import { readBack, planReadBacks, execRunner, antigravityBinDir, type ReadBackDeps } from './read-back.ts';
import { EventEmitter } from 'node:events';
import fs from 'node:fs/promises';
import path from 'node:path';
import {
  engineHome,
  findHeadlessAgyBinary,
  readTranscript,
  transcriptPath,
  isSilentReply,
} from './ls-client.ts';
import { AcpEngine } from './acp-engine.ts';
import { toolEnv } from '../command-path.ts';
import { splitConnectCards } from '../../shared/connect-offer.ts';
import { parsePluginAuth, pluginAuthState, pluginSummary, pluginAuthUrl, signInTarget, splitPluginCards, type PluginAuthProvider } from '../../shared/plugin-auth.ts';
import { isRefusedProgram, isSignInError } from './acp-protocol.ts';
import type {
  BotClient,
  AskedQuestion,
  ErrorKind,
  LsJson,
  TranscriptSummary,
  PendingQuestion,
  TokenCounts,
  TranscriptError,
  TranscriptToolCall,
  TranscriptToolResult,
} from './ls-client.ts';
import { askedParts, missedNote, missedParts } from '../../shared/asked-parts.ts';
import { BUSY_TRIES, CARRY_ON_WAITS, CONNECTION_NOTE, ENGINE_NOTE, MAX_PUSHES, checkNote, finishNote, openParts, waitsOnOthers } from './carry-on.ts';
import { buildPersonaPreamble, buildOpeningMessage, buildFollowUpMessage, buildAnswerMessage, buildHandoffGuidance, handoffRosterFingerprint, SPEED_RULES } from './persona.ts';
import { buildPrep, formatPrepReminder } from './prep.ts';
import { BotLogger } from './logger.ts';
import { SkillStore, buildSkillCaptureMessage, extractSkillFromReply } from './skills.ts';
import type { Skill } from './skills.ts';
import { applyScope, approvalDetails, approvalVerdict, buildPermissionsConfig, findPendingApproval, formatApproval, patternFor, decisionFromText, draftOf, draftMatches, draftUnchanged, editedDraftInstruction, rewriteDraft, compareToEdit, editedCommandInstruction, APPROVAL_TTL_MS } from './approvals.ts';
import type { Approval, ApprovalDecision, ApprovalRules, EditedCommand, PendingApproval, PermissionsConfig } from './approvals.ts';
import { routeTurn, standInModel, exhaustedModels } from './model-router.ts';
import { loadPolicy, audit } from '../../mcp-server/permissions.mjs';
import { isAutonomous } from '../../mcp-server/autonomous.mjs';
import type { RouteDecision, RoutingMode, Route } from './model-router.ts';
import { mergeSources } from '../../shared/sources.ts';
import { NO_ANSWER_NUDGE } from '../../shared/chat-context.ts';
import { describeToolStep } from '../../shared/humanize-tool.ts';
import { checklistKey, foldChecklist, looseChecklist, milestoneLine, progressReport, stripChecklist } from './checklist.ts';
import type { ChecklistItem } from './checklist.ts';
import { parsePlanUsage, planNameFromStatus, usageHasPercent } from '../../shared/plan-usage.ts';
import type { PlanUsage } from '../../shared/plan-usage.ts';
import { plainReply } from '../../shared/plain-reply.ts';
import { taggedFiles } from '../../shared/output-files.ts';
import { splitNextSteps } from '../../shared/next-steps.ts';
import { splitSignIn } from '../../shared/sign-in.ts';
import type { SignInRequest } from '../../shared/sign-in.ts';
import type { WebSource } from '../../shared/sources.ts';

export type { Approval, ApprovalDecision, ApprovalRules, AskedQuestion, PendingQuestion, Skill, TokenCounts, TranscriptToolCall, ChecklistItem };

const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));
const today = (): string => new Date().toISOString().slice(0, 10);
/** The day on the user's own calendar, as the usage screen draws it. */
const localDay = (d = new Date()): string => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const zeroTokens = (): TokenCounts => ({ input: 0, output: 0, cacheRead: 0 });

/** Opens the earlier-conversation block when a thread moves to a fresh conversation because the old one grew too large. */
/** Where the whole earlier conversation is, for exact details the recent messages leave out. */
export function handoverPointer(file: string): string {
  return `The whole earlier conversation (each request, reply, tool call and the start and end of each result) is in ${file}. Read it with os_fs_read when you need an exact path, command, error or decision from before; do not read it all up front.`;
}

export const ROLLOVER_NOTE =
  'This thread continues from an earlier conversation that grew too long to keep re-reading. Anything you changed then is already on disk: read the files you need again rather than assuming. The recent messages were:';
const slug = (name: unknown): string => String(name || 'bot').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'bot';

export interface BotTimings {
  pollMs: number;
  settleTicks: number;
  startGraceMs: number;
  backgroundIdleTicks: number;
  inboxMs: number;
  inboxQuietMs: number;
  launchWaitMs: number;
  retryDelayMs: number;
  inboxMaxAgeDays: number;
  approvalCheckMs: number;
  approvalTtlMs: number;
}

const DEFAULT_TIMINGS: BotTimings = {
  pollMs: 350, // how often a live turn checks Antigravity
  settleTicks: 3, // idle polls in a row before a turn counts as finished
  startGraceMs: 10000, // how long a follow-up may take to visibly start
  backgroundIdleTicks: 90, // idle polls to wait for a subagent before handing the turn to the inbox
  inboxMs: 3000, // how often the inbox checks every bot conversation for new results
  inboxQuietMs: 15000, // without run state, how long a transcript must be quiet before delivering
  launchWaitMs: 40000, // how long to wait for Antigravity to come up after opening it
  retryDelayMs: 1500, // pause before nudging Antigravity after a transient error
  inboxMaxAgeDays: 7, // stop watching conversations idle for longer than this
  approvalCheckMs: 1200, // while a turn is stalled, how often to ask Antigravity whether it waits on an approval
  approvalTtlMs: APPROVAL_TTL_MS, // an approval nobody answers is treated as "no" after this long
};

const DENY_DEFAULT =
  'The user did not approve this action. Do not do it and do not try another way to do the same thing. Keep anything you prepared (for example as a draft) and tell the user what is ready for them to review.';
const DENY_EXPIRED =
  'Nobody approved this action within 30 minutes, so it was not run. Do not try another way. Keep anything you prepared as a draft and tell the user it is waiting for their OK.';

const MEMORY_LIMIT = MEMORY_LIMITS.bot;
const ABOUT_ME_LIMIT = MEMORY_LIMITS['about-me'];

/** Which memory file: the "about me" file every bot shares, or one bot's own. */
export type MemoryFile = { path: string; text: string; hash: string };
export type MemorySave = ({ ok: true } | { ok: false; conflict: true }) & MemoryFile;
export type MemoryTarget = { kind: 'about-me' } | { kind: 'bot'; botName: string };

const hashOf = hashText;

/** Everything a BotError can be: a transcript error kind or one of the bot's own. */
export type BotErrorKind = ErrorKind | 'not_running' | 'engine_down' | 'not_installed' | 'no_reply' | 'timeout' | 'dispatch_unknown';

/** The app settings the bot reads (a slice of the app's settings object). */
export interface BotSettings {
  /** Pin every turn to this Antigravity model id (routing off). */
  antigravityBotModel?: string | null;
  antigravityTurnTimeoutMs?: number | null;
  /** Past this many tokens a conversation hands over to a fresh one at the next turn (default 160k). */
  antigravityMaxContextTokens?: number | null;
  model?: string | null;
}

/** Plan tokens used on one day. */
export interface UsageDay extends TokenCounts {
  turns: number;
}

/** One thread's persistent Antigravity conversation (persisted in antigravity-bot.json). */
export interface BotSession {
  conversationId: string;
  routineRunId?: string;
  /** SPEED_RULES version this conversation has been given (fresh conversations get them in the persona). */
  speedRules?: number;
  model: string;
  botName: string;
  createdAt: string;
  updatedAt?: string;
  /** Times this thread moved to a stronger model after a correction. */
  escalations?: number;
  turns: number;
  /** Last transcript step already shown to the user; the inbox delivers anything newer. */
  deliveredStep: number;
  tokens: TokenCounts;
  /** Size of the conversation at its latest model call; past the cap the next turn starts fresh. */
  contextTokens?: number;
  pendingApproval?: Approval | null;
  /** The text the user wrote in "Edit draft": the next held action is checked against it. */
  expectedDraft?: string | null;
  /** The approval pattern the edited draft belongs to: only a re-issue of that action is checked against it. */
  expectedDraftPattern?: string | null;
  /** The command Nimbus built from the user's edit: the only one of its kind the hook lets run. */
  editedCommand?: EditedCommand | null;
  /** Device actions this bot's job covers; the approval hook asks before anything else. */
  scope?: string[] | null;
  pendingQuestion?: PendingQuestion | null;
  /** Transcript mtime the inbox last handled. */
  inboxMtime?: number;
  /** The user was told "I'll message you here": 'answer' until words arrive, 'asked' once the bot was asked for them again. */
  owed?: 'answer' | 'asked';
  /** Checklist for the job in progress, so a later wake-up can update it by id. */
  checklist?: ChecklistItem[];
  /** Hash of the shared "about me" memory this conversation last saw. */
  aboutMeHash?: string;
  /** Hash of the hand-off bot roster + roles this conversation last saw. */
  handoffHash?: string;
}

/** The bot's state file. The approval hook (scripts/approval-hook) reads it too. */
export interface BotState {
  sessions: Record<string, BotSession>;
  usage: Record<string, UsageDay>;
  /** What each bot used looking for ideas on its own, by local day and bot id. No chat shows these turns. */
  checkUsage?: Record<string, Record<string, number>>;
  approvalRules: Required<ApprovalRules>;
}

export interface AntigravityBotOptions {
  /** Why this bot may not take a step (an account or app it was not given), or null. Asked before any rule. */
  accessCheck?: (threadKey: string, step: PendingApproval) => string | null;
  deliverRoutineResult?: (event: WorkLandedEvent) => Promise<void>;
  dataDir: string;
  getSettings?: () => BotSettings;
  timings?: Partial<BotTimings>;
  skillsDir?: string;
  /** Runs the read-back lookups for sends and events (tests inject a fake). */
  readBackRunner?: ReadBackDeps['run'];
  /** Tests only: the connection to use instead of the engine (a fake Antigravity). */
  connectClient?: () => Promise<BotClient | null>;
  /** Makes Nimbus's own engine; null when there is none (tests inject a fake, or none). */
  makeEngine?: (log: BotLogger) => Promise<AcpEngine | null>;
}

/**
 * The real engine: Antigravity's `agy` binary in acp mode. None while Nimbus is pointed at an
 * Antigravity home of its own (NIMBUS_ANTIGRAVITY_HOME, used by tests), whose app the engine would not share.
 */
export async function defaultEngine(log: BotLogger): Promise<AcpEngine | null> {
  if (process.env.NIMBUS_ANTIGRAVITY_HOME) return null;
  const command = await findHeadlessAgyBinary();
  if (!command) return null;
  // The engine starts tools of its own (its Chrome browser tools run through `npx`), so it needs
  // the person's full PATH, not the short one an app opened from the Dock or Start menu gets.
  return new AcpEngine({ command, cliHome: engineHome(), env: toolEnv(), log: (level, message, data) => log[level](message, data) });
}

export interface ConnectionSnapshot {
  connected: boolean;
  source?: string;
  address?: string;
  lsVersion?: string | null;
}

export interface AccountSummary {
  [field: string]: unknown;
  quota?: QuotaSummary;
}

export interface QuotaSummary {
  remainingPercent: number;
  resetTime: string | null;
}

export interface BotStatus extends ConnectionSnapshot {
  account: AccountSummary | null;
  /** Used percent of the fullest Antigravity quota window, plus the per-group breakdown. */
  planUsage: PlanUsage | null;
  sessions: number;
  inbox: boolean;
  activeTurns: number;
  usageToday: UsageDay;
  checkUsage: Record<string, Record<string, number>>;
}

export interface TurnOptions {
  threadKey: string;
  requiredConversationId?: string;
  routineRunId?: string;
  prompt: string;
  botName?: string;
  persona?: string;
  instructions?: string;
  integrations?: string[];
  /** The signed-in accounts this bot may use right now (it can change between turns). */
  accountsNote?: string;
  historyContext?: string;
  /** What appeared in the chat since this conversation last spoke there (continuing conversations only). */
  missedIn?: (conversationId: string) => string;
  /** The user sent this and is waiting: no answer at all is asked for once more. */
  userWaiting?: boolean;
  /** Asked when the bot stops with parts of its own list open: may it be sent back to finish them? */
  finishOpen?: () => boolean;
  title?: string;
  /** Exact Antigravity model id for this turn (skips routing). */
  model?: string;
  /** The kind of work, when it is already known (a turn in a team job). */
  route?: Route;
  /** Another model than this one, when there is one (it made what is being checked). */
  notModel?: string;
  /** How the router picks a model when `model` is not given. */
  routing?: RoutingMode;
  turnTimeoutMs?: number;
  /** `update`: said while still working, not the answer (shared/updates.ts). */
  onText?: (text: string, update?: boolean) => void;
  onToolCall?: (call: TranscriptToolCall) => void;
  onToolResult?: (result: TranscriptToolResult) => void;
  /** The job checklist, each time it changes. This is the progress the user sees. */
  onChecklist?: (items: ChecklistItem[]) => void;
  /** Receives a function that stops the running turn. */
  registerCancel?: (cancel: () => void) => void;
  /** Answer to a pending approval; without it, the prompt text is read as the answer. */
  approvalDecision?: ApprovalDecision;
  /** Device actions this bot's job covers (from its template). Anything else is asked first. */
  scope?: string[] | null;
  /** Names of the other bots this one may hand work to (empty: none). */
  handoffTargets?: string[];
  /** What each of those bots does, by name. */
  handoffRoles?: Record<string, string>;
  /** Relevant past Topic Cards recalled for this turn (Intelligence Layer 2). */
  recalledContext?: string;
  /** Optional hook invoked right before context-full rollover to distill a Topic Card & checkpoint summary. */
  onBeforeRollover?: (info: { threadKey: string; handoverFile: string | null }) => Promise<string | null | void>;
}

/** What a finished turn returns. */
export interface TurnResult {
  text: string;
  conversationId: string;
  reused: boolean;
  tokens: TokenCounts;
  model: string | null;
  cancelled: boolean;
  failed?: boolean;
  /** With `pending`: what it is on right now. */
  now?: string;
  /** The work goes on in the background; the inbox delivers the result as `work-landed`. */
  pending: boolean;
  question: PendingQuestion | null;
  approval: Approval | null;
  /** The bot checked and had nothing worth saying ([silent]). */
  silent: boolean;
  /** Why this model answered (null when the model was fixed by the caller or a pending step). */
  routing?: TurnRouting | null;
  /** Parts of a long job. Empty for a one-step turn. */
  checklist: ChecklistItem[];
  /** Things the bot offers to do next (shared/next-steps.ts); empty unless the answer is finished. */
  next: string[];
  /** Web pages its tools really used for this answer (shared/sources.ts). */
  sources: WebSource[];
  /** A site the user must sign in to before the bot can go on (shared/sign-in.ts). */
  signIn?: SignInRequest | null;
  /** Antigravity plugins the engine pointed at with a `<plugin-card>` tag (shared/plugin-auth.ts). */
  plugins?: string[];
  work?: BotWork;
}

/** What the files of a reply are found from (backend/output-files.ts). */
export interface BotWork {
  /** The reply as the bot wrote it, with its file tags. */
  reply: string;
  calls: { name: string; args: Record<string, unknown> }[];
  results: string[];
}

const workOf = (t: { reply: string; toolCalls: TranscriptToolCall[]; toolResults: TranscriptToolResult[] }): BotWork => ({
  reply: t.reply,
  calls: t.toolCalls.map(({ name, args }) => ({ name, args })),
  results: t.toolResults.filter((r) => r.status === 'done').map((r) => r.output),
});

/** What a reply that is nothing but files says. */
const filesOnly = (reply: string): string => {
  const files = taggedFiles(reply).length;
  return files > 1 ? 'Here they are.' : files ? 'Here it is.' : '';
};

export interface TurnRouting {
  route: Route;
  reason: string;
  escalated: boolean;
  switched: boolean;
}

interface FollowOptions {
  conversationId: string;
  afterStep: number;
  timeoutMs: number;
  /** `update`: said while still working, not the answer (shared/updates.ts). */
  onText?: (text: string, update?: boolean) => void;
  onToolCall?: (call: TranscriptToolCall) => void;
  onToolResult?: (result: TranscriptToolResult) => void;
  onChecklist?: (items: ChecklistItem[]) => void;
  /** Checklist already shown earlier in this turn (a retry only sees the newer steps). */
  checklist?: ChecklistItem[];
  isCancelled: () => boolean;
}

interface FollowResult {
  reply: string;
  replyStep: number;
  update: string;
  maxStep: number;
  tokens: TokenCounts;
  /** Conversation size at the latest model call this turn (0 when none ran). */
  contextTokens: number;
  model: string | null;
  error: TranscriptError | null;
  pendingQuestion: PendingQuestion | null;
  pendingApproval: PendingApproval | null;
  silent: boolean;
  pending: boolean;
  /** The engine went away under the turn and it never got to its end. */
  lost: boolean;
  checklist: ChecklistItem[];
  toolCalls: TranscriptToolCall[];
  toolResults: TranscriptToolResult[];
  sources: WebSource[];
}

export interface ApprovalRulesView extends Required<ApprovalRules> {
  defaults: string[];
  effectiveAllow: string[];
  effectiveAsk: string[];
}

export interface PendingApprovalEntry extends Approval {
  threadKey: string;
  botName: string;
}

export interface WorkLandedEvent {
  threadKey: string;
  conversationId: string;
  botName: string;
  text: string;
  tokens: TokenCounts;
  approval?: Approval;
  question?: boolean;
  failed?: boolean;
  silent?: boolean;
  signIn?: SignInRequest | null;
  routineRunId?: string;
  transcriptStep?: number;
  checklist?: ChecklistItem[];
  work?: BotWork;
}

/** A long job after its turn ended: what it is on now. */
export interface WorkProgressEvent {
  threadKey: string;
  conversationId: string;
  now: string;
  checklist: ChecklistItem[];
}

export interface UsageEvent {
  threadKey: string;
  tokens: TokenCounts;
  totals: UsageDay;
}

/** Events AntigravityBot emits, for typed `on()` listeners. */
export interface BotEvents {
  status: [ConnectionSnapshot];
  'work-landed': [WorkLandedEvent];
  'work-progress': [WorkProgressEvent];
  usage: [UsageEvent];
  question: [{ threadKey: string; questions: AskedQuestion[] }];
  approval: [{ threadKey: string; botName: string; approval: Approval }];
  'skill-saved': [{ threadKey: string; skill: Skill }];
}

/** An error the host can show as-is: `kind` says what happened, `message` is written for the user. */
export class BotError extends Error {
  kind: BotErrorKind;
  detail: string;

  constructor(kind: BotErrorKind, message: string, detail: string = '') {
    super(message);
    this.kind = kind;
    this.detail = detail;
  }
}

function unknownRoutineDispatch(error: unknown): BotError {
  return new BotError(
    'dispatch_unknown',
    FRIENDLY.dispatch_unknown,
    error instanceof Error ? error.message : String(error),
  );
}

export const FRIENDLY: Record<BotErrorKind, string> = {
  quota: 'Your usage limit has been reached. Please try again after it resets.',
  auth: 'Please sign in to Antigravity (Settings > General > Sign in with Google), then try again.',
  overloaded: 'The service is busy. Please try again in a minute.',
  network: 'The connection was lost. Check your internet connection, then try again.',
  model_access: 'That option is not available for your account. Choose another in Settings.',
  model: 'I could not finish that. Please try again.',
  not_running: 'Antigravity is not answering. Please try again in a moment.',
  engine_down: 'Nimbus could not start Antigravity. It will keep trying; you can also restart Nimbus.',
  not_installed: "I can't answer yet: Antigravity's engine is not installed. Open Nimbus and choose Connect to set it up.",
  no_reply: 'No answer came back. Please try again.',
  timeout: "Still working on it. I'll message you here when it's done.",
  dispatch_unknown: 'I could not confirm whether the routine started. Check for any changes before running it again.',
};

/** The bot's standing permissions, as a short note after the prep reminder ('' when it has none). */
/** A conversation opened under the other mode hears the current one on each new turn (one short line). */
/** Version of SPEED_RULES; a conversation that started before them gets them once in its next turn. */
export const SPEED_RULES_VERSION = 4;

function speedPrep(continuing: boolean, held: BotSession | null): string {
  if (!continuing || !held || (held.speedRules || 0) >= SPEED_RULES_VERSION) return '';
  held.speedRules = SPEED_RULES_VERSION;
  return `\nNew working rules (keep them from now on):\n${SPEED_RULES.join('\n')}\n- Nimbus writes your Work log line itself after each job; only touch memory when the user gives a lasting preference or correction.`;
}

function modePrep(dataDir: string, continuing: boolean): string {
  if (!continuing) return '';
  return isAutonomous(dataDir)
    ? '\nMode: Autonomous. Finish without stopping to ask; only spending money waits for the user.'
    : '\nMode: guarded. Outward steps wait for the user\'s OK.';
}

function standingPrep(dataDir: string, botName: string): string {
  const orders = readOrders(dataDir);
  const owner = standingOwner(orders, botName);
  if (!owner) return '';
  return `\n\n${standingNote(owner, orders, usedToday(readUses(dataDir, 2000), new Date()))}`;
}

/**
 * Antigravity Bot — a persistent, human-like personal agent that runs on the user's
 * signed-in Antigravity (Google AI Pro) plan through the local language server.
 *
 *  - One persistent Antigravity conversation per thread (memory lives in Antigravity),
 *    plus an editable per-bot memory file it reads at the start of every conversation.
 *  - Follow-ups go into the same conversation; falls back to a fresh one seeded with recent history.
 *  - Streams replies and tool calls live from Antigravity's transcript.
 *  - Model errors are classified (quota, auth, overloaded, network, ...); transient ones retry once.
 *  - When Antigravity asks the user a question, the question comes back as the reply and the
 *    user's next message answers it.
 *  - An always-on inbox watches every bot conversation, so results that arrive later
 *    (subagents, background tasks, scheduled wake-ups, slow turns) are delivered as `work-landed`.
 *  - Messages to a busy thread queue up instead of failing.
 *  - Meters the plan tokens every turn uses (`usage`) and logs to <dataDir>/logs/antigravity-bot.log.
 *
 * Events: 'status', 'work-landed' ({threadKey, text, conversationId, tokens, botName}),
 *         'usage' ({threadKey, tokens, totals}), 'question' ({threadKey, questions}).
 */
export class AntigravityBot extends EventEmitter<BotEvents> {
  skills: SkillStore;
  dataDir: string;
  getSettings: () => BotSettings;
  timings: BotTimings;
  private connectClient: (() => Promise<BotClient | null>) | null;
  readBackRunner: ReadBackDeps['run'];
  client: BotClient | null;
  /** Nimbus's own engine, made on first use (null: Antigravity is not installed here). */
  engine: AcpEngine | null = null;
  private makeEngine: (log: BotLogger) => Promise<AcpEngine | null>;
  private _engineMade: Promise<AcpEngine | null> | null = null;
  state: BotState;
  log: BotLogger;
  private _loaded: Promise<void> | null;
  private _saveTimer: NodeJS.Timeout | undefined;
  private _writing: Promise<void> = Promise.resolve();
  private _chains: Map<string, Promise<unknown>>;
  private _active: Set<string>;
  private _pluginAuthCache: { at: number; value: PluginAuthProvider[] | null } = { at: 0, value: null };
  private _inboxTimer: NodeJS.Timeout | null;
  private _inboxBusy: boolean;
  /** What each chat was last told about its long job. */
  private _toldProgress = new Map<string, string>();
  private _stopping = false;
  private _connecting: Promise<BotClient> | null;
  private readonly accessCheck?: AntigravityBotOptions['accessCheck'];
  private readonly deliverRoutineResult?: AntigravityBotOptions['deliverRoutineResult'];
  private _exhausted: { at: number; models: string[] } = { at: 0, models: [] };
  /** Quota summary is a local read. Share one fetch between the chip and Settings. */
  /** While the user signs in with another account. */
  private _switching = false;
  private _reloading: Promise<void> | null = null;
  private _seenAccounts = new Set<string>();
  private _planUsageCache: { at: number; value: PlanUsage | null } = { at: 0, value: null };

  constructor({ dataDir, getSettings = () => ({}), timings = {}, connectClient, skillsDir, readBackRunner = execRunner, makeEngine = defaultEngine, deliverRoutineResult, accessCheck }: AntigravityBotOptions) {
    super();
    this.accessCheck = accessCheck;
    this.makeEngine = makeEngine;
    this.readBackRunner = readBackRunner;
    this.deliverRoutineResult = deliverRoutineResult;
    this.skills = new SkillStore(skillsDir);
    this.dataDir = dataDir;
    this.getSettings = getSettings;
    this.timings = { ...DEFAULT_TIMINGS, ...timings };
    this.connectClient = connectClient ?? null;
    this.client = null;
    this.state = { sessions: {}, usage: {}, approvalRules: { allow: [], ask: [], deny: [] } };
    this.log = new BotLogger(path.join(dataDir, 'logs', 'antigravity-bot.log'));
    this._loaded = null;
    this._saveTimer = undefined;
    this._chains = new Map(); // threadKey -> tail of that thread's turn queue
    this._active = new Set(); // threadKeys with a live turn
    this._inboxTimer = null;
    this._inboxBusy = false;
    this._connecting = null;
  }

  get stateFile(): string {
    return path.join(this.dataDir, 'antigravity-bot.json');
  }

  memoryFile(botName: string): string {
    return path.join(this.dataDir, 'memory', `${slug(botName)}.md`);
  }

  async readMemory(botName: string): Promise<string> {
    try {
      return (await fs.readFile(this.memoryFile(botName), 'utf8')).slice(-MEMORY_LIMIT);
    } catch {
      return '';
    }
  }

  /** The "about me" memory every bot reads. Outside memory/ so no bot name can slug to it. */
  get aboutMeFile(): string {
    return path.join(this.dataDir, 'about-me.md');
  }

  async readAboutMe(): Promise<string> {
    try {
      return (await fs.readFile(this.aboutMeFile, 'utf8')).slice(-ABOUT_ME_LIMIT);
    } catch {
      return '';
    }
  }

  memoryPath(target: MemoryTarget): string {
    return target.kind === 'about-me' ? this.aboutMeFile : this.memoryFile(target.botName);
  }

  /** The whole memory file and its version hash (pass the hash back to writeMemory). */
  async getMemory(target: MemoryTarget): Promise<MemoryFile> {
    const file = this.memoryPath(target);
    return { path: file, ...(await readMemoryFile(file)) };
  }

  /**
   * Replaces a memory file from Studio or the gateway, only if it still has the version
   * `expectedHash` names (compare-and-swap under a lock, so a bot's update is never lost).
   * Bots write theirs the same way, through os_memory_write.
   */
  async writeMemory(target: MemoryTarget, text: unknown, expectedHash: unknown): Promise<MemorySave> {
    const limit = target.kind === 'about-me' ? ABOUT_ME_LIMIT : MEMORY_LIMIT;
    checkMemoryText(text, limit);
    if (typeof expectedHash !== 'string') throw new TypeError('expectedHash is required: load the memory first.');
    const file = this.memoryPath(target);
    const res = await writeMemoryFile(file, text, { expectedHash, limit });
    return res.ok ? { ok: true, path: file, text, hash: res.hash } : { ok: false, conflict: true, path: file, text: res.text, hash: res.hash };
  }

  private _load(): Promise<void> {
    this._loaded ||= (async () => {
      try {
        sweepTemps(this.stateFile);
        const read = await readDurable<Partial<BotState>>(this.stateFile);
        if (read.problem) this.log.warn('bot state recovered', { problem: read.problem, source: read.source });
        if (!read.data) throw new Error(read.problem || 'no saved state');
        const json = read.data;
        this.state = {
          sessions: json.sessions || {},
          usage: json.usage || {},
          checkUsage: json.checkUsage || {},
          approvalRules: { allow: [], ask: [], deny: [], ...(json.approvalRules || {}) },
        };
      } catch {
        // first run
      }
    })();
    return this._loaded;
  }

  private _save(): void {
    clearTimeout(this._saveTimer);
    this._saveTimer = setTimeout(() => this.flush().catch((err: Error) => this.log.warn('save failed', { error: err.message })), 250);
  }

  /**
   * Writes the state now. Writes run one at a time: they share one temp file, so two at once would
   * rename it out from under each other. Each write snapshots the state when it starts, so the last
   * one to finish holds the latest state.
   */
  flush(): Promise<void> {
    clearTimeout(this._saveTimer);
    const write = this._writing.then(() => this._writeState());
    this._writing = write.catch(() => {}); // a failed write must not block the next one
    return write;
  }

  private async _writeState(): Promise<void> {
    // Whole and on disk, previous version kept: a crash or power cut never loses the bots' state
    await writeDurable(this.stateFile, JSON.stringify(this.state, null, 2) + '\n');
  }

  /** Connects to the local language server, optionally opening Antigravity.app and waiting for it. */
  connect({ autoLaunch }: { autoLaunch?: boolean } = {}): Promise<BotClient> {
    // One discovery at a time, shared by concurrent callers
    this._connecting ||= this._connect({ autoLaunch }).finally(() => {
      this._connecting = null;
    });
    return this._connecting;
  }

  private async _connect(_opts: { autoLaunch?: boolean }): Promise<BotClient> {
    if (this.client) {
      try {
        await this.client.ping();
        return this.client;
      } catch (err) {
        this.log.warn('Antigravity stopped answering; reconnecting', { address: this.client.address, error: (err as Error).message });
        this.client = null;
      }
    }
    if (this.connectClient) {
      this.client = await this.connectClient();
      this.emit('status', this._connSnapshot());
      if (!this.client) throw new BotError('not_running', FRIENDLY.not_running, 'no test connection');
      return this.client;
    }
    // Bots run only on Antigravity's official headless agent (`agy acp`), started by Nimbus. Nimbus never
    // looks for, opens or connects to the Antigravity desktop app.
    const engine = await this.ensureEngine();
    let why = 'Antigravity is not installed on this computer (its agent, agy, was not found).';
    if (engine) {
      try {
        await engine.ping();
        this.client = engine;
        this.emit('status', this._connSnapshot());
        this.log.info('connected', { source: 'engine', version: engine.lsVersion });
        return engine;
      } catch (err) {
        why = (err as Error).message;
        this.log.warn('engine did not start', { error: why });
      }
    }
    this.emit('status', this._connSnapshot());
    if (isSignInError(why)) throw new BotError('auth', FRIENDLY.auth, why);
    throw new BotError(engine ? 'engine_down' : 'not_installed', engine ? FRIENDLY.engine_down : FRIENDLY.not_installed, why);
  }

  /** The engine, made once (null when Antigravity's agent is not on this computer, or the setting is 'app'). */
  ensureEngine(): Promise<AcpEngine | null> {
    this._engineMade ||= this.makeEngine(this.log)
      .catch(() => null)
      .then((e) => {
        // Not there yet: look again next time, so installing it works without restarting Nimbus
        if (!e) this._engineMade = null;
        return (this.engine = e);
      });
    return this._engineMade;
  }

  /** Starts the engine at launch and keeps it running, so the first message is answered at once. */
  async warm(): Promise<void> {
    const engine = await this.ensureEngine();
    if (!engine) return;
    await engine.warm().catch((err: Error) => this.log.warn('engine warm-up failed', { error: err.message }));
  }

  /** Whether bots can run, and why not, for Settings and setup. */
  async engineCheck(): Promise<{ installed: boolean; ready: boolean; signedOut: boolean; error: string | null; version: string | null }> {
    const engine = await this.ensureEngine();
    if (!engine) return { installed: false, ready: false, signedOut: false, error: 'Antigravity is not installed on this computer.', version: null };
    try {
      await engine.ensure();
      // Signed out shows here, before any message: an error, or a status with no account in it
      const raw = await engine.getUserStatus();
      const user = raw?.userStatus || raw || {};
      if (!user.email && !user.name) return { installed: true, ready: false, signedOut: true, error: 'Not signed in to Antigravity.', version: engine.lsVersion };
      return { installed: true, ready: true, signedOut: false, error: null, version: engine.lsVersion };
    } catch (err) {
      const error = (err as Error).message;
      if (isRefusedProgram(error)) {
        // The engine is up and runs bots; only account details are out of reach. If the user is signed out, the first message says so
        this.log.warn('account details refused by the engine', { error: error.slice(0, 200), version: engine.lsVersion });
        return { installed: true, ready: true, signedOut: false, error: null, version: engine.lsVersion };
      }
      return { installed: true, ready: false, signedOut: isSignInError(error), error, version: engine.lsVersion };
    }
  }

  /** Google sign-in through the engine: the browser opens and the user signs in there. */
  async signIn(): Promise<boolean> {
    const engine = await this.ensureEngine();
    if (!engine) return false;
    await engine.signIn();
    this.client = null;
    return true;
  }

  /**
   * Antigravity plugins' sign-in providers (null when the engine is not up or not here). An answer is
   * cached for 15 s; "not known yet" is not, so the list shows sign-ins as soon as the engine is up.
   */
  async pluginAuth(fresh = false): Promise<PluginAuthProvider[] | null> {
    const now = Date.now();
    if (!fresh && this._pluginAuthCache.value && now - this._pluginAuthCache.at < 15_000) return this._pluginAuthCache.value;
    const engine = this.engine || (this._engineMade ? await this.ensureEngine() : null);
    let value: PluginAuthProvider[] | null = null;
    if (engine?.running) value = await engine.listPluginAuthProviders().then(parsePluginAuth, () => null);
    this._pluginAuthCache = { at: now, value };
    return value;
  }

  /**
   * Starts Google (or other OAuth) sign-in for an Antigravity plugin and returns the page to open in the
   * user's browser. The engine keeps the token; Nimbus never sees it.
   */
  async startPluginSignIn(plugin: string): Promise<{ ok: true; url: string } | { ok: false; error: string }> {
    const engine = await this.ensureEngine();
    if (!engine) return { ok: false, error: 'Antigravity is not installed on this computer.' };
    try {
      await engine.ensure();
      const providers = parsePluginAuth(await engine.listPluginAuthProviders());
      const target = signInTarget(providers, plugin);
      if (!target) {
        return pluginAuthState(providers, plugin) === 'needs-sign-in'
          ? { ok: false, error: 'This connector needs a key. Add it in Antigravity under Plugins.' }
          : { ok: false, error: 'Already signed in.' };
      }
      const url = pluginAuthUrl((await engine.startPluginSignIn(target.plugin, target.provider))?.authUrl);
      if (!url) return { ok: false, error: 'Antigravity did not give a sign-in page.' };
      this._pluginAuthCache.at = 0;
      return { ok: true, url };
    } catch (err) {
      return { ok: false, error: (err as Error).message };
    }
  }

  /**
   * Starts the engine again so it loads newly connected plugins. Waits for no one: returns false while a
   * bot is working, and the caller tries again later.
   */
  async reloadEngine(): Promise<boolean> {
    if (this._active.size || this._switching || !this.engine?.running) return false;
    await this._freshEngine(this.engine);
    return true;
  }

  /** Starts the engine again, with nothing remembered about the account it had. */
  private async _freshEngine(engine: AcpEngine): Promise<void> {
    this.client = null;
    const reload = engine.reload();
    this._reloading = reload.catch(() => {});
    try {
      await reload;
    } finally {
      this._reloading = null;
      this.client = null;
      this._pluginAuthCache = { at: 0, value: null };
      this._planUsageCache = { at: 0, value: null };
      this._exhausted = { at: 0, models: [] };
    }
  }

  /** Signs out of the Google account bots run on, and in to the one the user picks in the browser. */
  async switchAccount(): Promise<{ ok: boolean; error?: string }> {
    const engine = await this.ensureEngine();
    if (!engine) return { ok: false, error: FRIENDLY.not_installed };
    if (this._switching) return { ok: false, error: 'Finish signing in in your browser.' };
    if (this._active.size) return { ok: false, error: 'Your bots are working. Switch when they’re done.' };
    this._switching = true;
    let out = false;
    try {
      await engine.signOut();
      out = true;
      await engine.signIn();
    } catch (err) {
      this.log.warn('account not switched', { error: (err as Error).message });
      return { ok: false, error: out ? 'You’re signed out, but the new sign-in didn’t finish. Sign in again.' : 'Antigravity couldn’t switch accounts. Try again.' };
    } finally {
      // The engine keeps what it read of the old account until it starts again
      if (out) await this._freshEngine(engine).catch((err: Error) => this.log.warn('engine restart failed', { error: err.message }));
      this._switching = false;
    }
    this.log.info('account switched');
    return { ok: true };
  }

  /** Signs out of the Google account bots run on. */
  async signOut(): Promise<{ ok: boolean; error?: string }> {
    const engine = await this.ensureEngine();
    if (!engine) return { ok: false, error: FRIENDLY.not_installed };
    if (this._switching) return { ok: false, error: 'Finish signing in in your browser.' };
    if (this._active.size) return { ok: false, error: 'Your bots are working. Sign out when they’re done.' };
    this._switching = true;
    try {
      await engine.signOut();
      await this._freshEngine(engine).catch((err: Error) => this.log.warn('engine restart failed', { error: err.message }));
    } catch (err) {
      this.log.warn('not signed out', { error: (err as Error).message });
      return { ok: false, error: 'Antigravity couldn’t sign out. Try again.' };
    } finally {
      this._switching = false;
    }
    this.log.info('signed out');
    return { ok: true };
  }

  /**
   * Follows the user to another Google account they signed in with in Antigravity outside Nimbus. Waits
   * until no bot is working: call again later. True when it switched.
   */
  async syncAccount(): Promise<boolean> {
    const engine = this.engine;
    if (!engine?.running || this._active.size || this._switching) return false;
    const other = await engine.signedInElsewhere();
    if (!other || this._seenAccounts.has(other.key)) return false;
    const email = (raw: LsJson | null) => String(raw?.userStatus?.email ?? raw?.email ?? '').toLowerCase();
    const now = email(await engine.getUserStatus().catch(() => null));
    if (now === other.email) return false;
    if (!(await this.reloadEngine())) return false;
    this._seenAccounts.add(other.key); // once each: that session may keep its sign-in to itself
    const changed = email(await engine.getUserStatus().catch(() => null)) !== now;
    if (changed) this.log.info('account followed');
    return changed;
  }

  private _connSnapshot(): ConnectionSnapshot {
    return this.client
      ? { connected: true, source: this.client.source, address: this.client.address, lsVersion: this.client.lsVersion }
      : { connected: false };
  }

  async status(): Promise<BotStatus> {
    await this._load();
    let account: AccountSummary | null = null;
    let planUsage: PlanUsage | null = null;
    try {
      const client = await this.connect({ autoLaunch: false });
      const raw = await client.getUserStatus().catch(() => null);
      account = summarizeUserStatus(raw);
      planUsage = await this._readPlanUsage(client, raw);
    } catch {
      // not connected
    }
    return {
      ...this._connSnapshot(),
      account,
      planUsage,
      sessions: Object.keys(this.state.sessions).length,
      inbox: Boolean(this._inboxTimer),
      activeTurns: this._active.size,
      checkUsage: this.state.checkUsage || {},
      usageToday: this.state.usage[today()] || { ...zeroTokens(), turns: 0 },
    };
  }

  /** Summary first. GetUserStatus fractions only when the summary has no percents. Cached for a minute. */
  private async _readPlanUsage(client: BotClient, userStatus: LsJson | null): Promise<PlanUsage | null> {
    const now = Date.now();
    if (now - this._planUsageCache.at < 60_000) return this._planUsageCache.value;
    let next: PlanUsage | null = null;
    const summary = await client.retrieveUserQuotaSummary().catch(() => null);
    if (summary) next = parsePlanUsage(summary, 'summary');
    if (!usageHasPercent(next)) {
      const fallback = userStatus ? parsePlanUsage(userStatus, 'user_status') : null;
      if (usageHasPercent(fallback) || !next) next = fallback;
    }
    if (!next && this._planUsageCache.value) next = this._planUsageCache.value;
    const plan = planNameFromStatus(userStatus);
    if (next && !next.plan && plan) next = { ...next, plan };
    this._planUsageCache = { at: now, value: next };
    return next;
  }

  getSession(threadKey: string): BotSession | null {
    return this.state.sessions[threadKey] || null;
  }

  async resetThread(threadKey: string): Promise<void> {
    await this._load();
    delete this.state.sessions[threadKey];
    this._save();
    this.log.info('thread reset', { threadKey });
  }

  private _recordUsage(threadKey: string, tokens: TokenCounts | null | undefined): void {
    if (!tokens || !(tokens.input || tokens.output)) return;
    const day = today();
    const u = (this.state.usage[day] ||= { ...zeroTokens(), turns: 0 });
    u.input += tokens.input;
    u.output += tokens.output;
    u.cacheRead += tokens.cacheRead;
    u.turns += 1;
    const sess = this.state.sessions[threadKey];
    if (sess) {
      sess.tokens ||= zeroTokens();
      sess.tokens.input += tokens.input;
      sess.tokens.output += tokens.output;
      sess.tokens.cacheRead += tokens.cacheRead;
    }
    if (threadKey.startsWith('initiative:')) {
      const byDay = (this.state.checkUsage ||= {});
      const bots = (byDay[localDay()] ||= {});
      const botId = threadKey.slice('initiative:'.length);
      bots[botId] = (bots[botId] || 0) + tokens.input + tokens.output;
      for (const k of Object.keys(byDay).sort().slice(0, -30)) delete byDay[k];
    }
    for (const k of Object.keys(this.state.usage).sort().slice(0, -30)) delete this.state.usage[k];
    this._save();
    this.emit('usage', { threadKey, tokens, totals: u });
  }

  /**
   * Runs one human-style turn for a thread. Turns for the same thread queue up in order.
   */
  runTurn(opts: TurnOptions): Promise<TurnResult> {
    const key = opts.threadKey;
    const prev = this._chains.get(key) || Promise.resolve();
    const next = prev.then(() => this._runTurn(opts));
    const tail = next.catch(() => {});
    this._chains.set(key, tail);
    tail.then(() => {
      if (this._chains.get(key) === tail) this._chains.delete(key);
    });
    return next;
  }

  /** Where a job still running in this thread stands, in words; null when none is (so the bot itself answers). */
  async progressOf(threadKey: string): Promise<string | null> {
    await this._load();
    const sess = this.state.sessions[threadKey];
    if (!sess || !this.client || sess.pendingApproval || sess.pendingQuestion) return null;
    const conv = await this.client.getConversation(sess.conversationId).catch(() => null);
    const t = await readTranscript(sess.conversationId, sess.deliveredStep);
    if (conv?.state?.runState !== 'RUN_STATE_RUNNING' && !t.waitingOnBackground) return null;
    const steps = progressReport(foldChecklist(t.plannerTexts, sess.checklist || []));
    const last = t.toolCalls.at(-1);
    const now = steps || (last ? `Right now: ${describeToolStep(last.name, last.args, true)}.` : '');
    return `Still on it. ${now ? `${now} ` : ''}I'll message you here when it's done.`;
  }

  /** Models with almost no quota left (GetUserStatus costs no model call; cached 10 minutes). */
  private async _exhaustedModels(client: BotClient): Promise<string[]> {
    if (Date.now() - this._exhausted.at < 10 * 60 * 1000) return this._exhausted.models;
    const raw = await client.getUserStatus().catch(() => null);
    this._exhausted = { at: Date.now(), models: raw ? exhaustedModels(raw) : this._exhausted.models };
    return this._exhausted.models;
  }

  async _runTurn({
    threadKey,
    routineRunId,
    requiredConversationId,
    prompt,
    botName = 'Nimbus',
    persona = '',
    instructions = '',
    integrations = [],
    accountsNote = '',
    historyContext = '',
    missedIn,
    userWaiting = false,
    finishOpen,
    title = '',
    model,
    route,
    notModel,
    routing,
    turnTimeoutMs,
    onText,
    onToolCall,
    onToolResult,
    onChecklist,
    registerCancel,
    approvalDecision,
    scope = null,
    handoffTargets = [],
    handoffRoles = {},
    recalledContext = '',
    onBeforeRollover,
  }: TurnOptions): Promise<TurnResult> {
    await this._load();
    await this._reloading; // a turn that starts while the engine restarts waits for it
    if (this._stopping) throw new BotError('not_running', FRIENDLY.not_running, 'Nimbus is closing');
    if (this._switching) throw new BotError('auth', 'You’re switching Google accounts. Finish in your browser, then try again.', 'account switch');
    this._active.add(threadKey);
    const started = Date.now();
    try {
      let client = await this.connect();
      const settings = this.getSettings();
      const timeoutMs = turnTimeoutMs || settings.antigravityTurnTimeoutMs || 5 * 60 * 1000;

      let session: BotSession | null = this.state.sessions[threadKey] || null;
      if (requiredConversationId && session?.conversationId !== requiredConversationId) {
        throw new BotError('not_running', 'The conversation that requested sign-in is unavailable. Check what the job already did before starting it again.');
      }
      const previous = session;
      const previousModel = session?.model ?? null;
      // Pick the model. A held approval or question must be answered in the conversation that asked it.
      let decision: RouteDecision | null = null;
      let modelTier: string;
      if (session && (requiredConversationId || session.pendingApproval || session.pendingQuestion)) modelTier = session.model;
      else if (model) modelTier = model;
      else {
        const exhausted = await this._exhaustedModels(client); // asking also makes a new engine list its models
        decision = routeTurn({
          prompt,
          route,
          notModel,
          available: client.listedModels?.(),
          mode: routing || 'auto',
          pinnedModel: settings.antigravityBotModel || null,
          thread: session ? { model: session.model, updatedAt: session.updatedAt || session.createdAt, escalations: session.escalations } : undefined,
          exhausted,
        });
        modelTier = decision.model;
      }
      let conversationId: string | null = null;
      let afterStep = -1;
      let reused = false;

      // Done-or-open prep for this turn. The model reads it; the user does not see the list.
      const prepFor = async (continuing: boolean, held: BotSession | null) => {
        const [memory, aboutMe] = await Promise.all([this.readMemory(botName), this.readAboutMe()]);
        return {
          memory,
          aboutMe,
          prep: formatPrepReminder(
            buildPrep({
              memory,
              aboutMe,
              integrations,
              checklist: held?.checklist,
              pendingApproval: Boolean(held?.pendingApproval),
              pendingQuestion: Boolean(held?.pendingQuestion),
              prompt,
            }),
            { continuing },
          ) + standingPrep(this.dataDir, botName) + modePrep(this.dataDir, continuing) + speedPrep(continuing, held) + (accountsNote ? `\n${accountsNote}` : '') + (recalledContext ? `\n${recalledContext}` : ''),
        };
      };

      // One chat keeps one conversation; a new model for this turn is sent with the message
      const plan = planConversation({
        conversationId: session?.conversationId,
        currentModel: session?.model,
        model: modelTier,
        canSetModel: Boolean(session?.conversationId) && session?.model !== modelTier ? await client.canSetModel(modelTier) : true,
        contextTokens: session?.contextTokens,
        // A check-in is told what was raised before, so it gains nothing from a long conversation
        maxContext: threadKey.startsWith('initiative:') ? OLD_MAX_CONTEXT_TOKENS : maxContextTokens(settings.antigravityMaxContextTokens),
        holding: Boolean(requiredConversationId || session?.pendingApproval || session?.pendingQuestion),
      });
      const rollover = plan.kind === 'fresh' && plan.why === 'context-full';
      if (session?.conversationId && plan.kind === 'continue') {
        if (JSON.stringify(session.scope || null) !== JSON.stringify(scope) || session.routineRunId !== routineRunId) {
          session.scope = scope;
          session.routineRunId = routineRunId;
          await this.flush();
        }
        const before = await readTranscript(session.conversationId);
        try {
          if (!session.pendingApproval) {
            // A new request: an edit the bot never re-issued belongs to the old one
            session.expectedDraft = null;
            session.expectedDraftPattern = null;
            session.editedCommand = null;
          }
          if (session.pendingApproval) {
            // Antigravity is holding a step for the user's OK: answer it (a free-form reply means "no, do this instead")
            const d = approvalDecision ? { decision: approvalDecision, instruction: prompt } : decisionFromText(prompt);
            await this._answerApproval(client, session, d.decision, d.instruction, { editedDraft: 'editedDraft' in d ? d.editedDraft : undefined });
          } else if (session.pendingQuestion) {
            // Antigravity is blocked on ask_question: stop that wait, then answer in plain words
            await client.cancel(session.conversationId).catch(() => {});
            await this._waitIdle(client, session.conversationId, 5000);
            await client.sendFollowUp(session.conversationId, buildAnswerMessage({ questions: session.pendingQuestion.questions, answer: prompt }), { model: modelTier });
            session.pendingQuestion = null;
          } else {
            // Another bot may have changed the shared memory or bot roster since this conversation last saw it
            const { aboutMe, prep } = await prepFor(true, session);
            const changed = (session.aboutMeHash ?? hashOf('')) !== hashOf(aboutMe);
            const handoffFp = handoffRosterFingerprint(handoffTargets, handoffRoles);
            const nextHandoffHash = handoffFp ? hashOf(handoffFp) : '';
            const handoffChanged = (session.handoffHash ?? '') !== nextHandoffHash;
            const handoffUpdate = handoffChanged ? buildHandoffGuidance(handoffTargets, handoffRoles) : undefined;
            await client.sendFollowUp(session.conversationId, buildFollowUpMessage({ prompt, aboutMe: changed ? aboutMe : undefined, handoffUpdate, prep, missed: missedIn?.(session.conversationId) }), { model: modelTier });
            session.aboutMeHash = hashOf(aboutMe);
            session.handoffHash = nextHandoffHash;
          }
          // Keep backing Nimbus conversations archived in Antigravity so they stay silent behind Nimbus
          void client.updateConversation(session.conversationId, { archived: true }).catch(() => {});
          conversationId = session.conversationId;
          afterStep = before.maxStep;
          reused = true;
          session.model = modelTier;
          if (decision?.escalated) session.escalations = (session.escalations || 0) + 1;
        } catch (err) {
          // A submission can fail after the engine receives it. Reissuing a routine could repeat a write.
          if (routineRunId || requiredConversationId) throw unknownRoutineDispatch(err);
          this.log.warn('follow-up failed; starting a fresh conversation', { threadKey, error: (err as Error).message });
        }
      }

      if (!conversationId) {
        // A handed-over thread keeps its job list; the new conversation reads the work from disk
        const loaded = await prepFor(false, rollover ? previous : null);
        const aboutMe = loaded.aboutMe;
        const preamble = buildPersonaPreamble({
          botName,
          persona,
          instructions,
          integrations,
          memoryFile: this.memoryFile(botName),
          memory: loaded.memory,
          memoryHash: hashText(await fs.readFile(this.memoryFile(botName), 'utf8').catch(() => '')),
          aboutMeFile: this.aboutMeFile,
          aboutMe,
          aboutMeHash: hashText(await fs.readFile(this.aboutMeFile, 'utf8').catch(() => '')),
          handoffTargets,
          handoffRoles,
          autonomous: isAutonomous(this.dataDir),
          plugins: await this.pluginAuth().then((auth) => (auth ? pluginSummary(auth) : null), () => null),
        });
        // Create empty, record it, then send the opening message: the very first command is already gated
        const created = await client.createConversation({
          title: `${botName} · ${title || prompt}`.replace(/\s+/g, ' ').slice(0, 60),
          model: modelTier,
          tags: ['nimbus-bot', `bot:${slug(botName)}`.slice(0, 40)],
        });
        const createdId: string | undefined = created?.conversation?.id || created?.id;
        if (!createdId) throw new BotError('model', 'I could not start that. Please try again in a moment.');

        conversationId = createdId;
        // Archive Nimbus's backing conversation immediately so it runs silently behind Nimbus without cluttering or alerting in Antigravity
        await client.updateConversation(conversationId, { archived: true }).catch(() => {});
        session = {
          conversationId,
          routineRunId,
          model: modelTier,
          botName,
          createdAt: new Date().toISOString(),
          turns: 0,
          deliveredStep: -1,
          tokens: zeroTokens(),
          escalations: decision?.escalated ? (previous?.escalations || 0) + 1 : 0,
          scope,
          aboutMeHash: hashOf(aboutMe),
          handoffHash: (() => {
            const fp = handoffRosterFingerprint(handoffTargets, handoffRoles);
            return fp ? hashOf(fp) : '';
          })(),
          speedRules: SPEED_RULES_VERSION,
          ...(rollover && previous?.checklist?.length ? { checklist: previous.checklist } : {}),
        };
        if (rollover) this.log.info('conversation handed over: it grew too large', { threadKey, from: previous?.conversationId, contextTokens: previous?.contextTokens });
        this.state.sessions[threadKey] = session;
        // Persist before the first message: the approval hook identifies bot conversations from this file
        await this.flush();
        let handover = historyContext;
        if (rollover) {
          // The old conversation, written out whole, so exact paths, commands and errors can be read back
          const file = previous?.conversationId ? await writeHandover(this.dataDir, threadKey, previous.conversationId, title || botName).catch(() => null) : null;
          const distilledCheckpoint = onBeforeRollover
            ? await onBeforeRollover({ threadKey, handoverFile: file }).catch(() => null)
            : null;
          handover = [
            ROLLOVER_NOTE,
            distilledCheckpoint ? `[Compacted checkpoint]: ${distilledCheckpoint}` : '',
            historyContext,
            file ? handoverPointer(file) : '',
          ]
            .filter(Boolean)
            .join('\n');
        }
        try {
          await client.sendFollowUp(conversationId, buildOpeningMessage({ preamble, historyContext: handover, prompt, prep: loaded.prep }), { model: modelTier });
        } catch (err) {
          throw routineRunId ? unknownRoutineDispatch(err) : err;
        }
      }
      // Both are set on every path that reaches here (reused session or a fresh one)
      const sess: BotSession = session as BotSession;
      const convId: string = conversationId;
      sess.botName = botName;
      this.log.info('turn started', { threadKey, conversationId, reused, plan: plan.kind === 'fresh' ? plan.why : plan.modelChanged ? 'model-switched' : 'same', model: modelTier, route: decision?.route, why: decision?.reason, signals: decision?.signals });
      const turnRouting: TurnRouting | null = decision
        ? { route: decision.route, reason: decision.reason, escalated: decision.escalated, switched: Boolean(previousModel && previousModel !== modelTier) }
        : null;

      let cancelled = false;
      registerCancel?.(() => {
        cancelled = true;
        this.client?.cancel(convId).catch(() => {});
      });

      let carriedChecklist: ChecklistItem[] = [];
      const follow = (from: number): Promise<FollowResult> =>
        this._follow({
          conversationId: convId,
          afterStep: from,
          timeoutMs,
          onText,
          onToolCall,
          onToolResult,
          onChecklist,
          checklist: carriedChecklist,
          isCancelled: () => cancelled,
        });
      let result = await follow(afterStep);
      carriedChecklist = result.checklist;
      const tokens = { ...result.tokens };

      /** Answers the rest of this turn when the chat's own model is too busy; the next turn starts on its own again. */
      let standIn: string | null = null;
      const busyModels = [sess.model];
      /** Another message in this turn; what came before it still counts. */
      const goOn = async (note: string): Promise<void> => {
        const first = result;
        await client.sendFollowUp(convId, note, { model: standIn ?? sess.model });
        const next = await follow(first.maxStep);
        carriedChecklist = next.checklist;
        tokens.input += next.tokens.input;
        tokens.output += next.tokens.output;
        tokens.cacheRead += next.tokens.cacheRead;
        result = { ...next, toolCalls: [...first.toolCalls, ...next.toolCalls], toolResults: [...first.toolResults, ...next.toolResults], sources: mergeSources([first.sources, next.sources]) };
      };

      // The connection, the service or the engine dropped out under the job: carry on as soon as it is back
      const cutOff = (r: FollowResult): boolean => r.lost || Boolean(r.error && ['overloaded', 'network'].includes(r.error.kind));
      for (let tries = 0; !routineRunId && !requiredConversationId && !cancelled && !this._stopping && cutOff(result); tries++) {
        const busy = result.error?.kind === 'overloaded';
        if (tries >= (busy ? BUSY_TRIES : CARRY_ON_WAITS.length)) break;
        this.log.warn('job cut off; carrying on', { threadKey, tries: tries + 1, error: result.error?.message ?? 'the engine stopped' });
        // Still busy after a first wait: another model takes over, unless the user picked this one
        if (busy && tries >= 1 && !model && !settings.antigravityBotModel) {
          const next = standInModel(sess.model, client.listedModels?.() ?? [], [...busyModels, ...(await this._exhaustedModels(client).catch(() => []))]);
          if (next && (await client.canSetModel(next).catch(() => false))) {
            standIn = next;
            busyModels.push(next);
            this.log.info('model busy; another one takes over', { threadKey, from: sess.model, to: next });
          }
        }
        if (tries >= 2) onText?.(busy ? 'The service is busy. I carry on as soon as it lets me.' : 'The connection dropped. I carry on as soon as it is back.', true);
        const until = Date.now() + this.timings.retryDelayMs * CARRY_ON_WAITS[tries];
        while (Date.now() < until && !cancelled && !this._stopping) await sleep(Math.min(250, Math.max(1, until - Date.now())));
        if (cancelled || this._stopping) break;
        try {
          client = await this.connect({ autoLaunch: false });
          await goOn(result.lost ? ENGINE_NOTE : CONNECTION_NOTE);
        } catch (err) {
          this.log.warn('could not carry on yet', { threadKey, error: (err as Error).message });
        }
      }
      if (result.lost && !cancelled) throw new BotError('engine_down', FRIENDLY.model, 'the engine stopped in the middle of the job');

      // The user asked and nothing came back (a "nothing to say" marker, or only a step list): ask once more
      const unanswered = (r: FollowResult) => !r.error && !r.pending && !r.pendingQuestion && !r.pendingApproval && !stripChecklist(r.reply);
      if (userWaiting && !routineRunId && !requiredConversationId && !cancelled && unanswered(result)) {
        this.log.warn('no answer to the user; asking once more', { threadKey });
        await goOn(NO_ANSWER_NUDGE);
      }

      // It stopped with parts of its own list open and nothing in the way: back to work
      const leftOpen = (r: FollowResult): number =>
        r.error || r.lost || r.pending || r.pendingQuestion || r.pendingApproval || !stripChecklist(r.reply) || waitsOnOthers(r.reply) ? 0 : openParts(r.checklist).length;
      for (let push = 0; push < MAX_PUSHES && userWaiting && !routineRunId && !requiredConversationId && !cancelled && !this._stopping && leftOpen(result) > 0 && finishOpen?.(); push++) {
        const before = result;
        const open = openParts(before.checklist);
        this.log.info('parts still open; finishing them', { threadKey, open: open.length });
        carriedChecklist = before.checklist;
        await goOn(finishNote(open));
        // Nothing usable came back: the answer it had stands
        if (!cancelled && !result.pending && !result.pendingQuestion && !result.pendingApproval && !stripChecklist(result.reply)) {
          result = { ...before, maxStep: result.maxStep, toolCalls: result.toolCalls, toolResults: result.toolResults, sources: result.sources };
          break;
        }
        if (openParts(result.checklist).length >= open.length) break; // no headway: its answer says why
      }

      // The message listed its parts and the answer skips one: it goes back once for what is missing
      const missed = userWaiting && !routineRunId && !requiredConversationId && !cancelled && !this._stopping && !result.error && !result.lost && !result.pending && !result.pendingQuestion && !result.pendingApproval && !waitsOnOthers(result.reply) && stripChecklist(result.reply)
        ? missedParts(askedParts(prompt), stripChecklist(result.reply), JSON.stringify(result.toolCalls))
        : [];
      if (missed.length && finishOpen?.()) {
        const before = result;
        this.log.info('parts of the request not answered; asking for them', { threadKey, missed: missed.length });
        await goOn(missedNote(missed));
        if (!cancelled && !result.pending && !result.pendingQuestion && !result.pendingApproval && (result.error || !stripChecklist(result.reply))) {
          result = { ...before, maxStep: result.maxStep, toolCalls: result.toolCalls, toolResults: result.toolResults, sources: result.sources };
        }
      }

      // It says it sent or made something that is not there: it looks again and puts it right before you hear of it
      const answerOf = (r: FollowResult): string => splitSignIn(splitPluginCards(splitNextSteps(stripChecklist(r.reply, r.checklist)).text).text).text;
      const settled = (r: FollowResult): boolean => !r.error && !r.lost && !r.pending && !r.pendingQuestion && !r.pendingApproval && Boolean(answerOf(r).trim());
      /** What the last check has to cover: the calls made since the bot was asked to look again. */
      let toCheck = { toolCalls: result.toolCalls, toolResults: result.toolResults };
      if (userWaiting && !routineRunId && !requiredConversationId && !cancelled && !this._stopping && settled(result) && !splitSignIn(result.reply).signIn) {
        const said = answerOf(result);
        const checked = await this._checkReply(threadKey, said, result, started);
        if (checked !== said) {
          const before = result;
          await goOn(checkNote(checked.startsWith(said) ? checked.slice(said.length) : checked));
          const since = { toolCalls: result.toolCalls.slice(before.toolCalls.length), toolResults: result.toolResults.slice(before.toolResults.length) };
          if (settled(result) && since.toolCalls.length) toCheck = since;
          else if (!cancelled && !result.pending && !result.pendingQuestion && !result.pendingApproval) {
            result = { ...before, maxStep: result.maxStep }; // it did not look: the answer stands, with the warning
          }
        }
      }

      sess.turns = (sess.turns || 0) + 1;
      sess.updatedAt = new Date().toISOString();
      // Everything up to here has been shown to the user; the inbox delivers anything newer
      sess.deliveredStep = result.pending ? Math.max(afterStep, result.replyStep) : result.maxStep;
      sess.owed = result.pending && userWaiting && !routineRunId ? 'answer' : undefined;
      this._recordUsage(threadKey, tokens);
      if (result.contextTokens) sess.contextTokens = result.contextTokens;
      this.log.info('turn finished', {
        threadKey,
        conversationId,
        ms: Date.now() - started,
        pending: result.pending,
        error: result.error?.kind,
        question: Boolean(result.pendingQuestion),
        approval: Boolean(result.pendingApproval),
        tokens,
      });

      sess.checklist = result.checklist;
      // The edited command ran (the hook let it through): it may not run a second time
      const edit = sess.editedCommand;
      if (edit && result.toolCalls.some((c) => typeof c.args.CommandLine === 'string' && compareToEdit(c.args.CommandLine, edit) === 'exact')) {
        sess.editedCommand = null;
      }
      const { text: withoutNext, next: offered } = splitNextSteps(stripChecklist(result.reply, result.checklist || sess.checklist || []));
      const { text: withoutCards, plugins } = splitPluginCards(withoutNext);
      const { text: answer, signIn } = splitSignIn(withoutCards);
      // Waiting on a sign-in: the card is the next step, not suggestions
      const next = signIn ? [] : offered;
      const spoken = plainReply(await this._checkReply(threadKey, answer, toCheck, started)) || filesOnly(answer);
      const base = {
        conversationId: convId,
        reused,
        tokens,
        model: modelTier,
        cancelled,
        failed: Boolean(result.error),
        pending: false,
        question: null,
        approval: null,
        silent: false,
        routing: turnRouting,
        checklist: result.checklist,
        next: [] as string[],
        sources: result.sources || [],
        plugins,
        work: workOf(result),
      };
      if (cancelled) {
        sess.routineRunId = undefined;
        this._save();
        return { ...base, text: spoken || 'Stopped.' };
      }

      if (result.pendingApproval) {
        const approval = this._holdApproval(threadKey, sess, result.pendingApproval);
        sess.deliveredStep = result.maxStep;
        this._save();
        return { ...base, text: formatApproval(spoken, approval), approval };
      }

      if (result.pendingQuestion) {
        sess.pendingQuestion = result.pendingQuestion;
        sess.deliveredStep = result.maxStep;
        this._save();
        this.emit('question', { threadKey, questions: result.pendingQuestion.questions });
        return { ...base, text: plainReply(formatQuestions(spoken, result.pendingQuestion.questions)), question: result.pendingQuestion };
      }

      this._save();
      if (result.error && !spoken) {
        throw new BotError(result.error.kind, FRIENDLY[result.error.kind] || FRIENDLY.model, result.error.message);
      }
      if (result.pending) {
        this.startInbox();
        // Where the job stands, in words: "Done so far: … Now I'm on: …", never the raw step list
        const steps = result.checklist?.length ? result.checklist : looseChecklist(result.reply || '');
        const progress = progressReport(steps);
        const step = result.toolCalls.at(-1);
        const doing = progress || (step ? `Right now: ${describeToolStep(step.name, step.args, true)}.` : '');
        const still = doing ? `This one takes a while. ${doing} I'll message you here when it's all done.` : FRIENDLY.timeout;
        const said = spoken || plainReply(result.update);
        const interim = said ? `${said}\n\n${still}` : still;
        const now = milestoneLine(steps) ?? (step ? describeToolStep(step.name, step.args, true) : '');
        this._toldProgress.set(threadKey, `${now}|${checklistKey(result.checklist)}`); // the message itself says this much
        return { ...base, text: interim, pending: true, ...(now ? { now } : {}) };
      }
      if (!signIn && (spoken || result.silent)) sess.routineRunId = undefined;
      if (!spoken && result.silent && !userWaiting) return { ...base, text: '', silent: true }; // checked, nothing worth saying
      if (!spoken) throw new BotError('no_reply', FRIENDLY.no_reply);
      if (!result.error) void this._logWork(botName, prompt, spoken);
      return { ...base, text: spoken, next, signIn };
    } catch (err) {
      if (!(err instanceof BotError)) this.log.error('turn failed', { threadKey, error: (err as Error).message });
      throw err;
    } finally {
      this._active.delete(threadKey);
    }
  }

  /** One dated Work log line in the bot's memory for a finished job (shared/work-log.ts). Never throws. */
  async _logWork(botName: string, prompt: string, reply: string): Promise<void> {
    const line = workLogLine(new Date(), prompt, reply);
    if (!line) return;
    const file = this.memoryFile(botName);
    try {
      for (let attempt = 0; attempt < 3; attempt += 1) {
        const current = await readMemoryFile(file);
        const next = appendWorkLog(current.text, line, MEMORY_LIMITS.bot);
        if (next === current.text) return;
        const res = await writeMemoryFile(file, next, { expectedHash: current.hash, limit: MEMORY_LIMITS.bot });
        if (res.ok) return;
      }
    } catch (err) {
      this.log.warn('work log not written', { error: (err as Error).message });
    }
  }

  // ---- skills (watch → correct → save as skill → routine) ------------------------------------

  /**
   * Asks the bot, inside the thread where it learned the workflow, to write it down as a skill,
   * then validates and saves it where Antigravity discovers skills. Returns { skill, tokens }.
   */
  async captureSkill(
    threadKey: string,
    { hint = '', ...opts }: { hint?: string } & Partial<Omit<TurnOptions, 'threadKey' | 'prompt' | 'model'>> = {}
  ): Promise<{ skill: Skill; tokens: TokenCounts }> {
    await this._load();
    const session = this.state.sessions[threadKey];
    if (!session?.conversationId) {
      throw new BotError('no_reply', 'There is no finished task to save yet. Do the task with me once, then save it.');
    }
    const res = await this.runTurn({
      turnTimeoutMs: 3 * 60 * 1000,
      ...opts,
      threadKey,
      botName: opts.botName || session.botName,
      model: session.model, // same conversation: it holds the corrections
      prompt: buildSkillCaptureMessage({ hint }),
    });
    const draft = extractSkillFromReply(res.text);
    if (!draft) throw new BotError('model', "I could not save that. Try again and briefly say what you want to reuse.");
    const skill = await this.skills.save(draft);
    this.log.info('skill saved', { threadKey, skill: skill.name });
    this.emit('skill-saved', { threadKey, skill });
    return { skill, tokens: res.tokens };
  }

  // ---- approval gate -------------------------------------------------------------------------

  /** Effective approval rules (built-in ask-first list + the user's own), as the hook applies them. */
  permissions(): PermissionsConfig {
    return buildPermissionsConfig(this.state.approvalRules);
  }

  /** Rules the user has set: `allow` (always allowed), `ask` (extra ask-first), `deny` (never). */
  async getApprovalRules(): Promise<ApprovalRulesView> {
    await this._load();
    const eff = buildPermissionsConfig(this.state.approvalRules);
    return { ...this.state.approvalRules, defaults: buildPermissionsConfig({}).ask, effectiveAllow: eff.allow, effectiveAsk: eff.ask };
  }

  async setApprovalRules({ allow, ask, deny }: { allow?: unknown; ask?: unknown; deny?: unknown }): Promise<ApprovalRulesView> {
    await this._load();
    const clean = (xs: unknown, prev: string[]): string[] => (Array.isArray(xs) ? [...new Set(xs.map((x) => String(x).trim()).filter(Boolean))] : prev);
    const r = this.state.approvalRules;
    this.state.approvalRules = { allow: clean(allow, r.allow), ask: clean(ask, r.ask), deny: clean(deny, r.deny) };
    await this.flush(); // the hook reads rules from disk: apply them right away
    return this.getApprovalRules();
  }

  /** Approvals waiting on the user, across threads (for an approvals inbox). */
  pendingApprovals(): PendingApprovalEntry[] {
    return Object.entries(this.state.sessions)
      .filter((entry): entry is [string, BotSession & { pendingApproval: Approval }] => Boolean(entry[1].pendingApproval))
      .map(([threadKey, s]) => ({ threadKey, botName: s.botName, ...s.pendingApproval }));
  }

  /** Answer a pending approval: 'once' | 'always' | 'deny' (optionally with what to do instead). */
  decideApproval(
    threadKey: string,
    decision: ApprovalDecision,
    opts: Partial<Omit<TurnOptions, 'threadKey' | 'prompt' | 'approvalDecision'>> & { instruction?: string } = {}
  ): Promise<TurnResult> {
    return this.runTurn({ ...opts, threadKey, prompt: opts.instruction || '', approvalDecision: decision });
  }

  private async _pendingApproval(conversationId: string): Promise<PendingApproval | null> {
    try {
      if (!this.client) throw new Error('disconnected');
      const steps = await this.client.getSteps(conversationId);
      return findPendingApproval(steps);
    } catch (err) {
      this.log.warn('approval check failed', { conversationId, error: (err as Error).message });
      return null;
    }
  }

  /** Answers a held step when the user's rules already decide it. Returns true if answered. */
  private async _answerByRule(conversationId: string, found: PendingApproval): Promise<boolean> {
    const policy = loadPolicy(this.dataDir);
    const [ownerKey, owner] = Object.entries(this.state.sessions).find(([, x]) => x.conversationId === conversationId) ?? ['', undefined];
    const noAccess = this.accessCheck?.(ownerKey, found) || (found.via ? this.accessCheck?.(ownerKey, { ...found, action: 'mcp', target: found.via }) : null);
    if (noAccess && this.client) {
      audit(this.dataDir, { source: 'bot', conversationId, tool: `${found.action}:${found.target}`, decision: 'deny', code: 'bot-access', key: 'bot-access' });
      // Not answered: the step stays held for the user, never let through
      try {
        await this.client.respondToPermission({ conversationId, trajectoryId: found.trajectoryId, stepIndex: found.stepIndex, allow: false, scope: 'PERMISSION_SCOPE_ONCE', denyInstruction: noAccess });
        return true;
      } catch {
        return false;
      }
    }
    const edit = owner?.editedCommand;
    if (edit && found.action === 'command' && compareToEdit(found.target, edit, { windows: process.platform === 'win32' }) === 'exact' && this.client) {
      // The exact command Nimbus built from the user's edit: they already approved this text
      await this.client.respondToPermission({ conversationId, trajectoryId: found.trajectoryId, stepIndex: found.stepIndex, allow: true, scope: 'PERMISSION_SCOPE_ONCE' });
      owner.editedCommand = null;
      owner.expectedDraft = null;
      owner.expectedDraftPattern = null;
      audit(this.dataDir, { source: 'bot', conversationId, tool: `command:${found.target}`, decision: 'allow', code: 'edited', key: 'edited', target: found.target.slice(0, 200) });
      this.log.info('edited command let through', { conversationId });
      this._save();
      return true;
    }
    const autonomous = isAutonomous(this.dataDir);
    const decided = approvalVerdict(found, this.state.approvalRules, policy.modes, { autonomous });
    const v = autonomous ? decided : applyScope(decided, owner?.scope, owner?.botName, found.action === 'command' ? found.target : '');
    audit(this.dataDir, { source: 'bot', conversationId, tool: `${found.action}:${found.target}`, decision: v.decision, code: v.code, key: v.key, target: v.target });
    if (v.decision === 'ask') return false;
    const verdict = v.decision;
    try {
      if (!this.client) throw new Error('disconnected');
      await this.client.respondToPermission({
        conversationId,
        trajectoryId: found.trajectoryId,
        stepIndex: found.stepIndex,
        allow: verdict === 'allow',
        scope: 'PERMISSION_SCOPE_ONCE',
        denyInstruction: verdict === 'deny' ? v.agentReason : '',
      });
      this.log.info('approval answered by rule', { conversationId, verdict, action: found.action, target: found.target.slice(0, 120) });
      return true;
    } catch (err) {
      this.log.warn('answering by rule failed; asking the user', { conversationId, error: (err as Error).message });
      return false;
    }
  }

  private _holdApproval(threadKey: string, session: BotSession, found: PendingApproval): Approval {
    const now = Date.now();
    const approval: Approval = {
      ...found,
      id: `${session.conversationId}:${found.stepIndex}`,
      pattern: patternFor(found),
      requestedAt: new Date(now).toISOString(),
      expiresAt: new Date(now + this.timings.approvalTtlMs).toISOString(),
      draft: draftOf(found.target),
      ...(approvalDetails(found) ? { details: approvalDetails(found) } : {}),
    };
    if (session.expectedDraft && (!session.expectedDraftPattern || session.expectedDraftPattern === approval.pattern)) {
      // The user rewrote the last draft: say plainly whether this one carries their text
      approval.draftCheck = { expected: session.expectedDraft, matches: draftMatches(found.target, session.expectedDraft) };
    }
    // One check per edit: an unrelated approval later is never compared with an old edit
    session.expectedDraft = null;
    session.expectedDraftPattern = null;
    session.pendingApproval = approval;
    this.log.info('approval requested', { threadKey, action: approval.action, pattern: approval.pattern });
    this.emit('approval', { threadKey, botName: session.botName, approval });
    return approval;
  }

  private async _answerApproval(
    client: BotClient,
    session: BotSession,
    decision: ApprovalDecision,
    instruction: string = '',
    { expired = false, editedDraft }: { expired?: boolean; editedDraft?: string } = {}
  ): Promise<void> {
    const a = session.pendingApproval;
    if (!a) return;
    if (editedDraft !== undefined) {
      const original = a.draft ?? draftOf(a.target);
      if (draftUnchanged(original, editedDraft)) {
        decision = 'once'; // nothing was changed: the user sent it as it was
      } else {
        // Never run the original: deny it and have the bot re-issue the action with the user's text.
        // The re-issued action is held again (it is the same kind of action) and checked against the edit.
        decision = 'deny';
        instruction = '';
        session.expectedDraft = editedDraft;
        session.expectedDraftPattern = a.pattern || null;
        // For a shell command Nimbus puts the text in itself; only that exact command may then run
        session.editedCommand = a.action === 'command' ? rewriteDraft(a.target, editedDraft, { windows: process.platform === 'win32' }) : null;
        if (session.editedCommand) await this.flush(); // the hook reads it from disk before the next command
      }
    }
    let allow = decision === 'once' || decision === 'always';
    if (allow) {
      // The user's choice of accounts may have changed while this waited
      const owner = Object.entries(this.state.sessions).find(([, x]) => x === session)?.[0] ?? '';
      const noAccess = this.accessCheck?.(owner, a);
      if (noAccess) {
        allow = false;
        decision = 'deny';
        instruction = noAccess;
      }
    }
    if (decision === 'always' && a.pattern) {
      const rules = this.state.approvalRules;
      rules.allow = [...new Set([...rules.allow, a.pattern])];
      await this.flush(); // the hook reads rules from disk
    }
    await client.respondToPermission({
      conversationId: session.conversationId,
      trajectoryId: a.trajectoryId,
      stepIndex: a.stepIndex,
      allow,
      scope: decision === 'always' ? 'PERMISSION_SCOPE_CONVERSATION' : 'PERMISSION_SCOPE_ONCE',
      denyInstruction: allow
        ? ''
        : expired
          ? DENY_EXPIRED
          : session.editedCommand && editedDraft !== undefined
            ? editedCommandInstruction(session.editedCommand, editedDraft, a.draft ?? draftOf(a.target))
            : session.expectedDraft && editedDraft !== undefined
              ? editedDraftInstruction(a.draft ?? draftOf(a.target), editedDraft)
            : instruction
              ? `The user said no, and instead: ${instruction}`
              : DENY_DEFAULT,
    });
    session.pendingApproval = null;
    this.log.info('approval answered', { conversationId: session.conversationId, decision, expired, pattern: a.pattern });
    this._save();
  }

  private async _waitIdle(client: BotClient, conversationId: string, maxMs: number): Promise<void> {
    const until = Date.now() + maxMs;
    while (Date.now() < until) {
      const conv = await client.getConversation(conversationId).catch(() => null);
      const rs = conv?.state?.runState;
      if (rs !== 'RUN_STATE_RUNNING' && rs !== 'RUN_STATE_CANCELLING') return;
      await sleep(250);
    }
  }

  /** Follows a running turn in the transcript + run state until it settles, times out, or is cancelled. */
  private async _follow({ conversationId, afterStep, timeoutMs, onText, onToolCall, onToolResult, onChecklist, checklist: carried = [], isCancelled }: FollowOptions): Promise<FollowResult> {
    const { pollMs, settleTicks, startGraceMs, backgroundIdleTicks } = this.timings;
    const started = Date.now();
    const seenTools = new Set<string>();
    const seenResults = new Set<string>();
    let lastText = '';
    let lastChecklistKey: string | null = null;
    let sawRunning = false;
    let idleStreak = 0;
    let lsFailures = 0;
    let stalled = 0;
    let lastMax = afterStep;
    let lastApprovalCheck = 0;
    let pendingApproval: PendingApproval | null = null;
    let dropped = false; // the engine stopped answering at some point
    let t = await readTranscript(conversationId, afterStep);

    while (Date.now() - started < timeoutMs && !isCancelled()) {
      await sleep(pollMs);
      if (this._stopping) { // asking the engine now would start it again
        dropped = true;
        t = await readTranscript(conversationId, afterStep);
        break;
      }
      let conv: Awaited<ReturnType<BotClient['getConversation']>> | null = null;
      try {
        if (!this.client) throw new Error('disconnected');
        conv = await this.client.getConversation(conversationId);
        lsFailures = 0;
      } catch {
        dropped = true;
        // Antigravity may be restarting: the transcript on disk keeps working; reconnect now and then
        if (++lsFailures % 10 === 0) await this.connect({ autoLaunch: false }).catch(() => {});
      }
      t = await readTranscript(conversationId, afterStep);
      const runState = conv?.state?.runState || null;

      // As they happened: one look at the transcript can hold several calls and their results
      const news = [
        ...t.toolCalls.filter((c) => !seenTools.has(c.id)).map((call) => ({ step: call.step, call })),
        ...[...t.toolResults, ...t.taskResults].filter((r) => !seenResults.has(`${r.step}:${r.status}`)).map((result) => ({ step: result.step, result })),
      ].sort((a, b) => a.step - b.step);
      for (const item of news) {
        if ('call' in item) {
          seenTools.add(item.call.id);
          if (item.call.name !== 'ask_question') onToolCall?.(item.call);
        } else {
          seenResults.add(`${item.result.step}:${item.result.status}`);
          onToolResult?.(item.result);
        }
      }
      const checklist = foldChecklist(t.plannerTexts, carried);
      const key = checklistKey(checklist);
      if (key !== lastChecklistKey && (checklist.length > 0 || lastChecklistKey !== null)) {
        lastChecklistKey = key;
        onChecklist?.(checklist);
      }
      const working = t.updateStep > t.replyStep;
      const spoken = plainReply(working ? t.update : splitConnectCards(stripChecklist(t.reply, checklist)).text);
      if (spoken && spoken !== lastText && (working || !isSilentReply(t.reply))) {
        lastText = spoken;
        idleStreak = 0;
        onText?.(spoken, working);
      }

      if (t.pendingQuestion) break; // Antigravity is waiting on the user
      if (conv?.state?.cutOff && !t.finalDone) {
        dropped = true; // the engine died and is back, without this turn
        break;
      }
      if (runState === 'RUN_STATE_RUNNING') {
        dropped = false; // back, and still on it
        sawRunning = true;
        idleStreak = 0;
        stalled = t.maxStep === lastMax ? stalled + 1 : 0;
        lastMax = t.maxStep;
        // A step held for approval never reaches the transcript; when progress stalls, ask Antigravity directly
        if (stalled >= settleTicks && Date.now() - lastApprovalCheck >= this.timings.approvalCheckMs) {
          lastApprovalCheck = Date.now();
          pendingApproval = await this._pendingApproval(conversationId);
          if (pendingApproval && (await this._answerByRule(conversationId, pendingApproval))) {
            pendingApproval = null; // covered by the user's rules: carry on
            stalled = 0;
          }
          if (pendingApproval) break;
        }
        continue;
      }
      if (runState === 'RUN_STATE_CANCELLING') break;

      const progressed = sawRunning || t.maxStep > afterStep;
      if (!progressed && Date.now() - started < startGraceMs) continue; // follow-up may not have started yet

      if (t.waitingOnBackground) {
        if (++idleStreak > backgroundIdleTicks) break; // hand the rest to the inbox
        continue;
      }
      if (t.finalDone && runState !== null) break;
      const idle = runState === 'RUN_STATE_IDLE' || (runState === null && lsFailures > 0);
      if (idle && (progressed || t.error)) {
        if (++idleStreak >= settleTicks) break;
      }
    }

    const timedOut = Date.now() - started >= timeoutMs;
    return {
      reply: isSilentReply(t.reply) ? '' : t.reply,
      replyStep: t.replyStep,
      update: t.update,
      maxStep: t.maxStep,
      tokens: t.tokens,
      contextTokens: t.contextTokens,
      model: t.model,
      error: t.error,
      pendingQuestion: t.pendingQuestion,
      pendingApproval,
      silent: isSilentReply(t.reply),
      lost: dropped && !timedOut && !isCancelled() && !pendingApproval && !t.pendingQuestion && !t.error && !t.finalDone && !t.waitingOnBackground,
      pending: !isCancelled() && !pendingApproval && !t.pendingQuestion && !t.error && (t.waitingOnBackground || (timedOut && !t.finalDone)),
      checklist: foldChecklist(t.plannerTexts, carried),
      toolCalls: t.toolCalls,
      toolResults: t.toolResults,
      sources: t.sources,
    };
  }

  /**
   * Always-on inbox: watches every bot conversation and delivers new results that arrive while
   * no turn is running — subagent results, background tasks finishing, Antigravity `schedule`
   * wake-ups, or a slow turn that outlived its timeout. Replies of exactly [silent] are dropped.
   */
  startInbox(): void {
    if (this._inboxTimer) return;
    this._inboxTimer = setInterval(() => {
      this.checkInbox().catch((err: Error) => this.log.warn('inbox check failed', { error: err.message }));
    }, this.timings.inboxMs);
    this._inboxTimer.unref?.();
    this.log.info('inbox started');
  }

  stopInbox(): void {
    clearInterval(this._inboxTimer ?? undefined);
    this._inboxTimer = null;
  }

  /** Tells the chat what a job it is waiting for is on now; quiet when nothing changed. */
  private _tellProgress(threadKey: string, sess: BotSession, t: Pick<TranscriptSummary, 'plannerTexts' | 'toolCalls'>): void {
    if (sess.owed !== 'answer') return;
    const checklist = foldChecklist(t.plannerTexts, sess.checklist || []);
    const last = t.toolCalls.at(-1);
    const step = last ? describeToolStep(last.name, last.args, true) : '';
    const now = milestoneLine(checklist) ?? step;
    const said = `${now}|${checklistKey(checklist)}`;
    if (!now || this._toldProgress.get(threadKey) === said) return;
    this._toldProgress.set(threadKey, said);
    this.emit('work-progress', { threadKey, conversationId: sess.conversationId, now, checklist });
  }

  async checkInbox(): Promise<void> {
    if (this._inboxBusy) return;
    this._inboxBusy = true;
    try {
      await this._load();
      const maxAge = this.timings.inboxMaxAgeDays * 86400000;
      for (const [threadKey, sess] of Object.entries(this.state.sessions)) {
        if (this._active.has(threadKey) || this._chains.has(threadKey) || !sess.conversationId) continue;
        if (sess.pendingApproval) {
          // Waiting on the user. An approval nobody answers in time counts as "no" (never as "yes").
          if (Date.now() > Date.parse(sess.pendingApproval.expiresAt)) {
            const client = this.client || (await this.connect({ autoLaunch: false }).catch(() => null));
            if (client) {
              await this._answerApproval(client, sess, 'deny', '', { expired: true }).catch((err: Error) =>
                this.log.warn('expiring approval failed', { threadKey, error: err.message })
              );
              sess.inboxMtime = 0; // deliver whatever the bot says next
            }
          }
          continue;
        }
        let mtime: number;
        try {
          mtime = (await fs.stat(transcriptPath(sess.conversationId))).mtimeMs;
        } catch {
          continue;
        }
        if (Date.now() - mtime > maxAge) continue;
        if (sess.inboxMtime && mtime <= sess.inboxMtime) continue;

        const delivered = sess.deliveredStep ?? -1;
        let t = await readTranscript(sess.conversationId, delivered);
        if (t.maxStep <= delivered) {
          sess.inboxMtime = mtime;
          continue;
        }
        if (t.waitingOnBackground && !t.pendingQuestion) {
          this._tellProgress(threadKey, sess, t);
          continue;
        }
        const client = this.client || (await this.connect({ autoLaunch: false }).catch(() => null));
        const conv = client ? await client.getConversation(sess.conversationId).catch(() => null) : null;
        if (conv?.state?.runState === 'RUN_STATE_RUNNING') {
          this._tellProgress(threadKey, sess, t);
          // Still working, unless background work is quietly held for the user's OK
          if (Date.now() - mtime < this.timings.inboxMs * 2) continue;
          const found = await this._pendingApproval(sess.conversationId);
          if (!found || this._active.has(threadKey) || this._chains.has(threadKey)) continue;
          if (await this._answerByRule(sess.conversationId, found)) continue;
          const approval = this._holdApproval(threadKey, sess, found);
          const lead = t.reply && t.replyStep > t.lastUserStep && !isSilentReply(t.reply) ? stripChecklist(t.reply, sess.checklist || []) : '';
          const checklist = foldChecklist(t.plannerTexts, sess.checklist || []);
          try {
            await this.deliverInboxResult(sess, { threadKey, text: formatApproval(lead, approval), approval, tokens: t.tokens, checklist }, t.maxStep);
          } catch (err) {
            sess.pendingApproval = null;
            throw err;
          }
          sess.deliveredStep = t.maxStep;
          sess.inboxMtime = mtime;
          sess.checklist = checklist;
          this._save();
          continue;
        }
        if (!conv && Date.now() - mtime < this.timings.inboxQuietMs) continue; // no run state: wait for the file to go quiet
        if (this._active.has(threadKey) || this._chains.has(threadKey)) continue; // a turn started meanwhile
        if (conv) {
          // The run may have ended after the transcript was read, so what was read can stop before the
          // reply. Read it again now that it is settled; delivering the first read would split the
          // reply from the sends and writes it reports, and they would never be checked.
          try {
            mtime = (await fs.stat(transcriptPath(sess.conversationId))).mtimeMs;
          } catch {
            continue;
          }
          t = await readTranscript(sess.conversationId, delivered);
          if (t.waitingOnBackground && !t.pendingQuestion) continue;
        }

        const checklist = foldChecklist(t.plannerTexts, sess.checklist || []);
        const question = Boolean(t.pendingQuestion);
        const failed = Boolean(t.error) && !question;
        const silent = Boolean(t.reply && t.replyStep > t.lastUserStep && isSilentReply(t.reply)) && !failed && !question;
        let text = '';
        let signIn: SignInRequest | null = null;
        if (t.pendingQuestion) {
          text = plainReply(formatQuestions(stripChecklist(t.reply), t.pendingQuestion.questions));
        } else if (t.error && !t.reply) {
          text = FRIENDLY[t.error.kind] || FRIENDLY.model;
        } else if (t.reply && t.replyStep > t.lastUserStep && !isSilentReply(t.reply)) {
          // Background work is checked like a live turn: it may have written files or sent things too
          const since = sess.updatedAt ? Date.parse(sess.updatedAt) - 60_000 : Date.now() - maxAge;
          const checked = await this._checkReply(threadKey, stripChecklist(t.reply), t, since);
          const reply = splitSignIn(checked);
          signIn = reply.signIn;
          text = plainReply(reply.text) || filesOnly(reply.text);
        }
        if (this._active.has(threadKey) || this._chains.has(threadKey)) continue;
        // The user was promised word of this job and it stopped without any: ask for it once, then say so
        if (!text && sess.owed && !sess.routineRunId) {
          if (sess.owed === 'answer' && client) {
            sess.owed = 'asked';
            sess.inboxMtime = mtime;
            this._save();
            this.log.warn('late work ended with no answer; asking once more', { threadKey });
            const sent = await client.sendFollowUp(sess.conversationId, NO_ANSWER_NUDGE, { model: sess.model }).then(() => true, () => false);
            if (sent) continue;
          } else if (sess.owed === 'asked' && t.maxStep <= t.lastUserStep && Date.now() - mtime < this.timings.inboxQuietMs) {
            continue; // asked a moment ago, not started yet
          }
          text = FRIENDLY.no_reply;
        }
        if (text || (sess.routineRunId && (silent || failed || signIn))) {
          await this.deliverInboxResult(sess, { threadKey, text, tokens: t.tokens, checklist, question, failed, silent, signIn, work: workOf(t) }, t.maxStep);
          if (!question && !signIn) sess.routineRunId = undefined;
          sess.owed = undefined;
          this.log.info('work landed', { threadKey, conversationId: sess.conversationId, step: t.maxStep });
        }
        sess.pendingQuestion = t.pendingQuestion;
        sess.inboxMtime = mtime;
        sess.deliveredStep = t.maxStep;
        this._recordUsage(threadKey, t.tokens);
        if (t.contextTokens) sess.contextTokens = t.contextTokens;
        sess.checklist = checklist;
        this._save();
      }
    } finally {
      this._inboxBusy = false;
    }
  }

  private async deliverInboxResult(
    session: BotSession,
    result: Omit<WorkLandedEvent, 'conversationId' | 'botName' | 'routineRunId' | 'transcriptStep'>,
    transcriptStep: number,
  ): Promise<void> {
    const event = { ...result, conversationId: session.conversationId, botName: session.botName, routineRunId: session.routineRunId, transcriptStep };
    // A routine's result and its run status are saved together before advancing the engine cursor.
    if (session.routineRunId && this.deliverRoutineResult) await this.deliverRoutineResult(event);
    else this.emit('work-landed', event);
  }

  /**
   * Checks a reply before the user sees it: claimed file writes against the disk, then every send and
   * calendar change against where it should now be (Gmail, Calendar, Messages, Mail). Anything that
   * does not check out is appended as a plain warning. Used by live turns and inbox deliveries alike.
   */
  private async _checkReply(
    threadKey: string,
    reply: string,
    t: { toolCalls: TranscriptToolCall[]; toolResults: TranscriptToolResult[] },
    sinceMs: number,
  ): Promise<string> {
    const readBackProblems = await readBack(planReadBacks(t.toolCalls, t.toolResults), {
      run: this.readBackRunner,
      binDir: antigravityBinDir(),
      sinceMs,
      onUnchecked: (note) => this.log.info('send not read back (the tool reported it done)', { threadKey, note }),
    });
    if (readBackProblems.length) this.log.warn('read-back failed', { threadKey, problems: readBackProblems });
    return flagUnconfirmedSends(flagUnverifiedWrites(reply, t.toolCalls), t.toolCalls, t.toolResults, readBackProblems);
  }

  /**
   * The same check for a reply from another engine (ChatGPT, Claude, ...): files it says it wrote
   * are looked for on disk, and sends are read back. Its shell commands count as command lines.
   */
  async checkEngineReply(
    threadKey: string,
    reply: string,
    steps: readonly { toolName: string; args: Record<string, unknown>; status: string; outputPreview: string }[],
    sinceMs: number,
  ): Promise<string> {
    const toolCalls: TranscriptToolCall[] = steps.map((s, i) => ({
      id: `step-${i}`,
      step: i,
      name: s.toolName,
      args: s.toolName === 'shell' && typeof s.args.command === 'string' ? { ...s.args, CommandLine: s.args.command } : s.args,
    }));
    const toolResults: TranscriptToolResult[] = steps.map((s, i) => ({
      step: i,
      status: s.status === 'error' ? 'error' : s.status === 'done' ? 'done' : 'running',
      output: s.outputPreview || '',
      error: s.status === 'error' ? s.outputPreview || 'failed' : null,
    }));
    return this._checkReply(threadKey, reply, { toolCalls, toolResults }, sinceMs);
  }

  /** Stops the inbox and Nimbus's engine (Nimbus quitting). */
  async stopAll(): Promise<void> {
    this._stopping = true; // nothing starts the engine again now
    this.stopInbox();
    await this.engine?.stop({ forGood: true });
  }
}

/** Renders Antigravity's ask_question as a normal chat message the user can answer. */
export function formatQuestions(lead: string, questions: AskedQuestion[]): string {
  const parts: string[] = [];
  if (lead && !isSilentReply(lead)) parts.push(lead);
  else if (questions.length > 1) parts.push('Please choose so I can continue:');
  questions.forEach((q, i) => {
    parts.push(`${questions.length > 1 ? `**${i + 1}. ` : '**'}${q.question}**`);
    q.options.forEach((o, j) => {
      const recommended = /^\(Recommended\)/i.test(o);
      parts.push(`   ${String.fromCharCode(97 + j)}) ${o.replace(/^\(Recommended\)\s*/i, '')}${recommended ? ' _(recommended)_' : ''}`);
    });
  });
  parts.push('Reply with your choice or in your own words.');
  return parts.join('\n');
}

/** Pulls a few human-readable fields out of GetUserStatus without depending on its exact schema. */
function summarizeUserStatus(raw: LsJson): AccountSummary | null {
  if (!raw || typeof raw !== 'object') return null;
  const found: Record<string, string | number> = {};
  const want = /^(email|name|planName|planType|tier|userTier|teamsTier|plan|subscription)$/i;
  const walk = (obj: unknown, depth: number): void => {
    if (!obj || typeof obj !== 'object' || depth > 4) return;
    for (const [k, v] of Object.entries(obj)) {
      if (want.test(k) && (typeof v === 'string' || typeof v === 'number') && !(k in found)) found[k] = v;
      else if (typeof v === 'object') walk(v, depth + 1);
    }
  };
  walk(raw, 0);
  const summary: AccountSummary = Object.keys(found).length ? found : { signedIn: true };
  const quota = summarizeQuota(raw);
  return quota ? { ...summary, quota } : summary;
}

/**
 * Plan quota from GetUserStatus (no model call): the lowest remaining share across models and
 * when it resets. `userStatus.cascadeModelConfigData.clientModelConfigs[].quotaInfo`.
 */
export function summarizeQuota(raw: LsJson): QuotaSummary | null {
  const configs: LsJson[] | undefined = raw?.userStatus?.cascadeModelConfigData?.clientModelConfigs;
  if (!Array.isArray(configs)) return null;
  let best: { remainingFraction: number; resetTime: string | null } | null = null;
  for (const c of configs) {
    const q = c?.quotaInfo;
    if (!q || typeof q.remainingFraction !== 'number') continue;
    if (!best || q.remainingFraction < best.remainingFraction) best = { remainingFraction: q.remainingFraction, resetTime: q.resetTime || null };
  }
  if (!best) return null;
  return { remainingPercent: Math.round(best.remainingFraction * 1000) / 10, resetTime: best.resetTime };
}
