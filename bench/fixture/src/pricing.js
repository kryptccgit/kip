import { getRegion } from './regions.js';
import { allocate, sumCents } from './money.js';
import { applyDiscounts } from './discounts.js';
import { CouponBook } from './coupons.js';
import { computeTax } from './tax.js';
import { quoteShipping } from './shipping.js';
import { resolveConfig } from './config.js';

const DEFAULT_CONFIG = resolveConfig();
const NO_COUPONS = new CouponBook();

// The taxable parts of a line. A bundle's net amount is split over its
// components by their list value, so each part is taxed as what it is.
export async function taxParts(line, netCents, catalog) {
  if (!line.product.components) {
    return [{ netCents, category: line.category, taxable: line.taxable }];
  }
  const units = await catalog.expand(line.sku, 1);
  const shares = allocate(netCents, units.map((unit) => unit.product.priceCents * unit.qty));
  return units.map((unit, i) => ({ netCents: shares[i], category: unit.product.category, taxable: unit.product.taxable }));
}

async function shippingUnits(lines, catalog) {
  const units = [];
  for (const line of lines) {
    for (const unit of await catalog.expand(line.sku, line.qty)) {
      units.push({ sku: unit.sku, qty: unit.qty, weightGrams: unit.product.weightGrams });
    }
  }
  return units;
}

// ctx: { catalog, coupons?, config?, today? }. Coupons are checked against
// `today`, which defaults to the day the order was placed.
export async function priceOrder(order, ctx) {
  const { catalog, coupons = NO_COUPONS, config = DEFAULT_CONFIG } = ctx;
  const today = ctx.today ?? order.placedOn;
  const region = getRegion(order.region);

  const lines = [];
  for (const item of order.items) {
    const product = await catalog.get(item.sku);
    lines.push({
      sku: product.sku,
      qty: item.qty,
      unitCents: product.priceCents,
      category: product.category,
      taxable: product.taxable,
      product,
    });
  }
  const subtotalCents = sumCents(lines.map((line) => line.qty * line.unitCents));

  const { accepted, rejected } = coupons.resolve(order.coupons ?? [], { today, subtotalCents });
  const discounts = applyDiscounts(lines, accepted.map((coupon) => ({ code: coupon.code, rule: coupon.rule })));

  const parts = [];
  const partOwner = [];
  for (const [i, line] of lines.entries()) {
    const netCents = line.qty * line.unitCents - discounts.lines[i];
    for (const part of await taxParts(line, netCents, catalog)) {
      parts.push(part);
      partOwner.push(i);
    }
  }

  const { shipping } = config;
  const quote = quoteShipping(await shippingUnits(lines, catalog), region.zone, {
    express: Boolean(order.express),
    multiplierBp: shipping.expressMultiplierBp,
    maxParcelGrams: shipping.maxParcelGrams,
  });
  const freeShipping =
    !order.express && shipping.freeZones.includes(region.zone) && subtotalCents - discounts.total >= shipping.freeOverCents;
  const shippingCents = freeShipping ? 0 : quote.cents;

  const tax = computeTax({ parts, shippingCents }, region);
  const lineTax = lines.map(() => 0);
  tax.lines.forEach((cents, k) => {
    lineTax[partOwner[k]] += cents;
  });

  const discountCents = discounts.total;
  return {
    id: order.id,
    region: region.code,
    zone: region.zone,
    lines: lines.map((line, i) => ({
      sku: line.sku,
      qty: line.qty,
      unitCents: line.unitCents,
      grossCents: line.qty * line.unitCents,
      discountCents: discounts.lines[i],
      netCents: line.qty * line.unitCents - discounts.lines[i],
      taxCents: lineTax[i],
    })),
    coupons: {
      accepted: accepted.map((coupon) => coupon.code),
      rejected,
      applied: discounts.applied,
    },
    parcels: quote.parcels,
    subtotalCents,
    discountCents,
    shippingCents,
    taxCents: tax.total,
    totalCents: subtotalCents - discountCents + shippingCents + tax.total,
  };
}
