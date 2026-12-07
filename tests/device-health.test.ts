import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  parseDf, parsePmsetBatt, parseIoregBattery, parsePs, parseMemoryPressure, parseSoftwareUpdate,
  deviceFindings, deviceSummary,
} from '../mcp-server/device-health.mjs';

const DF = `Filesystem 1024-blocks Used Available Capacity Mounted on
/dev/disk3s3s1 482797652 13433936 192033884 7% /
devfs 209 209 0 100% /dev
/dev/disk3s6 482797652 8388648 192033884 5% /System/Volumes/VM
/dev/disk3s1 482797652 257705452 192033884 58% /System/Volumes/Data
map auto_home 0 0 0 100% /System/Volumes/Data/home
/dev/disk5s1 17659904 17159516 455144 98% /Library/Developer/CoreSimulator/Volumes/iOS_23F77
/dev/disk9s1 976762584 937000000 39762584 96% /Volumes/Backup Drive`;

test('disks: the main data volume and external drives, never system or simulator volumes', () => {
  const disks = parseDf(DF);
  assert.deepEqual(disks.map((d) => d.name), ['Main disk', 'Backup Drive']);
  assert.equal(disks[0].main, true);
  assert.equal(disks[0].freeGB, 183.1);
  assert.equal(disks[1].mount, '/Volumes/Backup Drive', 'names with spaces survive');
  assert.deepEqual(parseDf('Filesystem 1024-blocks Used Available Capacity Mounted on\n/dev/disk1s1 1000000 900000 100000 90% /').map((d) => d.name), ['Main disk'], 'older Macs have only /');
});

test('battery readings from pmset and ioreg', () => {
  assert.deepEqual(parsePmsetBatt("Now drawing from 'Battery Power'\n -InternalBattery-0 (id=37093475)\t78%; discharging; 2:57 remaining present: true"), { percent: 78, charging: false, state: 'discharging' });
  assert.equal(parsePmsetBatt("Now drawing from 'AC Power'\n -InternalBattery-0 (id=1)\t100%; charged; 0:00 remaining present: true")?.charging, true);
  assert.equal(parsePmsetBatt("Now drawing from 'AC Power'"), null, 'a desktop Mac has no battery');
  const io = '  "CycleCount" = 226\n  "BatteryData" = {"AppleRawMaxCapacity"=4423,"DesignCapacity"=5103,"MaxCapacity"=100}';
  assert.deepEqual(parseIoregBattery(io), { cycleCount: 226, healthPercent: 87 });
  assert.equal(parseIoregBattery(''), null);
});

test('busy apps, memory and pending updates', () => {
  const ps = ' %CPU    RSS COMM\n 40.7  41296 WindowServer\n 98.2 2097152 Google Chrome Helper (Renderer)\n  0.0  1024 launchd';
  assert.deepEqual(parsePs(ps, 2), [{ name: 'Google Chrome Helper (Renderer)', cpu: 98.2, memMB: 2048 }, { name: 'WindowServer', cpu: 40.7, memMB: 40 }]);
  assert.equal(parseMemoryPressure('System-wide memory free percentage: 37%'), 37);
  assert.equal(parseMemoryPressure('nothing'), null);
  assert.deepEqual(parseSoftwareUpdate('Software Update found the following:\n* Label: macOS Tahoe 27.2.1-27C10\n\tTitle: macOS, Version: 27.2.1\n* Label: Safari27.2'), ['macOS Tahoe 27.2.1-27C10', 'Safari27.2']);
});

test('findings: what needs the person comes first, in plain words', () => {
  const findings = deviceFindings({
    disks: [{ name: 'Main disk', mount: '/System/Volumes/Data', totalGB: 460, freeGB: 8, main: true }, { name: 'Backup', mount: '/Volumes/Backup', totalGB: 931, freeGB: 300, main: false }],
    battery: { percent: 12, charging: false, cycleCount: 1100, healthPercent: 76 },
    memory: { totalGB: 8, freeGB: 0.4, freePercent: 6 },
    topProcesses: [{ name: 'Google Chrome', cpu: 95, memMB: 3072 }],
    uptimeDays: 21.5,
    network: { online: false },
    updates: ['macOS 27.2.1'],
  });
  const levels = findings.map((f) => f.level);
  assert.deepEqual(levels.slice(0, 3), ['act', 'act', 'act']);
  assert.ok(!levels.includes('ok') || levels.lastIndexOf('act') < levels.indexOf('ok'));
  const text = findings.map((f) => f.text).join('\n');
  assert.match(text, /Your main disk is almost full: 8 GB free of 460 GB\./);
  assert.match(text, /Battery is at 12% and not charging\./);
  assert.match(text, /Not connected to the internet\./);
  assert.match(text, /Battery holds 76% of its original charge after 1100 charge cycles/);
  assert.match(text, /Memory is nearly used up \(6% free\); Google Chrome uses 3 GB\./);
  assert.match(text, /Google Chrome is keeping the processor busy \(95%\)\./);
  assert.match(text, /Not restarted in 21 days/);
  assert.match(text, /One system update is waiting: macOS 27\.2\.1\./);
  assert.ok(!/Backup/.test(text), 'a disk with room left is not news');
});

test('summary: a healthy computer gets one calm line, a sick one gets a short list', () => {
  const healthy = deviceFindings({
    disks: [{ name: 'Main disk', mount: '/', totalGB: 460, freeGB: 183, main: true }],
    battery: { percent: 78, charging: false, cycleCount: 226, healthPercent: 87 },
    memory: { totalGB: 8, freeGB: 3, freePercent: 37 },
    topProcesses: [{ name: 'WindowServer', cpu: 40, memMB: 40 }],
    uptimeDays: 2,
    network: { online: true },
  });
  assert.ok(healthy.every((f) => f.level === 'ok'));
  assert.equal(deviceSummary(healthy), 'Everything looks fine. Your main disk has room: 183 GB free of 460 GB. Battery is at 78%, 87% health. Memory is fine (37% free).');
  const sick = deviceFindings({ disks: [{ name: 'Main disk', mount: '/', totalGB: 460, freeGB: 30, main: true }], uptimeDays: 30 });
  assert.equal(deviceSummary(sick), '2 things need a look:\n- Your main disk is almost full: 30 GB free of 460 GB.\n- Not restarted in 30 days; a restart often clears slowdowns.');
  assert.equal(deviceSummary([]), 'I could not read anything about this computer.');
});
