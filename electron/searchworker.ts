import fs from 'node:fs';
import type { DatabaseSync, StatementSync } from 'node:sqlite';
import { parentPort, workerData } from 'node:worker_threads';
import * as disk from './transcriptfile';

// Finds words in every thread's messages, on a thread of its own (search.ts starts it and ends it), so the app goes on
// while it reads. A transcript is mostly tool output, which nobody searches: what was said in each is kept in
// data/search.db, about a fifth of the size, next to the stamp its file had then.
//
// That file is a copy, never the record: a thread whose file is not as it was is read again, and a database that will not
// work is deleted and made new. Without one the answers are the same, only slower.

/** In place of a thread's id, for what the app has seen to itself: its title has the words; its messages have them; they do not. */
export const TITLE = '';
export const HIT = '+';
export const MISS = '-';

/** A search. `ids` are the threads in the app's order. */
export interface Ask {
  ask: number;
  needle: string;
  ids: string[];
  most: number;
  /** Threads written since the last search. */
  wrote: string[];
}
/** Somebody is about to search: read what a search would, and answer nothing. */
export interface Ready {
  ready: string[];
  wrote: string[];
}
/** Threads whose words must leave the file: they were removed or rewound. */
export interface Drop {
  drop: string[];
}
export type ToWorker = Ask | Ready | Drop | { stop: true };
export interface Found {
  tid: string;
  snippet: string;
}
export interface Answer {
  found: Found[];
  /** Where in `ids` it stopped: what comes after is no part of the answer. */
  last: number;
}

/** What was said in one thread: the messages, one after another with a line break between, and how long each is. */
interface Said {
  text: string;
  lens: number[];
}

const around = (text: string, i: number, long: number): string => text.slice(Math.max(0, i - 40), i + long + 60).replace(/\s+/g, ' ');

/** The words around the first message that has `needle` (lower case); null when none has. */
export function inItems(items: Iterable<{ kind: string; text?: unknown }>, needle: string): string | null {
  for (const it of items) {
    if ((it.kind !== 'user' && it.kind !== 'text') || typeof it.text !== 'string') continue;
    const i = it.text.toLowerCase().indexOf(needle);
    if (i >= 0) return around(it.text, i, needle.length);
  }
  return null;
}

/** Goes on until there are enough. Titles alone never end it: every thread named so is listed. */
export async function walk(ids: string[], most: number, look: (tid: string) => string | null | Promise<string | null>): Promise<Answer> {
  const found: Found[] = [];
  let n = 0;
  for (let i = 0; i < ids.length; i++) {
    const tid = ids[i];
    if (tid === TITLE || tid === HIT) n++;
    else if (tid !== MISS) {
      const seen = look(tid);
      const snippet = seen instanceof Promise ? await seen : seen;
      if (snippet !== null) {
        found.push({ tid, snippet });
        n++;
      }
    }
    if (tid !== TITLE && n >= most) return { found, last: i };
  }
  return { found, last: ids.length - 1 };
}

function inSaid(s: Said, needle: string): string | null {
  let at = 0;
  for (const n of s.lens) {
    const text = s.text.slice(at, at + n);
    const i = text.toLowerCase().indexOf(needle);
    if (i >= 0) return around(text, i, needle.length);
    at += n + 1;
  }
  return null;
}

/** How much of it, in lower case, stays in memory between one letter and the next, in characters. The helper ends half a minute after the last search. */
const NEAR = 50_000_000;

// secure_delete: what is deleted is overwritten, not only unlinked. Big pages: reading it all takes 0.19 s for 40 MB, 0.46 s with the usual 4 KB.
const SCHEMA = `
pragma page_size = 65536; pragma busy_timeout = 2000; pragma journal_mode = wal; pragma synchronous = normal; pragma secure_delete = on;
create table if not exists said(tid text primary key, stamp text not null, lens text not null, body) without rowid;
`;

export class Index {
  private db: DatabaseSync | null = null;
  private get!: StatementSync;
  private put!: StatementSync;
  /** Threads whose row is what their file says now. */
  private good = new Set<string>();
  private near = new Map<string, string>();
  private room = NEAR;
  private open = false;
  private closed = false;

  constructor(private threads: string, private file: string) {
    this.start();
  }

  private start(): void {
    for (let i = 0; i < 2 && !this.db; i++) {
      try {
        // Not an import: without SQLite the files are still read.
        const { DatabaseSync } = process.getBuiltinModule('node:sqlite');
        this.db = new DatabaseSync(this.file);
        this.db.exec(SCHEMA);
        this.get = this.db.prepare('select lens, body from said where tid = ?');
        this.put = this.db.prepare('insert or replace into said values (?, ?, ?, ?)');
        this.check();
      } catch {
        this.scrap();
      }
    }
  }

  /** The database is broken: gone with it, everything in it can be read again. */
  private scrap(): void {
    try { this.db?.close(); } catch { /* closed */ }
    this.db = null;
    this.open = false;
    this.good.clear();
    for (const end of ['', '-wal', '-shm']) {
      try { fs.rmSync(this.file + end, { force: true }); } catch { /* held: tried again next time */ }
    }
  }

  /** The files may have changed while nobody looked (an older version of the app, a copy put back, a kill): what no longer fits goes. */
  private check(): void {
    const old: string[] = [];
    for (const r of this.db!.prepare('select tid, stamp from said').all() as Array<{ tid: string; stamp: string }>) {
      if (disk.stamp(this.threads, r.tid) === r.stamp) this.good.add(r.tid);
      else old.push(r.tid);
    }
    if (old.length) this.remove(old);
  }

