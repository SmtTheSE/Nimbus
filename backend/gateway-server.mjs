import http from 'node:http';
import crypto from 'node:crypto';

/**
 * Local Gateway Server (HTTP Control Plane + SSE Event Stream).
 * Binds strictly to 127.0.0.1 so only local clients (Studio, Floating Mascot, Apple Shortcuts,
 * Raycast, terminal curl, or Antigravity) can call it.
 */
export class NimbusGatewayServer {
  constructor({ store, mcpHub, orchestrator, routines, preferredPort = 47821 }) {
    this.store = store;
    this.mcpHub = mcpHub;
    this.orchestrator = orchestrator;
    this.routines = routines;
    this.preferredPort = preferredPort;
    this.port = null;
    this.server = null;
    this.sseClients = new Set();
    this.token = crypto.randomBytes(12).toString('hex');
  }

  getInfo() {
    return {
      running: Boolean(this.server && this.port),
      host: '127.0.0.1',
      port: this.port,
      baseUrl: this.port ? `http://127.0.0.1:${this.port}` : null,
      sseClients: this.sseClients.size,
    };
  }

  _broadcastSse(event, data) {
    const payload = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
    for (const res of this.sseClients) {
      try {
        res.write(payload);
      } catch {
        this.sseClients.delete(res);
      }
    }
  }

  async start() {
    if (this.server) return this.getInfo();

    this.orchestrator.on('orchestrator:event', (ev) => this._broadcastSse('orchestrator', ev));
    this.orchestrator.on('mascot:state', (ms) => this._broadcastSse('mascot', ms));
    this.orchestrator.on('bot:notify', (n) => this._broadcastSse('notify', n));
    this.orchestrator.on('antigravity:usage', (u) => this._broadcastSse('usage', u));
    this.mcpHub.on('status', (snap) => this._broadcastSse('mcp', { totalTools: snap.totalTools, servers: snap.servers.length }));
    this.mcpHub.on('approval:request', (req) => this._broadcastSse('approval', req));

    this.server = http.createServer((req, res) => this._handle(req, res));

    await new Promise((resolve, reject) => {
      this.server.once('error', (err) => {
        if (err.code === 'EADDRINUSE') {
          // Fallback to any available ephemeral localhost port
          this.server.listen(0, '127.0.0.1', () => {
            this.port = this.server.address().port;
            resolve();
          });
        } else {
          reject(err);
        }
      });
      this.server.listen(this.preferredPort, '127.0.0.1', () => {
        this.port = this.server.address().port;
        resolve();
      });
    });

    return this.getInfo();
  }

  async stop() {
    for (const res of this.sseClients) {
      try {
        res.end();
      } catch {
        // ignore
      }
    }
    this.sseClients.clear();
    if (this.server) {
      await new Promise((r) => this.server.close(r));
      this.server = null;
      this.port = null;
    }
  }

  async _readJson(req) {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const raw = Buffer.concat(chunks).toString('utf8').trim();
    return raw ? JSON.parse(raw) : {};
  }

  _sendJson(res, status, data) {
    res.writeHead(status, {
      'Content-Type': 'application/json',
      'Access-Control-Allow-Origin': 'http://127.0.0.1',
    });
    res.end(JSON.stringify(data, null, 2));
  }

  async _handle(req, res) {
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
      return this._sendJson(res, 500, { ok: false, error: err?.message || String(err) });
    }
  }
}
