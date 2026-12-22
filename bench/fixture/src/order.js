import { ValidationError } from './errors.js';
import { parseDate } from './dates.js';
import { getRegion } from './regions.js';
import { normalizeCode } from './coupons.js';

const ID_RE = /^[A-Za-z0-9][A-Za-z0-9-]*$/;

// Builds a new order from loose input. The same sku listed twice becomes one
// item; coupon codes are normalised and de-duplicated.
export function createOrder(input) {
  const problems = [];
  const id = String(input.id ?? '').trim();
  if (!ID_RE.test(id)) problems.push(`bad order id ${JSON.stringify(input.id)}`);
  const customer = String(input.customer ?? '').trim();
  if (!customer) problems.push('customer is required');

  let region = null;
  try {
    region = getRegion(input.region).code;
  } catch (error) {
    problems.push(error.message);
  }
  let placedOn = null;
  try {
    placedOn = parseDate(input.placedOn);
  } catch (error) {
    problems.push(`placedOn: ${error.message}`);
  }

  const items = [];
  for (const raw of input.items ?? []) {
    const sku = String(raw.sku ?? '').trim().toUpperCase();
    const qty = Number(raw.qty);
    if (!sku) {
      problems.push('item without a sku');
      continue;
    }
    if (!Number.isInteger(qty) || qty < 1) {
      problems.push(`${sku}: qty must be a positive whole number`);
      continue;
    }
    const existing = items.find((item) => item.sku === sku);
    if (existing) existing.qty += qty;
    else items.push({ sku, qty });
  }
  if (items.length === 0 && !problems.some((p) => p.includes('qty'))) problems.push('an order needs at least one item');

  const coupons = [...new Set((input.coupons ?? []).map(normalizeCode).filter(Boolean))];

  if (problems.length > 0) throw new ValidationError(`invalid order: ${problems.join('; ')}`, { problems });
  return {
    id,
    customer,
    region,
    placedOn,
    items,
    coupons,
    express: Boolean(input.express),
    status: 'pending',
    history: [],
  };
}

export function unitCount(order) {
  return order.items.reduce((sum, item) => sum + item.qty, 0);
}

// The date of the most recent `event` in the order's history, if any.
export function eventDate(order, event) {
  for (let i = order.history.length - 1; i >= 0; i--) {
    if (order.history[i].event === event) return order.history[i].on;
  }
  return null;
}
