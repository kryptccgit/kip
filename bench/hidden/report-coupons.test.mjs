import { test } from 'node:test';
import assert from 'node:assert/strict';
import { lib, ctx, paid, cli, scratch, plain } from './_lib.mjs';

function orders() {
  return [
    paid({ id: 'K-1', placedOn: '2026-03-02', items: [{ sku: 'HOD-01', qty: 2 }], coupons: ['welcome10'] }),
    paid({ id: 'K-2', placedOn: '2026-03-05', items: [{ sku: 'KET-01', qty: 1 }], coupons: ['WELCOME10', 'fiveoff'] }),
    paid({ id: 'K-3', placedOn: '2026-03-09', items: [{ sku: 'TSH-01', qty: 1 }], coupons: ['TEATIME'] }),
    paid({ id: 'K-4', placedOn: '2026-04-01', items: [{ sku: 'MUG-01', qty: 3 }], coupons: ['MUG3FOR2', 'SPRING15'] }),
    paid({ id: 'K-5', placedOn: '2026-04-02', items: [{ sku: 'TEA-02', qty: 1 }], coupons: ['TEATIME', 'WINTER5'] }),
  ];
}

test('coupons: discount per code per month', async () => {
  const report = await lib.monthlyReport(orders(), ctx());
  const [march, april] = report.months;
  assert.deepEqual(march.byCoupon, { WELCOME10: 1000 + 600, FIVEOFF: 500 });
  assert.deepEqual(april.byCoupon, { MUG3FOR2: 1450, SPRING15: 435, TEATIME: 260 });
});

test('coupons: totals over the whole report', async () => {
  const report = await lib.monthlyReport(orders(), ctx());
  assert.deepEqual(report.totals.byCoupon, { WELCOME10: 1600, FIVEOFF: 500, MUG3FOR2: 1450, SPRING15: 435, TEATIME: 260 });
});

test('coupons: codes that took nothing off are left out', async () => {
  const report = await lib.monthlyReport([orders()[2]], ctx());
  assert.deepEqual(report.months[0].byCoupon, {});
  assert.deepEqual(report.totals.byCoupon, {});
});

test('coupons: the table lists them per month, biggest first', () => {
  const box = scratch({ 'orders.json': orders().map(plain) });
  try {
    const result = cli(['report', '--orders', box.path('orders.json')]);
    assert.equal(result.code, 0, result.err);
    const lines = result.out.split(/\r?\n/);
    const at = (pattern, from = 0) => lines.findIndex((line, i) => i >= from && pattern.test(line));
    const welcome = at(/WELCOME10.*16\.00/);
    const five = at(/FIVEOFF.*5\.00/);
    const mug = at(/MUG3FOR2.*14\.50/);
    const spring = at(/SPRING15.*4\.35/);
    const tea = at(/TEATIME.*2\.60/);
    for (const [name, index] of Object.entries({ welcome, five, mug, spring, tea })) assert.ok(index >= 0, `${name} missing`);
    assert.ok(welcome < five, 'WELCOME10 before FIVEOFF');
    assert.ok(mug < spring && spring < tea, 'April biggest first');
    assert.ok(five < mug, 'March before April');
    assert.equal(lines.filter((line) => /TEATIME.*\b0\.00\b/.test(line)).length, 0);
  } finally {
    box.cleanup();
  }
});
