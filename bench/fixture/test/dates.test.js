import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  isDate,
  addDays,
  daysBetween,
  dayOfWeek,
  isBusinessDay,
  addBusinessDays,
  businessDaysBetween,
  monthKey,
  ValidationError,
  parseDate,
} from '../src/index.js';

test('isDate checks the calendar', () => {
  assert.equal(isDate('2026-02-28'), true);
  assert.equal(isDate('2026-02-29'), false);
  assert.equal(isDate('2028-02-29'), true);
  assert.equal(isDate('2026-13-01'), false);
  assert.equal(isDate('2026-1-01'), false);
  assert.throws(() => parseDate('soon'), ValidationError);
});

test('addDays crosses months and years', () => {
  assert.equal(addDays('2026-01-31', 1), '2026-02-01');
  assert.equal(addDays('2026-03-01', -1), '2026-02-28');
  assert.equal(addDays('2025-12-31', 1), '2026-01-01');
  assert.equal(daysBetween('2026-01-01', '2026-03-01'), 59);
  assert.equal(daysBetween('2026-03-01', '2026-01-01'), -59);
});

test('dayOfWeek counts from Sunday', () => {
  assert.equal(dayOfWeek('2026-03-01'), 0);
  assert.equal(dayOfWeek('2026-03-06'), 5);
  assert.equal(dayOfWeek('1999-12-31'), 5);
});

test('addBusinessDays skips weekends and holidays', () => {
  assert.equal(addBusinessDays('2026-03-06', 1), '2026-03-09');
  assert.equal(addBusinessDays('2026-03-02', 5), '2026-03-09');
  assert.equal(addBusinessDays('2026-04-02', 1, ['2026-04-03']), '2026-04-06');
  assert.equal(addBusinessDays('2026-03-07', 1), '2026-03-09');
  assert.equal(addBusinessDays('2026-03-09', -1), '2026-03-06');
  assert.equal(isBusinessDay('2026-04-03', new Set(['2026-04-03'])), false);
});

test('businessDaysBetween counts the days after the first one', () => {
  assert.equal(businessDaysBetween('2026-03-02', '2026-03-06'), 4);
  assert.equal(businessDaysBetween('2026-03-06', '2026-03-09'), 1);
  assert.equal(businessDaysBetween('2026-03-02', '2026-03-02'), 0);
  assert.equal(businessDaysBetween('2026-03-30', '2026-04-06', ['2026-04-03']), 4);
});

test('monthKey', () => {
  assert.equal(monthKey('2026-11-30'), '2026-11');
});
