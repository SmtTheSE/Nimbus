/**
 * Antigravity's MCP catalog, read from the machine Antigravity already uses.
 *
 * A server is connected when its plugin is enabled (config.json wins, otherwise
 * the plugin's own `disabled` flag, otherwise discovered plugins are on) or
 * when it is listed in the global mcp_config.json. Nimbus can turn a plugin
 * server on itself: install the catalog archive if it is not on disk yet,
 * record `enabled`, and hand the server spec to the MCP hub.
 *
 * Archive downloads stay on https://*.gstatic.com, the host Antigravity's
 * marketplace uses, and the sha256 in that marketplace entry has to match. The
 * lists themselves are kept fresh by plugin-list.ts, without Antigravity's IDE.
 */
import { execFile, execFileSync } from 'node:child_process';
import { promisify } from 'node:util';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { renameRetrying } from './durable-file.ts';
import { setupFields, type SetupField } from '../shared/mcp-setup.ts';
import { listDate, refreshPluginLists } from './plugin-list.ts';
import { getDataDir } from './store.ts';

const execFileAsync = promisify(execFile);

const ID_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,80}$/;
const ARCHIVE_BYTES_MAX = 100 * 1024 * 1024;
const DOWNLOAD_TIMEOUT_MS = 5 * 60_000;

export interface AntigravityMcpRoots {
  /** `~/.gemini/config` — config.json, mcp_config.json, plugins/. */
  configDir: string;
  /** `~/.gemini/antigravity/cache/marketplaces` — one marketplace.json per dir. */
  marketplaceDir: string;
  /** Nimbus's own copy of Google's plugin lists (plugin-list.ts). Unset: only `marketplaceDir` is read, nothing is downloaded. */
  ownListDir?: string;
  /** How the lists and archives are downloaded (tests replace it). */
  fetchImpl?: typeof fetch;
  /** `~/.gemini/antigravity/plugin_data`. Plugin servers read this as PLUGIN_DATA. */
  pluginDataDir?: string;
  /**
   * Replacement for the `agy-node` command. A string is that binary.
   * `null` skips the Antigravity app search and uses `node`.
   */
  agyNodePath?: string | null;
}

/** One MCP server a person can see, connected or not. No launch command or secrets. */
export interface AntigravityMcpOption {
  id: string;
  name: string;
  pluginId: string | null;
  serverName: string | null;
  category: string;
  transport: 'stdio' | 'http' | null;
  connected: boolean;
  installed: boolean;
  /** The built-in OS server stays on the Sync button. */
  manageable: boolean;
  /** The plugin is on, and this HTTP server still has no saved sign-in. */
  needsSignIn?: boolean;
}

/** What the Nimbus hub needs to open a server Antigravity already described. */
export interface AntigravityHubSpec {
  id: string;
  name: string;
  transport: 'stdio' | 'http';
  command: string;
  args: string[];
  url: string;
  headers: Record<string, string>;
  env: Record<string, string>;
  /** Plugin directory. Stdio servers resolve relative sidecar paths from here. */
  cwd: string;
  enabled: boolean;
  description: string;
  /** Values the person has to fill in before it can start. */
  setup?: SetupField[];
}

interface PluginManifest {
  name?: string;
  displayName?: string;
  disabled?: boolean;
  category?: string;
  version?: string;
}

interface PluginConfigEntry {
  enabled?: boolean;
  installedFrom?: { id?: string; marketplace?: string; version?: string };
  [key: string]: unknown;
}

export interface RawMcpServer {
  disabled?: boolean;
  command?: string;
  args?: string[];
  env?: Record<string, string>;
  url?: string;
  serverUrl?: string;
  httpUrl?: string;
  headers?: Record<string, string>;
  /** What each ${NAME} in this entry is, for the person filling it in. */
  variables?: unknown;
}

export interface MarketplacePlugin {
  logo?: string;
  keywords?: string[];
  homepage?: string;
  category?: string;
  name?: string;
  displayName?: string;
  version?: string;
  description?: string;
  mcpServers?: string;
  source?: { type?: string; url?: string; sha256?: string };
}

export interface CatalogEntry {
  marketplace: string;
  plugin: MarketplacePlugin;
}

export function defaultAntigravityMcpRoots(): AntigravityMcpRoots {
  const home = os.homedir();
  return {
    configDir: path.join(home, '.gemini', 'config'),
    marketplaceDir: path.join(home, '.gemini', 'antigravity', 'cache', 'marketplaces'),
    pluginDataDir: path.join(home, '.gemini', 'antigravity', 'plugin_data'),
    ownListDir: path.join(getDataDir(), 'plugin-lists'),
  };
}

