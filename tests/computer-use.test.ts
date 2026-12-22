import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import {
  isSensitiveApp,
  setTakeover,
  readTakeover,
  markDriving,
  readDriving,
  controlRefusal,
  macPointerScript,
  winPointerScript,
  DRIVING_FRESH_MS,
  GRAB_DISTANCE,
  USER_MOVED,
  glidePath,
  strayDistance,
} from '../mcp-server/computer-use.mjs';
import { classifyMcpCall } from '../mcp-server/permissions.mjs';
// @ts-ignore -- mcp-server/tool-risk.mjs stays plain JS without declarations (TS7016).
import { classifyToolRisk } from '../mcp-server/tool-risk.mjs';
import { checkMacTeachPermissions, ensureMacTeachHelper } from '../mcp-server/mac-ax.mjs';
import { projectRoot } from '../shared/paths.ts';

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'nimbus-cu-'));

test('password managers and the keychain are never driven; ordinary apps are', () => {
  for (const app of ['1Password', '1Password 7', 'Bitwarden', 'Keychain Access', 'Passwords', 'KeePassXC', 'LastPass.app', 'Proton Pass', 'Credential Manager']) {
    assert.equal(isSensitiveApp(app), true, app);
  }
  for (const app of ['Numbers', 'Safari', 'Notes', 'Finder', 'Password Generator Notes Clone', '']) {
    assert.equal(isSensitiveApp(app), false, app);
  }
});

test('take-over stops every control action until it is cleared', () => {
  const dir = tmp();
  assert.equal(controlRefusal(dir, 'Numbers'), null, 'nothing set: allowed');
  setTakeover(dir, true);
  assert.equal(readTakeover(dir).active, true);
  assert.match(controlRefusal(dir, 'Numbers')!, /user took over/);
  setTakeover(dir, false);
  assert.equal(controlRefusal(dir, 'Numbers'), null);
  assert.match(controlRefusal(dir, '1Password')!, /holds passwords/);
});

test('the driving mark is fresh for a few seconds, then the overlay goes away', () => {
  const dir = tmp();
  assert.equal(readDriving(dir), null);
  markDriving(dir, { action: 'click', app: 'Numbers' }, 1_000_000);
  assert.equal(readDriving(dir, 1_000_500)?.action, 'click');
  assert.equal(readDriving(dir, 1_000_000 + DRIVING_FRESH_MS + 1), null);
});

