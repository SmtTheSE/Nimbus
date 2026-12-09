/**
 * Nimbus share service: turns a report page into a link anyone can open.
 *
 *   POST   /api/pages          Authorization: Bearer <install key>   { title, html }  -> { slug, url, deleteToken }
 *   PUT    /api/pages/<slug>   Authorization: Bearer <delete token>   { title, html, expectedDigest? }
 *   DELETE /api/pages/<slug>   Authorization: Bearer <delete token>                   -> { ok }
 *   GET    /r/<slug>           the page, sandboxed, kept out of search engines
 *
 * Runs on Cloudflare's free plan (Workers + D1). Plain JavaScript with Web APIs only, so the same file
 * runs in tests on Node (tests/share-service.test.mjs) with a real SQLite database standing in for D1.
 *
 * Safety: every page is served with `Content-Security-Policy: sandbox allow-scripts`, so it runs in an
 * opaque origin and cannot read or change other pages or anything else on this host. Pages must be
 * Nimbus report pages, are size-capped, and each install and network has a daily limit. The sharer
 * keeps a delete token; only its hash is stored.
 */

import { RELAY_ID_RE, RelayRoom, SHA256_HEX_RE } from './relay-room.mjs';
import { getVoicePage } from './voice-page.mjs';

const SLUG = /^[a-z0-9-]{3,90}$/;
const DAY_MS = 24 * 60 * 60 * 1000;

const SECURITY_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'X-Robots-Tag': 'noindex, nofollow',
};

function json(status, body, extra = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...SECURITY_HEADERS, ...extra },
  });
}

function page(status, html, extra = {}) {
  return new Response(html, {
    status,
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      // An opaque origin: the page can run its own tab script and nothing else
      'Content-Security-Policy': "sandbox allow-scripts; default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; img-src data:; font-src data:",
      'X-Frame-Options': 'DENY',
      ...SECURITY_HEADERS,
      ...extra,
    },
  });
}

const NOT_FOUND = `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Report not found</title>
<style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#fbfaf7;background-image:radial-gradient(#d9d6cf 1.1px,transparent 1.2px);background-size:22px 22px;color:#1f2937;font-family:"Shantell Sans","Chalkboard SE","Segoe Print","Comic Sans MS",cursive;text-align:center}h1{font-size:30px;margin:0 0 8px}p{color:#6b7280;font-size:19px;margin:0}</style></head>
<body><main><h1>This report isn't here</h1><p>The link was turned off, or it never existed.</p></main></body></html>`;

async function sha256(text) {
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

function randomToken(chars, alphabet = 'abcdefghijklmnopqrstuvwxyz0123456789') {
  const bytes = crypto.getRandomValues(new Uint8Array(chars));
  return [...bytes].map((b) => alphabet[b % alphabet.length]).join('');
}

/** "Outreach & Social Report" -> "outreach-social-report"; never empty, never long. */
export function slugify(title) {
  const base = String(title || '')
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60)
    .replace(/-+$/g, '');
  return base || 'report';
}

/** Only Nimbus report pages are accepted, so the service cannot be used as general web hosting. */
export function isNimbusReport(html) {
  return typeof html === 'string' && /^<!DOCTYPE html>/i.test(html) && html.includes('Made with Nimbus') && html.includes("default-src 'none'");
}

function bearer(request) {
  const m = /^Bearer\s+([A-Za-z0-9_-]{20,200})$/.exec(request.headers.get('Authorization') || '');
  return m ? m[1] : null;
}

function limit(env, name, fallback) {
  const n = Number(env[name]);
  return Number.isFinite(n) && n > 0 ? n : fallback;
}

