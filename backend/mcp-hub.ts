import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { EventEmitter } from 'node:events';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import type { Transport } from '@modelcontextprotocol/sdk/shared/transport.js';
import type { Tool } from '@modelcontextprotocol/sdk/types.js';
// @ts-ignore -- mcp-server/ stays plain JS without declarations; typed locally below.
import { classifyToolRisk as classifyToolRiskJs, requiresApproval as requiresApprovalJs } from '../mcp-server/tool-risk.mjs';
import { nodeRuntime, projectRoot } from '../shared/paths.ts';
import { classifyMcpCall, decide, loadPolicy, audit } from '../mcp-server/permissions.mjs';
import { isAutonomous } from '../mcp-server/autonomous.mjs';
import { readSignInPause } from '../mcp-server/sign-in-pause.mjs';
import { getDataDir } from './store.ts';
import type { McpServerConfig, McpServerInput, NimbusStore, SafetyMode } from './store.ts';
import { NIMBUS_OWN_MCP_NAMES, antigravityHubSpecs, explainMcpConnectError, httpAuthForConnect, isUnauthorizedMessage, NIMBUS_RUNS_IT } from './antigravity-mcp.ts';
import { McpCredentialVault, NimbusOAuthProvider, accountUrl, credentialKey, SignInNeededError, bearerHeader, hasAuthHeader, signInWithBrowser } from './mcp-auth.ts';
import type { SignInResult } from './mcp-auth.ts';
import { ghCliToken, githubClientId, githubDeviceSignIn, githubLoginOf, GITHUB_TOKEN_PAGE, GITHUB_TOKEN_STEPS, isGithubMcpUrl, withGithubToolsets } from './github-token.ts';
import { fillServer, missingFields, setupText } from '../shared/mcp-setup.ts';
import { isMissingProgramError, missingProgramMessage, resolveLaunch } from './command-path.ts';

/** Nimbus's own Node: the app binary run as Node under Electron, or this Node otherwise. Always present. */
function bundledNode(): { command: string; env: Record<string, string> } {
  return process.versions.electron ? { command: process.execPath, env: { ELECTRON_RUN_AS_NODE: '1' } } : { command: process.execPath, env: {} };
}

/** Child env with one PATH key (Windows spells it Path; two keys would hide ours). */
function launchEnv(parts: Array<Record<string, string | undefined>>): Record<string, string> {
  const env: Record<string, string> = {};
  for (const part of parts) for (const [k, v] of Object.entries(part)) if (typeof v === 'string') env[k] = v;
  const pathValue = parts.map((p) => p.PATH).filter(Boolean).pop();
  for (const key of Object.keys(env)) if (key.toUpperCase() === 'PATH') delete env[key];
  if (pathValue) env.PATH = pathValue;
  return env;
}

export type ToolRisk = 'safe' | 'guarded';
type ToolAnnotations = Tool['annotations'];

const classifyToolRisk: (toolName: string, annotations?: ToolAnnotations) => ToolRisk = classifyToolRiskJs;
const requiresApproval: (safetyMode: SafetyMode, toolName: string, annotations?: ToolAnnotations) => boolean = requiresApprovalJs;

import { FIGMA_DESKTOP_URL, FIGMA_TOKEN_MCP_PATH, FIGMA_TOKEN_PAGE, FIGMA_TOKEN_STEPS, figmaDesktopUp, figmaLoginOf, isFigmaMcpUrl, registrationRefused } from './figma.ts';

const BUILTIN_OS_MCP_PATH = path.join(projectRoot(), 'mcp-server', 'os-control-mcp.mjs');

/** An MCP tool as listed by its server, tagged with where it lives and how risky it is. */
export type HubTool = Tool & {
  serverId: string;
  serverName: string;
  fullName: string;
  risk: ToolRisk;
};

export type ConnectionStatus = 'connecting' | 'connected' | 'error';

/** A hub tool as the Nimbus Hub bridge offers it to the bot engine. */
export interface BridgeTool {
  /** Engine-safe name: letters, digits, _ and -, at most 64 characters, unique. */
  name: string;
  serverId: string;
  serverName: string;
  toolName: string;
  description: string;
  inputSchema: Tool['inputSchema'];
  annotations?: Tool['annotations'];
}

/**
 * The bridged name for one tool. Gemini-family engines accept ^[A-Za-z0-9_-]{1,64}$, so anything else
 * becomes "_", and a long name keeps its start plus a short hash so two tools never collide.
 */
export function bridgeToolName(serverId: string, toolName: string): string {
  const raw = `${serverId}__${toolName}`;
  const safe = raw.replace(/[^A-Za-z0-9_-]/g, '_');
  if (safe.length <= 64 && safe === raw) return safe;
  const hash = crypto.createHash('sha256').update(raw).digest('hex').slice(0, 8);
  return safe.length <= 55 ? `${safe}_${hash}` : `${safe.slice(0, 55)}_${hash}`;
}

export interface McpConnection {
  client: Client | null;
  transport: Transport | null;
  status: ConnectionStatus;
  error?: string;
  /** The server answered 401: a sign-in or token would fix it. */
  needsSignIn?: boolean;
  /** It needs values from the person first (an address, a key). */
  needsSetup?: boolean;
  /** The program the server runs is not on this computer (or not on Nimbus's PATH). */
  missingProgram?: boolean;
  /** A dropped line or a server having trouble, not something the person has to fix. */
  transient?: boolean;
  /** Runs on Nimbus's own Node because the computer has none, so the engine cannot start it. */
  ownRuntime?: boolean;
  /** Set while Nimbus itself closes it, so the close is not taken for a crash. */
  closing?: boolean;
  tools: HubTool[];
  /** The account the server is signed in as (GitHub: the login), when it says. */
  account?: { name: string; avatar?: string };
}