  /** Its file says something else now, or is gone. */
  private forget(tid: string): void {
    this.good.delete(tid);
    this.room += this.near.get(tid)?.length ?? 0;
    this.near.delete(tid);
  }

  private remove(tids: string[]): void {
    this.commit();
    const del = this.db!.prepare('delete from said where tid = ?');
    this.db!.exec('begin');
    for (const tid of tids) del.run(tid);
    // The log still has the old pages until it is folded in and cut.
    this.db!.exec('commit; pragma wal_checkpoint(truncate)');
  }

  drop(tids: string[]): void {
    for (const tid of tids) this.forget(tid);
    if (!this.db) return this.scrap();
    try {
      this.remove(tids);
    } catch {
      this.scrap();
    }
  }

  private kept(tid: string): Said | null {
    if (!this.db || !this.good.has(tid)) return null;
    try {
      const r = this.get.get(tid) as { lens: string; body: string | Uint8Array } | undefined;
      this.good.delete(tid); // until it proves whole
      if (r) {
        const lens = JSON.parse(r.lens) as number[];
        const text = typeof r.body === 'string' ? r.body : Buffer.from(r.body).toString('utf16le');
        if (text.length !== lens.reduce((a, n) => a + n + 1, lens.length ? -1 : 0)) return null;
        this.good.add(tid);
        return { text, lens };
      }
    } catch {
      this.scrap();
    }
    return null;
  }

  private read(tid: string): Said | null {
    try {
      // Before the read: a write in between leaves the older stamp, and the thread is read once more.
      const stamp = disk.stamp(this.threads, tid);
      if (!stamp) return null;
      const all = disk.read(this.threads, tid).flatMap((it) => ((it.kind === 'user' || it.kind === 'text') && typeof it.text === 'string' ? [it.text] : []));
      const said = { text: all.join('\n'), lens: all.map((t) => t.length) };
      this.keep(tid, stamp, said);
      return said;
    } catch {
      return null; // held by another program, or broken: opening the thread says so. Looked at again next time.
    }
  }

  private keep(tid: string, stamp: string, said: Said): void {
    if (!this.db) return;
    try {
      if (!this.open) this.db.exec('begin');
      this.open = true;
      // Text comes back from SQLite cut at a NUL and with half a surrogate pair replaced: such a thread is kept as it is in memory.
      const whole = (said.text as string & { isWellFormed(): boolean }).isWellFormed() && !said.text.includes('\0');
      this.put.run(tid, stamp, JSON.stringify(said.lens), whole ? said.text : Buffer.from(said.text, 'utf16le'));
      this.good.add(tid);
    } catch {
      this.scrap(); // a full disk too: the files are read without it
    }
  }

  /** Writes down what the last search read. After its answer: on a first search that is every thread. */
  commit(): void {
    if (!this.open) return;
    this.open = false;
    try {
      this.db?.exec('commit');
    } catch {
      this.scrap();
    }
  }

  /** `needle` undefined: only make it ready. */
  private look(tid: string, needle?: string): string | null {
    let low = this.near.get(tid);
    if (low !== undefined && needle === undefined) return null;
    // Most threads don't have the words, and in capitals or not is worked out once for all the letters typed.
    if (low !== undefined && !low.includes(needle!)) return null;
    const said = this.kept(tid) ?? this.read(tid);
    if (!said) return null;
    if (low === undefined) {
      low = said.text.toLowerCase();
      if (low.length <= this.room) {
        this.near.set(tid, low);
        this.room -= low.length;
      }
    }
    // A match over two messages is no match, so they are looked at one by one.
    return needle !== undefined && low.includes(needle) ? inSaid(said, needle) : null;
  }

  private hear(wrote: string[]): void {
    if (!this.db) this.start();
    for (const tid of wrote) this.forget(tid);
  }

  /** In short steps: a search that comes meanwhile goes first. */
  async ready(m: Ready): Promise<void> {
    this.hear(m.wrote);
    let from = performance.now();
    for (const tid of m.ready) {
      if (this.closed) return;
      if (this.room < 100_000 && this.good.has(tid)) continue; // no place for it: read when it is asked for
      this.look(tid);
      if (performance.now() - from < 10) continue;
      await new Promise((go) => setImmediate(go));
      from = performance.now();
    }
    this.commit();
  }

  async search(a: Pick<Ask, 'needle' | 'ids' | 'most' | 'wrote'>): Promise<Answer> {
    this.hear(a.wrote);
    return walk(a.ids, a.most, (tid) => this.look(tid, a.needle));
  }

  close(): void {
    this.closed = true;
    this.commit();
    try { this.db?.close(); } catch { /* closed */ }
    this.db = null;
  }
}

if (parentPort) {
  const port = parentPort;
  const { threads, file } = workerData as { threads: string; file: string };
  const index = new Index(threads, file);
  // Nothing in a search waits for anything outside it, so one ends before the next begins.
  port.on('message', async (m: ToWorker) => {
    if ('ask' in m) {
      port.postMessage({ ask: m.ask, ...(await index.search(m)) });
      index.commit();
    } else if ('ready' in m) await index.ready(m);
    else if ('drop' in m) index.drop(m.drop);
    else {
      index.close();
      port.close();
    }
  });
}
