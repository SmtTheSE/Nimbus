import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawn } from 'node:child_process';
import { acquireLock, readLock, takeOverLock, lockFile } from '../backend/runner-lock.ts';
import { buildAgentPlist, buildWindowsTaskXml, buildWindowsVbs } from '../backend/background-runner.ts';

const tmp = (): string => fs.mkdtempSync(path.join(os.tmpdir(), 'lock-'));

test('only one host holds the runner lock', async () => {
  const dir = tmp();
  // another live process holds it
  const holder = spawn(process.execPath, ['-e', 'setTimeout(()=>{}, 20000)']);
  fs.writeFileSync(lockFile(dir), JSON.stringify({ pid: holder.pid, owner: 'runner' }));
  const res = acquireLock(dir, 'app');
  assert.equal(res.ok, false);
  assert.equal(res.holder?.owner, 'runner');
  holder.kill('SIGKILL');
});

test('a lock left by a dead process is taken over', () => {
  const dir = tmp();
  fs.writeFileSync(lockFile(dir), JSON.stringify({ pid: 999999, owner: 'runner' }));
  const res = acquireLock(dir, 'app');
  assert.equal(res.ok, true);
  assert.equal(readLock(dir)?.owner, 'app');
  res.release();
  assert.equal(readLock(dir), null);
});

test('the app takes over from a running background runner', async () => {
  const dir = tmp();
  const runner = spawn(process.execPath, ['-e', "process.on('SIGTERM',()=>process.exit(0)); setTimeout(()=>{}, 20000)"]);
  await new Promise((r) => setTimeout(r, 150));
  fs.writeFileSync(lockFile(dir), JSON.stringify({ pid: runner.pid, owner: 'runner' }));
  const res = await takeOverLock(dir, 'app', { waitMs: 3000 });
  assert.equal(res.ok, true);
  assert.equal(readLock(dir)?.owner, 'app');
  res.release();
});

test('the login agent re-checks every 5 minutes and passes the data dir', () => {
  const plist = buildAgentPlist({ nodePath: '/usr/local/bin/node', runnerScript: '/x/scripts/nimbus-runner.mjs', dataDir: '/d & e', logFile: '/l.log' });
  assert.match(plist, /<key>StartInterval<\/key><integer>300<\/integer>/);
  assert.doesNotMatch(plist, /AssociatedBundleIdentifiers/, 'an unsigned build is not tied to the app: macOS would kill it after each update');
  const signed = buildAgentPlist({ nodePath: '/Applications/Nimbus.app/Contents/MacOS/Nimbus', runnerScript: '/x/r.js', dataDir: '/d', logFile: '/l.log', associated: true });
  assert.match(signed, /<key>AssociatedBundleIdentifiers<\/key>\s*<array>\s*<string>io\.github\.smtthese\.nimbus<\/string>/);
  assert.match(plist, /<string>\/d &amp; e<\/string>/);
  assert.match(plist, /nimbus-runner\.mjs/);
});

test('the Windows background runner task runs hidden every 5 minutes without a console window', () => {
  const vbs = buildWindowsVbs({
    nodePath: 'C:\\Users\\me\\AppData\\Local\\Programs\\Nimbus\\Nimbus.exe',
    runnerScript: 'C:\\Users\\me\\AppData\\Local\\Programs\\Nimbus\\resources\\app\\dist-node\\scripts\\nimbus-runner.js',
    dataDir: 'C:\\Users\\me\\AppData\\Roaming\\NimbusOrchestrator',
    env: { ELECTRON_RUN_AS_NODE: '1' },
  });
  assert.match(vbs, /ELECTRON_RUN_AS_NODE/);
  assert.match(vbs, /NIMBUS_DATA_DIR/);
  assert.match(vbs, /Nimbus\.exe/);
  assert.match(vbs, /, 0, False/);

  const xml = buildWindowsTaskXml('C:\\Users\\me\\AppData\\Roaming\\NimbusOrchestrator\\nimbus-runner-bg.vbs');
  assert.match(xml, /<Interval>PT5M<\/Interval>/);
  assert.match(xml, /<Hidden>true<\/Hidden>/);
  assert.match(xml, /wscript\.exe/);
  assert.match(xml, /nimbus-runner-bg\.vbs/);
});
