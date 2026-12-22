import { test } from 'node:test';
import assert from 'node:assert/strict';
import { lib, ctx, paid, order } from './_lib.mjs';

test('refunds: halves round away from zero both ways', () => {
  assert.equal(lib.roundCents(72.5), 73);
  assert.equal(lib.roundCents(-72.5), -73);
  assert.equal(lib.roundCents(-0.5), -1);
  assert.equal(lib.roundCents(-2.4999), -2);
  assert.equal(lib.percentOf(-1000, 725), -73);
  assert.equal(lib.percentOf(-1000, 725), -lib.percentOf(1000, 725));
  assert.equal(lib.percentOf(-3550, 1900), -675);
});

test('refunds: a full return gives back exactly what was charged', async () => {
  const sold = order({ items: [{ sku: 'W-1000', qty: 3 }, { sku: 'TSH-01', qty: 1 }] });
  const priced = await lib.priceOrder(sold, ctx());
  const refund = await lib.priceReturn(sold, sold.items, ctx());
  assert.equal(refund.netCents, -(priced.subtotalCents - priced.discountCents));
  assert.equal(refund.taxCents, -priced.taxCents);
});

test('refunds: a partial return', async () => {
  const sold = order({ items: [{ sku: 'W-1000', qty: 3 }, { sku: 'MUG-02', qty: 2 }] });
  const refund = await lib.priceReturn(sold, [{ sku: 'W-1000', qty: 1 }], ctx());
  assert.deepEqual(refund.lines, [{ sku: 'W-1000', qty: 1, netCents: -1000, taxCents: -73 }]);
  assert.equal(refund.totalCents, -1073);
});

test('refunds: a partial return of a discounted line', async () => {
  const sold = order({ region: 'DE', items: [{ sku: 'W-1000', qty: 4 }], coupons: ['WELCOME10'] });
  const refund = await lib.priceReturn(sold, [{ sku: 'W-1000', qty: 1 }], ctx());
  assert.equal(refund.netCents, -900);
  assert.equal(refund.taxCents, -171);
  const odd = order({ region: 'US-CA', items: [{ sku: 'W-1000', qty: 2 }, { sku: 'TSH-01', qty: 1 }] });
  const back = await lib.priceReturn(odd, [{ sku: 'W-1000', qty: 2 }], ctx());
  assert.equal(back.taxCents, -145);
});

test('refunds: the monthly report nets a return in its own month', async () => {
  const sold = paid({ placedOn: '2026-05-28', items: [{ sku: 'W-1000', qty: 1 }, { sku: 'TEA-01', qty: 1 }] }, [
    ['pack', '2026-05-29'],
    ['ship', '2026-05-29'],
    ['deliver', '2026-06-01'],
    ['return', '2026-06-03'],
  ]);
  const report = await lib.monthlyReport([sold], ctx());
  const [may, june] = report.months;
  assert.equal(may.taxCents, 73);
  assert.equal(june.taxCents, -73);
  assert.equal(june.refundCents, -1899);
  assert.equal(report.totals.taxCents, 0);
});