/** Where `agy-node` lives. Antigravity runs that name as its own Electron binary with ELECTRON_RUN_AS_NODE. */
export function agyNodeCandidates(
  platform: NodeJS.Platform = process.platform,
  home = os.homedir(),
  env: NodeJS.ProcessEnv = process.env,
  installedFolders: () => string[] = () => windowsInstallFolders('Antigravity'),
): string[] {
  // Each platform's paths use that platform's separators, whatever machine this runs on (tests run all three).
  const p = platform === 'win32' ? path.win32 : path.posix;
  const helper = p.join('Contents', 'Frameworks', 'Antigravity Helper.app', 'Contents', 'MacOS', 'Antigravity Helper');
  if (platform === 'darwin') {
    return [
      p.join('/Applications/Antigravity.app', helper),
      p.join('/Applications/Antigravity IDE.app', helper),
      p.join(home, 'Applications', 'Antigravity.app', helper),
      p.join(home, 'Applications', 'Antigravity IDE.app', helper),
    ];
  }
  if (platform === 'win32') {
    const local = env.LOCALAPPDATA || p.join(home, 'AppData', 'Local');
    const programFiles = env.ProgramFiles || 'C:\\Program Files';
    const folders = [
      // Where Windows says it is installed (any drive or folder the person picked), then the usual places
      ...installedFolders(),
      p.join(local, 'Programs', 'Antigravity'),
      p.join(local, 'Programs', 'Antigravity IDE'),
      p.join(programFiles, 'Antigravity'),
      p.join(programFiles, 'Antigravity IDE'),
      p.join(programFiles, 'Google', 'Antigravity'),
    ];
    return [...new Set(folders.flatMap((f) => [p.join(f, 'Antigravity.exe'), p.join(f, 'Antigravity IDE.exe')]))];
  }
  return [
    p.join(home, '.local', 'share', 'antigravity', 'antigravity'),
    '/usr/bin/antigravity',
  ];
}

/**
 * Install folders Windows records for apps whose name contains `name` (Apps & features), yours first.
 * Empty off Windows or when the registry cannot be read.
 */
export function windowsInstallFolders(name: string, query: (key: string) => string = regQueryTree): string[] {
  if (process.platform !== 'win32' && query === regQueryTree) return [];
  const out: string[] = [];
  for (const root of ['HKCU', 'HKLM']) {
    const text = query(`${root}\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall`);
    // One block per app: its key line, then its values
    for (const block of text.split(/\r?\n(?=HKEY_)/)) {
      const display = block.match(/^[ \t]*DisplayName[ \t]+REG_\w+[ \t]+(.*)$/im)?.[1]?.trim() || '';
      if (!display.toLowerCase().includes(name.toLowerCase())) continue;
      const loc = block.match(/^[ \t]*InstallLocation[ \t]+REG_\w+[ \t]+(.*)$/im)?.[1]?.trim().replace(/^"|"$/g, '');
      const icon = block.match(/^[ \t]*DisplayIcon[ \t]+REG_\w+[ \t]+(.*)$/im)?.[1]?.trim().replace(/^"|"$/g, '').replace(/,\d+$/, '');
      if (loc) out.push(loc.replace(/[\\/]+$/, ''));
      if (icon && /\.exe$/i.test(icon)) out.push(path.win32.dirname(icon));
    }
  }
  return [...new Set(out)];
}

function regQueryTree(key: string): string {
  try {
    return execFileSync('reg.exe', ['query', key, '/s'], { encoding: 'utf8', timeout: 5000, windowsHide: true, maxBuffer: 16 * 1024 * 1024, stdio: ['ignore', 'pipe', 'ignore'] });
  } catch {
    return '';
  }
}

/** The Nimbus Hub bridge's name in Antigravity's MCP config. Never opened by the hub itself. */
export const NIMBUS_HUB_MCP_NAME = 'nimbus-hub';
/** Servers Nimbus writes into Antigravity's config for itself. */
export const NIMBUS_OWN_MCP_NAMES = new Set(['nimbus-os-control', NIMBUS_HUB_MCP_NAME]);

const SIGN_IN_SUPABASE = 'Supabase needs a sign-in. Click Sign in to log in with your browser, or paste a personal access token.';
const SIGN_IN_POSTMAN = 'Postman needs a sign-in. Click Sign in to log in with your browser, or paste a Postman API key.';
const signInGeneric = (name = 'This server') => `${name} needs a sign-in. Click Sign in to log in with your browser, or paste a token.`;
const SIGN_IN_GITHUB = 'GitHub needs a sign-in. Click Sign in, make a token on the GitHub page that opens, and paste it here. Or sign in once with "gh auth login" and Nimbus uses that.';
const AUTH_HEADER = /^(authorization|x-api-key|api-key)$/i;

/**
 * Headers for one HTTP connect. A saved Authorization header is passed through.
 * Supabase and Postman have no token in the plugin config; use the matching
 * environment variable when it is set, and otherwise report the gap.
 * Does not log header values.
 */
