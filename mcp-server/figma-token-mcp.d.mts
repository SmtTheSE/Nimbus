import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
export function parseFigmaRef(ref: string): { key: string; node: string };
export function fit(value: unknown, max?: number): string;
export function figma(path: string, opts?: { token?: string; method?: string; body?: unknown; fetchFn?: typeof fetch }): Promise<any>;
export function buildServer(): McpServer;
