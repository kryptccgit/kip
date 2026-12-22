/** How long a free model took to say or do something, on this person's own requests: a running average. */
export interface Pace {
  ms: number;
  n: number;
  at: number;
}

const SLOW_MS = 15_000;
/** A slow model is tried in its place again after this: services speed up and slow down over a day. */
const FORGET_MS = 30 * 60_000;

export function paced(was: Pace | undefined, ms: number, now: number): Pace {
  if (!was || now - was.at > FORGET_MS) return { ms, n: 1, at: now };
  return { ms: was.ms * 0.6 + ms * 0.4, n: was.n + 1, at: now };
}

const slow = (p: Pace | undefined, now: number): boolean => !!p && p.n >= 2 && p.ms > SLOW_MS && now - p.at <= FORGET_MS;

/**
 * Models that keep taking long go behind the others, in the order given otherwise: one slow answer changes nothing, two
 * do. When every one is slow the quickest comes first.
 */
export function slowLast<T extends { id: string }>(list: T[], pace: (id: string) => Pace | undefined, now: number): T[] {
  const late = list.filter((r) => slow(pace(r.id), now));
  return [...list.filter((r) => !late.includes(r)), ...late.sort((a, b) => pace(a.id)!.ms - pace(b.id)!.ms)];
}
