import { test } from 'node:test';
import assert from 'node:assert/strict';
import { lib, ctx, order } from './_lib.mjs';

test('csv: every quote in a field is doubled', () => {
  assert.equal(lib.quoteField('a "b" "c" d'), '"a ""b"" ""c"" d"');
  assert.equal(lib.quoteField('""'), '""""""');
});

test('csv: rows survive a round trip', () => {
  const rows = [
    ['id', 'note'],
    ['1', 'said "yes", then "no"'],
    ['2', '"quoted"\nand on two lines'],
    ['3', ' spaced '],
    ['4', ''],
  ];
  assert.deepEqual(lib.parseCsv(lib.toCsv(rows)), rows);
});

test('csv: exported customer names come back unchanged', async () => {
  const name = 'The "Tea" "Shop", Ltd';
  const csv = await lib.exportOrders([order({ customer: name })], ctx());
  const [row] = lib.parseRecords(csv);
  assert.equal(row.customer, name);
});
