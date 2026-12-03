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
import { getDataDir } from './store.ts';
import type { McpServerConfig, McpServerInput, NimbusStore, SafetyMode } from './store.ts';
import { antigravityHubSpecs } from './antigravity-mcp.ts';

export type ToolRisk = 'safe' | 'guarded';
type ToolAnnotations = Tool['annotations'];

const classifyToolRisk: (toolName: string, annotations?: ToolAnnotations) => ToolRisk = classifyToolRiskJs;
const requiresApproval: (safetyMode: SafetyMode, toolName: string, annotations?: ToolAnnotations) => boolean = requiresApprovalJs;

const BUILTIN_OS_MCP_PATH = path.join(projectRoot(), 'mcp-server', 'os-control-mcp.mjs');

/** An MCP tool as listed by its server, tagged with where it lives and how risky it is. */
export type HubTool = Tool & {
  serverId: string;
  serverName: string;
  fullName: string;
  risk: ToolRisk;
};

export type ConnectionStatus = 'connecting' | 'connected' | 'error';

export interface McpConnection {
  client: Client | null;
  transport: Transport | null;
  status: ConnectionStatus;
  error?: string;
  tools: HubTool[];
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
  resolve: (decision: ApprovalDecision) => void;
}

export interface McpServerSnapshot extends McpServerConfig {
  status: ConnectionStatus | 'disabled' | 'disconnected';
  error: string | null;
  toolCount: number;
  tools: HubTool[];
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

  constructor(store: NimbusStore) {
    super();
    this.store = store;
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

  async connectServer(serverConfig: McpServerInput & { id: string }): Promise<ConnectResult> {
    await this.disconnectServer(serverConfig.id);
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
      if (serverConfig.transport === 'http') {
        transport = new StreamableHTTPClientTransport(new URL(serverConfig.url!), {
          requestInit: {
            headers: serverConfig.headers || {},
          },
        });
      } else {
        const resolvedArgs = (serverConfig.args || []).map((a) =>
          a === '__BUILTIN_OS_MCP__' ? BUILTIN_OS_MCP_PATH : a
        );
        // The built-in server always runs on Nimbus's own runtime, whatever command an older state file saved.
        const runtime = nodeRuntime();
        const cmd = serverConfig.builtin ? runtime.command : serverConfig.command || 'node';
        transport = new StdioClientTransport({
          command: cmd,
          args: resolvedArgs,
          env: { ...process.env, ...(serverConfig.builtin ? runtime.env : {}), ...(serverConfig.env || {}) } as Record<string, string>,
          stderr: 'pipe',
        });
      }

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
        tools: enrichedTools,
      });
      this.emit('status', this.getSnapshot());
      return { ok: true, toolCount: enrichedTools.length };
    } catch (err) {
      this.connections.set(serverConfig.id, {
        client: null,
        transport: null,
        status: 'error',
        error: (err as Error | undefined)?.message || String(err),
        tools: [],
      });
      this.emit('status', this.getSnapshot());
      return { ok: false, error: (err as Error | undefined)?.message || String(err) };
    }
  }

  async disconnectServer(serverId: string): Promise<void> {
    const existing = this.connections.get(serverId);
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
        };
      }),
      totalTools: this.getAllTools().length,
      pendingApprovals: Array.from(this.pendingApprovals.values()).map(({ resolve, ...rest }) => rest),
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
    const verdict = actions.length ? decide(actions, loadPolicy(dataDir).modes) : null;
    if (verdict && verdict.decision !== 'allow') {
      audit(dataDir, { source: 'hub', tool: toolKey, decision: verdict.decision, code: verdict.code, key: verdict.key, target: verdict.target });
    }
    if (verdict?.decision === 'deny') {
      return { denied: true, isError: true, durationMs: 0, text: verdict.agentReason, parsed: null, raw: null };
    }

    const needsApproval =
      !context.skipApproval &&
      !this.sessionAllowSet.has(toolKey) &&
      (verdict?.decision === 'ask' || requiresApproval(safetyMode, toolName, toolMeta?.annotations));

    if (needsApproval) {
      const decision = await this._requestApproval({
        serverId,
        toolName,
        args,
        risk,
        agentName: context.agentName || 'Nimbus OS Operator',
      });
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
    const raw = await conn.client.callTool({
      name: toolName,
      arguments: args || {},
    });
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

  _requestApproval({ serverId, toolName, args, risk, agentName }: Omit<McpApprovalRequest, 'id' | 'createdAt'>): Promise<ApprovalDecision> {
    return new Promise<ApprovalDecision>((resolve) => {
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
      const rec = this.store.upsertMcpServer({
        id: spec.id,
        name: spec.name,
        transport: spec.transport,
        command: spec.command,
        args: spec.args,
        url: spec.url,
        headers: spec.headers,
        env: spec.env,
        enabled: true,
        builtin: false,
        description: spec.description,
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
          if (name === 'nimbus-os-control') continue;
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
