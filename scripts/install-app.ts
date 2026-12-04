#!/usr/bin/env node
/**
 * Cross-platform CLI installer for Nimbus (macOS ~/Applications/Nimbus.app + Windows Start Menu/Desktop).
 * Run with: npm run install:app
 */
import { installNativeApp } from '../backend/installer.ts';
import { registerNimbusMcpInAntigravity } from '../backend/antigravity-pro.ts';
import fs from 'node:fs';
import path from 'node:path';
import { projectRoot } from '../shared/paths.ts';

async function main(): Promise<void> {
  console.log('Installing Nimbus native desktop app...');
  const appRes = await installNativeApp();
  console.log(`  ✓ ${appRes.message}`);
  console.log(`    App: ${appRes.appPath}`);
  console.log(`    CLI: ${appRes.cliPath}`);

  const packagedMcp = path.join(appRes.appPath, 'Contents', 'Resources', 'app', 'mcp-server', 'os-control-mcp.mjs');
  const mcpPath = fs.existsSync(packagedMcp)
    ? packagedMcp
    : path.resolve(projectRoot(), 'mcp-server', 'os-control-mcp.mjs');

  try {
    const mcpRes = await registerNimbusMcpInAntigravity(mcpPath);
    console.log(`  ✓ Registered nimbus-os-control MCP in ${mcpRes.configPath}`);
  } catch (err) {
    console.warn(`  ! Skipped Antigravity MCP registration: ${(err as Error).message}`);
  }

  console.log('\nDone! Open Nimbus from Spotlight / Launchpad / Start Menu, or run `nimbus`.');
  console.log(
    process.platform === 'darwin'
      ? 'Shortcuts: ⌘I (Floating Cloud Mascot) · ⌘⇧I (Toggle Studio IDE)'
      : 'Shortcuts: Ctrl+I (Floating Cloud Mascot) · Ctrl+Shift+I (Toggle Studio IDE)'
  );
}

main().catch((err: unknown) => {
  console.error('Install failed:', err);
  process.exit(1);
});
