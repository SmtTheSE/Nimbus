import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dictationPlan } from '../shared/dictation.ts';

test('macOS starts its own dictation; Windows is told the key; others get a plain hint', () => {
  assert.deepEqual(dictationPlan('darwin'), { kind: 'os' });
  const win = dictationPlan('win32');
  assert.equal(win.kind, 'hint');
  assert.match((win as { text: string }).text, /Windows \+ H/);
  assert.equal(dictationPlan('linux').kind, 'hint');
});
