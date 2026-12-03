/**
 * Resolves a connector's logo (from its plugin.json `logo` / `icon` / `composerIcon`) to a data URL.
 * - Relative paths must stay inside the plugin folder (symlinks are followed and re-checked).
 * - https URLs are fetched once (no cookies or user data), then cached on disk by URL hash.
 * The UI only ever renders the result through <img>, so SVG scripts never run.
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';

export const MAX_LOGO_BYTES = 512 * 1024;
const FETCH_TIMEOUT_MS = 5000;

const MIME_BY_EXT: Record<string, string> = {
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
};
const ALLOWED_MIME = new Set(Object.values(MIME_BY_EXT));

export interface LogoOptions {
  cacheDir: string;
  fetchImpl?: typeof fetch;
}

/** Picks the first logo-like field from a plugin manifest. */
export function pickLogoField(manifest: unknown): string | null {
  if (!manifest || typeof manifest !== 'object') return null;
  const m = manifest as Record<string, unknown>;
  for (const key of ['logo', 'icon', 'composerIcon']) {
    const v = m[key];
    if (typeof v === 'string' && v.trim()) return v.trim();
  }
  // Some manifests nest it one level down (e.g. `.codex-plugin/plugin.json` → `interface.logo`).
  for (const v of Object.values(m)) {
    if (v && typeof v === 'object' && !Array.isArray(v)) {
      for (const key of ['logo', 'icon', 'composerIcon']) {
        const n = (v as Record<string, unknown>)[key];
        if (typeof n === 'string' && n.trim()) return n.trim();
      }
    }
  }
  return null;
}

function toDataUrl(mime: string, buf: Buffer): string {
  return `data:${mime};base64,${buf.toString('base64')}`;
}

function looksLikeImage(mime: string, buf: Buffer): boolean {
  if (buf.length === 0) return false;
  if (mime === 'image/svg+xml') return /<svg[\s>]/i.test(buf.subarray(0, 4096).toString('utf8'));
  if (mime === 'image/png') return buf.subarray(0, 4).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47]));
  if (mime === 'image/jpeg') return buf[0] === 0xff && buf[1] === 0xd8;
  if (mime === 'image/webp') return buf.subarray(0, 4).toString('ascii') === 'RIFF' && buf.subarray(8, 12).toString('ascii') === 'WEBP';
  return false;
}

/** Reads a logo file that must live inside `pluginDir`. Returns null on any escape or bad file. */
export async function resolveLocalLogo(rel: string, pluginDir: string): Promise<string | null> {
  if (path.isAbsolute(rel) || path.win32.isAbsolute(rel) || /^[a-z]+:/i.test(rel)) return null;
  if (rel.split(/[\\/]+/).includes('..')) return null;
  const mime = MIME_BY_EXT[path.extname(rel).toLowerCase()];
  if (!mime) return null;
  try {
    const root = await fs.realpath(pluginDir);
    const real = await fs.realpath(path.resolve(pluginDir, rel));
    const inside = path.relative(root, real);
    if (!inside || inside.startsWith('..') || path.isAbsolute(inside)) return null;
    const st = await fs.stat(real);
    if (!st.isFile() || st.size > MAX_LOGO_BYTES) return null;
    const buf = await fs.readFile(real);
    return looksLikeImage(mime, buf) ? toDataUrl(mime, buf) : null;
  } catch {
    return null;
  }
}

async function readBodyCapped(res: Response): Promise<Buffer | null> {
  if (!res.body) return Buffer.from(await res.arrayBuffer());
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > MAX_LOGO_BYTES) {
      await reader.cancel().catch(() => {});
      return null;
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks);
}

/** Fetches an https logo once and caches it as `<sha256>.json` in `cacheDir`. */
export async function resolveRemoteLogo(url: string, opts: LogoOptions): Promise<string | null> {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return null;
  }
  if (parsed.protocol !== 'https:') return null;
  const key = crypto.createHash('sha256').update(parsed.href).digest('hex');
  const cacheFile = path.join(opts.cacheDir, `${key}.json`);
  try {
    const cached = JSON.parse(await fs.readFile(cacheFile, 'utf8')) as { url?: string; dataUrl?: string };
    if (cached.url === parsed.href && typeof cached.dataUrl === 'string' && cached.dataUrl.startsWith('data:image/')) {
      return cached.dataUrl;
    }
  } catch {
    // not cached yet
  }
  const doFetch = opts.fetchImpl ?? fetch;
  try {
    const res = await doFetch(parsed.href, {
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
      redirect: 'follow',
      headers: { Accept: 'image/*' },
    });
    if (!res.ok) return null;
    if (res.url && !res.url.startsWith('https:')) return null;
    const mime = (res.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
    if (!ALLOWED_MIME.has(mime)) return null;
    const len = Number(res.headers.get('content-length') || 0);
    if (len > MAX_LOGO_BYTES) return null;
    const buf = await readBodyCapped(res);
    if (!buf || !looksLikeImage(mime, buf)) return null;
    const dataUrl = toDataUrl(mime, buf);
    await fs.mkdir(opts.cacheDir, { recursive: true });
    await fs.writeFile(cacheFile, JSON.stringify({ url: parsed.href, dataUrl }), 'utf8').catch(() => {});
    return dataUrl;
  } catch {
    return null;
  }
}

/** Resolves a manifest logo value (relative path or https URL) to a data URL, or null. */
export async function resolveConnectorLogo(raw: string | null, pluginDir: string, opts: LogoOptions): Promise<string | null> {
  if (!raw) return null;
  if (/^https?:\/\//i.test(raw)) return resolveRemoteLogo(raw, opts);
  return resolveLocalLogo(raw, pluginDir);
}

const MANIFESTS = ['plugin.json', '.claude-plugin/plugin.json', '.codex-plugin/plugin.json', 'gemini-extension.json'];

/** Reads the plugin's manifests in order and resolves the first logo found. Paths are relative to the plugin root. */
export async function readPluginLogo(pluginDir: string, opts: LogoOptions): Promise<string | null> {
  for (const rel of MANIFESTS) {
    try {
      const manifest = JSON.parse(await fs.readFile(path.join(pluginDir, rel), 'utf8'));
      const raw = pickLogoField(manifest);
      if (!raw) continue;
      const logo = await resolveConnectorLogo(raw, pluginDir, opts);
      if (logo) return logo;
    } catch {
      // try next manifest
    }
  }
  return null;
}
