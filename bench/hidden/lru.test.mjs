import { test } from 'node:test';
import assert from 'node:assert/strict';
import { lib } from './_lib.mjs';

test('lru: a read makes an entry the most recent', () => {
  const cache = new lib.LRUCache(3);
  cache.set('a', 1).set('b', 2).set('c', 3);
  cache.get('a');
  cache.get('b');
  cache.set('d', 4);
  assert.deepEqual(cache.keys(), ['a', 'b', 'd']);
  assert.equal(cache.has('c'), false);
});

test('lru: setting an existing key refreshes it', () => {
  const cache = new lib.LRUCache(2);
  cache.set('a', 1).set('b', 2).set('a', 10).set('c', 3);
  assert.deepEqual(cache.keys(), ['a', 'c']);
  assert.equal(cache.get('a'), 10);
});

test('lru: peek does not refresh', () => {
  const cache = new lib.LRUCache(2);
  cache.set('a', 1).set('b', 2);
  assert.equal(cache.peek('a'), 1);
  cache.set('c', 3);
  assert.equal(cache.has('a'), false);
});

test('lru: getOrCompute keeps hot keys', () => {
  const cache = new lib.LRUCache(2);
  let calls = 0;
  const compute = (key) => {
    calls += 1;
    return key.toUpperCase();
  };
  cache.getOrCompute('x', compute);
  cache.getOrCompute('y', compute);
  cache.getOrCompute('x', compute);
  cache.getOrCompute('z', compute);
  cache.getOrCompute('x', compute);
  assert.equal(calls, 3);
  assert.deepEqual(cache.keys(), ['z', 'x']);
});
