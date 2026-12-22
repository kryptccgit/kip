// What computer use learns from itself: after a turn that worked, the steps that did it are kept, timed and handed to
// the next thread that asks for the same kind of thing, on any agent or model (shared/routes.ts). No AI is called.
//
// A run opens with the person's message to the thread that holds the desktop and closes with the turn. Nothing is kept
// of a turn that was stopped, failed or was told no, and a correction takes the route it came from away again.
import path from 'node:path';
import { app } from 'electron';
import { corrects } from '../shared/learn';
import { failed, fitting, learn as merge, note, type Move, type Route, type Run } from '../shared/routes';
import * as activity from './activity';
import { fence } from './automations';
import * as bus from './bus';
import * as learning from './learn';
import * as safefile from './safefile';
import * as secretguard from './secretguard';
import * as store from './store';

interface Live extends Run {
  t0: number;
  given: string[];
  no: boolean;
}
const live = new Map<string, Live>();
/** The route a thread's last turn wrote, and what it was before: for the correction that may come next. */
const wrote = new Map<string, { id: string; before?: Route }>();

const file = (): string => path.join(app.getPath('userData'), 'data', 'routes.json');
let data: Route[] | null = null;
const get = (): Route[] => (data ??= safefile.readJson<Route[]>(file(), [], (m) => bus.log('warn', m)));
let changed: () => void = () => undefined;
export const init = (fn: () => void): void => void (changed = fn);
function put(list: Route[]): void {
  data = list;
  safefile.writeJson(file(), list);
  changed();
}
const clean = (s: string): string => activity.redact(secretguard.scrubText(s).text).replace(/\s+/g, ' ').trim().slice(0, 200);

export const view = (): Route[] => get();
export function forget(id: string): Route[] {
  put(get().filter((r) => r.id !== id));
  return get();
}

/** The person's message goes to the thread that holds the desktop. Answers what goes with it. */
export function begin(tid: string, text: string): string {
  live.delete(tid);
  if (!learning.on()) return '';
  const last = wrote.get(tid);
  wrote.delete(tid);
  if (last && corrects(text)) {
    // It said it was done, and it was not right.
    put([...(last.before ? [last.before] : []), ...get().filter((r) => r.id !== last.id)]);
    return '';
  }
  const fits = fitting(get(), text);
  live.set(tid, { task: clean(text), moves: [], misses: [], mouse: false, took: { calls: 0 }, t0: Date.now(), given: fits.map((r) => r.id), no: false });
  return note(fits, fence);
}
export const call = (tid: string): void => {
  const l = live.get(tid);
  if (l) l.took.calls++;
};
export const move = (tid: string, m: Move): void => void live.get(tid)?.moves.push({ ...m, name: clean(m.name).slice(0, 80), ...(m.pick ? { pick: clean(m.pick).slice(0, 80) } : {}) });
export const miss = (tid: string, name: string, said: string): void => void live.get(tid)?.misses.push({ name: clean(name).slice(0, 80), said: clean(said).slice(0, 160) });
export const mouse = (tid: string): void => {
  const l = live.get(tid);
  if (l) l.mouse = true;
};
export const refused = (tid: string): void => {
  const l = live.get(tid);
  if (l) l.no = true;
};

export function onTurn(tid: string, ok: boolean): void {
  const l = live.get(tid);
  live.delete(tid);
  if (!l || !l.took.calls || !learning.on()) return;
  const mine = store.items(tid);
  const from = mine.map((i) => i.kind).lastIndexOf('user');
  const cards = mine.slice(from + 1).filter((i) => i.kind === 'approval');
  if (l.no || cards.some((i) => i.kind === 'approval' && i.status === 'denied')) return;
  if (!ok) {
    if (l.given.length && l.moves.length + l.misses.length) put(failed(get(), l.given));
    return;
  }
  const before = get();
  const took = { calls: l.took.calls, ...(cards.length ? {} : { ms: Date.now() - l.t0 }) };
  const next = merge(before, { task: l.task, moves: l.moves, misses: l.misses, mouse: l.mouse, took }, store.id().slice(0, 8), Date.now());
  if (next === before) return;
  wrote.set(tid, { id: next[0].id, before: before.find((r) => r.id === next[0].id) });
  put(next);
}
export function onThreadRemoved(tid: string): void {
  live.delete(tid);
  wrote.delete(tid);
}
