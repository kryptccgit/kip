import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { exampleFile } from './helpers.js';

const BIN = fileURLToPath(new URL('../bin/parcel.js', import.meta.url));

function parcel(...args) {
  const result = spawnSync(process.execPath, [BIN, ...args], { encoding: 'utf8', timeout: 30000 });
  return { code: result.status, out: result.stdout, err: result.stderr };
}

test('quote prints the totals', () => {
  const { code, out } = parcel('quote', exampleFile('order.json'));
  assert.equal(code, 0);
  assert.match(out, /^Order A-2001 \(US-NY, domestic\)/);
  assert.match(out, /^total\s+\$80\.91$/m);
  assert.match(out, /^shipping\s+\$12\.99 \(1 parcel\)$/m);
});

test('report prints a row per month', () => {
  const { code, out } = parcel('report', '--orders', exampleFile('orders.json'));
  assert.equal(code, 0);
  for (const month of ['2026-01', '2026-02', '2026-03', '2026-04']) assert.match(out, new RegExp(`^${month}\\s`, 'm'));
  assert.match(out, /^total\s+39\s+4\s/m);
});

test('search lists matching orders', () => {
  const { code, out } = parcel('search', 'status = shipped and total > 100', '--orders', exampleFile('orders.json'));
  assert.equal(code, 0);
  assert.match(out, /^14 found$/m);
  assert.match(out, /^A-1028\s+Initech/m);
});

test('reserve reports what could not be reserved', () => {
  const { code, out } = parcel('reserve', '--orders', exampleFile('batch.json'), '--stock', exampleFile('stock.json'), '--today', '2026-03-17');
  assert.equal(code, 0);
  assert.match(out, /^failed B-3002: .*GRN-01/m);
  assert.match(out, /^reserved B-3001$/m);
});

test('usage errors exit with 2, data errors with 1', () => {
  assert.equal(parcel().code, 2);
  assert.equal(parcel('fly').code, 2);
  const bad = parcel('search', 'colour = red', '--orders', exampleFile('orders.json'));
  assert.equal(bad.code, 1);
  assert.match(bad.err, /unknown field colour/);
});
