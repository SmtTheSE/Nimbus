#!/usr/bin/env node
/**
 * Nimbus Hub bridge: one stdio MCP server that the bot engine (Antigravity) starts. It offers every MCP
 * server the person added in Nimbus, so servers are set up in Nimbus only and never in Antigravity.
 *
 * It holds no credentials and opens no servers itself. It asks the running Nimbus over its local gateway
 * (127.0.0.1, gateway token) for the tool list and forwards each call, so Nimbus's sign-ins, device
 * permissions and approval cards all still apply.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { CallToolRequestSchema, ListToolsRequestSchema } from '@modelcontextprotocol/sdk/types.js';
import { defaultDataDir } from './permissions.mjs';

const DATA_DIR = defaultDataDir();
/** How often to check whether servers were added or removed in Nimbus. */
const WATCH_MS = Number(process.env.NIMBUS_HUB_WATCH_MS || 5000);
/** Calls can wait on an approval card; give the person time to answer. */
const CALL_TIMEOUT_MS = 10 * 60 * 1000;
const NOT_RUNNING = 'Nimbus is not running, so the MCP servers added in Nimbus are not available. Open Nimbus and try again.';

/** Gateway base URL and token from the files Nimbus writes, or null when Nimbus has not run. */
export function readGateway(dataDir = DATA_DIR) {
  try {
    const token = fs.readFileSync(path.join(dataDir, 'gateway-token'), 'utf8').trim();
    const port = Number(fs.readFileSync(path.join(dataDir, 'gateway-port'), 'utf8').trim());
    if (!token || !Number.isInteger(port) || port <= 0) return null;
    return { baseUrl: `http://127.0.0.1:${port}`, token };
  } catch {
    return null;
  }
}

async function gateway(method, route, body, timeoutMs = 4000) {
  const gw = readGateway();
  if (!gw) throw new Error(NOT_RUNNING);
  let res;
  try {
    res = await fetch(gw.baseUrl + route, {
      method,
      headers: { Authorization: `Bearer ${gw.token}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch {
    throw new Error(NOT_RUNNING);
  }
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(json.error || `Nimbus answered ${res.status}.`);
  return json;
}

async function listTools() {
  try {
    const { tools = [] } = await gateway('GET', '/api/mcp/tools');
    return tools;
  } catch {
    return [];
  }
}

export function toMcpTool(tool) {
  return {
    name: tool.name,
    description: tool.description,
    inputSchema: tool.inputSchema && typeof tool.inputSchema === 'object' ? tool.inputSchema : { type: 'object', properties: {} },
    ...(tool.annotations ? { annotations: tool.annotations } : {}),
  };
}

const server = new Server(
  { name: 'nimbus-hub', version: '1.0.0' },
  {
    capabilities: { tools: { listChanged: true } },
    instructions: 'Tools from the MCP servers the user connected in Nimbus. Each description starts with the server name in brackets.',
  },
);

let lastSignature = '';
server.setRequestHandler(ListToolsRequestSchema, async () => {
  const tools = await listTools();
  lastSignature = tools.map((t) => t.name).sort().join('\n');
  return { tools: tools.map(toMcpTool) };
});

server.setRequestHandler(CallToolRequestSchema, async (request) => {
  try {
    const out = await gateway('POST', '/api/mcp/call', { name: request.params.name, args: request.params.arguments || {} }, CALL_TIMEOUT_MS);
    return { content: out.content || [], isError: Boolean(out.isError) };
  } catch (err) {
    return { content: [{ type: 'text', text: err?.message || String(err) }], isError: true };
  }
});

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url))) {
  await server.connect(new StdioServerTransport());
  // Tell the engine when servers are added, removed, connected or signed in, so it lists tools again.
  const timer = setInterval(async () => {
    const signature = (await listTools()).map((t) => t.name).sort().join('\n');
    if (signature !== lastSignature) {
      lastSignature = signature;
      server.sendToolListChanged().catch(() => {});
    }
  }, WATCH_MS);
  timer.unref();
}
