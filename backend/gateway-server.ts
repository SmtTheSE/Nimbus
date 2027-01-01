import type { GoogleAccounts } from './google-accounts.ts';
import type { Vault } from './vault.ts';
import { ListStore } from './lists.ts';
import http from 'node:http';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { AddressInfo } from 'node:net';
import type { EventEmitter } from 'node:events';
import type { McpApprovalRequest, McpHub, McpHubSnapshot } from './mcp-hub.ts';
import { bearerMatches, type RoutineScheduler } from './routines.ts';
import { getDataDir } from './store.ts';
import type { NimbusStore } from './store.ts';
import { renameRetryingSync } from './durable-file.ts';

/** File in the data dir holding the gateway token (mode 0600), for Apple Shortcuts, Raycast and curl. */
export const GATEWAY_TOKEN_FILE = 'gateway-token';
/** Holds the port the gateway listens on, so the Nimbus Hub bridge can find it. */
export const GATEWAY_PORT_FILE = 'gateway-port';
const PORT_CHECK_MS = 15_000;
const TOKEN_PATTERN = /^[a-f0-9]{64}$/;
const MAX_BODY_BYTES = 1024 * 1024;
const STATE_CHANGING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

/** An error that carries the HTTP status the gateway answers with. */
class GatewayHttpError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

/** What a gateway run returns (the orchestrator's run result, as far as the gateway reads it). */
export interface GatewayRunResult {
  ok: boolean;
  threadId?: string;
  assistantMsg?: { content?: string } | null;
  trace?: { qc?: unknown; steps?: unknown[]; checklist?: { id: string; content: string; status: string }[]; antigravity?: unknown } | null;
}

/** The slice of the orchestrator the gateway uses (defined here so the gateway does not depend on its internals). */
export interface GatewayOrchestrator extends EventEmitter {
  /** Takes what the bot's os_follow_up tool noted. */
  followThrough?: Pick<import('./follow-through.ts').FollowThrough, 'fromTool'> | null;
  getMascotState(): unknown;
  getAntigravityBotStatus(): Promise<unknown>;
  resetAntigravityThread(threadId: string): Promise<unknown>;
  getAntigravityApprovalRules(): Promise<unknown>;
  agBot: { skills: { list(): Promise<unknown> } };
  runPrompt(input: { prompt: string; projectId?: string; threadId?: string; source: string }): Promise<GatewayRunResult>;
  /** Which Google accounts the bot now calling may use. */
  googleOpen?(call?: { app: string; account?: string }): (email: string) => boolean;
  /** The bot now calling the Vault, and a way to ask the user something for it. */
  vaultCaller?(tool: string): Parameters<Vault['signIn']>[0];
  /** Threads with a bot turn in progress, oldest first. */
  activeRuns?: Map<string, unknown>;
}

export interface GatewayServerOptions {
  store: NimbusStore;
  mcpHub: McpHub;
  orchestrator: GatewayOrchestrator;
  routines: RoutineScheduler;
  /** The user's lists, for the bot's os_list tool. */
  lists?: ListStore;
  /** The bot's google_read / google_act tools: Google accounts signed in in Nimbus (google-accounts.ts). */
  google?: Pick<GoogleAccounts, 'status' | 'run'>;
  /** The bot's os_vault_* tools (vault.ts): answers say what happened, never a secret. */
  vault?: Pick<Vault, 'describe' | 'signIn' | 'newLogin' | 'payWith'>;
  /** The bot's os_show_me tool: point at the screen (electron/show-me-overlay.ts). Missing: not available. */
  showMe?: (body: unknown, ctx: { projectId?: string; threadId?: string }) => { ok: boolean; text: string };
  preferredPort?: number;
  /** Where the token file lives (default: the Nimbus data dir). */
  dataDir?: string;
}

export interface GatewayInfo {
  running: boolean;
  host: '127.0.0.1';
  port: number | null;
  baseUrl: string | null;
  sseClients: number;
  /** Path of the token file clients read; the token itself is never part of this info. */
  tokenFile: string;
}

