import { test } from 'node:test';
import assert from 'node:assert/strict';
import { lib, ctx, order } from './_lib.mjs';

test('inventory: a failed reservation holds nothing', () => {
  const inventory = new lib.Inventory({ 'MUG-01': 5, 'GRN-01': 1, 'TEA-01': 9 });
  assert.throws(
    () =>
      inventory.reserve('A', [
        { sku: 'MUG-01', qty: 3 },
        { sku: 'TEA-01', qty: 4 },
        { sku: 'GRN-01', qty: 2 },
      ]),
    lib.InventoryError,
  );
  assert.equal(inventory.available('MUG-01'), 5);
  assert.equal(inventory.available('TEA-01'), 9);
  assert.equal(inventory.hasReservation('A'), false);
  assert.equal(inventory.reservation('A'), null);
});

test('inventory: an order can be reserved again after a failure', () => {
  const inventory = new lib.Inventory({ 'MUG-01': 5, 'GRN-01': 1 });
  const items = [
    { sku: 'MUG-01', qty: 2 },
    { sku: 'GRN-01', qty: 2 },
  ];
  assert.throws(() => inventory.reserve('A', items), lib.InventoryError);
  inventory.restock('GRN-01', 1);
  assert.deepEqual(inventory.reserve('A', items), { 'MUG-01': 2, 'GRN-01': 2 });
  assert.equal(inventory.available('MUG-01'), 3);
});

test('inventory: a batch with one short order', async () => {
  const inventory = new lib.Inventory({ 'MUG-01': 6, 'KET-01': 1 });
  const orders = [
    order({ items: [{ sku: 'MUG-01', qty: 2 }] }),
    order({ items: [{ sku: 'MUG-01', qty: 3 }, { sku: 'KET-01', qty: 2 }] }),
    order({ items: [{ sku: 'MUG-01', qty: 4 }] }),
  ];
  const { reserved, failed } = await lib.reserveBatch(orders, { inventory, catalog: ctx().catalog, today: '2026-03-02' });
  assert.deepEqual(
    reserved.map((o) => o.id),
    [orders[0].id, orders[2].id],
  );
  assert.deepEqual(
    failed.map((f) => f.id),
    [orders[1].id],
  );
  assert.equal(inventory.available('MUG-01'), 0);
  assert.equal(inventory.available('KET-01'), 1);
});
