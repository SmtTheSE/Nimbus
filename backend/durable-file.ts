import fs from 'node:fs/promises';
import fsSync from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

/**
 * Files Nimbus can't afford to lose (all chats, bots, routines, settings; the bots' conversations and
 * approval rules). Three rules:
 *  - A write lands whole or not at all, and is on disk (fsync) before it replaces the old file, so a
 *    crash or power cut never leaves a cut-short file. The version it replaces is kept as `.bak`.
 *  - A load never turns a damaged file into an empty start that the next save makes permanent: it
 *    falls back to `.bak`, and sets the damaged file aside as `.damaged-<time>` for recovery.
 *  - Temp files left by a process that died mid-write are cleaned up.
 */

export type DurableSource = 'main' | 'backup' | 'none';
export interface DurableRead<T> {
  data: T | null;
  source: DurableSource;
  /** Set when a file was there but could not be read: what happened, in plain words. */
  problem: string | null;
}

/** Writes `text` to `file` whole and on disk, keeping the previous version as `<file>.bak`. */
export async function writeDurable(file: string, text: string, { mode = 0o600 }: { mode?: number } = {}): Promise<void> {
  await fs.mkdir(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.${crypto.randomBytes(3).toString('hex')}.tmp`;
  const h = await fs.open(tmp, 'w', mode);
  try {
    await h.writeFile(text, 'utf8');
    await h.sync();
  } catch (err) {
    await h.close().catch(() => {});
    await fs.rm(tmp, { force: true });
    throw err;
  }
  await h.close();
  // Keep the last good version as .bak. A copy, not a rename: the file must exist at every moment,
  // because other processes (the approval hook) read it while Nimbus writes.
  await fs.copyFile(file, `${file}.bak`).catch((err: NodeJS.ErrnoException) => {
    if (err.code !== 'ENOENT') throw err;
  });
  await renameRetrying(tmp, file);
}

/** Windows refuses to replace a file another process has open for a moment (antivirus, the search
 * indexer, the approval hook reading it): EPERM / EBUSY / EACCES. Retry briefly, then give up. */
const BUSY = new Set(['EPERM', 'EBUSY', 'EACCES']);
const isBusy = (err: unknown) => BUSY.has((err as NodeJS.ErrnoException)?.code || '');
export async function renameRetrying(from: string, to: string, { tries = 10, wait = (ms: number) => new Promise((r) => setTimeout(r, ms)) } = {}): Promise<void> {
  for (let i = 1; ; i++) {
    try {
      return await fs.rename(from, to);
    } catch (err) {
      if (isBusy(err) && i >= tries) {
        // Still held (a program that opened it without letting others replace it, such as Antigravity):
        // writing into the file is usually still allowed where replacing it is not
        try {
          await fs.copyFile(from, to);
          await fs.rm(from, { force: true }).catch(() => {});
          return;
        } catch {
          /* fall through: report the rename's error */
        }
      }
      if (!isBusy(err) || i >= tries) {
        await fs.rm(from, { force: true }).catch(() => {});
        throw err;
      }
      await wait(Math.min(25 * i, 200));
    }
  }
}

const pause = (ms: number) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

/** renameRetrying for code that saves synchronously. */
export function renameRetryingSync(from: string, to: string, { tries = 10, wait = pause }: { tries?: number; wait?: (ms: number) => unknown } = {}): void {
  for (let i = 1; ; i++) {
    try {
      fsSync.renameSync(from, to);
      return;
    } catch (err) {
      if (isBusy(err) && i >= tries) {
        try {
          fsSync.copyFileSync(from, to);
          fsSync.rmSync(from, { force: true });
          return;
        } catch {
          /* fall through */
        }
      }
      if (!isBusy(err) || i >= tries) {
        try {
          fsSync.rmSync(from, { force: true });
        } catch {
          /* ignore */
        }
        throw err;
      }
      wait(Math.min(25 * i, 200));
    }
  }
}

const parse = <T>(raw: string): T => {
  if (!raw.trim()) throw new Error('the file is empty');
  return JSON.parse(raw) as T;
};

/** Reads JSON from `file`, or from its backup when the file is missing or damaged. Never throws. */
export async function readDurable<T>(file: string, now = new Date()): Promise<DurableRead<T>> {
  let problem: string | null = null;
  try {
    return { data: parse<T>(await fs.readFile(file, 'utf8')), source: 'main', problem: null };
  } catch (err) {
    const e = err as NodeJS.ErrnoException;
    if (e.code !== 'ENOENT') {
      problem = `${path.basename(file)} could not be read (${e.code || e.message})`;
      // Set it aside so no later save writes over what might still be recovered
      const aside = `${file}.damaged-${now.toISOString().replace(/[:.]/g, '-')}`;
      await fs.rename(file, aside).catch(() => {});
      await pruneDamaged(file);
    }
  }
  try {
    const data = parse<T>(await fs.readFile(`${file}.bak`, 'utf8'));
    return { data, source: 'backup', problem: problem || `${path.basename(file)} was missing` };
  } catch {
    return { data: null, source: 'none', problem };
  }
}

/** Keeps the 3 newest damaged copies of a file. */
async function pruneDamaged(file: string): Promise<void> {
  const dir = path.dirname(file);
  const base = `${path.basename(file)}.damaged-`;
  const list = (await fs.readdir(dir).catch(() => [] as string[])).filter((f) => f.startsWith(base)).sort().reverse();
  for (const f of list.slice(3)) await fs.rm(path.join(dir, f), { force: true });
}

const alive = (pid: number): boolean => {
  if (pid === process.pid) return true;
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    return (err as NodeJS.ErrnoException).code === 'EPERM';
  }
};

/**
 * Removes `<file>.<pid>[.<id>].tmp` left by processes that died mid-write. A temp file of a live
 * process, or one younger than a minute, is left alone. Returns how many were removed.
 */
export function sweepTemps(file: string, now = Date.now()): number {
  const dir = path.dirname(file);
  const base = path.basename(file);
  let removed = 0;
  let names: string[] = [];
  try {
    names = fsSync.readdirSync(dir);
  } catch {
    return 0;
  }
  for (const name of names) {
    const m = name.startsWith(`${base}.`) ? /^\.(\d+)(?:\.[0-9a-f]+)?\.tmp$/.exec(name.slice(base.length)) : null;
    if (!m) continue;
    const full = path.join(dir, name);
    try {
      if (alive(Number(m[1])) || now - fsSync.statSync(full).mtimeMs < 60_000) continue;
      fsSync.rmSync(full, { force: true });
      removed++;
    } catch {
      /* raced with another sweep */
    }
  }
  return removed;
}
