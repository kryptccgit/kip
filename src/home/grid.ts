import { COLS, MAX_ROWS, ROW } from '@shared/profile';

// The home canvas in numbers: columns and rows only, no pixels and no DOM (tests/homegrid.test.ts).

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}
/** A line shown while something lines up. axis x: a vertical line at column `at`, from row `from` to row `to`. */
export interface Guide {
  axis: 'x' | 'y';
  at: number;
  from: number;
  to: number;
}
export type Handle = 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w' | 'nw';
export const HANDLES: Handle[] = ['n', 'ne', 'e', 'se', 's', 'sw', 'w', 'nw'];
/** The tallest a widget may be, as cleanWidget has it. */
export const MAX_H = 60;
/** How near (in cells) an edge has to come to another's before it goes there and not to the nearest cell. */
const PULL = 0.75;

const clamp = (v: number, lo: number, hi: number): number => Math.min(Math.max(lo, hi), Math.max(lo, v));
/** Math.round without a minus zero. */
const whole = (v: number): number => Math.round(v) + 0;

export const boxOf = (b: Box): Box => ({ x: b.x, y: b.y, w: b.w, h: b.h });
export const same = (a: Box, b: Box): boolean => a.x === b.x && a.y === b.y && a.w === b.w && a.h === b.h;
export const hits = (a: Box, b: Box): boolean => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
export const clampBox = (b: Box): Box => {
  const w = clamp(b.w, 1, COLS);
  const h = clamp(b.h, 1, MAX_H);
  return { x: clamp(b.x, 0, COLS - w), y: clamp(b.y, 0, MAX_ROWS - h), w, h };
};

/** The box around all of them. */
export function bounds(list: Box[]): Box {
  if (!list.length) return { x: 0, y: 0, w: 0, h: 0 };
  const x = Math.min(...list.map((b) => b.x));
  const y = Math.min(...list.map((b) => b.y));
  return { x, y, w: Math.max(...list.map((b) => b.x + b.w)) - x, h: Math.max(...list.map((b) => b.y + b.h)) - y };
}

/** How far a group may really go: it stops as one at the edges, so its parts keep their places to each other. */
export function moveBy(list: Box[], dx: number, dy: number): { dx: number; dy: number } {
  const b = bounds(list);
  return { dx: clamp(dx, -b.x, COLS - b.x - b.w) + 0, dy: clamp(dy, -b.y, MAX_ROWS - b.y - b.h) + 0 };
}

/** One axis of a box, start and length, and the same axis of everything it can line up with. */
type Span = [start: number, size: number];
const spans = (list: Box[], axis: 'x' | 'y'): Span[] => list.map((b) => (axis === 'x' ? [b.x, b.w] : [b.y, b.h]));

/** The whole cell a start goes to: another's edge or centre when one is near, else the nearest. */
function pullStart(raw: number, size: number, others: Span[], max: number, centre: number | null, pull: boolean): number {
  let best = clamp(whole(raw), 0, max);
  if (!pull) return best;
  let near = PULL;
  const look = (to: number): void => {
    const off = Math.abs(to - raw);
    if (!Number.isInteger(to) || to < 0 || to > max || off >= near) return;
    near = off;
    best = to;
  };
  for (const [s, l] of others) {
    for (const edge of [s, s + l]) {
      look(edge);
      look(edge - size);
    }
    look(s + l / 2 - size / 2);
  }
  if (centre !== null) look(centre - size / 2);
  return best;
}
function pullEdge(raw: number, others: Span[], lo: number, hi: number, pull: boolean): number {
  let best = clamp(whole(raw), lo, hi);
  let near = PULL;
  if (pull)
    for (const [s, l] of others)
      for (const edge of [s, s + l]) {
        const off = Math.abs(edge - raw);
        if (edge < lo || edge > hi || off >= near) continue;
        near = off;
        best = edge;
      }
  return best;
}

/** The lines a box makes with the others where it is: edge to edge, centre to centre, and the canvas's own centre. */
export function guidesOf(b: Box, others: Box[]): Guide[] {
  const out: Guide[] = [];
  const add = (axis: 'x' | 'y', at: number, from: number, to: number): void => {
    const had = out.find((g) => g.axis === axis && g.at === at);
    if (had) {
      had.from = Math.min(had.from, from);
      had.to = Math.max(had.to, to);
    } else out.push({ axis, at, from, to });
  };
  for (const o of others) {
    const y0 = Math.min(b.y, o.y);
    const y1 = Math.max(b.y + b.h, o.y + o.h);
    const x0 = Math.min(b.x, o.x);
    const x1 = Math.max(b.x + b.w, o.x + o.w);
    for (const e of [b.x, b.x + b.w]) if (e === o.x || e === o.x + o.w) add('x', e, y0, y1);
    for (const e of [b.y, b.y + b.h]) if (e === o.y || e === o.y + o.h) add('y', e, x0, x1);
    if (b.x + b.w / 2 === o.x + o.w / 2) add('x', b.x + b.w / 2, y0, y1);
    if (b.y + b.h / 2 === o.y + o.h / 2) add('y', b.y + b.h / 2, x0, x1);
  }
  if (b.x + b.w / 2 === COLS / 2) add('x', COLS / 2, b.y, b.y + b.h);
  return out;
}

/** Where a box (or the box around a group) lands when it is carried this far, in cells and parts of cells. */
export function snapMove(b: Box, dx: number, dy: number, others: Box[], pull = true): { dx: number; dy: number; guides: Guide[] } {
  const x = pullStart(b.x + dx, b.w, spans(others, 'x'), COLS - b.w, COLS / 2, pull);
  const y = pullStart(b.y + dy, b.h, spans(others, 'y'), MAX_ROWS - b.h, null, pull);
  return { dx: x - b.x, dy: y - b.y, guides: pull ? guidesOf({ ...b, x, y }, others) : [] };
}

