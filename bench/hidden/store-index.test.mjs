import { test } from 'node:test';
import assert from 'node:assert/strict';
import { lib } from './_lib.mjs';

const STATUSES = ['pending', 'reserved', 'paid', 'packed', 'shipped', 'delivered', 'cancelled'];
const REGIONS = ['US-CA', 'US-NY', 'US-TX', 'GB', 'DE', 'FR', 'CA-ON', 'AU'];

function counter() {
  const counts = {};
  return { counts, count: (name) => (counts[name] = (counts[name] ?? 0) + 1) };
}

// 2,800 orders, spread evenly and deterministically.
function bigStore(metrics) {
  const store = new lib.OrderStore({ metrics });
  for (let i = 0; i < 2800; i++) {
    store.add({
      id: `S-${String(i).padStart(5, '0')}`,
      customer: `Customer ${i % 97}`,
      region: REGIONS[i % REGIONS.length],
      status: STATUSES[(i * 3) % STATUSES.length],
      placedOn: '2026-03-02',
      items: [{ sku: i % 2 ? 'MUG-01' : 'TEA-01', qty: 1 + (i % 4) }],
      coupons: [],
      totalCents: 1000 + ((i * 7919) % 50000),
    });
  }
  return store;
}

// The answer by brute force, for comparison.
function expected(store, query) {
  const { test: matches } = lib.compileQuery(query);
  return store.all().filter((o) => matches(o, {})).map((o) => o.id);
}

function measure(store, metrics, query) {
  const before = metrics.counts.evaluate ?? 0;
  const found = store.search(query).map((o) => o.id);
  return { found, evaluated: (metrics.counts.evaluate ?? 0) - before };
}

const countWhere = (store, test) => store.all().filter(test).length;

test('index: a status condition only looks at that status', () => {
  const metrics = counter();
  const store = bigStore(metrics);
  const shipped = countWhere(store, (o) => o.status === 'shipped');
  const { found, evaluated } = measure(store, metrics, 'status = shipped and total > 300');
  assert.deepEqual(found, expected(store, 'status = shipped and total > 300'));
  assert.ok(found.length > 0);
  assert.ok(evaluated >= found.length, 'every match is evaluated');
  assert.ok(evaluated <= shipped, `evaluated ${evaluated} orders, ${shipped} are shipped`);
});

test('index: a region condition, written either side', () => {
  const metrics = counter();
  const store = bigStore(metrics);
  const gb = countWhere(store, (o) => o.region === 'GB');
  for (const query of ['region = gb and items >= 2', 'items >= 2 and region = GB', 'customer ~ "1" and region = GB']) {
    const { found, evaluated } = measure(store, metrics, query);
    assert.deepEqual(found, expected(store, query), query);
    assert.ok(evaluated >= found.length && evaluated <= gb, `${query}: evaluated ${evaluated}`);
  }
});

test('index: in-lists and or of indexed conditions', () => {
  const metrics = counter();
  const store = bigStore(metrics);
  const some = countWhere(store, (o) => ['GB', 'DE'].includes(o.region));
  let r = measure(store, metrics, 'region in (GB, DE) and total < 200');
  assert.deepEqual(r.found, expected(store, 'region in (GB, DE) and total < 200'));
  assert.ok(r.evaluated <= some, `evaluated ${r.evaluated}`);
  const either = countWhere(store, (o) => o.status === 'paid' || o.status === 'packed');
  r = measure(store, metrics, 'status = paid or status = packed');
  assert.deepEqual(r.found, expected(store, 'status = paid or status = packed'));
  assert.ok(r.evaluated <= either, `evaluated ${r.evaluated}`);
});

test('index: queries that cannot use it still give the right answer', () => {
  const metrics = counter();
  const store = bigStore(metrics);
  for (const query of [
    'not status = shipped and region = DE',
    'status != shipped',
    'status = shipped or total > 400',
    'not (status = paid or region = GB)',
    'status ~ ship',
    'customer = "customer 5"',
  ]) {
    assert.deepEqual(store.search(query).map((o) => o.id), expected(store, query), query);
  }
});

test('index: stays right as orders change and go', () => {
  const metrics = counter();
  const store = bigStore(metrics);
  const target = store.search('status = paid')[0];
  store.update(target.id, (o) => ({ ...o, status: 'shipped', region: 'AU' }));
  assert.equal(store.search('status = paid').some((o) => o.id === target.id), false);
  assert.equal(store.search('status = shipped and region = au').some((o) => o.id === target.id), true);
  store.remove(target.id);
  assert.equal(store.search('region = AU').some((o) => o.id === target.id), false);
  store.add({ ...target, id: 'S-NEW', status: 'Paid', region: 'gb' });
  const found = store.search('status = paid and region = GB').map((o) => o.id);
  assert.equal(found.at(-1), 'S-NEW');
  assert.deepEqual(found, expected(store, 'status = paid and region = GB'));
});

test('index: results keep insertion order', () => {
  const metrics = counter();
  const store = bigStore(metrics);
  const found = store.search('region in (FR, US-CA) and status in (paid, delivered)').map((o) => o.id);
  assert.deepEqual(found, [...found].sort());
  assert.deepEqual(found, expected(store, 'region in (FR, US-CA) and status in (paid, delivered)'));
});
