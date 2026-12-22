import { test } from 'node:test';
import assert from 'node:assert/strict';
import { LRUCache } from '../src/index.js';

test('evicts the least recently set entry', () => {
  const cache = new LRUCache(2);
  cache.set('a', 1).set('b', 2).set('c', 3);
  assert.equal(cache.has('a'), false);
  assert.deepEqual(cache.keys(), ['b', 'c']);
  assert.equal(cache.size, 2);
});

test('get refreshes recency', () => {
  const cache = new LRUCache(2);
  cache.set('a', 1);
  cache.set('b', 2);
  assert.equal(cache.get('a'), 1);
  cache.set('c', 3);
  assert.deepEqual(cache.keys(), ['a', 'c']);
  assert.equal(cache.get('b'), undefined);
});

test('counts hits and misses', () => {
  const cache = new LRUCache(3);
  cache.set('x', 1);
  cache.get('x');
  cache.get('y');
  assert.equal(cache.hits, 1);
  assert.equal(cache.misses, 1);
});

test('getOrCompute computes once', () => {
  const cache = new LRUCache(3);
  let calls = 0;
  const compute = (key) => {
    calls += 1;
    return key.length;
  };
  assert.equal(cache.getOrCompute('four', compute), 4);
  assert.equal(cache.getOrCompute('four', compute), 4);
  assert.equal(calls, 1);
});

test('rejects a bad capacity', () => {
  assert.throws(() => new LRUCache(0), RangeError);
});
