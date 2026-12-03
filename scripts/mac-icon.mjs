// Installs the Nimbus mascot as a real macOS bundle icon (Nimbus.icns).
// The Dock can be set at runtime; Spotlight, Launchpad, Finder and the app switcher read the bundle icon.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, mkdirSync, rmSync, unlinkSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const SIZES = [
  [16, 'icon_16x16.png'],
  [32, 'icon_16x16@2x.png'],
  [32, 'icon_32x32.png'],
  [64, 'icon_32x32@2x.png'],
  [128, 'icon_128x128.png'],
  [256, 'icon_128x128@2x.png'],
  [256, 'icon_256x256.png'],
  [512, 'icon_256x256@2x.png'],
  [512, 'icon_512x512.png'],
  [1024, 'icon_512x512@2x.png'],
];

const LSREGISTER = '/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister';

/**
 * Writes Contents/Resources/Nimbus.icns from a PNG.
 * The file name is part of the icon cache key. Replacing AppIcon.png in place left
 * Spotlight and Launchpad on the old faceless cloud, so the mascot lives under a new name.
 */
export function installBundleIcon(appPath, pngPath) {
  if (process.platform !== 'darwin') return false;
  if (!existsSync(appPath) || !existsSync(pngPath)) return false;
  const tmp = mkdtempSync(path.join(os.tmpdir(), 'nimbus-icon-'));
  try {
    const iconset = path.join(tmp, 'Nimbus.iconset');
    mkdirSync(iconset);
    for (const [size, name] of SIZES) {
      execFileSync('sips', ['-z', String(size), String(size), pngPath, '--out', path.join(iconset, name)], {
        stdio: 'ignore',
      });
    }
    const resources = path.join(appPath, 'Contents', 'Resources');
    mkdirSync(resources, { recursive: true });
    execFileSync('iconutil', ['-c', 'icns', iconset, '-o', path.join(resources, 'Nimbus.icns')], { stdio: 'ignore' });
    for (const staleName of ['AppIcon.png', 'AppIcon.icns']) {
      const stale = path.join(resources, staleName);
      if (existsSync(stale)) unlinkSync(stale);
    }
    return true;
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}

/** Tells Launch Services and Spotlight to list this bundle under its current name and icon. */
export function registerMacApp(appPath) {
  if (process.platform !== 'darwin' || !existsSync(appPath)) return;
  try { execFileSync(LSREGISTER, ['-f', appPath], { stdio: 'ignore' }); } catch { /* best effort */ }
  try { execFileSync('mdimport', [appPath], { stdio: 'ignore' }); } catch { /* best effort */ }
}

const pngArg = process.argv[2];
const appArg = process.argv[3];
if (pngArg && appArg) {
  const ok = installBundleIcon(appArg, pngArg);
  if (!ok) {
    console.error('Could not install the app icon.');
    process.exit(1);
  }
  registerMacApp(appArg);
  console.log(`Installed Nimbus.icns in ${appArg}`);
}
