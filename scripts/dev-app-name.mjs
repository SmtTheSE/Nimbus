// Run from source on macOS, the menu bar and Dock read the app name from Electron's own bundle,
// which says "Electron". Rename that dev bundle to Nimbus. Packaged builds are named by electron-builder.
// Runs on postinstall (and never fails it); safe to run again.
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';

if (process.platform !== 'darwin') process.exit(0);
const app = path.resolve(import.meta.dirname, '..', 'node_modules', 'electron', 'dist', 'Electron.app');
const plist = path.join(app, 'Contents', 'Info.plist');
if (!existsSync(plist)) process.exit(0);

const get = (key) => { try { return execFileSync('/usr/libexec/PlistBuddy', ['-c', `Print ${key}`, plist], { encoding: 'utf8' }).trim(); } catch { return null; } };
let changed = false;
try {
for (const key of ['CFBundleName', 'CFBundleDisplayName']) {
  if (get(key) === 'Nimbus') continue;
  const cmd = get(key) === null ? `Add ${key} string Nimbus` : `Set ${key} Nimbus`;
  execFileSync('/usr/libexec/PlistBuddy', ['-c', cmd, plist]);
  changed = true;
}
} catch (err) {
  // Never block npm install over a cosmetic name.
  console.warn('Could not rename the dev Electron app:', err.message);
}
if (changed) {
  // Tell Launch Services the bundle changed so the new name shows on the next launch.
  try { execFileSync('/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister', ['-f', app]); } catch { /* best effort */ }
  console.log('Named the dev Electron app Nimbus.');
}
