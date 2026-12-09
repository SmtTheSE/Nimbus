import { test } from 'node:test';
import assert from 'node:assert/strict';
import { activationAction, shouldRepinCloud, shouldUnpinCloud, type ActivationFacts } from '../shared/app-activation.ts';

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

test('coming back to a full-screen Studio unpins the cloud first, and it is pinned again once Nimbus is in the background', () => {
  const u = (over: Partial<Parameters<typeof shouldUnpinCloud>[0]>) =>
    shouldUnpinCloud({ action: 'focus-studio', studioFullScreen: true, cloudShown: true, cloudUnpinned: false, ...over });
  assert.equal(u({}), true);
  assert.equal(u({ studioFullScreen: false }), false, 'a Studio window that is not full screen needs no unpinning');
  assert.equal(u({ cloudShown: false }), false, 'a hidden cloud blocks nothing');
  assert.equal(u({ cloudUnpinned: true }), false, 'already unpinned: not again');
  assert.equal(u({ action: 'open-studio' }), false);
  assert.equal(u({ action: 'nothing' }), false);

  assert.equal(shouldRepinCloud({ cloudUnpinned: true, appActive: false }), true);
  assert.equal(shouldRepinCloud({ cloudUnpinned: true, appActive: true }), false, 'back in Nimbus: stays unpinned, out of the full-screen Space');
  assert.equal(shouldRepinCloud({ cloudUnpinned: false, appActive: false }), false);
});
