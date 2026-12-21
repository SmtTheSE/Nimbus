import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseFigmaRef, fit, figma, buildServer } from '../mcp-server/figma-token-mcp.mjs';
import { registrationRefused, isFigmaMcpUrl } from '../backend/figma.ts';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';

test('parseFigmaRef reads design, file and board links, and node ids', () => {
  assert.deepEqual(parseFigmaRef('https://www.figma.com/design/AbC123xyz0/My-App?node-id=12-34&t=x'), { key: 'AbC123xyz0', node: '12:34' });
  assert.deepEqual(parseFigmaRef('https://figma.com/file/AbC123xyz0/Name'), { key: 'AbC123xyz0', node: '' });
  assert.deepEqual(parseFigmaRef('https://www.figma.com/board/ZZZ999yyy0/Board'), { key: 'ZZZ999yyy0', node: '' });
  assert.deepEqual(parseFigmaRef('AbC123xyz0'), { key: 'AbC123xyz0', node: '' });
  assert.deepEqual(parseFigmaRef('https://example.com/design/x'), { key: '', node: '' });
});

test('fit cuts a large answer and says how to get less', () => {
  assert.equal(fit('short'), 'short');
  assert.match(fit('x'.repeat(50), 10), /40 more characters left out/);
});

test('figma() sends the token only to api.figma.com and explains refusals', async () => {
  const seen: { url: string; token: string | null }[] = [];
  const ok = (async (url: string, init: RequestInit) => {
    seen.push({ url, token: new Headers(init.headers).get('X-Figma-Token') });
    return new Response(JSON.stringify({ handle: 'Ada' }), { status: 200 });
  }) as unknown as typeof fetch;
  assert.deepEqual(await figma('/v1/me', { token: 't', fetchFn: ok }), { handle: 'Ada' });
  assert.deepEqual(seen, [{ url: 'https://api.figma.com/v1/me', token: 't' }]);
  const refuse = (status: number) => (async () => new Response('{"status":403,"err":"Invalid token"}', { status })) as unknown as typeof fetch;
  await assert.rejects(figma('/v1/me', { token: 't', fetchFn: refuse(403) }), /Figma refused \(Invalid token\)/);
  await assert.rejects(figma('/v1/files/x', { token: 't', fetchFn: refuse(404) }), /could not find that file/);
  await assert.rejects(figma('/v1/me', { token: '', fetchFn: ok }), /No Figma token/);
});

test('the Figma server lists its tools and answers a missing link plainly', async () => {
  const server = buildServer();
  const [a, b] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: 't', version: '0' });
  await Promise.all([server.connect(a), client.connect(b)]);
  const { tools } = await client.listTools();
  assert.ok(tools.find((t) => t.name === 'post_comment')?.annotations?.readOnlyHint === false);
  assert.ok(tools.filter((t) => t.name !== 'post_comment').every((t) => t.annotations?.readOnlyHint === true));
  const res = await client.callTool({ name: 'get_nodes', arguments: { file: 'AbC123xyz0' } });
  assert.equal(res.isError, true);
  assert.match(JSON.stringify(res.content), /Name a frame/);
  await client.close();
});

test('registrationRefused turns the raw 403 into words', () => {
  const raw = 'HTTP 403: Invalid OAuth error response: SyntaxError: Unexpected token \'F\', "Forbidden" is not valid JSON. Raw body: Forbidden';
  assert.equal(registrationRefused(raw, 'Figma'), 'Figma only lets apps on its own list sign in, and it refused Nimbus. If Figma offers an API key or token, paste it here instead.');
  assert.equal(registrationRefused('HTTP 500: Invalid OAuth error response'), null);
  assert.equal(registrationRefused('Sign-in timed out. Try again.'), null);
  assert.ok(isFigmaMcpUrl('https://mcp.figma.com/mcp'));
  assert.ok(!isFigmaMcpUrl('https://figma.com.evil.test/mcp'));
});
