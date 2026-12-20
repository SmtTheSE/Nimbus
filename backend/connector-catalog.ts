import fs from 'node:fs/promises';
import path from 'node:path';
import type { ConnectorCatalogEntry } from '../src/types.ts';
import type { NimbusStore } from './store.ts';
import type { McpHub, McpServerSnapshot } from './mcp-hub.ts';
import {
  agyHubId, allowedPluginArchiveUrl, defaultAntigravityMcpRoots,
  NIMBUS_OWN_MCP_NAMES, pluginIsEnabled, readCatalog, readGlobalMcpServers, readMcpServers, signInBlocked,
  setAntigravityGlobalMcpConnected, setAntigravityPluginConnected,
  type AntigravityMcpRoots,
} from './antigravity-mcp.ts';
import { refreshPluginLists } from './plugin-list.ts';
import { pickLogoField, resolveConnectorLogo } from './connector-logo.ts';
import { pluginAuthState, type PluginAuthProvider } from '../shared/plugin-auth.ts';

async function json(file: string): Promise<Record<string, any> | null> {
  try { return JSON.parse(await fs.readFile(file, 'utf8')); } catch { return null; }
}

function summary(text: string): string {
  const line = text.replace(/\s+/g, ' ').trim();
  return line.length > 90 ? `${line.slice(0, 89).trimEnd()}…` : line;
}

function sectionFor(marketplace: string, name: string, keywords: string[]): string {
  const words = `${name} ${keywords.join(' ')}`.toLowerCase();
  if (/\b(science|scientific|biology|chemistry|physics|genomics|spectrometry|robotics|research|elephant-goldfish)\b/.test(words)) return 'Science';
  if (/\b(google|gmail|gsheets|gcalendar|gdrive|gdocs|gslides|gchat|gmeet|gtasks|gcontacts|gforms|gkeep)\b/.test(words)) return 'Google';
  if (/\b(developer|development|cloud|gcp|aws|azure|database|sql|github|gitlab|code|coding|kubernetes|devops)\b/.test(words)) return 'Developer tools';
  return /partner/i.test(marketplace) ? 'Partners' : 'Developer tools';
}

function liveStatus(server: McpServerSnapshot): ConnectorCatalogEntry['status'] {
  if (!server.enabled) return 'off';
  if (server.needsSignIn || server.needsSetup) return 'needs-sign-in';
  if (server.status === 'error') return 'error';
  return server.status === 'connected' ? 'connected' : 'off';
}

type LogoJob = { id: string; raw: string; fallback: string | null; dir: string };

/** Disk-only catalog reads. Logo work never holds up IPC, including the first cold read. */
export class ConnectorCatalog {
  private readonly store: Pick<NimbusStore, 'getState' | 'upsertMcpServer' | 'dataDir'>;
  private readonly hub: Pick<McpHub, 'getSnapshot' | 'connectServer' | 'disconnectServer' | 'syncAntigravityMcps'>;
  private readonly roots: AntigravityMcpRoots;
  private readonly updated: () => void;
  private readonly logoOptions: { cacheDir: string; fetchImpl?: typeof fetch };
  private readonly logos = new Map<string, string>();
  private readonly attempted = new Map<string, number>();
  private readonly queue: LogoJob[] = [];
  private active = 0;
  private mutations: Promise<unknown> = Promise.resolve();
  /**
   * Antigravity plugins' sign-in state from the running engine (null: not known). Plugins such as Google
   * Slides sign in through the engine, not MCP, so this is how a connected but signed-out one shows.
   */
  pluginAuth: (() => Promise<PluginAuthProvider[] | null>) | null = null;
  /**
   * Google plugins a Google account in Nimbus covers (google-accounts.ts). The bot reaches those through
   * Nimbus's own sign-in, so the engine's sign-in for them does not decide the row.
   */
  googleApps: (() => Iterable<string>) | null = null;
  /** Looks again while the engine has not said which plugins are signed in (it is starting up). */
  private authRetry: ReturnType<typeof setTimeout> | null = null;
  private authTries = 0;
  /** How often, and how far apart (tests make it short). */
  authRetryMs = 5_000;
  authRetries = 24;

  constructor(
    store: Pick<NimbusStore, 'getState' | 'upsertMcpServer' | 'dataDir'>,
    hub: Pick<McpHub, 'getSnapshot' | 'connectServer' | 'disconnectServer' | 'syncAntigravityMcps'>,
    updated: () => void,
    roots = defaultAntigravityMcpRoots(),
    fetchImpl?: typeof fetch,
  ) {
    this.store = store;
    this.hub = hub;
    this.updated = updated;
    this.roots = roots;
    this.logoOptions = { cacheDir: path.join(store.dataDir, 'logo-cache'), fetchImpl };
  }