/** The HTTP status a remote server answered with, when the SDK's error carries one. */
export function httpStatusOf(err: unknown): number | undefined {
  const code = (err as { code?: unknown } | null)?.code;
  return typeof code === 'number' && code >= 400 && code < 600 ? code : undefined;
}

/** A refusal a sign-in would fix. Servers word it any way they like (or not at all), so the 401 itself decides. */
export function isSignInError(err: unknown): boolean {
  return err instanceof SignInNeededError || (err as Error | null)?.name === 'UnauthorizedError' || httpStatusOf(err) === 401
    || isUnauthorizedMessage((err as Error | null)?.message || String(err));
}

/** A call that failed because the connection is gone, not because the tool said no. */
export function isConnectionLost(err: unknown): boolean {
  const code = (err as { code?: unknown } | null)?.code;
  const message = (err as Error | null)?.message || String(err);
  return code === -32000 || /connection closed|not connected|ECONNREFUSED|ECONNRESET|EPIPE|socket hang up|fetch failed/i.test(message);
}

/** Trouble that usually passes by itself: no network, a dropped line, a server that is busy or down. */
export function isTransientError(err: unknown): boolean {
  const status = httpStatusOf(err);
  if (status) return status >= 500 || status === 429 || status === 408;
  return isConnectionLost(err) || /ENOTFOUND|EAI_AGAIN|ETIMEDOUT|ENETUNREACH|EHOSTUNREACH|timed? ?out/i.test((err as Error | null)?.message || String(err));
}

/** What a row says once a connected server stops answering. */
export function stoppedMessage(serverName: string): string {
  return `${serverName} stopped answering. Nimbus is trying again, or click Reconnect.`;
}

export type ApprovalDecision = 'allow' | 'allow_session' | 'deny';

/** A tool call waiting for the user's OK (what the UI sees; `resolve` stays inside the hub). */
export interface McpApprovalRequest {
  id: string;
  serverId: string;
  toolName: string;
  args: Record<string, unknown>;
  risk: ToolRisk;
  agentName: string;
  createdAt: string;
}

interface PendingApproval extends McpApprovalRequest {
  resolve: (decision: ApprovalDecision | 'expired') => void;
  timer?: ReturnType<typeof setTimeout>;
}

export const DEFAULT_APPROVAL_MINUTES = 30;

/** How long an approval card waits for an answer: settings.approvalTimeoutMinutes, 1 minute to 1 day (default 30). */
export function approvalTimeoutMinutes(settings: { approvalTimeoutMinutes?: unknown } | undefined): number {
  const n = Number(settings?.approvalTimeoutMinutes);
  if (!Number.isFinite(n) || n <= 0) return DEFAULT_APPROVAL_MINUTES;
  return Math.min(24 * 60, Math.max(1, Math.round(n)));
}

/** What the bot (and so the user) is told when nobody answered in time: plainly not run, not "denied". */
export function expiredApprovalText(toolName: string, minutes: number): string {
  const span = minutes % 60 === 0 ? `${minutes / 60} hour${minutes === 60 ? '' : 's'}` : `${minutes} minute${minutes === 1 ? '' : 's'}`;
  return `Nobody answered the approval card for "${toolName}" within ${span}, so it was not run. Tell the user it expired and ask again when they are back.`;
}

export interface McpServerSnapshot extends McpServerConfig {
  status: ConnectionStatus | 'disabled' | 'disconnected';
  error: string | null;
  toolCount: number;
  tools: HubTool[];
  /** The server refused for lack of a sign-in. */
  needsSignIn: boolean;
  /** It needs values from the person first (its `setup` fields). */
  needsSetup: boolean;
  /** Names of the setup fields that have a value, never the values. */
  setupSaved: string[];
  /** The program the server runs is missing. */
  missingProgram: boolean;
  /** What Nimbus sends: a pasted token, a browser sign-in, or nothing. */
  signIn: 'token' | 'oauth' | null;
  /** Who it is signed in as (GitHub: the login and avatar), once connected. */
  signedInAs: { name: string; avatar?: string } | null;
}

export interface AntigravityExportSnippet {
  mcpServers: Record<string, { command: string; args: string[] }>;
}

export interface McpHubSnapshot {
  servers: McpServerSnapshot[];
  totalTools: number;
  pendingApprovals: McpApprovalRequest[];
  exportSnippet: AntigravityExportSnippet;
}

export interface CallToolContext {
  skipApproval?: boolean;
  agentName?: string;
}

export interface McpToolCallResult {
  denied: boolean;
  isError?: boolean;
  durationMs?: number;
  text: string;
  /** The text parsed as JSON when it is JSON (tool-defined shape). */
  parsed?: any;
  /** Raw MCP tool result (server-defined payload). */
  raw: any;
}

export interface ConnectResult {
  ok: boolean;
  toolCount?: number;
  error?: string;
}

/** 'antigravity', or anything else for Claude Desktop. */
export type ImportSource = 'antigravity' | 'claude';

export type ImportResult =
  | { ok: true; source: string; filePath: string; importedCount: number; imported: McpServerConfig[] }
  | { ok: false; error: string };

/** One server entry in an external (Antigravity / Claude Desktop) MCP config file. */
interface ExternalMcpEntry {
  command?: string;
  args?: string[];
  url?: string;
  serverUrl?: string;
  headers?: Record<string, string>;
  env?: Record<string, string>;
}

export class McpHub extends EventEmitter {
  store: NimbusStore;
  connections: Map<string, McpConnection>;
  pendingApprovals: Map<string, PendingApproval>;
  sessionAllowSet: Set<string>;
  /** Sign-ins for HTTP servers, kept by Nimbus. */
  vault: McpCredentialVault;
  /** Where connection trouble is written down (never a token). Set by the app. */
  log: ((level: 'info' | 'warn', msg: string, data: Record<string, unknown>) => void) | null = null;
  /** Waits before a dropped connection is tried again by itself; the last one repeats. */
  retryDelaysMs = [5_000, 20_000, 60_000, 5 * 60_000];
  private readonly retries = new Map<string, { tries: number; timer: ReturnType<typeof setTimeout> | null }>();
  private readonly signIns = new Map<string, AbortController>();

