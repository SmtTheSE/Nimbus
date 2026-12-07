import { test } from 'node:test';
import assert from 'node:assert/strict';
import { nextRevealLength, keptLength, wholeWordLength } from '../shared/smooth-reveal.ts';

test('a reply flows at a steady pace and catches up quickly when a burst arrives', () => {
  assert.equal(nextRevealLength(0, 10, 16), 1, 'at least one character per frame');
  assert.equal(nextRevealLength(0, 4, 1000), 4, 'never past the end');
  assert.equal(nextRevealLength(10, 10, 16), 10);
  // A 600-character burst: about 48 characters on the first frame, so it clears in roughly 200 ms
  assert.equal(nextRevealLength(0, 600, 16), 48);
  let shown = 0;
  let ms = 0;
  while (shown < 600) {
    shown = nextRevealLength(shown, 600, 16);
    ms += 16;
  }
  assert.ok(ms <= 1200, `a burst is fully shown within about a second (took ${ms} ms)`);
  assert.ok(ms >= 400, 'but not all at once');
});

test('text already shown stays shown; a rewritten reply keeps only the shared start', () => {
  assert.equal(keptLength('Hello wor', 'Hello world'), 9);
  assert.equal(keptLength('Hello world', 'Hello there'), 6);
  assert.equal(keptLength('Hello', ''), 0, 'a new turn starts empty');
  assert.equal(keptLength('', 'Hi'), 0);
});

test('words appear whole, never letter by letter', () => {
  const text = 'Hello there, friend';
  assert.equal(text.slice(0, wholeWordLength(text, 8)), 'Hello');
  assert.equal(text.slice(0, wholeWordLength(text, 5)), 'Hello');
  assert.equal(text.slice(0, wholeWordLength(text, 3)), '');
  assert.equal(text.slice(0, wholeWordLength(text, 13)), 'Hello there,');
  assert.equal(wholeWordLength(text, text.length), text.length, 'the last word shows once everything is in');
});
