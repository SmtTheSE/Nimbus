/**
 * Pure Web-API relay room state machine shared between the Cloudflare Durable Object (VoiceRelay)
 * and the local Node dev server (share-service/dev-server.mjs).
 *
 * Security invariants:
 * - Only the SHA-256 hash of the computer's relay secret is stored.
 * - At most one authenticated computer socket and one admitted phone socket are active at a time.
 * - Every forwarded JSON frame is capped at MAX_RELAY_FRAME_BYTES (16 KB).
 * - Phones connecting when no computer is online are closed immediately (4404).
 * - Unadmitted phones may only send a single `join` frame containing Telegram initData.
 */

export const MAX_RELAY_FRAME_BYTES = 16 * 1024;
export const RELAY_ID_RE = /^[a-f0-9]{16,64}$/;
export const SHA256_HEX_RE = /^[a-f0-9]{64}$/;
export const DEFAULT_IDLE_MS = 15 * 60 * 1000;
export const AUTH_HANDSHAKE_MS = 5 * 1000;

export async function sha256Hex(text) {
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(String(text)));
  return [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export function sameHex(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || !a || !b) return false;
  let diff = a.length ^ b.length;
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    diff |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
  }
  return diff === 0;
}

function byteLength(data) {
  if (typeof data === 'string') return new TextEncoder().encode(data).length;
  if (data instanceof ArrayBuffer) return data.byteLength;
  if (ArrayBuffer.isView(data)) return data.byteLength;
  return MAX_RELAY_FRAME_BYTES + 1;
}

function safeSend(ws, obj) {
  try {
    ws.send(JSON.stringify(obj));
    return true;
  } catch {
    return false;
  }
}

function safeClose(ws, code, reason) {
  try {
    ws.close(code, reason);
  } catch {
    /* already closed */
  }
}

/**
 * Coordinates one computer socket and pending/admitted phone sockets for a single relay id.
 * Works with Cloudflare WebSocket objects AND our tiny RFC 6455 Node socket wrapper.
 */
export class RelayRoom {
  constructor(opts = {}) {
    this.secretHash = opts.secretHash || null;
    this.idleTimeoutMs = opts.idleTimeoutMs ?? DEFAULT_IDLE_MS;
    this.authTimeoutMs = opts.authTimeoutMs ?? AUTH_HANDSHAKE_MS;
    this.computer = null;
    this.computerAuthed = false;
    this.computerAuthTimer = null;
    this.computerIdleTimer = null;
    this.admittedPhone = null; // { id, ws, idleTimer }
    this.pendingPhones = new Map(); // id -> { id, ws, idleTimer }
    this.nextPhoneSeq = 1;
  }

  /** Stores a relay secret hash once; refuses overwrites with a different hash. */
  register(secretHash) {
    if (!SHA256_HEX_RE.test(String(secretHash || ''))) {
      return { ok: false, status: 400, error: 'Invalid relay secret hash.' };
    }
    if (this.secretHash && !sameHex(this.secretHash, secretHash)) {
      return { ok: false, status: 409, error: 'Relay id is already registered.' };
    }
    this.secretHash = secretHash;
    return { ok: true, status: 201 };
  }

  /** Checks a plaintext secret against the stored hash. */
  async verifySecret(secret) {
    if (!this.secretHash || typeof secret !== 'string' || secret.length < 16) return false;
    const h = await sha256Hex(secret);
    return sameHex(h, this.secretHash);
  }

  /** Attaches the computer WebSocket (either already authed by upgrade header or awaiting first-frame auth). */
  attachComputer(ws, preAuthed = false) {
    if (this.computer && this.computer !== ws) {
      this.clearComputerTimers();
      safeClose(this.computer, 4009, 'Replaced by newer computer connection');
      this.closeAllPhones(4404, 'Computer reconnecting');
    }
    this.computer = ws;
    this.computerAuthed = Boolean(preAuthed);
    this.resetComputerIdle();

    if (this.computerAuthed) {
      safeSend(ws, { type: 'auth_ok' });
    } else {
      clearTimeout(this.computerAuthTimer);
      this.computerAuthTimer = setTimeout(() => {
        if (this.computer === ws && !this.computerAuthed) {
          safeClose(ws, 4003, 'Authentication timeout');
          this.onComputerClose(ws);
        }
      }, this.authTimeoutMs);
      this.computerAuthTimer.unref?.();
    }
  }

