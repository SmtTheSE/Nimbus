/**
 * JS wrapper around the native macOS Swift helper (mac-teach-helper.swift) for:
 *   1. Checking Accessibility / Input Monitoring / Screen Recording permissions
 *   2. Watching clicks + keystrokes + active app + Accessibility elements during "Teach a task"
 *   3. Finding UI elements (`os_ax_find`) and acting on them by Accessibility label (`os_ax_action`)
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { execFile, spawn } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { defaultDataDir } from './permissions.mjs';

const execFileAsync = promisify(execFile);
const buildPromises = new Map();

export function helperSourcePath() {
  return fileURLToPath(new URL('./mac-teach-helper.swift', import.meta.url));
}

function sourceHash8(srcPath) {
  const buf = fs.readFileSync(srcPath);
  return crypto.createHash('sha256').update(buf).digest('hex').slice(0, 8);
}

/**
 * Compiles mac-teach-helper.swift on demand with `swiftc` and caches it under `<dataDir>/bin/`.
 * Deduplicates concurrent compiles and cleans stale older helper binaries.
 */
export async function ensureMacTeachHelper(dataDir = defaultDataDir()) {
  if (process.platform !== 'darwin') {
    throw new Error('mac-teach-helper is only supported on macOS.');
  }
  const srcPath = helperSourcePath();
  if (!fs.existsSync(srcPath)) {
    throw new Error(`Missing macOS helper source at ${srcPath}`);
  }
  const binDir = path.join(dataDir, 'bin');
  const hash = sourceHash8(srcPath);
  const outPath = path.join(binDir, `nimbus-teach-helper-${hash}`);
  if (fs.existsSync(outPath)) return outPath;

  const inflightKey = outPath;
  if (buildPromises.has(inflightKey)) {
    return buildPromises.get(inflightKey);
  }

  const p = (async () => {
    fs.mkdirSync(binDir, { recursive: true });
    const tmpOut = `${outPath}.${process.pid}.tmp`;
    try {
      await execFileAsync(
        '/usr/bin/swiftc',
        [
          '-swift-version',
          '5',
          '-O',
          srcPath,
          '-o',
          tmpOut,
          '-framework',
          'ApplicationServices',
          '-framework',
          'Cocoa',
          '-framework',
          'Carbon',
          '-framework',
          'CoreGraphics',
        ],
        { timeout: 90_000, maxBuffer: 4 * 1024 * 1024 },
      );
      fs.chmodSync(tmpOut, 0o755);
      fs.renameSync(tmpOut, outPath);
      // Clean up older cached helper versions
      for (const entry of fs.readdirSync(binDir)) {
        if (entry.startsWith('nimbus-teach-helper-') && entry !== path.basename(outPath)) {
          fs.rmSync(path.join(binDir, entry), { force: true });
        }
      }
      return outPath;
    } catch (err) {
      fs.rmSync(tmpOut, { force: true });
      throw err;
    } finally {
      buildPromises.delete(inflightKey);
    }
  })();

  buildPromises.set(inflightKey, p);
  return p;
}

