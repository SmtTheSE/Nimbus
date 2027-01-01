import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import ts from 'typescript';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

// Node's type stripping does not handle TSX; compile the real component in memory.
const sourceUrl = new URL('../src/components/MarkdownLite.tsx', import.meta.url);
const compiled = ts.transpileModule(readFileSync(sourceUrl, 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.React, esModuleInterop: true },
}).outputText;
// Bots' names are drawn by the app; here they stay plain words
const load = createRequire(sourceUrl);
const requireFor = (id) => (id === './BotMentions' ? { MentionText: ({ text, children }) => children(text) } : load(id));
const component = { exports: {} };
new Function('require', 'module', 'exports', compiled)(requireFor, component, component.exports);
const render = (content, props = {}) => renderToStaticMarkup(React.createElement(component.exports.MarkdownLite, { content, ...props }));

test('consecutive lines share a paragraph and repeated blank lines add no empty rows', () => {
  const html = render('First line\nsecond line\n\n\n\nLast paragraph');
  assert.equal((html.match(/<p\b/g) || []).length, 2);
  assert.match(html, /First line\nsecond line<\/p>/);
  assert.doesNotMatch(html, /<p[^>]*>\s*<\/p>/);
  assert.equal((render('\n\n').match(/<p\b/g) || []).length, 0);
});

test('only a final paragraph with a bold colon lead-in gets the compact treatment', () => {
  for (const label of ['**Next action (< 1 min):**', '**Next action (< 1 min)**:']) {
    const html = render(`Done.\n\n${label} Check the result.\n\n`);
    assert.match(html, /<p[^>]*nimbus-next-action[^>]*margin-top:4px/);
    assert.match(html, /<strong[^>]*>Next action/);
  }
  assert.doesNotMatch(render('**Note:** First.\n\nAnother paragraph.'), /<p[^>]*nimbus-next-action/);
  assert.doesNotMatch(render('**Note:** First.\n\n```js\nconst x = 1;\n```'), /<p[^>]*nimbus-next-action/);
  assert.doesNotMatch(render('Done.\n\n**Next action:** Check.', { streaming: true }), /<p[^>]*nimbus-next-action/);
});

test('paragraph grouping preserves lists, headings, quotes, tables and fenced code', () => {
  const html = render('Intro\ncontinued\n\n## Heading\n- One\n- Two\n\n3. Three\n4. Four\n\n> Quote\n> continued\n\n| A | B |\n| --- | --- |\n| one | two |\n\n```js\nconst a = 1;\n\nconst b = 2;\n```');
  for (const tag of ['h3', 'ul', 'ol', 'blockquote', 'table', 'pre']) assert.match(html, new RegExp(`<${tag}\\b`));
  assert.equal((html.match(/<li\b/g) || []).length, 4);
  assert.match(html, /<li[^>]*value="3"/);
  assert.match(html, /const a = 1;\n\nconst b = 2;/);
  assert.doesNotMatch(html, /<p[^>]*>\s*<\/p>/);
});

test('"•" lines, which plain replies use, are a list too', () => {
  assert.match(render('Done:\n• One\n• Two'), /<ul[^>]*><li[^>]*>One<\/li><li[^>]*>Two<\/li><\/ul>/);
});

test('preview link chips stay inside the foldable wrapper and inline URLs wrap cleanly', () => {
  const html = render('Check https://github.com/EsteriT for details.');
  assert.match(html, /data-reply-fold="open"[\s\S]*github\.com[\s\S]*<\/div><\/div>$/);
  assert.match(html, /\[overflow-wrap:anywhere\]/);
  assert.doesNotMatch(html, /\bbreak-all\b/);
});
