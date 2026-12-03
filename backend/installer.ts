import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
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

async function appVersion(): Promise<string> {
  try {
    const raw = await fs.readFile(path.join(APP_ROOT, 'package.json'), 'utf8');
    const version = JSON.parse(raw).version;
    return typeof version === 'string' && version.trim() ? version.trim() : '1.0.0';
  } catch {
    return '1.0.0';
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
  const version = await appVersion();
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
  <string>${version}</string>
  <key>CFBundleShortVersionString</key>
  <string>${version}</string>
  <key>CFBundleExecutable</key>
  <string>Nimbus</string>
  <key>CFBundlePackageType</key>
  <string>APPL</string>
  <key>CFBundleIconFile</key>
  <string>Nimbus</string>
  <key>LSApplicationCategoryType</key>
  <string>public.app-category.productivity</string>
  <key>NSHighResolutionCapable</key>
  <true/>
</dict>
</plist>
`;
    await fs.writeFile(path.join(contentsDir, 'Info.plist'), plist, 'utf8');
    // A 32px tray PNG is what Launchpad was showing. The bundle icon has to be the same mascot as the Dock.
    const iconPng = (await Promise.all(
      ['build/icon.png', 'assets/icon.png'].map(async (name) => {
        const file = path.join(APP_ROOT, name);
        return (await exists(file)) ? file : '';
      }),
    )).find(Boolean);
    if (iconPng) {
      await execFileAsync(process.execPath, [path.join(APP_ROOT, 'scripts', 'mac-icon.mjs'), iconPng, appBundle]);
    }
    await fs.rm(path.join(resDir, 'AppIcon.png'), { force: true });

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
      message: 'Installed Nimbus in Applications. Spotlight and Launchpad list it as Nimbus.',
    };
  }

  if (process.platform === 'win32') {
    const startMenuPath = targets.appPath;
    const desktopPath = path.join(os.homedir(), 'Desktop', 'Nimbus.lnk');
    const escapePS = (s: unknown): string => String(s).replace(/'/g, "''");

    const iconPath = path.join(APP_ROOT, 'build', 'icon.ico');
    const uninstallKey = 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\Nimbus';
    const ps = `
      $wsh = New-Object -ComObject WScript.Shell
      $icon = '${escapePS(iconPath)}'
      foreach ($lnkPath in @('${escapePS(startMenuPath)}', '${escapePS(desktopPath)}')) {
        $dir = Split-Path $lnkPath
        if (-not (Test-Path $dir)) { New-Item -ItemType Directory -Force -Path $dir | Out-Null }
        $s = $wsh.CreateShortcut($lnkPath)
        $s.TargetPath = '${escapePS(electronBin)}'
        $s.Arguments = '"${escapePS(APP_ROOT)}"'
        $s.WorkingDirectory = '${escapePS(APP_ROOT)}'
        $s.Description = 'Nimbus'
        if (Test-Path $icon) { $s.IconLocation = "$icon,0" }
        $s.Save()
      }
      $k = '${uninstallKey}'
      New-Item -Force -Path $k | Out-Null
      Set-ItemProperty -Path $k -Name DisplayName -Value 'Nimbus'
      Set-ItemProperty -Path $k -Name DisplayVersion -Value '${escapePS(version)}'
      Set-ItemProperty -Path $k -Name Publisher -Value 'Nimbus contributors'
      Set-ItemProperty -Path $k -Name InstallLocation -Value '${escapePS(APP_ROOT)}'
      if (Test-Path $icon) { Set-ItemProperty -Path $k -Name DisplayIcon -Value $icon }
      Set-ItemProperty -Path $k -Name NoModify -Type DWord -Value 1
      Set-ItemProperty -Path $k -Name NoRepair -Type DWord -Value 1
      $remove = "Remove-Item -Force -ErrorAction SilentlyContinue '${escapePS(startMenuPath)}','${escapePS(desktopPath)}','${escapePS(targets.cliPath)}'; Remove-Item -Force -Recurse -ErrorAction SilentlyContinue '${uninstallKey}'"
      Set-ItemProperty -Path $k -Name UninstallString -Value ('powershell.exe -NoProfile -NonInteractive -Command "' + $remove + '"')
    `;
    await execFileAsync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', ps], { windowsHide: true });

    await fs.mkdir(path.dirname(targets.cliPath), { recursive: true });
    await fs.writeFile(targets.cliPath, `@echo off\r\nstart "" "${electronBin}" "${APP_ROOT}" %*\r\n`, 'utf8');

    return {
      ok: true,
      ...(await getInstallStatus()),
      message: 'Installed Nimbus in the Start menu, on the Desktop, and in Installed apps.',
    };
  }

  return { ok: false, ...(await getInstallStatus()), message: `Native installer not implemented for ${process.platform}` };
}
