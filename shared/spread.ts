// Share new work: which of the AIs a person ticked a new thread starts on. Only ever asked when a thread begins.
import type { Head } from './headroom';

export interface ShareAi {
  id: string;
  head: Head;
  /** The breaker holds it, or nobody is signed in. */
  out?: boolean;
  /** Charges per use, with no plan behind it. */
  paid?: boolean;
  /** Threads at work on it now. Readings only move once a turn ends, so this is what spreads a burst of tasks. */
  busy: number;
  /** When a thread last began on it: breaks a tie, so no AI goes first. */
  last: number;
}

/** From here on an AI counts as nearly full. */
export const TIGHT = 0.9;

const tight = (a: ShareAi): boolean => (a.head.use ?? 0) >= TIGHT;
/** An AI that says nothing about its limits gets its turn: neither empty nor full. */
const use = (a: ShareAi): number => a.head.use ?? 0.5;

/** Out ones never. Plans, free and local ones with room, then ones that charge per use, then the least full. */
export function pickShare(list: ShareAi[]): ShareAi | null {
  const open = list.filter((a) => !a.out && !a.head.out);
  const room = open.filter((a) => !tight(a));
  const from = [room.filter((a) => !a.paid), room.filter((a) => a.paid)].find((l) => l.length);
  if (from) return [...from].sort((a, b) => a.busy - b.busy || use(a) - use(b) || a.last - b.last)[0];
  return [...open].sort((a, b) => use(a) - use(b) || a.busy - b.busy || a.last - b.last)[0] ?? null;
}
