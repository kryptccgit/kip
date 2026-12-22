import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyDiscounts, CouponBook, ValidationError } from '../src/index.js';

const lines = [
  { sku: 'MUG-01', qty: 3, unitCents: 1450, category: 'housewares' },
  { sku: 'TEA-01', qty: 2, unitCents: 899, category: 'food' },
];

test('a percentage is spread over the lines', () => {
  const result = applyDiscounts(lines, [{ code: 'TEN', rule: { type: 'percent', bp: 1000 } }]);
  assert.equal(result.total, 615);
  assert.equal(result.lines[0] + result.lines[1], 615);
  assert.deepEqual(result.applied, [{ code: 'TEN', cents: 615 }]);
});

test('a category percentage only touches that category', () => {
  const result = applyDiscounts(lines, [{ rule: { type: 'percent', bp: 2000, category: 'food' } }]);
  assert.deepEqual(result.lines, [0, 360]);
});

test('free units', () => {
  const result = applyDiscounts(lines, [{ rule: { type: 'bogo', sku: 'MUG-01', buy: 2, get: 1 } }]);
  assert.deepEqual(result.lines, [1450, 0]);
});

test('a fixed amount never goes below zero', () => {
  const result = applyDiscounts([{ sku: 'FLT-01', qty: 1, unitCents: 499, category: 'supplies' }], [{ rule: { type: 'fixed', cents: 500 } }]);
  assert.equal(result.total, 499);
});

test('rejects unknown rule types', () => {
  assert.throws(() => applyDiscounts(lines, [{ rule: { type: 'magic' } }]), ValidationError);
});

const book = new CouponBook([
  { code: 'TEN', rule: { type: 'percent', bp: 1000 } },
  { code: 'five', rule: { type: 'fixed', cents: 500 }, minSubtotalCents: 3000 },
  { code: 'OLD', rule: { type: 'fixed', cents: 100 }, expires: '2026-01-31' },
  { code: 'SOLO', rule: { type: 'percent', bp: 2500 }, stackable: false },
]);

test('coupon codes are case-insensitive and checked', () => {
  const { accepted, rejected } = book.resolve([' ten ', 'FIVE', 'nope', 'Ten'], { today: '2026-03-01', subtotalCents: 2000 });
  assert.deepEqual(
    accepted.map((c) => c.code),
    ['TEN'],
  );
  assert.deepEqual(rejected, [
    { code: 'FIVE', reason: 'minimum not met' },
    { code: 'NOPE', reason: 'unknown' },
    { code: 'TEN', reason: 'duplicate' },
  ]);
});

test('a coupon expires after its last day', () => {
  const onTheDay = book.resolve(['OLD'], { today: '2026-01-31', subtotalCents: 100 });
  assert.equal(onTheDay.accepted.length, 1);
  const after = book.resolve(['OLD'], { today: '2026-02-01', subtotalCents: 100 });
  assert.deepEqual(after.rejected, [{ code: 'OLD', reason: 'expired' }]);
});

test('a coupon that is not stackable stands alone', () => {
  const { accepted, rejected } = book.resolve(['SOLO', 'TEN'], { today: '2026-03-01', subtotalCents: 5000 });
  assert.deepEqual(
    accepted.map((c) => c.code),
    ['SOLO'],
  );
  assert.deepEqual(rejected, [{ code: 'TEN', reason: 'not stackable' }]);
});
