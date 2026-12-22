import { ValidationError } from './errors.js';
import { checkRule } from './discounts.js';
import { compareDates, isDate } from './dates.js';

export function normalizeCode(code) {
  return String(code ?? '').trim().toUpperCase();
}

// A coupon: { code, rule, stackable = true, expires?, minSubtotalCents? }.
// `expires` is the last day the coupon can be used.
export class CouponBook {
  #coupons = new Map();

  constructor(definitions = []) {
    for (const def of definitions) {
      const code = normalizeCode(def.code);
      if (!code) throw new ValidationError('coupon without a code');
      if (def.expires !== undefined && !isDate(def.expires)) throw new ValidationError(`${code}: bad expiry date`);
      checkRule(def.rule);
      this.#coupons.set(code, Object.freeze({ stackable: true, minSubtotalCents: 0, ...def, code }));
    }
  }

  get(code) {
    return this.#coupons.get(normalizeCode(code));
  }

  codes() {
    return [...this.#coupons.keys()];
  }

  // Decides which of `codes` apply to an order. A coupon that is not
  // stackable can't be combined with any other: when one is among the valid
  // coupons, only the first valid coupon (in the order given) is kept.
  resolve(codes, { today, subtotalCents }) {
    const accepted = [];
    const rejected = [];
    const seen = new Set();
    for (const raw of codes) {
      const code = normalizeCode(raw);
      if (!code) continue;
      if (seen.has(code)) {
        rejected.push({ code, reason: 'duplicate' });
        continue;
      }
      seen.add(code);
      const coupon = this.#coupons.get(code);
      if (!coupon) rejected.push({ code, reason: 'unknown' });
      else if (coupon.expires && compareDates(today, coupon.expires) > 0) rejected.push({ code, reason: 'expired' });
      else if (subtotalCents < coupon.minSubtotalCents) rejected.push({ code, reason: 'minimum not met' });
      else accepted.push(coupon);
    }
    if (accepted.length > 1 && accepted.some((coupon) => !coupon.stackable)) {
      for (const coupon of accepted.slice(1)) rejected.push({ code: coupon.code, reason: 'not stackable' });
      accepted.length = 1;
    }
    return { accepted, rejected };
  }
}
