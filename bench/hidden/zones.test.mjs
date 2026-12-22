import { test } from 'node:test';
import assert from 'node:assert/strict';
import { lib, ctx, paid } from './_lib.mjs';

test('zones: the same parcel costs what its own zone charges', () => {
  assert.equal(lib.quoteParcel('domestic', 777), 899);
  assert.equal(lib.quoteParcel('canada', 777), 1899);
  assert.equal(lib.quoteParcel('europe', 777), 2299);
  assert.equal(lib.quoteParcel('pacific', 777, { express: true }), 4199);
  assert.equal(lib.quoteParcel('domestic', 777, { express: true }), 1349);
});

test('zones: a batch going to several zones', async () => {
  const items = [{ sku: 'MUG-01', qty: 1 }];
  const orders = [
    paid({ region: 'US-TX', items }),
    paid({ region: 'CA-ON', items }),
    paid({ region: 'DE', items }),
    paid({ region: 'US-CA', items }),
    paid({ region: 'AU', items }),
  ];
  const report = await lib.monthlyReport(orders, ctx());
  assert.deepEqual(report.months[0].byZone, {
    domestic: { orders: 2, shippingCents: 599 * 2 },
    canada: { orders: 1, shippingCents: 1299 },
    europe: { orders: 1, shippingCents: 1499 },
    pacific: { orders: 1, shippingCents: 1799 },
  });
  assert.equal(report.totals.shippingCents, 599 * 2 + 1299 + 1499 + 1799);
});

test('zones: quoting the same order to two places', async () => {
  const items = [{ sku: 'BK-02', qty: 3 }];
  const toFrance = await lib.priceOrder(paid({ region: 'FR', items }), ctx());
  const toTexas = await lib.priceOrder(paid({ region: 'US-TX', items }), ctx());
  const toFranceAgain = await lib.priceOrder(paid({ region: 'FR', items }), ctx());
  assert.equal(toFrance.shippingCents, 2299);
  assert.equal(toTexas.shippingCents, 899);
  assert.equal(toFranceAgain.shippingCents, 2299);
});
