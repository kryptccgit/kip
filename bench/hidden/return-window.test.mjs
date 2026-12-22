import { test } from 'node:test';
import assert from 'node:assert/strict';
import { lib, paid } from './_lib.mjs';

const delivered = (on) =>
  paid({ placedOn: '2026-01-20' }, [
    ['pack', '2026-01-21'],
    ['ship', '2026-01-22'],
    ['deliver', on],
  ]);

test('returns: allowed up to and including the last day', () => {
  const order = delivered('2026-01-31');
  assert.equal(lib.transition(order, 'return', { today: '2026-01-31' }).status, 'returned');
  assert.equal(lib.transition(order, 'return', { today: '2026-03-02' }).status, 'returned');
  assert.throws(() => lib.transition(order, 'return', { today: '2026-03-03' }), lib.StateError);
});

test('returns: the window follows returnDays', () => {
  const order = delivered('2026-02-10');
  assert.equal(lib.transition(order, 'return', { today: '2026-02-24', returnDays: 14 }).status, 'returned');
  assert.throws(() => lib.transition(order, 'return', { today: '2026-02-25', returnDays: 14 }), /return window/);
  assert.equal(lib.transition(order, 'return', { today: '2026-02-10', returnDays: 0 }).status, 'returned');
  assert.throws(() => lib.transition(order, 'return', { today: '2026-02-11', returnDays: 0 }), lib.StateError);
});
