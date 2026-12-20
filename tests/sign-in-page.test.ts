import test from 'node:test';
import assert from 'node:assert/strict';
import { signInPage } from '../shared/sign-in-page.ts';
import { SHAPES_BY_ID, outline } from '../src/mascot/shapes.ts';

test('the sign-in page shows the app\'s own cloud, says what happened, and runs nothing', () => {
  const done = signInPage({ ok: true, app: 'Gmail', note: 'Kept here' });
  const failed = signInPage({ ok: false });
  for (const html of [done, failed]) {
    assert.ok(html.includes(outline(SHAPES_BY_ID.cumulus)));
    assert.match(html, /default-src 'none'/);
    assert.doesNotMatch(html, /<script|https?:|undefined|NaN/);
  }
  assert.match(done, /<h1>Gmail is connected<\/h1>[\s\S]*Kept here/);
  assert.match(failed, /<h1>Sign-in didn’t finish<\/h1>[\s\S]*Your accounts are unchanged/);
});

test('names and messages are shown as text, never as markup', () => {
  const html = signInPage({ ok: true, app: '<b>x</b>', text: '"><img src=x>', note: '<i>' });
  assert.doesNotMatch(html, /<b>|<img|<i>/);
});
