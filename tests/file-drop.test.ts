import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cursorOverCloud, effectiveIgnore } from '../shared/mascot-hit.ts';
import { attachmentsFrom, attachedFilesLine } from '../shared/drop-files.ts';

const win = { x: 1000, y: 500, width: 420, height: 520 };

test('the cursor is over the cloud wherever the cloud sits in its window', () => {
  const win = { x: 1000, y: 500, width: 420, height: 520 };
  const cloud = { x: 300, y: 400, width: 92, height: 92 };
  assert.equal(cursorOverCloud(win, cloud, { x: 1350, y: 950 }), true);
  assert.equal(cursorOverCloud(win, cloud, { x: 1000, y: 500 }), false, 'the empty top-left stays click-through');
  assert.equal(cursorOverCloud(win, cloud, { x: 1392, y: 950 }), false, 'the edge just outside');
  const topLeft = { x: 12, y: 12, width: 92, height: 92 };
  assert.equal(cursorOverCloud(win, topLeft, { x: 1050, y: 550 }), true, 'the cloud moved to another corner');
  assert.equal(cursorOverCloud(win, null, { x: 1050, y: 550 }), false, 'nothing reported yet');
});

test('click-through is switched off only while the cursor is over the cloud', () => {
  assert.equal(effectiveIgnore(true, false), true);
  assert.equal(effectiveIgnore(true, true), false, 'a drag from Finder can land on the cloud');
  assert.equal(effectiveIgnore(false, false), false, 'the open popup stays interactive');
});

test('dropped files keep their real path from the preload, not the removed File.path', () => {
  const file = (name: string, size: number) => ({ name, size, path: '/stale/should-not-be-used' }) as unknown as File;
  const pathOf = (f: File) => `/Users/me/Downloads/${f.name}`;
  const got = attachmentsFrom([file('Report.PDF', 12), file('notes', 3)], pathOf as never);
  assert.deepEqual(got, [
    { name: 'Report.PDF', path: '/Users/me/Downloads/Report.PDF', size: 12, ext: 'pdf' },
    { name: 'notes', path: '/Users/me/Downloads/notes', size: 3, ext: 'notes' },
  ]);
  assert.equal(attachedFilesLine(got), '[Attached files: /Users/me/Downloads/Report.PDF, /Users/me/Downloads/notes]\n');
  assert.equal(attachedFilesLine([]), '');

  const noPath = () => {
    throw new Error('not a file on disk');
  };
  assert.equal(attachmentsFrom([file('pasted.png', 1)], noPath)[0].path, undefined, 'a file with no path falls back to its name');
  assert.equal(attachedFilesLine(attachmentsFrom([file('pasted.png', 1)], noPath)), '[Attached files: pasted.png]\n');
  assert.deepEqual(attachmentsFrom(null, noPath), []);
});
