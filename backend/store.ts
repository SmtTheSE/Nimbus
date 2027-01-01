import type { FollowUp } from '../shared/follow-through.ts';
import type { AccountBots } from '../shared/account-access.ts';
import { DEFAULT_MAX_CONTEXT_TOKENS, OLD_MAX_CONTEXT_TOKENS } from './antigravity-bot/model-switch.ts';
import { withApps, type AppRef } from '../shared/bot-app-access.ts';
import fs from 'node:fs/promises';
import type { PageSnapshot } from '../shared/page-watch.ts';
import { readDurable, sweepTemps, writeDurable, type DurableSource } from './durable-file.ts';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import { legacySchedule, parseSchedule, ScheduleError } from '../shared/schedule.ts';
import { GITHUB_MCP_URL, githubMcpUrlFor, isGithubMcpUrl } from './github-token.ts';
import { DEFAULT_CLOUD_JOB, DEFAULT_CLOUD_PERSONA, dropCuteSounds } from '../shared/voice.ts';
import type { Schedule } from '../shared/schedule.ts';
import type { MailCost } from './mail-source.ts';
import type { SetupField } from '../shared/mcp-setup.ts';
import type { SteerKind } from '../shared/classify-steer.ts';
import type { InitiativeSettings, InitiativeState, Offer } from './initiative.ts';
import type { TeamChat, TeamNote } from '../shared/team-chat.ts';
import type { Handoff, HandoffNote, HandoffSettings, LeadJob } from './handoffs.ts';
import type { PrWatch } from './pr-follow-through.ts';
import type { ThreadUnread } from '../shared/thread-unread.ts';

export type SafetyMode = 'auto' | 'smart' | 'strict';

export interface ApiKeys {
  xai: string;
  anthropic: string;
  openai: string;
}

export interface Settings {
  provider: string;
  model: string;
  apiKeys: ApiKeys;
  ollamaBaseUrl: string;
  safetyMode: SafetyMode;
  /** agy-fast in Antigravity: faster search, reading, edits and checks for the bot (default on). */
  agyFast?: boolean;
  /** How long a tool's approval card waits before it expires (and the tool is not run). Default 30. */
  approvalTimeoutMinutes?: number;
  sessionApprovedTools: string[];
  mascotVisible: boolean;
  mascotVoice: boolean;
  mascotPersona: string;
  globalShortcut: string;
  studioShortcut: string;
  launchAtLogin: boolean;
  onboardingCompleted: boolean;
  /** Keep Antigravity running headlessly/archived with notifications off so everything flows silently through Nimbus (default true). */
  silentAntigravity?: boolean;
  /** Show OS desktop notification banners when background work lands (default false — stay quiet inside Nimbus). */
  desktopNotifications?: boolean;
  /** Highlight text in any app and press this to ask about it (default CommandOrControl+Shift+E; '' = off). */
  selectionShortcut?: string;
  /** Opens the ask bar ready for "show me …"; '' turns it off. */
  showMeShortcut?: string;
  /** Point at something on screen and ask about it; '' turns it off. */
  pointShortcut?: string;
  /** ⌘I reads the app, window and page in front as removable chips (default true). */
  hudContext?: boolean;
  /** Show a "while you were away" card when you come back after a while (default true). */
  awayRecap?: boolean;
  /** GitHub was added to the tool list once; removing it afterwards sticks. */
  githubMcpSeeded?: boolean;
  /** Remember which macOS permissions were granted before so we can detect stale post-update TCC entries. */
  grantedPermissions?: { accessibility?: boolean; screenRecording?: boolean };
  /** Scheduled routines pause after this many days without user activity (default 7, 0 = never). */
  routinePauseAfterDays?: number;
  antigravityBotModel?: string;
  antigravityTurnTimeoutMs?: number;
  /** Past this many tokens a bot's Antigravity conversation hands over to a fresh one (default 250k). */
  antigravityMaxContextTokens?: number;
  /** Grok Bot style: one continuous chat stream per bot with automatic compaction & topic recall (default true). */
  singleStreamMode?: boolean;
  /** Daily "Want me to…?" scan (backend/initiative.ts). Missing means the defaults. */
  initiative?: InitiativeSettings;
  /** Bots ask how things you mentioned went, and come back when they said they would (default on). */
  followThrough?: boolean;
  /** Bots passing work to each other (backend/handoffs.ts). Missing means the defaults. */
  handoffs?: HandoffSettings;
}

/** A settings patch from the UI; apiKeys may be partial. */
export type SettingsPatch = Partial<Omit<Settings, 'apiKeys'>> & { apiKeys?: Partial<ApiKeys> };

export type McpTransport = 'stdio' | 'http';

export interface McpServerConfig {
  id: string;
  name: string;
  transport: McpTransport;
  builtin: boolean;
  enabled: boolean;
  command: string;
  args: string[];
  url?: string;
  headers?: Record<string, string>;
  env: Record<string, string>;
  /** Working directory for a stdio server. Empty inherits the app directory. */
  cwd?: string;
  description: string;
  /**
   * Which of your accounts this copy signs in as ("work", "personal"…): the same server added again with
   * its own sign-in, so a bot can use several accounts of one app. Empty: the only account.
   */
  account?: string;
  /** Values the person fills in before it can start (shared/mcp-setup.ts). The values are not kept here. */
  setup?: SetupField[];
}

/** Input to upsertMcpServer: everything optional, defaults filled in. */
export type McpServerInput = Partial<McpServerConfig>;

