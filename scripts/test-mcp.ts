#!/usr/bin/env node
/**
 * End-to-end integration test for:
 * 1. Cross-platform OS Control MCP Server (24 tools via live Stdio MCP protocol)
 * 2. Smart Guard policy enforcement (safe tools auto-run, guarded tools request approval)
 * 3. Multi-Agent Orchestrator + Quality Guardian QC verification
 */
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs/promises';
import { NimbusStore } from '../backend/store.ts';
import { McpHub } from '../backend/mcp-hub.ts';
import { NimbusOrchestrator } from '../backend/orchestrator.ts';

const tmpDataDir = path.join(os.tmpdir(), `nimbus-test-${Date.now()}`);
// The hub reads permissions and Autonomous mode from NIMBUS_DATA_DIR: keep it off the person's real settings
process.env.NIMBUS_DATA_DIR = tmpDataDir;

async function main(): Promise<void> {
  console.log('1. Booting NimbusStore & McpHub...');
  const store = new NimbusStore(tmpDataDir);
  await store.load();
  const hub = new McpHub(store);
  await hub.connectAllEnabled();

  const snap = hub.getSnapshot();
  const builtin = snap.servers.find((s: { id: string }) => s.id === 'nimbus-os-control');
  assert.ok(builtin, 'Built-in OS control MCP server should exist');
  assert.equal(builtin.status, 'connected', `Expected connected, got ${builtin.status}: ${builtin.error}`);
  assert.ok(builtin.toolCount >= 24, `Expected >= 24 OS control tools, got ${builtin.toolCount}`);
  console.log(`   ✓ Connected nimbus-os-control with ${builtin.toolCount} live tools`);

  console.log('2. Calling os_system_info and os_fs_list over live MCP...');
  const sysRes = await hub.callTool('nimbus-os-control', 'os_system_info', {});
  assert.equal(sysRes.isError, false);
  assert.ok(sysRes.parsed?.hostname, 'os_system_info should return hostname');
  console.log(`   ✓ OS detected: ${sysRes.parsed.osFamily} (${sysRes.parsed.osVersion}) on ${sysRes.parsed.hostname}`);

  const fsRes = await hub.callTool('nimbus-os-control', 'os_fs_list', { dirPath: '~' });
  assert.equal(fsRes.isError, false);
  assert.ok(Array.isArray(fsRes.parsed?.items), 'os_fs_list should return items array');
  console.log(`   ✓ Workspace-free os_fs_list(~) returned ${fsRes.parsed.count} items`);

  console.log('3. Testing Smart Guard approval gate on guarded tool (os_shell_exec)...');
  // Default safety mode is 'auto' (autonomous, no prompts); the approval gate only applies in 'smart'/'strict'
  store.updateSettings({ safetyMode: 'smart' });
  let approvalPrompted = false;
  hub.once('approval:request', (req: { id: string; toolName: string }) => {
    approvalPrompted = true;
    assert.equal(req.toolName, 'os_shell_exec');
    hub.resolveApproval(req.id, 'allow');
  });
  const shellRes = await hub.callTool('nimbus-os-control', 'os_shell_exec', { command: 'echo nimbus-ok' });
  assert.equal(approvalPrompted, true, 'Smart Guard must prompt before os_shell_exec');
  assert.ok(shellRes.parsed?.stdout?.includes('nimbus-ok'), 'Expected nimbus-ok in shell stdout');
  console.log('   ✓ Smart Guard prompted & executed guarded os_shell_exec after approval');

  console.log('4. Testing Multi-Agent Orchestrator + Quality Guardian QC...');
  const orch = new NimbusOrchestrator(store, hub);
  const run = await orch.runPrompt({ prompt: '/qc', source: 'studio' });
  assert.equal(run.ok, true, 'Orchestrator /qc run should succeed');
  assert.equal(run.trace.qc.status, 'verified', 'Quality Guardian should verify clean run');
  assert.ok(run.trace.agentsUsed.includes('quality-guardian'), 'Quality Guardian should participate');
  console.log(`   ✓ Orchestrator /qc verified (QC score: ${run.trace.qc.score}%, steps: ${run.trace.steps.length})`);

  await hub.shutdown();
  await fs.rm(tmpDataDir, { recursive: true, force: true });
  console.log('\nALL NIMBUS MCP & ORCHESTRATOR TESTS PASSED ✓');
}

main().catch((err: unknown) => {
  console.error('TEST FAILED:', err);
  process.exit(1);
});
