import { test } from 'node:test';
import assert from 'node:assert/strict';
import { lib, ctx, order, paid, cli, scratch, plain } from './_lib.mjs';

const isPromise = (value) => value !== null && typeof value === 'object' && typeof value.then === 'function';

test('async: catalog lookups return promises', async () => {
  const { catalog } = ctx();
  const got = catalog.get('MUG-01');
  assert.ok(isPromise(got), 'get');
  assert.equal((await got).priceCents, 1450);
  const has = catalog.has('MUG-01');
  assert.ok(isPromise(has), 'has');
  assert.equal(await has, true);
  const missing = catalog.get('NOPE-1');
  assert.ok(isPromise(missing));
  await assert.rejects(missing, lib.NotFoundError);
});

test('async: pricing and what builds on it return promises', async () => {
  const c = ctx();
  const o = order({ items: [{ sku: 'KET-01', qty: 1 }], coupons: ['WELCOME10'] });
  const priced = lib.priceOrder(o, c);
  assert.ok(isPromise(priced), 'priceOrder');
  assert.equal((await priced).totalCents, 5399 + 391 + 899);

  const sold = paid({ items: [{ sku: 'TSH-01', qty: 1 }] });
  const report = lib.monthlyReport([sold], c);
  assert.ok(isPromise(report), 'monthlyReport');
  assert.equal((await report).totals.orders, 1);

  const imported = lib.importOrders('order_id,customer,region,sku,qty,placed_on\nZ-1,Ann,US-CA,MUG-01,2,2026-03-02\n', c);
  assert.ok(isPromise(imported), 'importOrders');
  assert.equal((await imported).orders[0].items[0].qty, 2);

  const exported = lib.exportOrders([o], c);
  assert.ok(isPromise(exported), 'exportOrders');
  assert.match(await exported, /^id,customer/);

  const refund = lib.priceReturn(o, o.items, c);
  assert.ok(isPromise(refund), 'priceReturn');
  assert.equal((await refund).taxCents, -391);

  const batch = lib.reserveBatch([order()], { inventory: new lib.Inventory({ 'MUG-01': 1 }), catalog: c.catalog, today: '2026-03-02' });
  assert.ok(isPromise(batch), 'reserveBatch');
  assert.equal((await batch).reserved.length, 1);
});

test('async: errors arrive as rejections', async () => {
  const c = ctx();
  const bad = lib.priceOrder(order({ items: [{ sku: 'NOPE-2', qty: 1 }] }), c);
  assert.ok(isPromise(bad));
  await assert.rejects(bad, /unknown sku/);
});

test('async: a catalog whose lookups are slow still works', async () => {
  const c = ctx();
  const real = c.catalog;
  // Every method answers a turn of the event loop later, the way a remote
  // catalog would.
  const slow = new Proxy(real, {
    get(target, prop) {
      const value = Reflect.get(target, prop, target);
      if (typeof value !== 'function') return value;
      return async (...args) => {
        await new Promise((resolve) => setImmediate(resolve));
        return value.apply(target, args);
      };
    },
  });
  const priced = await lib.priceOrder(order({ region: 'DE', items: [{ sku: 'BK-01', qty: 2 }, { sku: 'TEA-02', qty: 1 }] }), { ...c, catalog: slow });
  assert.equal(priced.subtotalCents, 5799);
  assert.equal(priced.lines.length, 2);
});

test('async: the CLI still works', () => {
  const box = scratch({ 'orders.json': [plain(paid({ id: 'AS-1', items: [{ sku: 'HOD-01', qty: 1 }] }))] });
  try {
    const report = cli(['report', '--orders', box.path('orders.json')]);
    assert.equal(report.code, 0, report.err);
    assert.match(report.out, /^2026-03\s+1\s+0\s+\$49\.99/m);
    const search = cli(['search', 'total > 50', '--orders', box.path('orders.json')]);
    assert.equal(search.code, 0, search.err);
    assert.match(search.out, /^AS-1\s/m);
  } finally {
    box.cleanup();
  }
});
