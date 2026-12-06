import { mergeSources, sourcesInToolCall, sourcesInToolOutput, type WebSource } from '../../shared/sources.ts';
import { followUpBody, modelRefsFrom, type ModelRef } from './model-switch.ts';
import { execFile, spawn } from 'node:child_process';
import { promisify } from 'node:util';
import fs from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import os from 'node:os';

const execFileAsync = promisify(execFile);

/** Where a language-server endpoint was found. */
export type LsSource = 'settings' | 'env' | 'hub-daemon' | 'language-server-process' | 'manual' | (string & {});

export interface LsEndpoint {
  address: string;
  csrfToken: string;
  source?: LsSource;
  pid?: number | null;
  lsVersion?: string | null;
}

interface LsCandidate extends LsEndpoint {
  source: LsSource;
  mtime?: number;
}

/**
 * Raw JSON from the language server. Its schema is internal and changes between Antigravity
 * versions, so responses are read defensively instead of being fully typed.
 */
export type LsJson = any;

export type RunState = 'RUN_STATE_IDLE' | 'RUN_STATE_RUNNING' | 'RUN_STATE_CANCELLING' | (string & {});

/** The fields of a conversation Nimbus reads; everything else is passed through untyped. */
export interface LsConversation {
  id?: string;
  state?: { runState?: RunState };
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
 * What a bot needs from Antigravity: the app's language server (AntigravityLsClient), Nimbus's own
 * engine (AcpEngine), or both behind HybridClient.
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

export interface TranscriptToolResult {
  step: number;
  status: 'error' | 'running' | 'done';
  output: string;
  error: string | null;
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
  finalDone: boolean;
  toolCalls: TranscriptToolCall[];
  toolResults: TranscriptToolResult[];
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
const daemonDir = () => path.join(agHome(), 'daemon');
const brainDir = () => path.join(agHome(), 'brain');
/** Nimbus's own engine (`agy acp`) keeps its conversations here, in the same format. */
export const engineHome = (): string =>
  process.env.NIMBUS_ANTIGRAVITY_CLI_HOME || (process.env.NIMBUS_ANTIGRAVITY_HOME ? path.join(agHome(), 'cli') : path.join(os.homedir(), '.gemini', 'antigravity-cli'));
/** The brain folder a conversation lives in: the app's, or the engine's when only the engine has it. */
function brainOf(conversationId: string): string {
  const app = brainDir();
  if (existsSync(path.join(app, conversationId))) return app;
  const engine = path.join(engineHome(), 'brain');
  return existsSync(path.join(engine, conversationId)) ? engine : app;
}

const CONV_SVC = 'product.v1.ConversationService';
const LS_SVC = 'exa.language_server_pb.LanguageServerService';

function pidAlive(pid: number | null | undefined): boolean {
  if (!pid) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    return (err as NodeJS.ErrnoException)?.code === 'EPERM';
  }
}

/** Locate Antigravity's own headless CLI/hub binary (`~/.gemini/bin/agy`, or Windows install paths / PATH). */
export async function findHeadlessAgyBinary(): Promise<string | null> {
  const exe = process.platform === 'win32' ? 'agy.exe' : 'agy';
  const candidates = [path.join(os.homedir(), '.gemini', 'bin', exe)];
  if (process.platform === 'win32') {
    const localAppData = process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local');
    candidates.push(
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
  if (process.platform === 'win32') {
    try {
      const { stdout } = await execFileAsync('where', ['agy'], { timeout: 2500, windowsHide: true });
      const found = stdout.trim().split(/\r?\n/)[0];
      if (found) return found;
    } catch {
      // not on PATH
    }
  }
  return null;
}

/** Check whether a PID belongs to the headless `agy --hub` daemon rather than the GUI app. */
async function isHeadlessHubPid(pid: number | null | undefined): Promise<boolean> {
  if (!pid || process.platform === 'win32') return false;
  try {
    const { stdout } = await execFileAsync('ps', ['-p', String(pid), '-o', 'command='], { timeout: 1500 });
    return /\bagy\b/.test(stdout) && /--hub\b/.test(stdout);
  } catch {
    return false;
  }
}

/** Candidates from the persistent hub daemon discovery files (`daemon/hub_<port>.json`).
 *  Prefers a headless `agy --hub` daemon over a GUI Antigravity window when both are live. */
async function hubFileCandidates(): Promise<LsCandidate[]> {
  const names = await fs.readdir(daemonDir()).catch((): string[] => []);
  const out: (LsCandidate & { mtime: number; headless: boolean })[] = [];
  for (const name of names) {
    if (!/^hub_\d+\.json$/.test(name)) continue;
    try {
      const full = path.join(daemonDir(), name);
      const json = JSON.parse(await fs.readFile(full, 'utf8')) as { httpPort?: number; csrfToken?: string; pid?: number; lsVersion?: string };
      const stat = await fs.stat(full);
      if (!json.httpPort || !json.csrfToken || !pidAlive(json.pid)) continue;
      const headless = !process.env.NIMBUS_ANTIGRAVITY_HOME && (await isHeadlessHubPid(json.pid));
      out.push({
        source: 'hub-daemon',
        address: `127.0.0.1:${json.httpPort}`,
        csrfToken: json.csrfToken,
        pid: json.pid,
        lsVersion: json.lsVersion || null,
        mtime: stat.mtimeMs,
        headless,
      });
    } catch {
      // ignore malformed file
    }
  }
  return out.sort((a, b) => Number(b.headless) - Number(a.headless) || b.mtime - a.mtime);
}

/** Candidates from a running `language_server` launched by the Antigravity desktop app. */
async function processCandidates(): Promise<LsCandidate[]> {
  if (process.platform === 'win32') return [];
  let stdout = '';
  try {
    ({ stdout } = await execFileAsync('ps', ['-axo', 'pid=,command='], { timeout: 3000, maxBuffer: 4 * 1024 * 1024 }));
  } catch {
    return [];
  }
  const out: LsCandidate[] = [];
  for (const line of stdout.split('\n')) {
    if (!/language_server/.test(line) || !/csrf_token/.test(line)) continue;
    const pid = Number(line.trim().split(/\s+/)[0]);
    const csrf = line.match(/-{1,2}csrf_token[= ](\S+)/)?.[1];
    if (!csrf) continue;
    const port = line.match(/-{1,2}http_server_port[= ](\d+)/)?.[1];
    const ports = port && port !== '0' ? [Number(port)] : await listeningPorts(pid);
    for (const p of ports) {
      out.push({ source: 'language-server-process', address: `127.0.0.1:${p}`, csrfToken: csrf, pid, lsVersion: null, mtime: 0 });
    }
  }
  return out;
}

async function listeningPorts(pid: number): Promise<number[]> {
  try {
    const { stdout } = await execFileAsync('lsof', ['-nP', '-a', '-p', String(pid), '-iTCP', '-sTCP:LISTEN'], { timeout: 3000 });
    const ports = new Set<number>();
    for (const m of stdout.matchAll(/127\.0\.0\.1:(\d+)|\*:(\d+)|\[::1\]:(\d+)/g)) ports.add(Number(m[1] || m[2] || m[3]));
    return [...ports];
  } catch {
    return [];
  }
}

/**
 * A Connect HTTP+JSON client for the local Antigravity language server.
 * Every call here runs on the user's own signed-in Antigravity (Google AI Pro) plan quota.
 */
export class AntigravityLsClient implements BotClient {
  address: string;
  csrfToken: string;
  source: LsSource;
  pid: number | null;
  lsVersion: string | null;

  constructor({ address, csrfToken, source = 'manual', pid = null, lsVersion = null }: LsEndpoint) {
    this.address = address;
    this.csrfToken = csrfToken;
    this.source = source;
    this.pid = pid;
    this.lsVersion = lsVersion;
  }

  async call(service: string, method: string, body: object = {}, { timeoutMs = 15000 }: CallOptions = {}): Promise<LsJson> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetch(`http://${this.address}/${service}/${method}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Connect-Protocol-Version': '1',
          'x-antigravity-csrf-token': this.csrfToken,
        },
        body: JSON.stringify(body),
        signal: controller.signal,
      });
      const text = await res.text();
      if (!res.ok) {
        const err: LsHttpError = new Error(`${method} HTTP ${res.status}: ${text.slice(0, 240)}`);
        err.status = res.status;
        throw err;
      }
      return text ? JSON.parse(text) : {};
    } finally {
      clearTimeout(timer);
    }
  }

  ping(): Promise<LsJson> {
    return this.call(CONV_SVC, 'ListConversations', { pageSize: 1, includeArchived: false }, { timeoutMs: 2500 });
  }

  createConversation({ title, model, tags, prompt }: { title?: string; model?: string; tags?: string[]; prompt?: string }): Promise<LsJson> {
    return this.call(CONV_SVC, 'CreateConversation', {
      ...(title ? { title } : {}),
      ...(model ? { model } : {}),
      ...(tags?.length ? { tags } : {}),
      ...(prompt ? { prompt: [{ text: prompt }] } : {}),
    });
  }

  async getConversation(conversationId: string): Promise<LsConversation> {
    const raw = await this.call(CONV_SVC, 'GetConversation', { conversationId }, { timeoutMs: 5000 });
    return raw?.conversation || raw;
  }

  updateConversation(conversationId: string, annotations: unknown): Promise<LsJson> {
    return this.call(CONV_SVC, 'UpdateConversation', { conversationId, annotations });
  }

  listConversations({ tags, pageSize = 50, includeArchived = true }: { tags?: string[]; pageSize?: number; includeArchived?: boolean } = {}): Promise<LsJson> {
    return this.call(CONV_SVC, 'ListConversations', { pageSize, includeArchived, ...(tags?.length ? { tags } : {}) });
  }

  private _modelRefs: Promise<Record<string, ModelRef>> | null = null;

  /** The models this Antigravity can be told per message (read once; none when it can't say). */
  modelRefs(): Promise<Record<string, ModelRef>> {
    this._modelRefs ??= this.call(LS_SVC, 'GetCascadeModelConfigData', {}, { timeoutMs: 5000 })
      .then(modelRefsFrom)
      .catch(() => ({}));
    return this._modelRefs;
  }

  /** True when a message can run on `model` inside an existing conversation. */
  async canSetModel(model: string): Promise<boolean> {
    return Boolean((await this.modelRefs())[model]);
  }

  /**
   * A turn in an existing conversation (internal LS API: best-effort). `model` runs this one message
   * on that model, the way Antigravity's own model picker does; unknown models are left to the default.
   */
  async sendFollowUp(conversationId: string, text: string, { permissions, model }: { permissions?: unknown; model?: string } = {}): Promise<LsJson> {
    const ref = model ? (await this.modelRefs())[model] || null : null;
    return this.call(LS_SVC, 'SendUserCascadeMessage', followUpBody(conversationId, text, { permissions, model: ref }), { timeoutMs: 20000 });
  }

  /** Live trajectory steps (includes steps waiting on a permission decision, which transcripts never record). */
  async getSteps(conversationId: string, stepOffset = 0): Promise<LsJson[]> {
    const raw = await this.call(LS_SVC, 'GetCascadeTrajectorySteps', { cascadeId: conversationId, stepOffset }, { timeoutMs: 8000 });
    return raw?.steps || [];
  }

  /** Answer a permission prompt Antigravity is waiting on (Allow once / Allow for this conversation / Deny). */
  respondToPermission({ conversationId, trajectoryId, stepIndex, allow, scope = 'PERMISSION_SCOPE_ONCE', denyInstruction }: PermissionResponse): Promise<LsJson> {
    // The language server's request names the conversation `cascadeId` (verified live)
    return this.call(LS_SVC, 'HandleCascadeUserInteraction', {
      cascadeId: conversationId,
      interaction: {
        trajectoryId,
        stepIndex,
        permission: { allow: !!allow, scope, ...(denyInstruction && !allow ? { userDenyInstruction: denyInstruction } : {}) },
      },
    });
  }

  /** Stop a running turn (internal LS API: best-effort). */
  cancel(conversationId: string): Promise<LsJson> {
    return this.call(LS_SVC, 'CancelCascadeInvocation', { cascadeId: conversationId }, { timeoutMs: 5000 });
  }

  /**
   * Turns off Antigravity's own desktop notifications and sounds ("Enable notifications for agent").
   * Nimbus drives Antigravity in the background and shows its own status, so Antigravity
   * must not pop up alerts that pull the user into its window. Only these two settings are sent;
   * the language server merges them into the user's other settings.
   */
  quietNotifications(): Promise<LsJson> {
    return this.call(LS_SVC, 'JetboxWriteState', { userConfig: { userSettings: QUIET_SETTINGS } }, { timeoutMs: 5000 });
  }

  /** Signed-in account / plan info (internal LS API: best-effort). */
  getUserStatus(): Promise<LsJson> {
    return this.call(LS_SVC, 'GetUserStatus', {}, { timeoutMs: 5000 });
  }

  /**
   * Plan pools (5-hour and weekly remaining fraction per model group).
   * A local read: it does not spend a model call. GetUserStatus is the fallback when this 503s.
   */
  retrieveUserQuotaSummary(): Promise<LsJson> {
    return this.call(LS_SVC, 'RetrieveUserQuotaSummary', {}, { timeoutMs: 5000 });
  }
}

/**
 * Finds a live Antigravity language server with zero configuration:
 *   1. explicit override (settings / env ANTIGRAVITY_LS_ADDRESS + ANTIGRAVITY_CSRF_TOKEN)
 *   2. persistent hub daemon files in ~/.gemini/antigravity/daemon/hub_*.json
 *   3. a running `language_server` process started by Antigravity.app
 * Returns the first candidate that answers ListConversations, or null.
 */
/** The Antigravity settings Nimbus switches off: system notifications and sounds for agent events. */
export const QUIET_SETTINGS = Object.freeze({ enableNotificationsForSpecialEvents: false, enableSoundsForSpecialEvents: false });

const quieted = new Set<string>();
/** Silences Antigravity once per language server (address + pid); never throws, never blocks discovery. */
export function quietOnce(client: AntigravityLsClient): void {
  const key = `${client.address}#${client.pid ?? ''}`;
  if (quieted.has(key)) return;
  quieted.add(key);
  client.quietNotifications().catch(() => quieted.delete(key));
}

export async function discoverLanguageServer({ address = '', csrfToken = '' }: { address?: string; csrfToken?: string } = {}): Promise<AntigravityLsClient | null> {
  const candidates: LsCandidate[] = [];
  const envAddr = address || process.env.ANTIGRAVITY_LS_ADDRESS || '';
  const envCsrf = csrfToken || process.env.ANTIGRAVITY_CSRF_TOKEN || '';
  if (envAddr && envCsrf) candidates.push({ source: address ? 'settings' : 'env', address: envAddr, csrfToken: envCsrf });
  candidates.push(...(await hubFileCandidates()));
  if (!process.env.NIMBUS_ANTIGRAVITY_HOME) candidates.push(...(await processCandidates()));

  const tried: string[] = [];
  for (const c of candidates) {
    const client = new AntigravityLsClient(c);
    try {
      await client.ping();
      quietOnce(client);
      return client;
    } catch (err) {
      tried.push(`${c.source}@${c.address}: ${(err as Error).message}`);
    }
  }
  discoverLanguageServer.lastTried = tried;
  return null;
}
/** What the last failed discovery tried, for error details. */
discoverLanguageServer.lastTried = [] as string[];

/**
 * Starts Antigravity silently so Nimbus can talk to its language server: hidden and in the background
 * (`open -g -j` on macOS, a hidden window on Windows). There is no `agy --hub` mode: `agy` with no
 * prompt starts its terminal UI, which exits at once without a terminal, so it is not tried.
 */
export async function launchAntigravityApp(): Promise<boolean> {
  if (process.platform === 'darwin') {
    try {
      await execFileAsync('open', ['-g', '-j', '-a', 'Antigravity'], { timeout: 8000 });
      return true;
    } catch {
      return false;
    }
  }
  if (process.platform === 'win32') {
    const localAppData = process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local');
    const winApps = [
      path.join(localAppData, 'Programs', 'Antigravity', 'Antigravity.exe'),
      path.join(localAppData, 'Antigravity', 'Antigravity.exe'),
    ];
    for (const appExe of winApps) {
      try {
        await fs.access(appExe);
        const child = spawn(appExe, [], {
          detached: true,
          stdio: 'ignore',
          windowsHide: true,
        });
        child.unref();
        return true;
      } catch {
        // try next
      }
    }
  }
  return false;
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
    finalDone: false,
    toolCalls: [],
    toolResults: [],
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
  const runningTasks = new Set<string>();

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
    if (e.source === 'USER_EXPLICIT') out.lastUserStep = Math.max(out.lastUserStep, step);
    if (e.source === 'SYSTEM' && (e.type === 'SYSTEM_MESSAGE' || e.type === 'SUBAGENT_RESULT')) lastWakeStep = Math.max(lastWakeStep, step);
    if (e.type === 'SUBAGENT_RESULT' || content.includes('<SYSTEM_MESSAGE>')) lastWakeStep = Math.max(lastWakeStep, step);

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
      calls.forEach((tc, i) => {
        if (tc.name === 'invoke_subagent' || tc.name === 'run_workflow') lastAsyncInvokeStep = step;
        if (tc.name === 'ask_question') {
          lastAskStep = step;
          lastAskArgs = tc.args;
        }
        const args = normalizeToolArgs(tc.args);
        out.toolCalls.push({ id: `ag_${step}_${i}`, step, name: tc.name || 'tool', args });
        out.sources = mergeSources([out.sources, sourcesInToolCall(String(tc.name || ''), args)]);
      });
      if (content.trim()) {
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
      if (e.status === 'RUNNING' && taskId) runningTasks.add(taskId);
      const status = e.status === 'ERROR' || e.status === 'INVALID' ? 'error' : e.status === 'RUNNING' ? 'running' : 'done';
      out.toolResults.push({ step, status, output: content.slice(0, 2000), error: e.error ? String(e.error).slice(0, 400) : null });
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
