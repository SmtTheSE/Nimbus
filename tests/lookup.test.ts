import { test } from 'node:test';
import assert from 'node:assert/strict';
import { needsLookup } from '../shared/lookup.ts';

test('news, prices, weather, people and research need a web lookup', () => {
  for (const p of ["what's the weather in Hanoi", 'latest news on Apple', 'price of bitcoin', 'who is the CEO of Grab', 'research our competitors', 'find flights to Tokyo', 'look it up']) {
    assert.equal(needsLookup(p), true, p);
  }
});

test('code, files, email and jobs the user described in full do not', () => {
  for (const p of ['fix the login bug in app.ts', 'read src/main.ts from the nimbus repo and explain it', 'send Mai the March invoice', 'tidy my Downloads folder', 'add a meeting with Ann at 3pm', 'nimbus, one of my other bots, handed this over: review the PR', '', null]) {
    assert.equal(needsLookup(p), false, String(p));
  }
});
