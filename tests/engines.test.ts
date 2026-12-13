import { test } from 'node:test';
import assert from 'node:assert/strict';
import { engineChoices, engineOf, switchEngine } from '../src/lib/engines.ts';

test('the switch offers Antigravity and ChatGPT only when the user has both ready', () => {
  assert.deepEqual(engineChoices({ antigravity: true, chatgpt: true }).map((e) => e.label), ['Antigravity', 'ChatGPT']);
  assert.equal(engineChoices({ antigravity: true, chatgpt: false }).length, 1);
  assert.equal(engineChoices({ antigravity: false, chatgpt: false }).length, 0);
});

test('the background Antigravity runner counts as Antigravity; other engines are not part of the switch', () => {
  assert.equal(engineOf('cli-agy'), 'antigravity-pro');
  assert.equal(engineOf('cli-codex'), 'cli-codex');
  assert.equal(engineOf('ollama'), null);
});

test('switching keeps the speed, and a pinned model goes back to Auto', () => {
  assert.deepEqual(switchEngine('cli-codex', 'max'), { provider: 'cli-codex', model: 'max' });
  assert.deepEqual(switchEngine('antigravity-pro', 'gpt-6.2-sol'), { provider: 'antigravity-pro', model: 'auto' });
});
