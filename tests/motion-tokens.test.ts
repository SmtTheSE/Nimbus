import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { MOTION } from '../src/lib/motionTokens.ts';

const css = readFileSync(new URL('../src/index.css', import.meta.url), 'utf8');
const token = (name: string) => css.match(new RegExp(`--${name}:\\s*([^;]+);`))?.[1].trim();

test('the JS motion constants mirror the CSS motion tokens', () => {
  for (const key of ['instant', 'fast', 'base', 'slow', 'exit'] as const) {
    assert.equal(token(`motion-${key}`), `${MOTION[key]}ms`, `--motion-${key}`);
  }
  assert.equal(token('ease-enter'), MOTION.easeEnter);
  assert.equal(token('ease-exit'), MOTION.easeExit);
  assert.equal(token('ease-move'), MOTION.easeMove);
});

test('interface durations stay in the quick range', () => {
  for (const key of ['fast', 'base', 'slow', 'exit'] as const) {
    assert.ok(MOTION[key] >= 120 && MOTION[key] <= 250, `${key} is ${MOTION[key]}ms`);
  }
});

test('Tailwind transitions and eases run on the tokens', () => {
  assert.match(css, /--default-transition-duration:\s*var\(--motion-fast\)/);
  assert.match(css, /--default-transition-timing-function:\s*var\(--ease-move\)/);
});

test('the chat and overlay motions have no overshoot', () => {
  for (const name of ['nimbus-send-rise', 'nimbus-reply-settle', 'nimbus-send-pop', 'nimbus-word-in', 'nimbus-status-swap']) {
    const block = css.match(new RegExp(`@keyframes ${name} \\{[\\s\\S]*?\\n\\}`))?.[0];
    assert.ok(block, name);
    assert.doesNotMatch(block, /scale\(1\.\d*[1-9]/, `${name} scales past 1`);
    assert.doesNotMatch(block, /filter/, `${name} animates filter`);
  }
});

test('reduced motion switches off animations and transitions everywhere', () => {
  const reduced = css.slice(css.indexOf('@media (prefers-reduced-motion: reduce)'));
  assert.match(reduced, /animation-duration:\s*0\.01ms !important/);
  assert.match(reduced, /transition-duration:\s*0\.01ms !important/);
  assert.match(reduced, /scroll-behavior:\s*auto !important/);
});