  constructor(store: NimbusStore, vault?: McpCredentialVault) {
    super();
    this.store = store;
    this.vault = vault || new McpCredentialVault(store.dataDir || getDataDir());
    this.connections = new Map();
    this.pendingApprovals = new Map();
    this.sessionAllowSet = new Set();
  }

  getBuiltinMcpPath(): string {
    return BUILTIN_OS_MCP_PATH;
  }

  getAntigravityExportSnippet(): AntigravityExportSnippet {
    return {
      mcpServers: {
        'nimbus-os-control': {
          command: 'node',
          args: [BUILTIN_OS_MCP_PATH],
        },
      },
    };
  }

  async connectAllEnabled(): Promise<void> {
    const servers = this.store.getState().mcpServers || [];
    await Promise.allSettled(
      servers.filter((s) => s.enabled).map((server) => this.connectServer(server))
    );
    this.emit('status', this.getSnapshot());
  }

  /** Setup values for one server: what the person saved, else the same name in the environment. */
  private setupValues(server: McpServerInput): Record<string, string | undefined> {
    const saved = server.id ? this.vault.valuesOf(server.id) : {};
    return Object.fromEntries((server.setup || []).map((f) => [f.name, saved[f.name] || process.env[f.name]]));
  }

  /** The server with the person's values in place. Never shown or saved: it can hold keys. */
  private filled<T extends McpServerInput>(server: T): T {
    return server.setup?.length ? fillServer(server, this.setupValues(server)) : server;
  }

  /** Saves what the person filled in for one server, then connects it. An empty field keeps its saved value. */
  async setServerValues(serverId: string, values: Record<string, string>): Promise<ConnectResult> {
    const server = this.store.getState().mcpServers.find((s) => s.id === serverId);
    if (!server?.setup?.length) return { ok: false, error: 'That connector has nothing to set up.' };
    const known = new Set(server.setup.map((f) => f.name));
    const next = { ...this.vault.valuesOf(serverId) };
    for (const [k, v] of Object.entries(values || {})) if (known.has(k) && typeof v === 'string' && v.trim()) next[k] = v.trim();
    const filled = fillServer(server, next);
    if (filled.transport === 'http' && !missingFields(server.setup, next).length && !credentialKey(filled.url || '')) {
      return { ok: false, error: 'That address does not look right. It should start with https://' };
    }
    this.vault.setValues(serverId, next);
    const on = server.enabled ? server : this.store.upsertMcpServer({ ...server, enabled: true });
    return this.connectServer(on);
  }

  async connectServer(saved: McpServerInput & { id: string }): Promise<ConnectResult> {
    const res = await this.openServer(saved);
    const conn = this.connections.get(saved.id);
    if (res.ok) this.stopRetrying(saved.id);
    else {
      const later = conn?.transient ? this.retryLater(saved.id) : false;
      if (!later) this.stopRetrying(saved.id);
      this.log?.('warn', 'connector did not connect', { id: saved.id, name: saved.name, error: res.error, needsSignIn: Boolean(conn?.needsSignIn), needsSetup: Boolean(conn?.needsSetup), retrying: later });
    }
    return res;
  }

  /** Tries a dropped server again by itself. A local program that keeps failing is left alone after three tries. */
  private retryLater(serverId: string): boolean {
    const server = this.store.getState().mcpServers?.find((s) => s.id === serverId);
    if (!server?.enabled) return false;
    const now = this.retries.get(serverId) ?? { tries: 0, timer: null };
    if (now.timer) clearTimeout(now.timer);
    if (server.transport !== 'http' && now.tries >= 3) return false;
    const wait = this.retryDelaysMs[Math.min(now.tries, this.retryDelaysMs.length - 1)];
    const timer = setTimeout(() => {
      const next = this.store.getState().mcpServers?.find((s) => s.id === serverId);
      const conn = this.connections.get(serverId);
      if (next?.enabled && conn?.status === 'error') void this.connectServer(next).catch(() => {});
    }, wait);
    timer.unref?.();
    this.retries.set(serverId, { tries: now.tries + 1, timer });
    return true;
  }

  private stopRetrying(serverId: string): void {
    const now = this.retries.get(serverId);
    if (now?.timer) clearTimeout(now.timer);
    this.retries.delete(serverId);
  }

  /** The network is back or the computer woke up: servers waiting for their next try go now. */
  retryNow(): void {
    for (const [id, r] of this.retries) {
      if (!r.timer) continue;
      clearTimeout(r.timer);
      r.timer = null;
      const server = this.store.getState().mcpServers?.find((s) => s.id === id);
      if (server?.enabled && this.connections.get(id)?.status === 'error') void this.connectServer(server).catch(() => {});
    }
  }

