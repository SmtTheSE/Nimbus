/**
 * Nimbus's own Antigravity engine. Nimbus starts Antigravity's headless agent (`agy acp`) itself and
 * keeps it running, so bots work without the Antigravity app open. The agent is the same one the
 * app runs: the user's Google sign-in, plan, models, MCP servers, plugins and the Nimbus approval
 * hook all apply. Conversations are written to ~/.gemini/antigravity-cli/brain in the same transcript
 * format the app uses, so the bot reads them the same way.
 *
 * AcpEngine answers the same calls the bot makes of the app's language server (AntigravityLsClient):
 *   createConversation  -> session/new (auto review mode, the model)
 *   sendFollowUp        -> session/prompt, not awaited: a turn runs while the bot follows the transcript
 *   getConversation     -> the run state this engine tracks (running until session/prompt returns)
 *   getSteps            -> tool calls held for the user's OK (session/request_permission), as held steps
 *   respondToPermission -> the answer to that request; a "no, do this instead" follows as the next message
 *   cancel              -> session/cancel
 * A conversation from an earlier run is loaded back (session/load) the first time it is used.
 */
import { signedInElsewhere } from './account-sync.ts';
import { spawn, execFile, type ChildProcess } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {
  engineModels,
  heldStepFor,
  httpPortFromLog,
  lsTokenFrom,
  isSignInError,
  optionFor,
  pluginPlatformKey,
  pluginsToSeed,
  splitLines,
  type PermissionRequest,
} from './acp-protocol.ts';
import type { LsJson, LsConversation, PermissionResponse, RunState } from './ls-client.ts';
import { renameRetrying } from '../durable-file.ts';

const LS_SVC = 'exa.language_server_pb.LanguageServerService';
/** The answer to a wait that ended when the engine restarted, sent as a message instead. */
const STALE_YES = 'The user approved the action you asked about, but it was interrupted before it ran. Do it now, exactly as you planned.';
const STALE_NO = 'The user did not approve the action you asked about. Do not do it and do not try another way.';

export interface AcpEngineOptions {
  /** The agy binary (or, in tests, node). */
  command: string;
  /** Arguments before nothing else; default ['acp']. */
  args?: string[];
  /** Folder conversations start in (the hook and the agent see it as the workspace). */
  cwd?: string;
  /** Antigravity CLI's own folder: brain/ (transcripts) and log/ (the language server's port). */
  cliHome?: string;
  env?: NodeJS.ProcessEnv;
  /** How long the engine may take to answer `initialize` / create or load a conversation. */
  startTimeoutMs?: number;
  log?: (level: 'info' | 'warn', message: string, data?: Record<string, unknown>) => void;
}

interface Held {
  rpcId: number | string;
  request: PermissionRequest;
  stepIndex: number;
}

interface EngineSession {
  id: string;
  model: string | null;
  runState: RunState;
  turn: Promise<void> | null;
  held: Map<number, Held>;
  /** Messages to send when the running turn ends (what the user said instead of a denied action). */
  after: string[];
}

interface Waiter {
  resolve: (value: LsJson) => void;
  reject: (err: Error) => void;
  timer: NodeJS.Timeout | null;
}

/** An error the engine itself reported, with its JSON-RPC code. */
export class EngineError extends Error {
  code: number | null;
  constructor(message: string, code: number | null = null) {
    super(message);
    this.code = code;
  }
}