  async get(): Promise<ConnectorCatalogEntry[]> {
    await this.freshList();
    const [catalog, config, dirs, globals, auth] = await Promise.all([
      readCatalog(this.roots), json(path.join(this.roots.configDir, 'config.json')),
      fs.readdir(path.join(this.roots.configDir, 'plugins'), { withFileTypes: true }).catch(() => []),
      readGlobalMcpServers(this.roots),
      this.pluginAuth ? this.pluginAuth().catch(() => null) : null,
    ]);
    this.lookAgainForAuth(auth);
    const google = new Set(this.googleApps ? (() => { try { return [...this.googleApps!()]; } catch { return []; } })() : []);
    const installed = new Set(dirs.filter((d) => d.isDirectory() && /^[A-Za-z0-9][A-Za-z0-9._-]{0,80}$/.test(d.name)).map((d) => d.name));
    const entries = new Map(catalog.filter(({ plugin }) => /^[A-Za-z0-9][A-Za-z0-9._-]{0,80}$/.test(plugin.name || '')).map((entry) => [entry.plugin.name!, entry]));
    for (const id of installed) if (!entries.has(id)) entries.set(id, { marketplace: '', plugin: { name: id } });
    const live = new Map(this.hub.getSnapshot().servers.map((server) => [server.id, server]));
    const represented = new Set<string>();
    const result = await Promise.all([...entries].map(async ([pluginId, { marketplace, plugin }]): Promise<ConnectorCatalogEntry> => {
      const dir = path.join(this.roots.configDir, 'plugins', pluginId);
      const [manifest, servers] = installed.has(pluginId)
        ? await Promise.all([json(path.join(dir, 'plugin.json')), readMcpServers(dir)]) : [null, []] as const;
      const name = plugin.displayName || manifest?.displayName || pluginId;
      const details = plugin.description || manifest?.description || '';
      const keywords = (plugin.keywords || manifest?.keywords || []).filter((word: unknown): word is string => typeof word === 'string');
      const enabled = installed.has(pluginId) && pluginIsEnabled(config?.plugins?.[pluginId], manifest);
      let status: ConnectorCatalogEntry['status'] = !installed.has(pluginId) ? 'available' : enabled ? 'connected' : 'off';
      if (enabled && auth && pluginAuthState(auth, pluginId) === 'needs-sign-in' && !google.has(pluginId)) status = 'needs-sign-in';
      for (const [serverName, raw] of servers) {
        const hubId = agyHubId(pluginId, serverName);
        represented.add(hubId);
        // Nimbus's own copy decides only when bots use it: Antigravity's engine runs its own copy (with its
        // own sign-in and PATH) unless Nimbus holds this server's sign-in (McpHub.bridgeTools)
        const server = live.get(hubId);
        const hubDecides = Boolean(server?.signIn || server?.setup?.length);
        const url = raw.url || raw.serverUrl || raw.httpUrl || '';
        // It cannot start anywhere until the person fills in its address or key
        if (enabled && server?.needsSetup) status = 'needs-sign-in';
        else if (enabled && server?.needsSignIn && hubDecides) status = 'needs-sign-in';
        else if (enabled && server?.status === 'error' && status !== 'needs-sign-in' && (hubDecides || (!server.needsSignIn && !server.missingProgram))) status = 'error';
        else if (enabled && (!server || !hubDecides) && url && signInBlocked(url, raw.headers, name)) status = 'needs-sign-in';
      }
      const source = plugin.source;
      const connectable = installed.has(pluginId) || Boolean(source?.type === 'archive' && source.url && allowedPluginArchiveUrl(source.url) && /^[a-f0-9]{64}$/i.test(source.sha256 || ''));
      const id = `agy:${pluginId}`;
      const rawLogo = pickLogoField(manifest) || pickLogoField(plugin);
      if (rawLogo) this.queueLogo({ id, raw: rawLogo, fallback: pickLogoField(plugin), dir });
      return { id, name, description: summary(details), details, keywords, source: 'antigravity', status, connectable,
        section: status === 'connected' ? 'Connected' : sectionFor(marketplace, name, [...keywords, plugin.category || manifest?.category || '']),
        ...(this.logos.has(id) ? { logo: this.logos.get(id) } : {}),
        ...(plugin.homepage || manifest?.homepage ? { homepage: plugin.homepage || manifest?.homepage } : {}),
      };
    }));
    for (const { name, raw } of globals) {
      if (name === 'nimbus-os-control') continue;
      const hubId = agyHubId('global', name);
      represented.add(hubId);
      const server = live.get(hubId);
      // Not running in Nimbus yet: "on" until a connect says otherwise, but a missing sign-in shows at once
      const status = raw.disabled ? 'off' : server ? liveStatus(server) : signInBlocked(raw.url || raw.serverUrl || raw.httpUrl || '', raw.headers, name) ? 'needs-sign-in' : 'connected';
      result.push({ id: `mcp:${hubId}`, name, description: 'MCP server from Antigravity', keywords: ['mcp'], source: 'mcp', status,
        connectable: !NIMBUS_OWN_MCP_NAMES.has(name), section: status === 'connected' ? 'Connected' : 'Developer tools' });
    }
    for (const server of live.values()) {
      if (represented.has(server.id) || server.id === 'nimbus-os-control') continue;
      const status = liveStatus(server);
      result.push({ id: `mcp:${server.id}`, name: server.name, description: summary(server.description || 'Custom MCP server'),
        details: server.description || 'Custom MCP server',
        keywords: ['mcp'], source: 'mcp', status, connectable: !server.builtin, section: status === 'connected' ? 'Connected' : 'Developer tools' });
    }
    const builtin = live.get('nimbus-os-control');
    const status = builtin ? liveStatus(builtin) : 'off';
    result.push({ id: 'builtin:nimbus-os-control', name: 'Nimbus OS Control', description: 'Control your computer, apps and files',
      keywords: ['computer', 'files', 'desktop'], source: 'builtin', status, connectable: false, section: status === 'connected' ? 'Connected' : 'Developer tools' });
    return result.sort((a, b) => Number(b.status === 'connected') - Number(a.status === 'connected') || a.name.localeCompare(b.name));
  }

