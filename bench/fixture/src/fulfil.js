import { InventoryError } from './errors.js';
import { transition } from './states.js';

function publish(queue, order, type) {
  if (queue) queue.push({ key: order.id, type, payload: { id: order.id, status: order.status } });
}

// The stock an order needs: bundles count as their components.
export async function stockNeeded(order, catalog) {
  const items = [];
  for (const item of order.items) {
    for (const unit of await catalog.expand(item.sku, item.qty)) items.push({ sku: unit.sku, qty: unit.qty });
  }
  return items;
}

// Reserves stock for every pending order, in the order given. An order that
// can't be fully reserved stays pending and is listed in `failed`.
export async function reserveBatch(orders, { inventory, catalog, today, queue }) {
  const reserved = [];
  const failed = [];
  for (const order of orders) {
    if (order.status !== 'pending') {
      failed.push({ id: order.id, reason: `order is ${order.status}` });
      continue;
    }
    try {
      inventory.reserve(order.id, await stockNeeded(order, catalog));
    } catch (error) {
      if (!(error instanceof InventoryError)) throw error;
      failed.push({ id: order.id, reason: error.message });
      continue;
    }
    const next = transition(order, 'reserve', { today });
    reserved.push(next);
    publish(queue, next, 'order.reserved');
  }
  return { reserved, failed };
}

export function shipOrder(order, { inventory, today, queue }) {
  const next = transition(order, 'ship', { today });
  inventory.commit(order.id);
  publish(queue, next, 'order.shipped');
  return next;
}

// Cancelling gives any reserved stock back.
export function cancelOrder(order, { inventory, today, reason, queue }) {
  const next = transition(order, 'cancel', { today, reason });
  inventory.release(order.id);
  publish(queue, next, 'order.cancelled');
  return next;
}
