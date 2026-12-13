import fs from 'node:fs';
import path from 'node:path';
import { normalizeOrders, type StandingKind, type StandingOrders, type StandingUse } from '../shared/standing.ts';
import { renameRetryingSync } from './durable-file.ts';

/**
 * Where standing permissions live. The orders file is a control file (bots can read it, never change
 * it: see controlPaths in mcp-server/permissions.mjs); the log sits in logs/, which is locked too.
 */
export const ORDERS_FILE = 'standing.json';
export const ordersPath = (dataDir: string) => path.join(dataDir, ORDERS_FILE);
export const usesPath = (dataDir: string) => path.join(dataDir, 'logs', 'standing.jsonl');

/** Fail-closed: a missing or broken file means no standing permissions. */
export function readOrders(dataDir: string): StandingOrders {
  try {
    return normalizeOrders(JSON.parse(fs.readFileSync(ordersPath(dataDir), 'utf8')));
  } catch {
    return {};
  }
}

export function writeOrders(dataDir: string, orders: StandingOrders): StandingOrders {
  const clean = normalizeOrders({ bots: orders });
  fs.mkdirSync(dataDir, { recursive: true });
  const file = ordersPath(dataDir);
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, `${JSON.stringify({ version: 1, bots: clean }, null, 2)}\n`, { mode: 0o600 });
  // Windows refuses to replace a file the hook has open for a moment: retry briefly
  for (let i = 1; ; i++) {
    try {
      renameRetryingSync(tmp, file);
      break;
    } catch (err) {
      if (!['EPERM', 'EBUSY', 'EACCES'].includes((err as NodeJS.ErrnoException).code || '') || i >= 10) {
        fs.rmSync(tmp, { force: true });
        throw err;
      }
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 25 * i);
    }
  }
  return clean;
}

/** The newest uses first, at most `limit` (the log is trimmed to the last 2,000). */
export function readUses(dataDir: string, limit = 500): StandingUse[] {
  let raw = '';
  try {
    raw = fs.readFileSync(usesPath(dataDir), 'utf8');
  } catch {
    return [];
  }
  const out: StandingUse[] = [];
  for (const line of raw.split('\n').reverse()) {
    if (!line.trim()) continue;
    try {
      const u = JSON.parse(line) as StandingUse;
      if (typeof u.bot === 'string' && typeof u.at === 'string' && typeof u.kind === 'string') out.push(u);
    } catch {
      /* a torn line is skipped */
    }
    if (out.length >= limit) break;
  }
  return out;
}

/**
 * Runs `fn` while holding the standing lock, so two hook processes deciding at the same moment can't
 * both take the last use of a day's limit. A lock older than 10 s is from a process that died.
 */
export function withStandingLock<T>(dataDir: string, fn: () => T): T {
  const lock = path.join(dataDir, 'logs', 'standing.lock');
  fs.mkdirSync(path.dirname(lock), { recursive: true });
  const deadline = Date.now() + 3000;
  for (;;) {
    try {
      fs.mkdirSync(lock);
      break;
    } catch {
      try {
        if (Date.now() - fs.statSync(lock).mtimeMs > 10_000) fs.rmSync(lock, { recursive: true, force: true });
      } catch {
        /* gone already */
      }
      if (Date.now() > deadline) throw new Error('standing permissions are busy');
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 15); // short sleep; the hook is a one-shot process
    }
  }
  try {
    return fn();
  } finally {
    fs.rmSync(lock, { recursive: true, force: true });
  }
}

export function recordUse(dataDir: string, use: { bot: string; kind: StandingKind; target: string }, now = new Date()): void {
  const file = usesPath(dataDir);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const entry: StandingUse = { at: now.toISOString(), bot: use.bot, kind: use.kind, target: use.target.replace(/\s+/g, ' ').slice(0, 160) };
  fs.appendFileSync(file, `${JSON.stringify(entry)}\n`, { mode: 0o600 });
  try {
    const lines = fs.readFileSync(file, 'utf8').split('\n').filter(Boolean);
    if (lines.length > 2500) fs.writeFileSync(file, `${lines.slice(-2000).join('\n')}\n`, { mode: 0o600 });
  } catch {
    /* trimming is housekeeping */
  }
}