export function httpAuthForConnect(
  url: string,
  headers: Record<string, string> | undefined,
  env: Record<string, string | undefined> = process.env,
): { headers: Record<string, string>; blocked: string | null } {
  const next = { ...(headers || {}) };
  const hasCredential = Object.entries(next).some(([key, value]) => AUTH_HEADER.test(key) && value.trim().length > 0);
  if (hasCredential) return { headers: next, blocked: null };
  let host = '';
  try {
    host = new URL(url).hostname.toLowerCase();
  } catch {
    return { headers: next, blocked: null };
  }
  if (host === 'mcp.supabase.com') {
    const token = env.SUPABASE_ACCESS_TOKEN?.trim();
    if (token) return { headers: { ...next, Authorization: `Bearer ${token}` }, blocked: null };
    return { headers: next, blocked: SIGN_IN_SUPABASE };
  }
  if (host === 'api.githubcopilot.com') {
    const token = (env.GITHUB_PERSONAL_ACCESS_TOKEN || env.GITHUB_TOKEN || env.GH_TOKEN || '').trim();
    if (token) return { headers: { ...next, Authorization: `Bearer ${token}` }, blocked: null };
    return { headers: next, blocked: SIGN_IN_GITHUB };
  }
  if (host === 'mcp.postman.com') {
    const key = env.POSTMAN_API_KEY?.trim();
    if (key) return { headers: { ...next, Authorization: `Bearer ${key}` }, blocked: null };
    return { headers: next, blocked: SIGN_IN_POSTMAN };
  }
  return { headers: next, blocked: null };
}

/** Why an HTTP server would be refused for lack of a sign-in, or null. */
export type SignInCheck = (url: string, headers: Record<string, string> | undefined, serverName?: string) => string | null;
const envSignInCheck: SignInCheck = (url, headers) => httpAuthForConnect(url, headers, process.env).blocked;
let signInCheck: SignInCheck = envSignInCheck;

/**
 * The app hands in the hub's own check, so a status row counts every credential a connect would send:
 * a pasted token, Nimbus's browser sign-in, the gh login, environment keys. Null: environment keys only.
 */
export function useSignInCheck(check: SignInCheck | null): void {
  signInCheck = check || envSignInCheck;
}

/** The sign-in check status rows use. Never throws. */
export function signInBlocked(url: string, headers: Record<string, string> | undefined, serverName?: string): string | null {
  try {
    return signInCheck(url, headers, serverName);
  } catch {
    return envSignInCheck(url, headers);
  }
}

/** A 401 from a remote server, however the SDK words it. */
export function isUnauthorizedMessage(message: string): boolean {
  if (isWebPageReply(message)) return false;
  return /\b401\b|unauthori[sz]ed|no access token provided|api key required|needs a sign-in|invalid[_ ]token/i.test(message);
}

/** An error whose text is a whole HTML page: the address is a website, not an MCP server. */
export function isWebPageReply(message: string): boolean {
  return /<!doctype html|<html[\s>]/i.test(message);
}

/** A network failure before any answer came back. */
function isUnreachable(message: string): boolean {
  return /fetch failed|ENOTFOUND|EAI_AGAIN|ECONNREFUSED|ETIMEDOUT|UND_ERR_CONNECT_TIMEOUT|ENETUNREACH|EHOSTUNREACH|connect timeout/i.test(message);
}

/**
 * One plain sentence for a failed connect: the two remote sign-in failures read like the preflight, a
 * website answering instead of a server says so (never the page's HTML), and an address that cannot be
 * reached says so.
 */
export function explainMcpConnectError(message: string, serverName?: string, url?: string, httpStatus?: number): string {
  const name = serverName || 'This server';
  let host = '';
  try {
    host = url ? new URL(url).hostname : '';
  } catch {
    // no host to name
  }
  if (isWebPageReply(message)) {
    const status = /\b(4\d\d|5\d\d)\b/.exec(message.replace(/<[^>]*>/g, ' '))?.[1];
    return `${name}'s address${host ? ` (${host})` : ''} is a web page, not an app server${status ? ` (HTTP ${status})` : ''}. Check the server address in its settings.`;
  }
  if (isUnreachable(message)) return `${name} could not be reached${host ? ` at ${host}` : ''}. Check your internet connection, VPN or firewall, then click Reconnect.`;
  if (/no access token provided/i.test(message)) return SIGN_IN_SUPABASE;
  if (/api key required/i.test(message)) return SIGN_IN_POSTMAN;
  if (httpStatus === 401 || isUnauthorizedMessage(message)) return signInGeneric(serverName);
  // Many servers refuse with a bare status and no words
  if (httpStatus && /endpoint:\s*$/i.test(message)) {
    return httpStatus >= 500
      ? `${name} is having a problem on its side (HTTP ${httpStatus}). Click Reconnect in a few minutes.`
      : `${name} refused the connection (HTTP ${httpStatus}). Check your account with them, then click Reconnect.`;
  }
  return message;
}

/** config.json wins. Otherwise a plugin that ships `disabled: true` stays off. Discovered plugins default on. */
export function pluginIsEnabled(entry: PluginConfigEntry | undefined, manifest: PluginManifest | null): boolean {
  if (entry && typeof entry.enabled === 'boolean') return entry.enabled;
  if (manifest?.disabled === true) return false;
  return true;
}

export function unsafeArchivePath(name: string): boolean {
  const normalized = name.replace(/\\/g, '/');
  // Also C:/… and C:… (a drive on Windows)
  if (normalized.startsWith('/') || normalized.includes('\0') || /^[a-z]:/i.test(normalized)) return true;
  return normalized.split('/').some((part) => part === '..');
}

