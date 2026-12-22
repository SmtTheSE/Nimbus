import { splitUpdates } from '../../shared/updates.ts';
import { mergeSources, sourcesInToolCall, sourcesInToolOutput, type WebSource } from '../../shared/sources.ts';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import fs from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import os from 'node:os';

const execFileAsync = promisify(execFile);

/** Where the bot's Antigravity connection comes from: Nimbus's own engine (`agy acp`), or a test fake. */
export type LsSource = 'engine' | 'manual' | (string & {});

/**
 * Raw JSON from the language server. Its schema is internal and changes between Antigravity
 * versions, so responses are read defensively instead of being fully typed.
 */
export type LsJson = any;

export type RunState = 'RUN_STATE_IDLE' | 'RUN_STATE_RUNNING' | 'RUN_STATE_CANCELLING' | (string & {});

/** The fields of a conversation Nimbus reads; everything else is passed through untyped. */
export interface LsConversation {
  id?: string;
  state?: { runState?: RunState; /** The engine went away while this turn ran. */ cutOff?: boolean };
  [key: string]: unknown;
}

export interface CallOptions {
  timeoutMs?: number;
}

export interface PermissionResponse {
  conversationId: string;
  trajectoryId: string;
  stepIndex: number;
  allow: boolean;
  scope?: 'PERMISSION_SCOPE_ONCE' | 'PERMISSION_SCOPE_CONVERSATION';
  denyInstruction?: string;
}

/**
 * What a bot needs from Antigravity. In the app this is always Nimbus's own engine (AcpEngine), which runs
 * Antigravity's official headless agent (`agy acp`); tests use a fake (tests/helpers/ls-test-client.ts).
 */
export interface BotClient {
  source: LsSource;
  address: string;
  lsVersion: string | null;
  ping(): Promise<LsJson>;
  createConversation(opts: { title?: string; model?: string; tags?: string[]; prompt?: string }): Promise<LsJson>;
  getConversation(conversationId: string): Promise<LsConversation>;
  updateConversation(conversationId: string, annotations: unknown): Promise<LsJson>;
  canSetModel(model: string): Promise<boolean>;
  /** Model ids this Antigravity lists; empty until it has said. */
  listedModels?(): string[];
  sendFollowUp(conversationId: string, text: string, opts?: { permissions?: unknown; model?: string }): Promise<LsJson>;
  getSteps(conversationId: string): Promise<LsJson[]>;
  respondToPermission(response: PermissionResponse): Promise<LsJson>;
  cancel(conversationId: string): Promise<LsJson>;
  quietNotifications(): Promise<LsJson>;
  getUserStatus(): Promise<LsJson>;
  retrieveUserQuotaSummary(): Promise<LsJson>;
}

/** An error from `call`, with the HTTP status when the server answered. */
export interface LsHttpError extends Error {
  status?: number;
}

export type ErrorKind = 'quota' | 'auth' | 'overloaded' | 'network' | 'model_access' | 'model';

export interface TokenCounts {
  input: number;
  output: number;
  cacheRead: number;
}

export interface TranscriptToolCall {
  id: string;
  step: number;
  name: string;
  args: Record<string, unknown>;
}

/** Results that say which tool they came from. */
const RESULT_OF: Record<string, string> = { RUN_COMMAND: 'run_command', VIEW_FILE: 'view_file', GREP_SEARCH: 'grep_search', LIST_DIRECTORY: 'list_dir' };

export interface TranscriptToolResult {
  step: number;
  status: 'error' | 'running' | 'done';
  output: string;
  error: string | null;
  /** The call this belongs to. */
  callId?: string;
}

export interface TranscriptError {
  step: number;
  message: string;
  kind: ErrorKind;
}

export interface AskedQuestion {
  question: string;
  options: string[];
  multiSelect: boolean;
}

export interface PendingQuestion {
  step: number;
  questions: AskedQuestion[];
}