export interface KnowledgeNote {
  id?: string;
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
  /** Library template this bot was made from (shared/bot-templates.ts). */
  templateId?: string;
  /** What this bot's job covers (device actions and programs); anything else is asked first. */
  scope?: string[];
  /** Leaves this bot out of the daily Initiative scan. */
  initiativeMuted?: boolean;
  /** Canonical single-stream chat thread for this bot (Grok Bot mode). */
  primaryThreadId?: string;
  createdAt: string;
  updatedAt: string;
}

export interface CreateProjectInput {
  name?: string;
  emoji?: string;
  accent?: string;
  description?: string;
  instructions?: string;
}

export type MessageRole = 'user' | 'assistant' | 'system';
export interface SteerNote {
  text: string;
  at: string;
  /** Optional only for notes saved by older versions. New notes always carry these fields. */
  clientId?: string;
  kind?: SteerKind;
  offset?: number;
}

export interface TopicDividerMeta {
  topicSlug?: string;
  topicTitle?: string;
  handoverFile?: string;
  summary?: string;
  compactedMessages?: number;
  reason?: 'context-full' | 'topic-shift' | 'manual';
}

export interface Message {
  id: string;
  role: MessageRole;
  content: string;
  createdAt: string;
  /** Run trace attached by the orchestrator (shape owned by orchestrator). */
  orchestration: unknown;
  attachments?: unknown[];
  proactive?: true;
  /** Sent or answered while a job was running; the job's own reply comes after. */
  aside?: true;
  /** Inline system divider for compaction checkpoints or topic/project boundaries. */
  kind?: 'compaction' | 'topic-break';
  topicMeta?: TopicDividerMeta;
  /** This message sends, receives or reports a handoff between bots. */
  handoff?: HandoffNote;
  /** Part of a team job (shared/team-chat.ts). */
  team?: TeamNote;
  /** The bot that wrote it, in a group where several do. */
  by?: string;
  prWatch?: import('../shared/pr-watch.ts').PrWatchReceipt;
  routineSuggestion?: import('../shared/routine-suggestion.ts').RoutineSuggestion;
  /** The user's reaction to this reply (shared/reactions.ts), and whether the bot has yet to hear of it. */
  reaction?: string;
  reactionNew?: boolean;
  /** Previous content before an in-place Shorter / More detail rewrite (supports Undo). */
  previousContent?: string;
  rewriteMode?: 'shorter' | 'detail';
  steers?: SteerNote[];
}

export interface MessageInput {
  id?: string;
  role: MessageRole;
  content: string;
  createdAt?: string;
  orchestration?: unknown;
  attachments?: unknown[];
  proactive?: boolean;
  aside?: boolean;
  kind?: 'compaction' | 'topic-break';
  topicMeta?: TopicDividerMeta;
  handoff?: HandoffNote;
  team?: TeamNote;
  by?: string;
  prWatch?: import('../shared/pr-watch.ts').PrWatchReceipt;
}

export interface Thread {
  id: string;
  projectId: string;
  title: string;
  createdAt: string;
  updatedAt: string;
  messages: Message[];
  unread?: ThreadUnread;
  /** Set on a thread another bot handed work to. */
  handoffId?: string;
  /** A group chat the lead opened, or one bot's own chat for its part in it. Never a bot's main chat. */
  team?: { id: string; role: 'group' | 'work' };
  parentThreadId?: string;
  forkedFromMessageId?: string;
  /** Per-provider CLI resume session IDs (cli-grok, cli-codex, etc.). */
  cliSessions?: Record<string, string>;
  /** Single-stream compaction and active topic tracking. */
  activeTopic?: string;
  activeTopicStartedAt?: string;
  lastCompactedAt?: string;
  lastCompactedMessageId?: string;
}

export type { RoutineRunStatus } from '../shared/routine-run.ts';
import type { RoutineRunStatus } from '../shared/routine-run.ts';
export type RoutineRunSource = 'routine' | 'test' | 'schedule' | 'gateway' | (string & {});

export interface RoutineRun {
  id: string;
  reportId?: string;
  source: RoutineRunSource;
  status: RoutineRunStatus;
  startedAt: string;
  finishedAt: string | null;
  reason: string;
  tokens: number;
  threadId?: string;
  resultMessageId?: string;
  /** The latest orchestration turn folded into this result. */
  lastTurnId?: string;
}

export interface Routine {
  id: string;
  reportId?: string;
  name: string;
  prompt: string;
  projectId: string;
  schedule: Schedule;
  enabled: boolean;
  /** When it was last switched on; a clock routine that hasn't run yet counts from here. */
  enabledAt?: string | null;
  /** Folder routines: file names already seen in the watched folder. */
  folderSeen?: string[];
  /** Mail routines: what the checks have seen and when the next one is due. */
  mailWatch?: MailWatch;
  /** Page routines: what the page looked like at the last check, and when the next one is due. */
  pageWatch?: PageWatch;
  /** Accepted webhook delivery identifiers are kept independently of the visible run history. */
  webhookDeliveries?: Array<{ key: string; at: number }>;
  skill?: string;
  /** A copy of the skill the user tested. Later edits to SKILL.md cannot change this routine. */
  pinnedSkill?: import('../shared/teach-types.ts').SkillVersionEntry;
  /** A successful test of the current instructions must precede activation. */
  skillTestRequired?: boolean;
  threadId?: string | null;
  pausedReason?: string | null;
  lastRunAt: string | null;
  lastStatus: RoutineRunStatus | null;
  runCount: number;
  history?: RoutineRun[];
  createdAt: string;
}

export interface PageWatch {
  /** The last check's lines, price and whether the condition held (null before the first check). */
  snapshot: PageSnapshot | null;
  failures: number;
  /** Epoch ms; later after failures (backoff). */
  nextCheckAt: number;
  lastCheckAt: string | null;
  lastError: string | null;
}

