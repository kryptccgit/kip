/** How long a free model took to say or do something, on this person's own requests: a running average. */
export interface Pace {
  ms: number;
  n: number;
  at: number;
}

const SLOW_MS = 15_000;
/** A slow model is tried in its place again after this: services speed up and slow down over a day. */
const FORGET_MS = 30 * 60_000;

export function paced(was: Pace | undefined, ms: number, now: number): Pace {
  if (!was || now - was.at > FORGET_MS) return { ms, n: 1, at: now };
  return { ms: was.ms * 0.6 + ms * 0.4, n: was.n + 1, at: now };
}

const slow = (p: Pace | undefined, now: number): boolean => !!p && p.n >= 2 && p.ms > SLOW_MS && now - p.at <= FORGET_MS;

/**
 * Models that keep taking long go behind the others, in the order given otherwise: one slow answer changes nothing, two
 * do. When every one is slow the quickest comes first.
 */
export function slowLast<T extends { id: string }>(list: T[], pace: (id: string) => Pace | undefined, now: number): T[] {
  const late = list.filter((r) => slow(pace(r.id), now));
  return [...list.filter((r) => !late.includes(r)), ...late.sort((a, b) => pace(a.id)!.ms - pace(b.id)!.ms)];
}

/** When a model wrote a broken tool call, the last half hour only. */
export const recentBad = (was: number[] | undefined, now: number): number[] => (was ?? []).filter((t) => now - t <= FORGET_MS);
/** This many of them put a model behind the others. */
export const BAD_CALLS = 2;

/** From this many requests in flight at one service, a thread with no model of its own yet starts at another. */
const CROWDED = 3;

/**
 * The order to try the models that are up: the one the person picked, the one this thread is on, then the list's own
 * order. One that keeps being slow or breaking tool calls goes behind the others, never the person's pick.
 */
export function routeOrder<T extends { id: string; src: { id: string } }>(
  up: T[],
  o: { pin?: string; mine?: string; busy: (source: string) => number; pace: (id: string) => Pace | undefined; bad: (id: string) => number[] | undefined; now: number },
): T[] {
  const pin = up.filter((r) => r.id === o.pin);
  const mine = up.filter((r) => r.id === o.mine && r.id !== o.pin);
  let rest = up.filter((r) => !pin.includes(r) && !mine.includes(r));
  if (!mine.length) {
    const crowd = (r: T): number => (o.busy(r.src.id) >= CROWDED ? o.busy(r.src.id) : 0);
    rest = [...rest].sort((a, b) => crowd(a) - crowd(b));
  }
  const list = slowLast([...mine, ...rest], o.pace, o.now);
  const breaks = (r: T): boolean => recentBad(o.bad(r.id), o.now).length >= BAD_CALLS;
  return [...pin, ...list.filter((r) => !breaks(r)), ...list.filter(breaks)];
}

/** A good answer lifts a model's rest only when the rest is older than the request: a later refusal knows better. */
export const lifts = (restedAt: number | undefined, askedAt: number): boolean => (restedAt ?? 0) < askedAt;

/** How long a model rests after hanging, by how often in a row. */
export const hangRest = (inARow: number): number => [30_000, 5 * 60_000, 30 * 60_000][Math.min(Math.max(inARow, 1), 3) - 1];