export function agyHubId(scope: string, serverName: string): string {
  const slug = `${scope}__${serverName}`.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  return `agy-${slug}`.slice(0, 72);
}

export function mcpOptionId(kind: 'global' | 'plugin', name: string, server?: string): string {
  if (kind === 'global') return `global/${encodeURIComponent(name)}`;
  return server
    ? `plugin/${encodeURIComponent(name)}/${encodeURIComponent(server)}`
    : `plugin/${encodeURIComponent(name)}`;
}

export async function discoverAntigravityMcpOptions(roots: AntigravityMcpRoots = defaultAntigravityMcpRoots()): Promise<AntigravityMcpOption[]> {
  const specs = await loadConnectedAndCatalog(roots);
  return specs.options;
}

export async function antigravityHubSpecs(roots: AntigravityMcpRoots = defaultAntigravityMcpRoots()): Promise<AntigravityHubSpec[]> {
  const { specs } = await loadConnectedAndCatalog(roots);
  return specs;
}

export async function setAntigravityMcpConnected(
  id: string,
  connected: boolean,
  roots: AntigravityMcpRoots = defaultAntigravityMcpRoots(),
): Promise<{ ok: true } | { ok: false; error: string }> {
  const parsed = parseOptionId(id);
  if (!parsed || parsed.kind === 'global') {
    return { ok: false, error: 'That server is part of the global MCP config. Plugin servers connect from here.' };
  }
  if (!ID_RE.test(parsed.pluginId)) return { ok: false, error: 'Unknown plugin.' };

  return setAntigravityPluginConnected(parsed.pluginId, connected, roots);
}

/** Both MCP and CLI/skill plugins share Antigravity's archive installer and enabled map. */
export async function setAntigravityPluginConnected(
  pluginId: string,
  connected: boolean,
  roots: AntigravityMcpRoots = defaultAntigravityMcpRoots(),
): Promise<{ ok: true } | { ok: false; error: string }> {
  if (!ID_RE.test(pluginId)) return { ok: false, error: 'Unknown plugin.' };

  if (connected && !(await exists(pluginDir(roots, pluginId)))) {
    const failed = await installListedPlugin(roots, pluginId);
    if (failed) return { ok: false, error: failed };
  }

  if (!(await exists(pluginDir(roots, pluginId)))) {
    return { ok: false, error: 'That plugin is not installed.' };
  }

  await writePluginEnabled(roots, pluginId, connected);
  return { ok: true };
}

async function loadConnectedAndCatalog(roots: AntigravityMcpRoots): Promise<{ options: AntigravityMcpOption[]; specs: AntigravityHubSpec[] }> {
  const config = await readJson(path.join(roots.configDir, 'config.json'));
  const pluginConfig = (config?.plugins && typeof config.plugins === 'object' ? config.plugins : {}) as Record<string, PluginConfigEntry>;
  const options: AntigravityMcpOption[] = [];
  const specs: AntigravityHubSpec[] = [];
  const seenPlugins = new Set<string>();
  const listedPlugins = new Set<string>();

  const pluginRoot = path.join(roots.configDir, 'plugins');
  const dirs = await fs.readdir(pluginRoot, { withFileTypes: true }).catch(() => []);
  for (const dir of dirs) {
    if (!dir.isDirectory() || dir.name.startsWith('.') || !ID_RE.test(dir.name)) continue;
    const pluginId = dir.name;
    const manifest = await readJson<PluginManifest>(path.join(pluginRoot, pluginId, 'plugin.json'));
    const enabled = pluginIsEnabled(pluginConfig[pluginId], manifest);
    const servers = await readMcpServers(path.join(pluginRoot, pluginId));
    if (!servers.length) continue;
    seenPlugins.add(pluginId);
    const display = manifest?.displayName || manifest?.name || labelFromId(pluginId);
    const category = manifest?.category || 'MCP';
    for (const [serverName, raw] of servers) {
      const transport = serverTransport(raw);
      const needsSignIn = transport === 'http' && Boolean(signInBlocked(serverUrl(raw), stringMap(raw.headers), serverName));
      options.push({
        id: mcpOptionId('plugin', pluginId, serverName),
        name: servers.length === 1 ? display : `${display} · ${serverName}`,
        pluginId,
        serverName,
        category,
        transport,
        connected: enabled,
        installed: true,
        manageable: true,
        ...(needsSignIn ? { needsSignIn: true } : {}),
      });
      if (enabled && transport) {
        specs.push(await toSpec(
          agyHubId(pluginId, serverName),
          servers.length === 1 ? display : `${display} · ${serverName}`,
          raw,
          transport,
          `Antigravity plugin ${display}`,
          { roots, pluginId },
        ));
      }
    }
  }

  for (const entry of await readCatalog(roots)) {
    const pluginId = entry.plugin.name || '';
    if (!ID_RE.test(pluginId) || typeof entry.plugin.mcpServers !== 'string' || !entry.plugin.mcpServers) continue;
    if (seenPlugins.has(pluginId) || listedPlugins.has(pluginId)) continue;
    listedPlugins.add(pluginId);
    const installed = await exists(pluginDir(roots, pluginId));
    const manifest = installed ? await readJson<PluginManifest>(path.join(pluginDir(roots, pluginId), 'plugin.json')) : null;
    const enabled = installed && pluginIsEnabled(pluginConfig[pluginId], manifest);
    options.push({
      id: mcpOptionId('plugin', pluginId),
      name: entry.plugin.displayName || labelFromId(pluginId),
      pluginId,
      serverName: null,
      category: 'MCP',
      transport: null,
      connected: enabled,
      installed,
      manageable: true,
    });
  }

  for (const { name: serverName, raw } of await readGlobalMcpServers(roots)) {
    const builtin = NIMBUS_OWN_MCP_NAMES.has(serverName);
    const transport = serverTransport(raw);
    const needsSignIn = transport === 'http' && Boolean(signInBlocked(serverUrl(raw), stringMap(raw.headers), serverName));
    options.push({
      id: mcpOptionId('global', serverName),
      name: serverName === NIMBUS_HUB_MCP_NAME ? 'Nimbus Hub (servers added in Nimbus)' : builtin ? 'Nimbus Whole-OS Control' : serverName,
      pluginId: null,
      serverName,
      category: 'Global MCP',
      transport,
      connected: raw.disabled !== true,
      installed: true,
      manageable: false,
      ...(needsSignIn ? { needsSignIn: true } : {}),
    });
    if (!builtin && transport && raw.disabled !== true) {
      specs.push(await toSpec(agyHubId('global', serverName), serverName, raw, transport, 'Antigravity global MCP config'));
    }
  }

  options.sort((a, b) => Number(b.connected) - Number(a.connected) || a.name.localeCompare(b.name));
  return { options, specs };
}

