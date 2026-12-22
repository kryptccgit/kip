import { StateError, ValidationError } from './errors.js';
import { daysBetween, parseDate } from './dates.js';
import { eventDate } from './order.js';

export const STATUSES = ['pending', 'reserved', 'paid', 'packed', 'shipped', 'delivered', 'cancelled', 'returned', 'held'];

const TRANSITIONS = {
  reserve: { from: ['pending'], to: 'reserved' },
  pay: { from: ['reserved'], to: 'paid' },
  pack: { from: ['paid'], to: 'packed' },
  ship: { from: ['packed'], to: 'shipped' },
  deliver: { from: ['shipped'], to: 'delivered' },
  cancel: { from: ['pending', 'reserved', 'paid', 'held'], to: 'cancelled' },
  return: { from: ['delivered'], to: 'returned' },
  hold: { from: ['reserved', 'paid', 'packed'], to: 'held' },
  release: { from: ['held'], to: null },
};

export const EVENTS = Object.keys(TRANSITIONS);

export function canTransition(order, event) {
  const rule = TRANSITIONS[event];
  return Boolean(rule && rule.from.includes(order.status));
}

// Returns a new order with the event applied. options: { today, reason,
// returnDays }. `today` is required: every step is dated.
export function transition(order, event, { today, reason, returnDays = 30 } = {}) {
  const rule = TRANSITIONS[event];
  if (!rule) throw new StateError(`unknown event ${event}`);
  parseDate(today);
  if (!rule.from.includes(order.status)) {
    throw new StateError(`cannot ${event} an order that is ${order.status}`, { orderId: order.id, event });
  }

  let to = rule.to;
  const next = { ...order };
  if (event === 'return') {
    const delivered = eventDate(order, 'deliver');
    if (delivered && daysBetween(delivered, today) > returnDays) {
      throw new StateError(`return window of ${returnDays} days has passed`, { orderId: order.id, event });
    }
  }
  if (event === 'hold') {
    const why = String(reason ?? '').trim();
    if (!why) throw new ValidationError('a hold needs a reason');
    next.hold = { reason: why, since: today, from: order.status };
  }
  if (event === 'release') {
    to = order.hold.from;
    delete next.hold;
  }
  if (event === 'cancel' && order.status === 'held') delete next.hold;

  const entry = { event, from: order.status, to, on: today };
  if (reason) entry.reason = String(reason).trim();
  next.status = to;
  next.history = [...order.history, entry];
  return next;
}

// Replays a list of [event, date] steps from a fresh order.
export function replay(order, steps, options = {}) {
  return steps.reduce((current, [event, today, reason]) => transition(current, event, { ...options, today, reason }), order);
}
