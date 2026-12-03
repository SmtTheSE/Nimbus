import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { createCloudTrayPngBuffer } from '../electron/tray-icon.ts';
import { isPackagedApp, projectRoot } from '../shared/paths.ts';

const execFileAsync = promisify(execFile);
const APP_ROOT = projectRoot();

export interface InstallTargets {
  platform: NodeJS.Platform;
  appPath: string;
  cliPath: string;
}

export interface InstallStatus extends InstallTargets {
  appRoot: string;
  appInstalled: boolean;
  cliInstalled: boolean;
}

export interface InstallResult extends InstallStatus {
  ok: boolean;
  message: string;
}

export function getInstallTargets(): InstallTargets {
  if (process.platform === 'darwin') {
    const appDir = path.join(os.homedir(), 'Applications', 'Nimbus.app');
    const cliPath = path.join(os.homedir(), '.local', 'bin', 'nimbus');
    return { platform: 'darwin', appPath: appDir, cliPath };
  }
  if (process.platform === 'win32') {
    const startMenu = path.join(
      process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming'),
      'Microsoft',
      'Windows',
      'Start Menu',
      'Programs',
      'Nimbus.lnk'
    );
    const cliPath = path.join(os.homedir(), '.nimbus', 'bin', 'nimbus.cmd');
    return { platform: 'win32', appPath: startMenu, cliPath };
  }
  return {
    platform: process.platform,
    appPath: path.join(os.homedir(), '.local', 'share', 'applications', 'nimbus.desktop'),
    cliPath: path.join(os.homedir(), '.local', 'bin', 'nimbus'),
  };
}

async function exists(p: string): Promise<boolean> {
  try {
    await fs.access(p);
    return true;
  } catch {
    return false;
  }
}

export async function getInstallStatus(): Promise<InstallStatus> {
  const targets = getInstallTargets();
  const [appInstalled, cliInstalled] = await Promise.all([
    exists(targets.appPath),
    exists(targets.cliPath),
  ]);
  return {
    ...targets,
    appRoot: APP_ROOT,
    // A downloaded build is already installed by its own installer (dmg / setup.exe).
    appInstalled: appInstalled || isPackagedApp(),
    cliInstalled,
  };
}

/**
 * Installs Nimbus as a native Spotlight/Launchpad macOS app (`~/Applications/Nimbus.app`)
 * or Windows Start Menu + Desktop shortcut (`Nimbus.lnk`), plus a `nimbus` CLI command.
 */
export async function installNativeApp(): Promise<InstallResult> {
  const targets = getInstallTargets();
  if (isPackagedApp()) {
    return { ok: true, ...(await getInstallStatus()), message: 'Nimbus is already installed.' };
  }
  const electronBin =
    process.platform === 'win32'
      ? path.join(APP_ROOT, 'node_modules', '.bin', 'electron.cmd')
      : path.join(APP_ROOT, 'node_modules', '.bin', 'electron');

  if (process.platform === 'darwin') {
    const appBundle = targets.appPath;
    const contentsDir = path.join(appBundle, 'Contents');
    const macosDir = path.join(contentsDir, 'MacOS');
    const resDir = path.join(contentsDir, 'Resources');

    await fs.mkdir(macosDir, { recursive: true });
    await fs.mkdir(resDir, { recursive: true });

    // Write Info.plist so macOS Spotlight, Launchpad, and Dock recognize Nimbus.app
    const plist = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>CFBundleName</key>
  <string>Nimbus</string>
  <key>CFBundleDisplayName</key>
  <string>Nimbus</string>
  <key>CFBundleIdentifier</key>
  <string>com.nimbus.orchestrator</string>
  <key>CFBundleVersion</key>
  <string>1.0.0</string>
  <key>CFBundleShortVersionString</key>
  <string>1.0.0</string>
  <key>CFBundleExecutable</key>
  <string>Nimbus</string>
  <key>CFBundlePackageType</key>
  <string>APPL</string>
  <key>CFBundleIconFile</key>
  <string>AppIcon</string>
  <key>NSHighResolutionCapable</key>
  <true/>
</dict>
</plist>
`;
    await fs.writeFile(path.join(contentsDir, 'Info.plist'), plist, 'utf8');
    await fs.writeFile(path.join(resDir, 'AppIcon.png'), createCloudTrayPngBuffer());

    // Launcher script inside Nimbus.app/Contents/MacOS/Nimbus
    const launcher = `#!/bin/zsh
export PATH="/opt/homebrew/bin:/usr/local/bin:$HOME/.local/bin:$PATH"
cd "${APP_ROOT}"
exec "${electronBin}" "${APP_ROOT}" "$@"
`;
    const execPath = path.join(macosDir, 'Nimbus');
    await fs.writeFile(execPath, launcher, { mode: 0o755 });
    await fs.chmod(execPath, 0o755);

    // Also install `nimbus` CLI into ~/.local/bin/nimbus
    await fs.mkdir(path.dirname(targets.cliPath), { recursive: true });
    const cliScript = `#!/bin/zsh
export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"
nohup "${electronBin}" "${APP_ROOT}" "$@" >/dev/null 2>&1 &
`;
    await fs.writeFile(targets.cliPath, cliScript, { mode: 0o755 });
    await fs.chmod(targets.cliPath, 0o755);

    return {
      ok: true,
      ...(await getInstallStatus()),
      message: `Installed Nimbus.app in ~/Applications and CLI at ~/.local/bin/nimbus`,
    };
  }

  if (process.platform === 'win32') {
    const startMenuPath = targets.appPath;
    const desktopPath = path.join(os.homedir(), 'Desktop', 'Nimbus.lnk');
    const escapePS = (s: unknown): string => String(s).replace(/'/g, "''");

    const ps = `
      $wsh = New-Object -ComObject WScript.Shell
      foreach ($lnkPath in @('${escapePS(startMenuPath)}', '${escapePS(desktopPath)}')) {
        $s = $wsh.CreateShortcut($lnkPath)
        $s.TargetPath = '${escapePS(electronBin)}'
        $s.Arguments = '"${escapePS(APP_ROOT)}"'
        $s.WorkingDirectory = '${escapePS(APP_ROOT)}'
        $s.Description = 'Nimbus Cloud Mascot & OS Control MCP'
        $s.Save()
      }
    `;
    await execFileAsync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', ps], { windowsHide: true });

    await fs.mkdir(path.dirname(targets.cliPath), { recursive: true });
    await fs.writeFile(targets.cliPath, `@echo off\r\nstart "" "${electronBin}" "${APP_ROOT}" %*\r\n`, 'utf8');

    return {
      ok: true,
      ...(await getInstallStatus()),
      message: 'Installed Nimbus Start Menu & Desktop shortcuts and CLI launcher.',
    };
  }

  return { ok: false, ...(await getInstallStatus()), message: `Native installer not implemented for ${process.platform}` };
}
