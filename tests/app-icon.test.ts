/** The mascot SVG's theme variables are resolved before it is used as the app icon. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { resolveVars } from '../src/mascot/css-vars.ts';

const vars: Record<string, string> = { '--mascot-ink': '#18181b', '--danger': ' #fc413d ', '--m-ink': '' };
const lookup = (name: string) => vars[name] ?? '';

test('plain and padded variables resolve', () => {
  assert.equal(resolveVars('var(--danger)', lookup), '#fc413d');
});

test('an unset variable falls back, including to another variable', () => {
  assert.equal(resolveVars('var(--m-ink, var(--mascot-ink))', lookup), '#18181b');
  assert.equal(resolveVars('var(--missing, #ffffff)', lookup), '#ffffff');
});

test('values with several variables and other text', () => {
  assert.equal(resolveVars('url(#a) var(--danger) var(--mascot-ink)', lookup), 'url(#a) #fc413d #18181b');
});