  private async openServer(saved: McpServerInput & { id: string }): Promise<ConnectResult> {
    await this.closeServer(saved.id);
    if (saved.setup?.length) this.vault.reload();
    const missing = missingFields(saved.setup || [], this.setupValues(saved));
    if (missing.length) {
      const error = setupText(saved.name || saved.id, missing);
      this.connections.set(saved.id, { client: null, transport: null, status: 'error', error, needsSetup: true, tools: [] });
      this.emit('status', this.getSnapshot());
      return { ok: false, error };
    }
    const serverConfig = await this.figmaRoute(this.filled(saved));
    this.connections.set(serverConfig.id, {
      client: null,
      transport: null,
      status: 'connecting',
      tools: [],
    });
    this.emit('status', this.getSnapshot());

    try {
      const client = new Client({
        name: 'nimbus-orchestrator',
        version: '1.0.0',
      });

      let transport: Transport;
      let ownRuntime = Boolean(serverConfig.env?.[NIMBUS_RUNS_IT]);
      if (serverConfig.transport === 'http') {
        const plan = this.httpCredentials(serverConfig.url || '', serverConfig.headers, serverConfig.name, serverConfig.account);
        if (plan.blocked) {
          this.connections.set(serverConfig.id, {
            client: null,
            transport: null,
            status: 'error',
            error: plan.blocked,
            needsSignIn: true,
            tools: [],
          });
          this.emit('status', this.getSnapshot());
          return { ok: false, error: plan.blocked };
        }
        transport = new StreamableHTTPClientTransport(new URL(serverConfig.url!), {
          requestInit: {
            headers: plan.headers,
          },
          ...(plan.authProvider ? { authProvider: plan.authProvider } : {}),
        });
      } else {
        const resolvedArgs = (serverConfig.args || []).map((a) =>
          a === '__BUILTIN_OS_MCP__' ? BUILTIN_OS_MCP_PATH : a
        );
        // The built-in server always runs on Nimbus's own runtime, whatever command an older state file saved.
        // Other servers: find the program on the terminal's PATH, since an app opened from the Dock or
        // Start menu does not get it; a missing `node` runs on Nimbus's own.
        const runtime = nodeRuntime();
        const found = resolveLaunch(serverConfig.builtin ? runtime.command : serverConfig.command || 'node', serverConfig.name || serverConfig.id, { bundledNode: bundledNode() });
        const launch = serverConfig.builtin ? { ...found, env: { ...runtime.env, ...found.env } } : found;
        if (launch.missing) {
          this.connections.set(serverConfig.id, { client: null, transport: null, status: 'error', error: launch.missing, missingProgram: true, tools: [] });
          this.emit('status', this.getSnapshot());
          return { ok: false, error: launch.missing };
        }
        if (!serverConfig.builtin && launch.env.ELECTRON_RUN_AS_NODE) ownRuntime = true;
        transport = new StdioClientTransport({
          command: launch.command,
          args: resolvedArgs,
          cwd: serverConfig.cwd || undefined,
          env: launchEnv([process.env as Record<string, string | undefined>, launch.env, serverConfig.env || {}]),
          stderr: 'pipe',
        });
      }

      // A server that exits or drops later says so on its row, instead of staying "connected"
      client.onclose = () => {
        const conn = this.connections.get(serverConfig.id);
        if (!conn || conn.client !== client || conn.closing || conn.status !== 'connected') return;
        this.connections.set(serverConfig.id, { client: null, transport: null, status: 'error', error: stoppedMessage(serverConfig.name || serverConfig.id), transient: true, tools: [] });
        this.retryLater(serverConfig.id);
        this.log?.('warn', 'connector stopped', { id: serverConfig.id, name: serverConfig.name });
        this.emit('status', this.getSnapshot());
      };
      await client.connect(transport);
      const { tools = [] } = await client.listTools();
      const enrichedTools: HubTool[] = tools.map((t) => ({
        ...t,
        serverId: serverConfig.id,
        serverName: serverConfig.name!,
        fullName: `${serverConfig.id}__${t.name}`,
        risk: classifyToolRisk(t.name, t.annotations),
      }));

      this.connections.set(serverConfig.id, {
        client,
        transport,
        status: 'connected',
        ...(ownRuntime ? { ownRuntime } : {}),
        tools: enrichedTools,
      });
      this.emit('status', this.getSnapshot());
      // GitHub: which account this is, for the card ("@login"); asked once, never in the way
      if (serverConfig.transport === 'http' && isGithubMcpUrl(serverConfig.url || '') && enrichedTools.some((t) => t.name === 'get_me')) {
        void client
          .callTool({ name: 'get_me', arguments: {} })
          .then((res) => {
            const text = ((res.content as Array<{ type: string; text?: string }>) || []).find((c) => c.type === 'text')?.text || '{}';
            const me = JSON.parse(text) as { login?: unknown; avatar_url?: unknown; details?: { avatar_url?: unknown } };
            const conn = this.connections.get(serverConfig.id);
            if (!conn || conn.client !== client || typeof me.login !== 'string') return;
            const avatar = typeof me.avatar_url === 'string' ? me.avatar_url : typeof me.details?.avatar_url === 'string' ? me.details.avatar_url : undefined;
            conn.account = { name: me.login, ...(avatar?.startsWith('https://avatars.githubusercontent.com/') ? { avatar } : {}) };
            this.emit('status', this.getSnapshot());
          })
          .catch(() => {});
      }
      // Figma with a token: which account it is, for the card
      if (serverConfig.args?.[0] === FIGMA_TOKEN_MCP_PATH) {
        void client
          .callTool({ name: 'whoami', arguments: {} })
          .then((res) => {
            const text = ((res.content as Array<{ type: string; text?: string }>) || []).find((c) => c.type === 'text')?.text || '{}';
            const me = JSON.parse(text) as { handle?: unknown };
            const conn = this.connections.get(serverConfig.id);
            if (conn?.client === client && typeof me.handle === 'string') {
              conn.account = { name: me.handle };
              this.emit('status', this.getSnapshot());
            }
          })
          .catch(() => {});
      }
      return { ok: true, toolCount: enrichedTools.length };
    } catch (err) {
      const message = (err as Error | undefined)?.message || String(err);
      const needsSignIn = serverConfig.transport === 'http' && isSignInError(err);
      const missingProgram = serverConfig.transport !== 'http' && isMissingProgramError(message);
      const error = needsSignIn && err instanceof SignInNeededError
        ? message
        : serverConfig.transport !== 'http' && isMissingProgramError(message)
          ? missingProgramMessage(serverConfig.name || serverConfig.id, serverConfig.command || 'node')
          : explainMcpConnectError(message, serverConfig.name, serverConfig.url, needsSignIn ? 401 : httpStatusOf(err));
      this.connections.set(serverConfig.id, {
        client: null,
        transport: null,
        status: 'error',
        error,
        needsSignIn,
        missingProgram,
        transient: !needsSignIn && !missingProgram && isTransientError(err),
        tools: [],
      });
      this.emit('status', this.getSnapshot());
      return { ok: false, error };
    }
  }

