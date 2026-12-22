import { useEffect, useSyncExternalStore } from 'react';
import type { PlateBrief } from '@shared/types';

// Boilerplate in the window: the list of plates (names and sizes only; a plate's text is fetched when it is opened)
// and which plate's "use" dialog is open. Only the window changes plates, so it keeps the list itself.

let briefs: PlateBrief[] | null = null;
let asked = false;
let using: { id: string; tid?: string } | null = null;
const subs = new Set<() => void>();
const tell = (): void => subs.forEach((f) => f());
const subscribe = (f: () => void): (() => void) => {
  subs.add(f);
  return () => subs.delete(f);
};
const NONE: PlateBrief[] = [];

export function setPlates(list: PlateBrief[]): void {
  briefs = list;
  tell();
}
export function refreshPlates(): Promise<void> {
  asked = true;
  return window.krypt.plates.list().then(setPlates, () => setPlates([]));
}
export function usePlates(): PlateBrief[] {
  const v = useSyncExternalStore(subscribe, () => briefs);
  useEffect(() => {
    if (!asked) void refreshPlates();
  }, []);
  return v ?? NONE;
}
/** Open the dialog that uses a plate: in a new thread of a project, or (with `tid`) in the empty thread that is open. */
export function openPlate(id: string, tid?: string): void {
  using = { id, ...(tid ? { tid } : {}) };
  tell();
}
export function closePlate(): void {
  using = null;
  tell();
}
export const usePlateInUse = (): { id: string; tid?: string } | null => useSyncExternalStore(subscribe, () => using);

export const thousands = (n: number): string => (n >= 1000 ? (Math.round(n / 100) * 100).toLocaleString('en-US') : String(n));
