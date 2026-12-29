/**
 * Nimbus's entry point. Normally it loads the app (main.ts). Started with --nimbus-showme-helper it is
 * instead the small macOS helper that draws Show me (show-me-helper.ts), and loads nothing else.
 *
 * On Windows, if Nimbus is launched while the NSIS installer is still copying node_modules (.updating
 * sentinel present), wait briefly before importing main.ts so we never crash on half-extracted packages.
 */
import path from 'node:path';
import { waitForWindowsUpdateLock } from './update-lock.ts';

if (process.platform === 'win32' && !process.env.ELECTRON_RUN_AS_NODE) {
  await waitForWindowsUpdateLock(path.join(path.dirname(process.execPath), '.updating'));
}

if (process.argv.includes('--nimbus-showme-helper')) await import('./show-me-helper.ts');
else await import('./main.ts');
