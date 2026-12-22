// What the composer remembers in this window: the messages the person sent
// (for recall with the Up key), drafts they put aside (the stash) and what
// each message box holds unsent. All live in localStorage, so they survive
// a restart, and never leave the machine.

export interface SentEntry {
  tid: string;
  text: string;
  at: number;
}

export interface StashEntry {
  id: string;
  text: string;
  at: number;
}

const HISTORY_KEY = 'agent.history';
const STASH_KEY = 'agent.stash';
export const HISTORY_CAP = 200;
export const STASH_CAP = 50;
/** One very long message shouldn't fill the store: longer ones are not kept for recall. */
const MAX_ENTRY = 20_000;

function read<T>(key: string, ok: (x: unknown) => x is T): T[] {
  try {
    const raw = JSON.parse(localStorage.getItem(key) ?? '[]') as unknown;
    return Array.isArray(raw) ? raw.filter(ok) : [];
  } catch {
    return [];
  }
}

let diskTimer: ReturnType<typeof setTimeout> | undefined;
/** A moment later, once for several writes: Chromium has to have the value before it is told to put it on disk. */
function toDisk(): void {
  diskTimer ??= setTimeout(() => {
    diskTimer = undefined;
    void window.krypt.flushStorage().catch(() => undefined);
  }, 600);
}

function write(key: string, list: unknown[]): void {
  try {
    localStorage.setItem(key, JSON.stringify(list));
    toDisk();
  } catch {
    // Full or unavailable: recall and the stash just don't persist.
  }
}

const isSent = (x: unknown): x is SentEntry => !!x && typeof (x as SentEntry).text === 'string' && typeof (x as SentEntry).tid === 'string' && typeof (x as SentEntry).at === 'number';
const isStash = (x: unknown): x is StashEntry => !!x && typeof (x as StashEntry).text === 'string' && typeof (x as StashEntry).id === 'string' && typeof (x as StashEntry).at === 'number';

// ── Unsent text, by thread ─────────────────────────────────────────────────

const DRAFTS_KEY = 'agent.drafts';
export const DRAFTS_CAP = 50;
/** Characters over all of them: the window's store holds about five million, for everything. */
export const DRAFTS_CHARS = 1_000_000;

/** The unsent texts with this one in place, newest first. An empty text takes the thread's entry out. */
export function putDraft(list: SentEntry[], entry: SentEntry): SentEntry[] {
  const rest = list.filter((e) => e.tid !== entry.tid);
  if (!entry.text.trim()) return rest.length === list.length ? list : rest;
  let left = DRAFTS_CHARS;
  // One too long to keep is left out by itself: it must not take the others with it.
  return [entry, ...rest].slice(0, DRAFTS_CAP).filter((e) => e.text.length <= left && ((left -= e.text.length), true));
}

export const savedDrafts = (): SentEntry[] => read(DRAFTS_KEY, isSent);

/** Home's own box among them. */
export const HOME_BOX = 'home';
/** At the start: takes out the unsent text of threads that are gone (a removed project's, a side chat's). */
export function dropDrafts(threads: Array<{ id: string }>): void {
  for (const { tid } of savedDrafts()) if (tid !== HOME_BOX && !threads.some((t) => t.id === tid)) keepDraft(tid, '');
}

const unsaved = new Map<string, string>();
let saveTimer: ReturnType<typeof setTimeout> | undefined;
function flushDrafts(): void {
  clearTimeout(saveTimer);
  saveTimer = undefined;
  const was = savedDrafts();
  let list = was;
  for (const [tid, text] of unsaved) list = putDraft(list, { tid, text, at: Date.now() });
  unsaved.clear();
  if (list !== was) write(DRAFTS_KEY, list);
}

/** What a thread's box holds now, for the next start. Written a moment later, not at every key. Text only: files would fill the store. */
export function keepDraft(tid: string, text: string): void {
  unsaved.set(tid, text);
  saveTimer ??= setTimeout(flushDrafts, 400);
}
if (typeof window !== 'undefined') window.addEventListener?.('pagehide', flushDrafts);

/** The sent messages with one more, oldest first: no back-to-back repeat in a thread, capped. */
export function addSent(list: SentEntry[], entry: SentEntry, cap = HISTORY_CAP): SentEntry[] {
  const text = entry.text.trim();
  if (!text || text.length > MAX_ENTRY) return list;
  // The same message sent again from the same thread moves to the end instead of being kept twice.
  const rest = list.filter((e) => !(e.tid === entry.tid && e.text === text));
  return [...rest, { ...entry, text }].slice(-cap);
}

