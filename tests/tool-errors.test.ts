import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { describeToolError } from '../mcp-server/tool-errors.mjs';
import { projectRoot } from '../shared/paths.ts';

test('failures say what happened and what to do, not a raw errno', () => {
  const missing = describeToolError(Object.assign(new Error("ENOENT: no such file or directory, open '/x/y.txt'"), { code: 'ENOENT', syscall: 'open', path: '/x/y.txt' }));
  assert.match(missing, /does not exist \(\/x\/y\.txt\)/);
  assert.doesNotMatch(missing, /ENOENT/);
  assert.match(describeToolError(Object.assign(new Error('spawn foo ENOENT'), { code: 'ENOENT', syscall: 'spawn', path: 'foo' })), /foo is not installed/);
  assert.match(describeToolError(Object.assign(new Error('x'), { code: 'EACCES', path: '/p' })), /Full Disk Access.*Do not try another way/);
  assert.match(describeToolError(Object.assign(new Error('x'), { killed: true, signal: 'SIGTERM', stderr: 'partial' })), /took too long.*partial/);
  assert.equal(describeToolError(new Error('plain failure')), 'plain failure');
  assert.ok(describeToolError({ stderr: 'e'.repeat(5000) }).length < 600, 'a screenful of stderr is clipped');
  assert.equal(describeToolError(undefined), 'unknown error');
});

test('a tool that fails over MCP returns the plain message with isError', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nimbus-err-'));
  const client = new Client({ name: 'err-test', version: '1.0.0' });
  await client.connect(
    new StdioClientTransport({ command: process.execPath, args: [path.join(projectRoot(), 'mcp-server', 'os-control-mcp.mjs')], env: { ...(process.env as Record<string, string>), NIMBUS_DATA_DIR: dir } })
  );
  try {
    const res = (await client.callTool({ name: 'os_fs_read', arguments: { filePath: path.join(dir, 'nope.txt') } })) as { isError?: boolean; content: { text: string }[] };
    assert.equal(res.isError, true);
    assert.match(res.content[0].text, /^Error: That file or folder does not exist/);
    assert.doesNotMatch(res.content[0].text, /ENOENT/);
  } finally {
    await client.close();
  }
});
