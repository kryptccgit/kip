import { app } from 'electron';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { DatabaseSync, StatementSync } from 'node:sqlite';
import type { JournalSummary, JournalTurn, TaskRow, WorkKind } from '../shared/types';

// The execution journal: every turn of every thread (both runtimes), the tokens and money it used, its tool calls,
// the git checkpoints around it, and how it ended. One SQLite file beside the index (`data/journal.db`, WAL), written
// from main only, in small synchronous statements.
//
// `events` is the record: append-only, one row per thing that happened. `turns` is a projection of it, kept up to
// date in the same transaction and rebuildable from the events alone (`rebuild`). Nothing here sends anything anywhere
// or reaches a model: it is for the window (Activity, Runs), crash recovery and the person's own totals.
//
// Crash recovery: a turn still marked running when the app opens was cut off by a crash, a kill or a closed app. Those
// are marked interrupted at start (`init`), before any thread can run, and listed for the person (`interrupted`).

type Db = DatabaseSync;
let db: Db | null = null;
let failed = '';
const cache = new Map<string, StatementSync>();
const q = (sql: string): StatementSync => {
  let s = cache.get(sql);
  if (!s) {
    s = db!.prepare(sql);
    cache.set(sql, s);
  }
  return s;
};

/** The turn running now, per thread, and the last one (usage rows can land just after a turn ends). */
const current = new Map<string, string>();
const last = new Map<string, string>();
/** How the running turn ended, once known (a result row, a stop, a failure). */
const outcome = new Map<string, 'done' | 'failed' | 'stopped'>();
/** Threads just forgotten, with nothing written for them since: forgetting one again need not read all of `events`. */
const empty = new Set<string>();
/** Threads whose next turn the app started (a message sent with `machine: true`). */
const appNext = new Set<string>();
/** The next turn of this thread was started by the app, not the person. */
export function markApp(tid: string): void {
  appNext.add(tid);
}

export interface Deps {
  /** The thread's project and what it runs on now. */
  thread(tid: string): { project?: string; provider?: string; model?: string; agent?: string } | undefined;
  /** Was this turn started by the app (an automation, a teammate, Kip, PR Watch, a reping seat), not the person? */
  byApp(tid: string): boolean;
  log(level: 'info' | 'warn' | 'error', msg: string): void;
}
let deps: Deps;

const SCHEMA = `
create table if not exists meta(k text primary key, v text);
create table if not exists events(seq integer primary key, at integer not null, tid text, kind text not null, turn text, data text);
create index if not exists events_turn on events(turn);
create index if not exists events_kind on events(kind, at);
create table if not exists turns(
  id text primary key, tid text not null, project text, started integer not null, ended integer,
  status text not null, provider text, model text, by text,
  input integer not null default 0, output integer not null default 0, cache_read integer not null default 0,
  cache_write integer not null default 0, cost real not null default 0, tools integer not null default 0, errors integer not null default 0,
  snap_before text, snap_after text, seen integer not null default 0
);
create index if not exists turns_tid on turns(tid, started);
create index if not exists turns_started on turns(started);
create index if not exists turns_status on turns(status);
`;

/** The turns the last close cut off (a crash or a quit) that have a copy of the folder from their start and none from their end: main.ts takes that one now. */
export let openEnds: Array<{ id: string; tid: string; before: string }> = [];

