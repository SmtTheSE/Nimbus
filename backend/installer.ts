import fs from 'node:fs/promises';
import fsSync from 'node:fs';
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

function canWriteDirSync(dir: string): boolean {
  try {
    fsSync.accessSync(dir, fsSync.constants.W_OK);
    return true;
  } catch {
    return false;
  }
}

export function getOfficialWindowsInstallDir(): string {
  const localAppData = process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local');
  return path.join(localAppData, 'Programs', 'Nimbus');
}

export function getOfficialWindowsExe(): string {
  return path.join(getOfficialWindowsInstallDir(), 'Nimbus.exe');
}

export function getInstallTargets(): InstallTargets {
  if (process.platform === 'darwin') {
    const officialApp = '/Applications/Nimbus.app';
    const userApp = path.join(os.homedir(), 'Applications', 'Nimbus.app');
    const appDir = fsSync.existsSync(officialApp) || canWriteDirSync('/Applications') ? officialApp : userApp;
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
/**
 * Look for a real stable macOS signing identity (Developer ID Application or Apple Development) in the
 * login keychain so macOS TCC ties Accessibility & Screen Recording to a stable Designated Requirement
 * instead of an ad-hoc CDHash that breaks after every app rebuild/update.
 */
async function findStableMacSignIdentity(): Promise<{ hash: string; label: string } | null> {
  if (process.env.NIMBUS_SIGN_IDENTITY?.trim()) {
    const v = process.env.NIMBUS_SIGN_IDENTITY.trim();
    return { hash: v, label: v };
  }
  try {
    const { stdout } = await execFileAsync('security', ['find-identity', '-v', '-p', 'codesigning'], { timeout: 5000 });
    const entries: Array<{ hash: string; label: string; rank: number }> = [];
    for (const line of stdout.split(/\r?\n/)) {
      const m = line.match(/^\s*\d+\)\s+([0-9A-F]{40})\s+"([^"]+)"/);
      if (!m) continue;
      const [, hash, label] = m;
      if (/Developer ID Application/i.test(label)) entries.push({ hash, label, rank: 0 });
      else if (/Apple Development/i.test(label) && !/Created via API/i.test(label)) entries.push({ hash, label, rank: 1 });
      else if (/Apple Development/i.test(label)) entries.push({ hash, label, rank: 2 });
    }
    entries.sort((a, b) => a.rank - b.rank);
    return entries[0] ? { hash: entries[0].hash, label: entries[0].label } : null;
  } catch {
    return null;
  }
}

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
    const archFlag = process.arch === 'arm64' ? '--arm64' : '--x64';
    const unpackedCandidates = [
      path.join(APP_ROOT, 'release', process.arch === 'arm64' ? 'mac-arm64' : 'mac', 'Nimbus.app'),
      path.join(APP_ROOT, 'release', 'mac-arm64', 'Nimbus.app'),
      path.join(APP_ROOT, 'release', 'mac', 'Nimbus.app'),
    ];
    const ebBin = path.join(APP_ROOT, 'node_modules', '.bin', 'electron-builder');

    // Build a real, signed macOS .app bundle so macOS /Applications, Login Items, Accessibility,
    // and Screen Recording (TCC) recognize Nimbus as an official native app instead of dev Electron.app.
    // Prefer a stable keychain certificate (Developer ID / Apple Development) over ad-hoc '-' so
    // macOS TCC permissions survive future app updates without needing to be re-granted!
    let builtBundle: string | null = null;
    let signedWithLabel: string | null = null;
    if (await exists(ebBin)) {
      try {
        const stableId = await findStableMacSignIdentity();
        const ebArgs = ['--mac', 'dir', archFlag, '--publish', 'never'];
        if (stableId) {
          ebArgs.push(`-c.mac.identity=${stableId.hash}`);
        }
        await execFileAsync(ebBin, ebArgs, {
          cwd: APP_ROOT,
          timeout: 300_000,
          maxBuffer: 16 * 1024 * 1024,
        });
        if (stableId) signedWithLabel = stableId.label;
        for (const cand of unpackedCandidates) {
          if (await exists(path.join(cand, 'Contents', 'MacOS', 'Nimbus'))) {
            builtBundle = cand;
            break;
          }
        }
      } catch (err) {
        console.warn('[installer] electron-builder dir with stable identity failed, retrying ad-hoc:', (err as Error).message);
        try {
          await execFileAsync(ebBin, ['--mac', 'dir', archFlag, '--publish', 'never'], {
            cwd: APP_ROOT,
            timeout: 180_000,
            maxBuffer: 16 * 1024 * 1024,
          });
          for (const cand of unpackedCandidates) {
            if (await exists(path.join(cand, 'Contents', 'MacOS', 'Nimbus'))) {
              builtBundle = cand;
              break;
            }
          }
        } catch (err2) {
          console.warn('[installer] electron-builder dir failed, falling back:', (err2 as Error).message);
        }
      }
    }

    if (builtBundle) {
      await fs.mkdir(path.dirname(appBundle), { recursive: true });
      await fs.rm(appBundle, { recursive: true, force: true });
      await execFileAsync('ditto', [builtBundle, appBundle], { timeout: 60_000 });

      // Remove any stale duplicate ~/Applications/Nimbus.app shell wrapper so Spotlight &
      // System Settings Privacy panes only ever show the one official /Applications/Nimbus.app.
      const userApp = path.join(os.homedir(), 'Applications', 'Nimbus.app');
      if (appBundle !== userApp && (await exists(userApp))) {
        await fs.rm(userApp, { recursive: true, force: true }).catch(() => {});
      }

      // Register with LaunchServices so Spotlight, Launchpad, and System Settings see it immediately.
      const lsregister = '/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister';
      await execFileAsync(lsregister, ['-f', appBundle], { timeout: 10_000 }).catch(() => {});

      await fs.mkdir(path.dirname(targets.cliPath), { recursive: true });
      const cliScript = `#!/bin/zsh
open -a "${appBundle}" --args "$@"
`;
      await fs.writeFile(targets.cliPath, cliScript, { mode: 0o755 });
      await fs.chmod(targets.cliPath, 0o755);

      return {
        ok: true,
        ...(await getInstallStatus()),
        message: signedWithLabel
          ? `Installed signed Nimbus.app in ${path.dirname(appBundle)} (${signedWithLabel}) — macOS permissions persist across updates.`
          : `Installed official Nimbus.app in ${path.dirname(appBundle)}. Spotlight, Launchpad, and System Settings recognize it as Nimbus.`,
      };
    }

    // Fallback: lightweight launcher bundle if electron-builder is unavailable
    const contentsDir = path.join(appBundle, 'Contents');
    const macosDir = path.join(contentsDir, 'MacOS');
    const resDir = path.join(contentsDir, 'Resources');

    await fs.mkdir(macosDir, { recursive: true });
    await fs.mkdir(resDir, { recursive: true });

    const plist = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>CFBundleName</key>
  <string>Nimbus</string>
  <key>CFBundleDisplayName</key>
  <string>Nimbus</string>
  <key>CFBundleIdentifier</key>
  <string>io.github.smtthese.nimbus</string>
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

    const launcher = `#!/bin/zsh
export PATH="/opt/homebrew/bin:/usr/local/bin:$HOME/.local/bin:$PATH"
cd "${APP_ROOT}"
exec "${electronBin}" "${APP_ROOT}" "$@"
`;
    const execPath = path.join(macosDir, 'Nimbus');
    await fs.writeFile(execPath, launcher, { mode: 0o755 });
    await fs.chmod(execPath, 0o755);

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
      message: `Installed Nimbus in ${path.dirname(appBundle)}. Spotlight and Launchpad list it as Nimbus.`,
    };
  }

  if (process.platform === 'win32') {
    const startMenuPath = targets.appPath;
    const desktopPath = path.join(os.homedir(), 'Desktop', 'Nimbus.lnk');
    const installDir = getOfficialWindowsInstallDir();
    const officialExe = getOfficialWindowsExe();
    const escapePS = (s: unknown): string => String(s).replace(/'/g, "''");

    // Package a real Nimbus.exe Windows app via electron-builder (--win dir) so Task Manager,
    // Start Menu, Startup Apps, and Installed Apps recognize "Nimbus" instead of dev "Electron".
    const ebBin = path.join(APP_ROOT, 'node_modules', '.bin', 'electron-builder.cmd');
    const unpackedDir = path.join(APP_ROOT, 'release', 'win-unpacked');
    let targetExe = electronBin;
    let targetArgs = `"${APP_ROOT}"`;
    let targetWorkDir = APP_ROOT;
    let displayIcon = path.join(APP_ROOT, 'build', 'icon.ico');
    let installedRealExe = false;

    if (await exists(ebBin)) {
      try {
        await execFileAsync('cmd.exe', ['/c', ebBin, '--win', 'dir', '--publish', 'never'], {
          cwd: APP_ROOT,
          timeout: 240_000,
          maxBuffer: 16 * 1024 * 1024,
          windowsHide: true,
        });
        if (await exists(path.join(unpackedDir, 'Nimbus.exe'))) {
          await fs.mkdir(path.dirname(installDir), { recursive: true });
          await fs.rm(installDir, { recursive: true, force: true });
          await fs.cp(unpackedDir, installDir, { recursive: true, force: true });
          if (await exists(officialExe)) {
            targetExe = officialExe;
            targetArgs = '';
            targetWorkDir = installDir;
            displayIcon = `${officialExe},0`;
            installedRealExe = true;
          }
        }
      } catch (err) {
        console.warn('[installer] Windows electron-builder dir failed, falling back:', (err as Error).message);
      }
    }

    const uninstallKey = 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\Nimbus';
    const removeTargets = installedRealExe
      ? `'${escapePS(startMenuPath)}','${escapePS(desktopPath)}','${escapePS(targets.cliPath)}','${escapePS(installDir)}'`
      : `'${escapePS(startMenuPath)}','${escapePS(desktopPath)}','${escapePS(targets.cliPath)}'`;
    const ps = `
      $wsh = New-Object -ComObject WScript.Shell
      $icon = '${escapePS(displayIcon)}'
      foreach ($lnkPath in @('${escapePS(startMenuPath)}', '${escapePS(desktopPath)}')) {
        $dir = Split-Path $lnkPath
        if (-not (Test-Path $dir)) { New-Item -ItemType Directory -Force -Path $dir | Out-Null }
        $s = $wsh.CreateShortcut($lnkPath)
        $s.TargetPath = '${escapePS(targetExe)}'
        $s.Arguments = '${escapePS(targetArgs)}'
        $s.WorkingDirectory = '${escapePS(targetWorkDir)}'
        $s.Description = 'Nimbus'
        if ($icon) { $s.IconLocation = $icon }
        $s.Save()
      }
      $k = '${uninstallKey}'
      New-Item -Force -Path $k | Out-Null
      Set-ItemProperty -Path $k -Name DisplayName -Value 'Nimbus'
      Set-ItemProperty -Path $k -Name DisplayVersion -Value '${escapePS(version)}'
      Set-ItemProperty -Path $k -Name Publisher -Value 'Nimbus contributors'
      Set-ItemProperty -Path $k -Name InstallLocation -Value '${escapePS(targetWorkDir)}'
      if ($icon) { Set-ItemProperty -Path $k -Name DisplayIcon -Value $icon }
      Set-ItemProperty -Path $k -Name NoModify -Type DWord -Value 1
      Set-ItemProperty -Path $k -Name NoRepair -Type DWord -Value 1
      $remove = "Remove-Item -Force -Recurse -ErrorAction SilentlyContinue ${removeTargets}; Remove-Item -Force -Recurse -ErrorAction SilentlyContinue '${uninstallKey}'"
      Set-ItemProperty -Path $k -Name UninstallString -Value ('powershell.exe -NoProfile -NonInteractive -Command "' + $remove + '"')
    `;
    await execFileAsync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', ps], { windowsHide: true });

    await fs.mkdir(path.dirname(targets.cliPath), { recursive: true });
    const cliBody = installedRealExe
      ? `@echo off\r\nstart "" "${officialExe}" %*\r\n`
      : `@echo off\r\nstart "" "${electronBin}" "${APP_ROOT}" %*\r\n`;
    await fs.writeFile(targets.cliPath, cliBody, 'utf8');

    return {
      ok: true,
      ...(await getInstallStatus()),
      message: installedRealExe
        ? `Installed official Nimbus.exe in ${installDir}, Start menu, Desktop, and Installed apps.`
        : 'Installed Nimbus in the Start menu, on the Desktop, and in Installed apps.',
    };
  }

  return { ok: false, ...(await getInstallStatus()), message: `Native installer not implemented for ${process.platform}` };
}