export class AcpEngine {
  readonly source = 'engine';
  address = 'agy acp';
  lsVersion: string | null = null;
  pid: number | null = null;
  private opts: Required<Omit<AcpEngineOptions, 'env' | 'log'>> & Pick<AcpEngineOptions, 'env' | 'log'>;
  private child: ChildProcess | null = null;
  private starting: Promise<void> | null = null;
  private buf = '';
  private stderrTail = '';
  private nextId = 0;
  private waiters = new Map<number, Waiter>();
  private sessions = new Map<string, EngineSession>();
  private loading = new Map<string, Promise<EngineSession>>();
  private heldCounter = 1_000_000;
  private models: string[] = [];
  private httpPort: number | null = null;
  private stopped = false;
  private seeded = false;
  /** Nimbus is closing: nothing starts the engine again, not even a check already on its way. */
  private closed = false;
  /** Conversations whose turn was running when the engine went away: they did not end, they were cut off. */
  private cutOff = new Set<string>();
  /** Kept running: started again after a crash, with growing waits (see restartDelay). */
  private keepWarm = false;
  private crashes = 0;
  private startedAt = 0;
  private restartTimer: NodeJS.Timeout | null = null;
  /** After a failed start, calls fail at once with the same reason until this time, instead of starting again and again. */
  private retryAt = 0;
  /** Why the engine last failed to start or stopped, in words a person can act on. */
  lastError: string | null = null;
  private _warming: Promise<void> | null = null;

  constructor(options: AcpEngineOptions) {
    this.opts = {
      args: ['acp'],
      cwd: os.homedir(),
      cliHome: path.join(os.homedir(), '.gemini', 'antigravity-cli'),
      startTimeoutMs: 60_000,
      ...options,
    };
  }

  /** True while the engine process is up. */
  get running(): boolean {
    return Boolean(this.child && this.child.exitCode === null && !this.child.killed);
  }

  /** Starts the engine if it is not running (one start at a time). */
  ensure(): Promise<void> {
    if (this.closed) return Promise.reject(new EngineError('Nimbus is closing.'));
    if (this.running && !this.starting) return Promise.resolve();
    if (!this.starting && Date.now() < this.retryAt) return Promise.reject(new EngineError(this.lastError || 'The Antigravity engine could not start.'));
    this.stopped = false;
    this.starting ||= this._start()
      .then(() => {
        this.lastError = null;
        this.retryAt = 0;
      })
      .catch((err: Error) => {
        this.lastError = err.message;
        this.retryAt = Date.now() + restartDelay(++this.crashes);
        throw err;
      })
      .finally(() => {
        this.starting = null;
      });
    return this.starting;
  }

  /**
   * Starts the engine and keeps it running from now on, with its language server up, so the first
   * message is answered at once and account details show without a conversation. A crash starts it
   * again after a short wait (1 s, 2 s, 4 s ... at most a minute; back to 1 s after two good minutes).
   */
  async warm(): Promise<void> {
    this.keepWarm = true;
    await this.ensure();
    await this.getUserStatus().catch(() => {}); // brings the language server up
  }

  /** Google sign-in through the engine (opens the browser; the user signs in there). */
  async signIn(): Promise<void> {
    this.retryAt = 0;
    await this.ensure();
    await this.request('authenticate', { methodId: 'oauth-personal' }, 10 * 60_000);
    this.lastError = null;
  }

  /** Forgets the signed-in Google account, so the next sign-in can be another one. */
  async signOut(): Promise<void> {
    await this.ensure();
    await this.request('logout', {});
  }

  /** The account another Antigravity session on this computer has signed in with since this engine started. */
  signedInElsewhere(): ReturnType<typeof signedInElsewhere> {
    return signedInElsewhere(this.opts.cliHome, { since: this.startedAt, ownPid: this.pid });
  }

  private async _start(): Promise<void> {
    const child = spawn(this.opts.command, this.opts.args, {
      cwd: this.opts.cwd,
      env: this.opts.env || process.env,
      stdio: ['pipe', 'pipe', 'pipe'],
      windowsHide: true,
    });
    this.child = child;
    this.pid = child.pid ?? null;
    this.buf = '';
    this.stderrTail = '';
    this.httpPort = null;
    child.stdout?.setEncoding('utf8');
    child.stderr?.setEncoding('utf8');
    child.stdout?.on('data', (d: string) => this._onData(d));
    child.stderr?.on('data', (d: string) => {
      this.stderrTail = (this.stderrTail + d).slice(-4000);
    });
    child.stdin?.on('error', () => {}); // a write after exit: the exit handler reports it
    child.on('error', (err) => this._onExit(child, `could not start: ${err.message}`));
    child.on('exit', (code, signal) => this._onExit(child, `exited (${signal || code})`));
    let init: LsJson;
    try {
      init = await this.request('initialize', { protocolVersion: 1, clientCapabilities: { fs: { readTextFile: false, writeTextFile: false }, terminal: false } }, this.opts.startTimeoutMs);
    } catch (err) {
      this.stopped = true; // a failed start is not a crash to report
      child.kill();
      throw err;
    }
    this.lsVersion = typeof init?.agentInfo?.version === 'string' ? init.agentInfo.version : null;
    this.startedAt = Date.now();
    this.opts.log?.('info', 'engine started', { pid: this.pid, version: this.lsVersion });
    if (!this.seeded) {
      this.seeded = true;
      void seedPluginBinaries().then(
        (names) => names.length && this.opts.log?.('info', 'plugin binaries copied from the app', { names }),
        (err: Error) => this.opts.log?.('warn', 'plugin copy failed', { error: err.message }),
      );
    }
  }

