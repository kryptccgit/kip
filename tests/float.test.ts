// Floating Kip: always whole on the screen, and his chat opens toward the middle of it (shared/float.ts).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { anchorOf, clampHead, floatSize } from '../shared/float';

const area = { x: 100, y: 0, width: 1000, height: 800 };
test('the head stays on the screen', () => {
  assert.deepEqual(clampHead({ x: 5000, y: -50 }, area, 68), { x: 1060, y: 40 });
  assert.deepEqual(clampHead({ x: 500, y: 400 }, area, 68), { x: 500, y: 400 });
});
test('the chat opens toward the middle and fits', () => {
  assert.deepEqual(anchorOf({ x: 1060, y: 760 }, area, 68, 580), { right: true, bottom: true, room: 470 });
  const mid = anchorOf({ x: 200, y: 390 }, area, 68, 580);
  assert.deepEqual([mid.right, mid.bottom, mid.room], [false, false, 360]);
  assert.equal(floatSize('huge'), 'medium');
});
