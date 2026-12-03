// Run from source on macOS, the Dock, menu bar, Finder and permission prompts name the app after
// Electron's own bundle (node_modules/electron/dist/Electron.app). Make that dev bundle Nimbus.app,
// named Nimbus, and point the electron launcher at it. Packaged builds are named by electron-builder.
// Runs on postinstall (and never fails it); safe to run again.
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { installBundleIcon } from './mac-icon.mjs';

if (process.platform !== 'darwin') process.exit(0);

const pkg = path.resolve(import.meta.dirname, '..', 'node_modules', 'electron');
const dist = path.join(pkg, 'dist');
const pathTxt = path.join(pkg, 'path.txt');
const from = path.join(dist, 'Electron.app');
const to = path.join(dist, 'Nimbus.app');

try {
  if (existsSync(from) && !existsSync(to)) renameSync(from, to);
  if (!existsSync(to)) process.exit(0);

  // The electron launcher starts dist/<path.txt>. The executable inside stays "Electron": its helper
  // apps are found by that name.
  const exe = 'Nimbus.app/Contents/MacOS/Electron';
  if (existsSync(pathTxt) && readFileSync(pathTxt, 'utf8').trim() !== exe) writeFileSync(pathTxt, exe);

  const plist = path.join(to, 'Contents', 'Info.plist');
  const buddy = (cmd) => execFileSync('/usr/libexec/PlistBuddy', ['-c', cmd, plist], { encoding: 'utf8' }).trim();
  const get = (key) => { try { return buddy(`Print ${key}`); } catch { return null; } };
  for (const key of ['CFBundleName', 'CFBundleDisplayName']) {
    if (get(key) !== 'Nimbus') buddy(get(key) === null ? `Add ${key} string Nimbus` : `Set ${key} Nimbus`);
  }
  // Launchpad and the app switcher use this file. The Dock icon is set separately while the app runs.
  const root = path.resolve(import.meta.dirname, '..');
  const png = ['build/icon.png', 'assets/icon.png'].map((p) => path.join(root, p)).find((p) => existsSync(p));
  if (png && installBundleIcon(to, png) && get('CFBundleIconFile') !== 'Nimbus') {
    buddy(get('CFBundleIconFile') === null ? 'Add CFBundleIconFile string Nimbus' : 'Set CFBundleIconFile Nimbus');
  }
  // Editing Info.plist breaks the bundle's ad-hoc signature; sign it again so macOS still runs it.
  try { execFileSync('codesign', ['--verify', '--deep', to], { stdio: 'ignore' }); }
  catch { execFileSync('codesign', ['--force', '--deep', '--sign', '-', to], { stdio: 'ignore' }); }
  // Do not register this bundle. It is the process the ~/Applications launcher starts.
  // Registering it lists a second Nimbus in Launchpad and Spotlight.
  const lsregister = '/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister';
  try { execFileSync(lsregister, ['-u', to], { stdio: 'ignore' }); } catch { /* best effort */ }
  console.log('Dev Electron app is Nimbus.app.');
} catch (err) {
  // Never block npm install over a cosmetic name.
  console.warn('Could not rename the dev Electron app:', err.message);
}