export interface MailWatch {
  /** Checks ask for mail after this time (epoch seconds). */
  sinceSec: number;
  /** Message ids that already started a run, newest first. */
  seenIds: string[];
  failures: number;
  authFailures: number;
  /** Epoch ms; later after failures (backoff). */
  nextCheckAt: number;
  lastCheckAt: string | null;
  /** 'free' (gmail CLI) or 'plan-tokens' (checked through Antigravity). */
  lastCost: MailCost | null;
  lastError: string | null;
}

export interface AppState {
  version: number;
  settings: Settings;
  mcpServers: McpServerConfig[];
  projects: Project[];
  threads: Thread[];
  activeProjectId: string;
  activeThreadId: string;
  routines: Routine[];
  /** "Want me to…?" offers from the daily Initiative scan. */
  offers?: Offer[];
  initiative?: InitiativeState;
  /** What is coming up for the user that a bot will ask about (backend/follow-through.ts). */
  followUps?: FollowUp[];
  /** Hand-offs between bots, newest last (the last 200). */
  handoffs?: Handoff[];
  /** Bots allowed on each signed-in account (shared/account-access.ts). */
  accountBots?: AccountBots;
  /** Lead-run sibling groups, newest last (the last 100). */
  jobs?: LeadJob[];
  /** Team jobs with their group chat, newest last (the last 50). */
  teamChats?: TeamChat[];
  /** Read-only GitHub CI follow-through jobs, persisted with their originating chat. */
  prWatches?: PrWatch[];
  /** Last time the user used Studio or the mascot; routines pause when the user is away. */
  lastUserActivityAt?: string;
}

