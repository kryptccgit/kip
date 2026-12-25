import { KIP, type ThreadMeta } from '@shared/types';

// What the widgets work out without the page: tested in tests/widgets.test.ts.

export const greeting = (hour: number): string => (hour >= 5 && hour < 12 ? 'Good morning' : hour >= 12 && hour < 18 ? 'Good afternoon' : hour >= 18 && hour < 23 ? 'Good evening' : 'Still up?');

// ── Calendar ──

export interface Day {
  y: number;
  /** 0 is January. */
  m: number;
  d: number;
  /** False on the days before and after the month that fill its weeks. */
  own: boolean;
}
/** A month as six weeks, always six, so the grid keeps its height. `first`: the week's first day, 0 for Sunday. */
export function monthGrid(year: number, month: number, first: number): Day[][] {
  const lead = (new Date(year, month, 1).getDay() - first + 7) % 7;
  return Array.from({ length: 6 }, (_, w) =>
    Array.from({ length: 7 }, (_, i) => {
      const at = new Date(year, month, 1 - lead + w * 7 + i);
      return { y: at.getFullYear(), m: at.getMonth(), d: at.getDate(), own: at.getMonth() === month };
    }),
  );
}
/** The locale's first day of the week, 0 for Sunday. Monday where the engine doesn't say. */
export function firstDay(locale: string): number {
  try {
    const l = new Intl.Locale(locale) as Intl.Locale & { weekInfo?: { firstDay: number }; getWeekInfo?: () => { firstDay: number } };
    return ((l.getWeekInfo?.() ?? l.weekInfo)?.firstDay ?? 1) % 7;
  } catch {
    return 1;
  }
}

// ── To do: "0|text" is open, "1|text" is done ──

export interface Todo {
  done: boolean;
  text: string;
}
export const MAX_TODOS = 100;
export const readTodos = (items: readonly string[]): Todo[] => items.map((s) => (/^[01]\|/.test(s) ? { done: s[0] === '1', text: s.slice(2) } : { done: false, text: s }));
export const writeTodos = (list: readonly Todo[]): string[] => list.map((t) => `${t.done ? 1 : 0}|${t.text}`);
/** One moved to another's place. The same list when there is nowhere to go. */
export function moved<T>(list: T[], from: number, to: number): T[] {
  if (from === to || from < 0 || to < 0 || from >= list.length || to >= list.length) return list;
  const out = [...list];
  out.splice(to, 0, ...out.splice(from, 1));
  return out;
}

// ── Links: "name|https://…" ──

