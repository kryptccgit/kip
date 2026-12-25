// Which of a long thread's rows are on the page (components/Transcript.tsx). It opens on its end: everything before `from`
// waits for the reader to scroll up. A jump far back draws only what is around its target, and Find wants every row: both leave
// gaps, which are then drawn a few rows at a time so that nothing holds up the window.

/** Items from the first number up to, not including, the second: not drawn yet. In order, all after `from`, never empty. */
export type Gap = readonly [number, number];
export interface Drawn {
  from: number;
  gaps: readonly Gap[];
}

/** What a jump draws before its target and from it on: enough to fill a tall window with one-line steps. */
const BEFORE = 12;
const AFTER = 44;

const real = (g: Gap): boolean => g[0] < g[1];

/** Draws what is around item `i`. The same thing back when it is drawn already. */
export function around(d: Drawn, i: number): Drawn {
  const a = Math.max(0, i - BEFORE);
  const b = i + AFTER;
  if (i < d.from) return { from: a, gaps: [[b, d.from] as const, ...d.gaps].filter(real) };
  const k = d.gaps.findIndex((g) => i >= g[0] && i < g[1]);
  if (k < 0) return d;
  const [x, y] = d.gaps[k];
  return { from: d.from, gaps: [...d.gaps.slice(0, k), ...[[x, Math.max(x, a)] as const, [Math.min(y, b), y] as const].filter(real), ...d.gaps.slice(k + 1)] };
}

/** Without what is past the end: a rewind took the later items away. The same thing back when there is nothing to take off. */
export const within = (gaps: readonly Gap[], len: number): readonly Gap[] => (gaps.some((g) => g[1] > len) ? gaps.map((g): Gap => [g[0], Math.min(g[1], len)]).filter(real) : gaps);

/** Whether this can be: gaps in order, apart, after `from` and inside the thread. */
export const sound = (d: Drawn, len: number): boolean => Number.isInteger(d.from) && d.from >= 0 && d.from <= len && d.gaps.every((g, i) => Number.isInteger(g[0]) && Number.isInteger(g[1]) && g[0] < g[1] && g[0] >= (i ? d.gaps[i - 1][1] : d.from) && g[1] <= len);

/** Everything is wanted: what waited for the reader is a gap too. */
export const all = (d: Drawn): Drawn => (d.from > 0 ? { from: 0, gaps: [[0, d.from], ...d.gaps] } : d);

/** Draws `n` more items of gap `k`, from its start or from its end. */
export function fill(gaps: readonly Gap[], k: number, n: number, end = false): Gap[] {
  return gaps.map((g, i): Gap => (i !== k ? g : end ? [g[0], g[1] - n] : [g[0] + n, g[1]])).filter(real);
}

/**
 * How many to draw next, after `n` took `took` ms and the frame `rest` ms more for painting. Every frame has a price of its own, which
 * grows with what is drawn already and goes about half into `took`. New rows get as long as all of that, so that half of the time goes
 * into rows however long the thread is. On a computer busy with something else a frame is slow for no fault of the rows: never so few
 * that all `total` of them would take more than about ten seconds, or it goes on for minutes.
 */
export function pace(n: number, took: number, rest: number, total: number): number {
  const own = Math.min(rest, took / 2);
  const rows = Math.min(60, Math.max(20, own + rest));
  const least = Math.ceil((total * (took + rest)) / 10_000);
  return Math.max(4, Math.min(200, 2 * n, Math.max(least, Math.round((n * rows) / Math.max(took - own, 1)))));
}

/** What a block of rows, `a` up to `b`, shows of it, in words to compare; nothing when none of it is drawn and no gap starts there. */
export function cut(d: Drawn, a: number, b: number): string {
  if (b <= d.from || d.gaps.some((g) => g[0] < a && g[1] >= b)) return '';
  return `${Math.max(a, d.from)} ${d.gaps.filter((g) => g[1] > a && g[0] < b).join(' ')}`;
}
