import { test } from 'node:test';
import assert from 'node:assert/strict';
import { monthlyReport, renderReport, Catalog, transition } from '../src/index.js';
import { context, order, paidOrder } from './helpers.js';

test('counts paid orders in the month they were placed', async () => {
  const orders = [
    paidOrder({ placedOn: '2026-01-30', items: [{ sku: 'MUG-01', qty: 1 }] }),
    paidOrder({ placedOn: '2026-02-02', items: [{ sku: 'MUG-02', qty: 1 }] }),
    paidOrder({ placedOn: '2026-02-27', items: [{ sku: 'TEA-01', qty: 2 }] }),
  ];
  const report = await monthlyReport(orders, context());
  assert.deepEqual(
    report.months.map((m) => [m.month, m.orders]),
    [
      ['2026-01', 1],
      ['2026-02', 2],
    ],
  );
  assert.equal(report.months[1].subtotalCents, 2400 + 1798);
  assert.equal(report.totals.orders, 3);
});

test('unpaid and cancelled orders do not count', async () => {
  const cancelled = transition(paidOrder(), 'cancel', { today: '2026-03-03' });
  const report = await monthlyReport([cancelled, order()], context());
  assert.deepEqual(report.months, []);
  assert.equal(report.totals.totalCents, 0);
});

test('shipping is broken down by zone', async () => {
  const orders = [
    paidOrder({ region: 'US-TX', items: [{ sku: 'SCL-01', qty: 1 }] }),
    paidOrder({ region: 'FR', items: [{ sku: 'BK-02', qty: 1 }] }),
    paidOrder({ region: 'US-WA', items: [{ sku: 'MUG-02', qty: 1 }] }),
  ];
  const report = await monthlyReport(orders, context());
  assert.deepEqual(report.months[0].byZone, {
    domestic: { orders: 2, shippingCents: 899 + 599 },
    europe: { orders: 1, shippingCents: 1499 },
  });
});

test('a return counts in the month it came back', async () => {
  const catalog = new Catalog([{ sku: 'W-1', name: 'Widget', priceCents: 1000, weightGrams: 300, category: 'tools' }]);
  const sold = paidOrder({ placedOn: '2026-03-20', items: [{ sku: 'W-1', qty: 1 }] }, [
    ['pack', '2026-03-21'],
    ['ship', '2026-03-22'],
    ['deliver', '2026-03-25'],
    ['return', '2026-04-02'],
  ]);
  const report = await monthlyReport([sold], { catalog });
  const [march, april] = report.months;
  assert.equal(march.taxCents, 73);
  assert.equal(march.totalCents, 1000 + 599 + 73);
  assert.equal(april.returns, 1);
  assert.equal(april.refundCents, -1000);
  assert.equal(april.taxCents, -73);
  assert.equal(april.totalCents, -1073);
  assert.equal(report.totals.taxCents, 0);
});

test('renders a table with a total row', async () => {
  const report = await monthlyReport([paidOrder({ items: [{ sku: 'HOD-01', qty: 1 }] })], context());
  const text = renderReport(report);
  assert.match(text, /^month\s+orders/m);
  assert.match(text, /^2026-03\s+1\s+0\s+\$49\.99/m);
  assert.match(text, /^total\s+1/m);
});
