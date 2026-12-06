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