async function createPage(request, env, origin) {
  const installKey = bearer(request);
  if (!installKey) return json(401, { ok: false, error: 'Missing install key.' });
  const maxBytes = limit(env, 'MAX_PAGE_BYTES', 1_000_000);
  const length = Number(request.headers.get('Content-Length') || 0);
  if (length > maxBytes + 4096) return json(413, { ok: false, error: 'This report is too big to share. Save it as a PDF instead.' });
  let body;
  try {
    body = await request.json();
  } catch {
    return json(400, { ok: false, error: 'Send JSON with a title and the page.' });
  }
  const title = typeof body?.title === 'string' ? body.title.trim().slice(0, 120) : '';
  const html = body?.html;
  if (!title) return json(400, { ok: false, error: 'The report needs a title.' });
  if (typeof html !== 'string' || new TextEncoder().encode(html).length > maxBytes) return json(413, { ok: false, error: 'This report is too big to share. Save it as a PDF instead.' });
  if (!isNimbusReport(html)) return json(400, { ok: false, error: 'Only Nimbus report pages can be shared here.' });

  const now = Date.now();
  const installHash = await sha256(`install:${installKey}`);
  const ipHash = await sha256(`ip:${request.headers.get('CF-Connecting-IP') || 'unknown'}`);
  const since = now - DAY_MS;
  const byInstall = await env.DB.prepare('SELECT COUNT(*) AS n FROM pages WHERE install_hash = ? AND created_at > ?').bind(installHash, since).first();
  if (Number(byInstall?.n || 0) >= limit(env, 'MAX_PER_INSTALL_PER_DAY', 50)) return json(429, { ok: false, error: "You've shared a lot of reports today. Try again tomorrow, or save this one as a PDF." });
  const byIp = await env.DB.prepare('SELECT COUNT(*) AS n FROM pages WHERE ip_hash = ? AND created_at > ?').bind(ipHash, since).first();
  if (Number(byIp?.n || 0) >= limit(env, 'MAX_PER_IP_PER_DAY', 100)) return json(429, { ok: false, error: 'Too many reports were shared from this network today. Try again tomorrow.' });

  const deleteToken = randomToken(32, 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789');
  const deleteHash = await sha256(`delete:${deleteToken}`);
  const base = slugify(title);
  for (let attempt = 0; attempt < 4; attempt++) {
    const slug = `${base}-${randomToken(8)}`;
    try {
      await env.DB.prepare('INSERT INTO pages (slug, title, html, delete_hash, install_hash, ip_hash, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
        .bind(slug, title, html, deleteHash, installHash, ipHash, now)
        .run();
      return json(201, { ok: true, slug, url: `${origin}/r/${slug}`, deleteToken });
    } catch (err) {
      if (!/UNIQUE|constraint/i.test(String(err?.message || err))) throw err;
    }
  }
  return json(503, { ok: false, error: 'Could not make a link right now. Try again.' });
}

async function updatePage(request, env, slug) {
  const token = bearer(request);
  if (!token) return json(401, { ok: false, error: 'Missing link token.' });
  const hash = await sha256(`delete:${token}`);
  const row = await env.DB.prepare('SELECT html FROM pages WHERE slug = ? AND delete_hash = ?').bind(slug, hash).first();
  if (!row) return json(404, { ok: false, error: 'No such link.' });

  const maxBytes = limit(env, 'MAX_PAGE_BYTES', 1_000_000);
  if (Number(request.headers.get('Content-Length') || 0) > maxBytes + 4096) return json(413, { ok: false, error: 'This revision is too big to share.' });
  const body = await request.json().catch(() => null);
  const title = typeof body?.title === 'string' ? body.title.trim().slice(0, 120) : '';
  const html = body?.html;
  if (!title || !isNimbusReport(html)) return json(400, { ok: false, error: 'Only Nimbus report pages can be shared here.' });
  if (new TextEncoder().encode(html).length > maxBytes) return json(413, { ok: false, error: 'This revision is too big to share.' });
  if (html === row.html) return json(200, { ok: true }); // the response to an earlier publish may have been lost
  const expected = body.expectedDigest;
  if (expected !== undefined && (!SHA256_HEX_RE.test(expected) || expected !== await sha256(row.html))) {
    return json(409, { ok: false, error: 'The shared copy changed since it was opened. Its latest revision was kept.' });
  }
  const result = await env.DB.prepare('UPDATE pages SET title = ?, html = ? WHERE slug = ? AND delete_hash = ? AND html = ?')
    .bind(title, html, slug, hash, row.html).run();
  if (Number(result.meta?.changes ?? result.changes) === 0) return json(409, { ok: false, error: 'The shared copy changed while publishing. Try again.' });
  return json(200, { ok: true });
}

async function deletePage(request, env, slug) {
  const token = bearer(request);
  if (!token) return json(401, { ok: false, error: 'Missing delete token.' });
  const row = await env.DB.prepare('SELECT delete_hash FROM pages WHERE slug = ?').bind(slug).first();
  // The same answer whether the page is missing or the token is wrong: nothing to learn by guessing
  if (!row || row.delete_hash !== (await sha256(`delete:${token}`))) return json(404, { ok: false, error: 'No such link.' });
  await env.DB.prepare('DELETE FROM pages WHERE slug = ?').bind(slug).run();
  return json(200, { ok: true });
}

async function showPage(env, slug) {
  const row = await env.DB.prepare('SELECT html FROM pages WHERE slug = ?').bind(slug).first();
  if (!row) return page(404, NOT_FOUND, { 'Cache-Control': 'public, max-age=60' });
  return page(200, row.html, { 'Cache-Control': 'public, max-age=60, s-maxage=60' });
}

async function registerRelay(request, env) {
  if (!env.RELAY) return json(503, { ok: false, error: 'Voice relay is not configured on this worker.' });
  let body;
  try {
    body = await request.json();
  } catch {
    return json(400, { ok: false, error: 'Send JSON with relayId and secretHash.' });
  }
  const relayId = typeof body?.relayId === 'string' ? body.relayId.trim().toLowerCase() : '';
  const secretHash = typeof body?.secretHash === 'string' ? body.secretHash.trim().toLowerCase() : '';
  if (!RELAY_ID_RE.test(relayId) || !SHA256_HEX_RE.test(secretHash)) {
    return json(400, { ok: false, error: 'Invalid relayId or secretHash.' });
  }

  // Per-network daily rate limit (using D1 when available)
  if (env.DB) {
    const now = Date.now();
    const ipHash = await sha256(`relay-ip:${request.headers.get('CF-Connecting-IP') || 'unknown'}`);
    const since = now - DAY_MS;
    try {
      const byIp = await env.DB.prepare('SELECT COUNT(*) AS n FROM relay_registrations WHERE ip_hash = ? AND created_at > ?')
        .bind(ipHash, since)
        .first();
      if (Number(byIp?.n || 0) >= limit(env, 'MAX_RELAY_REG_PER_IP_PER_DAY', 20)) {
        return json(429, { ok: false, error: 'Too many voice relay registrations from this network today.' });
      }
      await env.DB.prepare('INSERT INTO relay_registrations (relay_id, ip_hash, created_at) VALUES (?, ?, ?)')
        .bind(relayId, ipHash, now)
        .run();
    } catch {
      /* Older D1 without relay_registrations table: continue without blocking registration */
    }
  }

  const stub = env.RELAY.get(env.RELAY.idFromName(relayId));
  return stub.fetch(
    new Request('https://relay.internal/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ secretHash }),
    }),
  );
}

async function routeRelaySocket(request, env, relayId, role) {
  if (!env.RELAY) return json(503, { ok: false, error: 'Voice relay is not configured on this worker.' });
  if (!RELAY_ID_RE.test(relayId)) return json(404, { ok: false, error: 'Not found.' });
  const stub = env.RELAY.get(env.RELAY.idFromName(relayId));
  const internalUrl = new URL(request.url);
  internalUrl.pathname = `/${role}`;
  return stub.fetch(new Request(internalUrl.toString(), request));
}

export async function handle(request, env) {
  const url = new URL(request.url);
  const origin = url.origin;
  const parts = url.pathname.split('/').filter(Boolean);
  try {
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: { Allow: 'GET, POST, PUT, DELETE', ...SECURITY_HEADERS } });
    if (request.method === 'POST' && url.pathname === '/api/pages') return await createPage(request, env, origin);
    if (request.method === 'PUT' && parts[0] === 'api' && parts[1] === 'pages' && parts.length === 3 && SLUG.test(parts[2])) return await updatePage(request, env, parts[2]);
    if (request.method === 'DELETE' && parts[0] === 'api' && parts[1] === 'pages' && parts.length === 3 && SLUG.test(parts[2])) return await deletePage(request, env, parts[2]);
    if ((request.method === 'GET' || request.method === 'HEAD') && parts[0] === 'r' && parts.length === 2) {
      if (!SLUG.test(parts[1])) return page(404, NOT_FOUND);
      return await showPage(env, parts[1]);
    }
    if ((request.method === 'GET' || request.method === 'HEAD') && url.pathname === '/voice') {
      const vp = await getVoicePage(origin);
      return new Response(request.method === 'HEAD' ? null : vp.html, {
        status: 200,
        headers: {
          'Content-Type': 'text/html; charset=utf-8',
          'Content-Security-Policy': vp.csp,
          'Cache-Control': 'no-store',
          ...SECURITY_HEADERS,
        },
      });
    }
    if (request.method === 'POST' && url.pathname === '/relay/register') return await registerRelay(request, env);
    if (request.method === 'GET' && parts[0] === 'relay' && parts.length === 3 && (parts[2] === 'computer' || parts[2] === 'phone')) {
      return await routeRelaySocket(request, env, parts[1], parts[2]);
    }
    if (request.method === 'GET' && url.pathname === '/api/health') return json(200, { ok: true, service: 'nimbus-share', reportRevisions: true });
    if (request.method === 'GET' && url.pathname === '/') return Response.redirect('https://nimbusbot.tech/', 302);
    return json(404, { ok: false, error: 'Not found.' });
  } catch (err) {
    console.error('[nimbus-share]', err);
    return json(500, { ok: false, error: 'Something went wrong on the share service. Try again.' });
  }
}

