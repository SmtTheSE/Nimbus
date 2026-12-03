import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pngsToIco } from '../scripts/win-icon.mjs';

test('a Windows icon lists each png and stores 256 as zero', () => {
  const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const ico = pngsToIco([
    { size: 16, buf: png },
    { size: 256, buf: png },
  ]);
  assert.equal(ico.readUInt16LE(0), 0);
  assert.equal(ico.readUInt16LE(2), 1);
  assert.equal(ico.readUInt16LE(4), 2);
  assert.equal(ico.readUInt8(6), 16);
  assert.equal(ico.readUInt8(6 + 16), 0);
  assert.equal(ico.readUInt32LE(6 + 8), png.length);
  assert.ok(ico.subarray(6 + 32, 6 + 32 + 4).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47])));
});
