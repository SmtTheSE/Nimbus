// Runs the share Worker + Voice Relay Durable Object on this computer, with SQLite standing in
// for Cloudflare D1 and a small RFC 6455 WebSocket handler standing in for Cloudflare WebSockets.
// For trying locally:  node share-service/dev-server.mjs   (then NIMBUS_SHARE_URL=http://127.0.0.1:8787)
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { handle } from './src/worker.mjs';
import { MAX_RELAY_FRAME_BYTES, RELAY_ID_RE, RelayRoom } from './src/relay-room.mjs';

const WS_GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';

/** Tiny RFC 6455 WebSocket server wrapper over a raw Node TCP socket (zero external dependencies). */
class NodeWsSocket {
  constructor(socket, onMessage, onClose) {
    this.socket = socket;
    this.onMessage = onMessage;
    this.onClose = onClose;
    this.closed = false;
    this.buf = Buffer.alloc(0);
    this.fragments = [];

    socket.on('data', (chunk) => this.onData(chunk));
    socket.on('close', () => this.finish());
    socket.on('error', () => this.finish());
  }

  send(text) {
    if (this.closed || this.socket.destroyed) return;
    this.writeFrame(0x1, Buffer.from(String(text), 'utf8'));
  }

  close(code = 1000, reason = '') {
    if (this.closed) return;
    this.closed = true;
    const reasonBuf = Buffer.from(String(reason || ''), 'utf8').subarray(0, 120);
    const payload = Buffer.alloc(2 + reasonBuf.length);
    payload.writeUInt16BE(code, 0);
    reasonBuf.copy(payload, 2);
    this.writeFrame(0x8, payload);
    try {
      this.socket.end();
    } catch {
      /* ignore */
    }
    this.onClose?.();
  }

  writeFrame(opcode, payload) {
    if (this.socket.destroyed) return;
    const len = payload.length;
    let header;
    if (len < 126) {
      header = Buffer.from([0x80 | opcode, len]);
    } else if (len < 65536) {
      header = Buffer.alloc(4);
      header[0] = 0x80 | opcode;
      header[1] = 126;
      header.writeUInt16BE(len, 2);
    } else {
      header = Buffer.alloc(10);
      header[0] = 0x80 | opcode;
      header[1] = 127;
      header.writeBigUInt64BE(BigInt(len), 2);
    }
    try {
      this.socket.write(Buffer.concat([header, payload]));
    } catch {
      this.finish();
    }
  }

  onData(chunk) {
    if (this.closed) return;
    // Cap buffered unread data so an abusive client cannot exhaust memory
    if (this.buf.length + chunk.length > MAX_RELAY_FRAME_BYTES * 8) {
      this.close(1009, 'Frame too large');
      return;
    }
    this.buf = Buffer.concat([this.buf, chunk]);
    while (this.buf.length >= 2) {
      const b0 = this.buf[0];
      const b1 = this.buf[1];
      const fin = (b0 & 0x80) !== 0;
      const opcode = b0 & 0x0f;
      const masked = (b1 & 0x80) !== 0;
      let len = b1 & 0x7f;
      let offset = 2;
      if (len === 126) {
        if (this.buf.length < 4) return;
        len = this.buf.readUInt16BE(2);
        offset = 4;
      } else if (len === 127) {
        if (this.buf.length < 10) return;
        const big = this.buf.readBigUInt64BE(2);
        if (big > BigInt(MAX_RELAY_FRAME_BYTES * 4)) {
          this.close(1009, 'Frame too large');
          return;
        }
        len = Number(big);
        offset = 10;
      }
      const need = offset + (masked ? 4 : 0) + len;
      if (this.buf.length < need) return;
      let maskKey = null;
      if (masked) {
        maskKey = this.buf.subarray(offset, offset + 4);
        offset += 4;
      }
      const payload = Buffer.from(this.buf.subarray(offset, offset + len));
      this.buf = this.buf.subarray(offset + len);
      if (maskKey) {
        for (let i = 0; i < payload.length; i++) payload[i] ^= maskKey[i & 3];
      }

      if (opcode === 0x8) {
        this.finish();
        try {
          this.socket.end();
        } catch {
          /* ignore */
        }
        return;
      }
      if (opcode === 0x9) {
        this.writeFrame(0xa, payload);
        continue;
      }
      if (opcode === 0xa) continue;

      if (opcode === 0x1 || opcode === 0x2 || opcode === 0x0) {
        this.fragments.push(payload);
        if (fin) {
          const full = Buffer.concat(this.fragments);
          this.fragments = [];
          void this.onMessage?.(full.toString('utf8'));
        }
      }
    }
  }

  finish() {
    if (this.closed) return;
    this.closed = true;
    this.onClose?.();
  }
}

function rejectUpgrade(socket, status, message) {
  const body = JSON.stringify({ ok: false, error: message });
  socket.write(
    `HTTP/1.1 ${status} Error\r\nContent-Type: application/json\r\nContent-Length: ${Buffer.byteLength(body)}\r\nConnection: close\r\n\r\n${body}`,
  );
  socket.destroy();
}

function acceptUpgrade(req, socket) {
  const key = req.headers['sec-websocket-key'];
  if (!key || typeof key !== 'string') return false;
  const accept = crypto.createHash('sha1').update(`${key}${WS_GUID}`).digest('base64');
  socket.write(
    `HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`,
  );
  return true;
}

