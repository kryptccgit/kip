import { ValidationError } from './errors.js';
import { allocate, percentOf, sumCents } from './money.js';

// Discount rules:
//   { type: 'percent', bp, category? }  bp off what is still payable
//   { type: 'fixed', cents }            a fixed amount off the order
//   { type: 'bogo', sku, buy, get }     for every `buy` units, `get` more free
//
// Free units come off first, then percentages in the order given (each on the
// amount left after the ones before), then fixed amounts. A discount never
// takes a line below zero.

export function checkRule(rule) {
  switch (rule?.type) {
    case 'percent':
      if (!Number.isInteger(rule.bp) || rule.bp <= 0 || rule.bp > 10000) throw new ValidationError('percent rule needs bp between 1 and 10000');
      return rule;
    case 'fixed':
      if (!Number.isInteger(rule.cents) || rule.cents <= 0) throw new ValidationError('fixed rule needs positive cents');
      return rule;
    case 'bogo':
      if (!rule.sku || !Number.isInteger(rule.buy) || !Number.isInteger(rule.get) || rule.buy < 1 || rule.get < 1) {
        throw new ValidationError('bogo rule needs sku, buy and get');
      }
      return rule;
    default:
      throw new ValidationError(`unknown discount type ${rule?.type}`);
  }
}

const PHASE = { bogo: 0, percent: 1, fixed: 2 };

function spread(lines, cents) {
  const shares = allocate(cents, lines.map((line) => line.remaining));
  lines.forEach((line, i) => {
    line.remaining -= shares[i];
  });
}

function applyRule(lines, rule) {
  if (rule.type === 'bogo') {
    let cents = 0;
    for (const line of lines) {
      if (line.sku !== rule.sku.toUpperCase()) continue;
      const free = Math.floor(line.qty / (rule.buy + rule.get)) * rule.get;
      const off = Math.min(free * line.unitCents, line.remaining);
      line.remaining -= off;
      cents += off;
    }
    return cents;
  }
  if (rule.type === 'percent') {
    const eligible = lines.filter((line) => !rule.category || line.category === rule.category);
    const base = sumCents(eligible.map((line) => line.remaining));
    const cents = percentOf(base, rule.bp);
    if (cents > 0) spread(eligible, cents);
    return cents;
  }
  const payable = sumCents(lines.map((line) => line.remaining));
  const cents = Math.min(rule.cents, payable);
  if (cents > 0) spread(lines, cents);
  return cents;
}

// lines: [{ sku, qty, unitCents, category }]. `entries` are discount rules,
// optionally tagged with the coupon code they came from: [{ code, rule }].
// Returns per-line discounts and what each entry took off.
export function applyDiscounts(lines, entries) {
  const work = lines.map((line) => ({ ...line, gross: line.qty * line.unitCents, remaining: line.qty * line.unitCents }));
  const ordered = entries
    .map((entry, index) => ({ ...entry, index }))
    .sort((a, b) => PHASE[a.rule.type] - PHASE[b.rule.type] || a.index - b.index);
  const applied = [];
  for (const entry of ordered) {
    const cents = applyRule(work, checkRule(entry.rule));
    applied.push({ code: entry.code ?? null, cents, index: entry.index });
  }
  applied.sort((a, b) => a.index - b.index);
  return {
    lines: work.map((line) => line.gross - line.remaining),
    applied: applied.map(({ code, cents }) => ({ code, cents })),
    total: sumCents(work.map((line) => line.gross - line.remaining)),
  };
}
