import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

// On macOS, setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true }) quietly turns the whole app
// into a background "UIElement": no Dock icon, no app menu, no ⌘-Tab. Nimbus is a real app, so every
// call must pass skipTransformProcessType: true.
test('no floating window turns Nimbus into a background app without a Dock icon', () => {
  const dir = path.join(import.meta.dirname, '..', 'electron');
  let calls = 0;
  for (const file of fs.readdirSync(dir).filter((f) => /\.(ts|mts)$/.test(f))) {
    const src = fs.readFileSync(path.join(dir, file), 'utf8');
    for (const m of src.matchAll(/setVisibleOnAllWorkspaces\(([^)]*)\)/g)) {
      calls += 1;
      if (/visibleOnFullScreen:\s*true/.test(m[1])) assert.match(m[1], /skipTransformProcessType:\s*true/, `${file}: ${m[0]}`);
    }
  }
  assert.ok(calls >= 1);
  // The always-on cloud must stay out of full-screen Spaces, or ⌘-Tab can't leave a full-screen Nimbus
  const cloud = fs.readFileSync(path.join(dir, 'main.ts'), 'utf8').match(/function pinCloudToAllDesktops[^{]*\{[^}]*setVisibleOnAllWorkspaces\(([^)]*)\)/);
  assert.ok(cloud);
  assert.doesNotMatch(cloud[1], /visibleOnFullScreen:\s*true/);
  const main = fs.readFileSync(path.join(dir, 'main.ts'), 'utf8');
  assert.match(main, /app\.dock\.show\(\)/);
  assert.doesNotMatch(main, /setActivationPolicy\(['"]accessory['"]\)|app\.dock\.hide\(\)/);
});
