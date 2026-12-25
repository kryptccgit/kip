import path from 'node:path';
import { app } from 'electron';
import * as safefile from './safefile';

// How long the first turn of a Claude Code session waits for its MCP servers.
//
// With a connector in the session Claude Code waits until every server has connected or failed. One that takes the
// connection and never answers fails after 30 seconds, and it cost those 30 seconds again in every new and every
// reopened session. A short wait for everybody would take a slow but healthy server (an `npx` one needs 3 to 10 s) out
// of the first message. So the wait is cut only when the app has seen how each server of the session behaves:
//
// - none of them ran the wait out the last time: Claude Code's own wait, as before;
// - one did that has never connected: once more the same (an `npx` package may only have been downloading);
// - one of them did, and every other one is known: twice the slowest start seen, and three seconds;
// - a server never seen before: Claude Code's own wait, whatever the others do.
//
// And only where Claude Code defers tools (tool search). There the model is told which servers are still connecting, and
// one that comes later adds a line to the conversation. Without it the late tools would change the tool list, and the
// whole conversation would be read uncached once.
//
// A server left behind goes on connecting, so it is judged again in every session and gets its place back by itself.

/** What is known of a server. `ms`: how long it takes to connect. `hung`: how often in a row it ran the wait out. Neither: it was there and held nobody up. */
export interface Known {
  ms?: number;
  hung?: number;
}
/** `connectors`: what the app hands over, by name. `own`: the person's own servers, `<project>/<name>`. */
interface Saved {
  connectors: Record<string, Known>;
  own: Record<string, Known>;
  /** Kinds of session (Servers.kind) that began without tool search. */
  flat: string[];
}

/** Shorter than this holds nobody up: a server that fails sooner (a refused connection) is not one that hangs. */
const HELD = 8000;
const LEAST = 3000;
/** Above this there is nothing left to win on Claude Code's own 30 seconds. */
const MOST = 20_000;
const LOOK_FOR = 120_000;

const file = (): string => path.join(app.getPath('userData'), 'data', 'mcpwait.json');
let data: Saved | null = null;
const get = (): Saved => {
  if (data) return data;
  const raw = safefile.readJson<Partial<Saved> | null>(file(), null);
  const plain = (x: unknown): Record<string, Known> => {
    const out: Record<string, Known> = {};
    if (x && typeof x === 'object')
      for (const [k, v] of Object.entries(x as Record<string, Known | null>)) out[k] = { ...(typeof v?.ms === 'number' && v.ms > 0 ? { ms: v.ms } : {}), ...(typeof v?.hung === 'number' && v.hung > 0 ? { hung: v.hung } : {}) };
    return out;
  };
  return (data = { connectors: plain(raw?.connectors), own: plain(raw?.own), flat: Array.isArray(raw?.flat) ? raw.flat.filter((x) => typeof x === 'string') : [] });
};
/** For the tests: as after a restart. */
export const reset = (): void => {
  data = null;
};
const save = (): void => {
  try {
    safefile.writeJson(file(), data, { backup: false });
  } catch {
    /* kept in memory: at worst one long wait more after the next start */
  }
};

/** The servers of a session: the connectors the app hands it, and the names of the person's own that load beside them (null: none do). Those are asked for only once something hangs: they are read from disk. */
export interface Servers {
  pid: string;
  /** What decides whether its tools are deferred: provider, model, Kip or not. */
  kind: string;
  connectors: string[];
  own: (() => string[]) | null;
}

const dead = (k?: Known): boolean => (k?.hung ?? 0) >= (k?.ms ? 1 : 2);

/** The first turn's wait in ms, or null for Claude Code's own. */
export function capFor(s: Servers): number | null {
  // Without a connector the person's own servers are not waited for: a number here would make the wait longer.
  if (!s.connectors.length) return null;
  let known: Saved;
  try {
    known = get();
  } catch {
    return null;
  }
  if (known.flat.includes(s.kind)) return null;
  const seen: Array<Known | undefined> = s.connectors.map((n) => known.connectors[n]);
  if (s.own) for (const [k, v] of Object.entries(known.own)) if (k.startsWith(`${s.pid}/`)) seen.push(v);
  if (!seen.some(dead)) return null;
  const all = [...seen, ...(s.own?.() ?? []).map((n) => known.own[`${s.pid}/${n}`])];
  if (all.some((k) => !k || (k.hung && !dead(k)))) return null;
  const cap = LEAST + 2 * Math.max(0, ...all.map((k) => k?.ms ?? 0));
  return cap < MOST ? cap : null;
}

