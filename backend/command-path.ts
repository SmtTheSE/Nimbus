/**
 * Finding the programs MCP servers start (node, npx, uvx, dart, python…).
 *
 * An app opened from the Dock, Finder, Spotlight or the Start menu gets a short system PATH, not the
 * one the person's terminal has, so `node` or `dart` from Homebrew, nvm or Flutter is "not found"
 * (spawn ENOENT) even though it works in a terminal. Nimbus asks the login shell for its PATH once,
 * adds the usual install folders, and looks the command up itself.
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

/** Folders tools are commonly installed in, checked even when the shell does not list them. */
export function commonToolDirs(platform: NodeJS.Platform = process.platform, home = os.homedir(), env: NodeJS.ProcessEnv = process.env): string[] {
  if (platform === 'win32') {
    const appData = env.APPDATA || path.win32.join(home, 'AppData', 'Roaming');
    const local = env.LOCALAPPDATA || path.win32.join(home, 'AppData', 'Local');
    const programFiles = env.ProgramFiles || 'C:\\Program Files';
    const programFilesX86 = env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)';
    return [
      // Node: the installer, nvm-windows (its link), Volta, fnm, Scoop
      path.win32.join(programFiles, 'nodejs'),
      ...(env.NVM_SYMLINK ? [env.NVM_SYMLINK] : []),
      path.win32.join(appData, 'npm'),
      path.win32.join(local, 'Volta', 'bin'),
      path.win32.join(programFiles, 'Volta'),
      path.win32.join(appData, 'fnm', 'aliases', 'default'),
      path.win32.join(home, 'scoop', 'shims'),
      // Python and uv (the uv installer, pip's user Scripts and each Python's own Scripts)
      path.win32.join(local, 'Programs', 'Python', 'Launcher'),
      path.win32.join(home, '.local', 'bin'),
      ...windowsPythonDirs(home, env),
      // Others MCP servers are often run with
      path.win32.join(home, '.cargo', 'bin'),
      path.win32.join(home, '.bun', 'bin'),
      path.win32.join(home, '.deno', 'bin'),
      path.win32.join(programFiles, 'Docker', 'Docker', 'resources', 'bin'),
      path.win32.join(programFiles, 'Git', 'cmd'),
      path.win32.join(programFilesX86, 'Git', 'cmd'),
      path.win32.join(home, 'flutter', 'bin'),
      path.win32.join(local, 'Pub', 'Cache', 'bin'),
      path.win32.join(programFiles, 'dotnet'),
    ];
  }
  return [
    '/opt/homebrew/bin',
    '/opt/homebrew/sbin',
    '/usr/local/bin',
    path.posix.join(home, '.local', 'bin'),
    path.posix.join(home, '.volta', 'bin'),
    path.posix.join(home, '.bun', 'bin'),
    path.posix.join(home, '.cargo', 'bin'),
    path.posix.join(home, 'flutter', 'bin'),
    path.posix.join(home, 'development', 'flutter', 'bin'),
    path.posix.join(home, 'fvm', 'default', 'bin'),
    path.posix.join(home, '.pub-cache', 'bin'),
    '/usr/bin',
    '/bin',
    '/usr/sbin',
    '/sbin',
  ];
}

/** Each installed Python's folder and Scripts folder (where pip puts uvx.exe and friends), newest first. */
export function windowsPythonDirs(home = os.homedir(), env: NodeJS.ProcessEnv = process.env, readdir: (dir: string) => string[] = (d) => fs.readdirSync(d)): string[] {
  const appData = env.APPDATA || path.win32.join(home, 'AppData', 'Roaming');
  const local = env.LOCALAPPDATA || path.win32.join(home, 'AppData', 'Local');
  const out: string[] = [];
  for (const [root, withExe] of [
    [path.win32.join(local, 'Programs', 'Python'), true],
    [path.win32.join(appData, 'Python'), false],
  ] as const) {
    let names: string[] = [];
    try {
      names = readdir(root).filter((n) => /^Python\d+/i.test(n));
    } catch {
      continue;
    }
    names.sort((a, b) => Number(b.replace(/\D/g, '')) - Number(a.replace(/\D/g, '')));
    for (const n of names) {
      if (withExe) out.push(path.win32.join(root, n));
      out.push(path.win32.join(root, n, 'Scripts'));
    }
  }
  return out;
}

