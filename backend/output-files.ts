/**
 * Turns what a bot said and did in a turn into the files shown under its reply. Only files that are
 * really on this computer are kept. A file in a temporary folder (screenshots land there) is copied
 * into Nimbus's own folder, so the chat can still show it tomorrow.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { FileAttachment } from '../shared/drop-files.ts';
import { extOf, fileKindOf, isLocalPath, isResultType, pathsIn, pathsInArgs, taggedFiles, wantsScreenshot } from '../shared/output-files.ts';

const MAX_FILES = 12;
const MAX_MENTIONED = 6;
const MAX_COPY_BYTES = 200 * 1024 * 1024;
const KEEP_COPIES = 400;

export interface TurnWork {
  /** The reply as the bot wrote it, tags and all. */
  reply: string;
  /** What the user asked. */
  prompt?: string;
  calls?: { name: string; args?: unknown }[];
  /** What the tools answered. */
  results?: string[];
  /** When the turn began: a file changed since then was made in it. */
  sinceMs: number;
  /** Nimbus's data folder. */
  dataDir: string;
  /** Antigravity's folder for this conversation; pictures it generates land there. */
  brainDir?: string | null;
  /** Folders whose files don't last; the system's own by default (a test may itself run in one). */
  tempDirs?: string[];
}

interface Found {
  real: string;
  stat: fs.Stats;
}

const expand = (p: string): string => (/^~[\\/]/.test(p) ? path.join(os.homedir(), p.slice(2)) : p);

function look(p: string): Found | null {
  try {
    const full = expand(p);
    if (!isLocalPath(full) || !path.isAbsolute(full)) return null;
    const real = fs.realpathSync(full);
    const stat = fs.statSync(real);
    return stat.isFile() || stat.isDirectory() ? { real, stat } : null;
  } catch {
    return null;
  }
}

const realOr = (p: string): string => {
  try {
    return fs.realpathSync(p);
  } catch {
    return path.resolve(p);
  }
};
const inside = (file: string, dir: string): boolean => {
  const rel = path.relative(dir, file);
  return Boolean(rel) && !rel.startsWith('..') && !path.isAbsolute(rel);
};

/** The name and arguments of the tool really called (an MCP call is wrapped in `call_mcp_tool`). */
function toolOf(call: { name: string; args?: unknown }): { name: string; args: unknown } {
  const a = (call.args && typeof call.args === 'object' ? call.args : {}) as Record<string, unknown>;
  return typeof a.ToolName === 'string' ? { name: a.ToolName, args: a.Arguments ?? {} } : { name: call.name, args: call.args };
}

const WRITES = /(?:^|_)(?:fs_write(?:_csv)?|write_to_file|write_file|create_file|save_file|download_file|generate_image)$/i;
/** Antigravity's own planning notes, not something made for the user. */
const PLANNING = /^(?:task|implementation_plan|walkthrough)\b|\.metadata\.json$|\.resolved(?:\.\d+)?$|^media__/i;

export function collectOutputFiles(work: TurnWork): FileAttachment[] {
  try {
    return collect(work);
  } catch (err) {
    console.warn('[nimbus] could not collect the files of a reply:', (err as Error).message);
    return [];
  }
}

