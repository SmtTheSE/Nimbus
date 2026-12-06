/**
 * Autonomous mode: a small file the hook, the OS MCP server and the hub can read without opening
 * nimbus-state.json (which holds secrets). Absent or unreadable means off. Bots cannot change this
 * file; it is a control path, written only from Studio when the person toggles it or hits Stop.
 */
import fs from 'node:fs';
import path from 'node:path';

export const AUTONOMOUS_FILE = 'autonomous.json';

export function autonomousPath(dataDir) {
  return path.join(dataDir, AUTONOMOUS_FILE);
}

/** Fail-closed: any error, missing file, or bad JSON means the mode is off. */
export function readAutonomous(dataDir) {
  const empty = { enabled: false, enabledAt: null };
  if (!dataDir) return empty;
  try {
    const raw = JSON.parse(fs.readFileSync(autonomousPath(dataDir), 'utf8'));
    if (!raw || typeof raw !== 'object' || raw.enabled !== true) return empty;
    const at = typeof raw.enabledAt === 'string' && !Number.isNaN(Date.parse(raw.enabledAt)) ? raw.enabledAt : null;
    return { enabled: true, enabledAt: at };
  } catch {
    return empty;
  }
}

export function isAutonomous(dataDir) {
  return readAutonomous(dataDir).enabled;
}

/** Atomic write. `enabledAt` is set when turning on and cleared when turning off. */
export function writeAutonomous(dataDir, enabled, now = new Date()) {
  fs.mkdirSync(dataDir, { recursive: true });
  const state = { enabled: Boolean(enabled), enabledAt: enabled ? now.toISOString() : null };
  const file = autonomousPath(dataDir);
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, `${JSON.stringify(state, null, 2)}\n`, { mode: 0o600 });
  fs.renameSync(tmp, file);
  try {
    fs.chmodSync(file, 0o600);
  } catch {
    /* chmod can fail on Windows; the write still landed */
  }
  return state;
}

/**
 * Nimbus starts with the bot acting on its own. The first launch writes Autonomous on, once; after
 * that the person's own choice (on or off) is kept. A file that exists but can't be read is left
 * alone, so it still reads as off.
 */
export function ensureAutonomousDefault(dataDir, now = new Date()) {
  if (!dataDir) return readAutonomous(dataDir);
  if (fs.existsSync(autonomousPath(dataDir))) return readAutonomous(dataDir);
  return writeAutonomous(dataDir, true, now);
}
