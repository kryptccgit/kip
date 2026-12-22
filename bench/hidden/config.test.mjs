import { test } from 'node:test';
import assert from 'node:assert/strict';
import { lib, ctx, order, cli, scratch, plain } from './_lib.mjs';

test('config: a nested setting overrides only itself', () => {
  const config = lib.resolveConfig({ shipping: { expressMultiplierBp: 20000 }, queue: { backoffMs: 50 } });
  assert.equal(config.shipping.expressMultiplierBp, 20000);
  assert.equal(config.shipping.freeOverCents, 10000);
  assert.deepEqual([...config.shipping.freeZones], ['domestic']);
  assert.equal(config.shipping.maxParcelGrams, 10000);
  assert.equal(config.queue.backoffMs, 50);
  assert.equal(config.queue.maxAttempts, 3);
});

test('config: nested values are validated after merging', () => {
  assert.throws(() => lib.resolveConfig({ shipping: { freeZones: ['moon'] } }), /unknown zone moon/);
  assert.throws(() => lib.resolveConfig({ shipping: { expressMultiplierBp: 5000 } }), lib.ConfigError);
});

test('config: express pricing follows the configured multiplier', async () => {
  const config = lib.resolveConfig({ shipping: { expressMultiplierBp: 20000 } });
  const priced = await lib.priceOrder(order({ region: 'CA-QC', express: true, items: [{ sku: 'SCL-01', qty: 1 }] }), ctx({ config }));
  assert.equal(priced.shippingCents, 1899 * 2);
});

test('config: free shipping still applies with a partial shipping section', async () => {
  const config = lib.resolveConfig({ shipping: { maxParcelGrams: 5000 } });
  const priced = await lib.priceOrder(order({ items: [{ sku: 'GRN-01', qty: 2 }] }), ctx({ config }));
  assert.equal(priced.shippingCents, 0);
  assert.equal(priced.parcels.length, 1);
});

test('config: the CLI reads the multiplier from --config', () => {
  const box = scratch({
    'config.json': { shipping: { expressMultiplierBp: 20000 } },
    'order.json': plain(order({ region: 'GB', express: true, items: [{ sku: 'TSH-01', qty: 1 }] })),
  });
  try {
    const result = cli(['quote', box.path('order.json'), '--config', box.path('config.json')]);
    assert.equal(result.code, 0, result.err);
    assert.match(result.out, /^shipping\s+\$29\.98 \(1 parcel, express\)$/m);
  } finally {
    box.cleanup();
  }
});
