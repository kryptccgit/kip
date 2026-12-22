import { ValidationError } from './errors.js';
import { realScheduler } from './scheduler.js';

// Delivers events to a handler. Events with the same key are handled one at a
// time, in the order they were pushed; different keys don't wait for each
// other. A handler that throws (or rejects) gets the event again after a
// backoff, up to `maxAttempts` tries; then the event goes to the dead letters
// and the key moves on.
export class EventQueue {
  #handler;
  #scheduler;
  #maxAttempts;
  #backoffMs;
  #lanes = new Map();
  #running = new Set();
  #dead = [];
  #handled = [];
  #seq = 0;

  constructor({ handler, scheduler = realScheduler, maxAttempts = 3, backoffMs = 1000 } = {}) {
    if (typeof handler !== 'function') throw new ValidationError('EventQueue needs a handler');
    this.#handler = handler;
    this.#scheduler = scheduler;
    this.#maxAttempts = maxAttempts;
    this.#backoffMs = backoffMs;
  }

  // Delay before try number `attempt + 1`: doubles each time.
  backoff(attempt) {
    return this.#backoffMs * 2 ** (attempt - 1);
  }

  push({ key, type, payload = null }) {
    if (!key || !type) throw new ValidationError('an event needs a key and a type');
    const event = { id: ++this.#seq, key, type, payload, attempts: 0 };
    let lane = this.#lanes.get(key);
    if (!lane) {
      lane = { key, items: [], busy: false, waiting: null };
      this.#lanes.set(key, lane);
    }
    lane.items.push(event);
    if (!lane.busy) this.#start(lane);
    return event.id;
  }

  #start(lane) {
    const run = this.#drive(lane);
    this.#running.add(run);
    run.finally(() => this.#running.delete(run));
  }

  async #drive(lane) {
    lane.busy = true;
    while (lane.items.length > 0) {
      const event = lane.items.shift();
      event.attempts += 1;
      try {
        await this.#handler({ id: event.id, key: event.key, type: event.type, payload: event.payload, attempt: event.attempts });
        this.#handled.push({ id: event.id, key: event.key, type: event.type, attempts: event.attempts });
      } catch (error) {
        if (event.attempts < this.#maxAttempts) {
          lane.waiting = event;
          this.#scheduler.setTimeout(() => {
            lane.waiting = null;
            lane.items.unshift(event);
            this.#start(lane);
          }, this.backoff(event.attempts));
          return;
        }
        this.#dead.push({ id: event.id, key: event.key, type: event.type, attempts: event.attempts, error: String(error?.message ?? error) });
      }
    }
    lane.busy = false;
  }

  // Events still waiting (queued or between tries), per key or overall.
  pending(key) {
    const count = (lane) => (lane ? lane.items.length + (lane.waiting ? 1 : 0) : 0);
    if (key !== undefined) return count(this.#lanes.get(key));
    let total = 0;
    for (const lane of this.#lanes.values()) total += count(lane);
    return total;
  }

  handled() {
    return this.#handled.map((entry) => ({ ...entry }));
  }

  deadLetters() {
    return this.#dead.map((entry) => ({ ...entry }));
  }

  // Resolves once no handler is running. Retries that are waiting on the
  // scheduler don't count: advance the scheduler to let them run.
  async idle() {
    while (this.#running.size > 0) {
      await Promise.allSettled([...this.#running]);
    }
  }
}
