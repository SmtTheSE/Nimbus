import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { KEEP_PASTED, MAX_PASTE_BYTES, looksLikeImage, pastedName, previewTypeOf, whyNotPasteable } from '../shared/paste.ts';
import { imagePreview, savePastedImage } from '../backend/pasted.ts';

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13]);
const JPG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 16]);
const WEBP = new Uint8Array([0x52, 0x49, 0x46, 0x46, 1, 2, 3, 4, 0x57, 0x45, 0x42, 0x50]);
const temp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'nimbus-paste-'));

test('only images of a sane size can be pasted', () => {
  assert.equal(whyNotPasteable('image/png', 10), null);
  assert.match(whyNotPasteable('application/pdf', 10)!, /Only images/);
  assert.match(whyNotPasteable('image/svg+xml', 10)!, /Only images/);
  assert.match(whyNotPasteable(undefined, 10)!, /Only images/);
  assert.match(whyNotPasteable('image/png', 0)!, /empty/);
  assert.match(whyNotPasteable('image/png', MAX_PASTE_BYTES + 1)!, /20 MB/);
});

test('the bytes must be the image type claimed', () => {
  assert.equal(looksLikeImage(PNG, 'image/png'), true);
  assert.equal(looksLikeImage(JPG, 'image/jpeg'), true);
  assert.equal(looksLikeImage(WEBP, 'image/webp'), true);
  assert.equal(looksLikeImage(PNG, 'image/jpeg'), false);
  assert.equal(looksLikeImage(new TextEncoder().encode('<svg onload=x>'), 'image/png'), false);
});

test('pasted images are named like screenshots, in local time', () => {
  const when = new Date(2026, 11, 6, 9, 5, 3);
  assert.equal(pastedName('image/png', when), 'Pasted image 2026-12-06 at 09.05.03.png');
  assert.equal(pastedName('image/jpeg', when), 'Pasted image 2026-12-06 at 09.05.03.jpg');
});

test('a paste is saved privately and never over another file', () => {
  const dir = path.join(temp(), 'pasted');
  const when = new Date(2026, 11, 6, 9, 5, 3);
  const a = savePastedImage(dir, 'image/png', PNG, when);
  const b = savePastedImage(dir, 'image/png', PNG, when);
  assert.equal(a.name, 'Pasted image 2026-12-06 at 09.05.03.png');
  assert.equal(b.name, 'Pasted image 2026-12-06 at 09.05.03 (2).png');
  assert.deepEqual(fs.readFileSync(a.path), Buffer.from(PNG));
  if (process.platform !== 'win32') assert.equal(fs.statSync(a.path).mode & 0o777, 0o600);
  assert.throws(() => savePastedImage(dir, 'image/png', JPG, when), /does not look like an image/);
  assert.throws(() => savePastedImage(dir, 'text/html', PNG, when), /Only images/);
  assert.throws(() => savePastedImage(dir, 'image/png', 'not bytes', when), /empty/);
});

test('only the newest pasted images are kept', () => {
  const dir = path.join(temp(), 'pasted');
  fs.mkdirSync(dir);
  for (let i = 0; i < KEEP_PASTED; i++) {
    const f = path.join(dir, `Pasted image old ${i}.png`);
    fs.writeFileSync(f, PNG);
    fs.utimesSync(f, 1000 + i, 1000 + i);
  }
  fs.writeFileSync(path.join(dir, 'notes.txt'), 'mine');
  savePastedImage(dir, 'image/png', PNG, new Date(2026, 11, 6));
  const left = fs.readdirSync(dir);
  assert.equal(left.filter((f) => f.startsWith('Pasted image ')).length, KEEP_PASTED);
  assert.ok(!left.includes('Pasted image old 0.png'), 'the oldest is removed');
  assert.ok(left.includes('notes.txt'), 'other files are left alone');
});

test('images in an answer are shown by their extension', () => {
  assert.equal(previewTypeOf('/Users/me/chart.PNG'), 'image/png');
  assert.equal(previewTypeOf('C:\\Users\\me\\shot.jpeg'), 'image/jpeg');
  assert.equal(previewTypeOf('/Users/me/report.pdf'), null);
  assert.equal(previewTypeOf('/Users/me/logo.svg'), null);
});

test('an inline image is read only from allowed folders and only when it is really an image', () => {
  const root = temp();
  const outside = temp();
  const img = path.join(root, 'chart.png');
  fs.writeFileSync(img, PNG);
  const url = imagePreview(img, [root]);
  assert.equal(url, `data:image/png;base64,${Buffer.from(PNG).toString('base64')}`);

  const fake = path.join(root, 'fake.png');
  fs.writeFileSync(fake, 'not a picture');
  assert.equal(imagePreview(fake, [root]), null, 'a renamed text file is not shown');

  const far = path.join(outside, 'secret.png');
  fs.writeFileSync(far, PNG);
  assert.equal(imagePreview(far, [root]), null, 'outside the allowed folders');
  assert.equal(imagePreview(path.join(root, '..', path.basename(outside), 'secret.png'), [root]), null);
  if (process.platform !== 'win32') {
    const link = path.join(root, 'link.png');
    fs.symlinkSync(far, link);
    assert.equal(imagePreview(link, [root]), null, 'a link out of the folder is followed, then refused');
  }

  assert.equal(imagePreview('chart.png', [root]), null, 'relative paths are refused');
  assert.equal(imagePreview(path.join(root, 'missing.png'), [root]), null);
  assert.equal(imagePreview(path.join(root, 'notes.txt'), [root]), null);
  assert.equal(imagePreview(42, [root]), null);
  assert.equal(imagePreview(root, [root]), null, 'the folder itself is not a file');
});
