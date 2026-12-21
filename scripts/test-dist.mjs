#!/usr/bin/env node
/**
 * Built-bundle smoke test for `dist-node/`.
 *
 * Imports the compiled backend modules directly from `dist-node/` (matching what
 * `electron .` and compiled CLI entrypoints load at runtime) so missing compiled
 * assets or broken relative imports (e.g. `../mcp-server/tool-risk.mjs`) fail CI
 * on both macOS and Windows.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const distNode = path.join(root, 'dist-node');

assert.ok(fs.existsSync(distNode), 'dist-node/ not found — run `npm run build:node` first');

const requiredFiles = [
  'electron/entry.js',
  'electron/main.js',
  'electron/show-me-helper.js',
  'electron/preload.mjs',
  'electron/tray-icon.js',
  'mcp-server/tool-risk.mjs',
  'mcp-server/os-control-mcp.mjs',
  'mcp-server/figma-token-mcp.mjs',
  'scripts/nimbus-runner.js',
  'scripts/approval-hook.js',
  'scripts/approval-gate.js',
  'scripts/agbot.js',
  'scripts/install-app.js',
];

for (const rel of requiredFiles) {
  const full = path.join(distNode, rel);
  assert.ok(fs.existsSync(full), `Missing compiled/copied artifact: dist-node/${rel}`);
}

// Verify every static relative import inside dist-node/electron/main.js exists on disk
// (main.js itself imports 'electron', so it cannot be imported under plain node).
const electronMainPath = path.join(distNode, 'electron', 'main.js');
const electronMainSrc = fs.readFileSync(electronMainPath, 'utf8');
const relImportRe = /\bimport\s+[^;]*?\bfrom\s+['"](\.[^'"]+)['"]/g;
const checkedMainImports = [];
for (const match of electronMainSrc.matchAll(relImportRe)) {
  const spec = match[1];
  const resolved = path.resolve(path.dirname(electronMainPath), spec);
  assert.ok(fs.existsSync(resolved), `dist-node/electron/main.js imports missing file: ${spec} (${resolved})`);
  checkedMainImports.push(spec);
}
assert.ok(checkedMainImports.length > 0, 'Expected relative imports in dist-node/electron/main.js');

// Isolate any store paths created during module instantiation.
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nimbus-dist-smoke-'));
process.env.NIMBUS_DATA_DIR = tmpDir;

try {
  const loadDist = (rel) => import(pathToFileURL(path.join(distNode, rel)).href);

  const [
    pathsMod,
    toolRiskMod,
    storeMod,
    mcpHubMod,
    orchestratorMod,
    llmMod,
    antigravityProMod,
    installerMod,
    routinesMod,
    gatewayMod,
    runnerLockMod,
    bgRunnerMod,
    approvalHookInstallMod,
    trayIconMod,
  ] = await Promise.all([
    loadDist('shared/paths.js'),
    loadDist('mcp-server/tool-risk.mjs'),
    loadDist('backend/store.js'),
    loadDist('backend/mcp-hub.js'),
    loadDist('backend/orchestrator.js'),
    loadDist('backend/llm-providers.js'),
    loadDist('backend/antigravity-pro.js'),
    loadDist('backend/installer.js'),
    loadDist('backend/routines.js'),
    loadDist('backend/gateway-server.js'),
    loadDist('backend/runner-lock.js'),
    loadDist('backend/background-runner.js'),
    loadDist('backend/antigravity-bot/approval-hook-install.js'),
    loadDist('electron/tray-icon.js'),
  ]);

  // Verify shared/paths resolves back to the repo root from inside dist-node/
  assert.equal(path.resolve(pathsMod.projectRoot()), root);

  // Verify copied tool-risk.mjs exports behave as expected
  assert.equal(toolRiskMod.classifyToolRisk('os_shell_exec'), 'guarded');
  assert.equal(toolRiskMod.classifyToolRisk('os_system_info'), 'safe');
  assert.equal(toolRiskMod.requiresApproval('strict', 'os_system_info'), true);
  assert.equal(toolRiskMod.requiresApproval('auto', 'os_shell_exec'), false);

  // Instantiate core backend graph from compiled dist-node/ modules
  const store = new storeMod.NimbusStore();
  const mcpHub = new mcpHubMod.McpHub(store);
  const orchestrator = new orchestratorMod.NimbusOrchestrator(store, mcpHub);
  const routines = new routinesMod.RoutineScheduler(store, orchestrator);
  const gateway = new gatewayMod.NimbusGatewayServer({ store, mcpHub, orchestrator, routines });

  assert.ok(fs.existsSync(mcpHub.getBuiltinMcpPath()), `Built-in MCP server missing: ${mcpHub.getBuiltinMcpPath()}`);
  assert.ok(Array.isArray(orchestratorMod.AGENT_ROSTER) && orchestratorMod.AGENT_ROSTER.length > 0);
  assert.equal(typeof llmMod.getDynamicModelCatalog, 'function');
  assert.equal(typeof antigravityProMod.detectAntigravityProStatus, 'function');
  assert.equal(typeof installerMod.getInstallStatus, 'function');
  assert.equal(typeof runnerLockMod.takeOverLock, 'function');
  assert.equal(typeof bgRunnerMod.backgroundRunnerStatus, 'function');
  assert.equal(typeof approvalHookInstallMod.approvalHookStatus, 'function');
  assert.ok(Buffer.isBuffer(trayIconMod.createCloudTrayPngBuffer()));
  assert.equal(gateway.getInfo().running, false);

  console.log(
    `PASS: dist-node smoke test (${checkedMainImports.length} main.js relative imports + 14 compiled modules verified)`
  );
} finally {
  fs.rmSync(tmpDir, { recursive: true, force: true });
}
