// Broad behaviour every task must keep working.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { lib, ctx, order, paid, walk, cli, scratch, plain } from './_lib.mjs';

test('core: money helpers', () => {
  assert.equal(lib.toCents('$2,500.05'), 250005);
  assert.equal(lib.formatCents(-123456), '-$1,234.56');
  assert.equal(lib.percentOf(2000, 1900), 380);
  assert.equal(lib.sumCents(lib.allocate(1000, [1, 2, 3, 4])), 1000);
});

test('core: dates', () => {
  assert.equal(lib.addDays('2028-02-28', 1), '2028-02-29');
  assert.equal(lib.addBusinessDays('2026-12-24', 1, ['2026-12-25']), '2026-12-28');
  assert.equal(lib.daysBetween('2026-03-01', '2026-03-31'), 30);
});

test('core: pricing a plain domestic order', async () => {
  const priced = await lib.priceOrder(order({ items: [{ sku: 'SCL-01', qty: 1 }, { sku: 'TEA-02', qty: 1 }] }), ctx());
  assert.equal(priced.subtotalCents, 4298);
  assert.equal(priced.shippingCents, 899);
  assert.equal(priced.taxCents, 217);
  assert.equal(priced.totalCents, 4298 + 899 + 217);
});

test('core: pricing a European order taxes shipping', async () => {
  const priced = await lib.priceOrder(order({ region: 'FR', items: [{ sku: 'HOD-01', qty: 1 }] }), ctx());
  assert.equal(priced.shippingCents, 2299);
  assert.equal(priced.taxCents, 1000 + 460);
});

test('core: a single coupon', async () => {
  const priced = await lib.priceOrder(order({ items: [{ sku: 'KET-01', qty: 1 }], coupons: ['WELCOME10'] }), ctx());
  assert.equal(priced.discountCents, 600);
  assert.equal(priced.lines[0].netCents, 5399);
  assert.equal(priced.taxCents, 391);
});

test('core: order states', () => {
  const shipped = paid({}, [
    ['pack', '2026-03-03'],
    ['ship', '2026-03-04'],
  ]);
  assert.equal(shipped.status, 'shipped');
  assert.throws(() => lib.transition(shipped, 'cancel', { today: '2026-03-05' }), lib.StateError);
  assert.equal(lib.transition(paid(), 'cancel', { today: '2026-03-03' }).status, 'cancelled');
});

test('core: inventory', () => {
  const inventory = new lib.Inventory({ 'MUG-01': 3 });
  inventory.reserve('X', [{ sku: 'MUG-01', qty: 2 }]);
  assert.equal(inventory.available('MUG-01'), 1);
  inventory.commit('X');
  assert.equal(inventory.onHand('MUG-01'), 1);
});

test('core: store search', () => {
  const store = new lib.OrderStore();
  store.add({ ...order({ customer: 'Acme' }), status: 'paid', totalCents: 5000 });
  store.add({ ...order({ customer: 'Globex' }), status: 'shipped', totalCents: 9000 });
  assert.deepEqual(
    store.search('total > 60 and customer ~ glob').map((o) => o.customer),
    ['Globex'],
  );
});

test('core: event queue keeps order per key', async () => {
  const seen = [];
  const queue = new lib.EventQueue({ handler: (e) => seen.push(e.type), scheduler: new lib.ManualScheduler() });
  queue.push({ key: 'k', type: 'a' });
  queue.push({ key: 'k', type: 'b' });
  await queue.idle();
  assert.deepEqual(seen, ['a', 'b']);
});

test('core: CLI quote and report', () => {
  const sold = paid({ id: 'CORE-1', items: [{ sku: 'TSH-01', qty: 2 }] });
  const box = scratch({ 'order.json': plain(order({ id: 'CORE-2', items: [{ sku: 'MUG-02', qty: 1 }] })), 'orders.json': [plain(sold)] });
  try {
    const quote = cli(['quote', box.path('order.json')]);
    assert.equal(quote.code, 0, quote.err);
    assert.match(quote.out, /^total\s+\$31\.73$/m);
    const report = cli(['report', '--orders', box.path('orders.json')]);
    assert.equal(report.code, 0, report.err);
    assert.match(report.out, /^2026-03\s+1\s/m);
  } finally {
    box.cleanup();
  }
});