/** A session began: with tool search or without. */
export function searches(kind: string, on: boolean): void {
  try {
    const known = get();
    if (known.flat.includes(kind) === !on) return;
    known.flat = on ? known.flat.filter((k) => k !== kind) : [...known.flat, kind].slice(-100);
    save();
  } catch {
    /* as if not seen */
  }
}

/** These connectors were added, changed or signed in: another server for all the app knows, or a mended one. Each gets the whole wait again. */
export function changed(names: string[]): void {
  try {
    const known = get().connectors;
    const gone = names.filter((n) => known[n]);
    for (const n of gone) delete known[n];
    if (gone.length) save();
  } catch {
    /* nothing known, nothing to forget */
  }
}

export type State = { name: string; status: string; source?: string };
export interface Watch extends Servers {
  /** What Claude Code says of its servers now, or null. */
  status(): Promise<State[] | null>;
  /** What it said as the first turn began, its wait over; null before that. */
  begun(): State[] | null;
  closed(): boolean;
  /** This session's wait was cut. */
  capped: boolean;
  /** These ran the whole wait out, and had not the last time. */
  hung(names: string[], ms: number): void;
}

/** Follows a session's servers until each has connected or failed, and keeps what it saw. */
export async function follow(w: Watch, now: () => number = Date.now, wait = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms).unref?.())): Promise<void> {
  if (!w.connectors.length) return;
  const t0 = now();
  const done = new Set<string>();
  const waited = new Set<string>();
  const past = (): number => now() - t0;
  try {
    get();
    while (past() < LOOK_FOR) {
      await wait(past() < 10_000 ? 500 : past() < 45_000 ? 1000 : 5000);
      // Read before the question: a server that connects between the two is not taken for one that hung.
      let begun = w.begun();
      let list = w.closed() ? null : await w.status();
      // Closed since the last look: what was so as the turn began still counts.
      const last = w.closed();
      if (last && !(list = begun = w.begun())) return;
      if (!list) continue;
      const known = get();
      const told: string[] = [];
      let write = false;
      const put = (at: Record<string, Known>, k: string, v: Known): void => {
        const old = at[k];
        if (old && old.hung === v.hung && !old.ms === !v.ms && Math.abs((old.ms ?? 0) - (v.ms ?? 0)) <= 500) return;
        at[k] = v;
        write = true;
      };
      const theirs = list.filter((x) => x.source !== 'sdk' && !w.connectors.includes(x.name));
      let open = 0;
      for (const x of [...list.filter((y) => w.connectors.includes(y.name)), ...theirs]) {
        const [at, k] = w.connectors.includes(x.name) ? [known.connectors, x.name] : [known.own, `${w.pid}/${x.name}`];
        if (done.has(k)) continue;
        const ms = past();
        const old = at[k]?.ms;
        if (x.status === 'pending') {
          open++;
          // The whole wait went by and it was still not there.
          if (!begun || w.capped || ms < HELD || waited.has(k)) continue;
          waited.add(k);
        } else {
          done.add(k);
          if (x.status === 'connected') {
            // A slower start counts at once, a faster one by half: one good day does not make it a fast server.
            put(at, k, { ms: old && old > ms ? Math.round((old + ms) / 2) : ms });
            continue;
          }
          if (x.status !== 'failed' || ms < HELD) {
            put(at, k, old ? { ms: old } : {});
            continue;
          }
          if (waited.has(k)) continue;
        }
        const times = at[k]?.hung ?? 0;
        if (!times) told.push(x.name);
        put(at, k, { ...(old ? { ms: old } : {}), hung: Math.min(times + 1, 2) });
      }
      // Their own servers, once it matters: one Claude Code does not name is not started here and holds nobody up.
      if (w.own && !open) {
        const names = theirs.map((x) => `${w.pid}/${x.name}`);
        for (const k of Object.keys(known.own))
          if (k.startsWith(`${w.pid}/`) && !names.includes(k)) {
            delete known.own[k];
            write = true;
          }
        if ([...w.connectors.map((n) => known.connectors[n]), ...names.map((k) => known.own[k])].some((k) => k?.hung))
          for (const n of w.own()) if (!names.includes(`${w.pid}/${n}`)) put(known.own, `${w.pid}/${n}`, {});
      }
      if (write) save();
      if (told.length) w.hung(told, past());
      if (!open || last) return;
    }
  } catch {
    /* the session ended, or the file is held: nothing learned this time */
  }
}
