import { EventEmitter } from 'node:events';
import crypto from 'node:crypto';
import { callLLMWithTools } from './llm-providers.ts';
import type { LlmMessage } from './llm-providers.ts';
import { discoverAntigravityCustomizations } from './antigravity-pro.ts';
import { findMissingConnector } from '../shared/connector-hints.ts';
import { AntigravityBot, BotError } from './antigravity-bot/bot.ts';
import type { AntigravityBotOptions, Approval, ChecklistItem, TokenCounts, WorkLandedEvent } from './antigravity-bot/bot.ts';
import { milestoneLine } from './antigravity-bot/checklist.ts';
import { tryFastLocalCommand } from './fast-router.ts';
import type { FastToolResult } from './fast-router.ts';
import {
  runNativeCliAgent,
  writeRuntimeMcpConfig,
  ensureGeminiCliMcpRegistered,
  ensureGrokCliMcpRegistered,
} from './cli-agent-runner.ts';
import type { CliToolStart, CliToolEnd } from './cli-agent-runner.ts';
import type { NimbusStore, Thread, Project, Settings, Message } from './store.ts';
import type { McpHub, HubTool, ToolRisk } from './mcp-hub.ts';
// @ts-ignore -- mcp-server/ stays plain JS without declarations (TS7016); typed via ToolRisk below.
import { classifyToolRisk as classifyToolRiskUntyped } from '../mcp-server/tool-risk.mjs';
import { readTakeover, setTakeover } from '../mcp-server/computer-use.mjs';
import { getDataDir } from './store.ts';
import type { RoutingMode } from './antigravity-bot/model-router.ts';
import type { TurnRouting } from './antigravity-bot/bot.ts';
import { Handoffs, extractHandoffs, collectPrompt } from './handoffs.ts';
import { ReportStore } from './reports.ts';
import type { Handoff, HandoffNote, HandoffRunResult, LeadJob } from './handoffs.ts';
import { parseSlashSkill } from '../shared/skill-slash.ts';
import { parseFanoutCommand, runFanout } from './fanout.ts';
import { WorkflowRecorder } from './workflow-recorder.ts';
import { pickHumanAck, pickCloudLine, CLOUD_VOICE_RULE, PREP_VOICE_RULE, DEFAULT_CLOUD_PERSONA } from '../shared/voice.ts';
import { describeToolStep } from '../shared/humanize-tool.ts';
import { buildPrep, checklistFrom, formatPrepReminder } from './antigravity-bot/prep.ts';
import { isAutonomous } from '../mcp-server/autonomous.mjs';
import { BOT_TEAMS } from '../shared/bot-teams.ts';
import { isLeadTemplate, shouldStartLeadRun } from '../shared/tasks.ts';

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
  dataUrl: string;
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
  silent?: boolean;
  routing?: TurnRouting | null;
  landed?: boolean;
}

export interface OrchestrationTrace {
  runId: string;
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
}

export type OrchestratorEvent =
  | { type: 'run_start'; threadId: string; trace: OrchestrationTrace; userMsg: Message | null }
  | { type: 'stream'; threadId: string; text: string; trace: OrchestrationTrace }
  | { type: 'step_start' | 'step_complete'; threadId: string; trace: OrchestrationTrace; step: TraceStep }
  | { type: 'checklist'; threadId: string; trace: OrchestrationTrace }
  | { type: 'run_complete'; threadId: string; trace: OrchestrationTrace; assistantMsg: Message | null }
  | { type: 'run_error'; threadId: string; trace: OrchestrationTrace; assistantMsg: Message | null; error: string }
  | { type: 'proactive_message'; threadId: string; assistantMsg: Message | null };

export interface BotNotification {
  threadId: string;
  title: string;
  body: string;
}

export interface RunPromptOptions {
  prompt: string;
  threadId?: string | null;
  projectId?: string | null;
  source?: string;
  /** Set when another bot handed this prompt over; stored on the prompt's message. */
  handoff?: HandoffNote;
}

export type RunPromptResult =
  | { ok: true; threadId: string; userMsg: Message | null; assistantMsg: Message | null; trace: OrchestrationTrace; pending?: boolean }
  | { ok: false; error: string; threadId: string; userMsg: Message | null; assistantMsg: Message | null; trace: OrchestrationTrace };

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

function assignAgentForTool(serverId: string, toolName: string): AgentInfo {
  if (serverId !== 'nimbus-os-control') return AGENT_ROSTER[3]; // MCP Connector
  if (['os_fs_list', 'os_fs_read', 'os_fs_write', 'os_fs_search', 'os_shell_exec', 'os_search_files'].includes(toolName)) {
    return AGENT_ROSTER[2]; // Code Architect
  }
  return AGENT_ROSTER[1]; // OS Operator
}

