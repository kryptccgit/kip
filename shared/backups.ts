// Which of the person's backups (settings.failover) a thread moves to, and what it waits for with nowhere to go.
import type { OutWhy } from './out';

/** Keys are provider::model; an agent's is `agent::`. Null: nowhere to go. */
export function pickBackup(
  list: string[],
  o: {
    /** What the thread is on now. */
    from: string;
    /** What it already ran out on, or moved to, since its last good turn. */
    tried: Set<string>;
    /** The limit is the account's, not one model's. */
    accountWide: boolean;
    /** Two accounts of one service (shared/accounts.ts): the person switches those by hand, so no thread moves between them. */
    other(a: string, b: string): boolean;
    /** Set up, on, and allowed for this thread. */
    ok(key: string): boolean;
    /** Out now: until a time its service gave, or by a guess. Null: not out. */
    out(key: string): 'known' | 'guess' | null;
  },
): string | null {
  const pid = (k: string): string => (k.includes('::') ? k.slice(0, k.indexOf('::')) : 'claude');
  const been = [o.from, ...o.tried].map(pid);
  const can = list.filter((k) => !o.tried.has(k) && o.ok(k) && !(o.accountWide && pid(k) === pid(o.from)) && !been.some((b) => o.other(b, pid(k))));
  // With all of them out, the first whose mark is only a guess: that one may be over. One out until a known time could only
  // refuse, and the thread would have lost its session for it.
  return can.find((k) => !o.out(k)) ?? can.find((k) => o.out(k) === 'guess') ?? null;
}

/** Longer than this no thread waits. */
export const MAX_WAIT_MS = 8 * 24 * 3600_000;
/** A busy service is back in minutes: the model it stands in for is waited for only when that one is as near. */
const SOON_MS = 10 * 60_000;
/** Two resets this close are one. */
const SAME_MS = 60_000;

/** When something is back. `key`: the provider::model the thread goes on with. */
export interface WaitEnd {
  until: number;
  key: string;
  free?: true;
}
/**
 * What a thread with nowhere to go waits for: whatever is back first, and on a tie the model it came from. Null: nothing
 * with a known end. `back`: the model it left for a backup. `own`: the one it is on. `free`: the next free model.
 */
export function waitFor(why: OutWhy, now: number, o: { back?: WaitEnd | null; own?: WaitEnd | null; free?: WaitEnd | null }): WaitEnd | null {
  const busy = why === 'rate' || why === 'overloaded';
  const ends = [busy && o.back && o.back.until - now > SOON_MS ? null : o.back, o.own, o.free].filter((x): x is WaitEnd => !!x && x.until - now <= MAX_WAIT_MS);
  const first = Math.min(...ends.map((x) => x.until));
  return ends.find((x) => x.until <= first + SAME_MS) ?? null;
}
