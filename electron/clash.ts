import fs from 'node:fs';
import path from 'node:path';
import type { Item } from '../shared/types';
import type { Look } from './livefiles';

// Two AIs at work in one folder. Before an edit of a file another thread changed, or is changing, since this one last
// saw it, the call is held once and the AI is told who and to read the file again (runner's PreToolUse, acp's
// onPermission). Where nothing can be held (an agent that does not ask, a shell command) the clash is told after it.
// The person gets a line in both threads. Everything is kept in memory and only while threads work: nothing is sent.

export interface ClashDeps {
  on(): boolean;
  /** Where a thread works. Null: not one to watch (Kip, a side chat, a review, a scan). */
  folder(tid: string): string | null;
  title(tid: string): string | undefined;
  notice(tid: string, level: 'info' | 'warn', text: string): void;
  /** One quiet line: an edit was held. */
  held(tid: string, text: string): void;
  /** To the agent, after its turn. */
  tell(tid: string, text: string): void;
  look(cwd: string): Look | null;
  /** The files a command changed, for the journal: it only hears of edit tools. */
  record(tid: string, files: string[]): void;
}

interface Wrote {
  at: number;
  /** About to: the call went through here and has not come back. */
  claim?: boolean;
  /** What it put in, to see later whether it is still there. */
  pieces: string[];
}

/** Held at most this often for one file before the work goes quiet: two AIs must not keep each other waiting. */
const MOST_HOLDS = 3;
/** Lines in a thread about one other thread. */
const MOST_NOTICES = 5;
const KEEP = 200_000;
/** The system tells of a changed file a moment late. */
const LATE = 80;

let deps: ClashDeps;
/** Threads at work, and since when. */
const started = new Map<string, number>();
const files = new Map<string, { name: string; by: Map<string, Wrote> }>();
/** When a thread last knew what a file held. */
const saw = new Map<string, Map<string, number>>();
const holds = new Map<string, number>();
const noticed = new Map<string, number>();
const owed = new Map<string, Map<string, string[]>>();
const looks = new Map<string, { tid: string; root: string; at: number; look: Look }>();
let over: Array<{ tid: string; root: string; at: number }> = [];

export function init(d: ClashDeps): void {
  deps = d;
}

const fold = process.platform !== 'linux';
const keyOf = (abs: string): string => (fold ? abs.toLowerCase() : abs);
const within = (a: string, b: string): boolean => {
  const r = path.relative(a, b);
  return !r || (!r.startsWith('..') && !path.isAbsolute(r));
};
const meet = (a: string, b: string): boolean => within(a, b) || within(b, a);
const flat = (s: string): string => s.replace(/\r\n/g, '\n');
const read = async (abs: string): Promise<string | null> => {
  const st = await fs.promises.stat(abs).catch(() => null);
  return st?.isFile() && st.size <= KEEP * 4 ? fs.promises.readFile(abs, 'utf8').catch(() => null) : null;
};
const ago = (ms: number): string => (ms < 5000 ? 'a moment ago' : ms < 90_000 ? `${Math.round(ms / 1000)} seconds ago` : `${Math.round(ms / 60_000)} minutes ago`);
const some = (list: string[], n = 5): string => `${list.slice(0, n).join(', ')}${list.length > n ? ` and ${list.length - n} more` : ''}`;
const called = (tid: string): string => `"${(deps.title(tid) ?? 'Another thread').replace(/\s+/g, ' ').slice(0, 80)}"`;

/** More than half of the lines somebody put in are gone: their change was written over, or replaced. */
export function lost(pieces: string[], now: string | null): boolean {
  if (now === null) return true;
  const have = new Set(flat(now).split('\n').map((l) => l.trim()));
  return pieces.some((p) => {
    const lines = flat(p).split('\n').map((l) => l.trim()).filter(Boolean);
    return lines.length > 0 && lines.filter((l) => !have.has(l)).length > lines.length / 2;
  });
}

function sight(tid: string, key: string, at: number): void {
  let m = saw.get(tid);
  if (!m) saw.set(tid, (m = new Map()));
  m.set(key, Math.max(at, m.get(key) ?? 0));
}

