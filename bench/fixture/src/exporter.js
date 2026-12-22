import { toCsv } from './csv.js';
import { toDecimal } from './money.js';
import { priceOrder } from './pricing.js';

export const EXPORT_COLUMNS = ['id', 'customer', 'region', 'status', 'placed_on', 'units', 'coupons', 'subtotal', 'discount', 'shipping', 'tax', 'total'];

// One CSV row per order, amounts as plain decimals ("1234.50").
export async function exportOrders(orders, ctx) {
  const rows = [EXPORT_COLUMNS];
  for (const order of orders) {
    const priced = await priceOrder(order, ctx);
    rows.push([
      order.id,
      order.customer,
      order.region,
      order.status,
      order.placedOn,
      order.items.reduce((sum, item) => sum + item.qty, 0),
      priced.coupons.accepted.join(';'),
      toDecimal(priced.subtotalCents),
      toDecimal(priced.discountCents),
      toDecimal(priced.shippingCents),
      toDecimal(priced.taxCents),
      toDecimal(priced.totalCents),
    ]);
  }
  return toCsv(rows);
}
