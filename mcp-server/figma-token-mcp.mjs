#!/usr/bin/env node
/**
 * Figma with a personal access token, for when Figma's online MCP server will not let Nimbus sign in
 * (it only registers apps on its own list). Reads files, frames, images, comments and projects through
 * Figma's REST API, and can post a comment. The token comes from FIGMA_TOKEN and is sent only to
 * api.figma.com.
 */
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';
import { pathToFileURL } from 'node:url';

const API = 'https://api.figma.com';
/** Most text one answer carries, so a large file does not swamp the bot. */
const MAX_TEXT = 120_000;

/** A file key and frame from a Figma link (or a bare key): figma.com/design/KEY/Name?node-id=1-2 → KEY, 1:2. */
export function parseFigmaRef(ref) {
  const text = String(ref || '').trim();
  const m = /figma\.com\/(?:file|design|proto|board|slides|make)\/([A-Za-z0-9]+)(?:\/[^?#]*)?(?:\?([^#]*))?/.exec(text);
  if (!m) return { key: /^[A-Za-z0-9]{10,}$/.test(text) ? text : '', node: '' };
  const node = new URLSearchParams(m[2] || '').get('node-id') || '';
  return { key: m[1], node: node.replace(/-/g, ':') };
}

/** Text that fits in one answer, saying how much was left out. */
export function fit(value, max = MAX_TEXT) {
  const text = typeof value === 'string' ? value : JSON.stringify(value, null, 1);
  return text.length <= max ? text : `${text.slice(0, max)}\n… ${text.length - max} more characters left out. Ask for one frame (node ids) or a smaller depth.`;
}

/** Figma's answer, or an error a person can act on. */
export async function figma(path, { token = process.env.FIGMA_TOKEN || '', method = 'GET', body, fetchFn = fetch } = {}) {
  if (!token) throw new Error('No Figma token. Add one in Nimbus: Connectors > Figma > Sign in.');
  const res = await fetchFn(`${API}${path}`, {
    method,
    headers: { 'X-Figma-Token': token, ...(body ? { 'Content-Type': 'application/json' } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {}),
    signal: AbortSignal.timeout(60_000),
  });
  const raw = await res.text();
  let data;
  try {
    data = raw ? JSON.parse(raw) : {};
  } catch {
    data = { message: raw.slice(0, 300) };
  }
  if (res.ok) return data;
  const said = data?.err || data?.message || res.statusText;
  if (res.status === 403) throw new Error(`Figma refused (${said}). The token may have expired or lack this scope, or this account cannot open the file.`);
  if (res.status === 404) throw new Error('Figma could not find that file or frame. Check the link, and that this account can open it.');
  if (res.status === 429) throw new Error('Figma asked to slow down. Wait a minute, then try again.');
  throw new Error(`Figma answered ${res.status}: ${said}`);
}

const text = (t) => ({ content: [{ type: 'text', text: fit(t) }] });
const failed = (err) => ({ isError: true, content: [{ type: 'text', text: err?.message || String(err) }] });
const keyOf = (ref) => {
  const { key } = parseFigmaRef(ref);
  if (!key) throw new Error('Give a Figma link or file key, like https://www.figma.com/design/AbC123/Name.');
  return key;
};
const nodeIds = (ref, ids) => [...(ids || []), parseFigmaRef(ref).node].map((x) => String(x || '').replace(/-/g, ':').trim()).filter(Boolean);
const run = (fn) => async (args) => {
  try {
    return text(await fn(args));
  } catch (err) {
    return failed(err);
  }
};

export function buildServer() {
  const server = new McpServer({ name: 'figma', version: '1.0.0' });
  const read = { readOnlyHint: true, openWorldHint: true };
  const file = z.string().describe('A Figma link (design, file, proto, board) or file key');

  server.registerTool('whoami', { description: 'The Figma account this token belongs to.', inputSchema: {}, annotations: read }, run(async () => {
    const me = await figma('/v1/me');
    return { handle: me.handle, email: me.email };
  }));

  server.registerTool(
    'get_file',
    {
      description: 'A Figma file: its pages, frames and layers, to a depth (1 = pages, 2 = top frames). If the link has a node-id, only that frame is returned.',
      inputSchema: { file, depth: z.number().int().min(1).max(6).optional().describe('How deep to go; default 2') },
      annotations: read,
    },
    run(async ({ file: ref, depth = 2 }) => {
      const key = keyOf(ref);
      const ids = nodeIds(ref);
      if (ids.length) return figma(`/v1/files/${key}/nodes?ids=${encodeURIComponent(ids.join(','))}&depth=${depth}`);
      return figma(`/v1/files/${key}?depth=${depth}`);
    }),
  );

  server.registerTool(
    'get_nodes',
    {
      description: 'Full details of some frames or layers (sizes, colors, text, auto layout), by node id ("1:2") or from a link with node-id.',
      inputSchema: { file, ids: z.array(z.string()).optional().describe('Node ids like "1:2"'), depth: z.number().int().min(1).max(10).optional() },
      annotations: read,
    },
    run(async ({ file: ref, ids, depth }) => {
      const list = nodeIds(ref, ids);
      if (!list.length) throw new Error('Name a frame: give node ids, or a link with ?node-id=.');
      return figma(`/v1/files/${keyOf(ref)}/nodes?ids=${encodeURIComponent(list.join(','))}${depth ? `&depth=${depth}` : ''}`);
    }),
  );

  server.registerTool(
    'get_images',
    {
      description: 'Picture links (png, jpg, svg or pdf) for frames or layers. The links last about 30 days.',
      inputSchema: {
        file,
        ids: z.array(z.string()).optional(),
        format: z.enum(['png', 'jpg', 'svg', 'pdf']).optional(),
        scale: z.number().min(0.01).max(4).optional(),
      },
      annotations: read,
    },
    run(async ({ file: ref, ids, format = 'png', scale = 2 }) => {
      const list = nodeIds(ref, ids);
      if (!list.length) throw new Error('Name a frame: give node ids, or a link with ?node-id=.');
      return figma(`/v1/images/${keyOf(ref)}?ids=${encodeURIComponent(list.join(','))}&format=${format}&scale=${scale}`);
    }),
  );

  server.registerTool('get_comments', { description: 'Comments on a Figma file.', inputSchema: { file }, annotations: read }, run(async ({ file: ref }) => {
    const { comments = [] } = await figma(`/v1/files/${keyOf(ref)}/comments`);
    return comments.map((c) => ({ id: c.id, by: c.user?.handle, at: c.created_at, resolved: !!c.resolved_at, text: c.message, frame: c.client_meta?.node_id }));
  }));

  server.registerTool('get_versions', { description: 'The saved versions of a Figma file, newest first.', inputSchema: { file }, annotations: read }, run(async ({ file: ref }) => {
    const { versions = [] } = await figma(`/v1/files/${keyOf(ref)}/versions`);
    return versions.map((v) => ({ id: v.id, at: v.created_at, label: v.label, by: v.user?.handle }));
  }));

  server.registerTool(
    'list_projects',
    { description: "A team's projects. The team id is in the team page link: figma.com/files/team/<id>/.", inputSchema: { team_id: z.string() }, annotations: read },
    run(async ({ team_id }) => figma(`/v1/teams/${encodeURIComponent(team_id)}/projects`)),
  );

  server.registerTool(
    'list_files',
    { description: 'The files in a Figma project.', inputSchema: { project_id: z.string() }, annotations: read },
    run(async ({ project_id }) => figma(`/v1/projects/${encodeURIComponent(project_id)}/files`)),
  );

  server.registerTool(
    'post_comment',
    {
      description: 'Post a comment on a Figma file, optionally on one frame. Everyone who can open the file sees it.',
      inputSchema: { file, message: z.string().min(1), node_id: z.string().optional() },
      annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: true },
    },
    run(async ({ file: ref, message, node_id }) => {
      const node = String(node_id || parseFigmaRef(ref).node || '').replace(/-/g, ':');
      const c = await figma(`/v1/files/${keyOf(ref)}/comments`, { method: 'POST', body: { message, ...(node ? { client_meta: { node_id: node, node_offset: { x: 0, y: 0 } } } : {}) } });
      return { posted: true, id: c.id };
    }),
  );

  return server;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await buildServer().connect(new StdioServerTransport());
}
