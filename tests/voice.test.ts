import { test } from 'node:test';
import assert from 'node:assert/strict';
import { HUMAN_ACKS, pickHumanAck, releaseTagLabel } from '../shared/voice.ts';

test('each run keeps one human ack', () => {
  assert.equal(pickHumanAck(0), HUMAN_ACKS[0]);
  assert.equal(pickHumanAck(1), HUMAN_ACKS[1]);
  assert.equal(pickHumanAck(4), HUMAN_ACKS[0]);
  assert.equal(pickHumanAck(Number.NaN), HUMAN_ACKS[0]);
  assert.ok(HUMAN_ACKS.includes(pickHumanAck(Date.now())));
});

test('only a stable release tag is a landing-page version', () => {
  assert.equal(releaseTagLabel('v1.2.0'), 'v1.2.0');
  assert.equal(releaseTagLabel(' v1.2.0 '), 'v1.2.0');
  assert.equal(releaseTagLabel('1.2.0'), null);
  assert.equal(releaseTagLabel('latest'), null);
  assert.equal(releaseTagLabel('v1.2.0-beta'), null);
  assert.equal(releaseTagLabel(null), null);
});
