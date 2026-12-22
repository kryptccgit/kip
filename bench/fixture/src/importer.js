import { parseRecords } from './csv.js';
import { createOrder } from './order.js';

const REQUIRED = ['order_id', 'customer', 'region', 'sku', 'qty', 'placed_on'];
const YES = new Set(['yes', 'y', 'true', '1']);

// Reads orders from CSV, one row per item. Rows with the same order_id make
// one order (they need not be next to each other) and must agree on
// customer, region and placed_on. `coupons` holds codes separated by ";".
// An order with any bad row is left out; every problem is reported with its
// line number.
export async function importOrders(text, { catalog }) {
  const records = parseRecords(text);
  const errors = [];
  if (records.length === 0) return { orders: [], errors };
  const missing = REQUIRED.filter((name) => !(name in records[0]));
  if (missing.length > 0) {
    return { orders: [], errors: [{ line: 1, message: `missing column ${missing.join(', ')}` }] };
  }

  const groups = new Map();
  for (const record of records) {
    const id = record.order_id.trim();
    if (!groups.has(id)) groups.set(id, { first: record, rows: [], bad: false });
    groups.get(id).rows.push(record);
  }

  const orders = [];
  for (const [id, group] of groups) {
    const { first } = group;
    for (const row of group.rows) {
      for (const field of ['customer', 'region', 'placed_on']) {
        if (row[field].trim() !== first[field].trim()) {
          errors.push({ line: row._line, message: `${id}: ${field} differs from line ${first._line}` });
          group.bad = true;
        }
      }
      if (!(await catalog.has(row.sku.trim()))) {
        errors.push({ line: row._line, message: `${id}: unknown sku ${row.sku.trim()}` });
        group.bad = true;
      }
    }
    if (group.bad) continue;
    try {
      const order = createOrder({
        id,
        customer: first.customer,
        region: first.region,
        placedOn: first.placed_on.trim(),
        items: group.rows.map((row) => ({ sku: row.sku, qty: Number(row.qty) })),
        coupons: group.rows.flatMap((row) => (row.coupons ?? '').split(';')),
        express: group.rows.some((row) => YES.has(String(row.express ?? '').trim().toLowerCase())),
      });
      orders.push(order);
    } catch (error) {
      errors.push({ line: first._line, message: `${id}: ${error.message}` });
    }
  }
  return { orders, errors };
}