/** Open the journal; mark turns cut off last time as interrupted. Call before anything can start a turn. */
export async function init(d: Deps): Promise<void> {
  deps = d;
  try {
    const { DatabaseSync } = await import('node:sqlite');
    const dir = path.join(app.getPath('userData'), 'data');
    fs.mkdirSync(dir, { recursive: true });
    const file = path.join(dir, 'journal.db');
    try {
      db = new DatabaseSync(file);
      db.exec('pragma journal_mode = wal; pragma synchronous = normal; pragma busy_timeout = 2000;');
      db.exec(SCHEMA);
      q('select count(*) n from turns').get();
    } catch (e) {
      // A journal that won't open is set aside, never written over: the history in it stays for whoever wants it.
      try { db?.close(); } catch { /* closed */ }
      db = null;
      const aside = `${file}.corrupt-${Date.now()}`;
      try { fs.renameSync(file, aside); } catch { /* not there */ }
      d.log('warn', `journal could not be read (${(e as Error).message}); kept it as ${path.basename(aside)} and started a new one`);
      db = new DatabaseSync(file);
      db.exec('pragma journal_mode = wal; pragma synchronous = normal; pragma busy_timeout = 2000;');
      db.exec(SCHEMA);
    }
    // Columns added after the first release of the journal.
    const cols = new Set((db.prepare('pragma table_info(turns)').all() as Array<{ name: string }>).map((c) => c.name));
    if (!cols.has('agent')) db.exec('alter table turns add column agent text');
    if (!cols.has('unpriced')) db.exec('alter table turns add column unpriced integer not null default 0');
    const cut = q("select id, tid, snap_before, snap_after from turns where status = 'running'").all() as Array<{ id: string; tid: string; snap_before: string | null; snap_after: string | null }>;
    // Quitting ends a running turn in the record ("stopped") but leaves no time for its copy: the turns that ended with the
    // last thing written here. An older one without a copy is left out: the folder says nothing about its end by now.
    const quit = q("select id, tid, snap_before, snap_after from turns where status != 'running' and ended >= (select at from events order by seq desc limit 1) - 5000").all() as typeof cut;
    openEnds = [...cut, ...quit].filter((t) => t.snap_before && !t.snap_after).map((t) => ({ id: t.id, tid: t.tid, before: t.snap_before! }));
    if (cut.length) {
      tx(() => {
        for (const t of cut) {
          event(t.tid, 'turn.interrupted', t.id, {});
          q("update turns set status = 'interrupted' where id = ?").run(t.id);
        }
      });
      d.log('info', `journal: ${cut.length} turn(s) were cut off when the app last closed`);
    }
  } catch (e) {
    failed = (e as Error).message;
    db = null;
    d.log('warn', `journal off: ${failed}`);
  }
}

export const ready = (): boolean => !!db;
/** The open database, for stores that keep their tables in the journal's file (findings.ts). */
export const handle = (): Db | null => db;

export function close(): void {
  try { db?.close(); } catch { /* closed */ }
  db = null;
  cache.clear();
  current.clear();
  last.clear();
  outcome.clear();
  appNext.clear();
  empty.clear();
  book = null;
}

function tx(fn: () => void): void {
  if (!db) return;
  db.exec('begin');
  try {
    fn();
    db.exec('commit');
  } catch (e) {
    try { db.exec('rollback'); } catch { /* already gone */ }
    deps.log('warn', `journal: ${(e as Error).message}`);
  }
}

function event(tid: string | null, kind: string, turn: string | null, data: Record<string, unknown>, at = Date.now()): void {
  if (tid) empty.delete(tid);
  q('insert into events(at, tid, kind, turn, data) values (?, ?, ?, ?, ?)').run(at, tid, kind, turn, JSON.stringify(data));
}

/** Guarded: a journal that fails never stops a thread. */
function safe(fn: () => void): void {
  if (!db) return;
  try {
    fn();
  } catch (e) {
    deps.log('warn', `journal: ${(e as Error).message}`);
  }
}

// ── What the runtimes report (through bus.ts and usage.ts) ────────────────

/** A thread started or stopped working. */
export function running(tid: string, on: boolean): void {
  safe(() => {
    if (on) {
      if (current.has(tid)) return;
      const id = crypto.randomUUID();
      const t = deps.thread(tid);
      const by = appNext.delete(tid) || deps.byApp(tid) ? 'app' : 'person';
      current.set(tid, id);
      last.set(tid, id);
      outcome.delete(tid);
      const cutBefore = (q("select id from turns where tid = ? and status = 'interrupted' and seen = 0").all(tid) as Array<{ id: string }>).map((r) => r.id);
      tx(() => {
        // A new turn in a cut-off thread is how it was picked up: it leaves the home screen's list.
        for (const old of cutBefore) {
          event(tid, 'turn.seen', old, {});
          q('update turns set seen = 1 where id = ?').run(old);
        }
        // One time for the row and its event, so a rebuild from the events gives the same row (a unit test found them 1 ms apart).
        const at = Date.now();
        event(tid, 'turn.start', id, { provider: t?.provider, model: t?.model, by, ...(t?.agent ? { agent: t.agent } : {}) }, at);
        q("insert into turns(id, tid, project, started, status, provider, model, by, agent) values (?, ?, ?, ?, 'running', ?, ?, ?, ?)").run(id, tid, t?.project ?? null, at, t?.provider ?? null, t?.model || null, by, t?.agent ?? null);
      });
      return;
    }
    const id = current.get(tid);
    if (!id) return;
    current.delete(tid);
    const how = outcome.get(tid) ?? 'stopped';
    outcome.delete(tid);
    tx(() => {
      const at = Date.now();
      event(tid, 'turn.end', id, { status: how }, at);
      q('update turns set status = ?, ended = ? where id = ?').run(how, at, id);
    });
  });
}

