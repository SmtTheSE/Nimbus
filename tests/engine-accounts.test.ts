import { test } from 'node:test';
import assert from 'node:assert/strict';
import { engineAccounts, usedLabel } from '../src/lib/engineAccounts.ts';

const chatgpt = { installed: true, signedIn: true, email: 'me@openai.example' };

test('each engine shows its own email, and the one bots run on is marked', () => {
  const base = { antigravityReady: true, antigravityEmail: 'me@gmail.example', chatgpt };
  const onAntigravity = engineAccounts({ ...base, provider: 'cli-agy' });
  assert.deepEqual(onAntigravity.map((a) => [a.engine, a.label, a.active]), [
    ['Antigravity', 'me@gmail.example', true],
    ['ChatGPT', 'me@openai.example', false],
  ]);
  assert.equal(engineAccounts({ ...base, provider: 'cli-codex' }).find((a) => a.active)?.engine, 'ChatGPT');
  assert.equal(engineAccounts({ ...base, provider: 'ollama' }).some((a) => a.active), false);
});

test('an old email is never shown for a signed-out account', () => {
  const [antigravity, gpt] = engineAccounts({
    provider: 'antigravity-pro',
    antigravityReady: false,
    antigravityEmail: 'old@gmail.example',
    chatgpt: { installed: true, signedIn: false, email: 'old@openai.example' },
  });
  assert.equal(antigravity.label, 'Not signed in');
  assert.equal(gpt.label, 'Not signed in');
});

test('checking, signed in without an email, and an API key each say so', () => {
  const checking = engineAccounts({ provider: 'antigravity-pro', antigravityReady: null, antigravityEmail: '', chatgpt: null });
  assert.deepEqual(checking.map((a) => a.label), ['Checking…', 'Checking…']);
  const noEmail = engineAccounts({ provider: 'cli-codex', antigravityReady: true, antigravityEmail: '', chatgpt: { installed: true, signedIn: true, apiKey: true } });
  assert.deepEqual(noEmail.map((a) => a.label), ['Signed in', 'API key']);
});

test('usage is a whole percent, or nothing when it is not known', () => {
  assert.equal(usedLabel(48.6), '49% used');
  assert.equal(usedLabel(0), '0% used');
  assert.equal(usedLabel(null), '');
});
