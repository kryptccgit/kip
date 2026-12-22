import { useEffect, useSyncExternalStore } from 'react';
import type { RepingView } from '@shared/types';

// Repings in the window: the list of runs, kept current by main (repings:changed).

let runs: RepingView[] | null = null;
let asked = false;
const subs = new Set<() => void>();
const NONE: RepingView[] = [];
const subscribe = (f: () => void): (() => void) => {
  subs.add(f);
  return () => subs.delete(f);
};
export function setRepings(list: RepingView[]): void {
  runs = list;
  subs.forEach((f) => f());
}
function begin(): void {
  if (asked) return;
  asked = true;
  window.krypt.repings.on(setRepings);
  void window.krypt.repings.list().then(setRepings, () => setRepings([]));
}
export function useRepings(): RepingView[] {
  const v = useSyncExternalStore(subscribe, () => runs);
  useEffect(begin, []);
  return v ?? NONE;
}
/** Runs that are going or wait on the person, for the rail's dot. */
export const repingDot = (list: RepingView[]): string | null => (list.some((r) => r.status === 'asked') ? 'bg-amber-400' : list.some((r) => r.status !== 'done' && r.status !== 'paused') ? 'bg-emerald-400' : null);