const MOVE = 'update turns set provider = ?, model = ? where id = ?';
/** Auto model picked another model for the turn that just started: the turn is opened before Auto has read the message. */
export function moved(tid: string, provider: string, model: string): void {
  safe(() => {
    const id = current.get(tid);
    const t = id ? turn(id) : null;
    if (!id || !model || (t?.provider === provider && t.model === model)) return;
    tx(() => {
      event(tid, 'turn.model', id, { provider, model });
      touched.add(id);
      q(MOVE).run(provider, model, id);
    });
  });
}

/** How the running turn ends: a result row, or a stop or failure with none. */
export function ended(tid: string, how: 'done' | 'failed' | 'stopped'): void {
  if (current.has(tid)) return void outcome.set(tid, how);
  // The result row came just after the thread stopped working: correct the turn that just closed as "stopped".
  const id = last.get(tid);
  if (!id || how === 'stopped') return;
  safe(() => {
    const t = q('select status, ended from turns where id = ?').get(id) as { status: string; ended: number | null } | undefined;
    if (!t || t.status !== 'stopped' || !t.ended || Date.now() - t.ended > 5000) return;
    tx(() => {
      event(tid, 'turn.end', id, { status: how });
      q('update turns set status = ? where id = ?').run(how, id);
    });
  });
}

/** A tool call finished (ok or not). files: what it edited, when the call says (Edit, Write, an agent's diff). */
export function tool(tid: string, name: string, ok: boolean, files?: string[]): void {
  safe(() => {
    const id = current.get(tid) ?? last.get(tid);
    if (!id) return;
    tx(() => {
      event(tid, 'tool', id, { name, ok, ...(ok && files?.length ? { files: files.slice(0, 50) } : {}) });
      q(`update turns set tools = tools + 1${ok ? '' : ', errors = errors + 1'} where id = ?`).run(id);
    });
  });
}

// A use row: adds to the turn's totals, marks it unpriced when tokens had no known price (its cost is not known, not zero),
// and names the model when the turn started without one (an agent names its model only once it answers).
const USE = "update turns set input = input + ?, output = output + ?, cache_read = cache_read + ?, cache_write = cache_write + ?, cost = cost + ?, unpriced = max(unpriced, ?), model = coalesce(nullif(model, ''), nullif(?, '')) where id = ?";

/** Files that changed while a command of this thread ran, another thread at work beside it (clash.ts). For `edits` alone. */
export function changed(tid: string, files: string[]): void {
  safe(() => {
    const id = current.get(tid) ?? last.get(tid);
    if (id && files.length) event(tid, 'files', id, { files: files.slice(0, 60) });
  });
}

/** What a turn used, as usage.ts records it. Several rows per turn when it used several models. */
export function used(tid: string, r: { model: string; input: number; output: number; cacheRead: number; cacheWrite: number; cost: number; unpriced?: boolean }): void {
  safe(() => {
    const id = current.get(tid) ?? last.get(tid);
    if (!id) return;
    tx(() => {
      event(tid, 'use', id, r);
      q(USE).run(r.input, r.output, r.cacheRead, r.cacheWrite, r.cost, r.unpriced ? 1 : 0, r.model ?? '', id);
      touched.add(id);
    });
  });
}

/** The thread's turn now (running, or the one that just ended): taken when a snapshot starts, since it lands later. */
export const turnOf = (tid: string): string | undefined => current.get(tid) ?? last.get(tid);

/** The git checkpoints around a turn (the Changes panel's "Last turn" snapshots). `late`: taken at the next start, not when the turn ended (cutEnds). */
export function snap(tid: string, id: string | undefined, which: 'before' | 'after', tree: string, late = false): void {
  safe(() => {
    if (!id) return;
    tx(() => {
      event(tid, `snap.${which}`, id, { tree, ...(late ? { late } : {}) });
      q(`update turns set ${which === 'before' ? 'snap_before' : 'snap_after'} = ? where id = ?`).run(tree, id);
    });
  });
}

