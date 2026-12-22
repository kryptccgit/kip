import { businessDaysBetween } from './dates.js';
import { transition } from './states.js';
import { cancelOrder } from './fulfil.js';
import { resolveConfig } from './config.js';

export function placeHold(order, reason, { today }) {
  return transition(order, 'hold', { today, reason });
}

export function releaseHold(order, { today }) {
  return transition(order, 'release', { today });
}

export function holdAge(order, { today, holidays = [] }) {
  if (order.status !== 'held') return null;
  return businessDaysBetween(order.hold.since, today, holidays);
}

// Cancels every hold that has run longer than `holdExpiryDays` business days
// and gives its stock back. Returns all orders, changed or not, in order.
export function expireHolds(orders, { today, config = resolveConfig(), inventory, queue }) {
  return orders.map((order) => {
    const age = holdAge(order, { today, holidays: config.holidays });
    if (age === null || age <= config.holdExpiryDays) return order;
    if (inventory) return cancelOrder(order, { inventory, today, reason: 'hold expired', queue });
    return transition(order, 'cancel', { today, reason: 'hold expired' });
  });
}

export function heldOrders(orders) {
  return orders
    .filter((order) => order.status === 'held')
    .sort((a, b) => (a.hold.since < b.hold.since ? -1 : a.hold.since > b.hold.since ? 1 : a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}
