#!/usr/bin/env node
/**
 * Cross-platform CLI installer for Nimbus (macOS ~/Applications/Nimbus.app + Windows Start Menu/Desktop).
 * Run with: npm run install:app
 */
import { installNativeApp } from '../backend/installer.mjs';
import { registerNimbusMcpInAntigravity } from '../backend/antigravity-pro.mjs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const mcpPath = path.resolve(__dirname, '..', 'mcp-server', 'os-control-mcp.mjs');

async function main() {
  console.log('Installing Nimbus native desktop app...');
  const appRes = await installNativeApp();
  console.log(`  ✓ ${appRes.message}`);
  console.log(`    App: ${appRes.appPath}`);
  console.log(`    CLI: ${appRes.cliPath}`);

  try {
    const mcpRes = await registerNimbusMcpInAntigravity(mcpPath);
    console.log(`  ✓ Registered nimbus-os-control MCP in ${mcpRes.configPath}`);
  } catch (err) {
    console.warn(`  ! Skipped Antigravity MCP registration: ${err.message}`);
  }

  console.log('\nDone! Open Nimbus from Spotlight / Launchpad / Start Menu, or run `nimbus`.');
  console.log(
    process.platform === 'darwin'
      ? 'Shortcuts: ⌘I (Floating Cloud Mascot) · ⌘⇧I (Toggle Studio IDE)'
      : 'Shortcuts: Ctrl+I (Floating Cloud Mascot) · Ctrl+Shift+I (Toggle Studio IDE)'
  );
}

main().catch((err) => {
  console.error('Install failed:', err);
  process.exit(1);
});
