import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseQuery, compileQuery, QueryError } from '../src/index.js';

const record = {
  id: 'A-1',
  customer: 'Acme, Inc.',
  region: 'US-CA',
  status: 'shipped',
  placedOn: '2026-03-02',
  items: [
    { sku: 'MUG-01', qty: 2 },
    { sku: 'TEA-01', qty: 1 },
  ],
  coupons: ['WELCOME10'],
  totalCents: 10450,
};

const matches = (source) => compileQuery(source).test(record);

test('parses comparisons joined with and', () => {
  assert.deepEqual(parseQuery('status = shipped and total > 50'), {
    type: 'and',
    left: { type: 'compare', field: 'status', op: '=', value: { type: 'word', value: 'shipped', pos: 9 } },
    right: { type: 'compare', field: 'total', op: '>', value: { type: 'number', value: 50, text: '50', pos: 29 } },
  });
});

test('and and or chain to the left', () => {
  const tree = parseQuery('a = 1 or b = 2 or c = 3');
  assert.equal(tree.type, 'or');
  assert.equal(tree.left.type, 'or');
  assert.equal(tree.right.field, 'c');
});

test('parentheses group', () => {
  const tree = parseQuery('not (status = shipped or status = delivered)');
  assert.equal(tree.type, 'not');
  assert.equal(tree.operand.type, 'or');
});

test('text fields compare case-insensitively', () => {
  assert.equal(matches('status = SHIPPED'), true);
  assert.equal(matches('region != us-ca'), false);
  assert.equal(matches('customer ~ "acme, inc"'), true);
  assert.equal(matches("customer = 'Acme, Inc.'"), true);
});

test('list fields match any entry', () => {
  assert.equal(matches('sku = tea-01'), true);
  assert.equal(matches('sku != tea-01'), false);
  assert.equal(matches('coupon ~ welcome'), true);
});

test('numbers and money', () => {
  assert.equal(matches('items = 3'), true);
  assert.equal(matches('total > 104.49'), true);
  assert.equal(matches('total >= 104.5'), true);
  assert.equal(matches('total > 104.5'), false);
});

test('not and parentheses', () => {
  assert.equal(matches('not status = pending'), true);
  assert.equal(matches('(status = pending or status = shipped) and region = US-CA'), true);
  assert.equal(matches('status = pending or (status = shipped and region = GB)'), false);
});

test('bad queries are rejected before running', () => {
  for (const bad of ['', 'status =', 'colour = red', 'status > 3', 'total ~ 5', 'total > lots', '(status = shipped', 'status = shipped)', 'status = "open']) {
    assert.throws(() => compileQuery(bad), QueryError, bad);
  }
});
