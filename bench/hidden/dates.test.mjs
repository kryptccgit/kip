import { test } from 'node:test';
import assert from 'node:assert/strict';
import { lib } from './_lib.mjs';

test('dates: business days between excludes the first day', () => {
  assert.equal(lib.businessDaysBetween('2026-03-02', '2026-03-03'), 1);
  assert.equal(lib.businessDaysBetween('2026-03-06', '2026-03-07'), 0);
  assert.equal(lib.businessDaysBetween('2026-03-07', '2026-03-09'), 1);
  assert.equal(lib.businessDaysBetween('2026-03-02', '2026-03-16'), 10);
  assert.equal(lib.businessDaysBetween('2026-03-16', '2026-03-02'), 0);
});

test('dates: holidays are skipped', () => {
  assert.equal(lib.businessDaysBetween('2026-12-23', '2026-12-28', ['2026-12-25']), 2);
  assert.equal(lib.businessDaysBetween('2026-12-24', '2026-12-28', new Set(['2026-12-25'])), 1);
});

test('dates: agrees with addBusinessDays', () => {
  const holidays = ['2026-04-03', '2026-05-25'];
  for (const start of ['2026-03-30', '2026-04-02', '2026-04-04', '2026-05-22']) {
    for (const n of [1, 2, 5, 9]) {
      const end = lib.addBusinessDays(start, n, holidays);
      assert.equal(lib.businessDaysBetween(start, end, holidays), n, `${start} + ${n}`);
    }
  }
});
