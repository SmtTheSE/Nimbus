/**
 * ChatGPT as a Nimbus engine: the user's own ChatGPT plan, run headless through Codex (`codex exec`),
 * the agent CLI that ships inside the ChatGPT desktop app (or `npm i -g @openai/codex`). The ChatGPT
 * app never has to be open. Sign-in is ChatGPT's own browser sign-in (`codex login`); Nimbus never
 * sees the password or keeps the token, Codex does (~/.codex/auth.json or the OS keychain).
 *
 * Model routing works like Antigravity's: Auto reads each message (shared classifier in
 * model-router.ts) and picks the model and reasoning effort; quick asks go to the light model so the
 * plan's usage limit lasts, hard work gets the strong model with more thinking. Unlike Antigravity,
 * a Codex thread can change model on every turn, so routing never has to start a new conversation.
 */
import { execFile, spawn } from 'node:child_process';
import { promisify } from 'node:util';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { classify, type Route, type RoutingMode, ROUTE_LABEL } from './antigravity-bot/model-router.ts';
import type { PlanUsage, PlanWindow } from '../shared/plan-usage.ts';

const execFileAsync = promisify(execFile);

/** Where Codex lives when it is not on PATH: inside the ChatGPT desktop app. */
export function bundledCodexPaths(platform = process.platform, home = os.homedir()): string[] {
  if (platform === 'darwin') {
    const inApp = 'Contents/Resources/codex-cli/CodexCLI.app/Contents/MacOS/codex';
    return [path.join('/Applications/ChatGPT.app', inApp), path.join(home, 'Applications/ChatGPT.app', inApp)];
  }
  if (platform === 'win32') {
    const local = process.env.LOCALAPPDATA || path.join(home, 'AppData', 'Local');
    return [path.join(local, 'Programs', 'ChatGPT', 'resources', 'codex-cli', 'codex.exe')];
  }
  return [];
}

export function codexHome(): string {
  return process.env.CODEX_HOME || path.join(os.homedir(), '.codex');
}

// ---- models and routing ---------------------------------------------------------------------

export interface ChatgptModel {
  slug: string;
  label: string;
  description: string;
  efforts: string[];
}

/** Fallback when Codex has not cached its model list yet. */
export const FALLBACK_MODELS: ChatgptModel[] = [
  { slug: 'gpt-6.2-sol', label: 'GPT-6.2-Sol', description: 'Fast, go-to model for coding and everyday work.', efforts: ['low', 'medium', 'high', 'xhigh'] },
  { slug: 'gpt-6-luna', label: 'GPT-6-Luna', description: 'Fast and affordable model for easier tasks.', efforts: ['low', 'medium', 'high', 'xhigh'] },
];

/** The models this ChatGPT plan offers, best first, from Codex's own cache (no network). */
export function chatgptModels(home = codexHome()): ChatgptModel[] {
  try {
    const raw = JSON.parse(fs.readFileSync(path.join(home, 'models_cache.json'), 'utf8')) as { models?: unknown };
    const list = (Array.isArray(raw.models) ? raw.models : []) as Array<Record<string, unknown>>;
    const models = list
      .filter((m) => m.visibility === 'list' && typeof m.slug === 'string')
      .sort((a, b) => Number(a.priority ?? 99) - Number(b.priority ?? 99))
      .map((m) => ({
        slug: String(m.slug),
        label: String(m.display_name || m.slug),
        description: String(m.description || ''),
        efforts: Array.isArray(m.supported_reasoning_levels)
          ? (m.supported_reasoning_levels as Array<{ effort?: string }>).map((r) => String(r.effort || '')).filter(Boolean)
          : ['low', 'medium', 'high'],
      }));
    return models.length ? models : FALLBACK_MODELS;
  } catch {
    return FALLBACK_MODELS;
  }
}

export interface ChatgptRouteModels {
  /** The plan's main model (its first listed). */
  main: string;
  /** A light model for quick asks, so the usage limit lasts; the main model when there is none. */
  light: string;
}

