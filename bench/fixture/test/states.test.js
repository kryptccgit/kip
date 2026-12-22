import { test } from 'node:test';
import assert from 'node:assert/strict';
import { transition, canTransition, replay, StateError, ValidationError, createOrder } from '../src/index.js';
import { order } from './helpers.js';

test('walks the happy path and records history', () => {
  const done = replay(order(), [
    ['reserve', '2026-03-02'],
    ['pay', '2026-03-02'],
    ['pack', '2026-03-03'],
    ['ship', '2026-03-04'],
    ['deliver', '2026-03-06'],
  ]);
  assert.equal(done.status, 'delivered');
  assert.deepEqual(
    done.history.map((step) => `${step.from}>${step.to}`),
    ['pending>reserved', 'reserved>paid', 'paid>packed', 'packed>shipped', 'shipped>delivered'],
  );
  assert.equal(done.history[4].on, '2026-03-06');
});

test('transitions do not change the original order', () => {
  const fresh = order();
  transition(fresh, 'reserve', { today: '2026-03-02' });
  assert.equal(fresh.status, 'pending');
  assert.deepEqual(fresh.history, []);
});

test('refuses steps out of order', () => {
  assert.throws(() => transition(order(), 'ship', { today: '2026-03-02' }), StateError);
  assert.equal(canTransition(order(), 'pay'), false);
  assert.equal(canTransition(order(), 'reserve'), true);
});

test('cannot cancel a shipped order', () => {
  const shipped = replay(order(), [
    ['reserve', '2026-03-02'],
    ['pay', '2026-03-02'],
    ['pack', '2026-03-03'],
    ['ship', '2026-03-04'],
  ]);
  assert.throws(() => transition(shipped, 'cancel', { today: '2026-03-05' }), /cannot cancel/);
});

const delivered = () =>
  replay(order(), [
    ['reserve', '2026-03-02'],
    ['pay', '2026-03-02'],
    ['pack', '2026-03-03'],
    ['ship', '2026-03-04'],
    ['deliver', '2026-03-06'],
  ]);

test('can return on the last day of the window', () => {
  const returned = transition(delivered(), 'return', { today: '2026-04-05', returnDays: 30 });
  assert.equal(returned.status, 'returned');
});

test('cannot return after the window', () => {
  assert.throws(() => transition(delivered(), 'return', { today: '2026-04-06', returnDays: 30 }), /return window/);
});

test('every step needs a date', () => {
  assert.throws(() => transition(order(), 'reserve', {}), ValidationError);
});

test('createOrder merges repeated skus and normalises coupons', () => {
  const created = createOrder({
    id: 'X-1',
    customer: ' Bo ',
    region: 'us-ny',
    placedOn: '2026-03-02',
    items: [
      { sku: 'mug-01', qty: 1 },
      { sku: 'TEA-01', qty: 2 },
      { sku: 'MUG-01', qty: '2' },
    ],
    coupons: ['ten', 'TEN', ' '],
  });
  assert.deepEqual(created.items, [
    { sku: 'MUG-01', qty: 3 },
    { sku: 'TEA-01', qty: 2 },
  ]);
  assert.deepEqual(created.coupons, ['TEN']);
  assert.equal(created.region, 'US-NY');
  assert.equal(created.customer, 'Bo');
});

test('createOrder lists every problem', () => {
  assert.throws(
    () => createOrder({ id: '', region: 'ZZ', placedOn: '2026-02-30', items: [{ sku: 'A', qty: 0 }] }),
    (error) => error instanceof ValidationError && error.problems.length === 5,
  );
});
