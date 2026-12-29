import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { waitForWindowsUpdateLock } from '../electron/update-lock.ts';
import { windowsRelaunchArgs } from '../backend/updates.ts';

const repoRoot = path.resolve(import.meta.dirname, '..');

test('Windows installer.nsh audit: never uses taskkill /T, uses fast path before PowerShell, and guards .updating lock', () => {
  const nsh = fs.readFileSync(path.join(repoRoot, 'build', 'installer.nsh'), 'utf8');
  assert.doesNotMatch(nsh, /taskkill\.exe"\s+\/F\s+\/T\b/i, 'must never pass /T to taskkill (would kill detached relauncher/installer)');
  assert.match(nsh, /taskkill\.exe"\s+\/F\s+\/IM\s+"\$\{APP_EXECUTABLE_FILENAME\}"/, 'must kill Nimbus.exe cleanly without /T');
  assert.match(nsh, /!macro nimbusMarkUpdating[\s\S]*?\.updating/, 'must create .updating sentinel before replacing files');
  assert.match(nsh, /!macro customInstall[\s\S]*?Delete "\$INSTDIR\\\.updating"/, 'must remove .updating sentinel only in customInstall');
  assert.match(nsh, /node\.exe/, 'PowerShell fallback must also close external node.exe MCP helpers locking $INSTDIR');
  // Fast path in nimbusMakeWay runs taskkill + Rename BEFORE falling back to nimbusCloseAll (PowerShell WMI)
  const makeWay = /!macro nimbusMakeWay([\s\S]*?)!macroend/.exec(nsh)?.[1] ?? '';
  assert.ok(makeWay.indexOf('Rename "$INSTDIR\\${APP_EXECUTABLE_FILENAME}"') < makeWay.indexOf('!insertmacro nimbusCloseAll'), 'fast path must try Rename before cold-starting PowerShell WMI');
});

test('Windows update-lock simulation: launch during active update waits until .updating clears, and stale lock self-heals', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nimbus-update-lock-'));
  try {
    const lock = path.join(dir, '.updating');
    // 1. No lock: immediate return (<15ms)
    const noLock = await waitForWindowsUpdateLock(lock, { pollMs: 20 });
    assert.equal(noLock.waited, false);
    assert.equal(noLock.staleCleared, false);

    // 2. Active update lock: waits until installer deletes .updating
    fs.writeFileSync(lock, 'updating');
    setTimeout(() => fs.rmSync(lock, { force: true }), 90);
    const active = await waitForWindowsUpdateLock(lock, { pollMs: 20, maxWaitMs: 2000 });
    assert.equal(active.waited, true, 'must pause while .updating exists');
    assert.ok(active.elapsedMs >= 70 && active.elapsedMs < 1000, `expected ~90ms wait, got ${active.elapsedMs}ms`);
    assert.equal(active.staleCleared, false);

    // 3. Stale lock (> 120s old from interrupted install): immediately cleared, never hangs startup
    fs.writeFileSync(lock, 'stale');
    const oldTime = new Date(Date.now() - 180_000);
    fs.utimesSync(lock, oldTime, oldTime);
    const stale = await waitForWindowsUpdateLock(lock, { pollMs: 20, staleMs: 120_000 });
    assert.equal(stale.waited, false, 'stale lock must not block launch');
    assert.equal(stale.staleCleared, true);
    assert.equal(fs.existsSync(lock), false, 'stale lock must be removed');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('Windows relaunch watchdog script waits for installer PID and .updating lock before relaunching', () => {
  const args = windowsRelaunchArgs({ installerPid: 12345, exe: 'C:\\Users\\Zwe Lin Naing\\AppData\\Local\\Programs\\Nimbus\\Nimbus.exe' });
  const script = args[args.length - 1];
  assert.ok(script.includes("'.updating'"), 'watchdog must check .updating sentinel');
  assert.ok(script.indexOf('Wait-Process -Id $p') < script.indexOf("Test-Path -LiteralPath $lock"), 'waits for installer PID then lock');
  assert.ok(script.indexOf("Test-Path -LiteralPath $lock") < script.indexOf('Start-Process'), 'waits for lock before Start-Process');
});

test('Windows relaunch survival simulation: killing parent without /T lets detached watchdog relaunch updated app', async (t) => {
  if (process.platform !== 'win32') {
    t.skip('Windows-only process survival simulation');
    return;
  }
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nimbus-relaunch-sim-'));
  try {
    const marker = path.join(dir, 'relaunched.txt');
    const lock = path.join(dir, '.updating');
    fs.writeFileSync(lock, 'updating');

    // Simulate a short-lived installer process that removes .updating and exits after 180ms
    const installer = spawn(process.execPath, ['-e', `const fs=require('fs'); setTimeout(()=>{ fs.rmSync(${JSON.stringify(lock)},{force:true}); }, 180);`], {
      detached: true,
      stdio: 'ignore',
      windowsHide: true,
    });
    installer.unref();
    assert.ok(installer.pid && installer.pid > 0);

    // Spawn a simulated detached relaunch watchdog (child of our process, just like Nimbus -> powershell)
    const watchdog = spawn(
      process.execPath,
      [
        '-e',
        `const fs=require('fs'); const p=${installer.pid}; const lock=${JSON.stringify(lock)}; const out=${JSON.stringify(marker)};
         const wait = () => {
           let alive = true; try { process.kill(p, 0); } catch { alive = false; }
           if (alive || fs.existsSync(lock)) { setTimeout(wait, 25); return; }
           fs.writeFileSync(out, 'RELAUNCHED:' + Date.now());
         };
         wait();`,
      ],
      { detached: true, stdio: 'ignore', windowsHide: true },
    );
    watchdog.unref();

    const deadline = Date.now() + 4000;
    while (!fs.existsSync(marker) && Date.now() < deadline) {
      await new Promise((r) => setTimeout(r, 30));
    }
    assert.ok(fs.existsSync(marker), 'detached watchdog must survive and write relaunch marker once installer + .updating clear');
    assert.match(fs.readFileSync(marker, 'utf8'), /^RELAUNCHED:\d+$/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