  /**
   * What to send to one HTTP server. A header the server config already has wins; then a token the
   * person pasted in Nimbus; then Nimbus's browser sign-in (refreshed by the SDK); then the
   * SUPABASE_ACCESS_TOKEN / POSTMAN_API_KEY fallbacks.
   */
  httpCredentials(url: string, headers: Record<string, string> | undefined, serverName?: string, account?: string): {
    headers: Record<string, string>;
    authProvider?: NimbusOAuthProvider;
    blocked: string | null;
  } {
    const base = withGithubToolsets(url, { ...(headers || {}) });
    if (hasAuthHeader(base)) return { headers: base, blocked: null };
    this.vault.reload();
    const key = accountUrl({ url, account });
    const saved = this.vault.get(key);
    if (saved?.bearer) return { headers: { ...base, Authorization: bearerHeader(saved.bearer) }, blocked: null };
    if (saved?.tokens?.access_token) {
      return { headers: base, authProvider: new NimbusOAuthProvider(this.vault, key, { serverName }), blocked: null };
    }
    // An extra account never borrows another account's sign-in or token
    if (account?.trim()) return { headers: base, blocked: `${serverName || 'This server'} (${account.trim()}) needs a sign-in. Click Sign in.` };
    // GitHub: the GitHub CLI's own login, read now and never stored
    if (isGithubMcpUrl(url) && !process.env.GITHUB_PERSONAL_ACCESS_TOKEN && !process.env.GITHUB_TOKEN && !process.env.GH_TOKEN) {
      return httpAuthForConnect(url, base, { ...process.env, GH_TOKEN: this._ghToken() });
    }
    return httpAuthForConnect(url, base);
  }

  private _gh = { at: 0, token: '' };
  /** The GitHub CLI's login, asked at most once a minute (it runs a program); kept in memory only. */
  _ghToken(): string {
    if (Date.now() - this._gh.at > 60_000) this._gh = { at: Date.now(), token: ghCliToken() };
    return this._gh.token;
  }

  /**
   * Why an HTTP server would be refused now, or null: the same credentials a connect sends (a header in
   * its config, a token pasted in Nimbus, Nimbus's browser sign-in, the gh login, environment keys).
   */
  signInBlocked(url: string, headers?: Record<string, string>, serverName?: string): string | null {
    return this.httpCredentials(url, headers, serverName).blocked;
  }

  /** Browser sign-in for one HTTP server, then reconnect it. */
  async signInServer(serverId: string, openBrowser: (url: URL) => void | Promise<void>): Promise<SignInResult> {
    const saved = this.store.getState().mcpServers.find((s) => s.id === serverId);
    const server = saved && this.filled(saved);
    if (!server) return { ok: false, error: 'That server is not in Nimbus.' };
    if (server.transport !== 'http' || !server.url) return { ok: false, error: 'Only HTTP servers sign in. Add keys for a local server as environment variables.' };
    // GitHub: one-click device sign-in with Nimbus's GitHub app, for whichever account the person
    // signs in to on github.com. Without the app: GitHub's token page, and the token is pasted.
    if (isGithubMcpUrl(server.url)) {
      const clientId = this.githubClientId();
      if (clientId) {
        const res = await this.githubDevice({ clientId, openBrowser, onCode: (code, url) => this.emit('deviceCode', { serverId, code, url }) });
        if (!res.ok) return res;
        const saved = await this.setServerToken(serverId, res.token);
        return saved.ok ? { ok: true } : { ok: false, error: saved.error || 'Signed in, but GitHub still refused.' };
      }
      await openBrowser(new URL(GITHUB_TOKEN_PAGE));
      return { ok: false, error: GITHUB_TOKEN_STEPS, pasteToken: true };
    }
    // Figma: its desktop server needs no sign-in; its online one refuses apps not on Figma's list
    const figmaServer = this.isFigma(server.url);
    if (figmaServer && !server.account?.trim() && (await this.figmaDesktop())) {
      const connected = await this.connectServer(saved!.enabled ? saved! : this.store.upsertMcpServer({ ...saved!, enabled: true }));
      if (connected.ok) return { ok: true };
    }
    // Pressing Sign in again starts over instead of waiting for the page that was closed
    this.cancelSignIn(serverId);
    const mine = new AbortController();
    this.signIns.set(serverId, mine);
    const res = await signInWithBrowser(this.vault, server.url, openBrowser, { serverName: server.name, vaultUrl: accountUrl(server), headers: server.headers, signal: mine.signal })
      .finally(() => { if (this.signIns.get(serverId) === mine) this.signIns.delete(serverId); });
    this.log?.(res.ok ? 'info' : 'warn', res.ok ? 'connector signed in' : 'connector sign-in failed', { id: serverId, name: server.name, ...(res.ok ? {} : { error: res.error }) });
    if (!res.ok && figmaServer && registrationRefused(res.error)) {
      await openBrowser(new URL(FIGMA_TOKEN_PAGE));
      return { ok: false, error: FIGMA_TOKEN_STEPS, pasteToken: true };
    }
    if (!res.ok) return { ...res, error: registrationRefused(res.error, server.name) ?? res.error, ...(registrationRefused(res.error) ? { pasteToken: true } : {}) };
    if (server.enabled) {
      const connected = await this.connectServer(saved!);
      if (!connected.ok) return { ok: false, error: connected.error || 'Signed in, but the server still refused.' };
    }
    return { ok: true };
  }

  /** Stops waiting for the browser. */
  cancelSignIn(serverId: string): void {
    this.signIns.get(serverId)?.abort();
    this.signIns.delete(serverId);
  }

  /** Apps that are added but signed out or missing details, for the bots to say so plainly. */
  waitingApps(): string[] {
    return this.getSnapshot().servers.filter((s) => s.enabled && !s.builtin && (s.needsSignIn || s.needsSetup)).map((s) => s.name);
  }

