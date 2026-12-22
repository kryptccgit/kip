import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Inventory, InventoryError, reserveBatch, shipOrder, cancelOrder, replay } from '../src/index.js';
import { context, order } from './helpers.js';

test('reserving holds stock without removing it', () => {
  const inventory = new Inventory({ 'MUG-01': 5, 'TEA-01': 3 });
  inventory.reserve('A', [
    { sku: 'MUG-01', qty: 2 },
    { sku: 'mug-01', qty: 1 },
  ]);
  assert.equal(inventory.onHand('MUG-01'), 5);
  assert.equal(inventory.reserved('MUG-01'), 3);
  assert.equal(inventory.available('MUG-01'), 2);
  assert.deepEqual(inventory.reservation('A'), { 'MUG-01': 3 });
});

test('reports what is short', () => {
  const inventory = new Inventory({ 'MUG-01': 1 });
  assert.throws(
    () => inventory.reserve('A', [{ sku: 'MUG-01', qty: 4 }]),
    (error) => error instanceof InventoryError && error.short[0].available === 1,
  );
});

test('commit takes the goods out, release gives them back', () => {
  const inventory = new Inventory({ 'MUG-01': 5 });
  inventory.reserve('A', [{ sku: 'MUG-01', qty: 2 }]);
  inventory.reserve('B', [{ sku: 'MUG-01', qty: 1 }]);
  inventory.commit('A');
  assert.equal(inventory.onHand('MUG-01'), 3);
  assert.equal(inventory.available('MUG-01'), 2);
  assert.equal(inventory.release('B'), true);
  assert.equal(inventory.available('MUG-01'), 3);
  assert.throws(() => inventory.commit('B'), InventoryError);
});

test('restock adds to what is on hand', () => {
  const inventory = new Inventory({});
  inventory.restock('tsh-01', 4);
  assert.deepEqual(inventory.snapshot(), { 'TSH-01': { onHand: 4, available: 4 } });
});

test('reserveBatch reserves pending orders in order', async () => {
  const inventory = new Inventory({ 'KET-01': 3 });
  const orders = [order({ items: [{ sku: 'KET-01', qty: 2 }] }), order({ items: [{ sku: 'KET-01', qty: 2 }] }), order({ items: [{ sku: 'KET-01', qty: 1 }] })];
  const { reserved, failed } = await reserveBatch(orders, { inventory, catalog: context().catalog, today: '2026-03-02' });
  assert.deepEqual(
    reserved.map((o) => o.id),
    [orders[0].id, orders[2].id],
  );
  assert.equal(failed.length, 1);
  assert.equal(failed[0].id, orders[1].id);
  assert.equal(reserved[0].status, 'reserved');
});

test('shipping commits the stock and cancelling releases it', () => {
  const inventory = new Inventory({ 'MUG-01': 4 });
  const ready = replay(order({ items: [{ sku: 'MUG-01', qty: 2 }] }), [
    ['reserve', '2026-03-02'],
    ['pay', '2026-03-02'],
    ['pack', '2026-03-03'],
  ]);
  inventory.reserve(ready.id, ready.items);
  const shipped = shipOrder(ready, { inventory, today: '2026-03-04' });
  assert.equal(shipped.status, 'shipped');
  assert.equal(inventory.onHand('MUG-01'), 2);

  const other = replay(order({ items: [{ sku: 'MUG-01', qty: 1 }] }), [['reserve', '2026-03-02']]);
  inventory.reserve(other.id, other.items);
  cancelOrder(other, { inventory, today: '2026-03-03' });
  assert.equal(inventory.available('MUG-01'), 2);
});
