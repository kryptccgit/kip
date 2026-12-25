// Cache fit (Plugins, Spend less): the cache length for a thread on Claude itself, picked from how the person has
// paused in that thread so far. A cache kept for an hour costs twice the input price to write, one kept for five
// minutes a quarter more. The hour only pays back when the person comes back between five minutes and an hour later:
// sooner, both are still warm; later, both are gone. So a thread whose pauses almost never fall in that band is
// cheaper on five minutes, and one where they do is cheaper on the hour. Break-even is about 3% of pauses in the band
// (docs/token-saving-research.md).
//
// Read when a session starts, from the thread's own items. Too little history: no pick, and the person's own setting
// (or Claude Code's choice) stands.

import type { Item } from '../shared/types';

const MIN_PAUSES = 8;
const LAST = 40;
const BAND = { from: 5 * 60_000, to: 60 * 60_000 };
const BREAK_EVEN = 0.03;

/** How long the person waited before each of their messages: from the end of the turn before it. */
export function pauses(items: readonly Item[]): number[] {
  const out: number[] = [];
  let start = 0;
  let worked = 0;
  for (const it of items) {
    if (it.kind === 'result') worked += Math.max(0, it.durationMs || 0);
    else if (it.kind === 'user') {
      if (start) out.push(Math.max(0, it.at - start - worked));
      start = it.at;
      worked = 0;
    }
  }
  return out.slice(-LAST);
}

export function pick(items: readonly Item[]): { ttl: '5m' | '1h'; pauses: number; inBand: number } | null {
  const p = pauses(items);
  if (p.length < MIN_PAUSES) return null;
  const inBand = p.filter((ms) => ms > BAND.from && ms < BAND.to).length;
  return { ttl: inBand / p.length <= BREAK_EVEN ? '5m' : '1h', pauses: p.length, inBand };
}