  /** Save (or clear, with '') a pasted token for one HTTP server, then reconnect it. */
  async setServerToken(serverId: string, token: string): Promise<ConnectResult> {
    const saved = this.store.getState().mcpServers.find((s) => s.id === serverId);
    const server = saved && this.filled(saved);
    if (!server) return { ok: false, error: 'That server is not in Nimbus.' };
    if (server.transport !== 'http' || !server.url) return { ok: false, error: 'Only HTTP servers take a token.' };
    // A GitHub token is checked with GitHub first, so a wrong one is never saved
    if (token.trim() && isGithubMcpUrl(server.url)) {
      token = token.trim().replace(/^(bearer|token)\s+/i, '');
      const who = await this.githubLogin(token);
      if (!who.ok) return who;
    }
    // A Figma token is checked with Figma first, and then used by Nimbus's own Figma server
    if (token.trim() && this.isFigma(server.url)) {
      token = token.trim().replace(/^(bearer|token)\s+/i, '');
      const who = await this.figmaLogin(token);
      if (!who.ok) return who;
    }
    const before = this.vault.get(accountUrl(server))?.bearer;
    this.vault.setBearer(accountUrl(server), token);
    if (!token.trim()) return server.enabled ? this.connectServer(saved!) : { ok: true };
    // Signing in means "use it": a server that was off is turned on
    const on = saved!.enabled ? saved! : this.store.upsertMcpServer({ ...saved!, enabled: true });
    const res = await this.connectServer(on);
    if (res.ok || !this.connections.get(serverId)?.needsSignIn) return res;
    // Refused: a wrong token is never kept, or it would stand in the way of the next sign-in
    this.vault.setBearer(accountUrl(server), before ?? '');
    await this.connectServer(on);
    return { ok: false, error: `${server.name || 'The server'} did not accept that token. Check that you copied all of it, or make a new one.` };
  }

  /** Where the Figma app's desktop server listens (replaced in tests). */
  figmaDesktopUrl = FIGMA_DESKTOP_URL;

  /** Whether a server is Figma's online one (replaced in tests). */
  isFigma: (url: string | undefined) => boolean = isFigmaMcpUrl;

  /** Whose Figma token this is (replaced in tests). */
  figmaLogin: (token: string) => ReturnType<typeof figmaLoginOf> = (token) => figmaLoginOf(token);

  /** Whether the Figma app's desktop server is on (replaced in tests). */
  figmaDesktop: () => Promise<boolean> = () => figmaDesktopUp();

  /**
   * How to reach Figma: with a pasted personal token, Nimbus's own Figma server; with no sign-in of any
   * kind and the Figma app's desktop server on, that server; otherwise the online one as saved.
   */
  private async figmaRoute<T extends McpServerInput & { id: string }>(server: T): Promise<T> {
    if (server.transport !== 'http' || !this.isFigma(server.url) || hasAuthHeader(server.headers)) return server;
    const saved = this.vault.get(accountUrl(server));
    if (saved?.bearer) {
      return { ...server, transport: 'stdio', builtin: true, command: 'node', args: [FIGMA_TOKEN_MCP_PATH], env: { ...(server.env || {}), FIGMA_TOKEN: saved.bearer } };
    }
    if (!saved?.tokens?.access_token && !server.account?.trim() && (await this.figmaDesktop())) return { ...server, url: this.figmaDesktopUrl };
    return server;
  }

  /** Nimbus's GitHub app, for one-click sign-in ('' falls back to the token page; replaced in tests). */
  githubClientId: () => string = githubClientId;

  /** GitHub's device sign-in (replaced in tests). */
  githubDevice: typeof githubDeviceSignIn = (opts) => githubDeviceSignIn(opts);

  /** Whose GitHub token this is (replaced in tests). */
  githubLogin: (token: string) => ReturnType<typeof githubLoginOf> = (token) => githubLoginOf(token);

  /** Forget the pasted token and browser sign-in for one server. */
  async signOutServer(serverId: string): Promise<void> {
    const saved = this.store.getState().mcpServers.find((s) => s.id === serverId);
    const server = saved && this.filled(saved);
    if (!server?.url) return;
    this.vault.forget(accountUrl(server));
    if (server.enabled) await this.connectServer(saved!);
  }

  async disconnectServer(serverId: string): Promise<void> {
    this.stopRetrying(serverId);
    await this.closeServer(serverId);
  }

  private async closeServer(serverId: string): Promise<void> {
    const existing = this.connections.get(serverId);
    if (existing) existing.closing = true;
    if (existing?.client) {
      try {
        await existing.client.close();
      } catch {
        // ignore close errors
      }
    }
    this.connections.delete(serverId);
    this.emit('status', this.getSnapshot());
  }

  async shutdown(): Promise<void> {
    for (const id of Array.from(this.connections.keys())) {
      await this.disconnectServer(id);
    }
  }

  getAllTools(allowedServerIds: string[] | null = null): HubTool[] {
    const list: HubTool[] = [];
    for (const [serverId, conn] of this.connections.entries()) {
      if (conn.status !== 'connected') continue;
      if (Array.isArray(allowedServerIds) && allowedServerIds.length > 0 && !allowedServerIds.includes(serverId)) {
        continue;
      }
      list.push(...conn.tools);
    }
    return list;
  }

