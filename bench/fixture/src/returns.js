import { ValidationError } from './errors.js';
import { getRegion } from './regions.js';
import { roundCents, sumCents } from './money.js';
import { computeTax } from './tax.js';
import { priceOrder, taxParts } from './pricing.js';

// What goes back to the customer when `items` of an order are returned.
// Each returned unit refunds its share of the line's net amount (after
// discounts) and the tax on it; shipping is not refunded. Amounts are
// negative.
export async function priceReturn(order, items, ctx) {
  const priced = await priceOrder(order, ctx);
  const region = getRegion(order.region);
  const wanted = new Map();
  for (const item of items) {
    const sku = String(item.sku).toUpperCase();
    if (!Number.isInteger(item.qty) || item.qty < 1) throw new ValidationError(`${sku}: qty must be a positive whole number`);
    wanted.set(sku, (wanted.get(sku) ?? 0) + item.qty);
  }

  const lines = [];
  const parts = [];
  const partOwner = [];
  for (const [sku, qty] of wanted) {
    const line = priced.lines.find((candidate) => candidate.sku === sku);
    if (!line) throw new ValidationError(`${sku} is not on order ${order.id}`);
    if (qty > line.qty) throw new ValidationError(`${sku}: only ${line.qty} on order ${order.id}`);
    const product = await ctx.catalog.get(sku);
    const netCents = roundCents(-(line.netCents * qty) / line.qty);
    const owner = lines.length;
    lines.push({ sku, qty, netCents, taxCents: 0 });
    const lineInfo = { sku, product, category: product.category, taxable: product.taxable };
    for (const part of await taxParts(lineInfo, netCents, ctx.catalog)) {
      parts.push(part);
      partOwner.push(owner);
    }
  }

  const tax = computeTax({ parts, shippingCents: 0 }, region);
  tax.lines.forEach((cents, k) => {
    lines[partOwner[k]].taxCents += cents;
  });
  const netCents = sumCents(lines.map((line) => line.netCents));
  return { id: order.id, lines, netCents, taxCents: tax.total, totalCents: netCents + tax.total };
}
