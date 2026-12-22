import { test } from 'node:test';
import assert from 'node:assert/strict';
import { priceOrder, resolveConfig } from '../src/index.js';
import { context, order } from './helpers.js';

test('prices a plain order', async () => {
  const priced = await priceOrder(order({ items: [{ sku: 'MUG-01', qty: 2 }, { sku: 'FLT-01', qty: 1 }] }), context());
  assert.equal(priced.subtotalCents, 3399);
  assert.equal(priced.discountCents, 0);
  assert.equal(priced.shippingCents, 899);
  assert.equal(priced.taxCents, 210 + 36);
  assert.equal(priced.totalCents, 3399 + 899 + 246);
  assert.equal(priced.zone, 'domestic');
});

test('food is not taxed in California', async () => {
  const priced = await priceOrder(order({ items: [{ sku: 'TEA-02', qty: 3 }] }), context());
  assert.equal(priced.taxCents, 0);
  assert.equal(priced.lines[0].netCents, 3897);
});

test('a percent coupon lowers the lines and the tax', async () => {
  const priced = await priceOrder(order({ items: [{ sku: 'HOD-01', qty: 2 }], coupons: ['welcome10'] }), context());
  assert.equal(priced.discountCents, 1000);
  assert.deepEqual(priced.coupons.accepted, ['WELCOME10']);
  assert.equal(priced.lines[0].netCents, 8998);
  assert.equal(priced.taxCents, 652);
});

test('rejected coupons are reported, not applied', async () => {
  const priced = await priceOrder(order({ items: [{ sku: 'FLT-01', qty: 2 }], coupons: ['FIVEOFF', 'WINTER5'] }), context());
  assert.equal(priced.discountCents, 0);
  assert.deepEqual(priced.coupons.rejected, [
    { code: 'FIVEOFF', reason: 'minimum not met' },
    { code: 'WINTER5', reason: 'expired' },
  ]);
});

test('free shipping over the threshold in free zones only', async () => {
  const big = { items: [{ sku: 'KET-01', qty: 2 }] };
  assert.equal((await priceOrder(order(big), context())).shippingCents, 0);
  const toCanada = order({ region: 'CA-ON', items: [...big.items, { sku: 'FLT-01', qty: 1 }] });
  assert.equal((await priceOrder(toCanada, context())).shippingCents, 2899);
  assert.equal((await priceOrder(order({ ...big, express: true }), context())).shippingCents, 1949);
});

test('shipping is taxed in regions that tax it', async () => {
  const priced = await priceOrder(order({ region: 'DE', items: [{ sku: 'BK-01', qty: 1 }] }), context());
  assert.equal(priced.shippingCents, 2299);
  assert.equal(priced.taxCents, 428 + 437);
});

test('the free-shipping threshold comes from the config', async () => {
  const config = resolveConfig({ cacheSize: 10 });
  const priced = await priceOrder(order({ items: [{ sku: 'GRN-01', qty: 1 }, { sku: 'TEA-01', qty: 1 }] }), context({ config }));
  assert.equal(priced.subtotalCents, 9898);
  assert.equal(priced.shippingCents, 1299);
});

test('unknown skus are refused', async () => {
  await assert.rejects(() => priceOrder(order({ items: [{ sku: 'NOPE-1', qty: 1 }] }), context()), /unknown sku/);
});
