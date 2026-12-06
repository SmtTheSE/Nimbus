import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dropCuteSounds, stripCuteOpener, releaseTagLabel, DEFAULT_CLOUD_PERSONA } from '../shared/voice.ts';
import { plainReply } from '../shared/plain-reply.ts';

test('a reply never opens with a sound word: the answer comes first', () => {
  assert.equal(stripCuteOpener('Woopie. Sorted 14 files.'), 'Sorted 14 files.');
  assert.equal(stripCuteOpener('Yayyyyyy! done, the email is sent.'), 'Done, the email is sent.');
  assert.equal(stripCuteOpener('Ops, I could not open that file.'), 'I could not open that file.');
  assert.equal(stripCuteOpener('Opsec review is done.'), 'Opsec review is done.');
  assert.equal(stripCuteOpener('Sorted 14 files.'), 'Sorted 14 files.');
  assert.equal(stripCuteOpener('Woopie'), 'Woopie', 'a reply that is only the word is left alone');
  assert.equal(plainReply('Doopie. Here it is.'), 'Here it is.');
});

test('saved personalities and bot instructions lose the sound-word sentences, nothing else', () => {
  assert.equal(
    dropCuteSounds('You are Nimbus, a small cloudy mascot. Woopie, Doopie, or Yayyyyyy when you agree or finish. Ops when something goes wrong. Use British spelling.'),
    'You are Nimbus, a small cloudy mascot. Use British spelling.',
  );
  assert.equal(dropCuteSounds('Extra bouncy. Woopie when it works, Ops when it does not.'), 'Extra bouncy.');
  assert.equal(dropCuteSounds('Use British spelling. Run the ops checklist on Fridays.'), 'Use British spelling. Run the ops checklist on Fridays.');
  assert.equal(dropCuteSounds(DEFAULT_CLOUD_PERSONA), DEFAULT_CLOUD_PERSONA);
});

test('only a stable release tag is a landing-page version', () => {
  assert.equal(releaseTagLabel('v1.2.0'), 'v1.2.0');
  assert.equal(releaseTagLabel(' v1.2.0 '), 'v1.2.0');
  assert.equal(releaseTagLabel('1.2.0'), null);
  assert.equal(releaseTagLabel('latest'), null);
  assert.equal(releaseTagLabel('v1.2.0-beta'), null);
  assert.equal(releaseTagLabel(null), null);
});
