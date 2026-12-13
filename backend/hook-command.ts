import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

/**
 * The command line Antigravity runs for one of Nimbus's hooks.
 *
 * macOS / Linux: `VAR='x' 'program' 'script'`, read by a POSIX shell.
 *
 * Windows has no POSIX shell: that form fails there, in cmd and in PowerShell alike, and a hook that
 * fails can hold up every tool. So the program, script and variables go into a small .cmd launcher,
 * and the command is just the launcher's path: written without spaces (its short 8.3 form) so cmd and
 * PowerShell both run it as it is. Where a short form is not available it is quoted for cmd.
 */
export function hookCommand({
  name,
  program,
  script,
  env = {},
  launcherDir,
  platform = process.platform,
  shortPath = windowsShortPath,
}: {
  name: string;
  program: string;
  script: string;
  env?: Record<string, string>;
  /** Where the Windows launcher is kept. */
  launcherDir: string;
  platform?: NodeJS.Platform;
  shortPath?: (file: string) => string;
}): string {
  if (platform !== 'win32') {
    const shq = (s: string) => `'${String(s).replace(/'/g, `'\\''`)}'`;
    const vars = Object.entries(env).map(([k, v]) => `${k}=${shq(v)} `).join('');
    return `${vars}${shq(program)} ${shq(script)}`;
  }
  const file = path.join(launcherDir, `${name.replace(/[^\w.-]/g, '-')}.cmd`);
  fs.mkdirSync(launcherDir, { recursive: true });
  fs.writeFileSync(file, windowsLauncher(program, script, env), 'utf8');
  const short = shortPath(file);
  return short && !/\s/.test(short) ? short : `"${file}"`;
}

/** The .cmd file: sets the variables, then runs the script with the hook's input and exit code. */
export function windowsLauncher(program: string, script: string, env: Record<string, string> = {}): string {
  // %% keeps a literal percent sign; a double quote cannot appear in a Windows path or in these values
  const esc = (s: string) => String(s).replace(/%/g, '%%').replace(/"/g, '');
  const lines = ['@echo off', 'setlocal'];
  for (const [k, v] of Object.entries(env)) if (/^\w+$/.test(k)) lines.push(`set "${k}=${esc(v)}"`);
  lines.push(`"${esc(program)}" "${esc(script)}" %*`, 'exit /b %errorlevel%');
  return lines.join('\r\n') + '\r\n';
}

/** C:\Users\Jane Doe\… → C:\Users\JANEDO~1\…, or '' when Windows has no short name for it. */
export function windowsShortPath(file: string): string {
  try {
    const res = spawnSync(process.env.ComSpec || 'cmd.exe', ['/d', '/s', '/c', `"for %I in ("${file}") do @echo %~sI"`], {
      encoding: 'utf8',
      windowsHide: true,
      windowsVerbatimArguments: true,
      timeout: 5000,
    });
    return res.status === 0 ? String(res.stdout).trim().split(/\r?\n/).pop() || '' : '';
  } catch {
    return '';
  }
}

/**
 * A program file that runs `script` on `program` with `env`, for tools that take a command and its
 * arguments but no environment (a CLI's `mcp add … -- <command>`): a .cmd on Windows, a shell script
 * elsewhere. Returns its path.
 */
export function launcherFile({
  name,
  program,
  script,
  env = {},
  dir,
  platform = process.platform,
}: {
  name: string;
  program: string;
  script: string;
  env?: Record<string, string>;
  dir: string;
  platform?: NodeJS.Platform;
}): string {
  fs.mkdirSync(dir, { recursive: true });
  const base = name.replace(/[^\w.-]/g, '-');
  if (platform === 'win32') {
    const file = path.join(dir, `${base}.cmd`);
    fs.writeFileSync(file, windowsLauncher(program, script, env), 'utf8');
    return file;
  }
  const shq = (s: string) => `'${String(s).replace(/'/g, `'\\''`)}'`;
  const vars = Object.entries(env)
    .filter(([k]) => /^\w+$/.test(k))
    .map(([k, v]) => `${k}=${shq(v)} `)
    .join('');
  const file = path.join(dir, base);
  fs.writeFileSync(file, `#!/bin/sh\n${vars}exec ${shq(program)} ${shq(script)} "$@"\n`, { mode: 0o755 });
  fs.chmodSync(file, 0o755);
  return file;
}
