import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseCsv, parseRecords, toCsv } from '../src/index.js';

test('parses plain rows', () => {
  assert.deepEqual(parseCsv('a,b,c\n1,2,3\n'), [
    ['a', 'b', 'c'],
    ['1', '2', '3'],
  ]);
});

test('parses quoted fields with commas, quotes and line breaks', () => {
  const text = 'name,note\n"Lee, Ann","said ""hi""\nthen left"\n';
  assert.deepEqual(parseCsv(text), [
    ['name', 'note'],
    ['Lee, Ann', 'said "hi"\nthen left'],
  ]);
});

test('accepts CRLF, a missing final newline and empty fields', () => {
  assert.deepEqual(parseCsv('a,b\r\n1,\r\n,2'), [
    ['a', 'b'],
    ['1', ''],
    ['', '2'],
  ]);
});

test('drops a byte order mark and blank lines', () => {
  assert.deepEqual(parseCsv('﻿a\n\nb\n'), [['a'], ['b']]);
});

test('parseRecords keys rows by header', () => {
  const [first] = parseRecords('Order_ID , Qty\nA-1,2\n');
  assert.equal(first.order_id, 'A-1');
  assert.equal(first.qty, '2');
  assert.equal(first._line, 2);
});

test('toCsv quotes only what needs it', () => {
  assert.equal(toCsv([['a', 'b c', 'd,e'], ['x', ' padded', '']]), 'a,b c,"d,e"\nx," padded",\n');
});

test('toCsv doubles every quote inside a field', () => {
  const rows = [['The "Tea" "Shop"', 'plain']];
  assert.equal(toCsv(rows), '"The ""Tea"" ""Shop""",plain\n');
  assert.deepEqual(parseCsv(toCsv(rows)), rows);
});
