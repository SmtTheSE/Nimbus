import { test } from 'node:test';
import assert from 'node:assert/strict';
import { classifySteer, buildSteerPrompt } from '../shared/classify-steer.ts';

test('unmarked notes and explicit corrections redirect, including case and word boundaries', () => {
  for (const text of ['tech only', 'tell me Star Wars', 'Scratch that, Star Wars instead', 'Actually, shorter', 'No, use tomorrow', 'stop', 'forget that', 'Never mind', 'change the topic']) assert.equal(classifySteer(text), 'redirect', text);
});

test('only add prefixes opt in to additive steering; explicit redirects have precedence', () => {
  for (const text of ['also add the year', ' AND the author', 'Plus a source', 'Add one example', 'also explain the exchange rate']) assert.equal(classifySteer(text), 'add', text);
  for (const text of ['also change the topic', 'add Star Wars instead', 'and actually start again', 'plus, no, use tomorrow', 'additionally give a year']) assert.equal(classifySteer(text), 'redirect', text);
});

test('redirect prompt answers only the last new request, with original question as context only', () => {
  const prompt = buildSteerPrompt([{ text: 'also include a year', kind: 'add' }, { text: 'scratch that tell me Star Wars instead', kind: 'redirect' }], 'tell me the origins of Dune', 'OLD DUNE ANSWER');
  assert.ok(prompt.startsWith('The user changed their request to: scratch that tell me Star Wars instead. Answer only the new request. Do not include the earlier answer.'));
  assert.match(prompt, /Original question \(context only, do not answer it\)/);
  assert.doesNotMatch(prompt, /OLD DUNE ANSWER|also include a year/);
});

test('add prompt retains preceding context without asking to repeat it', () => {
  const prompt = buildSteerPrompt([{ text: 'also add the year', kind: 'add' }], 'tell me about Dune', 'Already shown text.');
  assert.match(prompt, /also add the year/);
  assert.match(prompt, /Do not repeat the preceding text or completed actions/);
  assert.match(prompt, /Already shown text/);
});
