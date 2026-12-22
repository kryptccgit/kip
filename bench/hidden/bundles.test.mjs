import { test } from 'node:test';
import assert from 'node:assert/strict';
import { lib, ctx, order, PRODUCTS, SIMPLE_PRODUCTS, cli, scratch, plain } from './_lib.mjs';

const bundled = () => ctx({ bundles: true });

test('bundles: the catalog knows their weight and parts', async () => {
  const { catalog } = bundled();
  assert.equal(await catalog.weightOf('KIT-TEA'), 350 + 2 * 120);
  assert.equal(await catalog.weightOf('kit-brew'), 1500 + 2500 + 1000);
  const units = await catalog.expand('KIT-TEA', 3);
  assert.deepEqual(
    units.map((u) => [u.sku, u.qty]),
    [
      ['MUG-01', 3],
      ['TEA-01', 6],
    ],
  );
  assert.equal(units[0].product.name, 'Ceramic mug');
  assert.deepEqual(
    (await catalog.expand('MUG-02', 2)).map((u) => [u.sku, u.qty]),
    [['MUG-02', 2]],
  );
});

test('bundles: bad bundles are refused', () => {
  const base = SIMPLE_PRODUCTS;
  const bad = [
    { sku: 'B-1', name: 'Empty', priceCents: 100, category: 'bundle', components: [] },
    { sku: 'B-2', name: 'Ghost', priceCents: 100, category: 'bundle', components: [{ sku: 'NOPE', qty: 1 }] },
    { sku: 'B-3', name: 'Nested', priceCents: 100, category: 'bundle', components: [{ sku: 'KIT-TEA', qty: 1 }] },
    { sku: 'B-4', name: 'Zero', priceCents: 100, category: 'bundle', components: [{ sku: 'MUG-01', qty: 0 }] },
  ];
  for (const product of bad) {
    const extra = product.sku === 'B-3' ? [PRODUCTS.find((p) => p.sku === 'KIT-TEA')] : [];
    assert.throws(() => new lib.Catalog([...base, ...extra, product]), lib.ValidationError, product.sku);
  }
});

test('bundles: one line at the bundle price, tax split over the parts', async () => {
  const priced = await lib.priceOrder(order({ items: [{ sku: 'KIT-TEA', qty: 1 }] }), bundled());
  assert.equal(priced.lines.length, 1);
  assert.equal(priced.subtotalCents, 2999);
  assert.equal(priced.lines[0].taxCents, 97);
  assert.equal(priced.taxCents, 97);
  assert.equal(priced.shippingCents, 899);
});

test('bundles: tax split after a discount and in another region', async () => {
  const priced = await lib.priceOrder(order({ region: 'GB', items: [{ sku: 'KIT-BREW', qty: 2 }], coupons: ['WELCOME10'] }), bundled());
  assert.equal(priced.discountCents, 3200);
  assert.equal(priced.lines[0].taxCents, 4937);
  const texas = await lib.priceOrder(order({ region: 'US-TX', items: [{ sku: 'KIT-BREW', qty: 1 }] }), bundled());
  assert.equal(texas.lines[0].taxCents, 857);
});

test('bundles: category coupons skip bundles', async () => {
  const priced = await lib.priceOrder(order({ items: [{ sku: 'KIT-TEA', qty: 1 }, { sku: 'TEA-02', qty: 1 }], coupons: ['TEATIME'] }), bundled());
  assert.equal(priced.lines[0].discountCents, 0);
  assert.equal(priced.lines[1].discountCents, 260);
});

test('bundles: packed as their parts', async () => {
  const priced = await lib.priceOrder(order({ region: 'CA-ON', items: [{ sku: 'KIT-BREW', qty: 2 }] }), bundled());
  assert.deepEqual(
    priced.parcels.map((p) => p.grams),
    [10000],
  );
  const items = priced.parcels[0].items.map((i) => [i.sku, i.qty]).sort();
  assert.deepEqual(items, [
    ['COF-01', 2],
    ['GRN-01', 2],
    ['KET-01', 2],
  ]);
});

test('bundles: stock is reserved by component', async () => {
  const { catalog } = bundled();
  const inventory = new lib.Inventory({ 'MUG-01': 2, 'TEA-01': 3 });
  const first = order({ items: [{ sku: 'KIT-TEA', qty: 1 }, { sku: 'MUG-01', qty: 1 }] });
  assert.deepEqual(
    (await lib.stockNeeded(first, catalog)).reduce((acc, { sku, qty }) => ({ ...acc, [sku]: (acc[sku] ?? 0) + qty }), {}),
    { 'MUG-01': 2, 'TEA-01': 2 },
  );
  const second = order({ items: [{ sku: 'KIT-TEA', qty: 1 }] });
  const { reserved, failed } = await lib.reserveBatch([first, second], { inventory, catalog, today: '2026-03-02' });
  assert.equal(reserved.length, 1);
  assert.equal(failed[0].id, second.id);
  assert.equal(inventory.available('MUG-01'), 0);
  assert.equal(inventory.available('TEA-01'), 1);
});

test('bundles: a returned bundle refunds its tax by part', async () => {
  const sold = order({ items: [{ sku: 'KIT-TEA', qty: 2 }] });
  const refund = await lib.priceReturn(sold, [{ sku: 'KIT-TEA', qty: 1 }], bundled());
  assert.equal(refund.netCents, -2999);
  assert.equal(refund.taxCents, -97);
});

test('bundles: the CLI quotes them', () => {
  const box = scratch({ 'order.json': plain(order({ region: 'US-OR', items: [{ sku: 'KIT-TEA', qty: 2 }] })) });
  try {
    const result = cli(['quote', box.path('order.json')], { bundles: true });
    assert.equal(result.code, 0, result.err);
    assert.match(result.out, /^KIT-TEA\s+2\s/m);
    assert.match(result.out, /^shipping\s+\$8\.99 \(1 parcel\)$/m);
  } finally {
    box.cleanup();
  }
});