function serverUrl(raw: RawMcpServer): string {
  return raw.url || raw.serverUrl || raw.httpUrl || '';
}

/**
 * Antigravity starts a plugin server with cwd and PLUGIN_ROOT set to the plugin
 * directory, and PLUGIN_DATA set to plugin_data/<id>. `agy-node` is not on PATH;
 * it is the Antigravity Helper binary launched as Node.
 */
async function toSpec(
  id: string,
  name: string,
  raw: RawMcpServer,
  transport: 'stdio' | 'http',
  description: string,
  plugin?: { roots: AntigravityMcpRoots; pluginId: string },
): Promise<AntigravityHubSpec> {
  const args = Array.isArray(raw.args) ? raw.args.filter((arg) => typeof arg === 'string') : [];
  const spec: AntigravityHubSpec = {
    id,
    name,
    transport,
    command: raw.command || '',
    args,
    url: serverUrl(raw),
    headers: stringMap(raw.headers),
    env: stringMap(raw.env),
    cwd: '',
    enabled: true,
    description,
  };
  // Some plugins ship a stand-in address ("https://not-setup/…") that the person has to replace
  const standIn = /^https?:\/\/not-?setup(\/|$)/i.test(spec.url);
  if (standIn) spec.url = '${MCP_SERVER_URL}';
  const setup = setupFields(spec, standIn ? [{ name: 'MCP_SERVER_URL', title: `${name} MCP server address`, description: 'Copy it from your account, starting with https://' }] : raw.variables);
  if (setup.length) spec.setup = setup;
  if (transport !== 'stdio' || !plugin) return spec;

  const dir = pluginDir(plugin.roots, plugin.pluginId);
  const dataDir = path.join(pluginDataRoot(plugin.roots), plugin.pluginId);
  await fs.mkdir(dataDir, { recursive: true }).catch(() => {});
  // "${PLUGIN_ROOT}/dist/server.mjs" as Antigravity writes it: fill in the real folders first
  const vars = { PLUGIN_ROOT: dir, PLUGIN_DATA: dataDir };
  const resolved = await resolveAgyNode(expandPluginVars(spec.command, vars), plugin.roots);
  spec.command = resolved.command;
  spec.cwd = dir;
  spec.args = await resolvePluginArgs(dir, args.map((arg) => expandPluginVars(arg, vars)));
  const env: Record<string, string> = {};
  for (const [key, value] of Object.entries(spec.env)) env[key] = expandPluginVars(value, vars);
  spec.env = {
    PLUGIN_ROOT: dir,
    PLUGIN_DATA: dataDir,
    ...env,
    ...resolved.env,
  };
  return spec;
}

function pluginDataRoot(roots: AntigravityMcpRoots): string {
  if (roots.pluginDataDir) return roots.pluginDataDir;
  const defaults = defaultAntigravityMcpRoots();
  if (path.resolve(roots.configDir) === path.resolve(defaults.configDir)) return defaults.pluginDataDir || path.join(os.homedir(), '.gemini', 'antigravity', 'plugin_data');
  return path.join(path.dirname(path.resolve(roots.configDir)), 'plugin_data');
}