/** Who else changed this file: at work now, or since this thread's turn began. */
function others(tid: string, key: string): Array<[string, Wrote]> {
  const from = started.get(tid) ?? Infinity;
  return [...(files.get(key)?.by ?? [])].filter(([who, w]) => who !== tid && (started.has(who) || w.at >= from) && deps.title(who) !== undefined);
}

const place = (tid: string, file: string): { abs: string; key: string; name: string } | null => {
  const root = deps.folder(tid);
  if (!root || !file) return null;
  const abs = path.resolve(root, file);
  return { abs, key: keyOf(abs), name: (within(root, abs) ? path.relative(root, abs) : abs).replace(/\\/g, '/') };
};

export function running(tid: string, on: boolean): void {
  if (on) {
    if (deps.folder(tid)) started.set(tid, Date.now());
    return;
  }
  started.delete(tid);
  for (const [id, l] of looks) if (l.tid === tid) (l.look.stop(), looks.delete(id));
  for (const f of files.values()) if (f.by.get(tid)?.claim) f.by.delete(tid);
  if (started.size) return;
  // All quiet: the next clash is a new one.
  for (const m of [files, saw, holds, noticed, begun]) m.clear();
  over = [];
}

/**
 * An edit is about to run. Words for the AI when it has to look first, else null and the file counts as being changed
 * by this thread.
 */
export function before(tid: string, list: string[]): string | null {
  if (!deps.on() || !started.has(tid)) return null;
  const at = list.map((f) => place(tid, f)).filter((x) => !!x);
  const now = Date.now();
  const hits: Array<{ name: string; who: string; w: Wrote }> = [];
  for (const { key, name } of at) {
    const n = `${tid}|${key}`;
    if ((holds.get(n) ?? 0) >= MOST_HOLDS) continue;
    const mine = saw.get(tid)?.get(key) ?? 0;
    const w = others(tid, key).filter(([, x]) => x.at > mine).sort((a, b) => b[1].at - a[1].at)[0];
    if (!w) continue;
    holds.set(n, (holds.get(n) ?? 0) + 1);
    hits.push({ name, who: w[0], w: w[1] });
  }
  if (!hits.length) {
    for (const { key, name } of at) {
      const f = files.get(key) ?? { name, by: new Map<string, Wrote>() };
      files.set(key, f);
      const had = f.by.get(tid);
      f.by.set(tid, { at: now, claim: true, pieces: had?.pieces ?? [] });
      sight(tid, key, now);
    }
    return null;
  }
  // Told once: the next try goes through, unless it changes again.
  for (const { key } of at) sight(tid, key, now);
  const said = hits.map((h) => `${h.name}: the thread ${called(h.who)} ${h.w.claim ? 'is changing it right now' : `changed it ${ago(now - h.w.at)}`}`);
  deps.held(tid, `Held an edit once: ${said.slice(0, 3).join('; ')}. Told it to read the file again first.`);
  return `Kip Agent held this edit, not the user. Another AI works in this folder at the same time, and you have not seen its version.\n${said.join('\n')}\nRead the file again, leave the other AI's changes in, then make your edit. Don't mention this unless your changes can't go together.`;
}

/** The same for an agent that names the exact text it replaces: a small edit whose old text is still there is safe as it is. */
export async function beforeDiffs(tid: string, list: string[], diffs: Array<{ path: string; oldText: string | null }>): Promise<string | null> {
  if (!deps.on() || !started.has(tid)) return null;
  for (const d of diffs) {
    const p = place(tid, d.path);
    if (!p || !d.oldText) continue;
    const now = await read(p.abs);
    if (now !== null && d.oldText.length < now.length * 0.8 && flat(now).includes(flat(d.oldText))) sight(tid, p.key, Date.now());
  }
  return before(tid, list);
}

/** It read these. `at`: when the call began. */
export function seen(tid: string, list: string[], at: number): void {
  if (!started.has(tid)) return;
  for (const f of list) {
    const p = place(tid, f);
    if (p) sight(tid, p.key, at);
  }
}

/** The call failed or was refused: it changed nothing. */
export function dropped(tid: string, list: string[]): void {
  for (const f of list) {
    const p = place(tid, f);
    const by = p && files.get(p.key)?.by;
    const w = by?.get(tid);
    if (w?.claim) w.pieces.length ? by!.set(tid, { at: w.at, pieces: w.pieces }) : by!.delete(tid);
  }
}

