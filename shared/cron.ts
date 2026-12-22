// Five-field cron expressions (minute hour day-of-month month day-of-week), in the computer's own time.
// Supports *, lists (1,15), ranges (1-5), steps (*/15, 9-17/2) and 7 for Sunday. No names, no seconds.
import type { Schedule } from './types';

const RANGES: Array<[number, number]> = [
  [0, 59],
  [0, 23],
  [1, 31],
  [1, 12],
  [0, 7],
];

function field(src: string, [lo, hi]: [number, number]): Set<number> | null {
  const out = new Set<number>();
  for (const part of src.split(',')) {
    const m = /^(\*|\d+(?:-\d+)?)(?:\/(\d+))?$/.exec(part);
    if (!m) return null;
    const step = m[2] ? parseInt(m[2], 10) : 1;
    if (step < 1) return null;
    let a = lo;
    let b = hi;
    if (m[1] !== '*') {
      const [x, y] = m[1].split('-').map((n) => parseInt(n, 10));
      a = x;
      b = y ?? (m[2] ? hi : x);
    }
    if (a < lo || b > hi || a > b) return null;
    for (let v = a; v <= b; v += step) out.add(v);
  }
  return out.size ? out : null;
}

interface Cron {
  min: Set<number>;
  hour: Set<number>;
  dom: Set<number>;
  month: Set<number>;
  dow: Set<number>;
  domAny: boolean;
  dowAny: boolean;
  // The hour field is a wildcard (a star, or a star with a step): it means every real hour, not named ones.
  hourAny: boolean;
}

export function parseCron(expr: string): Cron | null {
  const parts = expr.trim().split(/\s+/);
  if (parts.length !== 5) return null;
  const f = parts.map((p, i) => field(p, RANGES[i]));
  if (f.some((x) => !x)) return null;
  const dow = f[4]!;
  if (dow.has(7)) dow.add(0);
  return { min: f[0]!, hour: f[1]!, dom: f[2]!, month: f[3]!, dow, domAny: parts[2] === '*', dowAny: parts[4] === '*', hourAny: parts[1].startsWith('*') };
}

export const cronOk = (expr: string): boolean => !!parseCron(expr);

/**
 * A schedule from what Kip was given, or why not. With `was` (a change to one that exists) what is left out stays as
 * it is, so a new time alone keeps the weekdays, and nothing about times at all gives the old schedule back.
 */
export function scheduleFrom(a: { schedule?: Schedule['kind']; at?: string; cron?: string; time?: string; days?: number[]; minutes?: number }, was?: Schedule): Schedule | string {
  const kind = a.schedule ?? (a.cron ? 'cron' : a.at ? 'once' : a.minutes ? 'interval' : a.time || a.days?.length ? 'daily' : undefined);
  if (!kind) return was ?? 'Say when it runs.';
  if (kind === 'daily') {
    // "At 8 instead" about a one-time run would make it run every day from then on.
    if (!a.schedule && was && was.kind !== 'daily') return `It does not run daily now (${was.kind}). Give schedule too: daily to make it run every day, or once with the date and time in at.`;
    const old = was?.kind === 'daily' ? was : undefined;
    const time = a.time ?? old?.time;
    if (!time || !/^([01]?\d|2[0-3]):[0-5]\d$/.test(time)) return 'A daily automation needs a time as HH:MM.';
    return { kind, time: time.padStart(5, '0'), days: a.days?.length ? a.days : (old?.days ?? [0, 1, 2, 3, 4, 5, 6]) };
  }
  if (kind === 'interval') return { kind, minutes: a.minutes ?? (was?.kind === 'interval' ? was.minutes : 60) };
  if (kind === 'once') {
    const at = a.at && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(a.at) ? new Date(a.at).getTime() : NaN;
    return Number.isFinite(at) && at > Date.now() ? { kind, at } : 'A one-time automation needs a future date and time as YYYY-MM-DDTHH:MM.';
  }
  if (kind === 'cron') return a.cron && cronOk(a.cron) ? { kind, expr: a.cron.trim() } : 'A cron automation needs five fields: minute hour day-of-month month day-of-week.';
  return { kind: 'manual' };
}

/** The first matching minute after `from`, or nothing when the expression is bad or never matches (31 February). */
export function cronNext(expr: string, from: number): number | undefined {
  const c = parseCron(expr);
  if (!c) return undefined;
  // The next whole minute, counted in real time: setting clock fields on a time in the hour the clocks repeat lands in its first pass, an hour back.
  const d = new Date((Math.floor(from / 60_000) + 1) * 60_000);
  const end = from + 366 * 5 * 86_400_000;
  // Like cron: with both day fields set, either one matching is enough.
  const dayOk = (): boolean => {
    const dom = c.dom.has(d.getDate());
    const dow = c.dow.has(d.getDay());
    return c.domAny || c.dowAny ? dom && dow : dom || dow;
  };
  const sinceMidnight = (): number => d.getHours() * 60 + d.getMinutes();
  // The clocks went forward over the `gap` minutes before d. A run set for one of them is late, not lost; with a wildcard hour the next one is close enough.
  const lost = (gap: number): boolean => {
    if (gap <= 0 || c.hourAny || !c.month.has(d.getMonth() + 1) || !dayOk()) return false;
    const at = sinceMidnight();
    for (let m = Math.max(0, at - gap); m < at; m++) if (c.hour.has(Math.floor(m / 60)) && c.min.has(m % 60)) return true;
    return false;
  };
  // d is in the second pass of an hour the clocks repeat: a set hour runs once, a wildcard hour in both.
  const again = (): boolean => !c.hourAny && new Date(d.getFullYear(), d.getMonth(), d.getDate(), d.getHours(), d.getMinutes()).getTime() !== d.getTime();
  for (let i = 0; i < 200_000 && d.getTime() < end; i++) {
    const off = d.getTimezoneOffset();
    if (!c.month.has(d.getMonth() + 1)) {
      d.setMonth(d.getMonth() + 1, 1);
      d.setHours(0, 0, 0, 0);
      // Where the clocks change at midnight, the day starts later than 00:00.
      if (lost(sinceMidnight())) return d.getTime();
    } else if (!dayOk()) {
      d.setDate(d.getDate() + 1);
      d.setHours(0, 0, 0, 0);
      if (lost(sinceMidnight())) return d.getTime();
    } else if (!c.hour.has(d.getHours())) {
      // Hours and minutes step in real time and the clock is read after: a clock change neither names an hour that does not exist nor jumps the repeated one.
      d.setTime(d.getTime() + (60 - d.getMinutes()) * 60_000);
      if (lost(off - d.getTimezoneOffset())) return d.getTime();
    } else if (!c.min.has(d.getMinutes()) || again()) {
      d.setTime(d.getTime() + 60_000);
      if (lost(off - d.getTimezoneOffset())) return d.getTime();
    } else return d.getTime();
  }
  return undefined;
}
