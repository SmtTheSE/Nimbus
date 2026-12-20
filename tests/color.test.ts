import assert from 'node:assert/strict';
import { test } from 'node:test';
import { hexToHsv, hsvToHex, readHex } from '../src/lib/color.ts';

test('every colour survives the trip to the mixer and back', () => {
  for (const hex of ['#000000', '#FFFFFF', '#FF7A1A', '#3186FF', '#1E1D1D', '#8E8E8C', '#00FF00', '#0000FF', '#FF00FF', '#010203']) {
    assert.equal(hsvToHex(hexToHsv(hex)), hex);
  }
});

test('a typed code may be short, lower case or without #; anything else is refused', () => {
  assert.equal(readHex(' f70 '), '#FF7700');
  assert.equal(readHex('#ff7a1a'), '#FF7A1A');
  for (const bad of ['', '#ff', '#ff7a1', 'orange', '#ff7a1a00']) assert.equal(readHex(bad), null, bad);
});
