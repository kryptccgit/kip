// The quickest way that worked, by app and kind of task: what computer use learns from itself (electron/routes.ts).
// Made of what the tools saw, with no AI, so it costs nothing and is the same for every agent and model. No I/O here.
import { wordsOf } from './brain';
import { tell, type Step } from './hands';

/** One step as it was done: names of parts only. What was typed is never kept. */
export interface Move {
  app: string;
  do: Step['do'] | 'open';
  name: string;
  /** The row that was picked. */
  pick?: string;
}
export interface Took {
  /** Tool calls on the computer. */
  calls: number;
  /** From the message to the answer. Missing when the person was asked something on the way: that wait is theirs. */
  ms?: number;
}
export interface Route {
  id: string;
  task: string;
  app: string;
  moves: Move[];
  /** Steps that did not work, so they are not tried again. */
  avoid: string[];
  /** Part of it needed the real mouse and keyboard. */
  mouse?: true;
  first: Took;
  best: Took;
  last: Took;
  runs: number;
  /** Times in a row that a thread which was given it did not finish. */
  bad: number;
  at: number;
}
/** What one turn did on the computer. */
export interface Run {
  task: string;
  moves: Move[];
  misses: Array<{ name: string; said: string }>;
  mouse: boolean;
  took: Took;
}

export const MAX = 200;
const MOVES = 40;
const words = (s: string): string[] => wordsOf(s).filter((w) => !/^[\d.,-]+$/.test(w));

/** Whether two messages ask for the same kind of thing. Numbers don't count: 48 times 19 and 7 times 6 are one task. */
export function alike(a: string, b: string): boolean {
  const x = words(a);
  const y = new Set(words(b));
  const both = x.filter((w) => y.has(w)).length;
  return both >= 2 && both / Math.max(1, Math.min(x.length, y.size)) >= 0.5;
}
/** The routes for a message, the closest first: two at most. */
export function fitting(list: Route[], text: string): Route[] {
  const want = new Set(words(text));
  const share = (r: Route): number => words(r.task).filter((w) => want.has(w)).length / Math.max(1, words(r.task).length);
  return list.filter((r) => alike(r.task, text)).sort((a, b) => share(b) - share(a) || b.at - a.at).slice(0, 2);
}

/** Fewer calls first; the time decides between two with as many. */
const quicker = (a: Took, b: Took): boolean => a.calls < b.calls || (a.calls === b.calls && a.ms !== undefined && (b.ms === undefined || a.ms < b.ms));
const sameApp = (r: Route, run: Run): boolean => r.app.toLowerCase() === (run.moves[0]?.app ?? '').toLowerCase();

/** A turn that ended well: a new route, a quicker one in place of the old, or one more time the old one held. */
export function learn(list: Route[], run: Run, id: string, at: number): Route[] {
  // Only opened: the answer was still there from last time, which is no way to do it.
  if (!run.moves.some((m) => m.do !== 'open') || run.moves.length > MOVES) return list;
  const old = fitting(list.filter((r) => sameApp(r, run)), run.task)[0];
  const avoid = [...new Set(run.misses.map((m) => m.said))];
  const now = { moves: run.moves, ...(run.mouse ? { mouse: true as const } : {}) };
  if (!old) return [{ id, task: run.task, app: run.moves[0].app, ...now, avoid: avoid.slice(0, 6), first: run.took, best: run.took, last: run.took, runs: 1, bad: 0, at }, ...list].slice(0, MAX);
  // A step of the old one failed on the way: the app has changed, and what worked now is the route.
  const broke = run.misses.some((m) => old.moves.some((x) => x.name === m.name));
  const better = quicker(run.took, old.best);
  const { mouse: _m, ...rest } = old;
  const next: Route = {
    ...(broke || better ? { ...rest, ...now, task: run.task } : old),
    // What failed once may be the very step that works now.
    avoid: [...new Set([...avoid, ...old.avoid])].filter((a) => !run.moves.some((m) => a.startsWith(`${said(m)}:`))).slice(0, 6),
    best: broke || better ? run.took : old.best,
    last: run.took,
    runs: old.runs + 1,
    bad: 0,
    at,
  };
  return [next, ...list.filter((r) => r !== old)];
}
/** A thread that was given these did not finish. Twice in a row and one is forgotten. */
export const failed = (list: Route[], given: string[]): Route[] => list.map((r) => (given.includes(r.id) ? { ...r, bad: r.bad + 1 } : r)).filter((r) => r.bad < 2);

export const said = (m: Move): string => (m.do === 'open' ? `open the app "${m.name}"` : tell({ do: m.do, name: m.name, text: m.pick }));
/** The steps, with each window named once. */
export function lines(r: Pick<Route, 'moves'>): string[] {
  let app = '';
  return r.moves.map((m) => {
    const where = m.app !== app && m.do !== 'open' ? `in ${m.app}: ` : '';
    app = m.do === 'open' ? app : m.app;
    return where + said(m);
  });
}
export const spent = (t: Took): string => `${t.calls} ${t.calls === 1 ? 'call' : 'calls'}${t.ms === undefined ? '' : `, ${Math.max(1, Math.round(t.ms / 1000))} s`}`;

/** With the message, for the agent. The names come from other programs' windows, so they go through `fence`. */
export function note(rs: Route[], fence: (text: string, what: string) => string): string {
  if (!rs.length) return '';
  const body = rs.map((r) => [`Asked then: ${r.task}`, `App: ${r.app}`, ...lines(r).map((l, i) => `${i + 1}. ${l}`), ...(r.avoid.length ? ['Did not work then:', ...r.avoid.map((a) => `- ${a}`)] : [])].join('\n')).join('\n\n');
  const mouse = rs.some((r) => r.mouse) ? ' Part of it needed the mouse and keyboard tools.' : '';
  return `[Note from Kip Agent, not typed by the user. Something like this was done on this computer before, and this is the quickest way that worked.${mouse} Don't look around first: call the desktop tool do straight away, with window set to the app, the steps by name (no part ids needed) and read true, all in one call where they are in one window. Change what the user asks for differently this time, such as numbers, text and picks. If a step is not found, read the window with parts and go on from there. If you know a shorter way, take it: the quickest is kept.\n${fence(body, 'the steps and button names kept from last time')}]`;
}
