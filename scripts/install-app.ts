#!/usr/bin/env node
/**
 * Cross-platform CLI installer for Nimbus (macOS ~/Applications/Nimbus.app + Windows Start Menu/Desktop).
 * Run with: npm run install:app
 */
import { getOfficialWindowsExe, getOfficialWindowsInstallDir, installNativeApp } from '../backend/installer.ts';
import { registerNimbusMcpInAntigravity } from '../backend/antigravity-pro.ts';
import { backgroundRunnerStatus, setBackgroundRunner } from '../backend/background-runner.ts';
import { getDataDir } from '../backend/store.ts';
import fs from 'node:fs';
import path from 'node:path';
import { projectRoot } from '../shared/paths.ts';

async function main(): Promise<void> {
  console.log('Installing Nimbus native desktop app...');
  const appRes = await installNativeApp();
  console.log(`  ✓ ${appRes.message}`);
  console.log(`    App: ${appRes.appPath}`);
  console.log(`    CLI: ${appRes.cliPath}`);

  const packagedMacMcp = path.join(appRes.appPath, 'Contents', 'Resources', 'app', 'mcp-server', 'os-control-mcp.mjs');
  const packagedWinMcp = path.join(getOfficialWindowsInstallDir(), 'resources', 'app', 'mcp-server', 'os-control-mcp.mjs');
  const mcpPath =
    process.platform === 'darwin' && fs.existsSync(packagedMacMcp)
      ? packagedMacMcp
      : process.platform === 'win32' && fs.existsSync(packagedWinMcp)
        ? packagedWinMcp
        : path.resolve(projectRoot(), 'mcp-server', 'os-control-mcp.mjs');

  try {
    const mcpRes = await registerNimbusMcpInAntigravity(mcpPath);
    console.log(`  ✓ Registered nimbus-os-control MCP in ${mcpRes.configPath}`);
  } catch (err) {
    console.warn(`  ! Skipped Antigravity MCP registration: ${(err as Error).message}`);
  }

  // If the background runner is already installed, re-point it at the real Nimbus binary (macOS or Windows)
  // so OS Login Items / Task Scheduler show "Nimbus", never "Electron".
  if (process.platform === 'darwin') {
    const runner = await backgroundRunnerStatus().catch(() => ({ supported: false, installed: false }));
    const realBin = path.join(appRes.appPath, 'Contents', 'MacOS', 'Nimbus');
    const realScript = path.join(appRes.appPath, 'Contents', 'Resources', 'app', 'dist-node', 'scripts', 'nimbus-runner.js');
    if (runner.installed && fs.existsSync(realBin) && fs.existsSync(realScript)) {
      const dataDir = getDataDir();
      await setBackgroundRunner(true, {
        nodePath: realBin,
        runnerScript: realScript,
        dataDir,
        logDir: path.join(dataDir, 'logs'),
        env: { ELECTRON_RUN_AS_NODE: '1' },
      }).catch(() => {});
      console.log('  ✓ Updated macOS background runner LaunchAgent to use /Applications/Nimbus.app');
    }
  } else if (process.platform === 'win32') {
    const runner = await backgroundRunnerStatus().catch(() => ({ supported: false, installed: false }));
    const realBin = getOfficialWindowsExe();
    const realScript = path.join(getOfficialWindowsInstallDir(), 'resources', 'app', 'dist-node', 'scripts', 'nimbus-runner.js');
    if (runner.installed && fs.existsSync(realBin) && fs.existsSync(realScript)) {
      const dataDir = getDataDir();
      await setBackgroundRunner(true, {
        nodePath: realBin,
        runnerScript: realScript,
        dataDir,
        logDir: path.join(dataDir, 'logs'),
        env: { ELECTRON_RUN_AS_NODE: '1' },
      }).catch(() => {});
      console.log('  ✓ Updated Windows background runner task to use Nimbus.exe');
    }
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