/** Set on a server only Nimbus can start here; McpHub.bridgeTools hands its tools to the bots. */
export const NIMBUS_RUNS_IT = 'NIMBUS_RUNS_IT';

async function resolveAgyNode(command: string, roots: AntigravityMcpRoots): Promise<{ command: string; env: Record<string, string> }> {
  const base = path.basename(command).toLowerCase();
  if (base !== 'agy-node' && base !== 'agy-node.exe') return { command, env: {} };
  if (roots.agyNodePath) return { command: roots.agyNodePath, env: { ELECTRON_RUN_AS_NODE: '1' } };
  for (const candidate of roots.agyNodePath === null ? [] : agyNodeCandidates()) {
    if (await exists(candidate)) return { command: candidate, env: { ELECTRON_RUN_AS_NODE: '1' } };
  }
  // No Antigravity app: the engine has no agy-node either, so bots use the copy Nimbus runs
  return { command: 'node', env: { [NIMBUS_RUNS_IT]: '1' } };
}

/**
 * Antigravity's plugin placeholders: ${PLUGIN_ROOT} / ${PLUGIN_DATA} (also $PLUGIN_ROOT and %PLUGIN_ROOT%)
 * become the real folders. Unknown names are left as written. Paths come out with this platform's separators.
 */
export function expandPluginVars(text: string, vars: Record<string, string>): string {
  if (!text || !/PLUGIN_(ROOT|DATA)/.test(text)) return text;
  const out = text.replace(/\$\{(\w+)\}|\$(\w+)|%(\w+)%/g, (whole, a?: string, b?: string, c?: string) => vars[a || b || c || ''] ?? whole);
  return out === text ? text : path.normalize(out);
}

async function resolvePluginArgs(pluginDirPath: string, args: string[]): Promise<string[]> {
  const resolved: string[] = [];
  for (const arg of args) {
    if (!arg || path.isAbsolute(arg)) {
      resolved.push(arg);
      continue;
    }
    const abs = path.resolve(pluginDirPath, arg);
    resolved.push(await exists(abs) ? abs : arg);
  }
  return resolved;
}

function serverTransport(raw: RawMcpServer): 'stdio' | 'http' | null {
  if (raw.url || raw.serverUrl || raw.httpUrl) return 'http';
  if (raw.command) return 'stdio';
  return null;
}

function stringMap(value: unknown): Record<string, string> {
  if (!value || typeof value !== 'object') return {};
  const out: Record<string, string> = {};
  for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
    if (typeof item === 'string') out[key] = item;
  }
  return out;
}

export async function readMcpServers(pluginDirPath: string): Promise<[string, RawMcpServer][]> {
  const candidates = [
    path.join(pluginDirPath, 'mcp_config.json'),
    path.join(pluginDirPath, '.antigravity-plugin', 'mcp_config.json'),
    path.join(pluginDirPath, 'gemini-extension.json'),
    path.join(pluginDirPath, 'mcp.json'),
    path.join(pluginDirPath, '.mcp.json'),
  ];
  for (const file of candidates) {
    const servers = await readServerMap(file);
    if (servers.length) return servers;
  }
  return [];
}

async function readServerMap(file: string): Promise<[string, RawMcpServer][]> {
  const json = await readJson<{ mcpServers?: Record<string, RawMcpServer | null> }>(file);
  const map = json?.mcpServers;
  if (!map || typeof map !== 'object') return [];
  return Object.entries(map).filter((entry): entry is [string, RawMcpServer] => Boolean(entry[1]) && typeof entry[1] === 'object');
}

/** Every listed plugin. When Nimbus and Antigravity both have a list, the one Google changed last is used. */
export async function readCatalog(roots: AntigravityMcpRoots): Promise<CatalogEntry[]> {
  const lists = new Map<string, { at: number; plugins: MarketplacePlugin[] }>();
  for (const root of [roots.ownListDir, roots.marketplaceDir]) {
    if (!root) continue;
    for (const dir of await fs.readdir(root, { withFileTypes: true }).catch(() => [])) {
      if (!dir.isDirectory()) continue;
      const folder = path.join(root, dir.name);
      const json = await readJson<{ name?: string; plugins?: MarketplacePlugin[] }>(path.join(folder, 'marketplace.json'));
      if (!Array.isArray(json?.plugins)) continue;
      const marketplace = json.name || dir.name;
      const at = await listDate(folder);
      const have = lists.get(marketplace);
      if (!have || at > have.at) lists.set(marketplace, { at, plugins: json.plugins });
    }
  }
  return [...lists].flatMap(([marketplace, { plugins }]) =>
    plugins.filter((plugin) => plugin && typeof plugin.name === 'string').map((plugin) => ({ marketplace, plugin })));
}

async function findCatalogEntry(roots: AntigravityMcpRoots, pluginId: string): Promise<CatalogEntry | null> {
  const entries = await readCatalog(roots);
  return entries.find((entry) => entry.plugin.name === pluginId) || null;
}

/** Thrown when a download is not the file the list describes. */
class StaleListError extends Error {}

/** A list checked this recently is good enough to install from. */
const FRESH_FOR_INSTALL_MS = 60_000;

