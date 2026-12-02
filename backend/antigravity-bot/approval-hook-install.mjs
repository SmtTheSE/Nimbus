import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';

/**
 * Installs / removes the Nimbus approval hook in Antigravity's global hooks.json, keeping any other
 * hooks the user has. Only called when the user turns the approval gate on or off.
 */
export const HOOK_NAME = 'nimbus-approval-gate';

export function hooksFile() {
  return process.env.NIMBUS_ANTIGRAVITY_HOOKS_FILE || path.join(os.homedir(), '.gemini', 'config', 'hooks.json');
}

const shq = (s) => `'${String(s).replace(/'/g, `'\\''`)}'`;

export function buildHookEntry({ nodePath, script, dataDir, env = {} }) {
  const vars = Object.entries({ NIMBUS_DATA_DIR: dataDir, ...env })
    .map(([k, v]) => `${k}=${shq(v)}`)
    .join(' ');
  return {
    PreToolUse: [{ matcher: 'run_command', hooks: [{ type: 'command', command: `${vars} ${shq(nodePath)} ${shq(script)}`, timeout: 10 }] }],
  };
}

async function readHooks(file) {
  try {
    return JSON.parse(await fs.readFile(file, 'utf8'));
  } catch (err) {
    if (err.code === 'ENOENT') return {};
    throw new Error(`Antigravity hooks.json is not valid JSON; leaving it untouched (${err.message})`);
  }
}

async function writeHooks(file, data) {
  await fs.mkdir(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  await fs.writeFile(tmp, JSON.stringify(data, null, 2) + '\n', 'utf8');
  await fs.rename(tmp, file);
}

export async function approvalHookStatus(file = hooksFile()) {
  const data = await readHooks(file).catch(() => ({}));
  const entry = data[HOOK_NAME];
  return { installed: Boolean(entry) && entry.enabled !== false, file };
}

export async function setApprovalHook(enabled, opts, file = hooksFile()) {
  const data = await readHooks(file);
  if (enabled) data[HOOK_NAME] = buildHookEntry(opts);
  else delete data[HOOK_NAME];
  await writeHooks(file, data);
  return approvalHookStatus(file);
}
