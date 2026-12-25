import { app } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import { Worker } from 'node:worker_threads';
import * as store from './store';
import { HIT, MISS, TITLE, inItems, walk, type Answer, type Found, type ToWorker } from './searchworker';

// Search over titles and messages of every thread (Ctrl+K, `/find` in the terminal). Titles, and threads with words not on
// disk yet, are looked at here; the rest by searchworker.ts on a thread of its own, which opening the search box starts and
// half a quiet minute ends. Nothing of it runs before that.

const MOST = 40;
const dir = (): string => path.join(app.getPath('userData'), 'data');
const file = (): string => path.join(dir(), 'search.db');

interface Helper {
  w: Worker;
  asks: Map<number, { done(a: Answer): void; failed(e: Error): void }>;
}
let helper: Helper | null = null;
let asked = 0;
let idle: ReturnType<typeof setTimeout> | null = null;
/** Threads written since the helper last heard. A new one looks at every file itself. */
const wrote = new Set<string>();
/** Threads removed or rewound just now, for one message about all of them. */
const leaving: string[] = [];
let log: (msg: string) => void = () => undefined;

export function init(say: (msg: string) => void): void {
  log = say;
  store.onTranscript({
    wrote: (tid) => helper && wrote.add(tid),
    // Their words leave the search file too, unless there is none.
    gone: (tid) => {
      if (!helper && !fs.existsSync(file())) return;
      if (!leaving.length) setImmediate(clear);
      leaving.push(tid);
    },
  });
}

function clear(): void {
  try {
    tell({ drop: leaving.splice(0) });
  } catch (e) {
    log(`search helper: ${(e as Error).message}`); // the next one that starts finds them gone
  }
}

function start(): Helper {
  const asks: Helper['asks'] = new Map();
  const w = new Worker(path.join(__dirname, 'searchworker.js'), { workerData: { threads: path.join(dir(), 'threads'), file: file() } });
  const h: Helper = { w, asks };
  const over = (e: Error): void => {
    if (helper === h) helper = null;
    for (const a of asks.values()) a.failed(e);
    asks.clear();
  };
  w.on('message', (m: Answer & { ask: number }) => {
    asks.get(m.ask)?.done(m);
    asks.delete(m.ask);
  });
  w.on('error', over);
  w.on('exit', () => over(new Error('the search helper ended')));
  w.unref();
  wrote.clear();
  return h;
}

function tell(m: ToWorker): Helper {
  helper ??= start();
  helper.w.postMessage(m);
  if (idle) clearTimeout(idle);
  idle = setTimeout(rest, 30_000);
  idle.unref();
  return helper;
}

/** Nobody searches: the helper and its memory go. */
function rest(): void {
  idle = null;
  if (helper?.asks.size) return void (idle = setTimeout(rest, 30_000)).unref();
  helper?.w.postMessage({ stop: true } satisfies ToWorker);
  helper = null;
}

export function stop(): void {
  if (idle) clearTimeout(idle);
  void helper?.w.terminate();
  helper = null;
}

function ask(needle: string, ids: string[]): Promise<Answer> {
  return new Promise((done, failed) => {
    const id = ++asked;
    const h = tell({ ask: id, needle, ids, most: MOST, wrote: [...wrote] });
    wrote.clear();
    h.asks.set(id, { done, failed });
  });
}

/** The search box opened: the helper reads while the words are typed. */
export function ready(): void {
  try {
    tell({ ready: store.threads().flatMap((t) => (store.unsaved(t.id) ? [] : [t.id])), wrote: [...wrote] });
    wrote.clear();
  } catch (e) {
    log(`search helper: ${(e as Error).message}`); // the search itself does without it
  }
}

/** Without the helper: every transcript here, letting the app go on in between. */
async function slow(needle: string, ids: string[]): Promise<Answer> {
  let from = performance.now();
  const r = await walk(ids, MOST, async (tid) => {
    if (performance.now() - from > 12) {
      store.evict();
      await new Promise((go) => setImmediate(go));
      from = performance.now();
    }
    try {
      return store.thread(tid) ? inItems(store.items(tid), needle) : null;
    } catch {
      return null; // held by another program
    }
  });
  store.evict();
  return r;
}

/** Threads whose title or messages have the words, in the app's order, until there are 40. One found by its title has no snippet. */
export async function search(q: string): Promise<Found[]> {
  const needle = q.trim().toLowerCase();
  if (needle.length < 2) return [];
  const found = new Map<string, string>();
  const all = [...store.threads()];
  const ids = all.map((t) => {
    if (t.title.toLowerCase().includes(needle)) {
      found.set(t.id, '');
      return TITLE;
    }
    // Its file is older than what it says now, so the helper is not asked.
    const unsaved = store.unsaved(t.id);
    if (!unsaved) return t.id;
    const snippet = inItems(unsaved, needle);
    if (snippet !== null) found.set(t.id, snippet);
    return snippet === null ? MISS : HIT;
  });
  const r = await ask(needle, ids).catch((e: Error) => {
    log(`search helper: ${e.message}`);
    return slow(needle, ids);
  });
  for (const f of r.found) found.set(f.tid, f.snippet);
  // One may have been removed meanwhile.
  const still = new Set(store.threads().map((t) => t.id));
  return all.slice(0, r.last + 1).flatMap(({ id: tid }) => (found.has(tid) && still.has(tid) ? [{ tid, snippet: found.get(tid)! }] : []));
}