  private _onExit(child: ChildProcess, why: string): void {
    if (this.child !== child) return;
    this.child = null;
    this.pid = null;
    this.httpPort = null;
    const tail = this.stderrTail.trim().split('\n').slice(-3).join(' | ');
    const err = new EngineError(`The Antigravity engine ${why}${tail ? `: ${tail.slice(0, 300)}` : ''}`);
    for (const w of this.waiters.values()) {
      if (w.timer) clearTimeout(w.timer);
      w.reject(err);
    }
    this.waiters.clear();
    // Conversations are kept on disk; they are loaded back the next time they are used
    for (const s of this.sessions.values()) {
      if (s.runState === 'RUN_STATE_RUNNING') this.cutOff.add(s.id);
      s.held.clear();
      s.after = [];
      s.runState = 'RUN_STATE_IDLE';
    }
    this.sessions.clear();
    if (this.stopped) return;
    this.lastError = err.message;
    this.opts.log?.('warn', 'engine stopped', { why, stderr: tail.slice(0, 300) });
    if (!this.keepWarm || this.restartTimer) return;
    if (this.startedAt && Date.now() - this.startedAt > 2 * 60_000) this.crashes = 0; // it had been running well
    const wait = restartDelay(++this.crashes);
    this.restartTimer = setTimeout(() => {
      this.restartTimer = null;
      if (this.stopped || this.running) return;
      this.retryAt = 0;
      void this.warm().catch((e: Error) => this.opts.log?.('warn', 'engine restart failed', { error: e.message }));
    }, wait);
    this.restartTimer.unref?.();
  }

  /** Stops the engine (Nimbus quitting). The whole process tree goes, including its language server. */
  async stop({ forGood = false }: { forGood?: boolean } = {}): Promise<void> {
    if (forGood) this.closed = true;
    this.stopped = true;
    this.keepWarm = false;
    if (this.restartTimer) clearTimeout(this.restartTimer);
    this.restartTimer = null;
    const child = this.child;
    if (!child) return;
    await new Promise<void>((resolve) => {
      const done = setTimeout(resolve, 3000);
      child.once('exit', () => {
        clearTimeout(done);
        resolve();
      });
      if (process.platform === 'win32' && child.pid) {
        // Windows does not end child processes with their parent: end the tree
        execFile('taskkill', ['/pid', String(child.pid), '/T', '/F'], { windowsHide: true }, () => {});
      } else {
        child.kill('SIGTERM');
      }
    });
  }

  // ---- JSON-RPC ------------------------------------------------------------------------------

  private _write(message: object): void {
    this.child?.stdin?.write(JSON.stringify(message) + '\n');
  }

  /** One request; `timeoutMs` 0 waits as long as it takes (a turn). */
  request(method: string, params: object, timeoutMs = 30_000): Promise<LsJson> {
    if (!this.child) return Promise.reject(new EngineError('The Antigravity engine is not running.'));
    const id = ++this.nextId;
    return new Promise((resolve, reject) => {
      const timer = timeoutMs > 0 ? setTimeout(() => {
        this.waiters.delete(id);
        reject(new EngineError(`${method} timed out after ${Math.round(timeoutMs / 1000)}s`));
      }, timeoutMs) : null;
      this.waiters.set(id, { resolve, reject, timer });
      this._write({ jsonrpc: '2.0', id, method, params });
    });
  }

