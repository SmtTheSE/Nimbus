import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { readDurable, renameRetrying, sweepTemps, writeDurable } from '../backend/durable-file.ts';
import { runShutdown } from '../shared/shutdown.ts';
import { NimbusStore } from '../backend/store.ts';

const temp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'nimbus-durable-'));

test('a write lands whole, keeps the previous version as .bak, and leaves no temp file', async () => {
  const dir = temp();
  const file = path.join(dir, 'state.json');
  await writeDurable(file, '{"v":1}');
  await writeDurable(file, '{"v":2}');
  assert.equal(fs.readFileSync(file, 'utf8'), '{"v":2}');
  assert.equal(fs.readFileSync(`${file}.bak`, 'utf8'), '{"v":1}');
  assert.deepEqual(fs.readdirSync(dir).sort(), ['state.json', 'state.json.bak']);
  if (process.platform !== 'win32') assert.equal(fs.statSync(file).mode & 0o777, 0o600);
});

test('a damaged file is set aside and the backup loads; nothing is lost', async () => {
  const dir = temp();
  const file = path.join(dir, 'state.json');
  await writeDurable(file, '{"chats":3}');
  await writeDurable(file, '{"chats":4}');
  fs.writeFileSync(file, '{"chats":4, "cut sh'); // a crash mid-write
  const read = await readDurable<{ chats: number }>(file, new Date('2026-12-06T10:00:00Z'));
  assert.deepEqual(read.data, { chats: 3 });
  assert.equal(read.source, 'backup');
  assert.match(read.problem!, /state\.json could not be read/);
  const aside = fs.readdirSync(dir).find((f) => f.startsWith('state.json.damaged-'));
  assert.ok(aside, 'the damaged file is kept for recovery');
  assert.equal(fs.readFileSync(path.join(dir, aside!), 'utf8'), '{"chats":4, "cut sh');
});

test('an empty file counts as damaged; a missing file with no backup is a first start', async () => {
  const dir = temp();
  const file = path.join(dir, 'state.json');
  assert.deepEqual(await readDurable(file), { data: null, source: 'none', problem: null });
  fs.writeFileSync(file, '');
  const read = await readDurable(file);
  assert.equal(read.source, 'none');
  assert.match(read.problem!, /could not be read/);
});

test('a damaged chat store is never replaced by an empty one', async () => {
  const dir = temp();
  const prev = process.env.NIMBUS_DATA_DIR;
  process.env.NIMBUS_DATA_DIR = dir;
  try {
    const file = path.join(dir, 'nimbus-state.json');
    fs.writeFileSync(file, '\0\0\0'); // what a power cut can leave
    const store = new NimbusStore();
    await store.load();
    assert.ok(store.recovery, 'the store knows it recovered');
    assert.ok(!fs.existsSync(file), 'no empty state was saved over it');
    assert.ok(fs.readdirSync(dir).some((f) => f.startsWith('nimbus-state.json.damaged-')));
  } finally {
    if (prev === undefined) delete process.env.NIMBUS_DATA_DIR;
    else process.env.NIMBUS_DATA_DIR = prev;
  }
});

test('temp files of processes that died are cleaned up; live ones and fresh ones stay', () => {
  const dir = temp();
  const file = path.join(dir, 'state.json');
  const dead = path.join(dir, 'state.json.999999.tmp');
  const deadNew = path.join(dir, 'state.json.999998.a1b2c3.tmp');
  const mine = path.join(dir, `state.json.${process.pid}.tmp`);
  const other = path.join(dir, 'other.json.999999.tmp');
  for (const f of [dead, deadNew, mine, other]) fs.writeFileSync(f, 'x');
  const old = Date.now() / 1000 - 3600;
  for (const f of [dead, deadNew, mine, other]) fs.utimesSync(f, old, old);
  assert.equal(sweepTemps(file), 2);
  assert.deepEqual(fs.readdirSync(dir).sort(), ['other.json.999999.tmp', `state.json.${process.pid}.tmp`].sort());
  const fresh = path.join(dir, 'state.json.999997.tmp');
  fs.writeFileSync(fresh, 'x');
  assert.equal(sweepTemps(file), 0, 'a minute-old write may still be landing');
});

test('Windows: a replace refused while another process has the file open is retried', async () => {
  const dir = temp();
  const from = path.join(dir, 'a.tmp');
  const to = path.join(dir, 'a.json');
  fs.writeFileSync(from, 'new');
  let calls = 0;
  const realRename = fs.promises.rename;
  (fs.promises as { rename: typeof realRename }).rename = async (a, b) => {
    calls++;
    if (calls < 3) throw Object.assign(new Error('busy'), { code: 'EPERM' });
    return realRename(a, b);
  };
  try {
    await renameRetrying(from, to, { wait: async () => {} });
  } finally {
    (fs.promises as { rename: typeof realRename }).rename = realRename;
  }
  assert.equal(calls, 3);
  assert.equal(fs.readFileSync(to, 'utf8'), 'new');
});

test('quitting runs every step even when one fails or hangs, within the time', async () => {
  const ran: string[] = [];
  const res = await runShutdown(
    [
      { name: 'a', run: () => ran.push('a') },
      { name: 'broken', run: () => { throw new Error('boom'); } },
      { name: 'hangs', run: () => new Promise(() => {}) },
      { name: 'save', run: async () => ran.push('save') },
    ],
    60,
  );
  assert.deepEqual(ran, ['a']);
  assert.deepEqual(res.failed.slice(0, 2), ['broken (boom)', 'hangs (timed out)']);
  assert.match(res.failed[2], /^save \(no time left\)$/);
  const ok = await runShutdown([{ name: 'x', run: async () => {} }], 1000);
  assert.deepEqual(ok.failed, []);
});
