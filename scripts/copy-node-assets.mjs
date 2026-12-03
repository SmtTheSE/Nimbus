#!/usr/bin/env node
/**
 * Copies plain-JS runtime assets (mcp-server/) into dist-node/ after `tsc -p tsconfig.node.json`
 * so compiled backend modules (e.g. dist-node/backend/mcp-hub.js and orchestrator.js) resolve
 * relative imports like `../mcp-server/tool-risk.mjs` identically to source runs.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const srcDir = path.join(root, 'mcp-server');
const distDir = path.join(root, 'dist-node', 'mcp-server');

if (!fs.existsSync(srcDir)) {
  throw new Error(`Expected source directory not found: ${srcDir}`);
}

fs.mkdirSync(path.dirname(distDir), { recursive: true });
fs.rmSync(distDir, { recursive: true, force: true });
fs.cpSync(srcDir, distDir, { recursive: true });
