import { test } from 'node:test';
import assert from 'node:assert/strict';
import { OrderStore, ValidationError, NotFoundError } from '../src/index.js';

function sample() {
  const store = new OrderStore();
  const rows = [
    ['O-1', 'shipped', 'US-CA', 'Acme', 12000],
    ['O-2', 'paid', 'GB', 'Globex', 4000],
    ['O-3', 'shipped', 'GB', 'Initech', 25000],
    ['O-4', 'cancelled', 'US-CA', 'Acme', 900],
    ['O-5', 'shipped', 'DE', 'Acme', 3000],
  ];
  for (const [id, status, region, customer, totalCents] of rows) {
    store.add({ id, status, region, customer, totalCents, placedOn: '2026-03-02', items: [{ sku: 'MUG-01', qty: 1 }], coupons: [] });
  }
  return store;
}

const ids = (orders) => orders.map((o) => o.id);

test('search returns matches in insertion order', () => {
  const store = sample();
  assert.deepEqual(ids(store.search('status = shipped')), ['O-1', 'O-3', 'O-5']);
  assert.deepEqual(ids(store.search('customer = acme and total > 100')), ['O-1']);
  assert.deepEqual(ids(store.search('status = shipped and region = gb')), ['O-3']);
});

test('put keeps search up to date', () => {
  const store = sample();
  store.update('O-2', (o) => ({ ...o, status: 'shipped' }));
  assert.deepEqual(ids(store.search('status = shipped')), ['O-1', 'O-2', 'O-3', 'O-5']);
  assert.deepEqual(ids(store.search('status = paid')), []);
});

test('remove', () => {
  const store = sample();
  assert.equal(store.remove('O-1'), true);
  assert.equal(store.remove('O-1'), false);
  assert.deepEqual(ids(store.search('customer = acme')), ['O-4', 'O-5']);
  assert.equal(store.size, 4);
});

test('ids are unique', () => {
  const store = sample();
  assert.throws(() => store.add({ id: 'O-1' }), ValidationError);
  assert.throws(() => store.get('O-9'), NotFoundError);
});

test('compiled queries are cached', () => {
  const seen = [];
  const store = new OrderStore({ metrics: { count: (name) => seen.push(name) } });
  store.add({ id: 'Z-1', status: 'paid', region: 'GB', customer: 'Z', items: [], coupons: [] });
  store.search('status = paid');
  store.search('status = paid');
  assert.equal(seen.filter((name) => name === 'compile').length, 1);
});
