import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CLOUD_AGREE, CLOUD_OOPS, HUMAN_ACKS, pickCloudLine, pickHumanAck, releaseTagLabel } from '../shared/voice.ts';

test('legacy saved cloud agree-sounds remain compatible', () => {
  assert.equal(pickHumanAck(0), CLOUD_AGREE[0]);
  assert.equal(pickHumanAck(1), CLOUD_AGREE[1]);
  assert.equal(pickHumanAck(4), CLOUD_AGREE[0]);
  assert.equal(pickHumanAck(Number.NaN), CLOUD_AGREE[0]);
  assert.ok(HUMAN_ACKS.includes(pickHumanAck(Date.now())));
});

test('legacy cloud oops-sound helpers remain compatible', () => {
  assert.equal(pickCloudLine('oops', 0), 'Ops');
  assert.equal(pickCloudLine('oops', 1), 'Oopsie');
  assert.equal(pickCloudLine('oops', 2), 'Ops');
  assert.ok(CLOUD_OOPS.includes(pickCloudLine('oops', 9) as (typeof CLOUD_OOPS)[number]));
});

test('only a stable release tag is a landing-page version', () => {
  assert.equal(releaseTagLabel('v1.2.0'), 'v1.2.0');
  assert.equal(releaseTagLabel(' v1.2.0 '), 'v1.2.0');
  assert.equal(releaseTagLabel('1.2.0'), null);
  assert.equal(releaseTagLabel('latest'), null);
  assert.equal(releaseTagLabel('v1.2.0-beta'), null);
  assert.equal(releaseTagLabel(null), null);
});