/**
 * Durable Object (SQLite-backed on Cloudflare Workers free plan): one instance per relay id.
 * Persists only the SHA-256 hash of the computer's relay secret and forwards small JSON frames
 * between the computer and the one phone Nimbus admitted.
 */
export class VoiceRelay {
  constructor(ctx, env) {
    this.ctx = ctx;
    this.env = env;
    this.room = new RelayRoom();
    this.loaded = false;
  }

  async ensureLoaded() {
    if (this.loaded) return;
    const saved = await this.ctx.storage.get('secretHash');
    if (typeof saved === 'string' && SHA256_HEX_RE.test(saved)) {
      this.room.secretHash = saved;
    }
    this.loaded = true;
  }

  async fetch(request) {
    await this.ensureLoaded();
    const url = new URL(request.url);

    if (request.method === 'POST' && url.pathname === '/register') {
      let body;
      try {
        body = await request.json();
      } catch {
        return json(400, { ok: false, error: 'Invalid JSON.' });
      }
      const res = this.room.register(body?.secretHash);
      if (!res.ok) return json(res.status, { ok: false, error: res.error });
      await this.ctx.storage.put('secretHash', this.room.secretHash);
      return json(res.status, { ok: true });
    }

    if (request.headers.get('Upgrade')?.toLowerCase() !== 'websocket') {
      return json(426, { ok: false, error: 'WebSocket upgrade required.' });
    }

    if (url.pathname === '/computer') {
      if (!this.room.secretHash) return json(404, { ok: false, error: 'Relay id is not registered.' });
      const authHeader = request.headers.get('Authorization') || '';
      let preAuthed = false;
      if (authHeader) {
        const m = /^Bearer\s+([A-Za-z0-9_-]{16,200})$/.exec(authHeader);
        if (!m || !(await this.room.verifySecret(m[1]))) {
          return json(403, { ok: false, error: 'Invalid relay secret.' });
        }
        preAuthed = true;
      }
      const pair = new WebSocketPair();
      const [client, server] = Object.values(pair);
      server.accept();
      this.room.attachComputer(server, preAuthed);
      server.addEventListener('message', (ev) => {
        void this.room.onComputerMessage(server, ev.data);
      });
      server.addEventListener('close', () => this.room.onComputerClose(server));
      server.addEventListener('error', () => this.room.onComputerClose(server));
      return new Response(null, { status: 101, webSocket: client });
    }

    if (url.pathname === '/phone') {
      const pair = new WebSocketPair();
      const [client, server] = Object.values(pair);
      server.accept();
      const phoneId = this.room.attachPhone(server);
      if (phoneId) {
        server.addEventListener('message', (ev) => this.room.onPhoneMessage(server, ev.data));
        server.addEventListener('close', () => this.room.onPhoneClose(server));
        server.addEventListener('error', () => this.room.onPhoneClose(server));
      }
      return new Response(null, { status: 101, webSocket: client });
    }

    return json(404, { ok: false, error: 'Not found.' });
  }
}

export default { fetch: handle };