test('pointer scripts: screenshot pixels are scaled to points, and only known actions run', () => {
  const mac = macPointerScript({ action: 'click', x: 200, y: 100 });
  assert.match(mac, /backingScaleFactor/);
  assert.match(mac, /pt\(200, 100\)/);
  assert.match(macPointerScript({ action: 'click', x: 1, y: 2, space: 'points' }), /const scale = 1;/);
  assert.match(macPointerScript({ action: 'drag', x: 0, y: 0, toX: 50, toY: 60 }), /pt\(50, 60\)/);
  assert.match(macPointerScript({ action: 'scroll', x: 0, y: 0, dy: 3 }), /CGEventCreateScrollWheelEvent2\(null, 1, 2, -3, 0, 0\)/);
  assert.throws(() => macPointerScript({ action: 'explode' as any, x: 0, y: 0 }), /Unknown pointer action/);
  assert.throws(() => macPointerScript({ action: 'click', x: Number.NaN, y: 0 }), /must be a number/);
  assert.throws(() => macPointerScript({ action: 'click', x: '1); doShellScript("x' as any, y: 0 }), /must be a number/, 'no code can ride in on a coordinate');
  const win = winPointerScript({ action: 'right_click', x: 10.4, y: 20.6 });
  assert.match(win, /SetCursorPos\(10, 21\)/);
  assert.match(win, /mouse_event\(0x8,/);
  assert.match(winPointerScript({ action: 'scroll', x: 0, y: 0, dy: 2 }), /mouse_event\(0x800, 0, 0, -240,/);
});

test('the pointer glides: slow at both ends, never backwards, and exactly on the target', () => {
  const path = glidePath({ x: 0, y: 0 }, { x: 800, y: 400 }, 10);
  assert.deepEqual(path.at(-1), { x: 800, y: 400 });
  const xs = [0, ...path.map((p) => p.x)];
  const gaps = xs.slice(1).map((x, i) => x - xs[i]);
  assert.ok(gaps.every((g) => g >= 0), 'never backwards');
  const middle = gaps[Math.floor(gaps.length / 2)];
  assert.ok(gaps[0] < middle / 5 && gaps.at(-1)! < middle / 5, 'eases in and out');
  assert.ok(glidePath({ x: 0, y: 0 }, { x: 9000, y: 0 }, 10).length <= 45, 'a long way still takes under half a second');
  assert.deepEqual(glidePath({ x: 5, y: 5 }, { x: 5, y: 5 }, 10), [{ x: 5, y: 5 }], 'already there');
});

test('a pointer that lags on its path is not the user; one pulled off it is', () => {
  const a = { x: 0, y: 0 };
  const b = { x: 100, y: 0 };
  assert.equal(strayDistance({ x: 0, y: 0 }, a, b), 0, 'not moved yet');
  assert.equal(strayDistance({ x: 40, y: 0 }, a, b), 0, 'half way');
  assert.equal(strayDistance({ x: 40, y: 30 }, a, b), 30);
  assert.equal(strayDistance({ x: 130, y: 0 }, a, b), 30, 'pushed past the step');
  assert.equal(strayDistance({ x: 3, y: 4 }, a, a), 5, 'a step with no length');
});

test('both pointer scripts stop when the user moves the mouse, and let go of a drag', () => {
  const mac = macPointerScript({ action: 'drag', x: 0, y: 0, toX: 50, toY: 60 });
  const win = winPointerScript({ action: 'drag', x: 0, y: 0, toX: 50, toY: 60 });
  for (const s of [mac, win]) {
    assert.ok(s.includes(USER_MOVED));
    assert.ok(s.includes(String(GRAB_DISTANCE)));
  }
  assert.match(mac, /if \(type === 6\) post\(2,/);
  assert.match(win, /if \(\$held\) \{ \[Nimbus\.Mouse\]::mouse_event\(0x4,/);
  assert.match(win, /Glide 50 60 \$true/);
});

test('os_pointer is a computer.control action and AX tools classify as safe/guarded', () => {
  assert.deepEqual(classifyMcpCall('nimbus-os-control', 'os_pointer', { action: 'click', x: 5, y: 6 }).map((a) => a.key), ['computer.control']);
  assert.deepEqual(classifyMcpCall('nimbus-os-control', 'os_ax_find', { app: 'Safari', label: 'Compose' }).map((a) => a.key), ['computer.see']);
  assert.deepEqual(classifyMcpCall('nimbus-os-control', 'os_ax_action', { action: 'press', label: 'Compose' }).map((a) => a.key), ['computer.control']);
  assert.equal(classifyToolRisk('os_ax_find'), 'safe');
  assert.equal(classifyToolRisk('os_ax_action'), 'guarded');
});

if (process.platform === 'darwin') {
  test('mac-teach-helper compiles and reports boolean permissions on macOS', async () => {
    const dir = tmp();
    const bin = await ensureMacTeachHelper(dir);
    assert.ok(fs.existsSync(bin));
    const perms = await checkMacTeachPermissions(dir);
    assert.equal(typeof perms.accessibility, 'boolean');
    assert.equal(typeof perms.inputMonitoring, 'boolean');
    assert.equal(typeof perms.screenRecording, 'boolean');
  });
}

test('the OS server refuses to click while the user has taken over (live MCP server)', async () => {
  const dir = tmp();
  setTakeover(dir, true);
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [path.join(projectRoot(), 'mcp-server', 'os-control-mcp.mjs')],
    env: { ...process.env, NIMBUS_DATA_DIR: dir } as Record<string, string>,
  });
  const client = new Client({ name: 'computer-use-test', version: '1.0.0' });
  await client.connect(transport);
  try {
    const tools = await client.listTools();
    assert.ok(tools.tools.some((t) => t.name === 'os_pointer'));
    assert.ok(tools.tools.some((t) => t.name === 'os_ax_find'));
    assert.ok(tools.tools.some((t) => t.name === 'os_ax_action'));
    const res = (await client.callTool({ name: 'os_pointer', arguments: { action: 'click', x: 10, y: 10 } })) as { isError?: boolean; content: { text: string }[] };
    assert.equal(res.isError, true);
    assert.match(res.content[0].text, /user took over/);
    assert.equal(readDriving(dir), null, 'a refused action is not shown as driving');
    const axAct = (await client.callTool({ name: 'os_ax_action', arguments: { action: 'press', label: 'Compose' } })) as { isError?: boolean; content: { text: string }[] };
    assert.equal(axAct.isError, true);
    assert.match(axAct.content[0].text, /user took over/, 'AX actions obey takeover refusal too');
    const typed = (await client.callTool({ name: 'os_ui_type', arguments: { text: 'hello' } })) as { isError?: boolean; content: { text: string }[] };
    assert.match(typed.content[0].text, /user took over/, 'typing is stopped too');
  } finally {
    await client.close();
  }
});

test('screenshots for the bot fit SHOT_MAX, and clicks are scaled back to full size', async () => {
  const { SHOT_MAX, shotRatio } = await import('../mcp-server/computer-use.mjs');
  assert.equal(SHOT_MAX, 1568);
  assert.equal(shotRatio(3024, 1964), 3024 / 1568, 'a Retina capture is read at a size the model takes quickly');
  assert.equal(shotRatio(1280, 800), 1, 'a small screen stays as it is');
  assert.equal(shotRatio(1964, 3024), 3024 / 1568, 'a tall screen fits by its long side');
});

test('every action reports what is in front after it, on Mac and Windows', async () => {
  const { MAC_AFTER_STATE, WIN_AFTER_STATE, parseAfterState } = await import('../mcp-server/computer-use.mjs');
  assert.match(MAC_AFTER_STATE, /frontmostApplication/);
  assert.match(WIN_AFTER_STATE, /GetForegroundWindow/);
  assert.deepEqual(parseAfterState('noise\n{"app":"Safari","window":"Inbox"}'), { app: 'Safari', window: 'Inbox' });
  assert.deepEqual(parseAfterState('{"app":"Notepad"}'), { app: 'Notepad', window: '' });
  assert.equal(parseAfterState('not json'), null);
  assert.equal(parseAfterState(''), null);
});

if (process.platform === 'darwin') {
  test('the Mac after-state script runs and names the app in front', async () => {
    const { MAC_AFTER_STATE, parseAfterState } = await import('../mcp-server/computer-use.mjs');
    const { execFileSync } = await import('node:child_process');
    const out = parseAfterState(execFileSync('osascript', ['-l', 'JavaScript', '-e', MAC_AFTER_STATE], { encoding: 'utf8', timeout: 10000 }));
    assert.ok(out && typeof out.app === 'string');
  });
}

if (process.platform === 'win32') {
  test('the Windows after-state script runs and names the app in front', async () => {
    const { WIN_AFTER_STATE, parseAfterState } = await import('../mcp-server/computer-use.mjs');
    const { execFileSync } = await import('node:child_process');
    const out = parseAfterState(execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', WIN_AFTER_STATE], { encoding: 'utf8', timeout: 20000 }));
    assert.ok(out && typeof out.app === 'string');
  });
}
