import { test } from 'node:test';
import assert from 'node:assert/strict';
import { lib, order, cli, scratch, plain } from './_lib.mjs';

function store() {
  const s = new lib.OrderStore();
  const rows = [
    ['I-1', 'shipped', 'US-CA', 'Acme, Inc.', ['WELCOME10'], 12000],
    ['I-2', 'paid', 'GB', 'Globex', [], 4000],
    ['I-3', 'delivered', 'DE', 'Initech', ['SPRING15', 'FIVEOFF'], 25000],
    ['I-4', 'cancelled', 'US-NY', 'Acme, Inc.', [], 900],
    ['I-5', 'shipped', 'FR', 'Umbrella', ['FIVEOFF'], 3000],
  ];
  for (const [id, status, region, customer, coupons, totalCents] of rows) {
    s.add({ ...order({ id, region, customer, coupons }), status, totalCents });
  }
  return s;
}
const ids = (list) => list.map((o) => o.id);

test('in: matches any listed value', () => {
  const s = store();
  assert.deepEqual(ids(s.search('region in (GB, DE, FR)')), ['I-2', 'I-3', 'I-5']);
  assert.deepEqual(ids(s.search('status in (shipped)')), ['I-1', 'I-5']);
  assert.deepEqual(ids(s.search('status IN (Paid, DELIVERED)')), ['I-2', 'I-3']);
});

test('in: quoted values and list fields', () => {
  const s = store();
  assert.deepEqual(ids(s.search('customer in ("Acme, Inc.", Umbrella)')), ['I-1', 'I-4', 'I-5']);
  assert.deepEqual(ids(s.search("coupon in ('fiveoff', WELCOME10)")), ['I-1', 'I-3', 'I-5']);
});

test('in: numbers and money', () => {
  const s = store();
  assert.deepEqual(ids(s.search('total in (40, 250.00, 9)')), ['I-2', 'I-3', 'I-4']);
  assert.deepEqual(ids(s.search('items in (1, 2)')), ['I-1', 'I-2', 'I-3', 'I-4', 'I-5']);
});

test('in: combines with not, and, or', () => {
  const s = store();
  assert.deepEqual(ids(s.search('not region in (US-CA, US-NY)')), ['I-2', 'I-3', 'I-5']);
  assert.deepEqual(ids(s.search('region in (GB, FR) and status = shipped')), ['I-5']);
  assert.deepEqual(ids(s.search('(status in (paid) or region in (de)) and total > 10')), ['I-2', 'I-3']);
});

test('in: malformed lists are a QueryError', () => {
  for (const bad of ['region in ()', 'region in GB', 'region in (GB', 'region in (GB,)', 'colour in (red)', 'total in (cheap)']) {
    assert.throws(() => lib.compileQuery(bad), lib.QueryError, bad);
  }
});

test('in: works from the command line', () => {
  const orders = [
    { ...plain(order({ id: 'J-1', region: 'GB' })), status: 'paid', history: [] },
    { ...plain(order({ id: 'J-2', region: 'US-TX' })), status: 'paid', history: [] },
    { ...plain(order({ id: 'J-3', region: 'DE' })), status: 'paid', history: [] },
  ];
  const box = scratch({ 'orders.json': orders });
  try {
    const result = cli(['search', 'region in (gb, de)', '--orders', box.path('orders.json')]);
    assert.equal(result.code, 0, result.err);
    assert.match(result.out, /^J-1\s/m);
    assert.match(result.out, /^J-3\s/m);
    assert.doesNotMatch(result.out, /^J-2\s/m);
  } finally {
    box.cleanup();
  }
});
