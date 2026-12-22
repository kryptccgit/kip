import { test } from 'node:test';
import assert from 'node:assert/strict';
import { lib, ctx, order, walk, cli, scratch, plain } from './_lib.mjs';

const reserved = (fields = {}) => walk(order(fields), [['reserve', '2026-03-02']]);
const paidOn = (fields = {}) => walk(order(fields), [['reserve', '2026-03-02'], ['pay', '2026-03-02']]);

test('holds: placing a hold keeps where the order was', () => {
  const held = lib.placeHold(paidOn(), '  suspected fraud ', { today: '2026-03-03' });
  assert.equal(held.status, 'held');
  assert.deepEqual(held.hold, { reason: 'suspected fraud', since: '2026-03-03', from: 'paid' });
  const step = held.history.at(-1);
  assert.equal(step.event, 'hold');
  assert.equal(step.from, 'paid');
  assert.equal(step.to, 'held');
  assert.equal(step.on, '2026-03-03');
  assert.equal(step.reason, 'suspected fraud');
});

test('holds: only reserved, paid and packed orders', () => {
  assert.equal(lib.placeHold(reserved(), 'x', { today: '2026-03-03' }).hold.from, 'reserved');
  const packed = walk(paidOn(), [['pack', '2026-03-03']]);
  assert.equal(lib.placeHold(packed, 'x', { today: '2026-03-03' }).hold.from, 'packed');
  assert.throws(() => lib.placeHold(order(), 'x', { today: '2026-03-03' }), lib.StateError);
  const shipped = walk(packed, [['ship', '2026-03-04']]);
  assert.throws(() => lib.placeHold(shipped, 'x', { today: '2026-03-05' }), lib.StateError);
  const held = lib.placeHold(reserved(), 'x', { today: '2026-03-03' });
  assert.throws(() => lib.placeHold(held, 'again', { today: '2026-03-04' }), lib.StateError);
});

test('holds: a reason is required', () => {
  assert.throws(() => lib.placeHold(paidOn(), '   ', { today: '2026-03-03' }), lib.ValidationError);
  assert.throws(() => lib.placeHold(paidOn(), undefined, { today: '2026-03-03' }), lib.ValidationError);
});

test('holds: release goes back to the old status', () => {
  const packed = walk(paidOn(), [['pack', '2026-03-03']]);
  const back = lib.releaseHold(lib.placeHold(packed, 'address', { today: '2026-03-04' }), { today: '2026-03-05' });
  assert.equal(back.status, 'packed');
  assert.equal(back.hold, undefined);
  assert.deepEqual(
    back.history.slice(-2).map((s) => [s.event, s.from, s.to, s.on]),
    [
      ['hold', 'packed', 'held', '2026-03-04'],
      ['release', 'held', 'packed', '2026-03-05'],
    ],
  );
  assert.equal(lib.transition(back, 'ship', { today: '2026-03-06' }).status, 'shipped');
  assert.throws(() => lib.releaseHold(packed, { today: '2026-03-05' }), lib.StateError);
});

test('holds: a held order can be cancelled but not moved on', () => {
  const held = lib.placeHold(paidOn(), 'check', { today: '2026-03-03' });
  for (const event of ['pack', 'ship', 'pay', 'deliver']) {
    assert.throws(() => lib.transition(held, event, { today: '2026-03-04' }), lib.StateError, event);
  }
  const cancelled = lib.transition(held, 'cancel', { today: '2026-03-04' });
  assert.equal(cancelled.status, 'cancelled');
  assert.equal(cancelled.hold, undefined);
});

test('holds: expiry counts business days after the hold', () => {
  const config = lib.resolveConfig();
  const held = lib.placeHold(paidOn(), 'check', { today: '2026-03-02' });
  const monday = lib.expireHolds([held], { today: '2026-03-09', config });
  assert.equal(monday[0].status, 'held');
  const tuesday = lib.expireHolds([held], { today: '2026-03-10', config });
  assert.equal(tuesday[0].status, 'cancelled');
  assert.equal(tuesday[0].history.at(-1).reason, 'hold expired');
});