function collect({ reply, prompt = '', calls = [], results = [], sinceMs, dataDir, brainDir, tempDirs }: TurnWork): FileAttachment[] {
  const tmps = [...new Set((tempDirs ?? [os.tmpdir(), ...(process.platform === 'win32' ? [] : ['/tmp', '/var/folders'])]).map(realOr))];
  const data = realOr(dataDir);
  const brain = brainDir ? realOr(brainDir) : null;
  const copies = path.join(data, 'outputs');
  const inTemp = (f: string) => !inside(f, data) && !(brain && inside(f, brain)) && tmps.some((t) => inside(f, t));
  const out: Found[] = [];
  const add = (found: Found | null): void => {
    if (found && out.length < MAX_FILES && !out.some((f) => f.real === found.real)) out.push(found);
  };

  // 1. What the bot listed for the user
  const tagged = taggedFiles(reply).map(look);
  tagged.forEach(add);

  // 2. What it mentions
  pathsIn(reply).map(look).filter((f) => f?.stat.isFile()).slice(0, MAX_MENTIONED).forEach(add);

  // 3. The screenshot it was asked for
  const shot = (f: Found | null): boolean => Boolean(f && f.stat.mtimeMs >= sinceMs && path.basename(path.dirname(f.real)) === 'nimbus-screenshots');
  const asked = wantsScreenshot(prompt);
  if (asked && !out.some((f) => fileKindOf(f.real) === 'image')) {
    const shots = results.flatMap(pathsIn).map(look).filter(shot);
    (asked === 'all' ? shots : shots.slice(-1)).forEach(add);
  }

  // 4. What its tools made during this turn
  const made = (found: Found | null, anyType: boolean): void => {
    if (!found?.stat.isFile() || found.stat.mtimeMs < sinceMs || !found.stat.size || shot(found)) return;
    const { real } = found;
    if (inside(real, data) || /[\\/]node_modules[\\/]/.test(real)) return;
    // Hidden folders are the tools' own, except the one Antigravity works in
    const shown = brain && path.dirname(real) === brain ? path.basename(real) : real.replace(/^.*[\\/]\.gemini[\\/]antigravity(?:-cli)?[\\/]scratch[\\/]/, '/');
    if (/(?:^|[\\/])\.[^\\/]/.test(shown)) return;
    if (PLANNING.test(path.basename(real))) return;
    if (isResultType(real) || (anyType && !inTemp(real))) add(found);
  };
  for (const call of calls.map(toolOf)) {
    const wrote = WRITES.test(call.name);
    for (const p of pathsInArgs(call.args)) made(look(p), wrote);
  }
  for (const text of results) for (const p of pathsIn(text)) made(look(p), false);

  // 5. Pictures and documents Antigravity put in its own folder for this conversation
  if (brain) {
    let names: string[] = [];
    try {
      names = fs.readdirSync(brain).filter((n) => !n.startsWith('.'));
    } catch {
      /* no folder yet */
    }
    for (const name of names) made(look(path.join(brain, name)), false);
  }

  const files = out.map(({ real, stat }) => {
    const kept = stat.isFile() && inTemp(real) ? keepCopy(real, stat, copies) : real;
    const name = path.basename(kept);
    return { name, path: kept, size: stat.isFile() ? stat.size : undefined, ext: stat.isDirectory() ? 'folder' : extOf(name) };
  });
  return files;
}

/** Copies a temporary file into Nimbus's folder, never over another one. The original when it can't. */
function keepCopy(file: string, stat: fs.Stats, dir: string): string {
  if (stat.size > MAX_COPY_BYTES) return file;
  try {
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    const ext = path.extname(file);
    const stem = path.basename(file, ext);
    for (let n = 1; n < 100; n++) {
      const to = path.join(dir, n === 1 ? `${stem}${ext}` : `${stem} (${n})${ext}`);
      try {
        fs.copyFileSync(file, to, fs.constants.COPYFILE_EXCL);
        prune(dir);
        return to;
      } catch (err) {
        if ((err as NodeJS.ErrnoException).code !== 'EEXIST') throw err;
        const same = fs.statSync(to);
        if (same.size === stat.size && fs.readFileSync(to).equals(fs.readFileSync(file))) return to;
      }
    }
  } catch {
    /* shown from where it is */
  }
  return file;
}

function prune(dir: string): void {
  const files = fs
    .readdirSync(dir)
    .map((f) => ({ f: path.join(dir, f), t: fs.statSync(path.join(dir, f)).birthtimeMs }))
    .sort((a, b) => b.t - a.t);
  for (const { f } of files.slice(KEEP_COPIES)) fs.rmSync(f, { force: true });
}
