import fs from 'node:fs/promises';
import path from 'node:path';
import { hookCommand } from '../hook-command.ts';
import os from 'node:os';
import { renameRetrying } from '../durable-file.ts';

/**
 * Installs / removes the Nimbus approval hook in Antigravity's global hooks.json, keeping any other
 * hooks the user has. Only called when the user turns the approval gate on or off.
 */
export const HOOK_NAME = 'nimbus-approval-gate';

export interface HookEntryOptions {
  /** Node (or Electron run as Node) binary that runs the hook script. */
  nodePath: string;
  /** Compiled hook script; see compiledScript('approval-hook') in shared/paths.ts. */
  script: string;
  dataDir: string;
  env?: Record<string, string>;
}

export interface HookCommand {
  type: 'command';
  command: string;
  timeout: number;
}

export interface HookEntry {
  enabled?: boolean;
  PreToolUse: { matcher: string; hooks: HookCommand[] }[];
}

/** Antigravity's hooks.json: named entries; anything not ours is kept as-is. */
type HooksFile = Record<string, unknown>;

export interface ApprovalHookStatus {
  installed: boolean;
  /** Installed, but by an older Nimbus whose hook does not cover every tool. */
  outdated: boolean;
  file: string;
}

export function hooksFile(): string {
  return process.env.NIMBUS_ANTIGRAVITY_HOOKS_FILE || path.join(os.homedir(), '.gemini', 'config', 'hooks.json');
}

/**
 * The hook sees every tool the bot calls (shell, Antigravity's own file tools, MCP, clipboard), so
 * device permissions cover them all. It answers {} at once for conversations that are not the bot's.
 */
export const HOOK_MATCHER = '*';

export function buildHookEntry({ nodePath, script, dataDir, env = {} }: HookEntryOptions, platform: NodeJS.Platform = process.platform): HookEntry {
  const command = hookCommand({ name: 'approval-hook', program: nodePath, script, env: { NIMBUS_DATA_DIR: dataDir, ...env }, launcherDir: path.join(dataDir, 'hooks'), platform });
  return {
    PreToolUse: [{ matcher: HOOK_MATCHER, hooks: [{ type: 'command', command, timeout: 10 }] }],
  };
}

async function readHooks(file: string): Promise<HooksFile> {
  try {
    return JSON.parse(await fs.readFile(file, 'utf8')) as HooksFile;
  } catch (err) {
    const e = err as NodeJS.ErrnoException;
    if (e.code === 'ENOENT') return {};
    throw new Error(`Antigravity hooks.json is not valid JSON; leaving it untouched (${e.message})`);
  }
}

async function writeHooks(file: string, data: HooksFile): Promise<void> {
  await fs.mkdir(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  await fs.writeFile(tmp, JSON.stringify(data, null, 2) + '\n', 'utf8');
  await renameRetrying(tmp, file);
}

export async function approvalHookStatus(file: string = hooksFile()): Promise<ApprovalHookStatus> {
  const data = await readHooks(file).catch((): HooksFile => ({}));
  const entry = data[HOOK_NAME] as { enabled?: unknown; PreToolUse?: { matcher?: string }[] } | undefined;
  const installed = !!entry && entry.enabled !== false;
  // Installed by an older Nimbus that only watched run_command: reinstall to cover every tool
  // Or, on Windows, in the POSIX shell form Windows cannot run
  const commands = (entry?.PreToolUse || []).flatMap((g) => ((g as { hooks?: { command?: string }[] }).hooks || []).map((h) => String(h.command || '')));
  const posixOnWindows = process.platform === 'win32' && commands.some((c) => !/\.cmd"?$/i.test(c.trim()));
  const outdated = installed && (!(entry?.PreToolUse || []).some((g) => g.matcher === HOOK_MATCHER) || posixOnWindows);
  return { installed, outdated, file };
}

export async function setApprovalHook(enabled: boolean, opts: HookEntryOptions, file: string = hooksFile()): Promise<ApprovalHookStatus> {
  const data = await readHooks(file);
  if (enabled) data[HOOK_NAME] = buildHookEntry(opts);
  else delete data[HOOK_NAME];
  await writeHooks(file, data);
  return approvalHookStatus(file);
}