export interface Min {
  w: number;
  h: number;
}
/** A box pulled by one of its handles, still in parts of cells: the opposite edge stays, and it never goes under its least size. */
export function pullHandle(b: Box, handle: Handle, dx: number, dy: number, min: Min): Box {
  let { x, y, w, h } = b;
  if (handle.includes('e')) w = clamp(b.w + dx, min.w, COLS - b.x);
  if (handle.includes('w')) {
    x = clamp(b.x + dx, 0, b.x + b.w - min.w);
    w = b.x + b.w - x;
  }
  if (handle.includes('s')) h = clamp(b.h + dy, min.h, Math.min(MAX_H, MAX_ROWS - b.y));
  if (handle.includes('n')) {
    y = clamp(b.y + dy, Math.max(0, b.y + b.h - MAX_H), b.y + b.h - min.h);
    h = b.y + b.h - y;
  }
  return { x, y, w, h };
}
/** The same on whole cells, drawn to the others' edges. */
export function snapResize(b: Box, handle: Handle, dx: number, dy: number, min: Min, others: Box[], pull = true): { box: Box; guides: Guide[] } {
  const raw = pullHandle(b, handle, dx, dy, min);
  const xs = spans(others, 'x');
  const ys = spans(others, 'y');
  const right = b.x + b.w;
  const bottom = b.y + b.h;
  const box = boxOf(b);
  if (handle.includes('e')) box.w = pullEdge(raw.x + raw.w, xs, b.x + min.w, COLS, pull) - b.x;
  if (handle.includes('w')) {
    box.x = pullEdge(raw.x, xs, 0, right - min.w, pull);
    box.w = right - box.x;
  }
  if (handle.includes('s')) box.h = pullEdge(raw.y + raw.h, ys, b.y + min.h, Math.min(MAX_ROWS, b.y + MAX_H), pull) - b.y;
  if (handle.includes('n')) {
    box.y = pullEdge(raw.y, ys, Math.max(0, bottom - MAX_H), bottom - min.h, pull);
    box.h = bottom - box.y;
  }
  return { box, guides: pull ? guidesOf(box, others) : [] };
}

/**
 * The first place nothing else is on: between the rows in view, then under them, then above. Full: at the view's top.
 * `right`: the columns in sight; the ones behind a panel are taken only by what fits nowhere else.
 */
export function firstFree(others: Box[], size: Min, from = 0, to = MAX_ROWS, right = COLS): { x: number; y: number } {
  const last = MAX_ROWS - size.h;
  const top = clamp(whole(from), 0, last);
  const scan = (a: number, b: number, cols = COLS): { x: number; y: number } | null => {
    for (let y = a; y <= b; y++) for (let x = 0; x <= cols - size.w; x++) if (!others.some((o) => hits(o, { x, y, ...size }))) return { x, y };
    return null;
  };
  const seen = Math.min(last, Math.floor(to) - size.h);
  return scan(top, seen, right) ?? scan(top, last, right) ?? scan(top, seen) ?? scan(top, last) ?? scan(0, top - 1) ?? { x: 0, y: top };
}

/** Top to bottom, then left to right. */
export const readingOrder = <T extends Box>(list: T[]): T[] => [...list].sort((a, b) => a.y - b.y || a.x - b.x);

/** What may stand over the message box in one column: a heading and its like, never a card. */
const CROWN = ['title', 'text', 'clock', 'kip', 'divider'];
/**
 * One column for a narrow window: everything as wide as it goes, heights kept, in reading order. The message box comes
 * first, with the heading over it: a card beside it that starts a little higher would push it out of sight.
 */
export function stack<T extends Box & { id: string; type?: string }>(list: T[]): Map<string, Box> {
  const out = new Map<string, Box>();
  let y = 0;
  const order = readingOrder(list);
  const ask = order.find((w) => w.type === 'ask');
  const first = (w: T): boolean => !!ask && (w === ask || (CROWN.includes(w.type ?? '') && w.y + w.h <= ask.y && w.x < ask.x + ask.w && ask.x < w.x + w.w));
  for (const w of [...order.filter(first), ...order.filter((w) => !first(w))]) {
    out.set(w.id, { x: 0, y, w: COLS, h: w.h });
    y += w.h;
  }
  return out;
}

/** Dropped here, it belongs on top of what it lies on. Not when it covers one of them whole: then it is their background. */
export const landsOn = (moved: Box[], others: Box[]): boolean => {
  const under = others.filter((o) => moved.some((m) => hits(m, o)));
  return under.length > 0 && !under.some((o) => moved.some((m) => m.x <= o.x && m.y <= o.y && m.x + m.w >= o.x + o.w && m.y + m.h >= o.y + o.h));
};

/** The height of a widget's own heading, and the least its body needs for the heading to be shown. */
const HEAD = 24;
const BODY = 30;
/**
 * What fits in a frame this many rows tall: the card's padding over and under, in px, and whether there is room for a
 * heading. A low card gives up its padding, and at its least height a widget needs all of it for itself.
 */
export function frameFit(rows: number, least: number, card: boolean, titled: boolean): { pad: 0 | 4 | 8; title: boolean } {
  // Less the space around it and the card's own edge.
  const room = rows * ROW - 8 - (card ? 2 : 0);
  const title = titled && rows >= least + 1 && room - HEAD - (card ? 8 : 0) >= BODY;
  const pad = !card || room < 40 ? 0 : title && room - HEAD - 16 < BODY ? 4 : 8;
  return { pad, title };
}

/** The rows a screen needs. */
export const rowsOf = (list: Box[]): number => list.reduce((n, b) => Math.max(n, b.y + b.h), 0);