/** JSON body of a gateway request (client-supplied, so every field is unchecked). */
interface GatewayRequestBody {
  prompt?: unknown;
  botId?: string;
  projectId?: string;
  threadId?: string;
  [key: string]: unknown;
}

/**
 * Local Gateway Server (HTTP Control Plane + SSE Event Stream).
 * Binds strictly to 127.0.0.1 so only local clients (Apple Shortcuts, Raycast, terminal curl, or
 * Antigravity) can call it. Binding to loopback is not enough on its own: any local process, and any
 * web page through the browser (simple cross-origin requests, DNS rebinding), can reach it. So every
 * route except /api/health needs the token from `<dataDir>/gateway-token` (mode 0600, readable only
 * by this user), the Host header must name this server, a browser Origin must be this server's own,
 * and JSON bodies must be sent as application/json (which a page cannot do without a CORS preflight).
 */
export class NimbusGatewayServer {
  store: NimbusStore;
  mcpHub: McpHub;
  orchestrator: GatewayOrchestrator;
  routines: RoutineScheduler;
  preferredPort: number;
  port: number | null;
  server: http.Server | null;
  sseClients: Set<http.ServerResponse>;
  tokenFile: string;
  _token: string | null;
  private portTimer: ReturnType<typeof setInterval> | undefined;

  private lists: ListStore;
  private showMe: GatewayServerOptions['showMe'];
  private google: GatewayServerOptions['google'];
  private vault: GatewayServerOptions['vault'];

  constructor({ store, mcpHub, orchestrator, routines, lists, showMe, google, vault, preferredPort = 47821, dataDir = store.dataDir ?? getDataDir() }: GatewayServerOptions) {
    this.lists = lists ?? new ListStore(dataDir);
    this.showMe = showMe;
    this.google = google;
    this.vault = vault;
    this.store = store;
    this.mcpHub = mcpHub;
    this.orchestrator = orchestrator;
    this.routines = routines;
    this.preferredPort = preferredPort;
    this.port = null;
    this.server = null;
    this.sseClients = new Set<http.ServerResponse>();
    this.tokenFile = path.join(dataDir, GATEWAY_TOKEN_FILE);
    this._token = null;
  }

