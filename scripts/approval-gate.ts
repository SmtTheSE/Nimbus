#!/usr/bin/env node
/**
 * Turn the Antigravity Bot approval gate on or off from the terminal (same as the Studio toggle).
 *
 *   npm run approval-gate -- on       # add Nimbus's PreToolUse hook to ~/.gemini/config/hooks.json
 *   npm run approval-gate -- off      # remove it (other hooks are kept)
 *   npm run approval-gate             # show status
 */
import fs from 'node:fs';
import { approvalHookStatus, setApprovalHook } from '../backend/antigravity-bot/approval-hook-install.ts';
import { getDataDir } from '../backend/store.ts';
import { compiledScript } from '../shared/paths.ts';

/** Prefer a node path that survives upgrades (Homebrew's versioned Cellar path does not). */
function stableNodePath(): string {
  for (const p of ['/opt/homebrew/bin/node', '/usr/local/bin/node']) {
    try {
      if (fs.realpathSync(p) === fs.realpathSync(process.execPath)) return p;
    } catch {
      // not installed there
    }
  }
  return process.execPath;
}

const arg = (process.argv[2] || 'status').toLowerCase();
// Antigravity runs the hook with plain node, so it must point at the compiled JS
const script = compiledScript('approval-hook');

if (arg === 'on' || arg === 'off') {
  const res = await setApprovalHook(arg === 'on', { nodePath: stableNodePath(), script, dataDir: getDataDir() });
  console.log(`Approval gate ${res.installed ? 'ON' : 'OFF'} (${res.file})`);
  if (res.installed) console.log('Restart Antigravity so it loads the hook.');
} else {
  const res = await approvalHookStatus();
  console.log(`Approval gate ${res.installed ? 'ON' : 'OFF'} (${res.file})`);
}
