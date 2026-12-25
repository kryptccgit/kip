// Tells the main process that the person types in a thread, so an agent that was closed opens while they write
// (runner.ahead). At the first letter, then now and then for as long as they type: it closes a minute after the last word of it.
const EVERY_MS = 15_000;
let last = '';
let at = 0;

/** Whether to say so now. `key`: the thread and what it runs on, so another model picked halfway is told at the next letter. */
export function typingDue(key: string, now = Date.now()): boolean {
  if (key === last && now - at < EVERY_MS) return false;
  last = key;
  at = now;
  return true;
}
