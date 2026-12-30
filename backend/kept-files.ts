import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

/** Copies kept; older ones are removed. */
const KEEP = 200;
const MAX_BYTES = 200 * 1024 * 1024;

/**
 * An attached file the computer is about to clear away (a fresh screenshot dragged from its thumbnail lives in
 * the temp folder for seconds) is copied into Nimbus data, so the bot can still open it. Any other file keeps
 * its own path. Never throws: the original path is the answer when a copy can't be made.
 */
export function keepAttached(dir: string, file: string, temp = os.tmpdir()): string {
  try {
    const real = fs.realpathSync(file);
    const within = (root: string) => {
      const rel = path.relative(fs.realpathSync(root), real);
      return Boolean(rel) && !rel.startsWith('..') && !path.isAbsolute(rel);
    };
    if (!within(temp)) return file;
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    const st = fs.statSync(real);
    if (within(dir) || !st.isFile() || st.size > MAX_BYTES) return file;
    const { name, ext } = path.parse(real);
    for (let n = 1; n < 100; n++) {
      const to = path.join(dir, n === 1 ? `${name}${ext}` : `${name} (${n})${ext}`);
      try {
        fs.copyFileSync(real, to, fs.constants.COPYFILE_EXCL);
        const now = new Date();
        fs.utimesSync(to, now, now); // the newest copies are the ones kept
        prune(dir);
        return to;
      } catch (err) {
        if ((err as NodeJS.ErrnoException).code !== 'EEXIST') throw err;
      }
    }
  } catch {
    // unreadable or gone: the bot says so itself
  }
  return file;
}

function prune(dir: string): void {
  const files = fs.readdirSync(dir).map((f) => path.join(dir, f)).map((f) => ({ f, t: fs.statSync(f).mtimeMs })).sort((a, b) => b.t - a.t);
  for (const { f } of files.slice(KEEP)) fs.rmSync(f, { force: true });
}
