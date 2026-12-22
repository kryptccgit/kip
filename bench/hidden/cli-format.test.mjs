import { test } from 'node:test';
import assert from 'node:assert/strict';
import { lib, ctx, paid, cli, scratch, plain } from './_lib.mjs';

function orders() {
  return [
    paid({ id: 'F-1', placedOn: '2026-02-10', region: 'GB', items: [{ sku: 'HOD-01', qty: 1 }], coupons: ['WELCOME10'] }),
    paid({ id: 'F-2', placedOn: '2026-03-03', items: [{ sku: 'KET-01', qty: 2 }] }, [
      ['pack', '2026-03-04'],
      ['ship', '2026-03-05'],
    ]),
    paid({ id: 'F-3', placedOn: '2026-03-09', region: 'CA-QC', items: [{ sku: 'TEA-01', qty: 4 }] }),
  ];
}

test('format: report --format json is the report object', async () => {
  const list = orders();
  const box = scratch({ 'orders.json': list.map(plain) });
  try {
    const result = cli(['report', '--orders', box.path('orders.json'), '--format', 'json']);
    assert.equal(result.code, 0, result.err);
    const want = JSON.parse(JSON.stringify(await lib.monthlyReport(list, ctx())));
    assert.deepEqual(JSON.parse(result.out), want);
  } finally {
    box.cleanup();
  }
});

test('format: search --format json lists the matching orders', () => {
  const box = scratch({ 'orders.json': orders().map(plain) });
  try {
    const result = cli(['search', 'status = paid', '--orders', box.path('orders.json'), '--format', 'json']);
    assert.equal(result.code, 0, result.err);
    const found = JSON.parse(result.out);
    assert.ok(Array.isArray(found));
    assert.deepEqual(
      found.map((o) => o.id),
      ['F-1', 'F-3'],
    );
    assert.equal(found[0].customer, 'Hidden Test');
  } finally {
    box.cleanup();
  }
});

test('format: table is the default and can be asked for', () => {
  const box = scratch({ 'orders.json': orders().map(plain) });
  try {
    for (const extra of [[], ['--format', 'table']]) {
      const report = cli(['report', '--orders', box.path('orders.json'), ...extra]);
      assert.equal(report.code, 0, report.err);
      assert.match(report.out, /^2026-03\s+2\s/m);
      assert.throws(() => JSON.parse(report.out));
      const search = cli(['search', 'status = shipped', '--orders', box.path('orders.json'), ...extra]);
      assert.equal(search.code, 0, search.err);
      assert.match(search.out, /^F-2\s/m);
    }
  } finally {
    box.cleanup();
  }
});

test('format: anything else is an error', () => {
  const box = scratch({ 'orders.json': orders().map(plain) });
  try {
    const report = cli(['report', '--orders', box.path('orders.json'), '--format', 'xml']);
    assert.notEqual(report.code, 0);
    const search = cli(['search', 'status = paid', '--orders', box.path('orders.json'), '--format', 'yaml']);
    assert.notEqual(search.code, 0);
  } finally {
    box.cleanup();
  }
});