/** These changed. Says so in both threads when another one changed them too. Returns what the AI wrote over without having seen it, by whom. */
async function wrote(tid: string, list: Array<{ file: string; pieces?: string[] }>, command: boolean): Promise<Map<string, string[]>> {
  const now = Date.now();
  const met = new Map<string, { kept: string[]; gone: string[] }>();
  const blind = new Map<string, string[]>();
  for (const { file, pieces } of list) {
    const p = place(tid, file);
    if (!p) continue;
    const mine = saw.get(tid)?.get(p.key) ?? 0;
    // A file is read only when somebody else is in it, or when the call does not say what it put there.
    const hit = others(tid, p.key).filter(([, w]) => !w.claim);
    const f = files.get(p.key) ?? { name: p.name, by: new Map<string, Wrote>() };
    files.set(p.key, f);
    const had = f.by.get(tid)?.pieces ?? [];
    const w: Wrote = { at: now, pieces: [...had, ...(pieces ?? [])].filter((x) => x && x.length <= KEEP).slice(-20) };
    f.by.set(tid, w);
    sight(tid, p.key, now);
    const text = hit.length || !pieces?.length ? await read(p.abs) : null;
    if (!pieces?.length && text) w.pieces = [text.slice(0, KEEP)];
    for (const [who, o] of hit) {
      const m = met.get(who) ?? { kept: [], gone: [] };
      met.set(who, m);
      const gone = lost(o.pieces, text);
      (gone ? m.gone : m.kept).push(p.name);
      if (gone && o.at > mine) blind.set(who, [...(blind.get(who) ?? []), p.name]);
    }
  }
  for (const [who, m] of met) {
    for (const [names, gone] of [[m.gone, true], [m.kept, false]] as const) {
      // One line for a file as long as nothing gets lost: a second edit there is no news.
      const fresh = names.filter((n) => {
        const k = `${[tid, who].sort().join('|')}|${n}|${gone}`;
        return !noticed.has(k) && noticed.set(k, 1);
      });
      const pair = `${tid}>${who}`;
      if (!fresh.length || (noticed.get(pair) ?? 0) >= MOST_NOTICES) continue;
      noticed.set(pair, (noticed.get(pair) ?? 0) + 1);
      const what = some(fresh);
      const it = fresh.length > 1 ? 'these' : 'this';
      const level = gone ? 'warn' : 'info';
      const left = (whose: string): string => (gone ? `Most of what ${whose} wrote there is gone.` : `What ${whose} wrote is still there.`);
      // The system says that a file changed while the command ran, not by whom.
      const me = command ? `changed while a command of the thread ${called(tid)} ran` : `the thread ${called(tid)} changed ${it} too`;
      deps.notice(tid, level, `${what}: the thread ${called(who)} changed ${it} too. ${left('it')}`);
      deps.notice(who, level, `${what}: ${me}. ${left('this thread')}`);
    }
  }
  return blind;
}

const words = (blind: Map<string, string[]>): string =>
  `[Note from Kip Agent, not typed by the user: another AI works in this folder at the same time, and your last change wrote over some of its work.\n${[...blind].map(([who, names]) => `${some(names, 20)}: changed before by the thread ${called(who)}`).join('\n')}\nRead those files again and put back what was lost (git diff can help), next to your own changes. If nothing is missing, change nothing.]`;

/** An edit is done. `pieces`: what it put in. An agent that did not ask first hears after its turn what it wrote over. */
export async function edited(tid: string, list: Array<{ file: string; pieces?: string[] }>): Promise<void> {
  if (!deps.on() || !started.has(tid) || !list.length) return;
  owe(tid, await wrote(tid, list, false));
}

function owe(tid: string, blind: Map<string, string[]>): void {
  if (!blind.size) return;
  const o = owed.get(tid) ?? new Map<string, string[]>();
  for (const [who, names] of blind) o.set(who, [...new Set([...(o.get(who) ?? []), ...names])]);
  owed.set(tid, o);
  // The turn was over before the file was read.
  if (!started.has(tid)) flush(tid);
}
/** The turn is over. */
export function flush(tid: string): void {
  const o = owed.get(tid);
  owed.delete(tid);
  if (o) deps.tell(tid, words(o));
}