test('holds: expiry skips holidays and follows the setting', () => {
  const held = lib.placeHold(paidOn(), 'check', { today: '2026-03-30' });
  const config = lib.resolveConfig({ holidays: ['2026-04-03'], holdExpiryDays: 4 });
  assert.equal(lib.expireHolds([held], { today: '2026-04-06', config })[0].status, 'held');
  assert.equal(lib.expireHolds([held], { today: '2026-04-07', config })[0].status, 'cancelled');
  assert.throws(() => lib.resolveConfig({ holdExpiryDays: 0 }), lib.ConfigError);
  assert.equal(lib.resolveConfig().holdExpiryDays, 5);
});

test('holds: expiry keeps the list and gives stock back', () => {
  const inventory = new lib.Inventory({ 'MUG-01': 5 });
  const a = paidOn({ items: [{ sku: 'MUG-01', qty: 2 }] });
  const b = paidOn({ items: [{ sku: 'MUG-01', qty: 1 }] });
  inventory.reserve(a.id, a.items);
  inventory.reserve(b.id, b.items);
  const heldA = lib.placeHold(a, 'check', { today: '2026-03-02' });
  const heldB = lib.placeHold(b, 'check', { today: '2026-03-09' });
  assert.equal(inventory.available('MUG-01'), 2);
  const after = lib.expireHolds([heldA, heldB, a], { today: '2026-03-12', config: lib.resolveConfig(), inventory });
  assert.deepEqual(
    after.map((o) => o.status),
    ['cancelled', 'held', 'paid'],
  );
  assert.deepEqual(after[1], heldB);
  assert.equal(inventory.available('MUG-01'), 4);
});

test('holds: searching by hold', () => {
  const store = new lib.OrderStore();
  store.add(lib.placeHold(paidOn({ id: 'HQ-1' }), 'Suspected fraud', { today: '2026-03-03' }));
  store.add(paidOn({ id: 'HQ-2' }));
  store.add(lib.placeHold(paidOn({ id: 'HQ-3' }), 'address check', { today: '2026-03-03' }));
  assert.deepEqual(
    store.search('status = held').map((o) => o.id),
    ['HQ-1', 'HQ-3'],
  );
  assert.deepEqual(
    store.search('hold ~ fraud').map((o) => o.id),
    ['HQ-1'],
  );
});

test('holds: the CLI lists and expires holds', () => {
  const orders = [
    lib.placeHold(paidOn({ id: 'HC-2' }), 'address check', { today: '2026-03-04' }),
    lib.placeHold(paidOn({ id: 'HC-1' }), 'fraud review', { today: '2026-03-04' }),
    lib.placeHold(paidOn({ id: 'HC-0' }), 'customer asked to wait', { today: '2026-03-02' }),
    paidOn({ id: 'HC-9' }),
  ].map(plain);
  const box = scratch({ 'orders.json': orders });
  try {
    const list = cli(['holds', '--orders', box.path('orders.json'), '--today', '2026-03-09']);
    assert.equal(list.code, 0, list.err);
    assert.deepEqual(list.out.trim().split(/\r?\n/), [
      'HC-0\t2026-03-02\t5\tcustomer asked to wait',
      'HC-1\t2026-03-04\t3\tfraud review',
      'HC-2\t2026-03-04\t3\taddress check',
    ]);
    const expired = cli(['holds', '--orders', box.path('orders.json'), '--today', '2026-03-10', '--expire']);
    assert.equal(expired.code, 0, expired.err);
    assert.deepEqual(expired.out.trim().split(/\r?\n/), ['expired\tHC-0', 'HC-1\t2026-03-04\t4\tfraud review', 'HC-2\t2026-03-04\t4\taddress check']);
  } finally {
    box.cleanup();
  }
});
