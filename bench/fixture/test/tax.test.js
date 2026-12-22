import { test } from 'node:test';
import assert from 'node:assert/strict';
import { computeTax, getRegion } from '../src/index.js';

test('each part is taxed and rounded on its own', () => {
  const tax = computeTax(
    {
      parts: [
        { netCents: 1999, category: 'housewares', taxable: true },
        { netCents: 1001, category: 'housewares', taxable: true },
      ],
    },
    getRegion('US-CA'),
  );
  assert.deepEqual(tax.lines, [145, 73]);
  assert.equal(tax.total, 218);
});

test('exempt categories and untaxable products pay nothing', () => {
  const tax = computeTax(
    {
      parts: [
        { netCents: 5000, category: 'food', taxable: true },
        { netCents: 2500, category: 'giftcard', taxable: false },
        { netCents: 1000, category: 'books', taxable: true },
      ],
    },
    getRegion('GB'),
  );
  assert.deepEqual(tax.lines, [0, 0, 0]);
});

test('shipping is taxed only where the region says so', () => {
  const parts = [{ netCents: 1000, category: 'clothing', taxable: true }];
  assert.equal(computeTax({ parts, shippingCents: 899 }, getRegion('US-CA')).shipping, 0);
  assert.equal(computeTax({ parts, shippingCents: 899 }, getRegion('US-TX')).shipping, 56);
  assert.equal(computeTax({ parts, shippingCents: 899 }, getRegion('US-TX')).total, 63 + 56);
});

test('regions are looked up case-insensitively', () => {
  assert.equal(getRegion(' ca-on ').code, 'CA-ON');
  assert.throws(() => getRegion('XX'), /unknown region/);
});