export interface Link {
  name: string;
  url: string;
}
/** An address the app opens (main's open:external): https anywhere, http on this computer only. Else a sentence saying why not. */
export function linkUrl(raw: string): { url: string } | { error: string } {
  const s = raw.trim();
  if (!s) return { error: 'Type an address.' };
  const local = /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?([/?#]|$)/i;
  const full = /^[a-z][a-z0-9+.-]*:\/\//i.test(s) ? s : `${local.test(s) ? 'http' : 'https'}://${s}`;
  let u: URL;
  try {
    u = new URL(full);
  } catch {
    return { error: 'That is not a web address.' };
  }
  // A name before an @ hides where a link goes.
  if (!/^https?:$/.test(u.protocol) || !u.hostname || u.username || u.password || /\s/.test(s)) return { error: 'That is not a web address.' };
  if (u.protocol === 'http:' && !['localhost', '127.0.0.1', '[::1]'].includes(u.hostname)) return { error: 'Use an https address. Plain http opens only for this computer.' };
  return { url: u.href };
}
export const hostOf = (url: string): string => new URL(url).host.replace(/^www\./, '');
/** As long as one entry of a list may be (cleanOpts in shared/profile.ts): the rest would be cut off, and lead elsewhere. */
const MAX_ITEM = 2000;
export function makeLink(name: string, raw: string): { item: string } | { error: string } {
  const r = linkUrl(raw);
  if ('error' in r) return r;
  const item = `${name.replace(/\|/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 60) || hostOf(r.url)}|${r.url}`;
  return item.length > MAX_ITEM ? { error: 'That address is too long.' } : { item };
}
export function readLink(item: string): Link | null {
  const i = item.indexOf('|');
  const r = linkUrl(i < 0 ? item : item.slice(i + 1));
  return 'error' in r ? null : { name: (i > 0 && item.slice(0, i).trim()) || hostOf(r.url), url: r.url };
}

// ── App pages ──

/** Room between two buttons, in px. */
export const PAGE_GAP = 6;
/** One button with its name under the icon. */
const PAGE_TALL = 52;
/** How many columns the page buttons take in this box, and whether their names fit: all in sight where that can be, with no hole in the last row. */
export function pageFit(n: number, w: number, h: number): { cols: number; row: number; names: boolean } {
  const across = (min: number): number => Math.min(Math.max(1, n), Math.max(1, Math.floor((w + PAGE_GAP) / (min + PAGE_GAP))));
  for (const [min, tall, names] of [[74, PAGE_TALL, true], [60, PAGE_TALL, true], [36, 32, false]] as const) {
    const most = across(min);
    if (names && h < tall) continue;
    const row = Math.min(tall, h);
    let best = 0;
    let holes = Infinity;
    for (let c = most; c >= Math.ceil(most / 2); c--) {
      const rows = Math.ceil(n / c);
      if (rows * row + (rows - 1) * PAGE_GAP > h || c * rows - n >= holes) continue;
      best = c;
      holes = c * rows - n;
    }
    if (best) return { cols: best, row, names };
  }
  // More than fit either way: these scroll.
  return { cols: across(74), row: PAGE_TALL, names: true };
}

// ── Threads ──

export type Which = 'recent' | 'pinned' | 'unread' | 'working' | 'project';
export const WHICH: Which[] = ['recent', 'pinned', 'unread', 'working', 'project'];
type Row = Pick<ThreadMeta, 'id' | 'projectId' | 'updatedAt'> & Partial<Pick<ThreadMeta, 'side' | 'settledAt' | 'snoozeUntil' | 'scan' | 'pinned' | 'unread'>>;
/** The person's own threads, newest first: no side chats, none put away, none of Kip's. */
export function pickThreads<T extends Row>(threads: T[], which: Which, o: { running: Record<string, boolean>; project: string; count: number; now: number }): T[] {
  const want = (t: T): boolean => (which === 'pinned' ? !!t.pinned : which === 'unread' ? !!t.unread : which === 'working' ? !!o.running[t.id] : which === 'project' ? t.projectId === o.project : true);
  return threads
    .filter((t) => !t.side && !t.settledAt && !t.scan && t.projectId !== KIP && !(t.snoozeUntil && t.snoozeUntil > o.now) && want(t))
    .sort((a, b) => b.updatedAt - a.updatedAt)
    .slice(0, o.count);
}

// ── Times and numbers ──

/** When something comes: a time today, a day and time this week, a date after that. */
export function whenNext(at: number, now: number, locale?: string): string {
  if (at <= now) return 'due';
  const a = new Date(at);
  const midnight = new Date(now);
  midnight.setHours(0, 0, 0, 0);
  const days = Math.floor((at - midnight.getTime()) / 86_400_000);
  const time = a.toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' });
  if (a.toDateString() === new Date(now).toDateString()) return time;
  return days < 7 ? `${a.toLocaleDateString(locale, { weekday: 'short' })} ${time}` : a.toLocaleDateString(locale, { month: 'short', day: 'numeric' });
}
/** The top of an axis: the next round number, so its half is one too. */
export function niceMax(m: number): number {
  if (!(m > 0)) return 1;
  const p = 10 ** Math.floor(Math.log10(m));
  return [1, 2, 4, 5, 10].map((k) => k * p).find((x) => x >= m) ?? m;
}
export const clamp = (n: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, n));

// ── Focus timer ──

export interface Turn {
  phase: 'work' | 'rest';
  /** Milliseconds left while it stands. null: the whole phase. */
  left: number | null;
  /** When it ends, while it runs. */
  ends: number | null;
}
export interface Lengths {
  /** Minutes. A rest of 0 is no break. */
  work: number;
  rest: number;
}
export const FRESH: Turn = { phase: 'work', left: null, ends: null };
export const fullOf = (t: Turn, l: Lengths): number => (t.phase === 'work' ? l.work : l.rest) * 60_000;
export const leftOf = (t: Turn, l: Lengths, now: number): number => (t.ends !== null ? Math.max(0, t.ends - now) : Math.min(t.left ?? Infinity, fullOf(t, l)));
export const startTurn = (t: Turn, l: Lengths, now: number): Turn => (t.ends !== null ? t : { ...t, ends: now + leftOf(t, l, now), left: null });
export const pauseTurn = (t: Turn, l: Lengths, now: number): Turn => (t.ends === null ? t : { ...t, left: leftOf(t, l, now), ends: null });
/** On to the other phase, still running if it was. */
export function skipTurn(t: Turn, l: Lengths, now: number): Turn {
  const next: Turn = { phase: t.phase === 'work' && l.rest > 0 ? 'rest' : 'work', left: null, ends: null };
  return t.ends === null ? next : startTurn(next, l, now);
}
/** What time did to it. Work goes over into its break; after the break it waits. A computer that slept may have passed both. */
export function advance(t: Turn, l: Lengths, now: number): { turn: Turn; ended: Turn['phase'] | null } {
  let turn = t;
  let ended: Turn['phase'] | null = null;
  while (turn.ends !== null && now >= turn.ends) {
    ended = turn.phase;
    turn = turn.phase === 'work' && l.rest > 0 ? { phase: 'rest', left: null, ends: turn.ends + l.rest * 60_000 } : FRESH;
  }
  return { turn, ended };
}
export const mmss = (ms: number): string => {
  const s = Math.ceil(ms / 1000);
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
};

// ── What is typed, against what comes back from main ──

/** A save that never comes back (main cut it short, say) stops holding others off after this. */
const LOST_MS = 3000;
/**
 * A value being edited here while its saved copy travels to main and back. What is on screen wins until the last save
 * is back: an earlier one arriving in the middle of a word must not undo the rest of it.
 */
export class Kept<T> {
  private dirty = false;
  private waiting: { v: string; at: number } | null = null;
  constructor(public value: T) {}
  change(v: T): void {
    this.value = v;
    this.dirty = true;
  }
  /** What to save now, once. */
  take(now: number): { value: T } | null {
    if (!this.dirty) return null;
    this.dirty = false;
    this.waiting = { v: JSON.stringify(this.value), at: now };
    return { value: this.value };
  }
  /** The saved copy changed. True: what is on screen follows it. */
  back(v: T, now: number): boolean {
    if (this.dirty) return false;
    const s = JSON.stringify(v);
    if (this.waiting) {
      if (s !== this.waiting.v && now - this.waiting.at < LOST_MS) return false;
      this.waiting = null;
    }
    if (s === JSON.stringify(this.value)) return false;
    this.value = v;
    return true;
  }
}