/**
 * The thread's turns that a close cut off (a crash or a quit). A copy of the folder from their end was taken at the next
 * start, so it also holds what the person changed while the app was closed: it does not say what the turn did.
 */
export function cutEnds(tid: string): Set<string> {
  if (!db) return new Set();
  const rows = q(`select id from turns where tid = ? and status = 'interrupted'
    union select turn from events where kind = 'snap.after' and tid = ? and json_extract(data, '$.late') = 1`).all(tid, tid) as Array<{ id: string }>;
  return new Set(rows.map((r) => r.id));
}

/**
 * The files these threads' tools edited since a time, by thread, in the order first seen. Only edits a tool call
 * names (Edit, Write, MultiEdit, NotebookEdit, an agent's diff), and what a command changed while another thread
 * worked in the same folder (`changed`). What a command changed at any other time is not here.
 */
export function edits(tids: string[], since: number): Map<string, string[]> {
  const out = new Map<string, string[]>();
  if (!db || !tids.length) return out;
  try {
    const rows = db.prepare(`select tid, data from events where kind in ('tool', 'files') and at >= ? and tid in (${tids.map(() => '?').join(',')}) order by seq`).all(since, ...tids) as Array<{ tid: string; data: string }>;
    for (const r of rows) {
      const files = (JSON.parse(r.data || '{}') as { files?: unknown }).files;
      if (!Array.isArray(files)) continue;
      const have = out.get(r.tid) ?? [];
      for (const f of files) if (typeof f === 'string' && !have.includes(f)) have.push(f);
      out.set(r.tid, have);
    }
  } catch (e) {
    deps.log('warn', `journal: ${(e as Error).message}`);
  }
  return out;
}

/**
 * Auto model sorted a message in a way worth learning from: `cheap` (it looked hard and started on the everyday tier),
 * `up` (the thread went up a tier because a check failed twice, the person said the last try did not work, or asked).
 * An event with no turn: nothing in `turns` is built from it, so `rebuild` has no line for it.
 */
export function routed(tid: string, project: string, kind: 'cheap' | 'up', tier: string): void {
  safe(() => event(tid, 'route', null, { project, kind, tier }));
}

/**
 * Of the messages in a project that started on the everyday tier because they only looked hard (the last 20, in the
 * last 30 days), how many had to go up later in the same thread (an `up` before the thread's next cheap start).
 */
export function routeStats(project: string, now = Date.now()): { starts: number; raised: number } {
  const none = { starts: 0, raised: 0 };
  if (!db || !project) return none;
  try {
    const rows = q("select tid, data from events where kind = 'route' and at >= ? and json_extract(data, '$.project') = ? order by seq").all(now - 30 * 86_400_000, project) as Array<{ tid: string; data: string }>;
    const starts: Array<{ tid: string; raised: boolean }> = [];
    const open = new Map<string, { tid: string; raised: boolean }>();
    for (const r of rows) {
      const kind = (JSON.parse(r.data || '{}') as { kind?: string }).kind;
      if (kind === 'cheap') {
        const s = { tid: r.tid, raised: false };
        starts.push(s);
        open.set(r.tid, s);
      } else if (kind === 'up') {
        const s = open.get(r.tid);
        if (s) {
          s.raised = true;
          open.delete(r.tid);
        }
      }
    }
    const recent = starts.slice(-20);
    return { starts: recent.length, raised: recent.filter((s) => s.raised).length };
  } catch (e) {
    deps.log('warn', `journal: ${(e as Error).message}`);
    return none;
  }
}

/**
 * A turn belongs to a task of the person's (electron/verify.ts): `task` is the task's first turn. And what the
 * project's checks said about it. Read by `tasks` alone: nothing in `turns` is built from either.
 */
export function task(tid: string, turn: string, d: { task: string; kind: WorkKind; project: string }): void {
  safe(() => event(tid, 'task', turn, d));
}
export function checked(tid: string, turn: string, ok: boolean): void {
  safe(() => event(tid, 'check', turn, { ok }));
}

type TaskEvent = { seq: number; k: string; id: string; d: string; e: number; at: number; p: string | null; m: string | null; c: number | null; u: number };
const TASK_COLS = 'e.seq seq, e.kind k, e.turn id, e.data d, e.at e, t.started at, t.provider p, t.model m, t.cost c, t.unpriced u';