function parseLastJson(stdout) {
  const lines = String(stdout || '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)
    .reverse();
  for (const line of lines) {
    if (!line.startsWith('{')) continue;
    try {
      return JSON.parse(line);
    } catch {
      /* ignore non-json line */
    }
  }
  return null;
}

async function runHelperJson(dataDir, subcommand, extraArgs = [], timeout = 10_000) {
  const bin = await ensureMacTeachHelper(dataDir);
  try {
    const { stdout } = await execFileAsync(bin, [subcommand, ...extraArgs], {
      timeout,
      maxBuffer: 4 * 1024 * 1024,
    });
    const parsed = parseLastJson(stdout);
    if (!parsed) throw new Error('Helper returned no JSON output.');
    return parsed;
  } catch (err) {
    const parsed = parseLastJson(err?.stdout || '');
    if (parsed) return parsed;
    throw err;
  }
}

export async function checkMacTeachPermissions(dataDir = defaultDataDir(), opts = {}) {
  if (process.platform !== 'darwin') {
    return { accessibility: true, inputMonitoring: true, screenRecording: true };
  }
  const args = opts?.requestInput ? ['--request-input'] : [];
  try {
    const res = await runHelperJson(dataDir, 'permissions', args, 15_000);
    return {
      accessibility: Boolean(res.accessibility),
      inputMonitoring: Boolean(res.inputMonitoring),
      screenRecording: Boolean(res.screenRecording),
    };
  } catch {
    return { accessibility: false, inputMonitoring: false, screenRecording: false };
  }
}

export async function findAxElements(dataDir = defaultDataDir(), query = {}) {
  if (process.platform !== 'darwin') {
    return { ok: false, unsupported: true, error: 'Accessibility tree lookup is only supported on macOS.' };
  }
  return runHelperJson(dataDir, 'find', ['--json', JSON.stringify(query || {})], 8_000);
}

export async function performAxAction(dataDir = defaultDataDir(), actionInput = {}) {
  if (process.platform !== 'darwin') {
    return { ok: false, unsupported: true, error: 'Accessibility UI actions are only supported on macOS.' };
  }
  return runHelperJson(dataDir, 'action', ['--json', JSON.stringify(actionInput || {})], 8_000);
}

/**
 * Spawns the continuous CGEventTap + AX watcher subprocess.
 * Returns controls to pause, resume, stop, and subscribe to JSONL events.
 */
export async function spawnTeachWatcher(dataDir = defaultDataDir(), opts = {}) {
  if (process.platform !== 'darwin') {
    throw new Error('Teach recording is currently supported on macOS.');
  }
  const bin = await ensureMacTeachHelper(dataDir);
  const args = ['watch'];
  if (opts.ignorePid) args.push('--ignore-pid', String(opts.ignorePid));
  if (opts.ignoreWindowTitle) args.push('--ignore-window-title', String(opts.ignoreWindowTitle));

  const child = spawn(bin, args, { stdio: ['pipe', 'pipe', 'pipe'] });
  const eventListeners = new Set();
  const exitListeners = new Set();
  let buf = '';
  let stopped = false;

  const emitEvent = (ev) => {
    for (const fn of eventListeners) {
      try {
        fn(ev);
      } catch {
        /* listener errors must not break stream */
      }
    }
  };

  child.stdout.setEncoding('utf8');
  child.stdout.on('data', (chunk) => {
    buf += chunk;
    let nl = buf.indexOf('\n');
    while (nl >= 0) {
      const line = buf.slice(0, nl).trim();
      buf = buf.slice(nl + 1);
      if (line.startsWith('{')) {
        try {
          emitEvent(JSON.parse(line));
        } catch {
          /* ignore malformed line */
        }
      }
      nl = buf.indexOf('\n');
    }
  });

  child.on('exit', (code, signal) => {
    stopped = true;
    for (const fn of exitListeners) {
      try {
        fn({ code, signal });
      } catch {
        /* ignore */
      }
    }
  });

  const sendLine = (line) => {
    if (!stopped && child.stdin && !child.stdin.destroyed) {
      try {
        child.stdin.write(`${line}\n`);
      } catch {
        /* ignore */
      }
    }
  };

  return {
    child,
    pause: () => sendLine('pause'),
    resume: () => sendLine('resume'),
    stop: async () => {
      if (stopped) return;
      sendLine('stop');
      await new Promise((resolve) => {
        const timer = setTimeout(() => {
          try {
            child.kill('SIGTERM');
          } catch {
            /* ignore */
          }
          resolve();
        }, 1200);
        child.once('exit', () => {
          clearTimeout(timer);
          resolve();
        });
      });
    },
    onEvent: (fn) => {
      eventListeners.add(fn);
      return () => eventListeners.delete(fn);
    },
    onExit: (fn) => {
      exitListeners.add(fn);
      return () => exitListeners.delete(fn);
    },
  };
}