  private _onData(chunk: string): void {
    const { lines, rest } = splitLines(this.buf + chunk);
    this.buf = rest;
    for (const line of lines) {
      let msg: LsJson;
      try {
        msg = JSON.parse(line);
      } catch {
        continue; // not protocol output
      }
      if (msg.method && msg.id !== undefined && msg.id !== null) this._onRequest(msg);
      else if (msg.id !== undefined && msg.id !== null) this._onResponse(msg);
      // Notifications (session/update) are not needed: the transcript on disk has the whole turn
    }
  }

  private _onResponse(msg: LsJson): void {
    const w = this.waiters.get(Number(msg.id));
    if (!w) return;
    this.waiters.delete(Number(msg.id));
    if (w.timer) clearTimeout(w.timer);
    if (msg.error) w.reject(new EngineError(String(msg.error.message || 'engine error'), typeof msg.error.code === 'number' ? msg.error.code : null));
    else w.resolve(msg.result ?? {});
  }

  private _onRequest(msg: LsJson): void {
    if (msg.method === 'session/request_permission') {
      const req = (msg.params || {}) as PermissionRequest;
      const s = this.sessions.get(String(req.sessionId || ''));
      if (!s) {
        this._write({ jsonrpc: '2.0', id: msg.id, result: { outcome: { outcome: 'cancelled' } } });
        return;
      }
      const stepIndex = ++this.heldCounter;
      s.held.set(stepIndex, { rpcId: msg.id, request: req, stepIndex });
      return;
    }
    // Nimbus offers no file or terminal access of its own: the agent uses its built-in tools
    this._write({ jsonrpc: '2.0', id: msg.id, error: { code: -32601, message: `${msg.method} is not supported` } });
  }

  // ---- conversations -------------------------------------------------------------------------

  /** True when this engine runs (or ran) the conversation: it is open now, or its folder is in the engine's brain. */
  owns(conversationId: string): boolean {
    if (!conversationId) return false;
    return this.sessions.has(conversationId) || fs.existsSync(path.join(this.opts.cliHome, 'brain', conversationId, '.system_generated'));
  }

  private _session(id: string, model: string | null): EngineSession {
    const s: EngineSession = { id, model, runState: 'RUN_STATE_IDLE', turn: null, held: new Map(), after: [] };
    this.sessions.set(id, s);
    return s;
  }

  private async _prepare(id: string, result: LsJson, model: string | undefined): Promise<void> {
    const models = engineModels(result);
    if (models.length) this.models = models;
    // Auto review: the agent runs what is plainly safe and asks about the rest, as the app does;
    // the Nimbus hook's force_ask still holds every call Nimbus must ask about.
    await this.request('session/set_mode', { sessionId: id, modeId: 'auto' }).catch((err: Error) => this.opts.log?.('warn', 'set_mode failed', { error: err.message }));
    if (model && this.models.includes(model)) await this.request('session/set_model', { sessionId: id, modelId: model });
  }

  async createConversation({ model }: { title?: string; model?: string; tags?: string[]; prompt?: string } = {}): Promise<LsJson> {
    await this.ensure();
    let result: LsJson;
    try {
      result = await this.request('session/new', { cwd: this.opts.cwd, mcpServers: [] }, this.opts.startTimeoutMs);
    } catch (err) {
      const message = (err as Error).message;
      throw new EngineError(isSignInError(message) ? `Sign in to Antigravity first (${message})` : message, (err as EngineError).code ?? null);
    }
    const id = String(result?.sessionId || '');
    if (!id) throw new EngineError('The Antigravity engine did not start a conversation.');
    await this._prepare(id, result, model);
    this._session(id, model && this.models.includes(model) ? model : null);
    return { conversation: { id } };
  }

