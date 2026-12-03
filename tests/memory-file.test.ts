import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { hashText, memoryKind, readMemoryFile, writeMemoryFile, STALE_LOCK_MS } from '../mcp-server/memory-file.mjs';
import { projectRoot } from '../shared/paths.ts';

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'nimbus-memory-'));
const MODULE = pathToFileURL(path.join(projectRoot(), 'mcp-server', 'memory-file.mjs')).href;

test('only about-me.md and memory/<bot>.md count as memory files', () => {
  const d = tmp();
  assert.equal(memoryKind(d, path.join(d, 'about-me.md')), 'about-me');
  assert.equal(memoryKind(d, path.join(d, 'memory', 'inbox-bot.md')), 'bot');
  assert.equal(memoryKind(d, path.join(d, 'memory', '..', 'about-me.md')), 'about-me', 'paths are normalised first');
  for (const p of [path.join(d, 'memory', 'notes', 'x.md'), path.join(d, 'memory', 'x.txt'), path.join(d, 'nimbus-state.json'), path.join(os.tmpdir(), 'about-me.md'), '']) {
    assert.equal(memoryKind(d, p), null, p);
  }
});

test('a write based on an old version is refused and hands back the current one', async () => {
  const file = path.join(tmp(), 'about-me.md');
  const empty = await readMemoryFile(file);
  assert.deepEqual(empty, { text: '', hash: hashText('') });
  assert.deepEqual(await writeMemoryFile(file, 'a', { expectedHash: empty.hash, limit: 100 }), { ok: true, hash: hashText('a') });
  const stale = await writeMemoryFile(file, 'b', { expectedHash: empty.hash, limit: 100 });
  assert.deepEqual(stale, { ok: false, conflict: true, text: 'a', hash: hashText('a') });
  assert.equal(fs.readFileSync(file, 'utf8'), 'a');
  await assert.rejects(writeMemoryFile(file, 'c', { expectedHash: '', limit: 100 }), /expectedHash is required/);
  await assert.rejects(writeMemoryFile(file, 'x'.repeat(101), { expectedHash: hashText('a'), limit: 100 }), /limited to 100/);
});

test('a lock left by a writer that died is taken over; a live fresh one makes the writer wait, then give up', async () => {
  const d = tmp();
  const file = path.join(d, 'about-me.md');
  // A pid that is not running (spawn and wait for a short-lived child)
  const dead = await new Promise<number>((resolve) => {
    const c = spawn(process.execPath, ['-e', '0']);
    c.on('exit', () => resolve(c.pid!));
  });
  fs.writeFileSync(`${file}.lock`, `${dead} ${Date.now()}`);
  assert.equal((await writeMemoryFile(file, 'x', { expectedHash: hashText(''), limit: 10 })).ok, true);
  assert.ok(!fs.existsSync(`${file}.lock`));

  fs.writeFileSync(`${file}.lock`, `${process.pid} ${Date.now()}`); // held by a live process, just now
  await assert.rejects(writeMemoryFile(file, 'y', { expectedHash: hashText('x'), limit: 10, lockTimeoutMs: 150 }), /Memory is busy/);
  fs.writeFileSync(`${file}.lock`, `${process.pid} ${Date.now() - STALE_LOCK_MS - 1000}`); // live but long stale
  assert.equal((await writeMemoryFile(file, 'y', { expectedHash: hashText('x'), limit: 10 })).ok, true);
  assert.equal(fs.readFileSync(file, 'utf8'), 'y');
});

