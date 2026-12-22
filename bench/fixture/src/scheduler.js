// Schedulers give the event queue its idea of time. The real one wraps the
// timers; the manual one only moves when told to, for tests and replays.

export const realScheduler = {
  now: () => Date.now(),
  setTimeout: (fn, ms) => setTimeout(fn, ms),
  clearTimeout: (handle) => clearTimeout(handle),
};

export class ManualScheduler {
  #now;
  #timers = [];
  #nextId = 1;

  constructor(start = 0) {
    this.#now = start;
  }

  now() {
    return this.#now;
  }

  setTimeout(fn, ms = 0) {
    const id = this.#nextId++;
    this.#timers.push({ id, at: this.#now + Math.max(0, ms), fn });
    return id;
  }

  clearTimeout(id) {
    this.#timers = this.#timers.filter((timer) => timer.id !== id);
  }

  get pending() {
    return this.#timers.length;
  }

  // Runs every timer due within `ms`, earliest first (ties in the order they
  // were set), moving the clock to each one as it fires.
  advance(ms) {
    const until = this.#now + ms;
    for (;;) {
      const due = this.#timers
        .filter((timer) => timer.at <= until)
        .sort((a, b) => a.at - b.at || a.id - b.id)[0];
      if (!due) break;
      this.#timers = this.#timers.filter((timer) => timer !== due);
      this.#now = due.at;
      due.fn();
    }
    this.#now = until;
  }
}
