import { test } from 'node:test';
import assert from 'node:assert/strict';
import { lib, ctx, order } from './_lib.mjs';

const part = (netCents, category, taxable = true) => ({ netCents, category, taxable });

test('tax: exempt categories differ by region', () => {
  const parts = [part(1000, 'food'), part(1000, 'books'), part(1000, 'clothing'), part(1000, 'giftcard', false)];
  assert.deepEqual(lib.computeTax({ parts }, lib.getRegion('US-NY')).lines, [0, 0, 40, 0]);
  assert.deepEqual(lib.computeTax({ parts }, lib.getRegion('US-TX')).lines, [0, 63, 63, 0]);
  assert.deepEqual(lib.computeTax({ parts }, lib.getRegion('DE')).lines, [190, 190, 190, 0]);
  assert.deepEqual(lib.computeTax({ parts }, lib.getRegion('US-OR')).lines, [0, 0, 0, 0]);
});

test('tax: an order mixing taxed and exempt lines', async () => {
  const priced = await lib.priceOrder(
    order({ region: 'CA-ON', items: [{ sku: 'BK-01', qty: 1 }, { sku: 'TEA-01', qty: 1 }, { sku: 'TSH-01', qty: 1 }] }),
    ctx(),
  );
  assert.deepEqual(
    priced.lines.map((line) => line.taxCents),
    [0, 0, 260],
  );
  assert.equal(priced.taxCents, 260 + 247);
});
