import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { existsSync } from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { nodeRuntime } from '../shared/paths.ts';
import { NIMBUS_HUB_MCP_NAME, discoverAntigravityMcpOptions, pluginIsEnabled, type AntigravityMcpOption } from './antigravity-mcp.ts';

import { readPluginLogo } from './connector-logo.ts';
import { getDataDir } from './store.ts';
import { findHeadlessAgyBinary } from './antigravity-bot/ls-client.ts';

const execFileAsync = promisify(execFile);

export type IntegrationKind = 'plugin' | 'plugin-cli' | 'mcp';

/** One installed Antigravity customization (plugin, plugin with a CLI, or registered MCP server). */
export interface AntigravityIntegration {
  id: string;
  name: string;
  category: string;
  kind: IntegrationKind;
  cli: string | null;
  transport?: 'http' | 'stdio';
  connected: boolean;
  /** Data URL of the connector's own logo, when its manifest ships one. */
  logo?: string;
}

interface PluginMeta {
  label: string;
  category: string;
  cli?: string;
}

/** `~/.gemini/antigravity/mcp_config.json` (owned by Antigravity; only `mcpServers` is read/written here). */
export interface AntigravityMcpEntry {
  command?: string;
  args?: string[];
  url?: string;
  env?: Record<string, string>;
}

interface AntigravityMcpConfig {
  mcpServers?: Record<string, AntigravityMcpEntry | null>;
  [key: string]: unknown;
}

export interface AntigravityProStatus {
  agyInstalled: boolean;
  /** The Antigravity app is on this computer. Bots need its engine (`agy`), which is a separate download. */
  appInstalled: boolean;
  agyPath: string | null;
  conversationServiceReady: boolean;
  conversationServiceError: string | null;
  lsAddress: string | null;
  lsSource: string | null;
  lsVersion: string | null;
  mcpConfigPath: string;
  mcpRegistered: boolean;
  existingServers: string[];
  integrations: AntigravityIntegration[];
  /** Every Antigravity MCP server, connected and not. */
  mcpOptions: AntigravityMcpOption[];
  builtinMcpPath: string;
  /** External Stop hooks in ~/.gemini/config/hooks.json (e.g. "pillr") that may independently trigger macOS notifications. */
  externalStopHooks?: string[];
  ready: boolean;
  /** Antigravity has to be signed in once; the app itself never needs to be open. */
  signedOut?: boolean;
}

export interface LsOverrides {
  /** Nimbus's own engine (bots run on it, the app need not be open). */
  engine?: () => Promise<{ installed: boolean; ready: boolean; signedOut: boolean; error: string | null; version: string | null }>;
}

export interface RegisterMcpResult {
  ok: true;
  configPath: string;
  mcpServers: string[];
}

export function getAntigravityMcpConfigPath(): string {
  return path.join(os.homedir(), '.gemini', 'antigravity', 'mcp_config.json');
}

/** Antigravity CLI (`agy` / ACP) reads user MCP servers from `~/.gemini/config/mcp_config.json`. */
export function getAntigravityCliMcpConfigPath(): string {
  return path.join(os.homedir(), '.gemini', 'config', 'mcp_config.json');
}

const FRIENDLY_PLUGIN_META: Record<string, PluginMeta> = {
  gdocs: { label: 'Google Docs', category: 'Google Workspace', cli: 'gdocs' },
  gdrive: { label: 'Google Drive', category: 'Google Workspace', cli: 'gdrive' },
  gmail: { label: 'Gmail', category: 'Google Workspace', cli: 'gmail' },
  gcalendar: { label: 'Google Calendar', category: 'Google Workspace', cli: 'gcalendar' },
  gsheets: { label: 'Google Sheets', category: 'Google Workspace', cli: 'gsheets' },
  supabase: { label: 'Supabase MCP', category: 'Database & Cloud' },
  firebase: { label: 'Firebase', category: 'Database & Cloud' },
  'chrome-devtools-plugin': { label: 'Chrome DevTools', category: 'Browser & Dev' },
  flutter: { label: 'Flutter & Dart MCP', category: 'Developer' },
  'android-cli-plugin': { label: 'Android CLI', category: 'Developer' },
  google_maps_platform: { label: 'Google Maps Platform', category: 'Maps & Data' },
  'google-antigravity-sdk': { label: 'Antigravity SDK', category: 'Agent SDK' },
};

/**
 * Dynamically discovers every installed Antigravity Customization (plugins, connected CLIs,
 * and MCP servers) directly from `~/.gemini/config/plugins`, `~/.gemini/antigravity/bin`,
 * and `~/.gemini/antigravity/mcp_config.json`.
 */