/** The newest nvm Node's bin folder, if nvm is installed (nvm only sets PATH in interactive shells). */
function nvmBinDir(home = os.homedir()): string | null {
  try {
    const root = path.join(home, '.nvm', 'versions', 'node');
    const versions = fs.readdirSync(root).filter((v) => /^v\d+/.test(v));
    versions.sort((a, b) => {
      const pa = a.slice(1).split('.').map(Number);
      const pb = b.slice(1).split('.').map(Number);
      for (let i = 0; i < 3; i += 1) if ((pa[i] || 0) !== (pb[i] || 0)) return (pb[i] || 0) - (pa[i] || 0);
      return 0;
    });
    return versions.length ? path.join(root, versions[0], 'bin') : null;
  } catch {
    return null;
  }
}

let cachedShellPath: string | null | undefined;

/** PATH from the person's login shell (macOS and Linux), or null if it cannot be read in time. */
export function loginShellPath(): string | null {
  if (cachedShellPath !== undefined) return cachedShellPath;
  cachedShellPath = null;
  if (process.platform === 'win32') {
    cachedShellPath = windowsSavedPath();
    return cachedShellPath;
  }
  const shell = process.env.SHELL || (process.platform === 'darwin' ? '/bin/zsh' : '/bin/sh');
  try {
    const marker = '__NIMBUS_PATH__';
    const out = execFileSync(shell, ['-ilc', `printf '%s%s%s' ${marker} "$PATH" ${marker}`], {
      encoding: 'utf8',
      timeout: 5000,
      stdio: ['ignore', 'pipe', 'ignore'],
      env: { ...process.env, DISABLE_AUTO_UPDATE: 'true' },
    });
    const match = out.match(new RegExp(`${marker}(.*?)${marker}`, 's'));
    cachedShellPath = match?.[1]?.trim() || null;
  } catch {
    cachedShellPath = null;
  }
  return cachedShellPath;
}

/**
 * Windows's PATH as it is saved now (the machine's, then yours), not the copy Nimbus got when you
 * signed in: a Node, Python or uv installed since then is found without signing out first.
 */
export function windowsSavedPath(query: (key: string) => string = regQuery, env: NodeJS.ProcessEnv = process.env): string | null {
  const read = (key: string): string => {
    const m = query(key).match(/^[ \t]*Path[ \t]+REG_(?:EXPAND_)?SZ[ \t]+(.*)$/im);
    return m ? m[1].trim() : '';
  };
  const machine = read('HKLM\\SYSTEM\\CurrentControlSet\\Control\\Session Manager\\Environment');
  const user = read('HKCU\\Environment');
  const joined = [machine, user].filter(Boolean).join(';');
  if (!joined) return null;
  // %USERPROFILE%\… and the like, as Windows would expand them
  return joined.replace(/%([^%;]+)%/g, (all, name: string) => {
    const key = Object.keys(env).find((k) => k.toUpperCase() === name.toUpperCase());
    return key ? String(env[key]) : all;
  });
}

function regQuery(key: string): string {
  try {
    return execFileSync('reg.exe', ['query', key, '/v', 'Path'], { encoding: 'utf8', timeout: 3000, windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] });
  } catch {
    return '';
  }
}

/** For tests. */
export function resetLoginShellPath(): void {
  cachedShellPath = undefined;
}

/** One PATH: what Nimbus has, then the login shell's, then the usual install folders. No duplicates. */
export function mergePath(parts: Array<string | null | undefined>, platform: NodeJS.Platform = process.platform): string {
  const sep = platform === 'win32' ? ';' : ':';
  const seen = new Set<string>();
  const out: string[] = [];
  for (const part of parts) {
    for (const dir of String(part || '').split(sep)) {
      const d = dir.trim();
      const key = platform === 'win32' ? d.toLowerCase() : d;
      if (!d || seen.has(key)) continue;
      seen.add(key);
      out.push(d);
    }
  }
  return out.join(sep);
}

/** The PATH stdio MCP servers start with. */
export function toolPath(env: NodeJS.ProcessEnv = process.env): string {
  const sep = process.platform === 'win32' ? ';' : ':';
  return mergePath([env.PATH || env.Path, loginShellPath(), nvmBinDir(), commonToolDirs().join(sep)]);
}

/**
 * The whole environment with PATH replaced by toolPath(), for programs that start tools of their
 * own (the Antigravity engine runs `npx` for its Chrome browser tools). Keeps one PATH key, under the
 * name the environment already uses (Windows spells it `Path`).
 */
export function toolEnv(env: NodeJS.ProcessEnv = process.env, pathValue: string = toolPath(env)): NodeJS.ProcessEnv {
  const out: NodeJS.ProcessEnv = {};
  let key = 'PATH';
  for (const [k, v] of Object.entries(env)) {
    if (k.toUpperCase() === 'PATH') key = k;
    else out[k] = v;
  }
  out[key] = pathValue;
  return out;
}

