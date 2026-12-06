import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import type { AddressInfo } from 'node:net';
import { FailureLimiter, RemoteInputError, parseRemoteRequest, sameSecret } from '../../shared/remote.ts';
import type { RemoteCore, RemoteSession } from './core.ts';
import type { RemoteConfigFile } from './config.ts';
import { PHONE_CSP, PHONE_PAGE } from './phone-page.ts';
import { describeSchedule } from '../../shared/schedule.ts';

/**
 * Wi-Fi remote: while it is on, a small page for your phone is served on this computer's local
 * network address. The QR code carries a 256-bit key in its #fragment; every API call must send it.
 * Off by default, and the port closes as soon as it is turned off.
 */

export interface WifiStatus {
  on: boolean;
  /** The address to open on the phone, key included. Only for Nimbus's own window. */
  url: string | null;
  address: string | null;
  error: string | null;
}

const PREFERRED_PORT = 47830;
const MAX_BODY = 16 * 1024;

export class WifiRemote {
  private server: http.Server | null = null;
  private port: number | null = null;
  private error: string | null = null;
  private limiter = new FailureLimiter(10, 60_000);

  private core: RemoteCore;
  private config: RemoteConfigFile;
  private host: () => string | null;
  private preferredPort: number;

  /** `preferredPort` 0 picks a free port (tests: no two servers, or pooled connections, share one). */
  constructor(core: RemoteCore, config: RemoteConfigFile, host: () => string | null = lanAddress, preferredPort = PREFERRED_PORT) {
    this.core = core;
    this.config = config;
    this.host = host;
    this.preferredPort = preferredPort;
  }

  status(): WifiStatus {
    const w = this.config.read().wifi;
    const ip = this.host();
    const on = Boolean(w?.on && this.server);
    const address = on && ip && this.port ? `http://${ip}:${this.port}/` : null;
    return { on, url: address && w ? `${address}#k=${w.key}` : null, address, error: this.error };
  }

  async setOn(on: boolean): Promise<WifiStatus> {
    this.config.update((c) => ({ ...c, wifi: { key: c.wifi?.key || newKey(), port: c.wifi?.port, session: c.wifi?.session, on } }));
    if (on) await this.start();
    else await this.stop();
    return this.status();
  }

  /** A new key: the old QR code and any phone using it stop working at once. */
  rotate(): WifiStatus {
    this.config.update((c) => ({ ...c, wifi: { ...(c.wifi || { on: false }), key: newKey() } }));
    return this.status();
  }

  async start(): Promise<void> {
    const w = this.config.read().wifi;
    if (!w?.on || this.server) return;
    if (!this.host()) {
      this.error = 'This computer is not on a Wi-Fi or local network.';
      return;
    }
    const server = http.createServer((req, res) => void this.onRequest(req, res));
    server.requestTimeout = 30_000;
    const listen = (port: number) =>
      new Promise<number>((resolve, reject) => {
        server.once('error', reject);
        server.listen(port, '0.0.0.0', () => {
          server.off('error', reject);
          resolve((server.address() as AddressInfo).port);
        });
      });
    try {
      this.port = await listen(w.port || this.preferredPort).catch(() => listen(0));
      this.server = server;
      this.error = null;
      if (this.port !== w.port) this.config.update((c) => ({ ...c, wifi: { ...c.wifi!, port: this.port! } }));
    } catch (err) {
      this.error = `Could not open the phone page: ${(err as Error).message}`;
    }
  }

  async stop(): Promise<void> {
    const s = this.server;
    this.server = null;
    this.port = null;
    if (!s) return;
    s.closeAllConnections?.();
    await new Promise<void>((r) => s.close(() => r()));
  }

  /** Exposed for tests. */
  get listeningPort() {
    return this.port;
  }