  /**
   * The gateway token: read from the token file, or created there (mode 0600) on first use. It stays the
   * same across restarts and between the app and the background runner, so a Shortcut keeps working;
   * delete the file and restart Nimbus to rotate it.
   */
  getToken(): string {
    if (this._token) return this._token;
    try {
      const existing = fs.readFileSync(this.tokenFile, 'utf8').trim();
      if (TOKEN_PATTERN.test(existing)) {
        if (process.platform !== 'win32' && (fs.statSync(this.tokenFile).mode & 0o077) !== 0) fs.chmodSync(this.tokenFile, 0o600);
        this._token = existing;
        return existing;
      }
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== 'ENOENT') throw err;
    }
    const token = crypto.randomBytes(32).toString('hex');
    fs.mkdirSync(path.dirname(this.tokenFile), { recursive: true });
    // Write to a private temp file, then rename, so the token is never readable by others even briefly
    const tmp = `${this.tokenFile}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, `${token}\n`, { mode: 0o600 });
    renameRetryingSync(tmp, this.tokenFile);
    this._token = token;
    return token;
  }

  getInfo(): GatewayInfo {
    return {
      running: Boolean(this.server && this.port),
      host: '127.0.0.1',
      port: this.port,
      baseUrl: this.port ? `http://127.0.0.1:${this.port}` : null,
      sseClients: this.sseClients.size,
      tokenFile: this.tokenFile,
    };
  }

  _broadcastSse(event: string, data: unknown): void {
    const payload = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
    for (const res of this.sseClients) {
      try {
        res.write(payload);
      } catch {
        this.sseClients.delete(res);
      }
    }
  }

  async start(): Promise<GatewayInfo> {
    if (this.server) return this.getInfo();
    this.getToken(); // fail before listening if the token file cannot be written

    this.orchestrator.on('orchestrator:event', (ev) => this._broadcastSse('orchestrator', ev));
    this.orchestrator.on('mascot:state', (ms) => this._broadcastSse('mascot', ms));
    this.orchestrator.on('bot:notify', (n) => this._broadcastSse('notify', n));
    this.orchestrator.on('antigravity:usage', (u) => this._broadcastSse('usage', u));
    this.mcpHub.on('status', (snap: McpHubSnapshot) => this._broadcastSse('mcp', { totalTools: snap.totalTools, servers: snap.servers.length }));
    this.mcpHub.on('approval:request', (req: McpApprovalRequest) => this._broadcastSse('approval', req));

    const server = http.createServer((req, res) => this._handle(req, res));
    this.server = server;

    await new Promise<void>((resolve, reject) => {
      server.once('error', (err: NodeJS.ErrnoException) => {
        if (err.code === 'EADDRINUSE') {
          // Fallback to any available ephemeral localhost port
          server.listen(0, '127.0.0.1', () => {
            this.port = (server.address() as AddressInfo).port;
            resolve();
          });
        } else {
          reject(err);
        }
      });
      server.listen(this.preferredPort, '127.0.0.1', () => {
        this.port = (server.address() as AddressInfo).port;
        resolve();
      });
    });
    // A second Nimbus on the same folder must not take the bots away from the first
    const second = this.port !== this.preferredPort && this.preferredPort > 0 && (await this._answersHere(this.preferredPort));
    if (!second) {
      this._writePort();
      this.portTimer = setInterval(() => this._writePort(), PORT_CHECK_MS);
      this.portTimer.unref();
    }

    return this.getInfo();
  }

  /** True when a running Nimbus with this folder's token listens on that port. */
  private async _answersHere(port: number): Promise<boolean> {
    try {
      const res = await fetch(`http://127.0.0.1:${port}/api/bots`, { headers: { Authorization: `Bearer ${this.getToken()}` }, signal: AbortSignal.timeout(2000) });
      return res.ok;
    } catch {
      return false;
    }
  }

  /** The bots' tools find Nimbus by this file: put back if anything else changed it. */
  _writePort(): void {
    const file = path.join(path.dirname(this.tokenFile), GATEWAY_PORT_FILE);
    const want = `${this.port}\n`;
    try {
      if (fs.existsSync(file) && fs.readFileSync(file, 'utf8') === want) return;
      fs.writeFileSync(file, want);
    } catch (err) {
      console.warn('[gateway] could not write the port file:', (err as Error).message);
    }
  }

  async stop(): Promise<void> {
    clearInterval(this.portTimer);
    for (const res of this.sseClients) {
      try {
        res.end();
      } catch {
        // ignore
      }
    }
    this.sseClients.clear();
    if (this.server) {
      await new Promise((r) => this.server!.close(r));
      this.server = null;
      this.port = null;
    }
  }

  _isJson(req: http.IncomingMessage): boolean {
    const type = String(req.headers['content-type'] || '').split(';')[0].trim().toLowerCase();
    return type === 'application/json';
  }

  _hasBody(req: http.IncomingMessage): boolean {
    return Boolean(req.headers['transfer-encoding']) || Number(req.headers['content-length'] || 0) > 0;
  }

  async _readJsonWithRaw(req: http.IncomingMessage): Promise<{ raw: string; body: GatewayRequestBody }> {
    if (!this._isJson(req)) throw new GatewayHttpError(415, 'Content-Type must be application/json');
    const chunks: Buffer[] = [];
    let size = 0;
    for await (const chunk of req) {
      size += (chunk as Buffer).length;
      if (size > MAX_BODY_BYTES) throw new GatewayHttpError(413, 'Request body is too large');
      chunks.push(chunk);
    }
    const raw = Buffer.concat(chunks).toString('utf8');
    const trimmed = raw.trim();
    if (!trimmed) return { raw, body: {} };
    let body: unknown;
    try {
      body = JSON.parse(trimmed);
    } catch {
      throw new GatewayHttpError(400, 'Body is not valid JSON');
    }
    if (!body || typeof body !== 'object' || Array.isArray(body)) throw new GatewayHttpError(400, 'Body must be a JSON object');
    return { raw, body: body as GatewayRequestBody };
  }

  async _readJson(req: http.IncomingMessage): Promise<GatewayRequestBody> {
    return (await this._readJsonWithRaw(req)).body;
  }

  _sendJson(res: http.ServerResponse, status: number, data: unknown, headers: http.OutgoingHttpHeaders = {}): void {
    // No Access-Control-Allow-Origin: other origins must never read gateway responses
    res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...headers });
    res.end(JSON.stringify(data, null, 2));
  }

  /** Host names this server answers to; anything else is a DNS-rebinding attempt or a misdirected request. */
  _allowedHosts(): Set<string> {
    const port = this.port ?? this.preferredPort;
    return new Set([`127.0.0.1:${port}`, `localhost:${port}`]);
  }

  /** The token from `Authorization: Bearer <token>` or `X-Nimbus-Token: <token>`, compared in constant time. */
  _hasValidToken(req: http.IncomingMessage): boolean {
    const auth = String(req.headers.authorization || '');
    const bearer = /^Bearer\s+(\S+)\s*$/i.exec(auth)?.[1];
    const header = req.headers['x-nimbus-token'];
    const given = bearer || (typeof header === 'string' ? header.trim() : '');
    if (!given) return false;
    const expected = Buffer.from(this.getToken());
    const actual = Buffer.from(given);
    return actual.length === expected.length && crypto.timingSafeEqual(actual, expected);
  }

  /** Admit routine-scoped credentials to the route. The scheduler verifies HMAC over the request body. */
  _hasRoutineCredentials(req: http.IncomingMessage, pathname: string): boolean {
    if (req.method !== 'POST') return false;
    const m = pathname.match(/^\/api\/webhooks\/([^/]+)$/);
    if (!m) return false;
    let id = '';
    try {
      id = decodeURIComponent(m[1]);
    } catch {
      return false;
    }
    const r = this.routines.get(id);
    if (!r || r.schedule.kind !== 'webhook' || !r.schedule.secret) return false;
    if (bearerMatches(r.schedule.secret, req.headers)) return true;
    const signature = req.headers['x-hub-signature-256'] || req.headers['x-nimbus-signature'];
    const linearSignature = req.headers['linear-signature'];
    return (typeof signature === 'string' && /^sha256=[a-f0-9]{64}$/i.test(signature)) ||
      (typeof linearSignature === 'string' && /^[a-f0-9]{64}$/i.test(linearSignature));
  }

  /** Host, Origin, token and Content-Type checks; returns a refusal [status, message] or null to go on. */
  _guard(req: http.IncomingMessage, pathname: string): [number, string] | null {
    const host = String(req.headers.host || '').toLowerCase();
    if (!this._allowedHosts().has(host)) return [403, 'Host not allowed'];

    const origin = req.headers.origin;
    if (origin !== undefined) {
      const allowedOrigins = new Set([...this._allowedHosts()].map((h) => `http://${h}`));
      if (!allowedOrigins.has(String(origin).toLowerCase())) return [403, 'Origin not allowed'];
    }

    if (req.method === 'GET' && pathname === '/api/health') return null;

    // A webhook routine's own key opens that routine's webhook and nothing else
    if (!this._hasValidToken(req) && !this._hasRoutineCredentials(req, pathname)) return [401, 'Missing or invalid gateway token'];

    if (STATE_CHANGING_METHODS.has(req.method || '') && this._hasBody(req) && !this._isJson(req)) {
      return [415, 'Content-Type must be application/json'];
    }
    return null;
  }

  async _handle(req: http.IncomingMessage, res: http.ServerResponse): Promise<void> {
    const url = new URL(req.url || '/', `http://127.0.0.1:${this.port || this.preferredPort}`);
    const p = url.pathname;

    try {
      const refusal = this._guard(req, p);
      if (refusal) {
        const [status, error] = refusal;
        req.resume(); // drain an unread body so the connection can close cleanly
        return this._sendJson(res, status, { ok: false, error }, status === 401 ? { 'WWW-Authenticate': 'Bearer realm="nimbus-gateway"' } : {});
      }

      // Open to any local caller, so it says only that the gateway is up
      if (req.method === 'GET' && p === '/api/health') {
        return this._sendJson(res, 200, { ok: true, service: 'nimbus-gateway' });
      }

      // Real-time Server-Sent Events stream
      if (req.method === 'GET' && p === '/api/events') {
        res.writeHead(200, {
          'Content-Type': 'text/event-stream',
          'Cache-Control': 'no-cache',
          Connection: 'keep-alive',
        });
        res.write(`event: ready\ndata: ${JSON.stringify(this.getInfo())}\n\n`);
        this.sseClients.add(res);
        req.on('close', () => this.sseClients.delete(res));
        return;
      }

      // Nimbus Hub bridge: MCP servers added in Nimbus, for bots the Antigravity engine runs
      if (req.method === 'GET' && p === '/api/mcp/tools') {
        return this._sendJson(res, 200, { tools: this.mcpHub.bridgeTools() });
      }
      if (req.method === 'POST' && p === '/api/mcp/call') {
        const body = await this._readJson(req);
        const name = String(body.name || '');
        const tool = this.mcpHub.bridgeTools().find((t) => t.name === name);
        if (!tool) return this._sendJson(res, 404, { ok: false, error: `No Nimbus tool named "${name}". It may have been removed or disconnected.` });
        const args = body.args && typeof body.args === 'object' && !Array.isArray(body.args) ? (body.args as Record<string, unknown>) : {};
        const out = await this.mcpHub.callTool(tool.serverId, tool.toolName, args, { agentName: 'Antigravity bot' });
        return this._sendJson(res, 200, {
          ok: true,
          denied: out.denied,
          isError: Boolean(out.isError || out.denied),
          content: Array.isArray(out.raw?.content) ? out.raw.content : [{ type: 'text', text: out.text }],
        });
      }

      // The bot's os_list tool: the user's lists (shopping, to-do ...), the same ones chat and the phone use
      if (req.method === 'POST' && p === '/api/lists') {
        const body = await this._readJson(req);
        const out = this.lists.fromTool({ action: String(body.action || ''), list: body.list === undefined ? undefined : String(body.list), items: Array.isArray(body.items) ? body.items.map(String) : body.items === undefined ? undefined : String(body.items) });
        return this._sendJson(res, out.ok ? 200 : 400, { ok: out.ok, text: out.text, error: out.ok ? undefined : out.text });
      }

      // The bot's os_reminder_set tool: a reminder said by Nimbus itself, in the chat the bot is answering
      if (req.method === 'POST' && p === '/api/reminders') {
        const body = await this._readJson(req);
        const state = this.store.getState();
        const running = [...(this.orchestrator.activeRuns?.keys?.() ?? [])].at(-1);
        const thread = state.threads.find((t) => t.id === running) ?? null;
        const projectId = thread?.projectId || state.activeProjectId;
        const out = this.routines.reminderFromTool({ when: String(body.when || ''), text: String(body.text || ''), projectId, threadId: thread?.id });
        return this._sendJson(res, out.ok ? 200 : 400, { ok: out.ok, text: out.text, error: out.ok ? undefined : out.text });
      }

      // The bot's os_follow_up tool: something coming up for the user, asked about afterwards
      if (req.method === 'POST' && p === '/api/follow-ups') {
        const body = await this._readJson(req);
        const keeper = this.orchestrator.followThrough;
        if (!keeper) return this._sendJson(res, 400, { ok: false, error: 'Follow-ups need the Nimbus app open.' });
        const running = [...(this.orchestrator.activeRuns?.keys?.() ?? [])].at(-1);
        const thread = this.store.getState().threads.find((t) => t.id === running);
        const out = keeper.fromTool({ about: String(body.about || ''), ask: String(body.ask || ''), when: String(body.when || ''), projectId: thread?.projectId ?? '', threadId: thread?.id });
        return this._sendJson(res, out.ok ? 200 : 400, { ok: out.ok, text: out.text, error: out.ok ? undefined : out.text });
      }

      // The bot's google_* tools: Gmail, Drive, Calendar… for any Google account signed in in Nimbus
      if (req.method === 'GET' && p === '/api/google/accounts') {
        if (!this.google) return this._sendJson(res, 400, { ok: false, error: 'Google accounts need the Nimbus app open.' });
        const open = this.orchestrator.googleOpen?.() ?? (() => true);
        const status = this.google.status();
        return this._sendJson(res, 200, { ok: true, ...status, accounts: status.accounts.filter((a) => open(a.email)) });
      }
      if (req.method === 'POST' && p === '/api/google/run') {
        const body = await this._readJson(req);
        if (!this.google) return this._sendJson(res, 400, { ok: false, error: 'Google accounts need the Nimbus app open.' });
        const out = await this.google.run({
          app: String(body.app || ''),
          account: typeof body.account === 'string' ? body.account : undefined,
          args: Array.isArray(body.args) ? body.args.map(String) : [],
          // Only the approval-guarded google_act may change anything
          readOnly: body.mode !== 'act',
          open: this.orchestrator.googleOpen?.({ app: String(body.app || ''), account: typeof body.account === 'string' ? body.account : undefined }),
        });
        return this._sendJson(res, out.ok ? 200 : 400, out.ok ? { ok: true, text: out.text, account: out.account } : { ok: false, error: out.error });
      }

      // The bot's os_vault_* tools. Only words come back: values go straight into the page
      if (req.method === 'POST' && p.startsWith('/api/vault/')) {
        const body = await this._readJson(req);
        const tool = p.slice('/api/vault/'.length);
        const caller = this.orchestrator.vaultCaller?.(tool);
        if (!this.vault || !caller) return this._sendJson(res, 400, { ok: false, text: 'The Vault needs the Nimbus app open.' });
        const site = String(body.site || '');
        const text = (v: unknown) => (typeof v === 'string' && v.trim() ? v : undefined);
        try {
          const out =
            tool === 'list' ? { ok: true, text: this.vault.describe(caller.bot) || 'The Vault has nothing this bot may use.' }
            : tool === 'sign-in' ? await this.vault.signIn(caller, { site, username: text(body.username) })
            : tool === 'new-login' ? await this.vault.newLogin(caller, { site, username: text(body.username) ?? '' })
            : tool === 'card' ? await this.vault.payWith(caller, { site, card: text(body.card) })
            : null;
          return out ? this._sendJson(res, 200, out) : this._sendJson(res, 404, { ok: false, text: 'Not found' });
        } catch (err) {
          return this._sendJson(res, 400, { ok: false, text: (err as Error).message });
        }
      }

      // The bot's os_show_me tool: the bot's cloud points at the screen, in the chat the bot is answering
      if (req.method === 'POST' && p === '/api/show-me') {
        const body = await this._readJson(req);
        if (!this.showMe) return this._sendJson(res, 400, { ok: false, error: 'Pointing at the screen needs the Nimbus app open.' });
        const state = this.store.getState();
        const running = [...(this.orchestrator.activeRuns?.keys?.() ?? [])].at(-1);
        const thread = state.threads.find((t) => t.id === running) ?? null;
        const out = this.showMe(body, { projectId: thread?.projectId || state.activeProjectId, threadId: thread?.id });
        return this._sendJson(res, out.ok ? 200 : 400, { ok: out.ok, text: out.text, error: out.ok ? undefined : out.text });
      }

      if (req.method === 'GET' && p === '/api/bots') {
        return this._sendJson(res, 200, { bots: this.store.getState().projects });
      }

      // Antigravity Bot: connection, signed-in plan, today's plan-token usage
      if (req.method === 'GET' && p === '/api/antigravity/status') {
        return this._sendJson(res, 200, await this.orchestrator.getAntigravityBotStatus());
      }

      if (req.method === 'POST' && p === '/api/antigravity/reset') {
        const body = await this._readJson(req);
        if (!body.threadId) return this._sendJson(res, 400, { ok: false, error: 'threadId is required' });
        await this.orchestrator.resetAntigravityThread(String(body.threadId));
        return this._sendJson(res, 200, { ok: true });
      }

      // Approval rules: what the bot must ask before doing (allow / ask / deny lists)
      if (req.method === 'GET' && p === '/api/antigravity/approval-rules') {
        return this._sendJson(res, 200, await this.orchestrator.getAntigravityApprovalRules());
      }

      // Rules and device permissions are changed only in Nimbus Studio (IPC), never over HTTP: a token
      // in a file is weaker than Studio's own window, and a stolen token must not loosen permissions.

      if (req.method === 'GET' && p === '/api/skills') {
        return this._sendJson(res, 200, { skills: await this.orchestrator.agBot.skills.list() });
      }

      if (req.method === 'GET' && p === '/api/routines') {
        const redacted = this.routines.list().map((r) => {
          if (r.schedule.kind !== 'webhook' || !r.schedule.secret) return r;
          const { secret: _secret, ...rest } = r.schedule;
          return { ...r, schedule: { ...rest, hasSecret: true } };
        });
        return this._sendJson(res, 200, { routines: redacted });
      }

      if (req.method === 'POST' && p === '/api/run') {
        const body = await this._readJson(req);
        if (!body.prompt) return this._sendJson(res, 400, { ok: false, error: 'prompt is required' });
        const result = await this.orchestrator.runPrompt({
          prompt: String(body.prompt),
          projectId: body.botId || body.projectId,
          threadId: body.threadId,
          source: 'gateway',
        });
        return this._sendJson(res, 200, {
          ok: result.ok,
          threadId: result.threadId,
          reply: result.assistantMsg?.content || '',
          qc: result.trace?.qc,
          steps: result.trace?.steps?.length || 0,
          checklist: result.trace?.checklist || [],
          antigravity: result.trace?.antigravity || null,
        });
      }

      const routineRunMatch = p.match(/^\/api\/routines\/([^/]+)\/run$/);
      if (req.method === 'POST' && routineRunMatch) {
        const result = await this.routines.runNow(routineRunMatch[1], 'gateway');
        return this._sendJson(res, 200, {
          ok: result.ok,
          reply: result.assistantMsg?.content || '',
          qc: result.trace?.qc,
        });
      }

      const webhookMatch = p.match(/^\/api\/webhooks\/([^/]+)$/);
      if (req.method === 'POST' && webhookMatch) {
        let routineId: string;
        try {
          routineId = decodeURIComponent(webhookMatch[1]);
        } catch {
          return this._sendJson(res, 400, { ok: false, error: 'Invalid routine id' });
        }
        const { raw, body } = await this._readJsonWithRaw(req);
        const out = await this.routines.triggerWebhook(routineId, {
          rawBody: raw,
          payload: body,
          headers: req.headers,
          trusted: this._hasValidToken(req),
        });
        if (!out.ok) return this._sendJson(res, out.status, { ok: false, error: out.error });
        if ('accepted' in out) return this._sendJson(res, 202, out);
        if (out.skipped) return this._sendJson(res, 202, { ok: true, skipped: true, reason: out.reason });
        return this._sendJson(res, 200, {
          ok: out.result.ok,
          reply: out.result.assistantMsg?.content || '',
          qc: out.result.trace?.qc,
        });
      }

      return this._sendJson(res, 404, { ok: false, error: 'Not found' });
    } catch (err) {
      if (err instanceof GatewayHttpError) return this._sendJson(res, err.status, { ok: false, error: err.message });
      return this._sendJson(res, 500, { ok: false, error: (err as Error | undefined)?.message || String(err) });
    }
  }
}
