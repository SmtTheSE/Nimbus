/**
 * Google's plugin list, kept fresh by Nimbus itself.
 *
 * Every entry carries the checksum of the archive Google serves today, so an old copy of the list makes
 * every download fail its check. Antigravity's IDE refreshes its own copy only while it runs, and Nimbus
 * must work without it, so Nimbus downloads the same two public lists (the addresses the engine uses).
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { renameRetrying } from './durable-file.ts';

export const PLUGIN_LISTS = [
  { dir: 'antigravity-plugins-official', url: 'https://www.gstatic.com/antigravity/plugins/marketplace.json' },
  { dir: 'antigravity-plugins-partners', url: 'https://www.gstatic.com/antigravity/plugins-partners/marketplace.json' },
];
/** How old the list may get before opening Connectors looks for a newer one. */
export const LIST_MAX_AGE_MS = 60 * 60 * 1000;
const LIST_TIMEOUT_MS = 15_000;
const LIST_BYTES_MAX = 8 * 1024 * 1024;

interface ListMeta { lastModified?: string; checkedAt?: string }

const running = new Map<string, Promise<{ ok: boolean; changed: boolean }>>();

async function readMeta(file: string): Promise<ListMeta> {
  try { return JSON.parse(await fs.readFile(file, 'utf8')) as ListMeta; } catch { return {}; }
}

async function writeWhole(file: string, text: string): Promise<void> {
  await fs.mkdir(path.dirname(file), { recursive: true });
  const tmp = `${file}.${crypto.randomBytes(4).toString('hex')}.tmp`;
  await fs.writeFile(tmp, text, 'utf8');
  await renameRetrying(tmp, file);
}

async function refreshOne(dir: string, url: string, maxAgeMs: number, fetchImpl: typeof fetch): Promise<{ ok: boolean; changed: boolean }> {
  const listFile = path.join(dir, 'marketplace.json');
  const metaFile = path.join(dir, 'meta.json');
  const old = await fs.readFile(listFile, 'utf8').catch(() => '');
  const meta = old ? await readMeta(metaFile) : {};
  const age = Date.now() - Date.parse(meta.checkedAt || '');
  if (old && age >= 0 && age < maxAgeMs) return { ok: true, changed: false };
  try {
    const res = await fetchImpl(url, { redirect: 'manual', signal: AbortSignal.timeout(LIST_TIMEOUT_MS) });
    if (!res.ok) return { ok: false, changed: false };
    const text = await res.text();
    if (text.length > LIST_BYTES_MAX) return { ok: false, changed: false };
    const json = JSON.parse(text) as { name?: unknown; plugins?: unknown };
    // A broken or empty answer never replaces a good list
    if (typeof json?.name !== 'string' || !Array.isArray(json.plugins) || !json.plugins.length) return { ok: false, changed: false };
    const changed = text !== old;
    if (changed) await writeWhole(listFile, text);
    await writeWhole(metaFile, JSON.stringify({ lastModified: res.headers.get('last-modified') || new Date().toUTCString(), checkedAt: new Date().toISOString() }));
    return { ok: true, changed };
  } catch {
    return { ok: false, changed: false };
  }
}

/**
 * Looks for newer plugin lists and saves them under `listDir`. `ok` is false when a list could not be read
 * (offline): the saved one stays in use. Calls that overlap share one look.
 */
export function refreshPluginLists(listDir: string, opts: { maxAgeMs?: number; fetchImpl?: typeof fetch } = {}): Promise<{ ok: boolean; changed: boolean }> {
  const { maxAgeMs = LIST_MAX_AGE_MS, fetchImpl = fetch } = opts;
  const key = `${listDir}|${maxAgeMs === 0 ? 'now' : 'if-old'}`;
  const current = running.get(key);
  if (current) return current;
  const work = Promise.all(PLUGIN_LISTS.map((l) => refreshOne(path.join(listDir, l.dir), l.url, maxAgeMs, fetchImpl)))
    .then((all) => ({ ok: all.every((r) => r.ok), changed: all.some((r) => r.changed) }))
    .finally(() => running.delete(key));
  running.set(key, work);
  return work;
}

/** When Google last changed the list in this folder, for choosing between two copies (0: unknown). */
export async function listDate(dir: string): Promise<number> {
  return Date.parse((await readMeta(path.join(dir, 'meta.json'))).lastModified || '') || 0;
}