/**
 * What Up steps through, first step first: this thread's messages, newest
 * first, then every other thread's, newest first, each text once.
 */
export function recallOrder(list: SentEntry[], tid: string): string[] {
  // Newest first. The list is kept oldest first, so two entries with the same time go by their place in it.
  const newest = list
    .map((e, i) => ({ e, i }))
    .sort((a, b) => b.e.at - a.e.at || b.i - a.i)
    .map((x) => x.e);
  const out: string[] = [];
  const seen = new Set<string>();
  for (const e of [...newest.filter((x) => x.tid === tid), ...newest.filter((x) => x.tid !== tid)]) {
    if (seen.has(e.text)) continue;
    seen.add(e.text);
    out.push(e.text);
  }
  return out;
}

export const sentHistory = (): SentEntry[] => read(HISTORY_KEY, isSent);

/** A message was sent: keep it for recall. */
export function rememberSent(tid: string, text: string): void {
  write(HISTORY_KEY, addSent(sentHistory(), { tid, text, at: Date.now() }));
}

export const recallList = (tid: string): string[] => recallOrder(sentHistory(), tid);

/**
 * A recall under way in a message box: the list being stepped through, where in it (-1: the draft the
 * person had), that draft, and the text recall last put in the box. Once the person edits the box it no
 * longer holds `shown`, and the recall is over.
 */
export interface Recall {
  list: string[];
  idx: number;
  draft: string;
  shown: string;
}

/**
 * One press of the earlier (-1) or later (1) key in a message box. Null: the key is not recall's, so
 * the caret moves as usual. Otherwise the recall as it stands after the press; put its `shown` in the
 * box when `changed` (at the oldest message nothing changes, but the key is still spent).
 *
 * Earlier starts with the box empty or the caret on the first line, and saves what was in the box as
 * the draft that later ends at. While the box still holds what recall put there, with the caret at the
 * end where recall left it, both keys keep stepping; a caret moved into the text walks its lines first.
 */
export function recallStep(cur: Recall | null, dir: -1 | 1, box: { text: string; start: number; end: number }, history: () => string[]): { next: Recall; changed: boolean } | null {
  if (box.start !== box.end) return null;
  const { text, start: pos } = box;
  const r = cur && cur.shown === text ? cur : null;
  const parked = !!r && r.idx >= 0 && pos === text.length;
  if (dir === -1) {
    if (!parked && text.slice(0, pos).includes('\n')) return null;
    // What is in the box already is not worth stepping onto.
    const state = r ?? { list: history().filter((x) => x !== text.trim()), idx: -1, draft: text, shown: text };
    if (state.idx + 1 >= state.list.length) return state.idx >= 0 ? { next: state, changed: false } : null;
    const idx = state.idx + 1;
    return { next: { ...state, idx, shown: state.list[idx] }, changed: true };
  }
  if (!r || r.idx < 0) return null;
  if (!parked && text.slice(pos).includes('\n')) return null;
  const idx = r.idx - 1;
  return { next: { ...r, idx, shown: idx < 0 ? r.draft : r.list[idx] }, changed: true };
}

// ── The stash ─────────────────────────────────────────────────────────────

const listeners = new Set<() => void>();
let cache: StashEntry[] | null = null;

/** Stashed drafts, newest first. The same array until it changes (for useSyncExternalStore). */
export function stashed(): StashEntry[] {
  if (!cache) cache = read(STASH_KEY, isStash).sort((a, b) => b.at - a.at);
  return cache;
}

function saveStash(list: StashEntry[]): void {
  cache = list;
  write(STASH_KEY, list);
  listeners.forEach((l) => l());
}

export function subscribeStash(cb: () => void): () => void {
  listeners.add(cb);
  return () => {
    listeners.delete(cb);
  };
}

/** The stash with one more draft on top; a draft already in it moves up. */
export function addStash(list: StashEntry[], entry: StashEntry, cap = STASH_CAP): StashEntry[] {
  if (!entry.text.trim()) return list;
  return [entry, ...list.filter((e) => e.text !== entry.text)].slice(0, cap);
}

let seq = 0;
export function stash(text: string): void {
  const now = Date.now();
  saveStash(addStash(stashed(), { id: `${now.toString(36)}-${(seq++).toString(36)}`, text, at: now }));
}

/** Take a stashed draft out (to put it back in the composer, or to throw it away). */
export function unstash(id: string): StashEntry | undefined {
  const list = stashed();
  const hit = list.find((e) => e.id === id);
  if (hit) saveStash(list.filter((e) => e.id !== id));
  return hit;
}
