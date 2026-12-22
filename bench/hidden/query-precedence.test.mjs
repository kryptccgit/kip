import { test } from 'node:test';
import assert from 'node:assert/strict';
import { lib, order, cli, scratch, plain } from './_lib.mjs';

function store() {
  const s = new lib.OrderStore();
  const rows = [
    ['P-1', 'shipped', 'US-CA', 'Acme'],
    ['P-2', 'delivered', 'GB', 'Acme'],
    ['P-3', 'delivered', 'US-CA', 'Globex'],
    ['P-4', 'paid', 'GB', 'Initech'],
    ['P-5', 'shipped', 'DE', 'Globex'],
  ];
  for (const [id, status, region, customer] of rows) s.add({ ...order({ id, region, customer }), status, totalCents: 1000 });
  return s;
}
const ids = (list) => list.map((o) => o.id);

test('precedence: and binds tighter than or', () => {
  const s = store();
  assert.deepEqual(ids(s.search('status = shipped or status = delivered and region = GB')), ['P-1', 'P-2', 'P-5']);
  assert.deepEqual(ids(s.search('region = GB and customer = acme or status = paid')), ['P-2', 'P-4']);
  assert.deepEqual(ids(s.search('customer = globex or customer = initech and status = paid or region = us-ca')), ['P-1', 'P-3', 'P-4', 'P-5']);
});

test('precedence: not binds tightest', () => {
  const s = store();
  assert.deepEqual(ids(s.search('not status = shipped and region = GB')), ['P-2', 'P-4']);
  assert.deepEqual(ids(s.search('not region = GB or customer = acme')), ['P-1', 'P-2', 'P-3', 'P-5']);
});

test('precedence: the tree has or at the top', () => {
  const tree = lib.parseQuery('a = 1 or b = 2 and c = 3');
  assert.equal(tree.type, 'or');
  assert.equal(tree.right.type, 'and');
  const other = lib.parseQuery('a = 1 and b = 2 or c = 3');
  assert.equal(other.type, 'or');
  assert.equal(other.left.type, 'and');
});

test('precedence: the CLI search agrees', () => {
  const orders = ['shipped', 'delivered', 'delivered'].map((status, i) => ({
    ...plain(order({ id: `Q-${i + 1}`, region: i === 1 ? 'GB' : 'US-CA' })),
    status,
    history: [],
  }));
  const box = scratch({ 'orders.json': orders });
  try {
    const result = cli(['search', 'status = shipped or status = delivered and region = GB', '--orders', box.path('orders.json')]);
    assert.equal(result.code, 0, result.err);
    assert.match(result.out, /^Q-1\s/m);
    assert.match(result.out, /^Q-2\s/m);
    assert.doesNotMatch(result.out, /^Q-3\s/m);
  } finally {
    box.cleanup();
  }
});