/**
 * Installs a plugin from an up-to-date list. Google replaces archives in place, so a file that does not
 * match means the list just changed: look again once, then say so. Returns what went wrong, or null.
 */
async function installListedPlugin(roots: AntigravityMcpRoots, pluginId: string): Promise<string | null> {
  const refresh = (maxAgeMs: number) => roots.ownListDir
    ? refreshPluginLists(roots.ownListDir, { maxAgeMs, fetchImpl: roots.fetchImpl })
    : Promise.resolve({ ok: true, changed: false });
  let list = await refresh(FRESH_FOR_INSTALL_MS);
  for (let last = false; ; last = true) {
    const entry = await findCatalogEntry(roots, pluginId);
    if (!entry) return list.ok ? 'That connector is no longer offered by Google.' : 'Could not load the list of connectors. Check your internet connection and try again.';
    try {
      await installCatalogPlugin(roots, entry);
      return null;
    } catch (err) {
      if (!(err instanceof StaleListError)) return err instanceof Error ? err.message : 'Could not install that plugin.';
      if (!last) {
        list = await refresh(0);
        continue;
      }
      const name = entry.plugin.displayName || labelFromId(pluginId);
      return list.ok
        ? `${name} is being updated by its maker right now, so nothing was installed. Try again in a few minutes.`
        : `Could not check that the download of ${name} is the real one, so nothing was installed. Check your internet connection and try again.`;
    }
  }
}

export function allowedPluginArchiveUrl(raw: string): boolean {
  try {
    const url = new URL(raw);
    return url.protocol === 'https:' && (url.hostname === 'gstatic.com' || url.hostname.endsWith('.gstatic.com'));
  } catch {
    return false;
  }
}

async function installCatalogPlugin(roots: AntigravityMcpRoots, entry: CatalogEntry): Promise<void> {
  const source = entry.plugin.source;
  const pluginId = entry.plugin.name || '';
  if (!source || source.type !== 'archive' || !source.url || !source.sha256) {
    throw new Error('Antigravity did not publish an archive for that plugin.');
  }
  if (!allowedPluginArchiveUrl(source.url)) throw new Error('That plugin archive is not on Antigravity\'s download host.');
  const dest = pluginDir(roots, pluginId);
  const tmp = path.join(os.tmpdir(), `nimbus-plugin-${crypto.randomBytes(6).toString('hex')}.zip`);
  try {
    const res = await (roots.fetchImpl ?? fetch)(source.url, { redirect: 'manual', signal: AbortSignal.timeout(DOWNLOAD_TIMEOUT_MS) }).catch((err: Error) => {
      throw new Error(err.name === 'TimeoutError' ? 'The download took too long. Try again.' : 'The download did not start. Check your internet connection and try again.');
    });
    if (res.status >= 300 && res.status < 400) throw new Error('The plugin download redirected.');
    if (!res.ok) throw new Error(`The plugin download failed (${res.status}).`);
    const bytes = Buffer.from(await res.arrayBuffer());
    if (bytes.length > ARCHIVE_BYTES_MAX) throw new Error('That plugin archive is too large.');
    const digest = crypto.createHash('sha256').update(bytes).digest('hex');
    if (digest !== source.sha256.toLowerCase()) throw new StaleListError('The download is not the file the list describes.');
    await fs.writeFile(tmp, bytes);
    await extractPluginArchive(tmp, dest);
    if (!(await exists(path.join(dest, 'plugin.json')))) throw new Error('That archive has no plugin.json.');
    if (entry.plugin.mcpServers && !(await readMcpServers(dest)).length) throw new Error('That plugin has no MCP server.');
    await writePluginEnabled(roots, pluginId, true, {
      id: `${entry.marketplace}/plugin/${pluginId}`,
      marketplace: entry.marketplace,
      version: entry.plugin.version || '',
    });
  } catch (err) {
    await fs.rm(dest, { recursive: true, force: true }).catch(() => {});
    throw err;
  } finally {
    await fs.rm(tmp, { force: true }).catch(() => {});
  }
}

/**
 * Windows's own tar (bsdtar, reads zip). Git for Windows puts GNU tar on the PATH, which cannot read a
 * zip and takes C:\\… for a remote host, so the PATH one is never used there.
 */
export function tarProgram(platform: NodeJS.Platform = process.platform, env: NodeJS.ProcessEnv = process.env): string {
  return platform === 'win32' ? path.win32.join(env.SystemRoot || env.windir || 'C:\\Windows', 'System32', 'tar.exe') : 'tar';
}

/** Extract a plugin zip. Rejects absolute paths and `..` before writing. */
export async function extractPluginArchive(zipPath: string, destDir: string): Promise<void> {
  const tar = tarProgram();
  const listed = await execFileAsync(tar, ['-tf', zipPath], { timeout: 20000, maxBuffer: 4 * 1024 * 1024 });
  const names = listed.stdout.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  const unsafe = names.find(unsafeArchivePath);
  if (unsafe) throw new Error('The plugin archive contains an unsafe path.');
  await fs.rm(destDir, { recursive: true, force: true });
  await fs.mkdir(destDir, { recursive: true });
  await execFileAsync(tar, ['-xf', zipPath, '-C', destDir], { timeout: 30000 });
  await hoistPluginRoot(destDir);
}