// ── What the threads report (bus.onTool) ──

/** What an edit put in, where the call says it. */
function put(input: Record<string, unknown>): string[] {
  const many = Array.isArray(input.edits) ? (input.edits as Array<Record<string, unknown>>).map((e) => e?.new_string) : [];
  return [input.content, input.new_string, ...many].filter((x): x is string => typeof x === 'string' && !!x);
}
const EDITS: Record<string, string> = { Write: 'file_path', Edit: 'file_path', MultiEdit: 'file_path', NotebookEdit: 'notebook_path' };
const begun = new Map<string, number>();

/** A tool call moved on. `acp`: an agent program's own tool, whose commands are watched from here (the engine's from its hooks). */
export function onTool(tid: string, it: Extract<Item, { kind: 'tool' }>, was: string | undefined, acp: boolean): void {
  if (!started.has(tid) || was === 'done' || was === 'error') return;
  const id = `${tid}|${it.id}`;
  if (it.status === 'running') {
    if (!begun.has(id)) begun.set(id, Date.now());
    if (acp && it.toolKind === 'execute') command(tid, id);
    return;
  }
  const at = begun.get(id) ?? Date.now();
  begun.delete(id);
  const field = EDITS[it.name];
  const named = [it.input[field ?? 'file_path'], it.input.path, it.input.abs_path].filter((x): x is string => typeof x === 'string' && !!x).slice(0, 1);
  const list = it.diffs?.length ? [...new Set(it.diffs.map((d) => d.path))] : named;
  const edit = !!field || !!it.diffs?.length || ['edit', 'delete', 'move'].includes(it.toolKind ?? '');
  if (acp && it.toolKind === 'execute') void commandDone(id);
  // The engine's hook ended it already, unless the command was refused and never ran.
  else if (looks.has(it.id)) (looks.get(it.id)!.look.stop(), looks.delete(it.id));
  if (it.status === 'error') return edit ? dropped(tid, list) : undefined;
  if (it.name === 'Read' || it.toolKind === 'read') return seen(tid, list, at);
  if (edit) void edited(tid, list.map((file) => ({ file, pieces: it.diffs?.length ? it.diffs.filter((d) => d.path === file).map((d) => d.newText) : put(it.input) })));
}

// ── Shell commands ──

/** A command starts: with another thread at work in the folder, what it changes is watched. */
export function command(tid: string, id: string): void {
  const root = deps.folder(tid);
  if (!deps.on() || !root || !started.has(tid) || looks.has(id)) return;
  if (![...started.keys()].some((t) => t !== tid && meet(root, deps.folder(t) ?? ''))) return;
  const look = deps.look(root);
  if (look) looks.set(id, { tid, root, at: Date.now(), look });
}

/** It is over. `now`: hand the words back instead of keeping them for the end of the turn. */
export async function commandDone(id: string, now = false): Promise<string | null> {
  const l = looks.get(id);
  if (!l) return null;
  await new Promise((r) => setTimeout(r, LATE));
  const { files: list } = await l.look.now().catch(() => ({ files: [] }));
  l.look.stop();
  looks.delete(id);
  const mine = over.filter((o) => o.tid !== l.tid && o.at >= l.at && meet(o.root, l.root)).length;
  const open = [...looks.values()].some((o) => o.tid !== l.tid && meet(o.root, l.root));
  over = [...over.slice(-50), { tid: l.tid, root: l.root, at: Date.now() }];
  // Two threads ran commands here at once: nobody can say whose these are.
  if (!list.length || mine || open || !started.has(l.tid)) return null;
  // What another thread's edit tool wrote meanwhile is its own.
  const own = list.map((f) => ({ file: path.join(l.root, f.path) })).filter(({ file }) => ![...(files.get(keyOf(file))?.by ?? [])].some(([who, w]) => who !== l.tid && (w.claim || w.at >= l.at)));
  if (!own.length) return null;
  deps.record(l.tid, own.map((f) => f.file));
  const blind = await wrote(l.tid, own, true);
  if (!blind.size) return null;
  if (now) return words(blind);
  owe(l.tid, blind);
  return null;
}
