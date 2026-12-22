import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rateFor, packParcels, quoteShipping, estimateDelivery, zoneFor } from '../src/index.js';

test('rates by weight bracket', () => {
  assert.equal(rateFor('domestic', 120), 599);
  assert.equal(rateFor('domestic', 1350), 899);
  assert.equal(rateFor('canada', 4200), 2899);
  assert.equal(rateFor('europe', 9100), 4999);
});

test('parcels over the last bracket pay per started kilogram', () => {
  assert.equal(rateFor('domestic', 10001), 1899 + 250);
  assert.equal(rateFor('pacific', 12500), 5999 + 3 * 700);
});

test('regions map to zones', () => {
  assert.equal(zoneFor('US-OR'), 'domestic');
  assert.equal(zoneFor('CA-QC'), 'canada');
  assert.equal(zoneFor('fr'), 'europe');
});

test('packs heaviest first into the first parcel with room', () => {
  const parcels = packParcels(
    [
      { sku: 'A', qty: 3, weightGrams: 3000 },
      { sku: 'B', qty: 2, weightGrams: 1500 },
      { sku: 'C', qty: 1, weightGrams: 700 },
    ],
    8000,
  );
  assert.deepEqual(parcels, [
    { grams: 7500, items: [{ sku: 'A', qty: 2 }, { sku: 'B', qty: 1 }] },
    { grams: 5200, items: [{ sku: 'A', qty: 1 }, { sku: 'B', qty: 1 }, { sku: 'C', qty: 1 }] },
  ]);
});

test('a unit heavier than a parcel travels alone', () => {
  const parcels = packParcels(
    [
      { sku: 'BIG', qty: 1, weightGrams: 12000 },
      { sku: 'S', qty: 2, weightGrams: 100 },
    ],
    10000,
  );
  assert.deepEqual(
    parcels.map((p) => p.grams),
    [12000, 200],
  );
});

test('quoteShipping prices every parcel, express on top', () => {
  const items = [{ sku: 'KET-01', qty: 1, weightGrams: 1500 }];
  assert.equal(quoteShipping(items, 'domestic').cents, 899);
  assert.equal(quoteShipping(items, 'domestic', { express: true }).cents, 1349);
  const heavy = quoteShipping([{ sku: 'G', qty: 5, weightGrams: 2600 }], 'europe');
  assert.deepEqual(
    heavy.parcels.map((p) => p.cents),
    [4999, 4999],
  );
});

test('delivery estimates count business days from the next working day', () => {
  assert.equal(estimateDelivery('2026-03-06', 'domestic'), '2026-03-11');
  assert.equal(estimateDelivery('2026-03-07', 'domestic', { express: true }), '2026-03-10');
  assert.equal(estimateDelivery('2026-03-31', 'canada', { holidays: ['2026-04-03'] }), '2026-04-09');
});
