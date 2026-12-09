import { test } from 'node:test';
import assert from 'node:assert/strict';
import { activationAction, type ActivationFacts } from '../shared/app-activation.ts';

const f = (over: Partial<ActivationFacts>): ActivationFacts => ({ studio: 'shown', cloudUsed: false, cloudUnderPointer: false, ...over });

test('⌘-Tab to Nimbus brings Studio forward, even when it is full screen in another Space', () => {
  // Studio is "shown" in its full-screen Space, but macOS stayed on this desktop because the cloud is here
  // macOS still counts Studio as Nimbus's focused window then, so Studio is always brought forward
  assert.equal(activationAction(f({})), 'focus-studio');
  for (const studio of ['none', 'hidden', 'minimized'] as const) assert.equal(activationAction(f({ studio })), 'open-studio');
});

test('a click on the cloud, ⌘I, or the pointer on the cloud keeps the focus on the cloud', () => {
  for (const studio of ['none', 'hidden', 'minimized', 'shown'] as const) {
    assert.equal(activationAction(f({ studio, cloudUsed: true })), 'nothing');
    assert.equal(activationAction(f({ studio, cloudUnderPointer: true })), 'nothing');
  }
});
