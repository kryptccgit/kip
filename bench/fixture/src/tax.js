import { percentOf, sumCents } from './money.js';

export function isTaxed(item, region) {
  if (!item.taxable || region.exempt.includes(item.category)) return false;
  return region.taxBp > 0;
}

// parts: [{ netCents, category, taxable }], taxed one by one and rounded per
// part. Shipping is taxed only where the region taxes it.
export function computeTax({ parts, shippingCents = 0 }, region) {
  const lines = parts.map((part) => (isTaxed(part, region) ? percentOf(part.netCents, region.taxBp) : 0));
  const shipping = region.taxShipping ? percentOf(shippingCents, region.taxBp) : 0;
  return { lines, shipping, total: sumCents(lines) + shipping };
}
