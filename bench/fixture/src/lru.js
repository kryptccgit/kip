export class LRUCache {
  #capacity;
  #entries = new Map();

  constructor(capacity = 100) {
    if (!Number.isInteger(capacity) || capacity < 1) {
      throw new RangeError(`capacity must be a positive integer, got ${capacity}`);
    }
    this.#capacity = capacity;
    this.hits = 0;
    this.misses = 0;
  }

  get size() {
    return this.#entries.size;
  }

  get capacity() {
    return this.#capacity;
  }

  has(key) {
    return this.#entries.has(key);
  }

  get(key) {
    if (!this.#entries.has(key)) {
      this.misses += 1;
      return undefined;
    }
    this.hits += 1;
    const value = this.#entries.get(key);
    this.#entries.delete(key);
    this.#entries.set(key, value);
    return value;
  }

  // Reads without counting as a use.
  peek(key) {
    return this.#entries.get(key);
  }

  set(key, value) {
    if (this.#entries.has(key)) this.#entries.delete(key);
    this.#entries.set(key, value);
    while (this.#entries.size > this.#capacity) {
      const oldest = this.#entries.keys().next().value;
      this.#entries.delete(oldest);
    }
    return this;
  }

  delete(key) {
    return this.#entries.delete(key);
  }

  clear() {
    this.#entries.clear();
  }

  // Keys from least to most recently used.
  keys() {
    return [...this.#entries.keys()];
  }

  getOrCompute(key, compute) {
    if (this.#entries.has(key)) return this.get(key);
    this.misses += 1;
    const value = compute(key);
    this.set(key, value);
    return value;
  }
}