async function hoistPluginRoot(destDir: string): Promise<void> {
  if (await exists(path.join(destDir, 'plugin.json'))) return;
  const children = await fs.readdir(destDir, { withFileTypes: true });
  const dirs = children.filter((child) => child.isDirectory() && !child.name.startsWith('.'));
  if (dirs.length !== 1) return;
  const nested = path.join(destDir, dirs[0].name);
  if (!(await exists(path.join(nested, 'plugin.json')))) return;
  for (const child of await fs.readdir(nested)) {
    await fs.rename(path.join(nested, child), path.join(destDir, child));
  }
  await fs.rmdir(nested).catch(() => {});
}

async function writePluginEnabled(
  roots: AntigravityMcpRoots,
  pluginId: string,
  enabled: boolean,
  installedFrom?: { id: string; marketplace: string; version: string },
): Promise<void> {
  const file = path.join(roots.configDir, 'config.json');
  const json = (await readJson<Record<string, unknown>>(file)) || {};
  const plugins = (json.plugins && typeof json.plugins === 'object' ? json.plugins : {}) as Record<string, PluginConfigEntry>;
  const prev = plugins[pluginId] && typeof plugins[pluginId] === 'object' ? plugins[pluginId] : {};
  plugins[pluginId] = {
    ...prev,
    enabled,
    ...(installedFrom && !prev.installedFrom ? { installedFrom } : {}),
  };
  json.plugins = plugins;
  await fs.mkdir(roots.configDir, { recursive: true });
  const tmp = path.join(roots.configDir, `.config.json.nimbus-${crypto.randomBytes(4).toString('hex')}`);
  await fs.writeFile(tmp, JSON.stringify(json, null, 2) + '\n', 'utf8');
  await renameRetrying(tmp, file, { tries: 40 }); // Antigravity reads it often: up to ~7 s
}

function parseOptionId(id: string): { kind: 'global'; name: string } | { kind: 'plugin'; pluginId: string; serverName: string | null } | null {
  const parts = id.split('/');
  if (parts[0] === 'global' && parts.length === 2) return { kind: 'global', name: safeDecode(parts[1]) };
  if (parts[0] === 'plugin' && (parts.length === 2 || parts.length === 3)) {
    return { kind: 'plugin', pluginId: safeDecode(parts[1]), serverName: parts.length === 3 ? safeDecode(parts[2]) : null };
  }
  return null;
}

function safeDecode(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

function pluginDir(roots: AntigravityMcpRoots, pluginId: string): string {
  return path.join(roots.configDir, 'plugins', pluginId);
}

function labelFromId(id: string): string {
  return id.replace(/[-_]+/g, ' ').replace(/\b\w/g, (char) => char.toUpperCase());
}

async function exists(file: string): Promise<boolean> {
  try {
    await fs.access(file);
    return true;
  } catch {
    return false;
  }
}

async function readJson<T = any>(file: string): Promise<T | null> {
  try {
    return JSON.parse(await fs.readFile(file, 'utf8')) as T;
  } catch {
    return null;
  }
}

/** Read both locations used by Antigravity; config/ takes precedence for duplicate names. */
export async function readGlobalMcpServers(roots: AntigravityMcpRoots) {
  const found = new Map<string, { name: string; raw: RawMcpServer; file: string }>();
  for (const file of [path.join(roots.configDir, 'mcp_config.json'), path.join(roots.configDir, '..', 'antigravity', 'mcp_config.json')]) {
    for (const [name, raw] of await readServerMap(file)) {
      if (!found.has(name)) found.set(name, { name, raw, file });
    }
  }
  return [...found.values()];
}

export async function setAntigravityGlobalMcpConnected(name: string, enabled: boolean, roots: AntigravityMcpRoots) {
  if (NIMBUS_OWN_MCP_NAMES.has(name)) return { ok: false, error: 'Nimbus manages this server.' };
  const servers = (await readGlobalMcpServers(roots)).filter((server) => server.name === name);
  if (!servers.length) return { ok: false, error: 'Unknown MCP server.' };
  // Update duplicate definitions too, so the other config cannot silently turn it back on.
  for (const file of [path.join(roots.configDir, 'mcp_config.json'), path.join(roots.configDir, '..', 'antigravity', 'mcp_config.json')]) {
    const json = await readJson(file);
    if (!json?.mcpServers || !Object.hasOwn(json.mcpServers, name)) continue;
    json.mcpServers[name].disabled = !enabled;
    const tmp = `${file}.nimbus-${crypto.randomBytes(4).toString('hex')}`;
    await fs.writeFile(tmp, JSON.stringify(json, null, 2) + '\n', 'utf8');
    await renameRetrying(tmp, file, { tries: 40 }); // Antigravity reads it often: up to ~7 s
  }
  return { ok: true };
}