  /** Looks for a newer plugin list behind the open screen; waits for it only when there is no list yet. */
  private async freshList(): Promise<void> {
    if (!this.roots.ownListDir) return;
    const look = refreshPluginLists(this.roots.ownListDir, { fetchImpl: this.roots.fetchImpl }).catch(() => ({ ok: false, changed: false }));
    if (!(await readCatalog(this.roots)).length) { await look; return; }
    void look.then(({ changed }) => { if (changed) this.updated(); });
  }

  /**
   * The engine says nothing about plugin sign-ins until it is up, so a fresh launch would show every
   * plugin as fine. Until it answers, look again every few seconds and refresh the list when it does.
   */
  private lookAgainForAuth(auth: PluginAuthProvider[] | null): void {
    if (auth || !this.pluginAuth) {
      this.authTries = 0;
      return;
    }
    if (this.authRetry || this.authTries >= this.authRetries) return;
    this.authTries++;
    this.authRetry = setTimeout(() => {
      this.authRetry = null;
      void (this.pluginAuth?.() ?? Promise.resolve(null)).catch(() => null).then((next) => {
        if (next) {
          this.authTries = 0;
          this.updated();
        } else this.lookAgainForAuth(null);
      });
    }, this.authRetryMs);
    this.authRetry.unref?.();
  }

  /** Stops looking again (app quit, tests). */
  dispose(): void {
    if (this.authRetry) clearTimeout(this.authRetry);
    this.authRetry = null;
  }

  private queueLogo(job: LogoJob) {
    const key = `${job.id}:${job.raw}`;
    if (this.logos.has(job.id) || Date.now() - (this.attempted.get(key) || 0) < 60_000) return;
    // Marketplace logos use the same trusted download host as plugin archives.
    if (/^https?:/i.test(job.raw) && !allowedPluginArchiveUrl(job.raw)) return;
    this.attempted.set(key, Date.now());
    this.queue.push(job);
    this.pumpLogos();
  }

  private pumpLogos() {
    while (this.active < 6 && this.queue.length) {
      const job = this.queue.shift()!;
      this.active++;
      void resolveConnectorLogo(job.raw, job.dir, this.logoOptions).then(async (logo) => {
        if (!logo && job.fallback && job.fallback !== job.raw && allowedPluginArchiveUrl(job.fallback)) {
          logo = await resolveConnectorLogo(job.fallback, job.dir, this.logoOptions);
        }
        if (logo) { this.logos.set(job.id, logo); this.updated(); }
      }).catch(() => {}).finally(() => { this.active--; this.pumpLogos(); });
    }
  }

  setConnected(id: string, enabled: boolean): Promise<{ ok: boolean; error?: string; needsRestart?: boolean }> {
    const operation = this.mutations.then(() => this.change(id, enabled));
    this.mutations = operation.catch(() => {});
    return operation;
  }

  private async change(id: string, enabled: boolean): Promise<{ ok: boolean; error?: string; needsRestart?: boolean }> {
    try {
      const entry = (await this.get()).find((item) => item.id === id);
      if (!entry?.connectable) return { ok: false, error: 'Open this connector in Antigravity.' };
      if (entry.source === 'antigravity') {
        const pluginId = id.slice(4);
        const result = await setAntigravityPluginConnected(pluginId, enabled, this.roots);
        if (!result.ok) return result;
        const servers = await readMcpServers(path.join(this.roots.configDir, 'plugins', pluginId));
        if (servers.length) await this.hub.syncAntigravityMcps();
        this.updated();
        return { ok: true, needsRestart: servers.length === 0 };
      }
      const serverId = id.slice(4);
      const global = (await readGlobalMcpServers(this.roots)).find((server) => agyHubId('global', server.name) === serverId);
      if (global) {
        const result = await setAntigravityGlobalMcpConnected(global.name, enabled, this.roots);
        if (!result.ok) return result;
        await this.hub.syncAntigravityMcps();
      } else {
        const server = this.store.getState().mcpServers.find((item) => item.id === serverId);
        if (!server || server.builtin) return { ok: false, error: 'Unknown MCP server.' };
        const next = this.store.upsertMcpServer({ ...server, enabled });
        if (enabled) await this.hub.connectServer(next);
        else await this.hub.disconnectServer(serverId);
      }
      this.updated();
      return { ok: true };
    } catch (err) { return { ok: false, error: err instanceof Error ? err.message : 'Could not update that connector.' }; }
  }
}
