import { test } from 'node:test';
import assert from 'node:assert/strict';
import { lib, ctx, order, cli, scratch, plain } from './_lib.mjs';

test('parcels: bracket limits are inclusive', () => {
  assert.equal(lib.rateFor('domestic', 500), 599);
  assert.equal(lib.rateFor('domestic', 501), 899);
  assert.equal(lib.rateFor('canada', 2000), 1899);
  assert.equal(lib.rateFor('canada', 2001), 2899);
  assert.equal(lib.rateFor('europe', 5000), 3499);
  assert.equal(lib.rateFor('pacific', 10000), 5999);
  assert.equal(lib.rateFor('pacific', 10001), 5999 + 700);
});

test('parcels: a parcel may be filled to exactly the limit', () => {
  const parcels = lib.packParcels(
    [
      { sku: 'A', qty: 2, weightGrams: 2500 },
      { sku: 'B', qty: 3, weightGrams: 2000 },
      { sku: 'C', qty: 1, weightGrams: 1000 },
    ],
    10000,
  );
  assert.deepEqual(
    parcels.map((p) => p.grams),
    [10000, 2000],
  );
  assert.equal(lib.packParcels([{ sku: 'X', qty: 4, weightGrams: 250 }], 1000).length, 1);
  assert.equal(lib.packParcels([{ sku: 'Y', qty: 1, weightGrams: 1000 }], 1000).length, 1);
});

test('parcels: the heavy order from the complaint', async () => {
  const heavy = order({
    region: 'CA-ON',
    items: [
      { sku: 'BAG-25', qty: 2 },
      { sku: 'CAST-01', qty: 3 },
      { sku: 'COF-01', qty: 1 },
    ],
  });
  const priced = await lib.priceOrder(heavy, ctx());
  assert.deepEqual(
    priced.parcels.map((p) => [p.grams, p.cents]),
    [
      [10000, 3999],
      [2000, 1899],
    ],
  );
  assert.equal(priced.shippingCents, 5898);
});

test('parcels: other boundary orders', async () => {
  const twoKilos = await lib.priceOrder(order({ region: 'US-OR', items: [{ sku: 'CAST-01', qty: 1 }] }), ctx());
  assert.equal(twoKilos.shippingCents, 899);
  const halfKilo = await lib.priceOrder(order({ region: 'GB', items: [{ sku: 'TEA-01', qty: 2 }, { sku: 'TSH-01', qty: 1 }, { sku: 'GFT-25', qty: 2 }] }), ctx());
  assert.equal(halfKilo.parcels[0].grams, 500);
  assert.equal(halfKilo.shippingCents, 1499);
  const exact = await lib.priceOrder(order({ region: 'AU', items: [{ sku: 'BAG-25', qty: 4 }] }), ctx());
  assert.deepEqual(
    exact.parcels.map((p) => [p.grams, p.cents]),
    [[10000, 5999]],
  );
});

test('parcels: the CLI quote', () => {
  const box = scratch({
    'order.json': plain(order({ region: 'US-TX', express: true, items: [{ sku: 'GRN-01', qty: 4 }] })),
  });
  try {
    const result = cli(['quote', box.path('order.json')]);
    assert.equal(result.code, 0, result.err);
    assert.match(result.out, /^shipping\s+\$28\.49 \(1 parcel, express\)$/m);
  } finally {
    box.cleanup();
  }
});