/** Events of tasks and checks, in order, into one row a turn. */
function taskRows(events: Iterable<{ id: string; check: boolean; ok: boolean; row: TaskRow }>): TaskRow[] {
  const by = new Map<string, TaskRow>();
  for (const e of events) {
    if (!e.check) by.set(e.id, { ...e.row });
    else {
      const row = by.get(e.id);
      if (row) row.ok = e.ok;
    }
  }
  return [...by.values()];
}

/** One of those events. Null: a turn that names no task. */
function taskEvent(r: TaskEvent): BookLine | null {
  const d = JSON.parse(String(r.d || '{}')) as { task?: string; kind?: WorkKind; project?: string; ok?: boolean };
  const check = r.k === 'check';
  if (!check && !d.task) return null;
  return { id: r.id, e: r.e, check, ok: !!d.ok, row: { task: d.task ?? '', kind: d.kind ?? 'other', project: d.project ?? '', at: Number(r.at), ...spent(r) } };
}
const spent = (r: Pick<TaskEvent, 'p' | 'm' | 'c' | 'u'>): Pick<TaskRow, 'key' | 'cost'> => ({ key: `${r.p ?? 'claude'}::${r.m ?? ''}`, cost: Number(r.u) ? null : Number(r.c ?? 0) });

/**
 * The book of tasks as read so far, kept because the cost guess asks for all of it at every pause in typing. Only what was
 * written since is read again, and the turns in `touched`, whose cost or model changed. Dropped when anything is forgotten.
 */
interface BookLine {
  id: string;
  /** When the event was written: `since` goes by it. */
  e: number;
  check: boolean;
  ok: boolean;
  row: TaskRow;
}
let book: { since: number; seq: number; lines: BookLine[]; at: Map<string, BookLine[]> } | null = null;
const touched = new Set<string>();

function readBook(since: number): BookLine[] {
  if (!book || since < book.since) book = { since, seq: 0, lines: [], at: new Map() };
  const b = book;
  if (touched.size) {
    for (const id of touched) {
      const lines = b.at.get(id);
      const t = lines && (q('select provider p, model m, cost c, unpriced u from turns where id = ?').get(id) as Pick<TaskEvent, 'p' | 'm' | 'c' | 'u'> | undefined);
      if (t) for (const l of lines) Object.assign(l.row, spent(t));
    }
    touched.clear();
  }
  // By kind and time for the first read (`events_kind`); from the last one on for the few that came since.
  const more = b.seq
    ? q(`select ${TASK_COLS} from events e cross join turns t on t.id = e.turn where e.seq > ? and +e.kind in ('task', 'check') order by e.seq`).all(b.seq)
    : q(`select ${TASK_COLS} from events e join turns t on t.id = e.turn where e.kind in ('task', 'check') and e.at >= ? order by e.seq`).all(since);
  for (const r of more as unknown as TaskEvent[]) {
    b.seq = r.seq;
    const l = taskEvent(r);
    if (!l) continue;
    b.lines.push(l);
    b.at.get(l.id)?.push(l) ?? b.at.set(l.id, [l]);
  }
  return b.lines;
}

/** Finished turns that belong to a task, oldest first, with what they cost and how the checks went, since a time. */
export function tasks(since: number): TaskRow[] {
  if (!db) return [];
  try {
    const lines = readBook(since);
    return taskRows(lines.filter((l) => l.e >= since));
  } catch (e) {
    book = null;
    deps.log('warn', `journal: ${(e as Error).message}`);
    return [];
  }
}

/** The same for one task, from its thread's turns: a task never leaves its thread. */
export function tasksIn(tid: string, task: string): TaskRow[] {
  if (!db) return [];
  try {
    const rows = q(`select ${TASK_COLS} from turns t cross join events e indexed by events_turn on e.turn = t.id where t.tid = ? and e.kind in ('task', 'check') order by e.seq`).all(tid) as unknown as TaskEvent[];
    return taskRows(rows.map(taskEvent).filter((l) => !!l && (l.check || l.row.task === task)) as BookLine[]);
  } catch (e) {
    deps.log('warn', `journal: ${(e as Error).message}`);
    return [];
  }
}

/** The person saw an interrupted turn (carried on, or dismissed): it leaves the recovery list. */
export function seen(ids: string[]): void {
  safe(() => tx(() => {
    for (const id of ids) {
      event(null, 'turn.seen', id, {});
      q('update turns set seen = 1 where id = ?').run(id);
    }
  }));
}