test('many processes appending to the shared memory at once lose no update', async () => {
  const d = tmp();
  const file = path.join(d, 'about-me.md');
  const WRITERS = 6;
  const EACH = 12;
  // Each writer is its own Node process doing what a bot does: read, add a line, write with the hash, retry on conflict
  const child = `
    const { readMemoryFile, writeMemoryFile } = await import(${JSON.stringify(MODULE)});
    const [file, id, n] = process.argv.slice(1);
    let conflicts = 0;
    for (let i = 0; i < Number(n); i++) {
      for (;;) {
        const cur = await readMemoryFile(file);
        const next = cur.text + 'writer ' + id + ' line ' + i + '\\n';
        const res = await writeMemoryFile(file, next, { expectedHash: cur.hash, limit: 100000, lockTimeoutMs: 20000 });
        if (res.ok) break;
        conflicts++;
      }
    }
    process.stdout.write(String(conflicts));
  `;
  const runs = await Promise.all(
    Array.from({ length: WRITERS }, (_, id) =>
      new Promise<number>((resolve, reject) => {
        const c = spawn(process.execPath, ['--input-type=module', '-e', child, file, String(id), String(EACH)]);
        let out = '';
        let err = '';
        c.stdout.on('data', (b) => (out += b));
        c.stderr.on('data', (b) => (err += b));
        c.on('exit', (code) => (code === 0 ? resolve(Number(out)) : reject(new Error(`writer ${id} failed: ${err}`))));
      })
    )
  );
  const lines = fs.readFileSync(file, 'utf8').trim().split('\n');
  assert.equal(lines.length, WRITERS * EACH, `every line landed (conflicts retried: ${runs.reduce((a, b) => a + b, 0)})`);
  for (let id = 0; id < WRITERS; id++) {
    const mine = lines.filter((l) => l.startsWith(`writer ${id} `)).map((l) => Number(l.split(' ').pop()));
    assert.deepEqual(mine, Array.from({ length: EACH }, (_, i) => i), `writer ${id}'s lines are all there, in order`);
  }
  assert.deepEqual(fs.readdirSync(d).sort(), ['about-me.md'], 'no lock or temp file left behind');
});

test('the OS MCP server: os_memory_read gives a hash, os_memory_write lands, a stale write is refused with the current text', async () => {
  const dir = tmp();
  const client = new Client({ name: 'memory-test', version: '1.0.0' });
  await client.connect(
    new StdioClientTransport({
      command: process.execPath,
      args: [path.join(projectRoot(), 'mcp-server', 'os-control-mcp.mjs')],
      env: { ...(process.env as Record<string, string>), NIMBUS_DATA_DIR: dir },
    })
  );
  type R = { isError?: boolean; content: { text: string }[] };
  const call = async (name: string, args: Record<string, unknown>) => (await client.callTool({ name, arguments: args })) as R;
  try {
    const file = path.join(dir, 'about-me.md');
    const read = await call('os_memory_read', { filePath: file });
    const { hash } = JSON.parse(read.content[0].text);
    const ok = await call('os_memory_write', { filePath: file, content: '- Time zone: Asia/Saigon\n', expectedHash: hash });
    assert.notEqual(ok.isError, true, ok.content[0].text);
    assert.match(ok.content[0].text, /"verified": ?true/);

    const stale = await call('os_memory_write', { filePath: file, content: '- Short answers\n', expectedHash: hash });
    assert.equal(stale.isError, true);
    const body = JSON.parse(stale.content[0].text);
    assert.equal(body.status, 'conflict');
    assert.equal(body.currentText, '- Time zone: Asia/Saigon\n');
    assert.equal(fs.readFileSync(file, 'utf8'), '- Time zone: Asia/Saigon\n', 'nothing lost');

    const plain = await call('os_fs_write', { filePath: file, content: 'clobber' });
    assert.equal(plain.isError, true, 'a plain write to memory is refused');
    assert.match(plain.content[0].text, /os_memory_write/);

    const other = await call('os_memory_write', { filePath: path.join(dir, 'notes.md'), content: 'x', expectedHash: hash });
    assert.equal(other.isError, true);
    assert.match(other.content[0].text, /not a Nimbus memory file/);
    assert.ok(!fs.existsSync(path.join(dir, 'notes.md')));
  } finally {
    await client.close();
  }
});
