import { NotFoundError, ValidationError } from './errors.js';
import { LRUCache } from './lru.js';
import { compileQuery } from './query/evaluate.js';

const NO_METRICS = { count() {} };

function addTo(index, key, id) {
  if (!index.has(key)) index.set(key, new Set());
  index.get(key).add(id);
}

function removeFrom(index, key, id) {
  const ids = index.get(key);
  if (!ids) return;
  ids.delete(id);
  if (ids.size === 0) index.delete(key);
}

function union(sets) {
  const out = new Set();
  for (const set of sets) for (const id of set) out.add(id);
  return out;
}

// Keeps orders by id in insertion order, with indexes on status and region
// so a search that pins either down looks only at the orders that can match.
// `metrics.count(name)` is told about every query compiled ('compile') and
// every order a search tests ('evaluate').
export class OrderStore {
  #orders = new Map();
  #seq = new Map();
  #next = 0;
  #byField = { status: new Map(), region: new Map() };
  #queries;
  #metrics;

  constructor({ cacheSize = 100, metrics = NO_METRICS } = {}) {
    this.#queries = new LRUCache(cacheSize);
    this.#metrics = metrics;
  }

  get size() {
    return this.#orders.size;
  }

  #keyOf(field, order) {
    return String(order[field] ?? '').toLowerCase();
  }

  #index(order) {
    for (const [field, index] of Object.entries(this.#byField)) addTo(index, this.#keyOf(field, order), order.id);
  }

  #unindex(order) {
    for (const [field, index] of Object.entries(this.#byField)) removeFrom(index, this.#keyOf(field, order), order.id);
  }

  add(order) {
    if (!order?.id) throw new ValidationError('an order needs an id');
    if (this.#orders.has(order.id)) throw new ValidationError(`order ${order.id} is already in the store`);
    this.#orders.set(order.id, order);
    this.#seq.set(order.id, this.#next++);
    this.#index(order);
    return order;
  }

  get(id) {
    const order = this.#orders.get(id);
    if (!order) throw new NotFoundError(`no order ${id}`);
    return order;
  }

  has(id) {
    return this.#orders.has(id);
  }

  // Replaces a stored order with a new version of it.
  put(order) {
    const old = this.get(order.id);
    this.#unindex(old);
    this.#orders.set(order.id, order);
    this.#index(order);
    return order;
  }

  update(id, change) {
    return this.put(change(this.get(id)));
  }

  remove(id) {
    const old = this.#orders.get(id);
    if (!old) return false;
    this.#unindex(old);
    this.#orders.delete(id);
    this.#seq.delete(id);
    return true;
  }

  all() {
    return [...this.#orders.values()];
  }

  #compile(source) {
    const cached = this.#queries.get(source);
    if (cached) return cached;
    this.#metrics.count('compile');
    const compiled = compileQuery(source);
    this.#queries.set(source, compiled);
    return compiled;
  }

  // The ids an AST can possibly match, or null when any order could.
  #candidates(node) {
    if (node.type === 'compare' && node.op === '=' && this.#byField[node.field]) {
      return this.#byField[node.field].get(String(node.value.value).toLowerCase()) ?? new Set();
    }
    if (node.type === 'in' && this.#byField[node.field]) {
      return union(node.values.map((token) => this.#byField[node.field].get(String(token.value).toLowerCase()) ?? new Set()));
    }
    if (node.type === 'and') {
      const left = this.#candidates(node.left);
      const right = this.#candidates(node.right);
      if (left && right) return left.size <= right.size ? left : right;
      return left ?? right;
    }
    if (node.type === 'or') {
      const left = this.#candidates(node.left);
      const right = this.#candidates(node.right);
      return left && right ? union([left, right]) : null;
    }
    return null;
  }

  // Orders matching the query, in the order they were added.
  // ctx: { today, holidays } for relative dates.
  search(source, ctx = {}) {
    const { ast, test } = this.#compile(source);
    const ids = this.#candidates(ast);
    const pool = ids === null ? [...this.#orders.keys()] : [...ids].sort((a, b) => this.#seq.get(a) - this.#seq.get(b));
    const found = [];
    for (const id of pool) {
      const order = this.#orders.get(id);
      this.#metrics.count('evaluate');
      if (test(order, ctx)) found.push(order);
    }
    return found;
  }
}
