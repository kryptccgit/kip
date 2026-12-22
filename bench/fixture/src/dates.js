import { ValidationError } from './errors.js';

// Dates are plain 'YYYY-MM-DD' strings. All arithmetic is done on day numbers
// (days since 1970-01-01) so time zones never come into it.

const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const DAY_MS = 86400000;

export function isDate(value) {
  if (typeof value !== 'string') return false;
  const match = DATE_RE.exec(value);
  if (!match) return false;
  const [, y, m, d] = match.map(Number);
  if (m < 1 || m > 12 || d < 1) return false;
  return d <= daysInMonth(y, m);
}

export function parseDate(value) {
  if (!isDate(value)) throw new ValidationError(`not a date: ${JSON.stringify(value)}`);
  return value;
}

export function daysInMonth(year, month) {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

export function toDayNumber(date) {
  const [y, m, d] = parseDate(date).split('-').map(Number);
  return Date.UTC(y, m - 1, d) / DAY_MS;
}

export function fromDayNumber(dayNumber) {
  return new Date(dayNumber * DAY_MS).toISOString().slice(0, 10);
}

export function addDays(date, days) {
  return fromDayNumber(toDayNumber(date) + days);
}

// Whole days from `a` to `b` (negative when b is earlier).
export function daysBetween(a, b) {
  return toDayNumber(b) - toDayNumber(a);
}

export function compareDates(a, b) {
  return daysBetween(b, a);
}

// 0 is Sunday, 6 is Saturday.
export function dayOfWeek(date) {
  return (((toDayNumber(date) + 4) % 7) + 7) % 7;
}

export function isWeekend(date) {
  const dow = dayOfWeek(date);
  return dow === 0 || dow === 6;
}

function holidaySet(holidays) {
  return holidays instanceof Set ? holidays : new Set(holidays);
}

export function isBusinessDay(date, holidays = []) {
  return !isWeekend(date) && !holidaySet(holidays).has(date);
}

// Moves `days` business days forward (or back when negative). Starting on a
// weekend or holiday is fine: only the days stepped onto are counted.
export function addBusinessDays(date, days, holidays = []) {
  const off = holidaySet(holidays);
  const step = days < 0 ? -1 : 1;
  let current = parseDate(date);
  let left = Math.abs(days);
  while (left > 0) {
    current = addDays(current, step);
    if (isBusinessDay(current, off)) left -= 1;
  }
  return current;
}

// Business days after `a` up to and including `b`.
export function businessDaysBetween(a, b, holidays = []) {
  const off = holidaySet(holidays);
  if (compareDates(b, a) <= 0) return 0;
  let count = 0;
  for (let day = addDays(a, 1); compareDates(day, b) <= 0; day = addDays(day, 1)) {
    if (isBusinessDay(day, off)) count += 1;
  }
  return count;
}

export function monthKey(date) {
  return parseDate(date).slice(0, 7);
}
