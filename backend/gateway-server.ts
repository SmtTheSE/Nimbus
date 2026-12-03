import http from 'node:http';
import crypto from 'node:crypto';
import type { AddressInfo } from 'node:net';
import type { EventEmitter } from 'node:events';
import type { McpApprovalRequest, McpHub, McpHubSnapshot } from './mcp-hub.ts';
import type { RoutineScheduler } from './routines.ts';
import type { NimbusStore } from './store.ts';

/** What a gateway run returns (the orchestrator's run result, as far as the gateway reads it). */
export interface GatewayRunResult {
  ok: boolean;
  threadId?: string;
  assistantMsg?: { content?: string } | null;
  trace?: { qc?: unknown; steps?: unknown[]; checklist?: { id: string; content: string; status: string }[]; antigravity?: unknown } | null;
}

/** The slice of the orchestrator the gateway uses (defined here so the gateway does not depend on its internals). */
export interface GatewayOrchestrator extends EventEmitter {
  getMascotState(): unknown;
  getAntigravityBotStatus(): Promise<unknown>;
  resetAntigravityThread(threadId: string): Promise<unknown>;
  getAntigravityApprovalRules(): Promise<unknown>;
  setAntigravityApprovalRules(rules: any): Promise<unknown>;
  agBot: { skills: { list(): Promise<unknown> } };
  runPrompt(input: { prompt: string; projectId?: string; threadId?: string; source: string }): Promise<GatewayRunResult>;
}

export interface GatewayServerOptions {
  store: NimbusStore;
  mcpHub: McpHub;
  orchestrator: GatewayOrchestrator;
  routines: RoutineScheduler;
  preferredPort?: number;
}

export interface GatewayInfo {
  running: boolean;
  host: '127.0.0.1';
  port: number | null;
  baseUrl: string | null;
  sseClients: number;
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
 * Binds strictly to 127.0.0.1 so only local clients (Studio, Floating Mascot, Apple Shortcuts,
 * Raycast, terminal curl, or Antigravity) can call it.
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
  token: string;

  constructor({ store, mcpHub, orchestrator, routines, preferredPort = 47821 }: GatewayServerOptions) {
    this.store = store;
    this.mcpHub = mcpHub;
    this.orchestrator = orchestrator;
    this.routines = routines;
    this.preferredPort = preferredPort;
    this.port = null;
    this.server = null;
    this.sseClients = new Set<http.ServerResponse>();
    this.token = crypto.randomBytes(12).toString('hex');
  }

  getInfo(): GatewayInfo {
    return {
      running: Boolean(this.server && this.port),
      host: '127.0.0.1',
      port: this.port,
      baseUrl: this.port ? `http://127.0.0.1:${this.port}` : null,
      sseClients: this.sseClients.size,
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

    return this.getInfo();
  }

  async stop(): Promise<void> {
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

  async _readJson(req: http.IncomingMessage): Promise<GatewayRequestBody> {
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(chunk);
    const raw = Buffer.concat(chunks).toString('utf8').trim();
    return raw ? (JSON.parse(raw) as GatewayRequestBody) : {};
  }

  _sendJson(res: http.ServerResponse, status: number, data: unknown): void {
    res.writeHead(status, {
      'Content-Type': 'application/json',
      'Access-Control-Allow-Origin': 'http://127.0.0.1',
    });
    res.end(JSON.stringify(data, null, 2));
  }

  async _handle(req: http.IncomingMessage, res: http.ServerResponse): Promise<void> {
    const url = new URL(req.url || '/', `http://127.0.0.1:${this.port || this.preferredPort}`);
    const p = url.pathname;

    try {
      if (req.method === 'GET' && p === '/api/health') {
        const snap = this.mcpHub.getSnapshot();
        return this._sendJson(res, 200, {
          ok: true,
          service: 'nimbus-gateway',
          platform: process.platform,
          gateway: this.getInfo(),
          bots: this.store.getState().projects.length,
          routines: this.routines.list().length,
          mcpTools: snap.totalTools,
          mascot: this.orchestrator.getMascotState(),
        });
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

      if (req.method === 'PUT' && p === '/api/antigravity/approval-rules') {
        return this._sendJson(res, 200, await this.orchestrator.setAntigravityApprovalRules(await this._readJson(req)));
      }

      if (req.method === 'GET' && p === '/api/skills') {
        return this._sendJson(res, 200, { skills: await this.orchestrator.agBot.skills.list() });
      }

      if (req.method === 'GET' && p === '/api/routines') {
        return this._sendJson(res, 200, { routines: this.routines.list() });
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

      return this._sendJson(res, 404, { ok: false, error: 'Not found' });
    } catch (err) {
      return this._sendJson(res, 500, { ok: false, error: (err as Error | undefined)?.message || String(err) });
    }
  }
}