// ── Reads, for the window ─────────────────────────────────────────────────

const row = (r: Record<string, unknown>): JournalTurn => ({
  id: String(r.id),
  tid: String(r.tid),
  project: (r.project as string) ?? undefined,
  started: Number(r.started),
  ended: r.ended == null ? undefined : Number(r.ended),
  status: r.status as JournalTurn['status'],
  provider: (r.provider as string) ?? undefined,
  model: (r.model as string) ?? undefined,
  by: r.by === 'app' ? 'app' : 'person',
  agent: (r.agent as string) ?? undefined,
  input: Number(r.input),
  output: Number(r.output),
  cacheRead: Number(r.cache_read),
  cacheWrite: Number(r.cache_write),
  cost: Number(r.cost),
  ...(Number(r.unpriced) ? { unpriced: true } : {}),
  tools: Number(r.tools),
  errors: Number(r.errors),
  snapBefore: (r.snap_before as string) ?? undefined,
  snapAfter: (r.snap_after as string) ?? undefined,
});

/** Turns, newest first: all, or one thread's, or one project's. */
export function turns(o: { tid?: string; project?: string; limit?: number; before?: number } = {}): JournalTurn[] {
  if (!db) return [];
  const where: string[] = [];
  const args: Array<string | number> = [];
  if (o.tid) (where.push('tid = ?'), args.push(o.tid));
  if (o.project) (where.push('project = ?'), args.push(o.project));
  if (o.before) (where.push('started < ?'), args.push(o.before));
  const lim = Math.min(500, Math.max(1, o.limit ?? 100));
  return (db.prepare(`select * from turns${where.length ? ` where ${where.join(' and ')}` : ''} order by started desc limit ${lim}`).all(...args) as Array<Record<string, unknown>>).map(row);
}

export function turn(id: string): JournalTurn | null {
  if (!db) return null;
  const r = q('select * from turns where id = ?').get(id) as Record<string, unknown> | undefined;
  return r ? row(r) : null;
}

/** Turns the app's last close cut off, that the person has not dealt with: one per thread, the newest. */
export function interrupted(): JournalTurn[] {
  if (!db) return [];
  const all = (q("select * from turns where status = 'interrupted' and seen = 0 order by started desc").all() as Array<Record<string, unknown>>).map(row);
  const one = new Map<string, JournalTurn>();
  for (const t of all) if (!one.has(t.tid)) one.set(t.tid, t);
  return [...one.values()];
}

/** Every interrupted, unseen turn of a thread (to mark them all seen at once). */
export function interruptedOf(tid: string): string[] {
  if (!db) return [];
  return (q("select id from turns where tid = ? and status = 'interrupted' and seen = 0").all(tid) as Array<{ id: string }>).map((r) => r.id);
}

/** Totals since a time: overall, by day, by model, by project, and by who started the turn. */
export function summary(since: number): JournalSummary {
  const empty: JournalSummary = { since, turns: 0, failed: 0, interrupted: 0, tools: 0, input: 0, output: 0, cacheRead: 0, cacheWrite: 0, cost: 0, unpriced: 0, ms: 0, byModel: [], byProject: [], byWho: [], byAgent: [], byDay: [], ...(failed ? { off: failed } : {}) };
  if (!db) return empty;
  const tot = q(`select count(*) n, sum(status = 'failed') f, sum(status = 'interrupted') i, sum(tools) t, sum(input) inp, sum(output) o, sum(cache_read) cr, sum(cache_write) cw, sum(cost) c, sum(unpriced) u,
      sum(case when ended is not null then ended - started else 0 end) ms from turns where started >= ?`).get(since) as Record<string, number | null>;
  const grp = (col: string) =>
    (db!.prepare(`select coalesce(${col}, '') k, count(*) n, sum(input + output + cache_read + cache_write) tok, sum(cost) c, sum(unpriced) u from turns where started >= ? group by k order by c desc, tok desc limit 20`).all(since) as Array<Record<string, unknown>>).map((r) => ({ key: String(r.k), turns: Number(r.n), tokens: Number(r.tok ?? 0), cost: Number(r.c ?? 0), unpriced: Number(r.u ?? 0) }));
  const days = (q(`select date(started / 1000, 'unixepoch', 'localtime') d, count(*) n, sum(input + output + cache_read + cache_write) tok, sum(cost) c, sum(unpriced) u from turns where started >= ? group by d order by d`).all(since) as Array<Record<string, unknown>>).map((r) => ({ key: String(r.d), turns: Number(r.n), tokens: Number(r.tok ?? 0), cost: Number(r.c ?? 0), unpriced: Number(r.u ?? 0) }));
  const n = (v: number | null | undefined): number => Number(v ?? 0);
  return {
    since,
    turns: n(tot.n),
    failed: n(tot.f),
    interrupted: n(tot.i),
    tools: n(tot.t),
    input: n(tot.inp),
    output: n(tot.o),
    cacheRead: n(tot.cr),
    cacheWrite: n(tot.cw),
    cost: n(tot.c),
    unpriced: n(tot.u),
    ms: n(tot.ms),
    byModel: grp('model'),
    byProject: grp('project'),
    byWho: grp('by'),
    byAgent: grp('agent').filter((g) => g.key),
    byDay: days,
  };
}

