import { test } from 'node:test';
import assert from 'node:assert/strict';
import { badgeLabel, plainPreview, doneAlert } from '../shared/done-badge.ts';

test('the badge shows the count of finished jobs, nothing at zero, 99+ past that', () => {
  assert.equal(badgeLabel(0), '');
  assert.equal(badgeLabel(-1), '');
  assert.equal(badgeLabel(3), '3');
  assert.equal(badgeLabel(100), '99+');
});

test('the job-done alert names the bot and says what it did in plain words', () => {
  assert.deepEqual(
    doneAlert({ botName: 'Jenny', reply: '**Backed up** your six PDFs to [Drive](https://drive.google.com/x).\n\nAnything else?' }),
    { title: 'Jenny finished', body: 'Backed up your six PDFs to Drive.' },
  );
  assert.deepEqual(doneAlert({ botName: '', reply: '' }), { title: 'Nimbus finished', body: 'Your job is done.' });
  assert.deepEqual(doneAlert({ botName: 'yem', failed: true }), { title: "yem couldn't finish", body: 'Open Nimbus to see what happened.' });
  assert.equal(plainPreview('See https://example.com/a?token=1 for it'), 'See a link for it', 'links are never shown');
  assert.ok(plainPreview('word '.repeat(60)).length <= 140);
});