function buildSystemPrompt(project: Project, settings: Settings, tools: HubTool[], prepNote = ''): string {
  const notesText = (project.knowledgeNotes || [])
    .map((n) => `### Note: ${n.title}\n${n.content}`)
    .join('\n\n');
  const pinnedText = (project.pinnedPaths || []).length
    ? `\nPinned reference paths (optional — you can still access anywhere on disk):\n${project.pinnedPaths.map((p) => `- ${p}`).join('\n')}`
    : '\nNo locked workspace folder is required; operate freely across any path the user mentions.';

  const toolSummary = tools.map((t) => `- ${t.fullName}: ${t.description || t.name}`).join('\n');

  return [
    `You are Nimbus, a small cloudy mascot on ${process.platform === 'darwin' ? 'macOS' : process.platform === 'win32' ? 'Windows' : process.platform}. ${CLOUD_VOICE_RULE} ${PREP_VOICE_RULE}`,
    `Persona: ${settings.mascotPersona || DEFAULT_CLOUD_PERSONA}`,
    prepNote,
    `Active Project: "${project.name}"`,
    project.instructions ? `Project Instructions:\n${project.instructions}` : '',
    notesText ? `Project Knowledge:\n${notesText}` : '',
    pinnedText,
    `\nQuality Control Protocol:`,
    `1. Prefer calling real MCP tools rather than guessing OS state or file contents.`,
    `2. For coding tasks, inspect files first, make clean edits, and verify results (syntax, tests, or git status) when relevant.`,
    `3. For everyday OS tasks, execute smoothly and confirm what changed in 1-3 crisp lines.`,
    `4. Never invent tool outputs. If a tool was denied by Smart Guard or errored, state it clearly and offer the next step.`,
    `\nAvailable MCP Tools (${tools.length}):\n${toolSummary || '(none connected)'}`,
  ]
    .filter(Boolean)
    .join('\n');
}

export class NimbusOrchestrator extends EventEmitter {
  store: NimbusStore;
  mcpHub: McpHub;
  activeRun: OrchestrationTrace | null;
  _cancelActive: (() => void) | null;
  mascotState: MascotState;
  agBot: AntigravityBot;
  handoffs: Handoffs;
  reports: ReportStore;
  recorder: WorkflowRecorder;
  /** Threads with a lead run still in flight (first turn, workers, or collect). */
  private leadThreads = new Set<string>();
  /** Original goal text for a thread's current lead run, used when collecting. */
  private leadGoals = new Map<string, string>();