function isExecutable(file: string, platform: NodeJS.Platform): boolean {
  try {
    const st = fs.statSync(file);
    if (!st.isFile()) return false;
    if (platform === 'win32') return true;
    fs.accessSync(file, fs.constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

/**
 * The file endings to try for `command` on Windows, in order. A name with no ending never matches the
 * bare file: npm puts a bash script called `npx` (no ending) next to `npx.cmd`, and every global npm
 * program has the same pair, so the bare file would be picked and fail to start ("bash is not
 * recognized"). A name that already ends in .exe, .cmd and so on is taken as given.
 */
export function windowsExtensions(command: string, env: NodeJS.ProcessEnv = process.env): string[] {
  const exts = (env.PATHEXT || '.COM;.EXE;.BAT;.CMD').split(';').map((e) => e.trim().toLowerCase()).filter(Boolean);
  const own = path.win32.extname(command).toLowerCase();
  return own && exts.includes(own) ? [''] : exts;
}

/** Full path of `command` on `pathValue`, or null. A path with a slash is checked as given. */
export function findCommand(command: string, pathValue: string, platform: NodeJS.Platform = process.platform, env: NodeJS.ProcessEnv = process.env): string | null {
  if (!command) return null;
  const p = platform === 'win32' ? path.win32 : path.posix;
  const exts = platform === 'win32' ? windowsExtensions(command, env) : [''];
  if (command.includes('/') || (platform === 'win32' && command.includes('\\'))) {
    for (const ext of exts) if (isExecutable(command + ext, platform)) return command + ext;
    return null;
  }
  for (const dir of pathValue.split(platform === 'win32' ? ';' : ':')) {
    if (!dir) continue;
    for (const ext of exts) {
      const candidate = p.join(dir, command + ext);
      if (isExecutable(candidate, platform)) return candidate;
    }
  }
  return null;
}

/** Where to get a missing program, for the message the person sees. */
const INSTALL_HINTS: Record<string, string> = {
  node: 'Install Node.js from nodejs.org',
  npx: 'Install Node.js from nodejs.org (it includes npx)',
  npm: 'Install Node.js from nodejs.org',
  dart: 'Install Flutter from flutter.dev (it includes Dart)',
  flutter: 'Install Flutter from flutter.dev',
  uvx: 'Install uv from docs.astral.sh/uv',
  uv: 'Install uv from docs.astral.sh/uv',
  python: 'Install Python from python.org',
  python3: 'Install Python from python.org',
  docker: 'Install Docker Desktop from docker.com',
  bun: 'Install Bun from bun.sh',
  deno: 'Install Deno from deno.com',
};

/** A plain sentence for a server whose program is not on this computer. */
export function missingProgramMessage(serverName: string, command: string): string {
  const base = (command.split(/[\\/]/).pop() || command).replace(/\.(exe|cmd|bat)$/i, '');
  const hint = INSTALL_HINTS[base.toLowerCase()];
  return `${serverName} needs ${base}, which isn't installed on this computer${hint ? `. ${hint}, then click Retry.` : ', or Nimbus can\'t find it. Install it, then click Retry.'}`;
}

/** The spawn error text for a program that was not found. */
export function isMissingProgramError(message: string): boolean {
  return /\bENOENT\b|command not found|is not recognized as an internal or external command/i.test(message);
}

export interface ResolvedLaunch {
  command: string;
  env: Record<string, string>;
  /** Set when the program is not on this computer. */
  missing?: string;
}

/**
 * The command and extra env to start one stdio server with. `node` that is not installed runs on
 * Nimbus's own bundled runtime (the app binary with ELECTRON_RUN_AS_NODE) when one is given.
 */
export function resolveLaunch(
  command: string,
  serverName: string,
  { pathValue = toolPath(), platform = process.platform, bundledNode = null }: { pathValue?: string; platform?: NodeJS.Platform; bundledNode?: { command: string; env: Record<string, string> } | null } = {},
): ResolvedLaunch {
  const env: Record<string, string> = { PATH: pathValue };
  const found = findCommand(command, pathValue, platform);
  if (found) return { command: found, env };
  const base = (command.split(/[\\/]/).pop() || command).replace(/\.exe$/i, '').toLowerCase();
  if (base === 'node' && bundledNode) return { command: bundledNode.command, env: { ...env, ...bundledNode.env } };
  return { command, env, missing: missingProgramMessage(serverName, command) };
}
