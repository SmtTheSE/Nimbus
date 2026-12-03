/**
 * Folder triggers: which files are new in a watched folder since the last look.
 *
 * State is the set of names already seen, saved with the routine. A name is "seen" once it is
 * settled (not written to for `settleMs`, not a partial download), so a file still downloading is
 * picked up on a later tick instead of half-written. Moved-in files count, since names are compared,
 * not timestamps. The first look only records what is there: existing files never fire.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const PARTIAL = /\.(crdownload|download|part|partial|tmp)$/i;

export interface FolderLook {
  /** Settled new files, absolute paths, oldest name first. */
  arrived: string[];
  /** The seen set to save for the next look. */
  seen: string[];
}

export class FolderMissingError extends Error {
  override name = 'FolderMissingError';
}

export function expandHome(dir: string, home = os.homedir()): string {
  return dir === '~' ? home : dir.startsWith('~/') || dir.startsWith('~\\') ? path.join(home, dir.slice(2)) : path.resolve(dir);
}

export function lookAtFolder(
  dir: string,
  extensions: readonly string[],
  previouslySeen: readonly string[] | undefined,
  { nowMs = Date.now(), settleMs = 5_000, home = os.homedir() }: { nowMs?: number; settleMs?: number; home?: string } = {}
): FolderLook {
  const abs = expandHome(dir, home);
  let entries: fs.Dirent[];
  try {
    entries = fs.readdirSync(abs, { withFileTypes: true });
  } catch (err) {
    const code = (err as NodeJS.ErrnoException).code;
    if (code === 'ENOENT' || code === 'ENOTDIR') throw new FolderMissingError(`The watched folder ${dir} does not exist.`);
    throw err;
  }
  const wanted = (name: string) => !extensions.length || extensions.includes(path.extname(name).slice(1).toLowerCase());
  const seenBefore = new Set(previouslySeen ?? []);
  const seen: string[] = [];
  const arrived: string[] = [];
  for (const e of entries) {
    if (!e.isFile() || e.name.startsWith('.') || PARTIAL.test(e.name)) continue;
    if (seenBefore.has(e.name)) {
      seen.push(e.name);
      continue;
    }
    let mtimeMs: number;
    try {
      mtimeMs = fs.statSync(path.join(abs, e.name)).mtimeMs;
    } catch {
      continue; // gone between readdir and stat
    }
    if (nowMs - mtimeMs < settleMs) continue; // still being written: look again next tick
    seen.push(e.name);
    if (previouslySeen && wanted(e.name)) arrived.push(path.join(abs, e.name));
  }
  return { arrived: arrived.sort(), seen: seen.sort() };
}