  private async onRequest(req: http.IncomingMessage, res: http.ServerResponse) {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('X-Frame-Options', 'DENY');
    const url = new URL(req.url || '/', 'http://x');
    try {
      if (req.method === 'GET' && url.pathname === '/') {
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Content-Security-Policy': PHONE_CSP });
        return res.end(PHONE_PAGE);
      }
      if (!url.pathname.startsWith('/api/')) return send(res, 404, { error: 'Not found' });

      const who = req.socket.remoteAddress || '?';
      if (this.limiter.blocked(who)) return send(res, 429, { error: 'Too many tries. Wait a minute.' });
      const key = this.config.read().wifi?.key || '';
      const auth = /^Bearer ([0-9a-f]{64})$/.exec(req.headers.authorization || '');
      if (!auth || !sameSecret(auth[1], key)) {
        this.limiter.fail(who);
        return send(res, 401, { error: 'Scan the QR code in Nimbus again.' });
      }
      // A page on another site can't post here: it would need the key, and JSON with a custom header
      const origin = req.headers.origin;
      if (origin && origin !== `http://${req.headers.host}`) return send(res, 403, { error: 'Wrong origin' });

      const session: RemoteSession = { ...(this.config.read().wifi?.session || {}) };
      if (req.method === 'GET' && url.pathname === '/api/state') return send(res, 200, this.snapshot(session));
      if (req.method === 'GET' && url.pathname === '/api/faces') return send(res, 200, this.core.faces());
      if (req.method === 'GET' && url.pathname === '/api/screen') {
        const shot = await this.core.handle({ kind: 'screen' }, session, 'wifi');
        const file = shot.files?.[0];
        if (!file) return send(res, 409, { error: shot.text });
        res.writeHead(200, { 'Content-Type': 'image/jpeg' });
        return res.end(fs.readFileSync(file.path));
      }
      if (req.method === 'POST' && url.pathname === '/api/do') {
        if (!String(req.headers['content-type'] || '').startsWith('application/json')) return send(res, 415, { error: 'Send JSON' });
        const action = parseRemoteRequest(await readJson(req));
        const answer = await this.core.handle(action, session, 'wifi');
        this.saveSession(session);
        answer.started?.then(() => this.saveThread(session)).catch(() => {});
        return send(res, 200, { text: answer.text, started: Boolean(answer.started), state: this.snapshot(session) });
      }
      return send(res, 404, { error: 'Not found' });
    } catch (err) {
      if (err instanceof RemoteInputError) return send(res, 400, { error: err.message });
      return send(res, 500, { error: 'Something went wrong in Nimbus.' });
    }
  }

  /** A reply that lands later keeps its chat, unless the phone switched bot meanwhile. */
  private saveThread(session: RemoteSession) {
    this.config.update((c) => (c.wifi && c.wifi.session?.botId === session.botId ? { ...c, wifi: { ...c.wifi, session: { botId: session.botId, threadId: session.threadId, fresh: session.fresh } } } : c));
  }

  private saveSession(session: RemoteSession) {
    this.config.update((c) => (c.wifi ? { ...c, wifi: { ...c.wifi, session: { botId: session.botId, threadId: session.threadId, fresh: session.fresh } } } : c));
  }

  /** What the phone page shows: the bots, the current chat (last 30 messages), and anything waiting for OK. */
  snapshot(session: RemoteSession) {
    const bot = this.core.currentBot(session);
    const thread = this.core.thread(session);
    const held = this.core.heldStep(thread?.id);
    const tool = held ? null : this.core.pendingTools()[0];
    return {
      bots: this.core.bots(),
      faces: this.core.faces().version,
      bot,
      running: this.core.running(session),
      progress: this.core.progressFor(thread?.id),
      now: this.core.nowFor(thread?.id),
      tasks: this.core.tasks().map((t) => ({ name: t.name, when: describeSchedule(t.schedule), on: t.enabled && !t.pausedReason })),
      ask: held ? `${bot?.name || 'The bot'} wants your OK:\n${held}` : tool ? `${tool.agentName || 'A bot'} wants to use ${tool.toolName}.` : null,
      // An alarm that went off in the last 2 minutes: the page rings it once
      alarm: this.core.lastAlarm && Date.now() - this.core.lastAlarm.at < 120_000 ? { id: this.core.lastAlarm.id, text: this.core.lastAlarm.text } : null,
      messages: (thread?.messages || []).slice(-30).map((m) => ({ role: m.role === 'user' ? 'user' : 'assistant', content: m.content.slice(0, 8000) })),
    };
  }
}

function newKey() {
  return crypto.randomBytes(32).toString('hex');
}

function send(res: http.ServerResponse, status: number, body: unknown) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(body));
}

function readJson(req: http.IncomingMessage): Promise<unknown> {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks: Buffer[] = [];
    req.on('data', (c: Buffer) => {
      size += c.length;
      if (size > MAX_BODY) {
        reject(new RemoteInputError('That message is too long.'));
        req.destroy();
      } else chunks.push(c);
    });
    req.on('end', () => {
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
      } catch {
        reject(new RemoteInputError('Send JSON.'));
      }
    });
    req.on('error', reject);
  });
}

/** This computer's address on the local network (Wi-Fi first), or null. */
export function lanAddress(): string | null {
  const nets = os.networkInterfaces();
  const order = (name: string) => (/^(en0|wlan|wi-?fi|wlp)/i.test(name) ? 0 : /^(en|eth|Ethernet)/i.test(name) ? 1 : 2);
  const found: { name: string; address: string }[] = [];
  for (const [name, list] of Object.entries(nets)) {
    for (const n of list || []) {
      if (n.family !== 'IPv4' || n.internal) continue;
      if (/^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(n.address)) found.push({ name, address: n.address });
    }
  }
  found.sort((a, b) => order(a.name) - order(b.name));
  return found[0]?.address || null;
}
