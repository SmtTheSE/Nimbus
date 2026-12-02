import fs from 'node:fs';
import path from 'node:path';

export type LockOwner = 'app' | 'runner';

export interface RunnerLock {
  pid: number;
  owner: LockOwner;
  startedAt: string;
}

export interface LockResult {
  ok: boolean;
  holder?: RunnerLock | null;
  release: () => void;
}

/**
 * One host at a time runs the bot inbox and routines: the Nimbus app, or the headless
 * background runner when the app is closed. Two hosts would run every routine twice.
 *
 * The lock is a small JSON file {pid, owner, startedAt} in the data dir. A lock whose
 * process is gone is stale and can be taken over.
 */
export function lockFile(dataDir: string): string {
  return path.join(dataDir, 'runner.lock');
}

export function isAlive(pid: number | null | undefined): boolean {
  if (!pid || pid === process.pid) return pid === process.pid;
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    return (err as NodeJS.ErrnoException).code === 'EPERM'; // exists, owned by someone else
  }
}

export function readLock(dataDir: string): RunnerLock | null {
  try {
    const lock = JSON.parse(fs.readFileSync(lockFile(dataDir), 'utf8')) as RunnerLock | null;
    return lock && isAlive(lock.pid) ? lock : null;
  } catch {
    return null;
  }
}

/**
 * Tries to take the lock for `owner` ('app' | 'runner'). Returns {ok, holder?, release()}.
 * Never steals a live lock; the caller decides whether to ask the holder to stop.
 */
export function acquireLock(dataDir: string, owner: LockOwner): LockResult {
  fs.mkdirSync(dataDir, { recursive: true });
  const file = lockFile(dataDir);
  for (let attempt = 0; attempt < 2; attempt++) {
    const holder = readLock(dataDir);
    if (holder && holder.pid !== process.pid) return { ok: false, holder, release: () => {} };
    try {
      if (!holder) fs.rmSync(file, { force: true }); // stale
      const fd = fs.openSync(file, holder ? 'w' : 'wx'); // wx: fails if another process created it just now
      fs.writeSync(fd, JSON.stringify({ pid: process.pid, owner, startedAt: new Date().toISOString() }));
      fs.closeSync(fd);
      const release = () => {
        const cur = readLock(dataDir);
        if (cur?.pid === process.pid) fs.rmSync(file, { force: true });
      };
      return { ok: true, release };
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== 'EEXIST') throw err;
    }
  }
  return { ok: false, holder: readLock(dataDir), release: () => {} };
}

/** Asks a live holder to stop (SIGTERM) and waits for the lock to free up. */
export async function takeOverLock(dataDir: string, owner: LockOwner, { waitMs = 8000 }: { waitMs?: number } = {}): Promise<LockResult> {
  let res = acquireLock(dataDir, owner);
  if (res.ok) return res;
  try {
    process.kill(res.holder!.pid, 'SIGTERM');
  } catch {
    // already gone
  }
  const until = Date.now() + waitMs;
  while (Date.now() < until) {
    await new Promise((r) => setTimeout(r, 200));
    res = acquireLock(dataDir, owner);
    if (res.ok) return res;
  }
  return res;
}
