import type { Item, ThreadMeta } from './types';

type Meta = Pick<ThreadMeta, 'createdAt' | 'scan' | 'startedBy' | 'crew' | 'reping' | 'reviewOf' | 'unattended' | 'compare' | 'imported'>;

/** Threads whose messages the app, Kip or another thread wrote. Of a compared set, one counts: it was one message. */
const notTheirs = (m: Meta): boolean => !!(m.scan || m.startedBy || m.crew || m.reping || m.reviewOf || m.unattended || (m.compare && m.compare.n > 1));

/** Messages the person typed, by day, from the threads that are kept. A copied thread's are counted once, and an imported one's only from when it came here. */
export function typedDays(threads: Array<{ meta: Meta; items: () => readonly Item[] }>, day: (ms: number) => string): Record<string, number> {
  const seen = new Set<string>();
  const out: Record<string, number> = {};
  for (const { meta, items } of threads) {
    if (notTheirs(meta)) continue;
    for (const i of items()) {
      if (i.kind !== 'user' || i.machine || seen.has(i.id) || (meta.imported && i.at < meta.createdAt)) continue;
      seen.add(i.id);
      out[day(i.at)] = (out[day(i.at)] ?? 0) + 1;
    }
  }
  return out;
}

export const sum = (days: Record<string, number>, from = ''): number => Object.entries(days).reduce((n, [d, v]) => (d >= from ? n + v : n), 0);