export function routeModelsFor(models: ChatgptModel[]): ChatgptRouteModels {
  const main = models[0]?.slug || FALLBACK_MODELS[0].slug;
  // Light models say so: "affordable", "easier", "simpler", "mini", or are named luna/mini/nano
  const light = models.find((m) => m.slug !== main && (/luna|mini|nano/i.test(m.slug) || /affordable|easier|simpler/i.test(m.description)))?.slug || main;
  return { main, light };
}

/** Route -> which model and how much thinking. */
const PLAN: Record<Route, { model: keyof ChatgptRouteModels; effort: string }> = {
  fast: { model: 'light', effort: 'low' },
  task: { model: 'main', effort: 'low' },
  write: { model: 'main', effort: 'medium' },
  deep: { model: 'main', effort: 'high' },
  long: { model: 'main', effort: 'high' },
  worker: { model: 'main', effort: 'medium' },
};

const EFFORTS = ['low', 'medium', 'high', 'xhigh'];

const CORRECTION =
  /^(no[,.! ]|nope|wrong|that'?s (not|wrong|incorrect)|not what i (asked|meant|wanted)|try again|you (missed|forgot|broke|got it wrong)|incorrect|still (wrong|broken|not)|this is wrong|doesn'?t work|didn'?t work|sai rồi|không đúng|làm lại)/i;

export interface ChatgptRouteInput {
  prompt: string;
  /** 'auto' | 'fast' | 'max', or a model slug the user picked (routing off). */
  setting?: string;
  models?: ChatgptModel[];
  /** The bot has other bots to hand work to. */
  team?: boolean;
  /** The kind of work, when it is already known (a turn in a team job). */
  route?: Route;
}

export interface ChatgptRouteDecision {
  route: Route;
  model: string;
  effort: string;
  /** Shown under the reply, e.g. "Deep · reasoning". */
  reason: string;
}

function clampEffort(effort: string, model: ChatgptModel | undefined): string {
  const allowed = (model?.efforts || EFFORTS).filter((e) => EFFORTS.includes(e));
  if (allowed.includes(effort)) return effort;
  return allowed.filter((e) => EFFORTS.indexOf(e) <= EFFORTS.indexOf(effort)).pop() || allowed[0] || 'medium';
}

/** Picks the model and reasoning effort for one ChatGPT turn. Pure, so it is tested like Antigravity's. */
export function routeChatgpt({ prompt, setting = 'auto', models = chatgptModels(), team = false, route: known }: ChatgptRouteInput): ChatgptRouteDecision {
  const byslug = (slug: string) => models.find((m) => m.slug === slug);
  const pinned = setting && !['auto', 'fast', 'max', 'default'].includes(setting) ? byslug(setting) : undefined;
  if (pinned) return { route: 'task', model: pinned.slug, effort: clampEffort('medium', pinned), reason: pinned.label };

  const mode: RoutingMode = setting === 'fast' || setting === 'max' ? setting : 'auto';
  const pick = routeModelsFor(models);
  const correction = !known && CORRECTION.test(prompt.trim());
  const c = correction ? { route: 'deep' as Route, signals: ['correction'] } : known ? { route: known, signals: [] as string[] } : classify(prompt);
  let route = c.route;
  if (mode === 'fast' && route !== 'fast') route = 'task';
  if (mode === 'max' && (route === 'fast' || route === 'task')) route = 'deep';

  const plan = PLAN[route];
  let effort = plan.effort;
  if (mode === 'fast') effort = 'low';
  if (mode === 'max' || correction) effort = EFFORTS[Math.min(EFFORTS.indexOf(effort) + 1, EFFORTS.length - 1)];
  // A bot with teammates hands work over with a <handoff> block; the light model often skips it and
  // does their part itself, so it keeps the main model (still quick: the effort stays low)
  const model = team ? pick.main : mode === 'fast' && route === 'task' ? pick.light : pick[plan.model];
  const reason = correction ? 'More thinking after your correction' : `${ROUTE_LABEL[route]}${c.signals[0] ? ` · ${c.signals[0]}` : ''}`;
  return { route, model, effort: clampEffort(effort, byslug(model)), reason };
}

// ---- sign-in --------------------------------------------------------------------------------

export interface ChatgptStatus {
  installed: boolean;
  signedIn: boolean;
  email?: string;
  /** ChatGPT plan, e.g. "plus", "pro", "team". */
  plan?: string;
  /** Signed in with an API key instead of a ChatGPT account. */
  apiKey?: boolean;
}

/** Reads the ChatGPT account from Codex's saved sign-in: the id token's claims (local only, no network). */
export function accountFromAuthFile(home = codexHome()): { email?: string; plan?: string } {
  try {
    const auth = JSON.parse(fs.readFileSync(path.join(home, 'auth.json'), 'utf8')) as { tokens?: { id_token?: string } };
    const part = String(auth.tokens?.id_token || '').split('.')[1];
    if (!part) return {};
    const claims = JSON.parse(Buffer.from(part.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8')) as Record<string, unknown>;
    const openai = (claims['https://api.openai.com/auth'] || {}) as Record<string, unknown>;
    const email = typeof claims.email === 'string' ? claims.email : undefined;
    const plan = typeof openai.chatgpt_plan_type === 'string' ? openai.chatgpt_plan_type : undefined;
    return { ...(email ? { email } : {}), ...(plan ? { plan } : {}) };
  } catch {
    return {};
  }
}

export async function chatgptStatus(bin: string | null): Promise<ChatgptStatus> {
  if (!bin) return { installed: false, signedIn: false };
  try {
    const { stdout, stderr } = await execFileAsync(bin, ['login', 'status'], { timeout: 8000, windowsHide: true });
    const text = `${stdout}\n${stderr}`;
    if (/logged in using chatgpt/i.test(text)) return { installed: true, signedIn: true, ...accountFromAuthFile() };
    if (/logged in using an api key/i.test(text)) return { installed: true, signedIn: true, apiKey: true };
    return { installed: true, signedIn: false };
  } catch {
    // `codex login status` exits non-zero when signed out
    return { installed: true, signedIn: false };
  }
}

let signInChild: ReturnType<typeof spawn> | null = null;

/**
 * ChatGPT's own sign-in: Codex opens the browser to chatgpt.com, the user signs in and clicks
 * Continue, and Codex saves the session. Resolves when the browser step finishes (or 10 minutes pass).
 */
export function chatgptSignIn(bin: string, timeoutMs = 10 * 60 * 1000): Promise<{ ok: boolean; error?: string }> {
  signInChild?.kill();
  return new Promise((resolve) => {
    const child = spawn(bin, ['login'], { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
    signInChild = child;
    let out = '';
    child.stdout?.on('data', (d: Buffer) => (out += d.toString('utf8')));
    child.stderr?.on('data', (d: Buffer) => (out += d.toString('utf8')));
    const timer = setTimeout(() => child.kill(), timeoutMs);
    child.on('error', (e) => {
      clearTimeout(timer);
      resolve({ ok: false, error: e.message });
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (signInChild === child) signInChild = null;
      if (code === 0) return resolve({ ok: true });
      const line = out.split('\n').map((l) => l.trim()).filter(Boolean).pop() || '';
      resolve({ ok: false, error: /port|address in use/i.test(out) ? 'Another ChatGPT sign-in is already open. Finish or close it, then try again.' : line || 'Sign-in did not finish.' });
    });
  });
}

export async function chatgptSignOut(bin: string): Promise<void> {
  await execFileAsync(bin, ['logout'], { timeout: 8000, windowsHide: true }).catch(() => undefined);
}

// ---- running a turn -------------------------------------------------------------------------

export type CodexSafety = 'strict' | 'smart' | 'auto';

export interface CodexMcpServer {
  id: string;
  command?: string;
  args?: string[];
  env?: Record<string, string>;
  url?: string;
  headers?: Record<string, string>;
}

const tomlStr = (s: string): string => JSON.stringify(s);
const tomlKey = (s: string): string => (/^[A-Za-z0-9_-]+$/.test(s) ? s : tomlStr(s));
const tomlTable = (o: Record<string, string>): string => `{ ${Object.entries(o).map(([k, v]) => `${tomlStr(k)} = ${tomlStr(v)}`).join(', ')} }`;

/**
 * Nimbus's own Codex profile (~/.codex/nimbus.config.toml, used with `-p nimbus`): no approval
 * prompts (nobody is there to answer them; Nimbus's own approvals and safety mode decide), the
 * sandbox for the safety mode, and Nimbus's tools. Layered on the user's config, never changing it.
 */
export function nimbusProfile(safety: CodexSafety, servers: CodexMcpServer[]): string {
  const sandbox = safety === 'strict' ? 'read-only' : safety === 'auto' ? 'danger-full-access' : 'workspace-write';
  const lines = ['# Written by Nimbus for its ChatGPT bots. Safe to delete.', 'approval_policy = "never"', `sandbox_mode = ${tomlStr(sandbox)}`, ''];
  for (const s of servers) {
    lines.push(`[mcp_servers.${tomlKey(s.id)}]`);
    if (s.url) {
      lines.push(`url = ${tomlStr(s.url)}`);
      if (s.headers && Object.keys(s.headers).length) lines.push(`http_headers = ${tomlTable(s.headers)}`);
    } else {
      lines.push(`command = ${tomlStr(s.command || 'node')}`, `args = [${(s.args || []).map(tomlStr).join(', ')}]`);
      if (s.env && Object.keys(s.env).length) lines.push(`env = ${tomlTable(s.env)}`);
    }
    lines.push('');
  }
  return lines.join('\n');
}

export async function writeNimbusProfile(safety: CodexSafety, servers: CodexMcpServer[], home = codexHome()): Promise<void> {
  await fsp.mkdir(home, { recursive: true });
  // Headers can carry tokens: only the user can read it
  await fsp.writeFile(path.join(home, 'nimbus.config.toml'), nimbusProfile(safety, servers), { mode: 0o600 });
}

export interface CodexArgsInput {
  prompt: string;
  instructions: string;
  model: string;
  effort: string;
  sessionId?: string | null;
  cwd: string;
}

/** `codex -p nimbus exec [resume <id>] --json … <prompt>` */
export function codexArgs({ prompt, instructions, model, effort, sessionId, cwd }: CodexArgsInput): string[] {
  const full = instructions ? `[Instructions: ${instructions}]\n\n${prompt}` : prompt;
  const common = ['--json', '--skip-git-repo-check', '-m', model, '-c', `model_reasoning_effort="${effort}"`];
  if (sessionId) return ['-p', 'nimbus', 'exec', 'resume', ...common, sessionId, full];
  return ['-p', 'nimbus', 'exec', ...common, '-C', cwd, full];
}

export interface CodexEvent {
  sessionId: string | null;
  replaceText: string;
  toolStart: { id: string; name: string; args: Record<string, unknown> } | null;
  toolEnd: { id: string | null; name: string | null; status: 'error' | 'done'; output: string } | null;
  isFinal: boolean;
  errorMessage?: string;
  /** ChatGPT's own to-do list for the job, shown as Nimbus's live checklist. */
  checklist?: { content: string; done: boolean }[];
}

const clip = (s: unknown, n = 4000): string => (typeof s === 'string' ? s : JSON.stringify(s ?? '')).slice(0, n);

/** One line of `codex exec --json`. Returns null for lines that are not Codex events. */
// `any`: raw JSONL from a third-party CLI
export function parseCodexEvent(obj: any): CodexEvent | null {
  if (!obj || typeof obj !== 'object' || typeof obj.type !== 'string') return null;
  const out: CodexEvent = { sessionId: null, replaceText: '', toolStart: null, toolEnd: null, isFinal: false };
  switch (obj.type) {
    case 'thread.started':
      out.sessionId = obj.thread_id || null;
      return out;
    case 'turn.completed':
      out.isFinal = true;
      return out;
    case 'turn.failed':
      out.errorMessage = friendlyCodexError(obj.error?.message || 'ChatGPT could not finish this turn.');
      return out;
    case 'error':
      // "Reconnecting… 2/5" is a retry, not a failure
      if (/reconnecting/i.test(String(obj.message || ''))) return out;
      out.errorMessage = friendlyCodexError(String(obj.message || 'ChatGPT returned an error.'));
      return out;
    case 'item.updated': {
      // Progress on ChatGPT's to-do list arrives as updates
      const items = obj.item?.type === 'todo_list' && Array.isArray(obj.item.items) ? obj.item.items : null;
      if (items) out.checklist = items.map((t: { text?: string; completed?: boolean }) => ({ content: String(t.text || '').trim(), done: Boolean(t.completed) })).filter((t: { content: string }) => t.content);
      return out;
    }
    case 'item.started':
    case 'item.completed': {
      const item = obj.item || {};
      const done = obj.type === 'item.completed';
      const id = String(item.id || '');
      if (item.type === 'agent_message' && done && typeof item.text === 'string') {
        out.replaceText = item.text;
        return out;
      }
      if (item.type === 'command_execution') {
        if (!done) out.toolStart = { id, name: 'shell', args: { command: item.command } };
        else out.toolEnd = { id, name: 'shell', status: item.status === 'failed' || (typeof item.exit_code === 'number' && item.exit_code !== 0) ? 'error' : 'done', output: clip(item.aggregated_output) };
        return out;
      }
      if (item.type === 'mcp_tool_call') {
        const name = String(item.tool || 'tool');
        if (!done) out.toolStart = { id, name, args: (item.arguments && typeof item.arguments === 'object' ? item.arguments : {}) as Record<string, unknown> };
        else out.toolEnd = { id, name, status: item.status === 'failed' || item.error ? 'error' : 'done', output: clip(item.error?.message ?? item.result?.content ?? item.result) };
        return out;
      }
      if (item.type === 'web_search') {
        if (!done) out.toolStart = { id, name: 'web_search', args: { query: item.query } };
        else out.toolEnd = { id, name: 'web_search', status: 'done', output: '' };
        return out;
      }
      if (item.type === 'file_change' && done) {
        const files = Array.isArray(item.changes) ? item.changes.map((c: { path?: string; kind?: string }) => `${c.kind || 'update'} ${c.path || ''}`).join('\n') : '';
        out.toolStart = { id, name: 'edit_files', args: { files } };
        out.toolEnd = { id, name: 'edit_files', status: item.status === 'failed' ? 'error' : 'done', output: files };
        return out;
      }
      if (item.type === 'todo_list' && Array.isArray(item.items)) {
        out.checklist = item.items
          .map((t: { text?: string; completed?: boolean }) => ({ content: String(t.text || '').trim(), done: Boolean(t.completed) }))
          .filter((t: { content: string }) => t.content);
        return out;
      }
      // "error" items are warnings (e.g. missing model metadata); reasoning is internal
      return out;
    }
    default:
      return out;
  }
}

/** Codex's errors, in Nimbus's words. */
export function friendlyCodexError(message: string): string {
  const m = message.trim();
  const at = m.match(/try again at ([^.]+?)\.?$/i)?.[1];
  if (/usage limit/i.test(m)) return `Your ChatGPT plan's usage limit is used up${at ? ` until ${at}` : ' for now'}. Nimbus can use it again then, or pick another engine in Settings.`;
  if (/not supported when using codex with a chatgpt account/i.test(m)) return 'This model is not part of your ChatGPT plan. Set the ChatGPT model to Auto in Settings.';
  if (/not logged in|login required|unauthori[sz]ed|401|refresh token|sign in again/i.test(m)) return 'ChatGPT is signed out. Open Settings and click Sign in with ChatGPT.';
  return m.replace(/\s*\([^)]*https?:\/\/[^)]*\)/g, '').replace(/\s*https?:\/\/\S+/g, '').trim() || 'ChatGPT could not finish this turn.';
}

// ---- usage limits ---------------------------------------------------------------------------

interface CodexWindow {
  usedPercent?: number;
  windowDurationMins?: number;
  resetsAt?: number;
}

/** A Codex rate-limit window as a plan-usage window: the 5-hour session or the week. */
function usageWindow(w: CodexWindow | null | undefined): PlanWindow | null {
  if (!w || typeof w.usedPercent !== 'number') return null;
  const mins = Number(w.windowDurationMins || 0);
  const used = Math.max(0, Math.min(100, w.usedPercent));
  const weekly = mins >= 7 * 24 * 60;
  return {
    id: weekly ? 'weekly' : mins === 300 ? 'five_hour' : `w${mins}`,
    label: weekly ? 'Weekly' : mins === 300 ? 'Session (5 hours)' : `${Math.round(mins / 60)} hours`,
    usedPercent: used,
    remainingPercent: 100 - used,
    resetTime: typeof w.resetsAt === 'number' && w.resetsAt > 0 ? new Date(w.resetsAt * 1000).toISOString() : null,
    disabled: false,
    detail: null,
  };
}

/** Codex's `account/rateLimits/read` answer, shaped like Antigravity's plan usage so the same meter shows it. */
// `any`: a third-party JSON-RPC result
export function chatgptUsageFrom(result: any, now = new Date()): PlanUsage | null {
  const limits = result?.rateLimitsByLimitId?.codex ?? result?.rateLimits;
  if (!limits) return null;
  const windows = [usageWindow(limits.primary), usageWindow(limits.secondary)].filter((w): w is PlanWindow => Boolean(w));
  if (!windows.length) return null;
  const fullest = windows.reduce((a, b) => ((b.usedPercent ?? 0) > (a.usedPercent ?? 0) ? b : a));
  const plan = typeof limits.planType === 'string' && limits.planType ? `ChatGPT ${limits.planType.charAt(0).toUpperCase()}${limits.planType.slice(1)}` : 'ChatGPT';
  return {
    usedPercent: fullest.usedPercent,
    remainingPercent: fullest.remainingPercent,
    resetTime: fullest.resetTime,
    plan,
    pools: [{ id: 'chatgpt', label: 'ChatGPT', windows }],
    fetchedAt: now.toISOString(),
    source: 'user_status',
  };
}

/**
 * The live ChatGPT limits, read from Codex's local app server (the same numbers ChatGPT shows):
 * the 5-hour session window and the weekly one. Null when Codex is missing, signed out or slow.
 */
export function chatgptUsage(bin: string, timeoutMs = 15_000): Promise<PlanUsage | null> {
  return new Promise((resolve) => {
    const child = spawn(bin, ['app-server'], { stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true });
    let buf = '';
    let done = false;
    const finish = (value: PlanUsage | null) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      child.kill();
      resolve(value);
    };
    const timer = setTimeout(() => finish(null), timeoutMs);
    const send = (msg: object) => child.stdin?.write(`${JSON.stringify(msg)}\n`);
    child.on('error', () => finish(null));
    child.on('close', () => finish(null));
    child.stdout?.on('data', (d: Buffer) => {
      buf += d.toString('utf8');
      const lines = buf.split('\n');
      buf = lines.pop() || '';
      for (const line of lines) {
        let msg: { id?: number; result?: unknown; error?: unknown };
        try {
          msg = JSON.parse(line);
        } catch {
          continue;
        }
        if (msg.id === 1) {
          send({ method: 'initialized' });
          send({ id: 2, method: 'account/rateLimits/read' });
        } else if (msg.id === 2) {
          finish(msg.error ? null : chatgptUsageFrom(msg.result));
        }
      }
    });
    send({ id: 1, method: 'initialize', params: { clientInfo: { name: 'nimbus', version: '1' } } });
  });
}
