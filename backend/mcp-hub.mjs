import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { EventEmitter } from 'node:events';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { classifyToolRisk, requiresApproval } from '../mcp-server/tool-risk.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const BUILTIN_OS_MCP_PATH = path.resolve(__dirname, '..', 'mcp-server', 'os-control-mcp.mjs');

export class McpHub extends EventEmitter {
  constructor(store) {
    super();
    this.store = store;
    /** @type {Map<string, { client: Client, transport: any, status: string, error?: string, tools: any[] }>} */
    this.connections = new Map();
    /** @type {Map<string, { id: string, serverId: string, toolName: string, args: any, risk: string, agentName: string, createdAt: string, resolve: Function }>} */
    this.pendingApprovals = new Map();
    this.sessionAllowSet = new Set();
  }

  getBuiltinMcpPath() {
    return BUILTIN_OS_MCP_PATH;
  }

  getAntigravityExportSnippet() {
    return {
      mcpServers: {
        'nimbus-os-control': {
          command: 'node',
          args: [BUILTIN_OS_MCP_PATH],
        },
      },
    };
  }

  async connectAllEnabled() {
    const servers = this.store.getState().mcpServers || [];
    await Promise.allSettled(
      servers.filter((s) => s.enabled).map((server) => this.connectServer(server))
    );
    this.emit('status', this.getSnapshot());
  }

  async connectServer(serverConfig) {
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

      let transport;
      if (serverConfig.transport === 'http') {
        transport = new StreamableHTTPClientTransport(new URL(serverConfig.url), {
          requestInit: {
            headers: serverConfig.headers || {},
          },
        });
      } else {
        const resolvedArgs = (serverConfig.args || []).map((a) =>
          a === '__BUILTIN_OS_MCP__' ? BUILTIN_OS_MCP_PATH : a
        );
        const cmd =
          serverConfig.builtin && (!serverConfig.command || serverConfig.command.includes('Electron'))
            ? 'node'
            : serverConfig.command || 'node';
        transport = new StdioClientTransport({
          command: cmd,
          args: resolvedArgs,
          env: { ...process.env, ...(serverConfig.env || {}) },
          stderr: 'pipe',
        });
      }

      await client.connect(transport);
      const { tools = [] } = await client.listTools();
      const enrichedTools = tools.map((t) => ({
        ...t,
        serverId: serverConfig.id,
        serverName: serverConfig.name,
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
        error: err?.message || String(err),
        tools: [],
      });
      this.emit('status', this.getSnapshot());
      return { ok: false, error: err?.message || String(err) };
    }
  }

  async disconnectServer(serverId) {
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

  async shutdown() {
    for (const id of Array.from(this.connections.keys())) {
      await this.disconnectServer(id);
    }
  }

  getAllTools(allowedServerIds = null) {
    const list = [];
    for (const [serverId, conn] of this.connections.entries()) {
      if (conn.status !== 'connected') continue;
      if (Array.isArray(allowedServerIds) && allowedServerIds.length > 0 && !allowedServerIds.includes(serverId)) {
        continue;
      }
      list.push(...conn.tools);
    }
    return list;
  }

  getSnapshot() {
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

  async callTool(serverId, toolName, args = {}, context = {}) {
    const conn = this.connections.get(serverId);
    if (!conn || conn.status !== 'connected' || !conn.client) {
      throw new Error(`MCP server "${serverId}" is not connected.`);
    }
    const toolMeta = conn.tools.find((t) => t.name === toolName);
    const risk = classifyToolRisk(toolName, toolMeta?.annotations);
    const safetyMode = this.store.getState().settings.safetyMode || 'smart';
    const toolKey = `${serverId}:${toolName}`;

    const needsApproval =
      !context.skipApproval &&
      !this.sessionAllowSet.has(toolKey) &&
      requiresApproval(safetyMode, toolName, toolMeta?.annotations);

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

    const textParts = (raw?.content || [])
      .filter((c) => c.type === 'text')
      .map((c) => c.text);
    const text = textParts.join('\n') || JSON.stringify(raw);

    let parsed = null;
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

  _requestApproval({ serverId, toolName, args, risk, agentName }) {
    return new Promise((resolve) => {
      const id = `apr_${crypto.randomBytes(4).toString('hex')}`;
      const payload = {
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

  resolveApproval(approvalId, decision) {
    const entry = this.pendingApprovals.get(approvalId);
    if (!entry) return false;
    this.pendingApprovals.delete(approvalId);
    entry.resolve(decision); // 'allow' | 'allow_session' | 'deny'
    this.emit('approval:resolved', { id: approvalId, decision });
    this.emit('status', this.getSnapshot());
    return true;
  }

  /**
   * One-click import MCP servers from Antigravity or Claude Desktop config (macOS & Windows).
   */
  async importFromExternalConfig(source = 'antigravity') {
    const candidates =
      source === 'antigravity'
        ? [path.join(os.homedir(), '.gemini', 'antigravity', 'mcp_config.json')]
        : process.platform === 'win32'
          ? [path.join(process.env.APPDATA || '', 'Claude', 'claude_desktop_config.json')]
          : [path.join(os.homedir(), 'Library', 'Application Support', 'Claude', 'claude_desktop_config.json')];

    for (const filePath of candidates) {
      try {
        const raw = await fs.readFile(filePath, 'utf8');
        const json = JSON.parse(raw);
        const map = json.mcpServers || json.servers || {};
        const imported = [];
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
