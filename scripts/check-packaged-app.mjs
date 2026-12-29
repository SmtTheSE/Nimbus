#!/usr/bin/env node
/**
 * Verify a packaged Nimbus app includes production transitive dependencies
 * (electron-builder 26 can drop them when `npm list` cannot resolve paths)
 * and that the bundled MCP server can load shared/tasks.
 *
 * Usage: node scripts/check-packaged-app.mjs [path-to-Nimbus.app-or-resources-app]
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const REQUIRED_PACKAGES = [
  'cross-spawn',
  'zod',
  'ajv',
  'ajv-formats',
  'express',
  'hono',
  '@hono/node-server',
  'jose',
  'cors',
  'eventsource',
  'eventsource-parser',
  'express-rate-limit',
  'json-schema-typed',
  'pkce-challenge',
  'raw-body',
  'zod-to-json-schema',
  'content-type',
  'scheduler',
  '@modelcontextprotocol/sdk',
  'pdfjs-dist',
];

function toResourcesApp(input) {
  if (input.endsWith('.app')) {
    return path.join(input, 'Contents', 'Resources', 'app');
  }
  if (path.basename(input) === 'app' && fs.existsSync(path.join(input, 'package.json'))) {
    return input;
  }
  // Unpacked Windows build: .../win-unpacked or .../resources
  const win = path.join(input, 'resources', 'app');
  if (fs.existsSync(path.join(win, 'package.json'))) return win;
  return input;
}

function defaultAppRoots() {
  const rel = [
    'release/mac-arm64/Nimbus.app',
    'release/mac/Nimbus.app',
    'release/win-unpacked',
  ];
  return rel.map((p) => path.join(repoRoot, p)).filter((p) => fs.existsSync(p));
}

const requested = process.argv.slice(2);
const targets = (requested.length ? requested : defaultAppRoots()).map(toResourcesApp);
if (targets.length === 0) {
  throw new Error(
    'No packaged app found. Pass a path to Nimbus.app (or release/win-unpacked), or run electron-builder first.',
  );
}

for (const appRoot of targets) {
  const pkg = path.resolve(appRoot, 'package.json');
  assert.ok(fs.existsSync(pkg), `packaged app missing package.json: ${appRoot}`);
  const nodeModules = path.resolve(appRoot, 'node_modules');
  const require = createRequire(pkg);
  for (const name of REQUIRED_PACKAGES) {
    const manifest = path.join(nodeModules, ...name.split('/'), 'package.json');
    assert.ok(fs.existsSync(manifest), `missing packaged dependency ${name} in ${appRoot}`);
    try {
      require.resolve(name);
    } catch (err) {
      // Some packages (e.g. @modelcontextprotocol/sdk) are ESM-first; package.json on disk is enough
      // because we also import a concrete ESM entry below.
      if (name !== '@modelcontextprotocol/sdk') throw err;
    }
  }

  const stdio = path.join(nodeModules, '@modelcontextprotocol/sdk/dist/esm/client/stdio.js');
  assert.ok(fs.existsSync(stdio), `missing MCP sdk stdio.js in ${appRoot}`);
  await import(pathToFileURL(stdio).href);
  const authMod = path.join(nodeModules, '@modelcontextprotocol/sdk/dist/esm/client/auth.js');
  assert.ok(fs.existsSync(authMod), `missing MCP sdk auth.js in ${appRoot}`);
  await import(pathToFileURL(authMod).href);
  await import(pathToFileURL(path.join(nodeModules, 'zod/index.js')).href);
  await import(pathToFileURL(path.join(nodeModules, 'hono/dist/index.js')).href);
  const pdfReader = path.join(appRoot, 'mcp-server/pdf-text.mjs');
  const { readPdfText } = await import(pathToFileURL(pdfReader).href);
  const sample = await readPdfText(path.join(repoRoot, 'tests/fixtures/invoice-text.pdf'));
  assert.match(sample.pages[0]?.text || '', /INV-1001/, `packaged PDF text extraction failed in ${appRoot}`);

  assert.ok(fs.existsSync(path.join(appRoot, 'mcp-server/figma-token-mcp.mjs')), `missing mcp-server/figma-token-mcp.mjs in ${appRoot}`);
  const roadmap = path.join(appRoot, 'mcp-server/roadmap-file.mjs');
  assert.ok(fs.existsSync(roadmap), `missing mcp-server/roadmap-file.mjs in ${appRoot}`);
  const roadmapMod = await import(pathToFileURL(roadmap).href);
  assert.equal(typeof roadmapMod.resolveTasksModule, 'function');
  const tasksPath = roadmapMod.resolveTasksModule(path.dirname(roadmap));
  assert.ok(fs.existsSync(tasksPath), `roadmap-file could not resolve shared/tasks from ${appRoot}`);

  // macOS voice: the live dictation helper must ship inside the app, ready to run.
  if (appRoot.includes('.app/Contents/Resources')) {
    const helper = path.join(appRoot, 'dist-node/bin/nimbus-dictation');
    assert.ok(fs.existsSync(helper), `missing dist-node/bin/nimbus-dictation (macOS voice) in ${appRoot}`);
    fs.accessSync(helper, fs.constants.X_OK);
  }

  console.log(`PASS: packaged app ok (${REQUIRED_PACKAGES.length} deps + MCP sdk stdio + roadmap tasks) at ${appRoot}`);
}
