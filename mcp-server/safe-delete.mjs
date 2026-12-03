/**
 * Safe deletes: bots never remove files for good by accident. A plain `rm` / `rmdir` / `unlink`
 * (or PowerShell `Remove-Item` / `del`) is rewritten to "move to the Trash"; anything that can only
 * delete permanently (shred, srm, find -delete, globs, chained commands) is refused with a reason.
 * Matching command lines is a safety net, not a sandbox (see the README's permissions section).
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { shellWords, expandPath } from './permissions.mjs';

const UNIX_DELETE = new Set(['rm', 'rmdir', 'unlink']);
const WIN_DELETE = new Set(['remove-item', 'ri', 'del', 'erase', 'rd', 'rmdir', 'rm']);
const PERMANENT_ONLY = new Set(['shred', 'srm']);
const GLOB = /[*?[\]{}]/;
// Programs that run another command given as their arguments
const WRAPPERS = new Set(['sudo', 'doas', 'env', 'command', 'exec', 'nohup', 'time', 'nice', 'timeout', 'caffeinate', 'stdbuf', 'ionice', 'xargs', 'watch', 'start-process', 'invoke-expression', 'iex']);
// Shells that run a command string (`bash -c "rm x"`, `cmd /c rd x`, `powershell -c "Remove-Item x"`)
const SHELLS = new Set(['sh', 'bash', 'zsh', 'dash', 'ksh', 'fish', 'csh', 'tcsh', 'cmd', 'powershell', 'pwsh']);
// A delete program named anywhere: bare, by path (/bin/rm), quoted ("rm") or escaped (\rm)
const MENTIONS = /(^|[\s;&|(`"'\\/])(rm|rmdir|unlink|shred|srm|del|erase|rd|remove-item|ri)(?=["']?(\s|$|[;&|)]))/;
/** The program a word names: no path, no quotes or escaping backslash, no .exe, lower case. */
const programOf = (w) => path.basename(String(w || '').replace(/\\/g, '/')).replace(/^\\+/, '').toLowerCase().replace(/\.exe$/, '');

const refuse = (reason) => ({ kind: 'refuse', reason });
const psString = (s) => `'${String(s).replace(/'/g, "''")}'`;

/** PowerShell that sends files and folders to the Windows Recycle Bin. */
function recycleBinScript(paths, isDir) {
  const calls = paths.map(
    (p) => `[Microsoft.VisualBasic.FileIO.FileSystem]::${isDir(p) ? 'DeleteDirectory' : 'DeleteFile'}(${psString(p)},'OnlyErrorDialogs','SendToRecycleBin')`,
  );
  return `Add-Type -AssemblyName Microsoft.VisualBasic; ${calls.join('; ')}`;
}

/**
 * Decides what to do with a shell command line.
 * Returns { kind: 'none' } (not a delete), { kind: 'trash', paths } or { kind: 'refuse', reason }.
 * `cwd: null` means the folder the command runs in is unknown: relative targets are then refused
 * rather than guessed, so the Trash command never names a different file.
 */