export function getDataDir(): string {
  if (process.env.NIMBUS_DATA_DIR) return process.env.NIMBUS_DATA_DIR;
  if (process.platform === 'darwin') {
    return path.join(os.homedir(), 'Library', 'Application Support', 'NimbusOrchestrator');
  }
  if (process.platform === 'win32') {
    return path.join(process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming'), 'NimbusOrchestrator');
  }
  return path.join(os.homedir(), '.config', 'nimbus-orchestrator');
}

function uid(prefix = 'id'): string {
  return `${prefix}_${crypto.randomBytes(5).toString('hex')}`;
}

/** GitHub's official MCP server: repos, issues, pull requests, Actions. Antigravity has no GitHub plugin. */
export const GITHUB_SERVER: McpServerConfig = {
  id: 'github',
  name: 'GitHub',
  transport: 'http',
  builtin: false,
  enabled: true,
  command: '',
  args: [],
  url: GITHUB_MCP_URL,
  headers: {},
  env: {},
  description: 'Repos, issues, pull requests, code search and Actions. Uses your GitHub CLI login (gh auth login), or a pasted token.',
};

export function createDefaultState(): AppState {
  const now = new Date().toISOString();
  const projMacId = 'proj_os_control';
  const projCodeId = 'proj_code_lab';
  const projResearchId = 'proj_mcp_hub';

  const threadWelcomeId = 'thr_welcome';
  const threadDevId = 'thr_dev_zero_path';
  const threadOpsId = 'thr_ops_stream';

  return {
    version: 1,
    settings: {
      provider: 'antigravity-pro',
      model: 'auto',
      apiKeys: {
        xai: process.env.XAI_API_KEY || '',
        anthropic: process.env.ANTHROPIC_API_KEY || '',
        openai: process.env.OPENAI_API_KEY || '',
      },
      ollamaBaseUrl: 'http://localhost:11434/v1',
      safetyMode: 'smart', // new installs ask before changes; 'auto' (autonomous) | 'smart' | 'strict'
      sessionApprovedTools: [],
      mascotVisible: true,
      mascotVoice: false,
      mascotPersona: DEFAULT_CLOUD_PERSONA,
      globalShortcut: 'CommandOrControl+I',
      studioShortcut: 'CommandOrControl+Shift+I',
      launchAtLogin: false,
      onboardingCompleted: false,
      silentAntigravity: true,
      desktopNotifications: false,
      antigravityMaxContextTokens: DEFAULT_MAX_CONTEXT_TOKENS,
      singleStreamMode: true,
    },
    mcpServers: [
      {
        id: 'nimbus-os-control',
        name: 'Nimbus OS Control (Built-in)',
        transport: 'stdio',
        builtin: true,
        enabled: true,
        command: process.execPath.includes('Electron') ? 'node' : process.execPath,
        args: ['__BUILTIN_OS_MCP__'],
        env: {},
        description: 'Whole macOS & Windows OS control: apps, windows, screenshots, files anywhere, clipboard, voice, scripts, shell.',
      },
      { ...GITHUB_SERVER },
    ],
    projects: [
      {
        id: projMacId,
        name: 'Nimbus',
        emoji: 'N',
        accent: '#0284c7',
        description: 'Autonomous personal desktop assistant for macOS & Windows.',
        instructions: DEFAULT_CLOUD_JOB,
        knowledgeNotes: [],
        pinnedPaths: [],
        enabledServerIds: ['nimbus-os-control'],
        primaryThreadId: threadWelcomeId,
        createdAt: now,
        updatedAt: now,
      },
      {
        id: projCodeId,
        name: 'Code',
        emoji: 'C',
        accent: '#0d9488',
        description: 'Builds and fixes code for you',
        instructions:
          'You are a fast, autonomous coding assistant. Inspect, edit, and verify code anywhere on the user machine cleanly and concisely.',
        knowledgeNotes: [],
        pinnedPaths: [],
        enabledServerIds: ['nimbus-os-control'],
        primaryThreadId: threadDevId,
        createdAt: now,
        updatedAt: now,
      },
      {
        id: projResearchId,
        name: 'Planner',
        emoji: 'P',
        accent: '#c02678',
        description: 'Keeps your files and day in order',
        instructions:
          'You are a sharp personal operations bot connected to all user MCPs. Automate files, docs, and daily tasks smoothly.',
        knowledgeNotes: [],
        pinnedPaths: [],
        enabledServerIds: ['nimbus-os-control'],
        primaryThreadId: threadOpsId,
        createdAt: now,
        updatedAt: now,
      },
    ],
    threads: [
      {
        id: threadWelcomeId,
        projectId: projMacId,
        title: 'Nimbus',
        createdAt: now,
        updatedAt: now,
        messages: [],
      },
      {
        id: threadDevId,
        projectId: projCodeId,
        title: 'Code',
        createdAt: now,
        updatedAt: now,
        messages: [],
      },
      {
        id: threadOpsId,
        projectId: projResearchId,
        title: 'Planner',
        createdAt: now,
        updatedAt: now,
        messages: [],
      },
    ],
    activeProjectId: projMacId,
    activeThreadId: threadWelcomeId,
    routines: [
      {
        id: 'rtn_qc_sweep',
        name: 'Desktop QC Sweep',
        prompt: '/qc',
        projectId: projMacId,
        schedule: { kind: 'every', minutes: 60 },
        enabled: false,
        lastRunAt: null,
        lastStatus: null,
        runCount: 0,
        createdAt: now,
      },
      {
        id: 'rtn_sys_status',
        name: 'System Telemetry Check',
        prompt: 'system status',
        projectId: projMacId,
        schedule: { kind: 'every', minutes: 30 },
        enabled: false,
        lastRunAt: null,
        lastStatus: null,
        runCount: 0,
        createdAt: now,
      },
    ],
  };
}

/**
 * A routine as read from disk: the schedule is parsed (an unreadable one pauses the routine with the
 * reason, rather than guessing), and the pre-schedule fields `intervalMinutes` / `dailyAt` become one.
 * Returns the same object when nothing needed changing.
 */
export function readRoutine(saved: Routine): Routine {
  if (!('schedule' in saved)) {
    const { intervalMinutes, dailyAt, ...rest } = saved as Routine & { intervalMinutes?: unknown; dailyAt?: unknown };
    return { ...rest, schedule: legacySchedule({ intervalMinutes, dailyAt }) };
  }
  try {
    parseSchedule(saved.schedule);
    return saved;
  } catch (err) {
    if (!(err instanceof ScheduleError)) throw err;
    return { ...saved, schedule: { kind: 'manual' }, pausedReason: `Its saved schedule could not be read (${err.message}) Set it again.` };
  }
}

export class NimbusStore {
  dataDir: string;
  filePath: string;
  /** Set when the saved state could not be read as it was: where it came from instead, and why. */
  recovery: { source: DurableSource; problem: string } | null = null;
  state: AppState;
  _saveTimer: ReturnType<typeof setTimeout> | null;
  _writing: Promise<void>;

  constructor(dataDir: string = getDataDir()) {
    this.dataDir = dataDir;
    this.filePath = path.join(this.dataDir, 'nimbus-state.json');
    this.state = createDefaultState();
    this._saveTimer = null;
    this._writing = Promise.resolve();
  }

  async load(): Promise<AppState> {
    try {
      await fs.mkdir(this.dataDir, { recursive: true });
      sweepTemps(this.filePath);
      const read = await readDurable<Partial<AppState>>(this.filePath);
      this.recovery = read.problem ? { source: read.source, problem: read.problem } : null;
      if (read.problem) console.error(`[store] ${read.problem}; loaded ${read.source === 'backup' ? 'the backup' : 'nothing'}`);
      if (!read.data) throw new Error(read.problem || 'no saved state');
      const parsed = read.data;
      const defaults = createDefaultState();
      this.state = {
        ...defaults,
        ...parsed,
        settings: {
          ...defaults.settings,
          ...(parsed.settings || {}),
          mascotVoice: false,
          apiKeys: {
            ...defaults.settings.apiKeys,
            ...(parsed.settings?.apiKeys || {}),
          },
        },
      };
      // The old limit started bots over at nearly every message; no screen ever let anyone pick it
      if (this.state.settings.antigravityMaxContextTokens === OLD_MAX_CONTEXT_TOKENS) this.state.settings.antigravityMaxContextTokens = DEFAULT_MAX_CONTEXT_TOKENS;
      // A saved file with no bots (or a broken list) opens with the default bots, never an app that cannot open
      if (!Array.isArray(this.state.projects) || !this.state.projects.length) {
        this.state.projects = defaults.projects;
        this.scheduleSave();
      }
      if (!Array.isArray(this.state.threads)) this.state.threads = defaults.threads;
      // Bots run only on Antigravity's official headless agent: the old desktop-app connection settings go
      for (const key of ['antigravityLsAddress', 'antigravityCsrfToken', 'antigravityEngine', 'antigravityAutoLaunch']) {
        delete (this.state.settings as unknown as Record<string, unknown>)[key];
      }
      // Replace the old built-in persona text (only if the user never customised it)
      const oldPersona = this.state.settings.mascotPersona || '';
      const retiredPersonas = new Set([
        'Nimbus — snappy, human-like coding & everyday task agent with smooth quality control.',
        "Talks like a person already on the job: On it, Got it, I'm in. Then the result. No corporate filler.",
      ]);
      // The retired sound-word style ("Woopie … Ops when …") resets to the plain default
      if (retiredPersonas.has(oldPersona) || /^Nimbus — snappy, \S+-style coding & everyday task cloud agent/.test(oldPersona) || dropCuteSounds(oldPersona) !== oldPersona) {
        this.state.settings.mascotPersona = defaults.settings.mascotPersona;
        this.scheduleSave();
      }
      const retiredJobs = new Set([
        'You are Nimbus, an autonomous human-like personal desktop assistant. Handle tasks directly on the user machine and reply in clear, warm, plain English.',
        "You are Nimbus. Talk like a person: On it, Got it, Yes on it, I'm in. Then do the job and give the result. Short, warm, no corporate filler.",
      ]);
      const freshNimbusJob = defaults.projects[0]?.instructions;
      if (freshNimbusJob) {
        for (const project of this.state.projects) {
          const job = project.instructions || '';
          if (retiredJobs.has(job)) {
            project.instructions = freshNimbusJob;
            this.scheduleSave();
          } else if (dropCuteSounds(job) !== job) {
            // Sentences about the old sound words go; whatever else the user wrote stays
            const kept = dropCuteSounds(job).replace(/\bThen the result\.\s*/i, '').trim();
            project.instructions = project.name.toLowerCase() === 'nimbus' || !kept || /^You are Nimbus, a small cloudy mascot\.?$/i.test(kept) ? freshNimbusJob : kept;
            this.scheduleSave();
          }
        }
      }
      // Migrate legacy pre-v1.1 default shortcut
      if (this.state.settings.globalShortcut === 'CommandOrControl+Shift+Space' && !this.state.settings.onboardingCompleted) {
        this.state.settings.globalShortcut = 'CommandOrControl+I';
        this.state.settings.studioShortcut = 'CommandOrControl+Shift+I';
        this.scheduleSave();
      }
      // A GitHub server saved with a github.com page as its address (a profile or repo) never connects:
      // it points at GitHub's MCP server instead, and a second copy of that server is dropped
      const fixedGithub = this.state.mcpServers.map((m) => (m.transport === 'http' && m.url && githubMcpUrlFor(m.url) !== m.url ? { ...m, url: githubMcpUrlFor(m.url) } : m));
      if (fixedGithub.some((m, i) => m !== this.state.mcpServers[i])) {
        const firstGithub = fixedGithub.findIndex((m) => m.transport === 'http' && isGithubMcpUrl(m.url || '') && !m.account);
        this.state.mcpServers = fixedGithub.filter((m, i) => !(m !== this.state.mcpServers[i] && i !== firstGithub && !m.account && isGithubMcpUrl(m.url || '')));
        this.scheduleSave();
      }
      // GitHub's own MCP server is always there, for everyone, from the first launch: nobody has to find
      // and add it. Signing in is GitHub's device sign-in (or the GitHub CLI's login). Removing it only
      // turns it off (removeMcpServer), so it is never lost; one that went missing is put back.
      if (!this.state.mcpServers.some((m) => m.id === GITHUB_SERVER.id || (m.transport === 'http' && isGithubMcpUrl(m.url || '') && !m.account))) {
        this.state.mcpServers.push({ ...GITHUB_SERVER, headers: {}, env: {}, args: [] });
        this.scheduleSave();
      }
      if (!this.state.settings.githubMcpSeeded) {
        this.state.settings.githubMcpSeeded = true;
        this.scheduleSave();
      }
      // Old fixed tiers (flash_lite ran every turn on an old lite model) become automatic routing
      if (this.state.settings.provider === 'antigravity-pro' && ['flash_lite', 'flash', 'pro', 'default', ''].includes(this.state.settings.model || '')) {
        this.state.settings.model = 'auto';
        this.scheduleSave();
      }
      // Routines saved before schedules (intervalMinutes / dailyAt) get one
      const routines = (this.state.routines || []).map(readRoutine);
      if (routines.some((r, i) => r !== this.state.routines[i])) this.scheduleSave();
      this.state.routines = routines;
      // Ensure built-in OS MCP server always exists
      if (!this.state.mcpServers.some((s) => s.id === 'nimbus-os-control')) {
        this.state.mcpServers.unshift(defaults.mcpServers[0]);
      }
      // Ensure every bot has a canonical single-stream primary thread (non-destructive migration)
      if (this._ensurePrimaryThreads()) {
        this.scheduleSave();
      }
    } catch {
      this.state = createDefaultState();
      // A first start saves the defaults. After a damaged file (set aside as .damaged-*), nothing is
      // written until the person changes something, so a recovery stays possible.
      if (!this.recovery) await this.saveNow();
    }
    return this.state;
  }

  scheduleSave(): void {
    clearTimeout(this._saveTimer ?? undefined);
    this._saveTimer = setTimeout(() => {
      this.saveNow().catch((err) => console.error('[store] save failed:', err));
    }, 150);
  }

  saveNow(): Promise<void> {
    clearTimeout(this._saveTimer ?? undefined);
    const write = this._writing.then(() => this._writeAtomic());
    this._writing = write.catch(() => {});
    return write;
  }

  private async _writeAtomic(): Promise<void> {
    await writeDurable(this.filePath, JSON.stringify(this.state, null, 2));
  }

  getState(): AppState {
    return this.state;
  }

  updateSettings(patch: SettingsPatch): Settings {
    this.state.settings = {
      ...this.state.settings,
      ...patch,
      apiKeys: {
        ...this.state.settings.apiKeys,
        ...(patch.apiKeys || {}),
      },
    };
    this.scheduleSave();
    return this.state.settings;
  }

  createProject({ name, emoji = '☁️', accent = '#38bdf8', description = '', instructions = '' }: CreateProjectInput): { project: Project; thread: Thread } {
    const now = new Date().toISOString();
    const project: Project = {
      id: uid('proj'),
      name: name || 'New Project',
      emoji,
      accent,
      description,
      instructions: instructions || 'You are Nimbus, a helpful multi-agent OS and MCP orchestrator.',
      knowledgeNotes: [],
      pinnedPaths: [],
      enabledServerIds: this.state.mcpServers.filter((s) => s.enabled).map((s) => s.id),
      createdAt: now,
      updatedAt: now,
    };
    this.state.projects.push(project);
    const thread = this.createThread(project.id, project.name || 'New Thread');
    project.primaryThreadId = thread.id;
    this.state.activeProjectId = project.id;
    this.state.activeThreadId = thread.id;
    this.scheduleSave();
    return { project, thread };
  }

  /**
   * Ensures every bot has a valid primaryThreadId without deleting any legacy threads.
   * Picks the most recently updated non-empty thread (or first thread, or creates one).
   */
  private _ensurePrimaryThreads(): boolean {
    let changed = false;
    for (const project of this.state.projects) {
      const existing = project.primaryThreadId
        ? this.state.threads.find((t) => t.id === project.primaryThreadId && t.projectId === project.id)
        : undefined;
      if (existing) continue;
      const owned = this.state.threads.filter((t) => t.projectId === project.id && !t.team);
      const nonEmpty = owned
        .filter((t) => (t.messages?.length || 0) > 0)
        .sort((a, b) => String(b.updatedAt || '').localeCompare(String(a.updatedAt || '')));
      const chosen = nonEmpty[0] || owned[0] || this.createThread(project.id, project.name || 'Chat', { activate: false });
      project.primaryThreadId = chosen.id;
      changed = true;
    }
    return changed;
  }

  /**
   * Returns the bot's single canonical chat thread (Grok Bot mode), creating one if missing.
   */
  getOrCreatePrimaryThread(projectId?: string | null, { activate = false }: { activate?: boolean } = {}): Thread {
    const pid = projectId || this.state.activeProjectId || this.state.projects[0]?.id;
    const project = this.state.projects.find((p) => p.id === pid);
    let thread = project?.primaryThreadId
      ? this.state.threads.find((t) => t.id === project.primaryThreadId && t.projectId === pid)
      : undefined;
    if (!thread) {
      const owned = this.state.threads.filter((t) => t.projectId === pid && !t.team);
      const nonEmpty = owned
        .filter((t) => (t.messages?.length || 0) > 0)
        .sort((a, b) => String(b.updatedAt || '').localeCompare(String(a.updatedAt || '')));
      thread = nonEmpty[0] || owned[0] || this.createThread(pid, project?.name || 'Chat', { activate: false });
      if (project) {
        project.primaryThreadId = thread.id;
        this.scheduleSave();
      }
    }
    if (activate) {
      this.state.activeProjectId = thread.projectId;
      this.state.activeThreadId = thread.id;
      this.scheduleSave();
    }
    return thread;
  }

  /** Legacy non-primary threads for a bot, newest first (read-only archive in single-stream mode). */
  getArchivedThreads(projectId: string): Thread[] {
    const project = this.state.projects.find((p) => p.id === projectId);
    const primaryId = project?.primaryThreadId;
    return this.state.threads
      .filter((t) => t.projectId === projectId && t.id !== primaryId && !t.team && (t.messages?.length || 0) > 0)
      .sort((a, b) => String(b.updatedAt || '').localeCompare(String(a.updatedAt || '')));
  }

  /** Appends (or inserts before a pending user message) an inline compaction or topic-break divider. */
  appendSystemDivider(
    threadId: string,
    content: string,
    kind: 'compaction' | 'topic-break',
    topicMeta?: TopicDividerMeta,
    beforeMessageId?: string,
  ): Message | null {
    const thread = this.state.threads.find((t) => t.id === threadId);
    if (!thread) return null;
    const msg: Message = {
      id: uid('msg'),
      role: 'system',
      content,
      createdAt: new Date().toISOString(),
      orchestration: null,
      kind,
      ...(topicMeta ? { topicMeta } : {}),
    };
    const idx = beforeMessageId ? thread.messages.findIndex((m) => m.id === beforeMessageId) : -1;
    if (idx >= 0) {
      thread.messages.splice(idx, 0, msg);
    } else {
      thread.messages.push(msg);
    }
    thread.updatedAt = msg.createdAt;
    if (kind === 'compaction') {
      thread.lastCompactedAt = msg.createdAt;
      thread.lastCompactedMessageId = msg.id;
    } else if (kind === 'topic-break') {
      thread.activeTopic = topicMeta?.topicTitle || undefined;
      thread.activeTopicStartedAt = msg.createdAt;
    }
    this.scheduleSave();
    return msg;
  }

  updateProject(projectId: string, patch: Partial<Project>): Project | null {
    const idx = this.state.projects.findIndex((p) => p.id === projectId);
    if (idx === -1) return null;
    this.state.projects[idx] = {
      ...this.state.projects[idx],
      ...patch,
      updatedAt: new Date().toISOString(),
    };
    this.scheduleSave();
    return this.state.projects[idx];
  }

  /** Turns connected apps on or off for many bots at once. Returns how many bots changed. */
  setAppsForBots(botIds: readonly string[], apps: readonly AppRef[], on: boolean): number {
    let changed = 0;
    for (const project of this.state.projects.filter((p) => botIds.includes(p.id))) {
      const patch = withApps(project, apps, on);
      if (patch && this.updateProject(project.id, patch)) changed++;
    }
    return changed;
  }

  /** The bots one account is for; null opens it to every bot. */
  setAccountBots(key: string, botIds: readonly string[] | null): void {
    const { [key]: _old, ...rest } = this.state.accountBots || {};
    const known = this.state.projects.map((p) => p.id);
    this.state.accountBots = botIds ? { ...rest, [key]: known.filter((id) => botIds.includes(id)) } : rest;
    this.scheduleSave();
  }

  deleteProject(projectId: string): boolean {
    if (this.state.projects.length <= 1) return false;
    for (const [key, ids] of Object.entries(this.state.accountBots || {})) this.state.accountBots![key] = ids.filter((id) => id !== projectId);
    this.state.projects = this.state.projects.filter((p) => p.id !== projectId);
    this.state.threads = this.state.threads.filter((t) => t.projectId !== projectId);
    if (this.state.activeProjectId === projectId) {
      const nextProj = this.state.projects[0];
      this.state.activeProjectId = nextProj.id;
      const nextThread = this.getOrCreatePrimaryThread(nextProj.id, { activate: false });
      this.state.activeThreadId = nextThread.id;
    }
    this.scheduleSave();
    return true;
  }

  /** `activate: false` leaves what the user is looking at alone (threads the app opens on its own). */
  createThread(projectId?: string | null, title = 'New Thread', { activate = true, team }: { activate?: boolean; team?: Thread['team'] } = {}): Thread {
    const now = new Date().toISOString();
    const thread: Thread = {
      id: uid('thr'),
      projectId: projectId || this.state.activeProjectId,
      title,
      createdAt: now,
      updatedAt: now,
      messages: [],
      ...(team ? { team } : {}),
    };
    this.state.threads.unshift(thread);
    if (activate) {
      this.state.activeProjectId = thread.projectId;
      this.state.activeThreadId = thread.id;
    }
    this.scheduleSave();
    return thread;
  }

  deleteThread(threadId: string): boolean {
    const target = this.state.threads.find((t) => t.id === threadId);
    if (!target) return false;
    this.state.threads = this.state.threads.filter((t) => t.id !== threadId);
    const sameProject = this.state.threads.filter((t) => t.projectId === target.projectId && !t.team);
    const owner = this.state.projects.find((p) => p.id === target.projectId);
    if (sameProject.length === 0) {
      const fresh = this.createThread(target.projectId, owner?.name || 'New Thread', { activate: this.state.activeThreadId === threadId });
      if (owner) owner.primaryThreadId = fresh.id;
    } else {
      if (owner && owner.primaryThreadId === threadId) {
        owner.primaryThreadId = sameProject[0].id;
      }
      if (this.state.activeThreadId === threadId) {
        this.state.activeThreadId = owner?.primaryThreadId || sameProject[0].id;
      }
    }
    this.scheduleSave();
    return true;
  }

  /** A branch is a snapshot, never another handle to the original messages or agent session. */
  forkThread(threadId: string, messageId: string): string {
    const parent = this.state.threads.find((thread) => thread.id === threadId);
    if (!parent) throw new Error('Chat not found.');
    const index = parent.messages.findIndex((message) => message.id === messageId);
    if (index < 0) throw new Error('Message not found in this chat.');
    const messages = structuredClone(parent.messages.slice(0, index + 1));
    for (const message of messages) {
      message.id = uid('msg');
      delete message.routineSuggestion;
      delete message.reactionNew;
      // Historical approvals are context, not actionable permissions in the new conversation.
      if (message.orchestration && typeof message.orchestration === 'object') {
        const trace = message.orchestration as { runId?: string; antigravity?: Record<string, unknown>; skillReplay?: { revision?: string } };
        trace.runId = uid('run');
        if (trace.skillReplay) delete trace.skillReplay.revision;
        if (trace.antigravity) {
          delete trace.antigravity.conversationId;
          trace.antigravity.pending = false;
          trace.antigravity.question = false;
          delete trace.antigravity.signIn;
          trace.antigravity.approval = null;
        }
      }
    }
    const branch = this.createThread(parent.projectId, `${parent.title} (branch)`);
    branch.parentThreadId = parent.id;
    branch.forkedFromMessageId = messageId;
    branch.messages = messages;
    this.scheduleSave();
    return branch.id;
  }

  setActive(projectId?: string | null, threadId?: string | null): void {
    if (projectId) this.state.activeProjectId = projectId;
    const requestedThread = threadId ? this.state.threads.find((t) => t.id === threadId) : undefined;
    const threadMatchesProject = requestedThread && (!projectId || requestedThread.projectId === projectId);
    if (threadMatchesProject) {
      this.state.activeThreadId = requestedThread.id;
      if (!projectId) this.state.activeProjectId = requestedThread.projectId;
    } else if (projectId) {
      const primary = this.getOrCreatePrimaryThread(projectId, { activate: false });
      this.state.activeThreadId = primary.id;
    }
    this.scheduleSave();
  }

  setThreadUnread(threadId: string, unread: boolean, seenReplyId?: string): boolean {
    const thread = this.state.threads.find((item) => item.id === threadId);
    if (!thread) return false;
    if (seenReplyId !== undefined &&
        (unread || thread.unread?.kind !== 'reply' || thread.unread.messageId !== seenReplyId)) return false;
    if (unread ? thread.unread?.kind === 'manual' : !thread.unread) return false;
    if (unread) thread.unread = { kind: 'manual' };
    else delete thread.unread;
    this.scheduleSave();
    return true;
  }

  appendMessage(threadId: string, message: MessageInput): Message | null {
    const thread = this.state.threads.find((t) => t.id === threadId);
    if (!thread) return null;
    const msg: Message = {
      id: message.id || uid('msg'),
      role: message.role,
      content: message.content,
      createdAt: message.createdAt || new Date().toISOString(),
      orchestration: message.orchestration || null,
      ...(message.attachments ? { attachments: message.attachments } : {}),
      ...(message.proactive ? { proactive: true } : {}),
      ...(message.aside ? { aside: true } : {}),
      ...(message.kind ? { kind: message.kind } : {}),
      ...(message.topicMeta ? { topicMeta: message.topicMeta } : {}),
      ...(message.handoff ? { handoff: message.handoff } : {}),
      ...(message.team ? { team: message.team } : {}),
      ...(message.by ? { by: message.by } : {}),
      ...(message.prWatch ? { prWatch: message.prWatch } : {}),
    };
    thread.messages.push(msg);
    if (msg.role === 'assistant' && msg.content.trim() && thread.unread?.kind !== 'manual') {
      thread.unread = { kind: 'reply', messageId: msg.id, firstId: thread.unread?.firstId ?? thread.unread?.messageId ?? msg.id };
    }
    thread.updatedAt = msg.createdAt;
    if (thread.messages.length === 1 && msg.role === 'user' && (thread.title === 'New Thread' || thread.title.endsWith('Thread 1'))) {
      thread.title = msg.content.slice(0, 44).trim() + (msg.content.length > 44 ? '…' : '');
    }
    this.scheduleSave();
    return msg;
  }

  replaceMessageContent(
    threadId: string,
    messageId: string,
    content: string,
    rewriteMode?: 'shorter' | 'detail',
  ): Message | null {
    const thread = this.state.threads.find((t) => t.id === threadId);
    if (!thread) return null;
    const msg = thread.messages.find((m) => m.id === messageId && m.role === 'assistant');
    if (!msg) return null;
    if (msg.previousContent === undefined) msg.previousContent = msg.content;
    msg.content = content;
    if (rewriteMode) msg.rewriteMode = rewriteMode;
    thread.updatedAt = new Date().toISOString();
    this.scheduleSave();
    return msg;
  }

  /** The chat keeps its place in the list: a reaction is not a new message. */
  setReaction(threadId: string, messageId: string, reaction: string | null): Message | null {
    const msg = this.state.threads.find((t) => t.id === threadId)?.messages.find((m) => m.id === messageId && m.role === 'assistant');
    if (!msg) return null;
    if (reaction) {
      msg.reaction = reaction;
      msg.reactionNew = true;
    } else {
      delete msg.reaction;
      delete msg.reactionNew;
    }
    this.scheduleSave();
    return msg;
  }

  /** Reactions this bot has not heard of yet, oldest first. Each is handed over once. */
  takeReactions(projectId: string): { reaction: string; content: string }[] {
    const found = this.state.threads
      .filter((t) => t.projectId === projectId && !t.team)
      .flatMap((t) => t.messages.filter((m) => m.reactionNew && m.reaction))
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    for (const m of found) delete m.reactionNew;
    if (found.length) this.scheduleSave();
    return found.map((m) => ({ reaction: m.reaction!, content: m.content }));
  }

  undoMessageRewrite(threadId: string, messageId: string): Message | null {
    const thread = this.state.threads.find((t) => t.id === threadId);
    if (!thread) return null;
    const msg = thread.messages.find((m) => m.id === messageId && m.role === 'assistant');
    if (!msg || msg.previousContent === undefined) return null;
    msg.content = msg.previousContent;
    delete msg.previousContent;
    delete msg.rewriteMode;
    thread.updatedAt = new Date().toISOString();
    this.scheduleSave();
    return msg;
  }

  upsertMcpServer(serverConfig: McpServerInput): McpServerConfig {
    const id = serverConfig.id || uid('mcp');
    const record: McpServerConfig = {
      id,
      name: serverConfig.name || id,
      transport: serverConfig.transport || 'stdio',
      builtin: Boolean(serverConfig.builtin),
      enabled: serverConfig.enabled !== false,
      command: serverConfig.command || '',
      args: Array.isArray(serverConfig.args) ? serverConfig.args : [],
      url: serverConfig.transport === 'http' ? githubMcpUrlFor(serverConfig.url || '') : serverConfig.url || '',
      headers: serverConfig.headers || {},
      env: serverConfig.env || {},
      cwd: serverConfig.cwd || '',
      description: serverConfig.description || '',
      ...(serverConfig.account ? { account: String(serverConfig.account).trim().slice(0, 60) } : {}),
      ...(serverConfig.setup?.length ? { setup: serverConfig.setup } : {}),
    };
    const idx = this.state.mcpServers.findIndex((s) => s.id === id);
    if (idx >= 0) this.state.mcpServers[idx] = record;
    else this.state.mcpServers.push(record);
    this.scheduleSave();
    return record;
  }

  removeMcpServer(serverId: string): boolean {
    const target = this.state.mcpServers.find((s) => s.id === serverId);
    if (!target || target.builtin) return false;
    // GitHub (the main account) stays for everyone: removing it turns it off
    if (target.transport === 'http' && !target.account && isGithubMcpUrl(target.url || '') && !this.state.mcpServers.some((s) => s !== target && s.transport === 'http' && !s.account && isGithubMcpUrl(s.url || ''))) {
      target.enabled = false;
      this.scheduleSave();
      return true;
    }
    this.state.mcpServers = this.state.mcpServers.filter((s) => s.id !== serverId);
    this.scheduleSave();
    return true;
  }
}