/**
 * Starts the local share + voice relay dev server. Used by CLI and by tests/voice-relay.test.mjs.
 */
export async function startDevServer(opts = {}) {
  const port = opts.port ?? Number(process.env.PORT || 8787);
  const file = opts.dbFile ?? (process.env.SHARE_DB || path.join(import.meta.dirname, '.dev-share.sqlite'));
  const db = new DatabaseSync(file);
  db.exec(fs.readFileSync(path.join(import.meta.dirname, 'schema.sql'), 'utf8'));
  const DB = {
    prepare(sql) {
      let args = [];
      const stmt = {
        bind: (...a) => ((args = a), stmt),
        first: async () => db.prepare(sql).get(...args) ?? null,
        run: async () => db.prepare(sql).run(...args),
      };
      return stmt;
    },
  };

  const rooms = new Map();
  const getRoom = (id) => {
    let r = rooms.get(id);
    if (!r) {
      r = new RelayRoom({
        idleTimeoutMs: opts.idleTimeoutMs,
        authTimeoutMs: opts.authTimeoutMs,
      });
      rooms.set(id, r);
    }
    return r;
  };

  const RELAY = {
    idFromName: (id) => id,
    get: (id) => ({
      async fetch(req) {
        const u = new URL(req.url);
        if (req.method === 'POST' && u.pathname === '/register') {
          const body = await req.json().catch(() => ({}));
          const res = getRoom(id).register(body?.secretHash);
          return new Response(JSON.stringify(res.ok ? { ok: true } : { ok: false, error: res.error }), {
            status: res.status,
            headers: { 'Content-Type': 'application/json; charset=utf-8' },
          });
        }
        return new Response(JSON.stringify({ ok: false, error: 'WebSocket upgrade required.' }), {
          status: 426,
          headers: { 'Content-Type': 'application/json; charset=utf-8' },
        });
      },
    }),
  };

  const env = { DB, RELAY, ...(opts.env || {}) };
  let listenPort = port;

  const server = http.createServer(async (req, res) => {
    const chunks = [];
    for await (const c of req) chunks.push(c);
    const body = chunks.length ? Buffer.concat(chunks) : undefined;
    const request = new Request(`http://127.0.0.1:${listenPort}${req.url}`, {
      method: req.method,
      headers: { ...req.headers, 'CF-Connecting-IP': String(req.headers['cf-connecting-ip'] || req.socket.remoteAddress || '') },
      body: req.method === 'GET' || req.method === 'HEAD' ? undefined : body,
    });
    const response = await handle(request, env);
    res.writeHead(response.status, Object.fromEntries(response.headers));
    res.end(Buffer.from(await response.arrayBuffer()));
  });

  server.on('upgrade', async (req, socket) => {
    const u = new URL(req.url || '/', `http://127.0.0.1:${listenPort}`);
    const parts = u.pathname.split('/').filter(Boolean);
    if (parts[0] !== 'relay' || parts.length !== 3 || !RELAY_ID_RE.test(parts[1]) || (parts[2] !== 'computer' && parts[2] !== 'phone')) {
      return rejectUpgrade(socket, 404, 'Not found.');
    }
    const relayId = parts[1];
    const role = parts[2];
    const room = getRoom(relayId);

    if (role === 'computer') {
      if (!room.secretHash) return rejectUpgrade(socket, 404, 'Relay id is not registered.');
      const authHeader = String(req.headers.authorization || '');
      let preAuthed = false;
      if (authHeader) {
        const m = /^Bearer\s+([A-Za-z0-9_-]{16,200})$/.exec(authHeader);
        if (!m || !(await room.verifySecret(m[1]))) {
          return rejectUpgrade(socket, 403, 'Invalid relay secret.');
        }
        preAuthed = true;
      }
      if (!acceptUpgrade(req, socket)) return rejectUpgrade(socket, 400, 'Missing WebSocket key.');
      const ws = new NodeWsSocket(
        socket,
        (msg) => void room.onComputerMessage(ws, msg),
        () => room.onComputerClose(ws),
      );
      room.attachComputer(ws, preAuthed);
      return;
    }

    if (!acceptUpgrade(req, socket)) return rejectUpgrade(socket, 400, 'Missing WebSocket key.');
    const ws = new NodeWsSocket(
      socket,
      (msg) => room.onPhoneMessage(ws, msg),
      () => room.onPhoneClose(ws),
    );
    room.attachPhone(ws);
  });

  await new Promise((resolve) => server.listen(port, '127.0.0.1', resolve));
  listenPort = server.address().port;

  return {
    port: listenPort,
    url: `http://127.0.0.1:${listenPort}`,
    wsUrl: `ws://127.0.0.1:${listenPort}`,
    rooms,
    async close() {
      for (const room of rooms.values()) {
        room.clearComputerTimers();
        room.closeAllPhones(1001, 'Server shutting down');
        if (room.computer) {
          try {
            room.computer.close(1001, 'Server shutting down');
          } catch {
            /* ignore */
          }
        }
      }
      await new Promise((resolve) => server.close(resolve));
      db.close();
    },
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  startDevServer().then((srv) => {
    console.log(`Nimbus share & voice relay service (dev) on ${srv.url}`);
  });
}
