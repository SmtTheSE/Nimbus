/**
 * Memory files without lost updates.
 *
 * The shared memory (<dataDir>/about-me.md) is read and rewritten by every bot and by Studio,
 * possibly at the same moment. A plain write lets the second writer silently drop the first
 * writer's change. Every write here is a compare-and-swap: the writer says which version it
 * read (the hash from readMemoryFile), and the write only lands if the file still has that
 * version. The check and the write happen under an exclusive lock file, and the new text is
 * written to a temp file and renamed into place, so readers never see a half-written file.
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';

export const ABOUT_ME_FILE = 'about-me.md';
export const MEMORY_DIR = 'memory';
export const MEMORY_LIMITS = Object.freeze({ 'about-me': 4000, bot: 6000 });
const SLUG = /^[a-z0-9][a-z0-9-]*\.md$/; // what the bot slug() produces
/** A lock older than this is from a writer that died; it is taken over. */
export const STALE_LOCK_MS = 10_000;

export const hashText = (text) => crypto.createHash('sha256').update(String(text), 'utf8').digest('hex').slice(0, 16);

const same = (a, b) => (process.platform === 'win32' ? a.toLowerCase() === b.toLowerCase() : a === b);

/** 'about-me' | 'bot' when `filePath` is one of Nimbus's memory files in `dataDir`, else null. */
export function memoryKind(dataDir, filePath) {
  if (!dataDir || typeof filePath !== 'string' || !filePath.trim()) return null;
  const p = path.resolve(filePath);
  const root = path.resolve(dataDir);
  if (same(p, path.join(root, ABOUT_ME_FILE))) return 'about-me';
  if (same(path.dirname(p), path.join(root, MEMORY_DIR)) && SLUG.test(path.basename(p))) return 'bot';
  return null;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const TRANSIENT_WIN = new Set(['EPERM', 'EACCES', 'EBUSY']);

async function retryTransient(fn, attempts = 12) {
  for (let i = 0; ; i++) {
    try {
      return await fn();
    } catch (e) {
      if (process.platform !== 'win32' || i + 1 >= attempts || !TRANSIENT_WIN.has(e?.code)) throw e;
      await sleep(10 + Math.min(i, 6) * 15);
    }
  }
}

/** The current text and its hash. A missing file reads as empty text. */
export async function readMemoryFile(filePath) {
  let text = '';
  try {
    text = await retryTransient(() => fs.readFile(filePath, 'utf8'));
  } catch (e) {
    if (e?.code !== 'ENOENT') throw e;
  }
  return { text, hash: hashText(text) };
}

/** Throws when `text` is not acceptable memory content. */
export function checkMemoryText(text, limit) {
  if (typeof text !== 'string') throw new Error('Memory must be text.');
  if (text.includes('\0')) throw new Error('Memory must be plain text.');
  if (text.length > limit) throw new Error(`Memory is limited to ${limit} characters (got ${text.length}).`);
}

function alive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return e?.code === 'EPERM';
  }
}

/**
 * Creates the lock file with its full content in one atomic step (write a temp file, then hard-link
 * it to the lock name; link fails if the lock exists). A waiting writer therefore never sees a
 * half-written lock and mistakes it for a dead one. Returns the token that proves ownership.
 */
async function tryCreateLock(lockFile) {
  const token = `${process.pid} ${Date.now()} ${crypto.randomBytes(4).toString('hex')}`;
  const tmp = `${lockFile}.${process.pid}.${crypto.randomBytes(4).toString('hex')}.tmp`;
  await fs.writeFile(tmp, token);
  try {
    await fs.link(tmp, lockFile);
    return token;
  } catch (e) {
    if (e?.code === 'EEXIST' || (process.platform === 'win32' && TRANSIENT_WIN.has(e?.code))) return null;
    throw e;
  } finally {
    await fs.rm(tmp, { force: true });
  }
}

/** Takes over a lock whose writer is gone or too old. Moves it aside first so only one taker wins. */
async function breakStaleLock(lockFile) {
  let seen;
  try {
    seen = await fs.readFile(lockFile, 'utf8');
  } catch {
    return; // released meanwhile
  }
  const [pidText, atText] = seen.split(' ');
  if (alive(Number(pidText)) && Date.now() - Number(atText) < STALE_LOCK_MS) return; // a live, recent holder
  const aside = `${lockFile}.stale.${process.pid}.${crypto.randomBytes(4).toString('hex')}`;
  try {
    await fs.rename(lockFile, aside);
  } catch {
    return; // someone else took it over first
  }
  try {
    // If what we moved is not the lock we judged stale, a new holder got in between: put it back
    if ((await fs.readFile(aside, 'utf8')) !== seen) await fs.link(aside, lockFile).catch(() => {});
  } finally {
    await fs.rm(aside, { force: true });
  }
}

async function takeLock(lockFile, timeoutMs) {
  const deadline = Date.now() + timeoutMs;
  for (let attempt = 0; ; attempt++) {
    const token = await tryCreateLock(lockFile);
    if (token) return token;
    await breakStaleLock(lockFile);
    if (Date.now() > deadline) throw new Error('Memory is busy (another writer holds it); try again.');
    await sleep(5 + Math.random() * 20 + Math.min(attempt, 10) * 2);
  }
}

/** Removes the lock only if it is still ours (it may have been taken over after a very long write). */
async function releaseLock(lockFile, token) {
  try {
    if ((await fs.readFile(lockFile, 'utf8')) === token) await fs.rm(lockFile, { force: true });
  } catch {
    /* already gone */
  }
}

/**
 * Compare-and-swap write.
 * @param {string} filePath
 * @param {string} text the complete new content
 * @param {{expectedHash: string, limit: number, lockTimeoutMs?: number}} opts
 *   `expectedHash`: the hash readMemoryFile returned for the version this text was based on.
 * @returns {Promise<{ok: true, hash: string} | {ok: false, conflict: true, text: string, hash: string}>}
 *   On conflict nothing is written; `text`/`hash` are the current version to merge into.
 */
export async function writeMemoryFile(filePath, text, { expectedHash, limit, lockTimeoutMs = 5000 } = {}) {
  checkMemoryText(text, limit);
  if (typeof expectedHash !== 'string' || !/^[0-9a-f]{16}$/.test(expectedHash)) {
    throw new Error('expectedHash is required: read the memory first and pass the hash it returned.');
  }
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  const lockFile = `${filePath}.lock`;
  const lock = await takeLock(lockFile, lockTimeoutMs);
  try {
    const current = await readMemoryFile(filePath);
    if (current.hash !== expectedHash) return { ok: false, conflict: true, text: current.text, hash: current.hash };
    const tmp = `${filePath}.${process.pid}.${crypto.randomBytes(4).toString('hex')}.tmp`;
    try {
      await fs.writeFile(tmp, text, 'utf8');
      await retryTransient(() => fs.rename(tmp, filePath));
    } catch (e) {
      await fs.rm(tmp, { force: true });
      throw e;
    }
    return { ok: true, hash: hashText(text) };
  } finally {
    await releaseLock(lockFile, lock);
  }
}
