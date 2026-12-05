import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MAX_SOURCES, isWebLink, mergeSources, siteOf, sourcesInToolCall, sourcesInToolOutput, sourcesOf } from '../shared/sources.ts';

test('sources: read from a web search result and from pages the browser opened', () => {
  const out = 'The search for "x" returned the following summary:\nText [1].\n[1] [www.Nature.com](https://vertexaisearch.cloud.google.com/grounding-api-redirect/A1)\n[2] [Some Blog](https://blog.example.org/post)\n[3] [bad](javascript:alert(1))';
  assert.deepEqual(sourcesInToolOutput(out), [
    { url: 'https://vertexaisearch.cloud.google.com/grounding-api-redirect/A1', site: 'nature.com' },
    { url: 'https://blog.example.org/post', site: 'blog.example.org' },
  ]);
  assert.deepEqual(sourcesInToolOutput('[1] [a.com](https://a.com)'), [], 'only a web search result lists sources');

  const script = `"const r = await page.goto('https://news.ycombinator.com/item?id=1', { waitUntil: 'load' });\\nawait page.goto(\\"http://localhost:5173/\\")"`;
  assert.deepEqual(sourcesInToolCall('webview_browser', { script }), [{ url: 'https://news.ycombinator.com/item?id=1', site: 'news.ycombinator.com' }], 'this computer is not a source');
  assert.deepEqual(sourcesInToolCall('run_command', { CommandLine: 'curl https://a.com' }), []);
  assert.deepEqual(sourcesInToolCall('read_url_content', { url: '"https://docs.python.org/3/"' }), [{ url: 'https://docs.python.org/3/', site: 'docs.python.org' }]);
});

test('sources: one list per answer, no page twice, at most eight; only web addresses count', () => {
  const many = Array.from({ length: 12 }, (_, i) => ({ url: `https://s${i}.com/`, site: `s${i}.com` }));
  assert.equal(mergeSources([many]).length, MAX_SOURCES);
  assert.deepEqual(mergeSources([[{ url: 'https://a.com/x', site: 'a.com' }], [{ url: 'https://a.com/x/', site: 'a.com' }, { url: 'https://a.com/x#top', site: 'a.com' }]]).length, 1);
  assert.equal(siteOf('https://www.bbc.co.uk/news'), 'bbc.co.uk');
  for (const no of ['file:///etc/passwd', 'http://localhost:3000', 'http://192.168.1.5/', 'https://printer.local/', 'nimbus://report/x', 'not a url']) assert.equal(siteOf(no), null, no);

  // Read back from the saved store: anything odd is dropped
  assert.deepEqual(sourcesOf({ antigravity: { sources: [{ url: 'https://a.com/', site: 'A.com' }, { url: 'file:///x', site: 'x.com' }, { url: 7 }, null] } }), [{ url: 'https://a.com/', site: 'a.com' }]);
  assert.deepEqual(sourcesOf({ antigravity: { sources: 'https://a.com' } }), []);
  assert.deepEqual(sourcesOf(undefined), []);
});

test('links handed to the system browser are web pages or mail, never files or other apps', () => {
  for (const ok of ['https://example.com/a?b=c', 'http://example.com', 'mailto:sam@example.com']) assert.ok(isWebLink(ok), ok);
  for (const no of ['file:///Applications/Calculator.app', 'nimbus://report/x', 'javascript:alert(1)', 'smb://server/share', 'x-apple.systempreferences:', 'https://', 42, null, `https://a.com/${'x'.repeat(5000)}`]) assert.ok(!isWebLink(no), String(no));
});