/** How far the clock of a time zone is ahead of UTC at a moment. */
function zoneAhead(at: number, zone: string): number {
  const p: Record<string, number> = {};
  for (const { type, value } of new Intl.DateTimeFormat('en-US', { timeZone: zone, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric' }).formatToParts(at)) p[type] = Number(value);
  return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) - Math.floor(at / 1000) * 1000;
}
/** The next midnight on the clock a service counts its days by. */
export function nextMidnight(now: number, zone = 'UTC'): number {
  const local = now + zoneAhead(now, zone);
  const midnight = (Math.floor(local / 86_400_000) + 1) * 86_400_000;
  // Asked again for that moment: the clocks may change before it.
  return midnight - zoneAhead(midnight - zoneAhead(now, zone), zone);
}

/** `X-RateLimit-Reset` as a wait in ms: services send a time in ms or in seconds, or the seconds left. */
export function resetIn(v: string | null | undefined, now: number): number | null {
  const n = Number(v);
  if (!v || !Number.isFinite(n) || n <= 0) return null;
  const ms = n > 1e12 ? n - now : n > 1e9 ? n * 1000 - now : n * 1000;
  return ms > 0 ? Math.min(ms, 86_400_000) : null;
}

/**
 * Priced at zero in a price list, and still not free: a router that picks a paid model for you (`openrouter/auto`: the
 * list has no price for it, its own service says -1), a music model charged by the song, and the paid twin of a model
 * that is also offered as `…:free`. Seen on 2026-12-23 with Kilo's agent, whose service flags none of them free.
 */
export const zeroNotFree = (id: string, all: ReadonlySet<string>): boolean => !/(^|[/:_ -])free$/i.test(id) && (/(^|\/)openrouter\//i.test(id) && /\/(auto|pareto|fusion)[^/]*$/i.test(id) || /\/lyria-/i.test(id) || all.has(`${id}:free`));

/** Models too small, or made for one narrow job, to carry a coding thread: by the size or word in the name. */
// `26b-a4b` is a 26B model that runs 4B of it at a time: not small.
const SMALL = /(^|[^\da.])(0?\.\d+|[1-4](\.\d+)?)b(\b|[^a-z])|\bnano\b|toolcall|-omni-|-vl\b/i;
/** Families known for code, and the lighter versions of any family. A guess from the name: nothing here measured them. */
const CODES = /cod(e|ing)|glm|flint|kimi|minimax|deepseek|qwen|devstral|gpt-oss|ultra|beam|muse|mimo/i;
const LIGHT = /flash|lite|mini|turbo|lightning|preview/i;
/** Room for a coding thread. The smallest window in the rotation decides when every free thread is compacted. */
const ROOMY = 100_000;
const MOST = 24;
/**
 * What the app puts in the rotation from a service's free models when nobody picked: every one that can carry a coding
 * thread, the likely best first (the service's own suggestions, then coding families, then the rest; newer first).
 */
export function autoPicks(available: string[], suggest: RegExp | null, contexts: Record<string, number> = {}): string[] {
  const rank = (id: string): number => (suggest?.test(id) ? 0 : CODES.test(id) ? (LIGHT.test(id) ? 2 : 1) : 3);
  const fit = available.filter((id) => !SMALL.test(id));
  const roomy = fit.filter((id) => !contexts[id] || contexts[id] >= ROOMY);
  const list = roomy.length ? roomy : fit.length ? fit : available;
  return [...list].sort((a, b) => rank(a) - rank(b) || b.localeCompare(a, 'en', { numeric: true })).slice(0, MOST);
}
/** The four the app took before 2026-12-23: such a list was never the person's own choice. */
export const oldPicks = (available: string[], suggest: RegExp | null): string[] => available.filter((m) => !suggest || suggest.test(m)).slice(0, 4);

/** Free models in the order to move through them: an agent's own automatic pick, then its order, the small ones last. */
export const bigFirst = (ids: string[]): string[] => {
  const rank = (id: string): number => (SMALL.test(id) ? 2 : /auto\/free$/i.test(id) ? 0 : 1);
  return ids.map((id, i) => ({ id, i })).sort((a, b) => rank(a.id) - rank(b.id) || a.i - b.i).map((x) => x.id);
};

/** One place free rotation can go: `provider::model`, and when it may be tried again (past or 0: now). */
export interface FreeStop {
  key: string;
  until: number;
}
/** The first stop that is awake and was not tried in this outage. */
export const nextStop = (stops: FreeStop[], done: ReadonlySet<string>, now: number): string | null => stops.find((s) => s.until <= now && !done.has(s.key))?.key ?? null;

/** Sooner than this is not worth waking a thread for: a service that just refused gets a few minutes. */
const SOONEST = 5 * 60_000;
/** When a thread with nowhere left to go looks again: the first stop to wake. Null with no stop at all. */
export const wakeAt = (stops: FreeStop[], now: number): number | null => (stops.length ? Math.max(now + SOONEST, Math.min(...stops.map((s) => s.until))) : null);

/** A model server on this computer that can do a thread's work: turned on, and a model that can call tools. Ollama also lists `…:cloud` models, which run on its own servers under the person's account: not those. */
export function onThisComputer(list: Array<{ id: string; kind: string; local?: boolean; enabled?: boolean; models?: string[]; noTools?: string[] }>, done: ReadonlySet<string>): string | null {
  for (const p of list) {
    if (p.kind !== 'endpoint' || !p.local || !p.enabled) continue;
    const m = (p.models ?? []).find((x) => !p.noTools?.includes(x) && !/embed|rerank|whisper|[:-]cloud$/i.test(x) && !done.has(`${p.id}::${x}`));
    if (m) return `${p.id}::${m}`;
  }
  return null;
}