  /** Attaches a phone WebSocket; immediately closes it if no authenticated computer is online. */
  attachPhone(ws) {
    if (!this.computer || !this.computerAuthed) {
      safeClose(ws, 4404, 'Computer is offline');
      return null;
    }
    if (this.pendingPhones.size >= 4) {
      safeClose(ws, 4429, 'Too many pending phone connections');
      return null;
    }
    const id = `p${this.nextPhoneSeq++}`;
    const entry = { id, ws, idleTimer: null };
    this.pendingPhones.set(id, entry);
    this.resetPhoneIdle(entry, Math.min(this.idleTimeoutMs, 60_000));
    return id;
  }

  async onComputerMessage(ws, raw) {
    if (this.computer !== ws) return;
    this.resetComputerIdle();

    if (byteLength(raw) > MAX_RELAY_FRAME_BYTES) {
      safeSend(ws, { type: 'error', code: 'frame_too_large', message: 'Frame exceeds 16 KB limit.' });
      return;
    }
    const text = typeof raw === 'string' ? raw : new TextDecoder().decode(raw);
    let msg;
    try {
      msg = JSON.parse(text);
    } catch {
      return;
    }
    if (!msg || typeof msg !== 'object' || Array.isArray(msg)) return;

    // First-frame auth when upgrade didn't carry an Authorization header
    if (!this.computerAuthed) {
      if (msg.type !== 'auth' || typeof msg.secret !== 'string') {
        safeClose(ws, 4003, 'Authentication required');
        this.onComputerClose(ws);
        return;
      }
      const ok = await this.verifySecret(msg.secret);
      if (!ok) {
        safeClose(ws, 4003, 'Invalid relay secret');
        this.onComputerClose(ws);
        return;
      }
      clearTimeout(this.computerAuthTimer);
      this.computerAuthTimer = null;
      this.computerAuthed = true;
      safeSend(ws, { type: 'auth_ok' });
      return;
    }

    if (msg.type === 'ping') {
      safeSend(ws, { type: 'pong' });
      return;
    }

    if (msg.type === 'admit' && typeof msg.phoneId === 'string') {
      const target = this.pendingPhones.get(msg.phoneId);
      if (!target) return;
      this.pendingPhones.delete(msg.phoneId);
      // Close any previously admitted phone and any other pending phones: only the admitted phone stays.
      if (this.admittedPhone && this.admittedPhone.ws !== target.ws) {
        clearTimeout(this.admittedPhone.idleTimer);
        safeClose(this.admittedPhone.ws, 4009, 'Replaced by another voice session');
      }
      for (const [otherId, other] of this.pendingPhones) {
        clearTimeout(other.idleTimer);
        safeClose(other.ws, 4009, 'Another phone was admitted');
        this.pendingPhones.delete(otherId);
      }
      this.admittedPhone = target;
      this.resetPhoneIdle(target, this.idleTimeoutMs);
      safeSend(target.ws, { type: 'admitted', ...(msg.payload && typeof msg.payload === 'object' ? msg.payload : {}) });
      return;
    }

    if (msg.type === 'refuse' && typeof msg.phoneId === 'string') {
      const target = this.pendingPhones.get(msg.phoneId);
      if (!target) return;
      this.pendingPhones.delete(msg.phoneId);
      clearTimeout(target.idleTimer);
      safeSend(target.ws, { type: 'refused', reason: typeof msg.reason === 'string' ? msg.reason : 'Not authorized.' });
      safeClose(target.ws, 4003, 'Refused');
      return;
    }

    // Forward all other computer messages to the single admitted phone
    if (this.admittedPhone) {
      safeSend(this.admittedPhone.ws, msg);
    }
  }