export function planShellDelete(command, { platform = process.platform, cwd = os.homedir(), home = os.homedir() } = {}) {
  const text = String(command ?? '').trim();
  if (!text) return { kind: 'none' };
  const windows = platform === 'win32';
  const lower = text.toLowerCase();
  const mentions = MENTIONS.test(lower) || /find\b.*-delete\b/.test(lower);
  if (!mentions) return { kind: 'none' };

  // Anything that is more than one simple command could hide a delete: ask for them one at a time
  if (/[;&|`\n]|\$\(|>|<|\bxargs\b|-exec\b/.test(text)) {
    if (/find\b.*-delete\b/.test(lower)) return refuse('find -delete removes files for good. List the files first, then delete them one command at a time so they go to the Trash.');
    return refuse('Deletes must be their own command so the files can go to the Trash. Run the delete by itself, without chaining, pipes, subshells or xargs.');
  }
  if (/find\b.*-delete\b/.test(lower)) return refuse('find -delete removes files for good. List the files first, then delete them one command at a time so they go to the Trash.');

  const words = shellWords(text, { windows });
  if (!words) return refuse('The command has unbalanced quotes, so it cannot be checked.');
  let i = 0;
  while (i < words.length && /^[A-Za-z_][A-Za-z0-9_]*=/.test(words[i])) i++;
  const bin = programOf(words[i]);
  if (!bin) return { kind: 'none' };
  if (PERMANENT_ONLY.has(bin)) return refuse(`${bin} destroys files for good. Use a normal delete so the files go to the Trash.`);
  const isDeleteProgram = (b) => UNIX_DELETE.has(b) || PERMANENT_ONLY.has(b) || (windows && WIN_DELETE.has(b));
  const isDelete = windows ? WIN_DELETE.has(bin) : UNIX_DELETE.has(bin);
  if (!isDelete) {
    // A wrapper such as sudo/env/command in front of rm still counts as a delete
    if (WRAPPERS.has(bin) && words.slice(i + 1).some((w) => isDeleteProgram(programOf(w)))) {
      return refuse('Run deletes directly, without sudo or other wrappers, so the files can go to the Trash.');
    }
    // So does a shell given a command string that deletes
    if (SHELLS.has(bin) && words.slice(i + 1).some((w) => MENTIONS.test(w.toLowerCase()))) {
      return refuse(`Run deletes directly, not inside ${bin}, so the files can go to the Trash.`);
    }
    return { kind: 'none' };
  }

  const targets = [];
  let optionsDone = false;
  for (const w of words.slice(i + 1)) {
    if (!optionsDone && w === '--') { optionsDone = true; continue; }
    if (!optionsDone && w.startsWith('-') && w.length > 1) {
      if (windows ? /^-(recurse|force|confirm|verbose|r|f|q)$/i.test(w) || /^\/[sqf]$/i.test(w) : /^-[rRfdiIv]+$/.test(w) || /^--(recursive|force|dir|verbose|interactive(=\w+)?)$/.test(w)) continue;
      if (windows && /^-(path|literalpath)$/i.test(w)) continue;
      return refuse(`The option ${w} is not supported for deletes. Use a plain delete so the files go to the Trash.`);
    }
    if (windows && /^\/[a-z]$/i.test(w)) continue;
    targets.push(w);
  }
  if (!targets.length) return refuse('No file was named, so there is nothing to move to the Trash.');
  for (const t of targets) {
    if (GLOB.test(t)) return refuse(`"${t}" is a pattern. Name the exact files to delete so they can go to the Trash.`);
  }
  if (cwd === null) {
    const relative = targets.find((t) => !/^(~|\$HOME|\$env:USERPROFILE|%USERPROFILE%)([\\/]|$)/i.test(t) && !path.isAbsolute(t) && !/^[A-Za-z]:[\\/]/.test(t));
    if (relative) return refuse(`"${relative}" is relative and the folder it runs in is unknown. Use the full path so the right file goes to the Trash.`);
  }
  const resolved = targets.map((t) => expandPath(t, { cwd: cwd ?? home, home }));
  for (const p of resolved) {
    const root = path.parse(p).root;
    if (p === root || p === home || path.dirname(p) === root) return refuse(`${p} is too broad to delete, even to the Trash.`);
  }
  return { kind: 'trash', paths: resolved };
}

function uniqueName(dir, base) {
  let name = base;
  for (let n = 2; fs.existsSync(path.join(dir, name)); n++) {
    const ext = path.extname(base);
    name = `${path.basename(base, ext)} ${n}${ext}`;
  }
  return name;
}

/**
 * Moves one path to the Trash. Returns { from, to }. `trashDir` and `runner` can be injected for tests.
 * A given `trashDir` is used on every platform (Windows included), so tests never touch the real bin.
 */
export function moveToTrash(target, { platform = process.platform, home = os.homedir(), trashDir, runner = execFileSync } = {}) {
  const st = fs.lstatSync(target); // throws ENOENT when missing
  if (platform === 'win32' && !trashDir) {
    const script = recycleBinScript([target], () => st.isDirectory() && !st.isSymbolicLink());
    runner('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], { stdio: 'pipe' });
    return { from: target, to: 'Recycle Bin' };
  }
  const dir = trashDir ?? (platform === 'darwin' ? path.join(home, '.Trash') : path.join(home, '.local', 'share', 'Trash', 'files'));
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const name = uniqueName(dir, path.basename(target));
  const to = path.join(dir, name);
  try {
    fs.renameSync(target, to);
  } catch (e) {
    if (e.code === 'EXDEV') throw new Error(`${target} is on another drive from the Trash, so it was left alone.`);
    throw e;
  }
  if (platform !== 'darwin' && !trashDir) {
    const info = path.join(path.dirname(dir), 'info');
    fs.mkdirSync(info, { recursive: true });
    fs.writeFileSync(path.join(info, `${name}.trashinfo`), `[Trash Info]\nPath=${encodeURI(target)}\nDeletionDate=${new Date().toISOString().slice(0, 19)}\n`);
  }
  return { from: target, to };
}

/** Runs a trash plan. Returns a result the MCP tool can show, never throws. */
export function runTrashPlan(plan, opts = {}) {
  const moved = [];
  const failed = [];
  for (const p of plan.paths) {
    try {
      moved.push(moveToTrash(p, opts));
    } catch (e) {
      failed.push({ path: p, error: e.code === 'ENOENT' ? 'does not exist' : String(e.message || e).slice(0, 200) });
    }
  }
  return { moved, failed };
}

const shQuote = (s) => `'${String(s).replace(/'/g, `'\\''`)}'`;
const asString = (s) => `"${String(s).replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;

/**
 * The command that moves `paths` to the Trash on `platform`, for a bot whose own shell would have
 * deleted them for good: Finder on macOS, the Recycle Bin on Windows, `gio trash` elsewhere.
 * `isDir` tells files from folders on Windows (the call differs).
 */
export function trashCommand(paths, { platform = process.platform, isDir = (p) => { try { return fs.statSync(p).isDirectory(); } catch { return false; } } } = {}) {
  if (platform === 'darwin') {
    const list = paths.map((p) => `POSIX file ${asString(p)}`).join(', ');
    return `osascript -e ${shQuote(`tell application "Finder" to delete {${list}}`)}`;
  }
  if (platform === 'win32') {
    return recycleBinScript(paths, isDir);
  }
  return `gio trash ${paths.map(shQuote).join(' ')}`;
}
