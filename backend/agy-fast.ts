import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { projectRoot } from '../shared/paths.ts';
import { hookCommand } from './hook-command.ts';

/**
 * agy-fast (github.com/INK-Q/agy-fast, MIT), bundled with Nimbus and kept in Antigravity's plugins folder,
 * so every Antigravity turn Nimbus runs gets its batched search, outline, slice reading, multi-file edits
 * and check runs. See vendor/agy-fast/NIMBUS.md for what is bundled and why.
 *
 * Nimbus owns the copy it writes (marked with .nimbus.json). A copy the user installed is taken over only
 * when it is the same version or older; a newer one is left alone. settings.agyFast === false removes
 * Nimbus's copy and leaves any other.
 */
export const AGY_FAST_VERSION = '0.3.4';
const MARKER = '.nimbus.json';
/** Copied as they are from the bundle. */
const FILES = ['plugin.json', 'LICENSE', 'assets/logo.svg', 'rules/AGENTS.md', 'dist/mcp-server.mjs', 'dist/session-start.mjs'];

export function agyFastPluginDir(): string {
  return process.env.NIMBUS_AGY_FAST_DIR || path.join(os.homedir(), '.gemini', 'config', 'plugins', 'agy-fast');
}

export function agyFastBundleDir(): string {
  return path.join(projectRoot(), 'vendor', 'agy-fast');
}

export interface AgyFastRuntime {
  /** What runs the plugin's scripts: Nimbus itself (Electron as Node), or node. */
  execPath: string;
  /** Run execPath as Node (ELECTRON_RUN_AS_NODE=1). */
  electron: boolean;
}

/** The plugin's MCP server entry: lazy tools (eager left four of five disabled on agy 1.5.25), run by Nimbus. */
export function agyFastMcpConfig(rt: AgyFastRuntime): object {
  return {
    mcpServers: {
      fast: {
        command: rt.execPath,
        args: ['${PLUGIN_ROOT}/dist/mcp-server.mjs'],
        ...(rt.electron ? { env: { ELECTRON_RUN_AS_NODE: '1' } } : {}),
      },
    },
  };
}

/** The once-per-session workspace snapshot, run the same way as Nimbus's approval hook. */
export function agyFastHooks(rt: AgyFastRuntime, pluginDir: string, platform: NodeJS.Platform = process.platform): object {
  const script = path.join(pluginDir, 'dist', 'session-start.mjs');
  const command = hookCommand({
    name: 'agy-fast-snapshot',
    program: rt.execPath,
    script,
    env: rt.electron ? { ELECTRON_RUN_AS_NODE: '1' } : {},
    // Outside the plugin folder, which is replaced on every update
    launcherDir: path.join(os.homedir(), '.gemini', 'antigravity', 'nimbus-hooks'),
    platform,
  });
  return { 'agy-fast-snapshot': { SessionStart: [{ type: 'command', command, timeout: 5 }] } };
}

/** "0.3.10" > "0.3.4". */
export function newerVersion(a: string, b: string): boolean {
  const pa = a.split('.').map((n) => parseInt(n, 10) || 0);
  const pb = b.split('.').map((n) => parseInt(n, 10) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    if ((pa[i] || 0) !== (pb[i] || 0)) return (pa[i] || 0) > (pb[i] || 0);
  }
  return false;
}

export type AgyFastState = 'installed' | 'up-to-date' | 'user-newer' | 'removed' | 'off';

async function readJson(file: string): Promise<Record<string, unknown> | null> {
  try {
    return JSON.parse(await fs.readFile(file, 'utf8')) as Record<string, unknown>;
  } catch {
    return null;
  }
}

/**
 * Puts the bundled agy-fast in Antigravity's plugins folder (or takes it out when switched off).
 * Writes into a temporary folder next to it and swaps it in, so Antigravity never sees half a plugin.
 */
export async function ensureAgyFast(opts: { enabled: boolean; runtime: AgyFastRuntime; pluginDir?: string; bundleDir?: string }): Promise<AgyFastState> {
  const dir = opts.pluginDir ?? agyFastPluginDir();
  const bundle = opts.bundleDir ?? agyFastBundleDir();
  const marker = await readJson(path.join(dir, MARKER));
  const existing = await readJson(path.join(dir, 'plugin.json'));

  if (!opts.enabled) {
    if (!marker) return 'off';
    await fs.rm(dir, { recursive: true, force: true });
    return 'removed';
  }
  if (existing && !marker && newerVersion(String(existing.version || '0'), AGY_FAST_VERSION)) return 'user-newer';

  const mcp = JSON.stringify(agyFastMcpConfig(opts.runtime), null, 2) + '\n';
  const hooks = JSON.stringify(agyFastHooks(opts.runtime, dir), null, 2) + '\n';
  if (marker?.version === AGY_FAST_VERSION) {
    const [m, h] = await Promise.all([fs.readFile(path.join(dir, 'mcp_config.json'), 'utf8').catch(() => ''), fs.readFile(path.join(dir, 'hooks.json'), 'utf8').catch(() => '')]);
    const complete = (await Promise.all(FILES.map((f) => fs.access(path.join(dir, f)).then(() => true, () => false)))).every(Boolean);
    if (m === mcp && h === hooks && complete) return 'up-to-date';
  }

  // Built and set aside outside the plugins folder, so Antigravity never loads a half copy or a second one
  const parent = path.dirname(path.dirname(dir));
  const tmp = path.join(parent, '.agy-fast.nimbus-tmp');
  await fs.rm(tmp, { recursive: true, force: true });
  for (const f of FILES) {
    await fs.mkdir(path.dirname(path.join(tmp, f)), { recursive: true });
    await fs.copyFile(path.join(bundle, f), path.join(tmp, f));
  }
  await fs.writeFile(path.join(tmp, 'mcp_config.json'), mcp);
  await fs.writeFile(path.join(tmp, 'hooks.json'), hooks);
  await fs.writeFile(path.join(tmp, MARKER), JSON.stringify({ version: AGY_FAST_VERSION, by: 'Nimbus' }) + '\n');
  // Swap in: the old copy is moved aside first, so a failed rename can be undone
  const old = path.join(parent, '.agy-fast.nimbus-old');
  await fs.rm(old, { recursive: true, force: true });
  // On a new computer Antigravity has not made its plugins folder yet
  await fs.mkdir(path.dirname(dir), { recursive: true });
  const had = await fs.rename(dir, old).then(() => true, () => false);
  if (!had && (await fs.access(dir).then(() => true, () => false))) {
    // Windows will not move a folder Antigravity has open (a plugin server runs from it): copy over it instead
    for (const f of [...FILES, 'mcp_config.json', 'hooks.json', MARKER]) {
      await fs.mkdir(path.dirname(path.join(dir, f)), { recursive: true });
      await fs.copyFile(path.join(tmp, f), path.join(dir, f));
    }
    await fs.rm(tmp, { recursive: true, force: true });
    return 'installed';
  }
  try {
    await fs.rename(tmp, dir);
  } catch (err) {
    if (had) await fs.rename(old, dir).catch(() => {});
    throw err;
  }
  await fs.rm(old, { recursive: true, force: true });
  return 'installed';
}