  /**
   * Tools the Nimbus Hub bridge hands to Antigravity-run bots: every connected server added in Nimbus.
   * Left out: the built-in OS server (registered with the engine on its own), and servers that came from
   * Antigravity, which the engine already runs, unless Nimbus holds their sign-in or setup values.
   */
  bridgeTools(): BridgeTool[] {
    const servers = new Map((this.store.getState().mcpServers || []).map((s) => [s.id, s]));
    const out: BridgeTool[] = [];
    for (const tool of this.getAllTools()) {
      const server = servers.get(tool.serverId);
      if (!server || server.builtin) continue;
      const fromAntigravity = server.id.startsWith('agy-') || /imported from antigravity/i.test(server.description || '');
      if (fromAntigravity && !this.connections.get(server.id)?.ownRuntime && !server.setup?.length && !(server.transport === 'http' && server.url && this.vault.kind(accountUrl(server)))) continue;
      out.push({
        name: bridgeToolName(tool.serverId, tool.name),
        serverId: tool.serverId,
        serverName: tool.serverName,
        toolName: tool.name,
        description: `[${tool.serverName}] ${tool.description || tool.name}`.slice(0, 1024),
        inputSchema: tool.inputSchema,
        ...(tool.annotations ? { annotations: tool.annotations } : {}),
      });
    }
    return out;
  }

  getSnapshot(): McpHubSnapshot {
    const servers = this.store.getState().mcpServers || [];
    return {
      servers: servers.map((s) => {
        const conn = this.connections.get(s.id);
        return {
          ...s,
          status: !s.enabled ? 'disabled' : conn?.status || 'disconnected',
          error: conn?.error || null,
          toolCount: conn?.tools?.length || 0,
          tools: conn?.tools || [],
          needsSignIn: Boolean(conn?.needsSignIn),
          needsSetup: Boolean(conn?.needsSetup),
          setupSaved: s.setup?.length ? Object.keys(this.vault.valuesOf(s.id)) : [],
          missingProgram: Boolean(conn?.missingProgram),
          signIn: s.transport === 'http' && s.url ? this.vault.kind(accountUrl(this.filled(s))) : null,
          signedInAs: conn?.status === 'connected' ? conn.account || null : null,
        };
      }),
      totalTools: this.getAllTools().length,
      pendingApprovals: Array.from(this.pendingApprovals.values()).map(({ resolve: _r, timer: _t, ...rest }) => rest),
      exportSnippet: this.getAntigravityExportSnippet(),
    };
  }

  async callTool(serverId: string, toolName: string, args: Record<string, unknown> = {}, context: CallToolContext = {}): Promise<McpToolCallResult> {
    const conn = this.connections.get(serverId);
    if (!conn || conn.status !== 'connected' || !conn.client) {
      throw new Error(`MCP server "${serverId}" is not connected.`);
    }
    const toolMeta = conn.tools.find((t) => t.name === toolName);
    const risk = classifyToolRisk(toolName, toolMeta?.annotations);
    const safetyMode = this.store.getState().settings.safetyMode || 'smart';
    const toolKey = `${serverId}:${toolName}`;

    // Device permissions first: Never and locked files stop the call; Ask always shows the approval card
    const dataDir = getDataDir();
    const actions = classifyMcpCall(serverId, toolName, args || {}, { dataDir });
    const autonomous = isAutonomous(dataDir);
    const verdict = actions.length ? decide(actions, loadPolicy(dataDir).modes, { autonomous, signInPause: readSignInPause(dataDir) }) : null;
    if (verdict && (verdict.decision !== 'allow' || verdict.code === 'autonomous')) {
      audit(dataDir, { source: 'hub', tool: toolKey, decision: verdict.decision, code: verdict.code, key: verdict.key, target: verdict.target });
    }
    if (verdict?.decision === 'deny') {
      return { denied: true, isError: true, durationMs: 0, text: verdict.agentReason, parsed: null, raw: null };
    }

    const needsApproval =
      !context.skipApproval &&
      !this.sessionAllowSet.has(toolKey) &&
      // Autonomous: no card at all (locked paths were already refused above)
      !autonomous &&
      (verdict?.decision === 'ask' || requiresApproval(safetyMode, toolName, toolMeta?.annotations));

    if (needsApproval) {
      const decision = await this._requestApproval({
        serverId,
        toolName,
        args,
        risk,
        agentName: context.agentName || 'Nimbus OS Operator',
      });
      if (decision === 'expired') {
        return { denied: true, text: expiredApprovalText(toolName, approvalTimeoutMinutes(this.store.getState().settings)), raw: null };
      }
      if (decision === 'deny') {
        return {
          denied: true,
          text: `Action "${toolName}" was denied by Smart Guard user decision.`,
          raw: null,
        };
      }
      if (decision === 'allow_session') {
        this.sessionAllowSet.add(toolKey);
      }
    }

    const started = Date.now();
    let raw: any;
    try {
      raw = await conn.client.callTool({
        name: toolName,
        arguments: args || {},
      });
    } catch (err) {
      this._noteCallFailure(serverId, conn, err);
      throw err;
    }
    const durationMs = Date.now() - started;

    const textParts = ((raw?.content || []) as Array<{ type: string; text?: string }>)
      .filter((c) => c.type === 'text')
      .map((c) => c.text);
    const text = textParts.join('\n') || JSON.stringify(raw);

    let parsed: any = null;
    try {
      parsed = JSON.parse(text);
    } catch {
      // non-JSON output is fine
    }

    return {
      denied: false,
      isError: Boolean(raw?.isError),
      durationMs,
      text,
      parsed,
      raw,
    };
  }

  /**
   * A call that failed because the sign-in ran out (401) or the server went away: the row says so now,
   * not only after the user presses Reconnect. A tool's own error leaves the connection as it is.
   */
  _noteCallFailure(serverId: string, conn: McpConnection, err: unknown): void {
    if (this.connections.get(serverId) !== conn) return;
    const server = (this.store.getState().mcpServers || []).find((s) => s.id === serverId);
    const name = server?.name || serverId;
    const message = (err as Error | undefined)?.message || String(err);
    const http = server?.transport === 'http';
    const signIn = http && isSignInError(err);
    if (!signIn && !isConnectionLost(err)) return;
    conn.closing = true;
    void conn.client?.close().catch(() => {});
    this.connections.set(serverId, {
      client: null,
      transport: null,
      status: 'error',
      transient: !signIn,
      error: signIn ? (err instanceof SignInNeededError ? message : explainMcpConnectError(message, name, server?.url, 401)) : stoppedMessage(name),
      needsSignIn: signIn,
      tools: [],
    });
    if (!signIn) this.retryLater(serverId);
    this.log?.('warn', signIn ? 'connector signed out' : 'connector stopped', { id: serverId, name });
    this.emit('status', this.getSnapshot());
  }

