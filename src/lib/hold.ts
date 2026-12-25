const holds = new Set<() => boolean>();
/** Keep the window's page from being unloaded (lib/rest.ts) while `why` says so: for what a module holds in memory only. Returns the way to take it back. */
export function hold(why: () => boolean): () => void {
  holds.add(why);
  return () => void holds.delete(why);
}
export const held = (): boolean => [...holds].some((why) => why());

// Small things worth having again that nobody would call unsaved: they do not keep the page, they go along to the next one.
const KEY = 'kip.along';
const along = new Map<string, Map<string, unknown>>();
let from: Record<string, Array<[string, unknown]>> | null = null;
function left(): NonNullable<typeof from> {
  try {
    from ??= JSON.parse(localStorage.getItem(KEY) ?? '{}') as NonNullable<typeof from>;
    localStorage.removeItem(KEY);
  } catch {
    from ??= {};
  }
  return from;
}
/** A map of a module that is there again when the window was unloaded in the tray and is opened. Plain values only. */
export function goesAlong<V>(name: string): Map<string, V> {
  const m = new Map((left()[name] ?? []) as Array<[string, V]>);
  along.set(name, m);
  return m;
}
export function packAlong(): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(Object.fromEntries([...along].map(([name, m]) => [name, [...m]]))));
  } catch {
    /* no room: the next page starts without them */
  }
}
/** The app was started anew: what an unloaded page left before that is of no use. */
export const dropAlong = (): void => along.forEach((m) => m.clear());