export interface TranscriptSummary {
  exists: boolean;
  maxStep: number;
  reply: string;
  replyStep: number;
  /** The newest thing the bot said while still working (shared/updates.ts); never the answer. */
  update: string;
  updateStep: number;
  finalDone: boolean;
  toolCalls: TranscriptToolCall[];
  toolResults: TranscriptToolResult[];
  /** How commands that had moved to the background ended. */
  taskResults: TranscriptToolResult[];
  /** Web pages the tools really used (shared/sources.ts), read from the full output before it is cut. */
  sources: WebSource[];
  tokens: TokenCounts;
  /** How big the conversation was at its latest model call (fresh + cached input); 0 when unknown. */
  contextTokens: number;
  model: string | null;
  error: TranscriptError | null;
  pendingQuestion: PendingQuestion | null;
  waitingOnBackground: boolean;
  runningBackgroundTasks: number;
  lastUserStep: number;
  /** Planner text from this turn, in order. Checklist blocks are folded from these. */
  plannerTexts: string[];
}

// NIMBUS_ANTIGRAVITY_HOME lets tests point the bot at a fake Antigravity data folder
const agHome = () => process.env.NIMBUS_ANTIGRAVITY_HOME || path.join(os.homedir(), '.gemini', 'antigravity');
const brainDir = () => path.join(agHome(), 'brain');
/** Nimbus's own engine (`agy acp`) keeps its conversations here, in the same format. */
export const engineHome = (): string =>
  process.env.NIMBUS_ANTIGRAVITY_CLI_HOME || (process.env.NIMBUS_ANTIGRAVITY_HOME ? path.join(agHome(), 'cli') : path.join(os.homedir(), '.gemini', 'antigravity-cli'));
/** The brain folder a conversation lives in: the app's, or the engine's when only the engine has it. */
/** Where a conversation keeps its own files. */
export const conversationDir = (conversationId: string): string => path.join(brainOf(conversationId), conversationId);

function brainOf(conversationId: string): string {
  const app = brainDir();
  if (existsSync(path.join(app, conversationId))) return app;
  const engine = path.join(engineHome(), 'brain');
  return existsSync(path.join(engine, conversationId)) ? engine : app;
}

/**
 * Locate Antigravity's own headless CLI binary: where the Antigravity IDE keeps it (`~/.gemini/bin`), where
 * Google's install script and Homebrew put it, and PATH. An app opened from the Dock has a short PATH.
 */
export async function findHeadlessAgyBinary(home = os.homedir()): Promise<string | null> {
  const exe = process.platform === 'win32' ? 'agy.exe' : 'agy';
  const candidates = [path.join(home, '.gemini', 'bin', exe), path.join(home, '.local', 'bin', exe)];
  if (process.platform !== 'win32') candidates.push('/opt/homebrew/bin/agy', '/usr/local/bin/agy');
  if (process.platform === 'win32') {
    const localAppData = process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local');
    candidates.push(
      path.join(localAppData, 'agy', 'bin', exe),
      path.join(localAppData, 'Programs', 'Antigravity', 'resources', 'app', 'bin', exe),
      path.join(localAppData, 'Antigravity', 'resources', 'app', 'bin', exe),
    );
  }
  for (const cand of candidates) {
    try {
      await fs.access(cand);
      return cand;
    } catch {
      // try next
    }
  }
  if (home === os.homedir()) {
    try {
      const { stdout } = await execFileAsync(process.platform === 'win32' ? 'where' : 'which', ['agy'], { timeout: 2500, windowsHide: true });
      const found = stdout.trim().split(/\r?\n/)[0];
      if (found) return found;
    } catch {
      // not on PATH
    }
  }
  return null;
}

export function transcriptPath(conversationId: string): string {
  return path.join(brainOf(conversationId), conversationId, '.system_generated', 'logs', 'transcript.jsonl');
}

/** The same transcript with nothing cut short. transcript.jsonl cuts long entries ("<truncated N bytes>"). */
export function fullTranscriptPath(conversationId: string): string {
  return path.join(brainOf(conversationId), conversationId, '.system_generated', 'logs', 'transcript_full.jsonl');
}