  _requestApproval({ serverId, toolName, args, risk, agentName }: Omit<McpApprovalRequest, 'id' | 'createdAt'>): Promise<ApprovalDecision | 'expired'> {
    return new Promise<ApprovalDecision | 'expired'>((resolve) => {
      const id = `apr_${crypto.randomBytes(4).toString('hex')}`;
      const payload: PendingApproval = {
        id,
        serverId,
        toolName,
        args,
        risk,
        agentName,
        createdAt: new Date().toISOString(),
        resolve,
      };
      // An unanswered card used to wait forever, holding the job; now it expires and says so
      const minutes = approvalTimeoutMinutes(this.store.getState().settings);
      payload.timer = setTimeout(() => {
        if (this.pendingApprovals.get(id) !== payload) return;
        this.pendingApprovals.delete(id);
        resolve('expired');
        this.emit('approval:expired', { id, toolName, agentName, minutes });
        this.emit('approval:resolved', { id, decision: 'expired' });
        this.emit('status', this.getSnapshot());
      }, minutes * 60_000);
      payload.timer.unref?.();
      this.pendingApprovals.set(id, payload);
      this.emit('approval:request', {
        id,
        serverId,
        toolName,
        args,
        risk,
        agentName,
        createdAt: payload.createdAt,
      });
      this.emit('status', this.getSnapshot());
    });
  }

  resolveApproval(approvalId: string, decision: ApprovalDecision): boolean {
    const entry = this.pendingApprovals.get(approvalId);
    if (!entry) return false;
    this.pendingApprovals.delete(approvalId);
    clearTimeout(entry.timer);
    entry.resolve(decision); // 'allow' | 'allow_session' | 'deny'
    this.emit('approval:resolved', { id: approvalId, decision });
    this.emit('status', this.getSnapshot());
    return true;
  }

  /**
   * Open every Antigravity MCP server that is enabled on this machine, and
   * disconnect hub entries whose plugin was turned off. Does not remove them.
   */
  async syncAntigravityMcps(): Promise<{ connected: number; disabled: number }> {
    const specs = await antigravityHubSpecs();
    const wanted = new Set(specs.map((spec) => spec.id));
    await Promise.allSettled(specs.map(async (spec) => {
      // Adding one app must not cut off the others: a working, unchanged server stays as it is
      const old = this.store.getState().mcpServers.find((s) => s.id === spec.id);
      const same = (k: 'command' | 'args' | 'url' | 'headers' | 'env' | 'cwd') => JSON.stringify(old?.[k] ?? '') === JSON.stringify(spec[k] ?? '');
      if (old?.enabled && this.connections.get(spec.id)?.status === 'connected' && (['command', 'args', 'url', 'headers', 'env', 'cwd'] as const).every(same)) return;
      const rec = this.store.upsertMcpServer({
        id: spec.id,
        name: spec.name,
        transport: spec.transport,
        command: spec.command,
        args: spec.args,
        url: spec.url,
        headers: spec.headers,
        env: spec.env,
        cwd: spec.cwd,
        enabled: true,
        builtin: false,
        description: spec.description,
        ...(spec.setup ? { setup: spec.setup } : {}),
      });
      await this.connectServer(rec);
    }));
    let disabled = 0;
    for (const server of [...this.store.getState().mcpServers]) {
      if (!server.id.startsWith('agy-') || wanted.has(server.id) || !server.enabled) continue;
      await this.disconnectServer(server.id);
      this.store.upsertMcpServer({ ...server, enabled: false });
      disabled += 1;
    }
    this.emit('status', this.getSnapshot());
    return { connected: specs.length, disabled };
  }

  /**
   * One-click import MCP servers from Antigravity or Claude Desktop config (macOS & Windows).
   */
  async importFromExternalConfig(source: ImportSource | (string & {}) = 'antigravity'): Promise<ImportResult> {
    const candidates =
      source === 'antigravity'
        ? [path.join(os.homedir(), '.gemini', 'antigravity', 'mcp_config.json')]
        : process.platform === 'win32'
          ? [path.join(process.env.APPDATA || '', 'Claude', 'claude_desktop_config.json')]
          : [path.join(os.homedir(), 'Library', 'Application Support', 'Claude', 'claude_desktop_config.json')];

    for (const filePath of candidates) {
      try {
        const raw = await fs.readFile(filePath, 'utf8');
        const json = JSON.parse(raw) as { mcpServers?: Record<string, ExternalMcpEntry>; servers?: Record<string, ExternalMcpEntry> };
        const map = json.mcpServers || json.servers || {};
        const imported: McpServerConfig[] = [];
        for (const [name, cfg] of Object.entries(map)) {
          if (NIMBUS_OWN_MCP_NAMES.has(name)) continue;
          const isHttp = Boolean(cfg.url || cfg.serverUrl);
          const rec = this.store.upsertMcpServer({
            id: `ext_${name.toLowerCase().replace(/[^a-z0-9_-]/g, '_')}`,
            name: `${name} (${source})`,
            transport: isHttp ? 'http' : 'stdio',
            command: cfg.command || '',
            args: cfg.args || [],
            url: cfg.url || cfg.serverUrl || '',
            headers: cfg.headers || {},
            env: cfg.env || {},
            enabled: true,
            description: `Imported from ${source} (${filePath})`,
          });
          imported.push(rec);
          await this.connectServer(rec);
        }
        return { ok: true, source, filePath, importedCount: imported.length, imported };
      } catch {
        // try next candidate
      }
    }
    return { ok: false, error: `No ${source} MCP config found on this machine.` };
  }
}