export async function discoverAntigravityCustomizations(): Promise<AntigravityIntegration[]> {
  const pluginsDir = path.join(os.homedir(), '.gemini', 'config', 'plugins');
  const binDir = path.join(os.homedir(), '.gemini', 'antigravity', 'bin');
  const mcpConfigPath = getAntigravityMcpConfigPath();

  const binEntries = new Set<string>(await fs.readdir(binDir).catch((): string[] => []));
  const pluginDirs = await fs.readdir(pluginsDir, { withFileTypes: true }).catch(() => []);
  const integrations: AntigravityIntegration[] = [];
  const logoOpts = { cacheDir: path.join(getDataDir(), 'logo-cache') };
  const logos = new Map<string, string>();
  await Promise.all(
    pluginDirs
      .filter((d) => d.isDirectory() && !d.name.startsWith('.'))
      .map(async (d) => {
        const logo = await readPluginLogo(path.join(pluginsDir, d.name), logoOpts).catch(() => null);
        if (logo) logos.set(d.name, logo);
      }),
  );
  const userConfig = await readJsonFile(path.join(os.homedir(), '.gemini', 'config', 'config.json'));
  const pluginConfig = (userConfig?.plugins && typeof userConfig.plugins === 'object' ? userConfig.plugins : {}) as Record<string, { enabled?: boolean }>;

  for (const d of pluginDirs) {
    if (!d.isDirectory() || d.name.startsWith('.')) continue;
    const id = d.name;
    const manifest = await readJsonFile(path.join(pluginsDir, id, 'plugin.json'));
    const meta = FRIENDLY_PLUGIN_META[id];
    const label =
      meta?.label ||
      id
        .replace(/-plugin$/, '')
        .replace(/[-_]+/g, ' ')
        .replace(/\b\w/g, (c) => c.toUpperCase());
    const hasCli = Boolean(meta?.cli && binEntries.has(meta.cli));
    integrations.push({
      id,
      name: label,
      category: meta?.category || 'Antigravity Plugin',
      kind: hasCli ? 'plugin-cli' : 'plugin',
      cli: hasCli ? meta!.cli! : null,
      connected: pluginIsEnabled(pluginConfig[id], manifest),
      ...(logos.has(id) ? { logo: logos.get(id) } : {}),
    });
  }

  // Also include every custom MCP server registered in `~/.gemini/antigravity/mcp_config.json`
  try {
    const raw = await fs.readFile(mcpConfigPath, 'utf8');
    const json = JSON.parse(raw) as AntigravityMcpConfig;
    for (const [name, cfg] of Object.entries(json.mcpServers || {})) {
      integrations.push({
        id: `mcp:${name}`,
        name: name === 'nimbus-os-control' ? 'Nimbus Whole-OS Control MCP' : name,
        category: 'Connected MCP',
        kind: 'mcp',
        cli: null,
        transport: cfg?.url ? 'http' : 'stdio',
        connected: true,
      });
    }
  } catch {
    // ignore if missing
  }

  // Sort Google Workspace & Connected MCPs first for clarity
  const rank: Record<string, number> = { 'Google Workspace': 0, 'Connected MCP': 1, 'Database & Cloud': 2, 'Browser & Dev': 3 };
  integrations.sort((a, b) => (rank[a.category] ?? 9) - (rank[b.category] ?? 9) || a.name.localeCompare(b.name));
  return integrations;
}

/** Inspect ~/.gemini/config/hooks.json for third-party Stop hooks (e.g. Pillr) that fire alerts independently. */
export async function detectExternalStopHooks(): Promise<string[]> {
  const hooksPath = path.join(os.homedir(), '.gemini', 'config', 'hooks.json');
  const raw = await readJsonFile(hooksPath);
  if (!raw || typeof raw !== 'object') return [];
  const names: string[] = [];
  for (const [key, val] of Object.entries(raw)) {
    if (key === 'nimbus-approval-gate' || !val || typeof val !== 'object') continue;
    const obj = val as Record<string, unknown>;
    if (obj.enabled === false) continue;
    if (Array.isArray(obj.Stop) && obj.Stop.length > 0) names.push(key);
  }
  return names;
}

/**
 * Syncs Antigravity's official CLI notification setting (`~/.gemini/antigravity-cli/settings.json` -> `notifications: false`)
 * when Nimbus's Silent Antigravity Mode is active, so background work stays quiet without OS banners.
 * Only writes when `~/.gemini` already exists on this machine; never touches unrelated keys or hooks.
 */