  /** The open conversation, loading it back from disk when this engine has not run it since it started. */
  private async _open(id: string): Promise<EngineSession> {
    await this.ensure();
    const open = this.sessions.get(id);
    if (open) return open;
    let pending = this.loading.get(id);
    if (!pending) {
      pending = (async () => {
        if (!this.owns(id)) throw new EngineError('This conversation is not one of the engine\'s.');
        const result = await this.request('session/load', { sessionId: id, cwd: this.opts.cwd, mcpServers: [] }, this.opts.startTimeoutMs);
        await this._prepare(id, result, undefined);
        return this.sessions.get(id) || this._session(id, null);
      })().finally(() => this.loading.delete(id));
      this.loading.set(id, pending);
    }
    return pending;
  }

  modelRefs(): Promise<Record<string, { alias: string }>> {
    return Promise.resolve(Object.fromEntries(this.models.map((m) => [m, { alias: m }])));
  }

  listedModels(): string[] {
    return [...this.models];
  }

  /** Any listed model can run any message; before the engine has listed them, assume it can. */
  async canSetModel(model: string): Promise<boolean> {
    return !this.models.length || this.models.includes(model);
  }

  async sendFollowUp(conversationId: string, text: string, { model }: { permissions?: unknown; model?: string } = {}): Promise<LsJson> {
    const s = await this._open(conversationId);
    if (model && model !== s.model && this.models.includes(model)) {
      await this.request('session/set_model', { sessionId: s.id, modelId: model });
      s.model = model;
    }
    this._startTurn(s, text);
    return {};
  }

  private _startTurn(s: EngineSession, text: string): void {
    this.cutOff.delete(s.id);
    s.runState = 'RUN_STATE_RUNNING';
    const prev = s.turn || Promise.resolve();
    const turn: Promise<void> = prev
      .then(async () => {
        if (this.sessions.get(s.id) !== s) return; // the engine restarted: this conversation is closed
        s.runState = 'RUN_STATE_RUNNING';
        try {
          await this.request('session/prompt', { sessionId: s.id, prompt: [{ type: 'text', text }] }, 0);
        } catch (err) {
          // The transcript records model errors; this is the engine itself failing
          this.opts.log?.('warn', 'turn failed', { conversationId: s.id, error: (err as Error).message });
        }
      })
      .finally(() => {
        if (s.turn !== turn) return;
        s.turn = null;
        const next = s.after.shift();
        if (next && this.sessions.get(s.id) === s) this._startTurn(s, next);
        else s.runState = 'RUN_STATE_IDLE';
      });
    s.turn = turn;
  }

  async getConversation(conversationId: string): Promise<LsConversation> {
    if (!this.running) await this.ensure();
    const s = this.sessions.get(conversationId);
    return { id: conversationId, state: { runState: s?.runState || 'RUN_STATE_IDLE', ...(this.cutOff.has(conversationId) ? { cutOff: true } : {}) } };
  }

  async getSteps(conversationId: string): Promise<LsJson[]> {
    const s = this.sessions.get(conversationId);
    return s ? [...s.held.values()].map((h) => heldStepFor(h.request, h.stepIndex)) : [];
  }

  async respondToPermission({ conversationId, stepIndex, allow, scope, denyInstruction }: PermissionResponse): Promise<LsJson> {
    const s = this.sessions.get(conversationId);
    const h = s?.held.get(stepIndex);
    if (!s || !h) {
      // Asked before the engine restarted (Nimbus quit, the computer slept): that wait is gone. The
      // answer goes in as a message; a "yes" makes the bot try again, and the hook asks again if it must.
      const open = this.owns(conversationId) ? await this._open(conversationId) : null;
      if (!open || open.turn) throw new EngineError('That action is no longer waiting for an answer.');
      this._startTurn(open, allow ? STALE_YES : denyInstruction || STALE_NO);
      return {};
    }
    const optionId = optionFor(h.request.options, allow, scope === 'PERMISSION_SCOPE_CONVERSATION');
    this._write({ jsonrpc: '2.0', id: h.rpcId, result: { outcome: optionId ? { outcome: 'selected', optionId } : { outcome: 'cancelled' } } });
    s.held.delete(stepIndex);
    // The protocol's "no" carries no words: what the user said instead goes in as the next message
    if (!allow && denyInstruction) s.after.push(denyInstruction);
    return {};
  }

