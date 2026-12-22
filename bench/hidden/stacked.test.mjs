import { test } from 'node:test';
import assert from 'node:assert/strict';
import { lib, ctx, order } from './_lib.mjs';

test('stacked: percentages compound on what is left', () => {
  const lines = [{ sku: 'A', qty: 1, unitCents: 10000, category: 'x' }];
  const result = lib.applyDiscounts(lines, [
    { code: 'TEN', rule: { type: 'percent', bp: 1000 } },
    { code: 'FIFTEEN', rule: { type: 'percent', bp: 1500 } },
  ]);
  assert.deepEqual(result.applied, [
    { code: 'TEN', cents: 1000 },
    { code: 'FIFTEEN', cents: 1350 },
  ]);
  const afterFree = lib.applyDiscounts([{ sku: 'MUG-01', qty: 3, unitCents: 1000, category: 'x' }], [
    { code: 'P', rule: { type: 'percent', bp: 1000 } },
    { code: 'B', rule: { type: 'bogo', sku: 'MUG-01', buy: 2, get: 1 } },
  ]);
  assert.deepEqual(afterFree.applied, [
    { code: 'P', cents: 200 },
    { code: 'B', cents: 1000 },
  ]);
});

test('stacked: leftover cents go to the largest fractions', () => {
  assert.deepEqual(lib.allocate(10, [1, 2]), [3, 7]);
  assert.deepEqual(lib.allocate(7, [2, 3, 5]), [1, 2, 4]);
  assert.deepEqual(lib.allocate(-10, [1, 2]), [-3, -7]);
  assert.deepEqual(lib.allocate(100, [1, 1, 1]), [34, 33, 33]);
  assert.deepEqual(lib.allocate(1, [5, 1, 4]), [1, 0, 0]);
});

test('stacked: the order from the complaint', async () => {
  const priced = await lib.priceOrder(
    order({
      region: 'DE',
      placedOn: '2026-04-14',
      items: [
        { sku: 'SCL-01', qty: 3 },
        { sku: 'MUG-01', qty: 1 },
        { sku: 'TSH-01', qty: 2 },
        { sku: 'BK-02', qty: 1 },
      ],
      coupons: ['WELCOME10', 'SPRING15'],
    }),
    ctx(),
  );
  assert.equal(priced.discountCents, 3835);
  assert.deepEqual(
    priced.lines.map((line) => line.netCents),
    [6883, 1109, 3058, 1435],
  );
  assert.equal(priced.taxCents, 3038);
  assert.equal(priced.totalCents, 19022);
});

test('stacked: more orders with two percentages', async () => {
  const cases = [
    ['US-NY', [['TSH-01', 3], ['HOD-01', 3], ['TEA-01', 2], ['SCL-01', 3]], 25236],
    ['CA-ON', [['BK-02', 3], ['FLT-01', 1], ['TSH-01', 3], ['SCL-01', 2]], 18379],
    ['DE', [['KET-01', 2], ['BK-01', 3], ['TEA-02', 1], ['BK-02', 1]], 25906],
    ['DE', [['BK-01', 2], ['TEA-02', 2], ['HOD-01', 1]], 15177],
    ['DE', [['KET-01', 2], ['HOD-01', 2], ['TSH-01', 3]], 31433],
  ];
  for (const [region, items, total] of cases) {
    const priced = await lib.priceOrder(
      order({ region, placedOn: '2026-04-14', items: items.map(([sku, qty]) => ({ sku, qty })), coupons: ['WELCOME10', 'SPRING15'] }),
      ctx(),
    );
    assert.equal(priced.totalCents, total, `${region} ${JSON.stringify(items)}`);
  }
});
