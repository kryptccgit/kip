import { test } from 'node:test';
import assert from 'node:assert/strict';
import { toCents, formatCents, toDecimal, percentOf, allocate, sumCents, ValidationError } from '../src/index.js';

test('toCents reads plain, grouped and signed amounts', () => {
  assert.equal(toCents('12.5'), 1250);
  assert.equal(toCents('$1,234.56'), 123456);
  assert.equal(toCents('-3'), -300);
  assert.equal(toCents('0.07'), 7);
  assert.equal(toCents(19.99), 1999);
});

test('toCents rejects things that are not amounts', () => {
  for (const bad of ['', 'abc', '1.234', '1,23', '12,34.00', null]) {
    assert.throws(() => toCents(bad), ValidationError, String(bad));
  }
});

test('formatCents groups thousands and keeps the sign in front', () => {
  assert.equal(formatCents(0), '$0.00');
  assert.equal(formatCents(5), '$0.05');
  assert.equal(formatCents(123456789), '$1,234,567.89');
  assert.equal(formatCents(-1999), '-$19.99');
  assert.equal(formatCents(250, { symbol: '€' }), '€2.50');
});

test('toDecimal writes amounts for CSV', () => {
  assert.equal(toDecimal(123450), '1234.50');
  assert.equal(toDecimal(-7), '-0.07');
});

test('percentOf rounds to the nearest cent', () => {
  assert.equal(percentOf(1999, 725), 145);
  assert.equal(percentOf(1000, 725), 73);
  assert.equal(percentOf(4350, 1000), 435);
  assert.equal(percentOf(0, 2000), 0);
});

test('allocate splits exactly', () => {
  assert.deepEqual(allocate(100, [1, 1, 1]), [34, 33, 33]);
  assert.deepEqual(allocate(1000, [250, 250, 500]), [250, 250, 500]);
  assert.equal(sumCents(allocate(997, [3, 5, 11, 13])), 997);
  assert.deepEqual(allocate(10, [0, 0]), [5, 5]);
  assert.deepEqual(allocate(5, []), []);
});
