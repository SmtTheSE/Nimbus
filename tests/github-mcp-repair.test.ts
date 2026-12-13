import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { NimbusStore } from '../backend/store.ts';
import { GITHUB_MCP_URL, githubMcpUrlFor } from '../backend/github-token.ts';
import { explainMcpConnectError, isUnauthorizedMessage, isWebPageReply } from '../backend/antigravity-mcp.ts';

// GitHub's real "Oh no" page, as the MCP SDK quotes it when a github.com page is used as a server address
const OH_NO = 'Streamable HTTP error: Error POSTing to endpoint: <!DOCTYPE html> <html lang="en"> <head> <title>Oh no &middot; GitHub</title> </head> <body> <h1>404</h1> <p>This is not the web page you are looking for.</p> </body> </html>';

test('a github.com page typed as the address becomes GitHub\'s MCP server', () => {
  for (const url of ['https://github.com/SmtTheSE', 'https://github.com', 'https://www.github.com/org/repo', 'https://api.github.com/']) assert.equal(githubMcpUrlFor(url), GITHUB_MCP_URL, url);
  for (const url of [GITHUB_MCP_URL, 'https://mcp.figma.com/mcp', 'not a url', '']) assert.equal(githubMcpUrlFor(url), url);
});

test('a saved GitHub server with a profile address is repaired on load, without a second copy', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nimbus-gh-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const first = new NimbusStore(dir);
  await first.load();
  const custom = { id: 'mcp_a81d005fcd', name: 'GitHub', transport: 'http' as const, builtin: false, enabled: true, command: '', args: [], url: 'https://github.com/SmtTheSE', headers: {}, env: {}, cwd: '', description: '' };
  // The person's own GitHub server is the only one (the seeded one was removed)
  first.getState().mcpServers = first.getState().mcpServers.filter((m) => m.id !== 'github').concat(custom);
  await first.saveNow();

  const again = new NimbusStore(dir);
  await again.load();
  const github = again.getState().mcpServers.filter((m) => m.url === GITHUB_MCP_URL);
  assert.deepEqual(github.map((m) => m.id), ['mcp_a81d005fcd'], 'the person\'s server now points at GitHub\'s MCP server');
  assert.ok(!again.getState().mcpServers.some((m) => (m.url || '').includes('github.com/SmtTheSE')));

  // With the seeded GitHub server still there, the broken copy goes instead of becoming a duplicate
  again.getState().mcpServers.push({ ...custom, id: 'mcp_dup', url: 'https://github.com/someone' });
  await again.saveNow();
  const third = new NimbusStore(dir);
  await third.load();
  assert.deepEqual(third.getState().mcpServers.filter((m) => m.url === GITHUB_MCP_URL).map((m) => m.id), ['mcp_a81d005fcd']);

  // Adding one from the form gets the right address too
  assert.equal(third.upsertMcpServer({ name: 'GitHub 2', transport: 'http', url: 'https://github.com/SmtTheSE' }).url, GITHUB_MCP_URL);
});

test('a web page instead of a server is one plain sentence, never HTML, and is not a sign-in problem', () => {
  assert.ok(isWebPageReply(OH_NO));
  assert.equal(isUnauthorizedMessage(OH_NO), false);
  const msg = explainMcpConnectError(OH_NO, 'GitHub', 'https://github.com/SmtTheSE');
  assert.equal(msg, "GitHub's address (github.com) is a web page, not an app server (HTTP 404). Check the server address in its settings.");
  assert.doesNotMatch(msg, /</);
});

test('a server that cannot be reached says so', () => {
  assert.equal(explainMcpConnectError('fetch failed', 'GitHub', GITHUB_MCP_URL), 'GitHub could not be reached at api.githubcopilot.com. Check your internet connection, VPN or firewall, then click Reconnect.');
  assert.match(explainMcpConnectError('Unauthorized', 'GitHub'), /sign/i, 'a real 401 still asks for a sign-in');
});

test('bots get GitHub\'s fuller tool sets (Actions, notifications, security…), unless the person chose their own', async () => {
  const { withGithubToolsets, GITHUB_TOOLSETS } = await import('../backend/github-token.ts');
  assert.equal(withGithubToolsets(GITHUB_MCP_URL, {})['X-MCP-Toolsets'], GITHUB_TOOLSETS);
  assert.match(GITHUB_TOOLSETS, /^default,actions,/);
  assert.deepEqual(withGithubToolsets(GITHUB_MCP_URL, { 'x-mcp-toolsets': 'repos' }), { 'x-mcp-toolsets': 'repos' });
  assert.deepEqual(withGithubToolsets('https://mcp.figma.com/mcp', {}), {});
});

test('GitHub is there for everyone from the first launch, and is never lost', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nimbus-gh-always-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const store = new NimbusStore(dir);
  await store.load();
  const github = () => store.getState().mcpServers.filter((m) => m.url === GITHUB_MCP_URL && !m.account);
  assert.equal(github().length, 1, 'a new user starts with GitHub');

  // Removing it turns it off instead
  assert.equal(store.removeMcpServer(github()[0].id), true);
  assert.equal(github().length, 1);
  assert.equal(github()[0].enabled, false);

  // A second account is removed for real
  store.getState().mcpServers.push({ ...github()[0], id: 'gh-work', account: 'work', enabled: true });
  assert.equal(store.removeMcpServer('gh-work'), true);
  assert.ok(!store.getState().mcpServers.some((m) => m.id === 'gh-work'));

  // A saved setup without GitHub (an older Nimbus, or one lost) gets it back on the next launch
  store.getState().mcpServers = store.getState().mcpServers.filter((m) => m.url !== GITHUB_MCP_URL);
  store.getState().settings.githubMcpSeeded = true;
  await store.saveNow();
  const again = new NimbusStore(dir);
  await again.load();
  assert.equal(again.getState().mcpServers.filter((m) => m.url === GITHUB_MCP_URL && !m.account).length, 1);
});