  onPhoneMessage(ws, raw) {
    const isAdmitted = this.admittedPhone?.ws === ws;
    let entry = isAdmitted ? this.admittedPhone : null;
    if (!entry) {
      for (const p of this.pendingPhones.values()) {
        if (p.ws === ws) {
          entry = p;
          break;
        }
      }
    }
    if (!entry) return;
    this.resetPhoneIdle(entry, isAdmitted ? this.idleTimeoutMs : Math.min(this.idleTimeoutMs, 60_000));

    if (byteLength(raw) > MAX_RELAY_FRAME_BYTES) {
      safeSend(ws, { type: 'error', code: 'frame_too_large', message: 'Frame exceeds 16 KB limit.' });
      return;
    }
    const text = typeof raw === 'string' ? raw : new TextDecoder().decode(raw);
    let msg;
    try {
      msg = JSON.parse(text);
    } catch {
      return;
    }
    if (!msg || typeof msg !== 'object' || Array.isArray(msg)) return;

    if (msg.type === 'ping') {
      safeSend(ws, { type: 'pong' });
      return;
    }

    if (!this.computer || !this.computerAuthed) {
      safeClose(ws, 4404, 'Computer is offline');
      return;
    }

    if (!isAdmitted) {
      // Unadmitted phone may ONLY send its Telegram initData join request.
      if (msg.type !== 'join' || typeof msg.initData !== 'string') {
        safeClose(ws, 4003, 'Join required');
        this.onPhoneClose(ws);
        return;
      }
      safeSend(this.computer, { type: 'phone_join', phoneId: entry.id, initData: msg.initData });
      return;
    }

    // Admitted phone: forward small JSON frames to computer
    safeSend(this.computer, { ...msg, phoneId: entry.id });
  }

  onComputerClose(ws) {
    if (this.computer !== ws) return;
    this.clearComputerTimers();
    this.computer = null;
    this.computerAuthed = false;
    this.closeAllPhones(4404, 'Computer disconnected');
  }

  onPhoneClose(ws) {
    if (this.admittedPhone?.ws === ws) {
      clearTimeout(this.admittedPhone.idleTimer);
      const id = this.admittedPhone.id;
      this.admittedPhone = null;
      if (this.computer && this.computerAuthed) {
        safeSend(this.computer, { type: 'phone_left', phoneId: id });
      }
      return;
    }
    for (const [id, entry] of this.pendingPhones) {
      if (entry.ws === ws) {
        clearTimeout(entry.idleTimer);
        this.pendingPhones.delete(id);
        return;
      }
    }
  }

  closeAllPhones(code, reason) {
    if (this.admittedPhone) {
      clearTimeout(this.admittedPhone.idleTimer);
      safeClose(this.admittedPhone.ws, code, reason);
      this.admittedPhone = null;
    }
    for (const entry of this.pendingPhones.values()) {
      clearTimeout(entry.idleTimer);
      safeClose(entry.ws, code, reason);
    }
    this.pendingPhones.clear();
  }

  clearComputerTimers() {
    clearTimeout(this.computerAuthTimer);
    clearTimeout(this.computerIdleTimer);
    this.computerAuthTimer = null;
    this.computerIdleTimer = null;
  }

  resetComputerIdle() {
    clearTimeout(this.computerIdleTimer);
    if (!this.idleTimeoutMs || !Number.isFinite(this.idleTimeoutMs)) return;
    const target = this.computer;
    this.computerIdleTimer = setTimeout(() => {
      if (this.computer === target) {
        safeClose(target, 4008, 'Idle timeout');
        this.onComputerClose(target);
      }
    }, this.idleTimeoutMs);
    this.computerIdleTimer.unref?.();
  }

  resetPhoneIdle(entry, ms) {
    clearTimeout(entry.idleTimer);
    if (!ms || !Number.isFinite(ms)) return;
    entry.idleTimer = setTimeout(() => {
      safeClose(entry.ws, 4008, 'Idle timeout');
      this.onPhoneClose(entry.ws);
    }, ms);
    entry.idleTimer.unref?.();
  }
}
