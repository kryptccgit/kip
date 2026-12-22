// Lean page reads (Settings, Token use): how much of a web page one read hands back, for the Chrome tools and the
// preview tools alike. A page read stays in the conversation and is read again on every later step, and most of a
// read is not what the agent came for: the list of every link and button on the page was the largest part.
//
// Three sizes (`settings.pageRead`), and `about` on both read tools whatever the size: only the passages of the
// page's text that hold some words. Plain text matching in the app, no model call, so it costs nothing and works the
// same on every model.

import * as store from './store';

export type PageRead = 'full' | 'lean' | 'tight';

export const level = (): PageRead => {
  const v = store.settings().pageRead;
  return v === 'full' || v === 'tight' ? v : 'lean';
};

/**
 * What one read carries at each size: characters of page text, and how many of the page's links, buttons and fields.
 * `full` is what each tool gave before there was a size (`text` 0: the tool's own old default).
 */
const CAPS: Record<PageRead, { text: number; elements: number }> = { full: { text: 0, elements: 200 }, lean: { text: 4000, elements: 60 }, tight: { text: 2500, elements: 30 } };
export const caps = (): { text: number; elements: number } => CAPS[level()];

/** With `about`, the tools take this much of the page to look through. */
export const SEARCHED = 40_000;

const STOP = new Set(['the', 'and', 'for', 'with', 'that', 'this', 'from', 'are', 'was', 'what', 'how', 'who', 'why', 'when', 'where', 'which', 'does', 'did', 'has', 'have', 'its', 'into', 'about', 'page', 'find', 'any', 'all', 'not', 'but', 'you', 'your', 'can', 'will']);
const wordsOf = (q: string): string[] => [...new Set(q.toLowerCase().split(/[^\p{L}\p{N}.$%#@+-]+/u).filter((w) => w.length > 2 && !STOP.has(w)))];

/** A page's text in pieces small enough to pick from: its own lines where it has them, sentences where it is one run. */
function pieces(text: string): string[] {
  const lines = text.split(/\n+/).map((l) => l.trim()).filter(Boolean);
  const out: string[] = [];
  for (const l of lines) {
    if (l.length <= 500) out.push(l);
    else {
      let cur = '';
      for (const s of l.split(/(?<=[.!?])\s+/)) {
        if (cur && cur.length + s.length > 400) {
          out.push(cur);
          cur = '';
        }
        cur = cur ? `${cur} ${s}` : s;
        // A run with no sentence ends (a table flattened to one line) is cut by size.
        while (cur.length > 600) {
          out.push(cur.slice(0, 500));
          cur = cur.slice(500);
        }
      }
      if (cur) out.push(cur);
    }
  }
  return out;
}

/**
 * The passages of a page's text that hold the words asked about, in the page's order, best matches first when they
 * don't all fit. Each comes with the piece before it (often its heading) and the one after.
 */
export function passages(text: string, about: string, budget: number): { text: string; hits: number; shown: number; words: string[] } {
  const words = wordsOf(about);
  const all = pieces(text);
  if (!words.length || !all.length) return { text: '', hits: 0, shown: 0, words };
  const score = all.map((p) => {
    const t = p.toLowerCase();
    return words.filter((w) => t.includes(w)).length;
  });
  const hits = score.filter((s) => s > 0).length;
  if (!hits) return { text: '', hits: 0, shown: 0, words };
  const order = score.map((s, i) => ({ s, i })).filter((x) => x.s > 0).sort((a, b) => b.s - a.s || a.i - b.i);
  const want = new Set<number>();
  let used = 0;
  let shown = 0;
  for (const { i } of order) {
    const around = [i - 1, i, i + 1].filter((k) => k >= 0 && k < all.length && !want.has(k));
    const cost = around.reduce((n, k) => n + all[k].length + 1, 0);
    if (used + cost > budget && shown) continue;
    for (const k of around) want.add(k);
    used += cost;
    shown++;
    if (used >= budget) break;
  }
  const out: string[] = [];
  let last = -1;
  for (const k of [...want].sort((a, b) => a - b)) {
    if (last >= 0 && k > last + 1) out.push('[…]');
    else if (last < 0 && k > 0) out.push('[…]');
    out.push(all[k]);
    last = k;
  }
  if (last < all.length - 1) out.push('[…]');
  return { text: out.join('\n').slice(0, budget + 600), hits, shown, words };
}

/** The elements a read lists: the ones on screen first, up to the size's count. `rest`: how many were left out. */
export function elements<T extends { inView?: boolean }>(all: T[], narrowed: boolean): { list: T[]; rest: number } {
  const most = caps().elements;
  if (narrowed || all.length <= most) return { list: all, rest: 0 };
  // Keep the page's order: the numbers the agent clicks by are in it.
  const keep = new Set<T>();
  for (const e of all) if (e.inView && keep.size < most) keep.add(e);
  for (const e of all) if (keep.size < most) keep.add(e);
  const list = all.filter((e) => keep.has(e));
  return { list, rest: all.length - list.length };
}

/** The lines of a numbered element list that hold some words (the preview's list is text already). */
export function matching(list: string[], find: string): string[] {
  const words = find.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return list;
  return list
    .map((l) => ({ l, s: words.filter((w) => l.toLowerCase().includes(w)).length }))
    .filter((x) => x.s > 0)
    .sort((a, b) => b.s - a.s)
    .map((x) => x.l)
    .slice(0, 40);
}