/** Throw away a thread's turns (the thread was deleted). Its events stay, so a rebuild would bring them back: they go too. */
export function forget(tid: string): void {
  forgetAll([tid]);
}

/** Several at once (a project removed): `events` has no index by thread, so each go reads all of it. */
export function forgetAll(tids: string[]): void {
  const has = tids.filter((t) => !empty.has(t));
  if (has.length) {
    const ids = JSON.stringify(has);
    safe(() => {
      let done = false;
      tx(() => {
        q('delete from turns where tid in (select value from json_each(?))').run(ids);
        q('delete from events where tid in (select value from json_each(?))').run(ids);
        done = true;
      });
      if (done) for (const t of has) empty.add(t);
    });
    book = null;
  }
  for (const tid of tids) {
    current.delete(tid);
    last.delete(tid);
    outcome.delete(tid);
  }
}

/** Build `turns` again from `events` alone: the projection is only ever a reading of the record. */
export function rebuild(): number {
  if (!db) return 0;
  book = null;
  let n = 0;
  tx(() => {
    q('delete from turns').run();
    const evs = db!.prepare('select at, tid, kind, turn, data from events order by seq').iterate() as Iterable<{ at: number; tid: string | null; kind: string; turn: string | null; data: string }>;
    for (const e of evs) {
      if (!e.turn) continue;
      const d = JSON.parse(e.data || '{}') as Record<string, unknown>;
      switch (e.kind) {
        case 'turn.start':
          q("insert or replace into turns(id, tid, project, started, status, provider, model, by, agent) values (?, ?, ?, ?, 'running', ?, ?, ?, ?)").run(e.turn, e.tid ?? '', (deps.thread(e.tid ?? '')?.project) ?? null, e.at, (d.provider as string) ?? null, (d.model as string) || null, (d.by as string) ?? 'person', (d.agent as string) ?? null);
          n++;
          break;
        case 'turn.end':
          q('update turns set status = ?, ended = ? where id = ?').run(String(d.status ?? 'stopped'), e.at, e.turn);
          break;
        case 'turn.model':
          q(MOVE).run(String(d.provider ?? ''), String(d.model ?? ''), e.turn);
          break;
        case 'turn.interrupted':
          q("update turns set status = 'interrupted' where id = ?").run(e.turn);
          break;
        case 'turn.seen':
          q('update turns set seen = 1 where id = ?').run(e.turn);
          break;
        case 'tool':
          q(`update turns set tools = tools + 1${d.ok ? '' : ', errors = errors + 1'} where id = ?`).run(e.turn);
          break;
        case 'use':
          q(USE).run(Number(d.input ?? 0), Number(d.output ?? 0), Number(d.cacheRead ?? 0), Number(d.cacheWrite ?? 0), Number(d.cost ?? 0), d.unpriced ? 1 : 0, String(d.model ?? ''), e.turn);
          break;
        case 'snap.before':
          q('update turns set snap_before = ? where id = ?').run(String(d.tree ?? ''), e.turn);
          break;
        case 'snap.after':
          q('update turns set snap_after = ? where id = ?').run(String(d.tree ?? ''), e.turn);
          break;
      }
    }
    // Turns that are not running now and never ended were cut off.
    for (const [, id] of current) q("update turns set status = 'running' where id = ?").run(id);
    q(`update turns set status = 'interrupted' where status = 'running' and id not in (${[...current.values()].map(() => '?').join(',') || "''"})`).run(...current.values());
  });
  return n;
}
