// The width of a diff's longest line, worked out for the lines that are not laid out yet.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cells } from '../src/lib/diff';

test('places a line takes: tabs go to the next fourth, wide letters take two', () => {
  assert.equal(cells(''), 0);
  assert.equal(cells('abc'), 3);
  assert.equal(cells('\t'), 4);
  assert.equal(cells('ab\tc'), 5);
  assert.equal(cells('é'), 1);
  assert.equal(cells('中文'), 4);
});
