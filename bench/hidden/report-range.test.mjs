import { test } from 'node:test';
import assert from 'node:assert/strict';
import { lib, ctx, paid, cli, scratch, plain } from './_lib.mjs';

function orders() {
  const items = [{ sku: 'TSH-01', qty: 1 }];
  return [
    paid({ id: 'R-1', placedOn: '2026-02-27', items }),
    paid({ id: 'R-2', placedOn: '2026-03-01', items }),
    paid({ id: 'R-3', placedOn: '2026-03-15', items }, [
      ['pack', '2026-03-16'],
      ['ship', '2026-03-17'],
      ['deliver', '2026-03-20'],
      ['return', '2026-04-02'],
    ]),
    paid({ id: 'R-4', placedOn: '2026-03-31', items }),
    paid({ id: 'R-5', placedOn: '2026-04-01', items }),
  ];
}

const shape = (report) => report.months.map((m) => [m.month, m.orders, m.returns]);

test('range: both ends are included', async () => {
  const report = await lib.monthlyReport(orders(), ctx(), { since: '2026-03-01', until: '2026-03-31' });
  assert.deepEqual(shape(report), [['2026-03', 3, 0]]);
  assert.equal(report.totals.orders, 3);
});

test('range: returns count by the day they came back', async () => {
  const report = await lib.monthlyReport(orders(), ctx(), { since: '2026-04-01' });
  assert.deepEqual(shape(report), [['2026-04', 1, 1]]);
  const before = await lib.monthlyReport(orders(), ctx(), { until: '2026-04-01' });
  assert.deepEqual(shape(before), [
    ['2026-02', 1, 0],
    ['2026-03', 3, 0],
    ['2026-04', 1, 0],
  ]);
});

test('range: no options means everything', async () => {
  const report = await lib.monthlyReport(orders(), ctx());
  assert.deepEqual(shape(report), [
    ['2026-02', 1, 0],
    ['2026-03', 3, 0],
    ['2026-04', 1, 1],
  ]);
});

test('range: the CLI takes --since and --until', () => {
  const box = scratch({ 'orders.json': orders().map(plain) });
  try {
    const result = cli(['report', '--orders', box.path('orders.json'), '--since', '2026-03-01', '--until', '2026-03-31']);
    assert.equal(result.code, 0, result.err);
    assert.match(result.out, /^2026-03\s+3\s+0\s/m);
    assert.doesNotMatch(result.out, /^2026-02\s/m);
    assert.doesNotMatch(result.out, /^2026-04\s/m);
    assert.match(result.out, /^total\s+3\s+0\s/m);
  } finally {
    box.cleanup();
  }
});

test('range: a bad date is refused', async () => {
  await assert.rejects(async () => lib.monthlyReport(orders(), ctx(), { since: '2026-02-30' }));
  const box = scratch({ 'orders.json': orders().map(plain) });
  try {
    const result = cli(['report', '--orders', box.path('orders.json'), '--until', 'March']);
    assert.notEqual(result.code, 0);
  } finally {
    box.cleanup();
  }
});
