import { ValidationError } from './errors.js';

const MONEY_RE = /^(-)?\$?(\d{1,3}(?:,\d{3})+|\d+)(?:\.(\d{1,2}))?$/;

// Parses "12.5", "$1,234.50", "-3" or a number of dollars into integer cents.
export function toCents(input) {
  if (typeof input === 'number') {
    if (!Number.isFinite(input)) throw new ValidationError(`not an amount: ${input}`);
    return roundCents(input * 100);
  }
  if (typeof input !== 'string') throw new ValidationError(`not an amount: ${input}`);
  const match = MONEY_RE.exec(input.trim());
  if (!match) throw new ValidationError(`not an amount: "${input}"`);
  const [, minus, whole, fraction = ''] = match;
  const cents = Number(whole.replaceAll(',', '')) * 100 + Number(fraction.padEnd(2, '0'));
  return minus && cents !== 0 ? -cents : cents;
}

// Rounds to the nearest whole cent, halves away from zero.
export function roundCents(x) {
  const magnitude = Math.round(Math.abs(x) * 1e6) / 1e6;
  return Math.sign(x) * Math.floor(magnitude + 0.5) + 0;
}

// Rate in basis points: 725 is 7.25%.
export function percentOf(cents, basisPoints) {
  return roundCents((cents * basisPoints) / 10000);
}

export function sumCents(values) {
  let total = 0;
  for (const value of values) total += value;
  return total;
}

// Splits `total` cents across `weights` so the parts add up exactly.
// Leftover cents go to the parts with the largest fractional share.
export function allocate(total, weights) {
  if (weights.length === 0) return [];
  const weightSum = sumCents(weights);
  if (weightSum === 0) {
    return allocate(total, weights.map(() => 1));
  }
  const raw = weights.map((w) => (total * w) / weightSum);
  const parts = raw.map((r) => Math.trunc(r));
  let rest = total - sumCents(parts);
  const order = raw
    .map((r, index) => ({ index, fraction: Math.abs(r - Math.trunc(r)) }))
    .sort((a, b) => b.fraction - a.fraction || a.index - b.index);
  const step = Math.sign(rest);
  for (let k = 0; rest !== 0; k++) {
    parts[order[k % order.length].index] += step;
    rest -= step;
  }
  return parts;
}

export function toDecimal(cents) {
  const sign = cents < 0 ? '-' : '';
  const abs = Math.abs(cents);
  return `${sign}${Math.floor(abs / 100)}.${String(abs % 100).padStart(2, '0')}`;
}

export function formatCents(cents, { symbol = '$' } = {}) {
  const sign = cents < 0 ? '-' : '';
  const abs = Math.abs(cents);
  const whole = String(Math.floor(abs / 100)).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return `${sign}${symbol}${whole}.${String(abs % 100).padStart(2, '0')}`;
}
