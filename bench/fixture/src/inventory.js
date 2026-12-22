import { InventoryError, ValidationError } from './errors.js';

function positive(qty, sku) {
  if (!Number.isInteger(qty) || qty < 1) throw new ValidationError(`${sku}: qty must be a positive whole number`);
  return qty;
}

// Stock on hand per sku, and reservations per order. A reservation holds
// stock for an order until it is committed (the goods left) or released.
export class Inventory {
  #onHand = new Map();
  #reservations = new Map();

  constructor(stock = {}) {
    for (const [sku, qty] of Object.entries(stock)) {
      if (!Number.isInteger(qty) || qty < 0) throw new ValidationError(`${sku}: stock must be a whole number`);
      this.#onHand.set(sku.toUpperCase(), qty);
    }
  }

  onHand(sku) {
    return this.#onHand.get(sku.toUpperCase()) ?? 0;
  }

  reserved(sku) {
    const key = sku.toUpperCase();
    let total = 0;
    for (const held of this.#reservations.values()) total += held.get(key) ?? 0;
    return total;
  }

  available(sku) {
    return this.onHand(sku) - this.reserved(sku);
  }

  hasReservation(orderId) {
    return this.#reservations.has(orderId);
  }

  reservation(orderId) {
    const held = this.#reservations.get(orderId);
    return held ? Object.fromEntries(held) : null;
  }

  // All or nothing: either every item is held for the order, or nothing is
  // and an InventoryError lists what is short.
  reserve(orderId, items) {
    if (this.#reservations.has(orderId)) throw new InventoryError(`order ${orderId} already has a reservation`, { orderId });
    const wanted = new Map();
    for (const item of items) {
      const sku = String(item.sku).toUpperCase();
      wanted.set(sku, (wanted.get(sku) ?? 0) + positive(item.qty, sku));
    }
    const short = [];
    for (const [sku, qty] of wanted) {
      if (this.available(sku) < qty) short.push({ sku, wanted: qty, available: this.available(sku) });
    }
    if (short.length > 0) {
      const list = short.map((s) => `${s.sku} (${s.wanted} wanted, ${s.available} available)`).join(', ');
      throw new InventoryError(`not enough stock for ${orderId}: ${list}`, { orderId, short });
    }
    this.#reservations.set(orderId, wanted);
    return Object.fromEntries(wanted);
  }

  release(orderId) {
    return this.#reservations.delete(orderId);
  }

  // The reserved goods leave the warehouse.
  commit(orderId) {
    const held = this.#reservations.get(orderId);
    if (!held) throw new InventoryError(`order ${orderId} has no reservation`, { orderId });
    for (const [sku, qty] of held) this.#onHand.set(sku, this.onHand(sku) - qty);
    this.#reservations.delete(orderId);
  }

  restock(sku, qty) {
    const key = sku.toUpperCase();
    this.#onHand.set(key, this.onHand(key) + positive(qty, key));
  }

  snapshot() {
    const out = {};
    for (const sku of [...this.#onHand.keys()].sort()) {
      out[sku] = { onHand: this.onHand(sku), available: this.available(sku) };
    }
    return out;
  }
}
