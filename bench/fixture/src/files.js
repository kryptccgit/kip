import { readFileSync } from 'node:fs';
import { ValidationError } from './errors.js';
import { Catalog } from './catalog.js';
import { CouponBook } from './coupons.js';
import { createOrder } from './order.js';
import { STATUSES } from './states.js';

export function readJson(path) {
  let text;
  try {
    text = readFileSync(path, 'utf8');
  } catch (error) {
    throw new ValidationError(`cannot read ${path}: ${error.code ?? error.message}`);
  }
  try {
    return JSON.parse(text);
  } catch (error) {
    throw new ValidationError(`${path} is not valid JSON: ${error.message}`);
  }
}

export function loadCatalog(path) {
  return new Catalog(readJson(path));
}

export function loadCoupons(path) {
  return new CouponBook(readJson(path));
}

// An orders file is a JSON array. Each entry is checked like a new order;
// `status`, `history` and `hold` are kept when present.
export function ordersFrom(list) {
  if (!Array.isArray(list)) throw new ValidationError('an orders file must hold a JSON array');
  return list.map((entry) => {
    const order = createOrder(entry);
    if (entry.status !== undefined) {
      if (!STATUSES.includes(entry.status)) throw new ValidationError(`${order.id}: unknown status ${entry.status}`);
      order.status = entry.status;
    }
    if (Array.isArray(entry.history)) order.history = entry.history.map((step) => ({ ...step }));
    if (entry.hold) order.hold = { ...entry.hold };
    return order;
  });
}

export function loadOrders(path) {
  const data = readJson(path);
  return ordersFrom(Array.isArray(data) ? data : [data]);
}

export function loadStock(path) {
  const data = readJson(path);
  if (data === null || typeof data !== 'object' || Array.isArray(data)) throw new ValidationError('a stock file maps sku to quantity');
  return data;
}