export async function syncSilentAntigravityConfig(silent: boolean): Promise<{ changed: boolean; path: string }> {
  const geminiDir = path.join(os.homedir(), '.gemini');
  const settingsPath = path.join(geminiDir, 'antigravity-cli', 'settings.json');
  try {
    await fs.access(geminiDir);
  } catch {
    return { changed: false, path: settingsPath };
  }
  const existing = (await readJsonFile(settingsPath)) || {};
  const target = !silent;
  if (existing.notifications === target) return { changed: false, path: settingsPath };
  await fs.mkdir(path.dirname(settingsPath), { recursive: true });
  const next = { ...existing, notifications: target };
  await fs.writeFile(settingsPath, `${JSON.stringify(next, null, 2)}\n`, 'utf8');
  return { changed: true, path: settingsPath };
}

function antigravityAppInstalled(): boolean {
  const home = os.homedir();
  const places =
    process.platform === 'win32'
      ? ['Antigravity', 'Antigravity IDE'].map((n) => path.join(process.env.LOCALAPPDATA || path.join(home, 'AppData', 'Local'), 'Programs', n))
      : ['/Applications', path.join(home, 'Applications')].flatMap((d) => ['Antigravity.app', 'Antigravity IDE.app'].map((n) => path.join(d, n)));
  return places.some((p) => existsSync(p));
}

export async function detectAntigravityProStatus(builtinMcpPath: string, overrides: LsOverrides = {}): Promise<AntigravityProStatus> {
  let agyPath: string | null = null;
  try {
    const cmd = process.platform === 'win32' ? 'where' : 'which';
    const { stdout } = await execFileAsync(cmd, ['agy'], { timeout: 2500, windowsHide: true });
    agyPath = stdout.trim().split(/\r?\n/)[0] || null;
  } catch {
    agyPath = null;
  }
  agyPath ||= await findHeadlessAgyBinary(); // ~/.gemini/bin/agy is usually not on PATH

  // Bots run only on Nimbus's own engine (Antigravity's official headless agent); the app is never used
  const engine = overrides.engine ? await overrides.engine().catch(() => null) : null;
  const conversationServiceReady = Boolean(engine?.ready);
  const signedOut = Boolean(engine?.signedOut);
  const conversationServiceError = conversationServiceReady
    ? null
    : signedOut
      ? 'Sign in to Antigravity once (Sign in with Google). It does not need to stay open.'
      : engine?.error === 'still starting'
        ? 'Antigravity is starting. Your bots can answer in a moment.'
        : !agyPath
        ? "Antigravity's engine is not installed."
        : `Nimbus could not start Antigravity${engine?.error ? ` (${engine.error.slice(0, 160)})` : ''}.`;

  const configPath = getAntigravityMcpConfigPath();
  let mcpRegistered = false;
  let existingServers: string[] = [];
  try {
    const raw = await fs.readFile(configPath, 'utf8');
    const json = JSON.parse(raw) as AntigravityMcpConfig;
    const map = json.mcpServers || {};
    existingServers = Object.keys(map);
    mcpRegistered = Boolean(map['nimbus-os-control']);
  } catch {
    mcpRegistered = false;
  }

  const integrations = await discoverAntigravityCustomizations();
  const mcpOptions = await discoverAntigravityMcpOptions().catch(() => []);
  const externalStopHooks = await detectExternalStopHooks().catch(() => []);
  return {
    agyInstalled: Boolean(agyPath),
    appInstalled: antigravityAppInstalled(),
    agyPath,
    conversationServiceReady,
    conversationServiceError,
    lsAddress: engine?.ready ? 'agy acp' : null,
    lsSource: engine?.ready ? 'engine' : null,
    lsVersion: engine?.ready ? engine.version : null,
    mcpConfigPath: configPath,
    mcpRegistered,
    existingServers,
    integrations,
    mcpOptions,
    builtinMcpPath,
    externalStopHooks,
    ready: conversationServiceReady,
    signedOut,
  };
}

async function readJsonFile(file: string): Promise<Record<string, any> | null> {
  try {
    return JSON.parse(await fs.readFile(file, 'utf8')) as Record<string, any>;
  } catch {
    return null;
  }
}

/** The Antigravity config entry that starts Nimbus's built-in OS & Google control MCP server. */
export function nimbusOsControlEntry(builtinMcpPath: string, runtime = nodeRuntime()): AntigravityMcpEntry {
  return {
    command: runtime.command,
    args: [builtinMcpPath],
    ...(Object.keys(runtime.env).length ? { env: runtime.env } : {}),
  };
}

