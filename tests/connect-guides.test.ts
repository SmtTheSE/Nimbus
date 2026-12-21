import { test } from 'node:test';
import assert from 'node:assert/strict';
import { connectGuide, tokenHint } from '../shared/connect-guides.ts';

test('connect guides: Figma goes straight to token steps, others sign in first, pasted text is checked', () => {
  const figma = connectGuide('https://mcp.figma.com/mcp');
  assert.equal(figma.browser, false);
  assert.match(figma.token?.page || '', /^https:\/\/www\.figma\.com\//);
  assert.ok(figma.alt);
  assert.equal(connectGuide('https://mcp.supabase.com/mcp').token?.prefix, 'sbp_');
  assert.equal(connectGuide('https://example.com/mcp').browser, true);
  assert.equal(connectGuide('not a url').browser, true);
  assert.equal(tokenHint(figma, '', 'Figma'), '');
  assert.equal(tokenHint(figma, 'figd_abc', 'Figma'), '');
  assert.equal(tokenHint(figma, 'Bearer figd_abc', 'Figma'), '');
  assert.match(tokenHint(figma, 'https://figma.com', 'Figma'), /link/);
  assert.match(tokenHint(figma, 'abc def', 'Figma'), /spaces/);
  assert.match(tokenHint(figma, 'abc', 'Figma'), /figd_/);
});
