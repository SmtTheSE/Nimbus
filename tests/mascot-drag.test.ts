/** The floating cloud stays exactly where it is dropped; it is only kept on screen, never snapped. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { clampCloudWindowPos } from '../shared/mascot-hit.ts';

// 720x980 window with the 92px cloud at its centre, on a 1440x900 work area below a 31px menu bar.
const cloud = { x: 314, y: 444, width: 92, height: 92 };
const wa = { x: 0, y: 31, width: 1440, height: 869 };
const cloudOnScreen = (p: { x: number; y: number }) => ({ x: p.x + cloud.x, y: p.y + cloud.y });

test('a drop with the cloud on screen is left exactly where it is, even next to an edge', () => {
  for (const pos of [{ x: 100, y: -200 }, { x: -300, y: -405 }, { x: 1440 - 8 - 406 - 3, y: 900 - 8 - 536 - 5 }]) {
    assert.deepEqual(clampCloudWindowPos(pos, cloud, wa, 8), pos);
  }
});

test('the cloud can reach the top of the screen: the window goes behind the menu bar instead', () => {
  const p = clampCloudWindowPos({ x: 200, y: -1000 }, cloud, wa, 8);
  assert.equal(cloudOnScreen(p).y, 31 + 8);
  assert.ok(p.y < 31, 'the window itself extends above the work area');
});

test('past an edge the cloud stops 8px inside, on every side', () => {
  assert.equal(cloudOnScreen(clampCloudWindowPos({ x: -5000, y: 0 }, cloud, wa, 8)).x, 8);
  assert.equal(cloudOnScreen(clampCloudWindowPos({ x: 5000, y: 0 }, cloud, wa, 8)).x, 1440 - 8 - 92);
  assert.equal(cloudOnScreen(clampCloudWindowPos({ x: 0, y: 5000 }, cloud, wa, 8)).y, 900 - 8 - 92);
});

test('a second display to the left works the same way', () => {
  const left = { x: -1920, y: 0, width: 1920, height: 1040 };
  const pos = { x: -1000, y: 100 };
  assert.deepEqual(clampCloudWindowPos(pos, cloud, left, 8), pos);
  assert.equal(cloudOnScreen(clampCloudWindowPos({ x: -9000, y: 100 }, cloud, left, 8)).x, -1920 + 8);
});