  /** `botOptions` adjusts the Antigravity Bot (tests pass fast timings). */
  constructor(store: NimbusStore, mcpHub: McpHub, botOptions: Partial<AntigravityBotOptions> = {}) {
    super();
    this.store = store;
    this.mcpHub = mcpHub;
    this.activeRun = null;
    this._cancelActive = null;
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
    });
    this.agBot.on('work-landed', (ev) => this._onWorkLanded(ev));
    this.reports = new ReportStore(store.dataDir);
    this.recorder = new WorkflowRecorder();
    this.handoffs = new Handoffs({
      store,
      run: async ({ prompt, projectId, threadId, note }) => handoffOutcome(await this.runPrompt({ prompt, projectId, threadId, source: 'handoff', handoff: note })),
      posted: (threadId, assistantMsg) => this.emit('orchestrator:event', { type: 'proactive_message', threadId, assistantMsg }),
      collect: (job, results) => this._collectLead(job, results),
      unattended: () => this._isAutonomous(),
    });
    this.agBot.on('usage', (u) => this.emit('antigravity:usage', u));
    this.agBot.on('approval', ({ threadKey, approval }) => {
      const what = approval.description || approval.target || approval.action;
      this.setMascotState({ mood: 'approval', statusText: 'Needs your OK', lastReplyPreview: what.slice(0, 140) });
      this.emit('bot:notify', { threadId: threadKey, title: 'Needs your OK', body: what.slice(0, 180) });
    });
    this.agBot.on('question', ({ threadKey, questions }) => {
      this.setMascotState({ mood: 'approval', statusText: 'Needs your decision', lastReplyPreview: questions[0]?.question?.slice(0, 140) || '' });
      this.emit('bot:notify', { threadId: threadKey, title: 'Needs your decision', body: (questions[0]?.question || '').slice(0, 180) });
    });

    this.mcpHub.on('approval:request', (req: { toolName: string }) => {
      this.setMascotState({
        mood: 'approval',
        statusText: `Approve ${req.toolName}?`,
        activeTool: req.toolName,
      });
    });
    this.mcpHub.on('approval:resolved', () => {
      if (this.activeRun) {
        this.setMascotState({
          mood: 'orchestrating',
          statusText: 'Continuing orchestration…',
        });
      }
    });
  }

  getMascotState(): MascotState {
    return this.mascotState;
  }

  cancelActiveRun(): boolean {
    let stopped = false;
    if (typeof this._cancelActive === 'function') {
      this._cancelActive();
      this._cancelActive = null;
      stopped = true;
    }
    const jobs = this.handoffs.cancelAllJobs('Stopped.');
    if (jobs.length) stopped = true;
    const threads = [...this.leadThreads];
    this.leadThreads.clear();
    this.leadGoals.clear();
    for (const threadId of threads) {
      this.emit('orchestrator:event', { type: 'lead_done', threadId });
    }
    if (stopped) this.setMascotState({ mood: 'idle', statusText: 'Stopped' });
    return stopped;
  }

  setMascotState(patch: Partial<MascotState>): void {
    this.mascotState = { ...this.mascotState, ...patch };
    this.emit('mascot:state', this.mascotState);
  }

  /**
   * Main entrypoint for both Studio IDE and Floating Cloud Mascot.
   */
  async runPrompt({ prompt, threadId, projectId, source = 'studio', handoff }: RunPromptOptions): Promise<RunPromptResult> {
    const state = this.store.getState();
    const resolvedThreadId = threadId || state.activeThreadId;
    const thread: OrchestratorThread = state.threads.find((t) => t.id === resolvedThreadId) || state.threads[0];
    const project: OrchestratorProject =
      state.projects.find((p) => p.id === (projectId || thread?.projectId || state.activeProjectId)) ||
      state.projects[0];

    const settings = state.settings;
    if (source === 'studio' || source === 'mascot') {
      state.lastUserActivityAt = new Date().toISOString(); // routines pause when the user is away
      // The user took over the computer earlier; a new message from them hands the controls back
      try {
        if (readTakeover(getDataDir()).active) setTakeover(getDataDir(), false);
      } catch {
        /* a missing data dir means there is nothing to clear */
      }
    }
    const runId = `run_${crypto.randomBytes(4).toString('hex')}`;
    const startedAt = Date.now();
    const ack = pickHumanAck(startedAt);

    const visible = source !== 'collect';
    const userMsg = visible
      ? this.store.appendMessage(thread.id, {
          role: 'user',
          content: prompt,
          ...(handoff ? { handoff } : {}),
        })
      : null;

    const trace: OrchestrationTrace = {
      runId,
      source,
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

    this.activeRun = trace;
    this.emit('orchestrator:event', { type: 'run_start', threadId: thread.id, trace, userMsg });
    this.setMascotState({
      mood: 'thinking',
      statusText: 'Looking into it',
      activeAgent: AGENT_ROSTER[0],
      activeTool: null,
    });

    // "@Inbox Bot …": the mentioned bot takes this message in a thread of its own; this bot does not run
    const handedOff = USER_SOURCES.has(source) && userMsg ? this.handoffs.fromUser({ threadId: thread.id, projectId: project.id, prompt, messageId: userMsg.id }) : null;
    if (handedOff) {
      trace.qc = { status: 'verified', score: 100, checks: [], durationMs: Date.now() - startedAt };
      this.activeRun = null;
      const assistantMsg = thread.messages[thread.messages.length - 1] ?? null;
      this.emit('orchestrator:event', { type: 'run_complete', threadId: thread.id, trace, assistantMsg });
      this.setMascotState({ mood: 'success', statusText: handedOff.status === 'refused' ? 'Not handed off' : 'Handed off', activeTool: null });
      return { ok: true, threadId: thread.id, userMsg, assistantMsg, trace };
    }

    const leadRun =
      USER_SOURCES.has(source) &&
      shouldStartLeadRun({
        isLead: isLeadTemplate(project.templateId, TEAM_LEAD_IDS),
        autonomous: this._isAutonomous(),
        prompt,
        source,
      });

    if (leadRun && this.leadThreads.has(thread.id)) {
      this.activeRun = null;
      const assistantMsg = this.store.appendMessage(thread.id, {
        role: 'assistant',
        content: "I'm still working on the last one. Hit Stop if you want me to drop it and take this instead.",
        proactive: true,
      });
      this.emit('orchestrator:event', { type: 'proactive_message', threadId: thread.id, assistantMsg });
      this.emit('orchestrator:event', { type: 'run_complete', threadId: thread.id, trace, assistantMsg });
      this.setMascotState({ mood: 'idle', statusText: 'Still working', activeTool: null });
      return { ok: true, threadId: thread.id, userMsg, assistantMsg, trace };
    }

    const collect = leadRun || source === 'collect' || this.leadGoals.has(thread.id);

    const execute = (): Promise<RunPromptResult> => this._runTurn({ prompt, thread, project, source, settings, trace, startedAt, userMsg, collect });

    if (leadRun) {
      this.leadThreads.add(thread.id);
      this.leadGoals.set(thread.id, prompt);
      const ackMsg = this.store.appendMessage(thread.id, {
        role: 'assistant',
        content: `${ack} I'll break this down and work through it in the background.`,
        proactive: true,
      });
      this.emit('orchestrator:event', { type: 'lead_ack', threadId: thread.id, assistantMsg: ackMsg, trace });
      this.setMascotState({ mood: 'orchestrating', statusText: 'Working in the background', activeTool: null });
      void execute().finally(() => this._releaseLead(thread.id));
      return { ok: true, pending: true, threadId: thread.id, userMsg, assistantMsg: ackMsg, trace };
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
  }): Promise<RunPromptResult> {
    try {
      const allowedServers = project.enabledServerIds?.length ? project.enabledServerIds : null;
      const availableTools: HubTool[] = this.mcpHub.getAllTools(allowedServers);

      // 1. Sub-100ms Local Natural-Language Daily & Coding Router (never touches slow cloud!)
      const instantReply = await tryFastLocalCommand({
        prompt,
        store: this.store,
        mcpHub: this.mcpHub,
        execTool: (serverId: string, toolName: string, args: Record<string, unknown>) =>
          this._executeTracedTool({ serverId, toolName, args, trace, threadId: thread.id }),
      });

      let finalReply = '';
      const emitStream = (partialText: string): void => {
        this.emit('orchestrator:event', { type: 'stream', threadId: thread.id, text: partialText, trace });
      };

      // Resolve `/skill-name [args]` against saved nimbus-* skills (keeping the user's raw message in chat)
      const slashSkill = instantReply === null ? parseSlashSkill(prompt, await this.agBot.skills.list().catch(() => [])) : null;
      const effectivePrompt = slashSkill ? slashSkill.expandedPrompt : prompt;
      const bareFanout = instantReply === null && !slashSkill && /^\/fanout\s*$/i.test(prompt.trim());
      const fanoutCmd = instantReply === null && !slashSkill && !bareFanout ? parseFanoutCommand(prompt) : null;

      // A job the person typed for an app that is not connected (Gmail, Sheets, Slack…): say so with a
      // connect link. Hand-offs and routines run as they are; their own errors say what failed.
      const missing = instantReply === null && !bareFanout && !fanoutCmd && USER_SOURCES.has(source)
        ? await this._connectedNames(project).then((names) => findMissingConnector(effectivePrompt, names)).catch(() => null)
        : null;

      if (instantReply !== null) {
        finalReply = instantReply;
      } else if (bareFanout) {
        finalReply = `${pickCloudLine('agree', 12)}. Try \`/fanout <topic>\` or \`/fanout task 1; task 2; task 3\` (up to 4 parallel read-only tracks).`;
      } else if (missing) {
        finalReply = missing.reply;
        this.setMascotState({ mood: 'idle', statusText: `Connect ${missing.service.label}`, activeTool: null });
      } else if (fanoutCmd) {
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
        this._cancelActive = () => {
          cancelled = true;
          for (const fn of cancelFns) {
            try { fn(); } catch { /* ignore */ }
          }
        };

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
          const lead = pickCloudLine(summary.succeeded > 0 ? 'agree' : 'oops', summary.markdown.length);
          finalReply = `${lead}. ${summary.markdown}`;
        } finally {
          this._cancelActive = null;
        }
      } else if (String(settings.provider || '').startsWith('cli-')) {
        // Native Signed-In Streaming CLI Bot (Antigravity agy / Gemini / Grok / Claude Code)
        // Runs 100% INSIDE Nimbus with live streaming text, live MCP tool trace, and per-thread --resume!
        this.setMascotState({
          mood: 'orchestrating',
          statusText: 'Looking into it',
          activeAgent: AGENT_ROSTER[0],
        });

        const mcpConfigPath = await writeRuntimeMcpConfig(
          this.store.dataDir,
          this.store,
          this.mcpHub.getBuiltinMcpPath()
        );
        if (settings.provider === 'cli-gemini') {
          await ensureGeminiCliMcpRegistered(this.mcpHub.getBuiltinMcpPath());
        } else if (settings.provider === 'cli-grok') {
          await ensureGrokCliMcpRegistered(this.mcpHub.getBuiltinMcpPath());
        }

        const existingSessionId = thread.cliSessions?.[settings.provider] || null;
        const stepByToolId = new Map<string, TraceStep>();

        const prepNote = await this._prepNote(project, thread, availableTools);
        const cliRes = await runNativeCliAgent({
          engineId: settings.provider,
          prompt: effectivePrompt,
          systemInstructions: project.instructions || '',
          prepNote,
          safetyMode: settings.safetyMode || 'smart',
          sessionId: existingSessionId,
          mcpConfigPath,
          model: settings.model || 'default',
          onPartialText: (txt: string) => {
            emitStream(txt);
            this.setMascotState({
              mood: 'speaking',
              statusText: 'Writing reply…',
              lastReplyPreview: txt.slice(-140),
            });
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
              step.label = describeToolStep(step.toolName, step.args, false);
              step.durationMs = step._startedAt ? Date.now() - step._startedAt : 0;
              step.outputPreview = String(res.output || '').slice(0, 2000);
              delete step._startedAt;
              if (step.status === 'done') this.recorder.record({ toolName: step.toolName, label: step.label, args: step.args, risk: step.risk });
              this.emit('orchestrator:event', { type: 'step_complete', threadId: thread.id, trace, step });
            }
          },
          registerCancel: (fn: () => void) => {
            this._cancelActive = fn;
          },
        });

        this._cancelActive = null;
        if (cliRes.sessionId) {
          thread.cliSessions = { ...(thread.cliSessions || {}), [settings.provider]: cliRes.sessionId };
          this.store.scheduleSave();
        }
        finalReply = cliRes.text;
      } else if (settings.provider === 'antigravity-pro') {
        this.setMascotState({
          mood: 'orchestrating',
          statusText: 'Looking into it',
          activeAgent: AGENT_ROSTER[0],
        });
        const allCustomizations = await discoverAntigravityCustomizations();
        const disabledIds = new Set(project.disabledIntegrationIds || []);
        const activeIntegrations = allCustomizations
          .filter((i) => i.connected && !disabledIds.has(i.id))
          .map((i) => (i.cli ? `${i.name} (${i.cli})` : i.name));

        // Include last 6 turns of Nimbus thread history so Antigravity Pro keeps natural multi-turn memory
        const priorMessages = (thread.messages || []).slice(0, -1).slice(-6);
        const historyContext = priorMessages
          .map((m) => `${m.role === 'user' ? 'User' : 'Nimbus'}: ${m.content.slice(0, 350)}`)
          .join('\n');

        const agyRes = await this.agBot.runTurn({
          threadKey: thread.id,
          prompt: effectivePrompt,
          botName: project.name || 'Nimbus',
          persona: settings.mascotPersona || '',
          instructions: project.instructions || '',
          integrations: activeIntegrations,
          scope: project.scope?.length ? project.scope : null,
          handoffTargets: this.handoffs.targetsFor(project.id),
          handoffRoles: this.handoffs.rolesFor(project.id),
          historyContext,
          routing: routingModeOf(settings.model),
          title: thread.title || project.name || 'Nimbus',
          onText: (txt) => {
            emitStream(txt);
            this.setMascotState({
              mood: 'speaking',
              statusText: 'Writing reply…',
              lastReplyPreview: txt.slice(-140),
            });
          },
          onToolCall: (tc) => {
            // Mark any prior running step done as soon as Antigravity advances to the next action
            for (const prev of trace.steps) {
              if (prev.status === 'running') {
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
            const running = trace.steps.find((s) => s.status === 'running');
            if (!running) return;
            running.status = tr.status === 'error' ? 'error' : 'done';
            running.label = describeToolStep(running.toolName, running.args, false);
            running.durationMs = running._startedAt ? Date.now() - running._startedAt : 0;
            running.outputPreview = String(tr.error || tr.output || '').slice(0, 1200);
            delete running._startedAt;
            if (running.status === 'done') this.recorder.record({ toolName: running.toolName, label: running.label, args: running.args, risk: running.risk });
            this.emit('orchestrator:event', { type: 'step_complete', threadId: thread.id, trace, step: running });
          },
          onChecklist: (items) => {
            trace.checklist = items;
            this.emit('orchestrator:event', { type: 'checklist', threadId: thread.id, trace });
            const line = milestoneLine(items);
            if (line) {
              this.setMascotState({ mood: 'orchestrating', statusText: line, activeTool: null });
            }
          },
          registerCancel: (fn: () => void) => {
            this._cancelActive = fn;
          },
        });
        this._cancelActive = null;
        for (const s of trace.steps) {
          if (s.status === 'running') {
            s.status = 'done';
            s.label = describeToolStep(s.toolName, s.args, false);
            s.durationMs = s._startedAt ? Date.now() - s._startedAt : s.durationMs;
            delete s._startedAt;
          }
        }
        if (agyRes.checklist.length) trace.checklist = agyRes.checklist;
        finalReply = agyRes.silent ? 'Checked: nothing needs your attention.' : agyRes.text;
        trace.antigravity = {
          conversationId: agyRes.conversationId,
          reused: agyRes.reused,
          model: agyRes.model,
          tokens: agyRes.tokens,
          pending: agyRes.pending,
          question: Boolean(agyRes.question),
          approval: agyRes.approval || null,
          silent: Boolean(agyRes.silent),
          routing: agyRes.routing || null,
        };
      } else {
        const hasLlmKey =
          settings.provider === 'ollama' ||
          (settings.provider !== 'local' && Boolean((settings.apiKeys as unknown as Record<string, string | undefined>)?.[settings.provider]));

        if (hasLlmKey) {
          const prepNote = await this._prepNote(project, thread, availableTools);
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

      // Quality Guardian verification pass
      this._runQualityGuardian(trace, startedAt);

      // Hand-off blocks are for Nimbus, not the user: post the reply without them, then start them
      const { text: shownReply, requests } = extractHandoffs(finalReply);
      finalReply = shownReply || (requests.length ? 'Passing this on.' : finalReply);
      // Report blocks become stored pages with an "Open report" link
      finalReply = this._publishReports(finalReply, project.id, thread.id);
      const assistantMsg = this.store.appendMessage(thread.id, {
        role: 'assistant',
        content: finalReply,
        orchestration: trace,
      });
      if (requests.length && assistantMsg) this.handoffs.fromReply({ threadId: thread.id, projectId: project.id, requests, messageId: assistantMsg.id, collect, goal: this.leadGoals.get(thread.id) || prompt });
      // The user answered a handed-off thread's approval or question here: the asking thread gets the result
      const ag = trace.antigravity;
      if (source !== 'handoff' && !ag?.pending && !ag?.approval && !ag?.question) this.handoffs.landed(thread.id, finalReply);

      this.activeRun = null;
      this.emit('orchestrator:event', { type: 'run_complete', threadId: thread.id, trace, assistantMsg });

      const shortPreview = finalReply.replace(/[#`*]/g, '').split('\n').find((l) => l.trim()) || 'Yayyyyyy';
      this.setMascotState({
        mood: trace.qc.status === 'warn' ? 'speaking' : 'success',
        statusText: pickCloudLine('agree', startedAt),
        activeAgent: AGENT_ROSTER[4],
        activeTool: null,
        lastReplyPreview: shortPreview.slice(0, 140),
      });

      setTimeout(() => {
        if (!this.activeRun) {
          this.setMascotState({
            mood: 'idle',
            statusText: 'Ready on your desktop',
            activeAgent: AGENT_ROSTER[0],
          });
        }
      }, 4500);

      return { ok: true, threadId: thread.id, userMsg, assistantMsg, trace };
    } catch (err) {
      const errorMessage = (err as Error | undefined)?.message || String(err);
      trace.qc = {
        status: 'error',
        score: 0,
        checks: [{ label: 'Execution failed', ok: false, detail: errorMessage }],
        durationMs: Date.now() - startedAt,
      };
      // Antigravity Bot errors are already written for the user (quota, signed out, not running, ...)
      const content =
        err instanceof BotError
          ? err.message
          : `Ops. I hit a snag while orchestrating that task:\n\n> ${errorMessage}\n\nCheck your API key / model in **Settings**, or switch to **Nimbus Instant OS Router** for zero-key desktop control.`;
      const assistantMsg = this.store.appendMessage(thread.id, {
        role: 'assistant',
        content,
        orchestration: trace,
      });
      this.activeRun = null;
      this.emit('orchestrator:event', { type: 'run_error', threadId: thread.id, trace, assistantMsg, error: errorMessage });
      this.setMascotState({
        mood: 'error',
        statusText: 'Ops',
        lastReplyPreview: errorMessage.slice(0, 120),
      });
      return { ok: false, error: errorMessage, threadId: thread.id, userMsg, assistantMsg, trace };
    }
  }

  private _isAutonomous(): boolean {
    try {
      return isAutonomous(this.store.dataDir);
    } catch {
      return false;
    }
  }

  private _releaseLead(threadId: string): void {
    const open = this.handoffs.listJobs().some((j) => j.leadThreadId === threadId && (j.status === 'in_progress' || j.status === 'for_review'));
    if (open) return;
    this.leadThreads.delete(threadId);
    this.leadGoals.delete(threadId);
    this.emit('orchestrator:event', { type: 'lead_done', threadId });
  }

  /** Wake the lead once with sibling results. The collect prompt is not posted as a user message. */
  private _collectLead(job: LeadJob, results: Array<{ handoff: Handoff; text: string }>): void {
    const projects = this.store.getState().projects;
    const nameOf = (id: string | null) => projects.find((p) => p.id === id)?.name || 'Nimbus';
    const prompt = collectPrompt(
      job,
      results.map((r) => ({ handoff: r.handoff, to: nameOf(r.handoff.toProjectId), text: r.text })),
    );
    this.leadThreads.add(job.leadThreadId);
    void this.runPrompt({ prompt, projectId: job.leadProjectId, threadId: job.leadThreadId, source: 'collect' }).finally(() => this._releaseLead(job.leadThreadId));
  }

  /**
   * Background work finished after the turn ended ("work landed"): post it into the thread
   * like a human colleague following up, and ask the host to notify the user.
   */
  _onWorkLanded({ threadKey, botName, text, tokens, conversationId, approval, checklist }: WorkLandedEvent): void {
    const state = this.store.getState();
    const thread = state.threads.find((t) => t.id === threadKey);
    if (!thread || !text) return;
    const { text: shown, requests } = extractHandoffs(text);
    const content = this._publishReports(shown, thread.projectId, thread.id) || 'Passing this on.';
    const last = thread.messages[thread.messages.length - 1];
    if (last?.role === 'assistant' && last.content === content) return;
    const assistantMsg = this.store.appendMessage(thread.id, {
      role: 'assistant',
      content,
      proactive: true,
      orchestration: {
        runId: `landed_${crypto.randomBytes(3).toString('hex')}`,
        source: 'antigravity-bot',
        provider: 'antigravity-pro',
        startedAt: new Date().toISOString(),
        agentsUsed: ['nimbus-core'],
        steps: [],
        ...(checklist?.length ? { checklist } : {}),
        screenshots: [],
        qc: { status: 'verified', score: 100, checks: [], durationMs: 0 },
        antigravity: { conversationId, tokens, pending: false, landed: true, approval: approval || null },
      },
    });
    this.emit('orchestrator:event', { type: 'proactive_message', threadId: thread.id, assistantMsg });
    if (requests.length && assistantMsg) this.handoffs.fromReply({ threadId: thread.id, projectId: thread.projectId, requests, messageId: assistantMsg.id, collect: this.leadGoals.has(thread.id), goal: this.leadGoals.get(thread.id) || shown });
    if (shown && !approval) this.handoffs.landed(thread.id, shown); // a bot that was handed this work finished it in the background
    const preview = content.replace(/[#`*_>]/g, '').split('\n').find((l) => l.trim()) || 'Yayyyyyy';
    if (!this.activeRun) {
      this.setMascotState({ mood: 'success', statusText: 'Yayyyyyy', lastReplyPreview: preview.slice(0, 140) });
    }
    if (!approval) this.emit('bot:notify', { threadId: thread.id, title: botName || 'Nimbus', body: preview.slice(0, 180) }); // approvals notify on their own
  }

  /** Stores the report blocks in a reply and puts "Open report" links in their place. Never breaks a reply. */
  _publishReports(text: string, projectId: string | null, threadId: string): string {
    try {
      return this.reports.publishFromReply(text, { projectId, threadId }).text;
    } catch (err) {
      console.warn('[reports] could not store a report:', (err as Error).message);
      return text;
    }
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
      }),
      { compact: true, continuing },
    );
  }

  async resetAntigravityThread(threadId: string): Promise<void> {
    await this.agBot.resetThread(threadId);
  }

  getAntigravityApprovalRules() {
    return this.agBot.getApprovalRules();
  }

  /** Names, ids and URLs of every connected MCP server and Antigravity integration this bot may use. */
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

  async _runAutonomousLlmLoop({ thread, project, settings, availableTools, trace, onPartialText, prepNote = '' }: LlmLoopOptions): Promise<string> {
    const systemPrompt = buildSystemPrompt(project, settings, availableTools, prepNote);
    // Use recent conversation history (last 14 messages)
    // Stored messages are user/assistant turns; tool turns only exist inside this loop.
    const convMessages: LlmMessage[] = thread.messages.slice(-14).map((m) => ({
      role: m.role as 'user' | 'assistant',
      content: m.content,
    }));

    const toolLookup = new Map(availableTools.map((t) => [t.fullName, t]));
    const maxTurns = 8;

    for (let turn = 0; turn < maxTurns; turn++) {
      this.setMascotState({
        mood: turn === 0 ? 'thinking' : 'orchestrating',
        statusText: turn === 0 ? `Thinking (${settings.model})…` : `Synthesizing step ${turn + 1}…`,
        activeAgent: AGENT_ROSTER[0],
      });

      const response = await callLLMWithTools({
        provider: settings.provider,
        model: settings.model,
        apiKey: (settings.apiKeys as unknown as Record<string, string | undefined>)?.[settings.provider],
        ollamaBaseUrl: settings.ollamaBaseUrl,
        systemPrompt,
        messages: convMessages,
        tools: availableTools,
        onPartialText,
      });

      if (!response.toolCalls || response.toolCalls.length === 0) {
        return response.text || 'Completed.';
      }

      convMessages.push({
        role: 'assistant',
        content: response.text || '',
        toolCalls: response.toolCalls,
      });

      for (const tc of response.toolCalls) {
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

    return 'Reached maximum autonomous orchestration turns (8). Ask me to continue if you want more steps.';
  }

  async _executeTracedTool({ serverId, toolName, args, trace, threadId }: TracedToolOptions): Promise<ToolCallResult> {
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
      statusText: `${agent.name}: ${toolName}`,
      activeAgent: agent,
      activeTool: toolName,
    });

    try {
      const res: ToolCallResult = await this.mcpHub.callTool(serverId, toolName, args, { agentName: agent.name });
      step.durationMs = res.durationMs || 0;
      step.status = res.denied ? 'denied' : res.isError ? 'error' : 'done';
      if (res.parsed?.dataUrl) {
        trace.screenshots.push({
          filePath: res.parsed.filePath,
          dataUrl: res.parsed.dataUrl,
        });
        const { dataUrl, ...rest } = res.parsed;
        step.outputPreview = JSON.stringify(rest, null, 2);
      } else {
        step.outputPreview = (res.text || '').slice(0, 2400);
      }
      if (step.status === 'done') {
        this.recorder.record({ toolName: step.toolName, label: step.label, args: step.args, risk: step.risk });
      }
      this.emit('orchestrator:event', { type: 'step_complete', threadId, trace, step });
      return res;
    } catch (err) {
      step.status = 'error';
      step.outputPreview = (err as Error | undefined)?.message || String(err);
      this.emit('orchestrator:event', { type: 'step_complete', threadId, trace, step });
      return { isError: true, text: step.outputPreview, parsed: null };
    }
  }

  _buildLocalHelpMessage(availableTools: HubTool[]): string {
    return [
      `Running in **Nimbus Instant OS Router** (${availableTools.length} live OS MCP tools ready, zero API key needed).`,
      ``,
      `For multi-step coding & reasoning, connect **Antigravity Pro** (Fast Flash Lite), local **Ollama**, or **Grok** in **Settings**.`,
      ``,
      `**Instant Commands (<100ms):**`,
      `- \`system status\` · \`list apps\` · \`screenshot\` · \`snap left\` · \`dark mode\``,
      `- \`open github\` · \`google <query>\` · \`active tab\` · \`timer 5m break\``,
      `- \`ls ~/Desktop\` · \`read <file>\` · \`find <name>\` · \`git status\` · \`run <cmd>\` · \`/qc\``,
    ].join('\n');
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

/** How a receiving bot's run ended, for the bot that handed it the work. */
export function handoffOutcome(res: RunPromptResult): HandoffRunResult {
  if (!res.ok) return { kind: 'failed', error: res.assistantMsg?.content || res.error };
  const text = res.assistantMsg?.content ?? '';
  const ag = res.trace.antigravity;
  if (ag?.approval) return { kind: 'waiting', on: 'approval', text };
  if (ag?.question) return { kind: 'waiting', on: 'question', text };
  if (ag?.pending) return { kind: 'waiting', on: 'background', text };
  return { kind: 'reply', text };
}
