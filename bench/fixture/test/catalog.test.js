import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Catalog, ValidationError, NotFoundError } from '../src/index.js';
import { context } from './helpers.js';

test('looks products up case-insensitively', async () => {
  const { catalog } = context();
  const mug = await catalog.get('mug-01');
  assert.equal(mug.name, 'Ceramic mug');
  assert.equal(mug.taxable, true);
  assert.equal(await catalog.has('TEA-02'), true);
  assert.equal(await catalog.has('TEA-99'), false);
});

test('unknown skus are a NotFoundError', async () => {
  const { catalog } = context();
  await assert.rejects(() => catalog.get('NOPE'), NotFoundError);
});

test('rejects bad products with every problem listed', () => {
  assert.throws(
    () =>
      new Catalog([
        { sku: 'OK-1', name: 'Fine', priceCents: 100, weightGrams: 10, category: 'misc' },
        { sku: 'OK-1', name: 'Again', priceCents: 100, weightGrams: 10, category: 'misc' },
        { sku: 'BAD 2', name: 'Spaces', priceCents: 1.5, weightGrams: 0, category: 'misc' },
      ]),
    (error) => error instanceof ValidationError && error.problems.length === 4,
  );
});
