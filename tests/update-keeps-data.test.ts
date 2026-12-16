import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { getDataDir } from '../backend/store.ts';
import { WINDOWS_SILENT_ARGS } from '../backend/updates.ts';

const base = fs.readFileSync(path.join(import.meta.dirname, '..', 'electron-builder.base.yml'), 'utf8');

test('Windows: an update installs over the same per-user install and never deletes app data', () => {
  // The silent update runs the new setup over the old one; electron-builder's installer removes the
  // old files first, and would also wipe %APPDATA% if this were turned on.
  assert.doesNotMatch(base, /deleteAppDataOnUninstall:\s*true/);
  assert.match(base, /perMachine:\s*false/, 'per-user: no admin prompt, the same folder every update');
  assert.deepEqual([...WINDOWS_SILENT_ARGS], ['/S', '--force-run', '--updated'], 'silent, then Nimbus starts again');
});

test('settings live outside the app on every platform, so replacing the app keeps them', () => {
  const was = process.env.NIMBUS_DATA_DIR;
  delete process.env.NIMBUS_DATA_DIR;
  try {
    const dir = getDataDir();
    if (process.platform === 'win32') assert.match(dir, /AppData[\\/]Roaming[\\/]NimbusOrchestrator$/);
    else if (process.platform === 'darwin') assert.match(dir, /Library\/Application Support\/NimbusOrchestrator$/);
    assert.doesNotMatch(dir, /Nimbus\.app|Programs[\\/]Nimbus/, 'never inside the installed app');
  } finally {
    if (was !== undefined) process.env.NIMBUS_DATA_DIR = was;
  }
});

test('macOS: every build is signed with the one Nimbus certificate when it is available', () => {
  assert.match(base, /afterSign:\s*scripts\/stable-sign\.cjs/);
  const hook = fs.readFileSync(path.join(import.meta.dirname, '..', 'scripts', 'stable-sign.cjs'), 'utf8');
  assert.match(hook, /Nimbus Code Signing/);
  assert.ok(hook.includes('/certificate (leaf|root) = H"/'), 'the build fails if the signature is not certificate-based');
});