/**
 * Whole reply texts by step, from transcript_full.jsonl, for replies transcript.jsonl cut short. A long
 * reply (a report block, a long answer) would otherwise reach the user with a hole in the middle.
 */
export function fullReplies(rawFull: string): Map<number, string> {
  const out = new Map<number, string>();
  for (const line of rawFull.split('\n')) {
    if (!line.includes('PLANNER_RESPONSE')) continue;
    try {
      const e = JSON.parse(line);
      if (e.source === 'MODEL' && e.type === 'PLANNER_RESPONSE' && typeof e.step_index === 'number' && typeof e.content === 'string') out.set(e.step_index, e.content);
    } catch {
      /* a line still being written */
    }
  }
  return out;
}

const cutShort = (e: LsJson): boolean => (Array.isArray(e.truncated_fields) && e.truncated_fields.includes('content')) || /<truncated \d+ bytes>/.test(String(e.content || ''));

/** The reply a bot gives when it was woken up but has nothing worth telling the user. */
export const SILENT_TOKEN = '[silent]';

export function isSilentReply(text: unknown): boolean {
  return String(text || '').trim().toLowerCase().replace(/[.!]$/, '') === SILENT_TOKEN;
}

/** Maps Antigravity/model error text to a small set of kinds the bot knows how to handle. */
export function classifyError(message: unknown): ErrorKind {
  const m = String(message || '');
  if (/RESOURCE_EXHAUSTED|quota|\b429\b|rate.?limit|usage limit|exceeded your/i.test(m)) return 'quota';
  if (/UNAUTHENTICATED|\b401\b|sign.?in|log.?in again|credentials|PERMISSION_DENIED.*(account|auth)/i.test(m)) return 'auth';
  if (/overloaded|\b503\b|UNAVAILABLE|try again later/i.test(m)) return 'overloaded';
  if (/request failed|dial tcp|read tcp|connection reset|stream was interrupted|timeout|timed out|\bEOF\b|ECONN|network/i.test(m)) return 'network';
  if (/model not found|does not have access to it/i.test(m)) return 'model_access';
  return 'model';
}

function parseQuestions(args: LsJson): AskedQuestion[] {
  let raw: LsJson = args?.questions ?? args?.Questions ?? args;
  for (let i = 0; i < 2 && typeof raw === 'string'; i++) {
    try {
      raw = JSON.parse(raw);
    } catch {
      break;
    }
  }
  const list: LsJson[] = Array.isArray(raw) ? raw : raw && typeof raw === 'object' ? [raw] : [];
  return list
    .map((q): AskedQuestion => ({
      question: String(q?.question || q?.text || '').trim(),
      options: Array.isArray(q?.options) ? q.options.map(String) : [],
      multiSelect: Boolean(q?.is_multi_select),
    }))
    .filter((q) => q.question);
}

/**
 * Reads Antigravity's transcript.jsonl and summarizes everything AFTER `afterStep`
 * (so follow-up turns in a reused conversation only see their own steps).
 *   - assistant replies / tool calls: source MODEL, type PLANNER_RESPONSE (status ERROR + `error` when the model call failed)
 *   - tool outputs: source MODEL, type GENERIC (or RUN_COMMAND, VIEW_FILE, ...)
 *   - system notes: source SYSTEM (SYSTEM_MESSAGE wake-ups, ERROR_MESSAGE, CHECKPOINT)
 *   - user prompts: source USER_EXPLICIT, type USER_INPUT (never returned as a reply)
 */
/**
 * Tool-call arguments as the tool got them. Antigravity's transcript stores each string value JSON-quoted
 * (CommandLine: "\"gmail mutate send --to …\"") and an MCP call's Arguments as a JSON text. Read raw, a
 * send was never recognized (so it could not be read back) and step summaries showed their quotes.
 */