async function writeNimbusEntries(
  configPath: string,
  entries: Record<string, AntigravityMcpEntry>,
  { requireGeminiDir = false }: { requireGeminiDir?: boolean } = {},
): Promise<{ changed: boolean; mcpServers: string[]; skipped?: string }> {
  if (requireGeminiDir) {
    const geminiDir = path.dirname(path.dirname(configPath));
    try {
      await fs.access(geminiDir);
    } catch {
      return { changed: false, mcpServers: [], skipped: 'Antigravity is not installed.' };
    }
  }
  let json: AntigravityMcpConfig = {};
  let raw = '';
  try {
    raw = await fs.readFile(configPath, 'utf8');
    json = JSON.parse(raw) as AntigravityMcpConfig;
  } catch (err) {
    // A file that is there but not JSON belongs to the person; leave it alone.
    if (raw.trim()) return { changed: false, mcpServers: [], skipped: `Could not read ${configPath}: ${(err as Error).message}` };
    json = {};
  }
  if (!json.mcpServers || typeof json.mcpServers !== 'object') json.mcpServers = {};
  let changed = false;
  for (const [name, wanted] of Object.entries(entries)) {
    if (JSON.stringify(json.mcpServers[name]) !== JSON.stringify(wanted)) {
      json.mcpServers[name] = wanted;
      changed = true;
    }
  }
  if (changed) {
    await fs.mkdir(path.dirname(configPath), { recursive: true });
    await fs.writeFile(configPath, JSON.stringify(json, null, 2) + '\n', 'utf8');
  }
  return { changed, mcpServers: Object.keys(json.mcpServers) };
}

export async function registerNimbusMcpInAntigravity(builtinMcpPath: string): Promise<RegisterMcpResult> {
  const runtime = nodeRuntime();
  const entries: Record<string, AntigravityMcpEntry> = {
    'nimbus-os-control': nimbusOsControlEntry(builtinMcpPath, runtime),
    [NIMBUS_HUB_MCP_NAME]: nimbusHubEntry(builtinMcpPath, runtime),
  };
  const configPath = getAntigravityMcpConfigPath();
  const primary = await writeNimbusEntries(configPath, entries);
  // Also register in `~/.gemini/config/mcp_config.json` so the headless `agy` CLI loads them too.
  await writeNimbusEntries(getAntigravityCliMcpConfigPath(), entries).catch(() => {});
  return { ok: true, configPath, mcpServers: primary.mcpServers };
}

/** The Antigravity config entry that starts the Nimbus Hub bridge (it sits next to the OS server). */
export function nimbusHubEntry(builtinMcpPath: string, runtime = nodeRuntime()): AntigravityMcpEntry {
  return {
    command: runtime.command,
    args: [path.join(path.dirname(builtinMcpPath), 'nimbus-hub-mcp.mjs')],
    ...(Object.keys(runtime.env).length ? { env: runtime.env } : {}),
  };
}

/**
 * Make sure Antigravity (both Desktop and the headless `agy` CLI) starts Nimbus's OS/Google control
 * server and Nimbus Hub bridge, so bots get `os_google_*` and connected MCP servers with no manual setup.
 * Writes only when Antigravity is installed (its ~/.gemini folder exists) and an entry is missing or stale.
 * Other servers in the file are kept as they are.
 */
export async function ensureNimbusHubInAntigravity(
  builtinMcpPath: string,
  { configPath = getAntigravityMcpConfigPath(), runtime = nodeRuntime() }: { configPath?: string; runtime?: { command: string; env: Record<string, string> } } = {},
): Promise<{ changed: boolean; configPath: string; skipped?: string }> {
  const entries: Record<string, AntigravityMcpEntry> = {
    'nimbus-os-control': nimbusOsControlEntry(builtinMcpPath, runtime),
    [NIMBUS_HUB_MCP_NAME]: nimbusHubEntry(builtinMcpPath, runtime),
  };
  const primary = await writeNimbusEntries(configPath, entries, { requireGeminiDir: true });
  if (primary.skipped) return { changed: false, configPath, skipped: primary.skipped };
  // Keep `~/.gemini/config/mcp_config.json` in sync when using the default path (Antigravity CLI reads it).
  let cliChanged = false;
  if (configPath === getAntigravityMcpConfigPath()) {
    const cliRes = await writeNimbusEntries(getAntigravityCliMcpConfigPath(), entries, { requireGeminiDir: true }).catch(() => ({ changed: false }));
    cliChanged = cliRes.changed;
  }
  return { changed: primary.changed || cliChanged, configPath };
}
