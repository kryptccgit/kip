import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { importOrders, exportOrders, parseRecords } from '../src/index.js';
import { context, exampleFile } from './helpers.js';

test('imports the example file, grouping rows by order', async () => {
  const { orders, errors } = await importOrders(readFileSync(exampleFile('orders.csv'), 'utf8'), context());
  assert.deepEqual(errors, []);
  assert.deepEqual(
    orders.map((o) => o.id),
    ['C-4001', 'C-4002', 'C-4003', 'C-4004'],
  );
  const globex = orders.find((o) => o.id === 'C-4002');
  assert.deepEqual(globex.items, [
    { sku: 'KET-01', qty: 1 },
    { sku: 'FLT-01', qty: 5 },
  ]);
  assert.equal(globex.express, true);
  assert.deepEqual(orders.find((o) => o.id === 'C-4003').coupons, ['SPRING15', 'FIVEOFF']);
  assert.equal(orders[0].customer, 'Lee, Ann');
});

test('reports bad rows by line and leaves the order out', async () => {
  const text = [
    'order_id,customer,region,sku,qty,placed_on',
    'X-1,Ann,US-CA,MUG-01,1,2026-03-02',
    'X-1,Ann,US-NY,TEA-01,1,2026-03-02',
    'X-2,Bo,US-CA,NOPE-9,1,2026-03-02',
    'X-3,Cy,US-CA,MUG-01,1,2026-03-03',
  ].join('\n');
  const { orders, errors } = await importOrders(text, context());
  assert.deepEqual(
    orders.map((o) => o.id),
    ['X-3'],
  );
  assert.deepEqual(errors, [
    { line: 3, message: 'X-1: region differs from line 2' },
    { line: 4, message: 'X-2: unknown sku NOPE-9' },
  ]);
});

test('a file without the needed columns is refused', async () => {
  const { errors } = await importOrders('id,sku\n1,MUG-01\n', context());
  assert.match(errors[0].message, /missing column order_id/);
});

test('exports one priced row per order', async () => {
  const { orders } = await importOrders(readFileSync(exampleFile('orders.csv'), 'utf8'), context());
  const rows = parseRecords(await exportOrders(orders, context()));
  assert.equal(rows.length, 4);
  assert.deepEqual(
    { ...rows[0], _line: undefined },
    {
      _line: undefined,
      id: 'C-4001',
      customer: 'Lee, Ann',
      region: 'US-CA',
      status: 'pending',
      placed_on: '2026-03-02',
      units: '5',
      coupons: 'WELCOME10',
      subtotal: '55.97',
      discount: '5.60',
      shipping: '8.99',
      tax: '1.89',
      total: '61.25',
    },
  );
});
