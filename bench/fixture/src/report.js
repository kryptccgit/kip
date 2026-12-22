import { compareDates, monthKey, parseDate } from './dates.js';
import { eventDate } from './order.js';
import { priceOrder } from './pricing.js';
import { priceReturn } from './returns.js';
import { formatCents } from './money.js';
import { renderTable } from './format.js';

const AMOUNTS = ['subtotalCents', 'discountCents', 'shippingCents', 'refundCents', 'taxCents', 'totalCents'];

function emptyRow(month) {
  const row = { month, orders: 0, returns: 0 };
  for (const key of AMOUNTS) row[key] = 0;
  row.byZone = {};
  row.byCoupon = {};
  return row;
}

// An order counts once it has been paid, unless it was cancelled later.
export function counts(order) {
  return order.status !== 'cancelled' && order.history.some((step) => step.event === 'pay');
}

function inRange(date, since, until) {
  if (since && compareDates(date, since) < 0) return false;
  if (until && compareDates(date, until) > 0) return false;
  return true;
}

function addSale(row, priced) {
  row.orders += 1;
  row.subtotalCents += priced.subtotalCents;
  row.discountCents += priced.discountCents;
  row.shippingCents += priced.shippingCents;
  row.taxCents += priced.taxCents;
  row.totalCents += priced.totalCents;
  const zone = (row.byZone[priced.zone] ??= { orders: 0, shippingCents: 0 });
  zone.orders += 1;
  zone.shippingCents += priced.shippingCents;
  for (const { code, cents } of priced.coupons.applied) {
    if (!code || cents === 0) continue;
    row.byCoupon[code] = (row.byCoupon[code] ?? 0) + cents;
  }
}

function addReturn(row, refund) {
  row.returns += 1;
  row.refundCents += refund.netCents;
  row.taxCents += refund.taxCents;
  row.totalCents += refund.totalCents;
}

// Sales count in the month the order was placed; a return counts in the
// month the goods came back. options: { since, until } (inclusive dates)
// limit both to that range.
export async function monthlyReport(orders, ctx, { since, until } = {}) {
  if (since) parseDate(since);
  if (until) parseDate(until);
  const months = new Map();
  const rowFor = (date) => {
    const key = monthKey(date);
    if (!months.has(key)) months.set(key, emptyRow(key));
    return months.get(key);
  };

  for (const order of orders) {
    if (!counts(order)) continue;
    if (inRange(order.placedOn, since, until)) {
      addSale(rowFor(order.placedOn), await priceOrder(order, { ...ctx, today: order.placedOn }));
    }
    const returnedOn = order.status === 'returned' ? eventDate(order, 'return') : null;
    if (returnedOn && inRange(returnedOn, since, until)) {
      addReturn(rowFor(returnedOn), await priceReturn(order, order.items, { ...ctx, today: order.placedOn }));
    }
  }

  const rows = [...months.values()].sort((a, b) => (a.month < b.month ? -1 : 1));
  const totals = emptyRow('total');
  delete totals.month;
  for (const row of rows) {
    totals.orders += row.orders;
    totals.returns += row.returns;
    for (const key of AMOUNTS) totals[key] += row[key];
    for (const [zone, value] of Object.entries(row.byZone)) {
      const sum = (totals.byZone[zone] ??= { orders: 0, shippingCents: 0 });
      sum.orders += value.orders;
      sum.shippingCents += value.shippingCents;
    }
    for (const [code, cents] of Object.entries(row.byCoupon)) {
      totals.byCoupon[code] = (totals.byCoupon[code] ?? 0) + cents;
    }
  }
  return { months: rows, totals };
}

function couponLines(byCoupon) {
  return Object.entries(byCoupon)
    .sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))
    .map(([code, cents]) => `  ${code.padEnd(12)} ${formatCents(-cents).padStart(12)}`);
}

export function renderReport(report) {
  const head = ['month', 'orders', 'returns', 'subtotal', 'discount', 'shipping', 'refunds', 'tax', 'total'];
  const line = (label, row) => [
    label,
    String(row.orders),
    String(row.returns),
    ...AMOUNTS.map((key) => formatCents(row[key])),
  ];
  const body = report.months.map((row) => line(row.month, row));
  body.push(line('total', report.totals));
  const out = [renderTable(head, body, { align: 'right', firstLeft: true })];

  const zones = Object.entries(report.totals.byZone).sort((a, b) => (a[0] < b[0] ? -1 : 1));
  if (zones.length > 0) {
    out.push('', 'Shipping by zone');
    out.push(renderTable(['zone', 'orders', 'shipping'], zones.map(([zone, v]) => [zone, String(v.orders), formatCents(v.shippingCents)]), { align: 'right', firstLeft: true }));
  }

  const withCoupons = report.months.filter((row) => Object.keys(row.byCoupon).length > 0);
  if (withCoupons.length > 0) {
    out.push('', 'Coupons');
    for (const row of withCoupons) out.push(row.month, ...couponLines(row.byCoupon));
  }
  return out.join('\n') + '\n';
}