  async cancel(conversationId: string): Promise<LsJson> {
    const s = this.sessions.get(conversationId);
    if (!s) return {};
    s.after = [];
    for (const h of s.held.values()) this._write({ jsonrpc: '2.0', id: h.rpcId, result: { outcome: { outcome: 'cancelled' } } });
    s.held.clear();
    if (s.turn) s.runState = 'RUN_STATE_CANCELLING';
    this._write({ jsonrpc: '2.0', method: 'session/cancel', params: { sessionId: s.id } });
    return {};
  }

  /** Archiving is how the app keeps bot conversations out of its list; the engine has no list. */
  async updateConversation(): Promise<LsJson> {
    return {};
  }

  /** The engine has no desktop notifications. */
  async quietNotifications(): Promise<LsJson> {
    return {};
  }

  async ping(): Promise<LsJson> {
    await this.ensure();
    return {};
  }

  // ---- account and plan (the engine's own language server, once a conversation has started it) ----

  private async _lsCall(method: string, body: object = {}): Promise<LsJson> {
    this.httpPort ??= await this._findHttpPort();
    if (!this.httpPort) {
      // The language server starts with the first conversation: open an empty one (no model call)
      this._warming ||= this.ensure()
        .then(() => this.request('session/new', { cwd: this.opts.cwd, mcpServers: [] }, this.opts.startTimeoutMs))
        .then((r) => {
          const models = engineModels(r);
          if (models.length) this.models = models;
        })
        .finally(() => {
          this._warming = null;
        });
      await this._warming;
      this.httpPort = await this._findHttpPort();
    }
    if (!this.httpPort) throw new EngineError('The engine has not started its language server yet.');
    const token = await this._lsToken(this.httpPort);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    try {
      const res = await fetch(`http://127.0.0.1:${this.httpPort}/${LS_SVC}/${method}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Connect-Protocol-Version': '1', ...(token ? { 'x-codeium-csrf-token': token } : {}) },
        body: JSON.stringify(body),
        signal: controller.signal,
      });
      const text = await res.text();
      if (!res.ok) throw new EngineError(`${method} HTTP ${res.status}: ${text.slice(0, 200)}`);
      return text ? JSON.parse(text) : {};
    } catch (err) {
      this.httpPort = null; // look again next time (the engine may have restarted)
      throw err;
    } finally {
      clearTimeout(timer);
    }
  }

  /** This engine's token for local programs; null on engines older than 1.6.1, which ask for none. Never logged or kept. */
  private async _lsToken(port: number): Promise<string | null> {
    if (!this.pid) return null;
    const text = await fsp.readFile(path.join(this.opts.cliHome, 'daemon', `cli_${port}.json`), 'utf8').catch(() => '');
    return lsTokenFrom(text, this.pid, port);
  }

  /** The port from this engine's own log file (named after its process id). */
  private async _findHttpPort(): Promise<number | null> {
    if (!this.pid) return null;
    const dir = path.join(this.opts.cliHome, 'log');
    const names = await fsp.readdir(dir).catch((): string[] => []);
    const mine = names.filter((n) => n.endsWith(`-${this.pid}.log`)).sort().reverse();
    for (const name of mine) {
      const port = httpPortFromLog(await fsp.readFile(path.join(dir, name), 'utf8').catch(() => ''));
      if (port) return port;
    }
    return null;
  }

  getUserStatus(): Promise<LsJson> {
    return this._lsCall('GetUserStatus');
  }

  retrieveUserQuotaSummary(): Promise<LsJson> {
    return this._lsCall('RetrieveUserQuotaSummary');
  }

  /** Each Antigravity plugin's sign-in providers and whether they are signed in (read only). */
  listPluginAuthProviders(): Promise<LsJson> {
    return this._lsCall('ListPluginAuthProviders');
  }

  /**
   * Starts an OAuth sign-in for a plugin and returns the provider's page; the engine listens for the
   * redirect and keeps the token. The user signs in on that page in their own browser.
   */
  startPluginSignIn(plugin: string, provider: string): Promise<LsJson> {
    return this._lsCall('StartPluginAuthSignIn', { plugin, provider, mode: 'PLUGIN_AUTH_SIGN_IN_MODE_REDIRECT' });
  }

  /**
   * Starts the engine again so it loads plugins connected since it started (their commands and sign-in).
   * Conversations are kept on disk and load back on their next message. Only call this while no run is going.
   */
  async reload(): Promise<void> {
    const warm = this.keepWarm;
    await this.stop();
    this.stopped = false;
    this.crashes = 0;
    this.retryAt = 0;
    this.sessions.clear();
    this.models = []; // another account can have others
    if (warm) await this.warm();
  }
}

/** The wait before starting again after the n-th crash or failed start in a row: 1 s doubling, at most a minute. */
export function restartDelay(n: number): number {
  return Math.min(60_000, 1000 * 2 ** Math.max(0, Math.min(n - 1, 6)));
}

// ---- plugin binaries -----------------------------------------------------------------------------

async function sha256Of(file: string): Promise<string | null> {
  try {
    const hash = createHash('sha256');
    for await (const chunk of fs.createReadStream(file)) hash.update(chunk as Buffer);
    return hash.digest('hex');
  } catch {
    return null;
  }
}

/**
 * Copies the app's verified plugin binaries into the engine's folder (see pluginsToSeed), so Gmail,
 * Calendar, Drive, Docs and Sheets work at once instead of after minutes of downloads. Returns the
 * names copied. Never overwrites a correct copy; writes to a temporary name, then renames.
 */
export async function seedPluginBinaries({
  gemini = path.join(os.homedir(), '.gemini'),
  platform = process.platform,
  arch = process.arch,
}: { gemini?: string; platform?: string; arch?: string } = {}): Promise<string[]> {
  const key = pluginPlatformKey(platform, arch);
  if (!key) return [];
  const pluginsDir = path.join(gemini, 'config', 'plugins');
  const appBin = path.join(gemini, 'antigravity', 'plugin_bin');
  const engineBin = path.join(gemini, 'antigravity-cli', 'plugin_bin');
  const exe = platform === 'win32' ? ['.exe', ''] : [''];
  const plugins: { name: string; file: string; expected: string | null; appDigest: string | null; engineDigest: string | null }[] = [];
  for (const dir of await fsp.readdir(pluginsDir).catch((): string[] => [])) {
    let manifest: { binaries?: Record<string, Record<string, { sha256?: string }>> };
    try {
      manifest = JSON.parse(await fsp.readFile(path.join(pluginsDir, dir, 'binaries.json'), 'utf8'));
    } catch {
      continue;
    }
    for (const [name, byPlatform] of Object.entries(manifest.binaries || {})) {
      if (!/^[\w.-]{1,64}$/.test(name)) continue;
      const expected = byPlatform?.[key]?.sha256?.toLowerCase() || null;
      for (const ext of exe) {
        const file = `${name}${ext}`;
        const from = path.join(appBin, name, file);
        if (!fs.existsSync(from)) continue;
        plugins.push({ name, file, expected, appDigest: await sha256Of(from), engineDigest: await sha256Of(path.join(engineBin, name, file)) });
        break;
      }
    }
  }
  const copy = new Set(pluginsToSeed(plugins));
  const copied: string[] = [];
  for (const p of plugins) {
    if (!copy.has(p.name)) continue;
    const dest = path.join(engineBin, p.name, p.file);
    const tmp = `${dest}.nimbus-${process.pid}.tmp`;
    try {
      await fsp.mkdir(path.dirname(dest), { recursive: true });
      await fsp.copyFile(path.join(appBin, p.name, p.file), tmp);
      await fsp.chmod(tmp, 0o755);
      await renameRetrying(tmp, dest);
      copied.push(p.name);
    } catch {
      await fsp.rm(tmp, { force: true }).catch(() => {});
    }
  }
  return copied;
}