export function normalizeToolArgs(raw: unknown): Record<string, unknown> {
  let args: unknown = raw;
  if (typeof args === 'string') {
    try { args = JSON.parse(args); } catch { return {}; }
  }
  if (!args || typeof args !== 'object' || Array.isArray(args)) return {};
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(args as Record<string, unknown>)) {
    let v = value;
    if (typeof v === 'string' && v.length >= 2 && v.startsWith('"') && v.endsWith('"')) {
      try {
        const decoded = JSON.parse(v);
        if (typeof decoded === 'string') v = decoded;
      } catch { /* a value that only looks quoted stays as it is */ }
    }
    if ((key === 'Arguments' || key === 'arguments') && typeof v === 'string' && /^\s*\{/.test(v)) {
      try {
        const decoded = JSON.parse(v);
        if (decoded && typeof decoded === 'object' && !Array.isArray(decoded)) v = decoded;
      } catch { /* keep the text */ }
    }
    out[key] = v;
  }
  return out;
}

export async function readTranscript(conversationId: string, afterStep = -1): Promise<TranscriptSummary> {
  const out: TranscriptSummary = {
    exists: false,
    maxStep: -1,
    reply: '',
    replyStep: -1,
    update: '',
    updateStep: -1,
    finalDone: false,
    toolCalls: [],
    toolResults: [],
    taskResults: [],
    sources: [],
    tokens: { input: 0, output: 0, cacheRead: 0 },
    contextTokens: 0,
    model: null,
    error: null, // { step, message, kind } — the latest unrecovered failure
    pendingQuestion: null, // { step, questions: [{question, options, multiSelect}] }
    waitingOnBackground: false,
    runningBackgroundTasks: 0,
    lastUserStep: -1,
    plannerTexts: [],
  };
  let raw: string;
  try {
    raw = await fs.readFile(transcriptPath(conversationId), 'utf8');
  } catch {
    return out;
  }
  out.exists = true;
  let lastAsyncInvokeStep = -1;
  let lastWakeStep = -1;
  let lastPlannerStep = -1;
  let lastAskStep = -1;
  let lastAskArgs: LsJson = null;
  const runningTasks = new Map<string, string | undefined>(); // task id to the call that started it
  let open: TranscriptToolCall[] = []; // calls of the last turn still without a result

  // Replies cut short in transcript.jsonl are read whole from transcript_full.jsonl (read only when needed)
  let whole: Map<number, string> | null = null;
  if (raw.includes('PLANNER_RESPONSE') && (raw.includes('"truncated_fields"') || raw.includes('<truncated '))) {
    whole = await fs.readFile(fullTranscriptPath(conversationId), 'utf8').then(fullReplies).catch(() => null);
  }

  for (const line of raw.split('\n')) {
    if (!line.trim()) continue;
    let e: LsJson; // one raw transcript entry
    try {
      e = JSON.parse(line);
    } catch {
      continue; // a line still being written
    }
    const step = typeof e.step_index === 'number' ? e.step_index : -1;
    if (step > out.maxStep) out.maxStep = step;
    if (step <= afterStep) continue;

    let content = typeof e.content === 'string' ? e.content : '';
    if (whole && e.type === 'PLANNER_RESPONSE' && cutShort(e)) content = whole.get(step) ?? content;
    if (e.source === 'MODEL' && e.type === 'PLANNER_RESPONSE') {
      const said = splitUpdates(content);
      content = said.text;
      if (said.update) {
        out.update = said.update;
        out.updateStep = step;
      }
    }
    if (e.source === 'USER_EXPLICIT') out.lastUserStep = Math.max(out.lastUserStep, step);
    if (e.source === 'SYSTEM' && (e.type === 'SYSTEM_MESSAGE' || e.type === 'SUBAGENT_RESULT')) lastWakeStep = Math.max(lastWakeStep, step);
    if (e.type === 'SUBAGENT_RESULT' || content.includes('<SYSTEM_MESSAGE>')) lastWakeStep = Math.max(lastWakeStep, step);

    if (e.source === 'SYSTEM') {
      const [, taskId, how] = content.match(/\bTask id "([^"]+)" (finished|was cancell?ed) with result:/) ?? [];
      if (taskId && runningTasks.has(taskId)) {
        const output = content.slice(content.indexOf('with result:') + 12).trim().slice(0, 2000);
        out.taskResults.push({ step, status: how === 'finished' ? 'done' : 'error', output, error: null, callId: runningTasks.get(taskId) });
        runningTasks.delete(taskId);
      }
    }

    if (e.source === 'SYSTEM' && e.type === 'ERROR_MESSAGE') {
      const message = String(e.error || content || 'Unknown error').replace(/^Created At:.*?\s(?=Error)/s, '').slice(0, 400);
      out.error = { step, message, kind: classifyError(message) };
      continue;
    }

    if (e.source === 'MODEL' && e.type === 'PLANNER_RESPONSE') {
      lastPlannerStep = step;
      out.tokens.input += Number(e.input_tokens) || 0;
      out.tokens.output += Number(e.output_tokens) || 0;
      out.tokens.cacheRead += Number(e.cache_read_tokens) || 0;
      const size = (Number(e.input_tokens) || 0) + (Number(e.cache_read_tokens) || 0);
      if (size) out.contextTokens = size;
      if (e.model) out.model = e.model;
      if (e.status === 'ERROR') {
        const message = String(e.error || 'The model call failed').slice(0, 400);
        out.error = { step, message, kind: classifyError(message) };
        out.finalDone = false;
        continue;
      }
      out.error = null; // the model recovered after any earlier failure
      const calls: LsJson[] = Array.isArray(e.tool_calls) ? e.tool_calls : [];
      open = [];
      calls.forEach((tc, i) => {
        if (tc.name === 'invoke_subagent' || tc.name === 'run_workflow') lastAsyncInvokeStep = step;
        if (tc.name === 'ask_question') {
          lastAskStep = step;
          lastAskArgs = tc.args;
        }
        const args = normalizeToolArgs(tc.args);
        const call = { id: `ag_${step}_${i}`, step, name: tc.name || 'tool', args };
        out.toolCalls.push(call);
        open.push(call);
        out.sources = mergeSources([out.sources, sourcesInToolCall(String(tc.name || ''), args)]);
      });
      if (isSilentReply(content) && out.reply && out.replyStep > out.lastUserStep) {
        // "Nothing to add" after a late background message: the answer already given stands
        out.finalDone = e.status === 'DONE' && calls.length === 0;
      } else if (content.trim()) {
        out.plannerTexts.push(content);
        out.reply = content.trim();
        out.replyStep = step;
        out.finalDone = e.status === 'DONE' && calls.length === 0;
      } else if (calls.length) {
        out.finalDone = false;
      }
      continue;
    }

    if (e.source === 'MODEL') {
      const taskId = content.match(/background task with task id: (\S+)/)?.[1];
      // One result per call, in order, except that quick ones of the same turn may overtake: their kind tells
      const own = open.findIndex((c) => c.name === RESULT_OF[e.type]);
      const callId = open.splice(Math.max(0, own), 1)[0]?.id;
      if (e.status === 'RUNNING' && taskId) runningTasks.set(taskId, callId);
      const status = e.status === 'ERROR' || e.status === 'INVALID' ? 'error' : e.status === 'RUNNING' ? 'running' : 'done';
      out.toolResults.push({ step, status, output: content.slice(0, 2000), error: e.error ? String(e.error).slice(0, 400) : null, callId });
      out.sources = mergeSources([out.sources, sourcesInToolOutput(content)]);
    }
  }

  // ask_question is pending while nothing has happened after the step that asked it
  if (lastAskStep >= 0 && lastAskStep === out.maxStep) {
    const questions = parseQuestions(lastAskArgs);
    if (questions.length) out.pendingQuestion = { step: lastAskStep, questions };
  }
  // An error only matters if the model never produced anything after it
  if (out.error && lastPlannerStep > out.error.step) out.error = null;

  out.waitingOnBackground =
    lastAsyncInvokeStep >= 0 && out.replyStep <= lastAsyncInvokeStep + 2 && lastWakeStep <= lastAsyncInvokeStep;
  out.runningBackgroundTasks = runningTasks.size;
  return out;
}
