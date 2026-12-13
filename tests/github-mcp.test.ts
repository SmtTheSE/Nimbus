import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { httpAuthForConnect } from '../backend/antigravity-mcp.ts';
import { GITHUB_MCP_URL, isGithubMcpUrl } from '../backend/github-token.ts';
import { NimbusStore, createDefaultState } from '../backend/store.ts';

test('GitHub uses a token from the environment (the GitHub CLI login is passed as GH_TOKEN) and asks to sign in without one', () => {
  assert.equal(isGithubMcpUrl(GITHUB_MCP_URL), true);
  assert.equal(isGithubMcpUrl('https://example.test/mcp'), false);
  const none = httpAuthForConnect(GITHUB_MCP_URL, {}, {});
  assert.match(none.blocked || '', /gh auth login/);
  assert.equal(none.headers.Authorization, undefined);
  assert.equal(httpAuthForConnect(GITHUB_MCP_URL, {}, { GH_TOKEN: 'gho_from_cli' }).headers.Authorization, 'Bearer gho_from_cli');
  assert.equal(httpAuthForConnect(GITHUB_MCP_URL, {}, { GITHUB_PERSONAL_ACCESS_TOKEN: 'ghp_pat', GH_TOKEN: 'gho_x' }).headers.Authorization, 'Bearer ghp_pat');
  assert.equal(httpAuthForConnect(GITHUB_MCP_URL, {}, { GH_TOKEN: '  ' }).blocked !== null, true);
  assert.equal(httpAuthForConnect(GITHUB_MCP_URL, { Authorization: 'Bearer pasted' }, {}).headers.Authorization, 'Bearer pasted');
});

async function withStore(state: unknown, fn: (store: NimbusStore) => void): Promise<void> {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nimbus-github-'));
  const prev = process.env.NIMBUS_DATA_DIR;
  process.env.NIMBUS_DATA_DIR = dir;
  try {
    const file = path.join(dir, 'nimbus-state.json');
    if (state) fs.writeFileSync(file, JSON.stringify(state));
    const store = new NimbusStore();
    await store.load();
    fn(store);
  } finally {
    if (prev === undefined) delete process.env.NIMBUS_DATA_DIR;
    else process.env.NIMBUS_DATA_DIR = prev;
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

test('GitHub is in the tool list of a new install and of every existing one; turning it off sticks', async () => {
  assert.equal(createDefaultState().mcpServers.some((m) => m.id === 'github'), true);
  const old = createDefaultState();
  old.mcpServers = old.mcpServers.filter((m) => m.id !== 'github');
  delete old.settings.githubMcpSeeded;
  await withStore(old, (store) => {
    const github = store.getState().mcpServers.filter((m) => m.id === 'github');
    assert.equal(github.length, 1);
    assert.equal(github[0].url, GITHUB_MCP_URL);
    assert.deepEqual(github[0].headers, {}, 'no token is ever saved');
  });
  // Missing from a setup that was already seeded (removed by an older Nimbus, or lost): put back
  const removed = createDefaultState();
  removed.mcpServers = removed.mcpServers.filter((m) => m.id !== 'github');
  removed.settings.githubMcpSeeded = true;
  await withStore(removed, (store) => assert.equal(store.getState().mcpServers.some((m) => m.id === 'github'), true));
  // Turned off by the person: stays off
  const off = createDefaultState();
  off.mcpServers = off.mcpServers.map((m) => (m.id === 'github' ? { ...m, enabled: false } : m));
  await withStore(off, (store) => assert.equal(store.getState().mcpServers.find((m) => m.id === 'github')?.enabled, false));
});
