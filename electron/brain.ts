import fs from 'node:fs';
import path from 'node:path';
import { app } from 'electron';
import { z } from 'zod';
import { cleanTitle, excerptOf, field, filesIn, findNotes, join, linksIn, lessonFits, noteAsk, projectFolder, rank, relink, resolver, split, YOU, type BrainAsk, type BrainNote, type BrainOpen, type BrainView, type Folders } from '../shared/brain';
import { KIP, type Item, type ThreadMeta } from '../shared/types';
import { fence } from './automations';
import * as bus from './bus';
import * as safefile from './safefile';
import * as secretguard from './secretguard';
import * as store from './store';

// Kip Brain: notes the
// person and their agents keep, one Markdown file each, in the `Brain` folder of the Kip Agent folder. The files are
// the truth: written elsewhere (Obsidian, an editor), they are read again. An agent's note goes in at once and the person
// takes out what they don't want (or, with brainAsk, says yes first). Nothing of it is in a system prompt: a thread's first message names the few notes that match it, and the
// agent reads what it needs with a tool.

const MAX_NOTES = 3000;
const MAX_SIZE = 200_000;
const BODY = 6000;
const VERSIONS = 20;
const WAITING = 40;
const WAITING_THREAD = 6;
/** Notes one thread may put in without asking, so a thread gone wrong can't fill the vault. */
const PER_THREAD = 40;
const added = new Map<string, number>();

export const on = (): boolean => store.settings().brain !== false;
const mounted = (meta: ThreadMeta | undefined): boolean => on() && !!meta && !meta.scan;
export const root = (): string => path.join(store.homeDir(), 'Brain');

let changed: () => void = () => undefined;
export function init(fn: () => void): void {
  changed = fn;
  watch();
  try {
    // Maps from before the paths were kept: written while the projects are still here to ask.
    const f = folders();
    if (Object.keys(f.projects).some((id) => (store.project(id)?.path ?? f.paths[id]) !== f.paths[id])) saveFolders(f);
  } catch (e) {
    bus.log('warn', `brain: ${(e as Error).message}`);
  }
}

// ── The files ─────────────────────────────────────────────────────────────

interface Kept extends BrainNote {
  body: string;
  because?: string;
}
export type LessonNote = Kept & { lesson: string; when: string };
const isLesson = (n: Kept): n is LessonNote => !!n.lesson;
/** By file path: read again only when its time or size changed. */
const cache = new Map<string, { at: number; size: number; note: Kept }>();

// Windows allows none of these in a file name (and "a:b" there is a hidden stream); on a Mac or Linux another editor may use them.
const NEVER = process.platform === 'win32' ? /[\\:*?"<>|\x00-\x1f]/ : /[\\\x00-\x1f]/;
/** A note's file. Never outside the Brain folder, never a dot folder, never through a link. */
function fileOf(id: string): string {
  const parts = String(id ?? '').split('/');
  if (!parts.length || parts.some((p) => !p || p.startsWith('.') || p !== p.trim() || NEVER.test(p))) throw new Error('That is not a note.');
  const file = path.join(root(), ...parts) + '.md';
  let at = root();
  for (const p of parts.slice(0, -1)) {
    at = path.join(at, p);
    if (fs.existsSync(at) && fs.lstatSync(at).isSymbolicLink()) throw new Error('That folder is a link to somewhere else.');
  }
  if (fs.existsSync(file) && !fs.lstatSync(file).isFile()) throw new Error('That is not a note.');
  return file;
}

/** Whether this computer can have a note of that name: a Mac's "How do we deploy?" can't be a file on Windows. */
export function holds(id: string): boolean {
  try {
    return !!fileOf(id);
  } catch {
    return false;
  }
}

function walk(dir: string, rel: string, depth: number, out: Kept[], seen: Set<string>): void {
  let list: fs.Dirent[];
  try {
    list = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return;
  }
  for (const e of list) {
    if (out.length >= MAX_NOTES || e.name.startsWith('.')) continue;
    const full = path.join(dir, e.name);
    if (e.isDirectory()) {
      if (depth < 5) walk(full, rel ? `${rel}/${e.name}` : e.name, depth + 1, out, seen);
      continue;
    }
    if (!e.isFile() || !/\.md$/i.test(e.name)) continue;
    try {
      const st = fs.statSync(full);
      if (st.size > MAX_SIZE) continue;
      seen.add(full);
      const had = cache.get(full);
      if (had && had.at === st.mtimeMs && had.size === st.size) {
        out.push(had.note);
        continue;
      }
      const { head, body } = split(fs.readFileSync(full, 'utf8'));
      const title = e.name.replace(/\.md$/i, '');
      const lesson = field(head, 'lesson');
      const note: Kept = { ...(lesson ? { lesson, when: field(head, 'when') ?? '', because: field(head, 'learned-from') } : {}), id: rel ? `${rel}/${title}` : title, title, folder: rel, at: st.mtimeMs, links: linksIn(body), by: field(head, 'by'), tid: field(head, 'thread-id'), thread: field(head, 'thread'), excerpt: excerptOf(body), body };
      cache.set(full, { at: st.mtimeMs, size: st.size, note });
      out.push(note);
    } catch {
      /* held by another program: it is there on the next look */
    }
  }
}
function all(): Kept[] {
  const out: Kept[] = [];
  const seen = new Set<string>();
  walk(root(), '', 0, out, seen);
  for (const k of cache.keys()) if (!seen.has(k)) cache.delete(k);
  return out;
}

let watcher: fs.FSWatcher | null = null;
let watched = '';
let soon: NodeJS.Timeout | null = null;
/** Tell the window when a file changed outside the app. Without a folder there is nothing to watch yet. */
function watch(): void {
  const dir = root();
  if (watched === dir && watcher) return;
  watcher?.close();
  watcher = null;
  if (!fs.existsSync(dir)) return;
  try {
    watcher = fs.watch(dir, { recursive: true }, () => {
      if (soon) clearTimeout(soon);
      soon = setTimeout(changed, 400);
    });
    // The folder was removed: watched again once there is one.
    watcher.on('error', () => {
      watcher?.close();
      watcher = null;
    });
    watched = dir;
  } catch {
    watcher = null;
  }
}
export function stop(): void {
  watcher?.close();
  watcher = null;
}

const plainWrite = (file: string, text: string): void => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = path.join(path.dirname(file), `.${process.pid}-${Date.now()}.tmp`);
  fs.writeFileSync(tmp, text);
  fs.renameSync(tmp, file);
  watch();
};

// ── Versions: what a note said before each change, in .history (a dot folder: Obsidian leaves it alone) ──
const pastDir = (id: string): string => path.join(root(), '.history', ...id.split('/'));
function versions(id: string): number[] {
  try {
    return fs
      .readdirSync(pastDir(id))
      .map((f) => Number(/^(\d+)\.md$/.exec(f)?.[1]))
      .filter(Boolean)
      .sort((a, b) => b - a);
  } catch {
    return [];
  }
}
/** Keeps what a note says now. Returns the version's name, to go back to. */
function keepOld(id: string, file: string): number | undefined {
  if (!fs.existsSync(file)) return undefined;
  const dir = pastDir(id);
  fs.mkdirSync(dir, { recursive: true });
  let at = Date.now();
  while (fs.existsSync(path.join(dir, `${at}.md`))) at++;
  fs.copyFileSync(file, path.join(dir, `${at}.md`));
  for (const v of versions(id).slice(VERSIONS)) fs.rmSync(path.join(dir, `${v}.md`), { force: true });
  return at;
}

// ── Which folder a project's notes are in ────────────────────────────────
const mapFile = (): string => path.join(root(), '.krypt.json');
const folders = (): Folders => {
  try {
    const f = JSON.parse(fs.readFileSync(mapFile(), 'utf8')) as Partial<Folders>;
    return { projects: f.projects ?? {}, paths: f.paths ?? {} };
  } catch {
    return { projects: {}, paths: {} };
  }
};
/** With where each project is now. One that was removed keeps the path it had: that is how it is found again. */
function saveFolders(f: Folders): void {
  const paths = { ...f.paths };
  for (const id of Object.keys(f.projects)) {
    const at = store.project(id)?.path;
    if (at) paths[id] = at;
  }
  plainWrite(mapFile(), JSON.stringify({ projects: f.projects, paths }, null, 2));
}
const samePath = (a: string, b: string): boolean => {
  const [x, y] = [path.resolve(a), path.resolve(b)];
  return process.platform === 'linux' ? x === y : x.toLowerCase() === y.toLowerCase();
};
/** A project's folder. Remembered once it has a note, so renaming the project does not lose its notes. */
function folderOf(pid: string | undefined, make = false): string {
  const p = pid && pid !== KIP ? store.project(pid) : undefined;
  if (!p || p.scratch) return YOU;
  const f = folders();
  const name = projectFolder(f, p, (id) => !!store.project(id), samePath);
  if (make && !f.projects[p.id]) saveFolders({ ...f, projects: { ...f.projects, [p.id]: name } });
  return name;
}
/** Each project's folder by id, with those added again that have no note under their new id yet. */
function places(): Record<string, string> {
  const f = folders();
  const out = { ...f.projects };
  const had = new Set(Object.values(f.projects));
  for (const p of store.projects()) {
    if (out[p.id] || p.scratch) continue;
    const name = projectFolder(f, p, (id) => !!store.project(id), samePath);
    if (had.has(name)) out[p.id] = name;
  }
  return out;
}

// ── What agents suggested ────────────────────────────────────────────────
const askFile = (): string => path.join(app.getPath('userData'), 'data', 'brain-asks.json');
let asks: BrainAsk[] | null = null;
const waiting = (): BrainAsk[] => (asks ??= safefile.readJson<{ asks?: BrainAsk[] }>(askFile(), {}, (m) => bus.log('warn', m)).asks ?? []);
function saveAsks(next: BrainAsk[]): void {
  asks = next;
  safefile.writeJson(askFile(), { asks: next });
  changed();
}
export const asked = (id: string): BrainAsk | undefined => waiting().find((a) => a.id === id);
export const askText = (a: BrainAsk): string => `${a.title}: ${a.body}`;

function settle(a: BrainAsk, status: 'saved' | 'dismissed', body?: string): void {
  if (!a.tid || !store.thread(a.tid)) return;
  const it = store.findItem(a.tid, `mem:${a.id}`);
  if (it?.kind === 'memory' && it.status === 'pending') bus.item(a.tid, { ...it, status, ...(body ? { text: `${a.title}: ${body}` } : {}) });
}

/** An agent's note: kept at once only when the person turned asking off. */
function suggest(meta: ThreadMeta, o: { title: string; body: string; about?: 'project' | 'user'; project?: string }): { kept: boolean; id: string; replaces: boolean } {
  const title = cleanTitle(o.title);
  const body = o.body.replace(/\r/g, '').trim();
  if (!title || !body) throw new Error('A note needs a title and a body.');
  if (body.length > BODY) throw new Error(`Too long for one note: keep it under ${BODY} characters, one subject per note.`);
  if (secretguard.scrubText(`${title}\n${body}`).hidden) throw new Error('That has a key or password in it. Leave it out: say where it is kept instead.');
  const pid = o.project ?? meta.projectId;
  const folder = o.about === 'user' ? YOU : folderOf(pid);
  const had = all().find((n) => n.folder === folder && n.title.toLowerCase() === title.toLowerCase());
  if (had && had.body.trim() === body) return { kept: true, id: had.id, replaces: false };
  if (had && isLesson(had) && learning.locked(had)) throw new Error('The user set this lesson to always be used as it is, so it was not changed. Tell them what is wrong with it instead.');
  const a: BrainAsk = { id: `b${store.id()}`, title: had?.title ?? title, body, folder, by: meta.projectId === KIP ? 'Kip' : 'An agent', tid: meta.id, thread: meta.projectId === KIP ? undefined : meta.title, at: Date.now(), ...(had ? { replaces: had.id } : {}) };
  if (!store.settings().brainAsk) {
    const n = (added.get(meta.id) ?? 0) + 1;
    if (n > PER_THREAD) throw new Error(`This thread has added ${PER_THREAD} notes. Stop here and tell the user what you added.`);
    added.set(meta.id, n);
    const k = keep(a, pid);
    bus.item(meta.id, { kind: 'memory', id: `mem:${a.id}`, factId: a.id, text: askText(a), note: { title: a.title, folder, body, ...(had ? { replaces: true, was: k.was } : {}) }, status: 'saved' } as Item);
    return { kept: true, id: k.id, replaces: !!had };
  }
  // The same title suggested again takes the earlier one's place.
  const rest = waiting().filter((x) => {
    const same = x.folder === folder && x.title.toLowerCase() === title.toLowerCase();
    if (same) settle(x, 'dismissed');
    return !same;
  });
  if (rest.length >= WAITING) throw new Error(`${WAITING} notes already wait for the person. Wait until they answer those.`);
  if (rest.filter((x) => x.tid === meta.id).length >= WAITING_THREAD) throw new Error(`This thread already has ${WAITING_THREAD} notes waiting for the person.`);
  if (folder !== YOU) folderOf(pid, true);
  saveAsks([...rest, a]);
  bus.item(meta.id, { kind: 'memory', id: `mem:${a.id}`, factId: a.id, text: askText(a), note: { title: a.title, folder, body, ...(had ? { replaces: true } : {}) }, status: 'pending' } as Item);
  return { kept: false, id: a.id, replaces: !!had };
}
function keep(a: BrainAsk, pid?: string): { id: string; was?: number } {
  if (a.folder !== YOU && pid) folderOf(pid, true);
  const id = `${a.folder}/${a.title}`;
  const file = fileOf(id);
  const head = fs.existsSync(file) ? split(fs.readFileSync(file, 'utf8')).head : '';
  const was = keepOld(id, file);
  plainWrite(file, join(head, { by: a.by, thread: a.thread, 'thread-id': a.tid, ...(a.how ? { lesson: a.how.lesson, when: a.how.when, 'learned-from': a.how.because } : {}) }, a.body));
  changed();
  return { id, was };
}
/** Every waiting note at once. */
export function keepAll(): number {
  const all = [...waiting()];
  for (const a of all) decide(a.id, true);
  return all.length;
}
/** Take back what an agent put in, from its line in the thread: the note goes to the trash, or says again what it said before. */
export function undo(tid: string, itemId: string): void {
  const it = store.findItem(tid, itemId);
  if (it?.kind !== 'memory' || !it.note || it.status !== 'saved') throw new Error('There is nothing to take back.');
  const id = `${it.note.folder}/${it.note.title}`;
  // Said, not passed over: under its new name agents would go on reading a note the thread says is gone.
  if (!fs.existsSync(fileOf(id))) throw new Error('That note was renamed or already removed. Look for it in the Brain.');
  if (it.note.replaces) {
    if (!it.note.was) throw new Error('Open the note to pick the version you want back.');
    restore(id, it.note.was);
  } else remove(id);
  bus.item(tid, { ...it, status: 'dismissed' });
}
/** The person's answer. A reworded body is kept as they wrote it. */
export function decide(id: string, save: boolean, body?: string): string | null {
  const a = asked(id);
  if (!a) return null;
  const text = body?.trim() || a.body;
  const note = save ? keep({ ...a, body: text }).id : null;
  saveAsks(waiting().filter((x) => x !== a));
  settle(a, save ? 'saved' : 'dismissed', save ? text : undefined);
  return note;
}

// ── Which notes get used, and which went stale ───────────────────────────
interface Use {
  at: number;
  tids: string[];
}
const useFile = (): string => path.join(app.getPath('userData'), 'data', 'brain-use.json');
let uses: Record<string, Use> | null = null;
const used = (): Record<string, Use> => (uses ??= safefile.readJson<{ notes?: Record<string, Use> }>(useFile(), {}, (m) => bus.log('warn', m)).notes ?? {});
function saveUses(next: Record<string, Use>): void {
  uses = next;
  safefile.writeJson(useFile(), { notes: next });
}
function readBy(id: string, tid: string): void {
  const had = used()[id];
  saveUses({ ...used(), [id]: { at: Date.now(), tids: [...(had?.tids ?? []).filter((t) => t !== tid), tid].slice(-500) } });
  changed();
}
/**
 * Files a note names that its project no longer has. Only where the path's first folder is there: a path written from
 * somewhere deeper in the project is not taken for a missing file.
 */
function goneFrom(id: string, body: string): string[] {
  const map = places();
  // A folder can have two ids: a project's from before it was removed, and the one it has now.
  const pid = Object.keys(map).find((k) => id.startsWith(`${map[k]}/`) && store.project(k));
  const dir = pid ? store.project(pid)?.path : undefined;
  if (!dir) return [];
  return filesIn(body).filter((f) => fs.existsSync(path.join(dir, f.split('/')[0])) && !fs.existsSync(path.join(dir, f)));
}

// ── The person's page ─────────────────────────────────────────────────────
export function view(): BrainView {
  return { on: on(), root: root(), notes: all().map(({ body: _b, because: _w, ...n }) => ({ ...n, threads: used()[n.id]?.tids.length })), asks: waiting(), projects: places() };
}
/** The person's search, through the whole of each note: the page itself has only the opening lines. */
export const search = (q: string): string[] => findNotes(all(), String(q ?? '').slice(0, 400));
export function open(id: string): BrainOpen {
  const file = fileOf(id);
  const { body } = split(fs.readFileSync(file, 'utf8'));
  const use = used()[id];
  return { id, body, at: fs.statSync(file).mtimeMs, versions: versions(id), threads: use?.tids.length ?? 0, readAt: use?.at, gone: goneFrom(id, body) };
}
/** Save what the person wrote. Refused when the file changed after it was opened, so nobody's words are lost. */
export function save(id: string, body: string, at: number): BrainOpen {
  if (typeof body !== 'string' || body.length > MAX_SIZE) throw new Error('That note is too long.');
  const file = fileOf(id);
  if (!fs.existsSync(file)) throw new Error('That note is gone. Copy your text, then make a new one.');
  if (fs.statSync(file).mtimeMs !== at) throw new Error('This note changed somewhere else while you were writing. Copy your text, press Cancel, then Edit, and paste it in.');
  const { head, body: was } = split(fs.readFileSync(file, 'utf8'));
  if (was.trim() !== body.trim()) {
    keepOld(id, file);
    plainWrite(file, join(head, {}, body));
    changed();
  }
  return open(id);
}
export function create(title: string, where: { project?: string; folder?: string }, body = ''): string {
  const t = cleanTitle(String(title ?? ''));
  if (!t) throw new Error('Give the note a name.');
  const folder = where.project ? folderOf(where.project, true) : (where.folder ?? YOU);
  const id = folder ? `${folder}/${t}` : t;
  const file = fileOf(id);
  if (fs.existsSync(file)) throw new Error(`There is already a note called "${t}" there.`);
  plainWrite(file, join('', {}, body));
  changed();
  return id;
}
/** A new name. Links to it follow, in every note. */
export function rename(id: string, title: string): string {
  const t = cleanTitle(String(title ?? ''));
  if (!t) throw new Error('Give the note a name.');
  const from = fileOf(id);
  const notes = all();
  const me = notes.find((n) => n.id === id);
  if (!me) throw new Error('That note is gone.');
  const next = me.folder ? `${me.folder}/${t}` : t;
  if (next === id) return id;
  const to = fileOf(next);
  if (next.toLowerCase() !== id.toLowerCase() && fs.existsSync(to)) throw new Error(`There is already a note called "${t}" there.`);
  // Read who linked here before the name is gone.
  const find = resolver(notes);
  const linking = notes
    .filter((n) => n.links.some((l) => find(l, n.folder) === me))
    // Worked out before the file moves: one odd name must not stop the rename half way.
    .filter((n) => holds(n.id));
  fs.renameSync(from, to);
  if (used()[id]) {
    const { [id]: mine, ...rest } = used();
    saveUses({ ...rest, [next]: mine });
  }
  if (fs.existsSync(pastDir(id)) && !fs.existsSync(pastDir(next))) {
    fs.mkdirSync(path.dirname(pastDir(next)), { recursive: true });
    fs.renameSync(pastDir(id), pastDir(next));
  }
  for (const n of linking) {
    const nid = n === me ? next : n.id;
    const file = fileOf(nid);
    const { head, body } = split(fs.readFileSync(file, 'utf8'));
    keepOld(nid, file);
    plainWrite(file, join(head, {}, relink(body, (l) => find(l, n.folder) === me, t)));
  }
  changed();
  return next;
}
/** Out of the Brain, into its .trash folder, where Obsidian puts them too. */
export function remove(id: string): void {
  const file = fileOf(id);
  const dir = path.join(root(), '.trash');
  fs.mkdirSync(dir, { recursive: true });
  let to = path.join(dir, path.basename(file));
  for (let i = 2; fs.existsSync(to); i++) to = path.join(dir, `${path.basename(file, '.md')} ${i}.md`);
  const lesson = field(split(fs.readFileSync(file, 'utf8')).head, 'lesson');
  fs.renameSync(file, to);
  if (lesson) learning.gone(id.split('/').pop()!);
  if (used()[id]) {
    const { [id]: _gone, ...rest } = used();
    saveUses(rest);
  }
  changed();
}
const versionFile = (id: string, at: number): string => {
  fileOf(id);
  if (!versions(id).includes(Number(at))) throw new Error('That version is gone.');
  return path.join(pastDir(id), `${Number(at)}.md`);
};
export const version = (id: string, at: number): string => split(fs.readFileSync(versionFile(id, at), 'utf8')).body;
export function restore(id: string, at: number): BrainOpen {
  const text = fs.readFileSync(versionFile(id, at), 'utf8');
  const file = fileOf(id);
  keepOld(id, file);
  plainWrite(file, text);
  changed();
  return open(id);
}
// ── For a linked computer (electron/brainsync.ts) ──
export const syncList = (): Array<{ id: string; at: number }> => all().map((n) => ({ id: n.id, at: n.at }));
/** The whole file, frontmatter too: who wrote it and what it was learned from go along. */
export function syncText(id: string): string | null {
  try {
    return fs.readFileSync(fileOf(id), 'utf8');
  } catch {
    return null;
  }
}
/** A note as another computer has it. What was here goes in its history; its own time is kept, so both agree which is later. */
export function syncPut(id: string, text: string, at: number): void {
  if (text.length > MAX_SIZE || text.includes('\0')) throw new Error('That is not a note.');
  const file = fileOf(id);
  if (!fs.existsSync(file) && all().length >= MAX_NOTES) throw new Error('The Brain is full.');
  keepOld(id, file);
  plainWrite(file, text);
  fs.utimesSync(file, new Date(), new Date(at));
  changed();
}
/** The note's file, or the Brain folder, for the file manager. */
export function place(id?: string): string {
  if (id) return fileOf(id);
  fs.mkdirSync(root(), { recursive: true });
  watch();
  return root();
}

// ── For the agents ────────────────────────────────────────────────────────

/** The notes a thread may read: its project's, and those about the person. Kip reads every one. */
function readable(meta: ThreadMeta): Kept[] {
  const notes = all();
  if (meta.projectId === KIP) return notes;
  const mine = folderOf(meta.projectId);
  return notes.filter((n) => [mine, YOU, ''].some((f) => n.folder === f || (f && n.folder.startsWith(`${f}/`))));
}

// ── Lessons: notes on how to do a kind of work, written by looking back (electron/learn.ts) ──
let learning: { choose(meta: ThreadMeta, fits: LessonNote[]): string[]; open(l: LessonNote): boolean; /** The person said "Always use it": no agent rewrites it. */ locked(l: LessonNote): boolean; gone(title: string): void } = { choose: () => [], open: () => false, locked: () => false, gone: () => undefined };
export function onLessons(l: typeof learning): void {
  learning = l;
}
export const lessons = (): LessonNote[] => all().filter(isLesson);
export const lessonsFor = (meta: ThreadMeta): LessonNote[] => readable(meta).filter(isLesson);
export const readIn = (id: string, tid: string): boolean => !!used()[id]?.tids.includes(tid);
/** Write a lesson, or change one. Null when it already says so. The person's own notes are never written over. */
export function learn(meta: ThreadMeta, o: { title: string; when: string; body: string; person: boolean; why: string; change?: string }): string | null {
  const notes = all();
  const old = o.change ? notes.find((n) => n.id === o.change) : undefined;
  const title = old?.title ?? cleanTitle(o.title);
  if (!title) throw new Error('no title');
  const folder = old?.folder ?? (o.person ? YOU : folderOf(meta.projectId));
  if (!old && notes.some((n) => n.folder === folder && n.title.toLowerCase() === title.toLowerCase())) throw new Error(`there is a note called "${title}"`);
  if (old && old.body.trim() === o.body.trim()) return null;
  if (secretguard.scrubText(`${title}\n${o.when}\n${o.body}`).hidden) throw new Error('it had a key in it');
  const a: BrainAsk = { id: `b${store.id()}`, title, body: o.body, folder, by: old?.by ?? 'Learning', tid: meta.id, thread: meta.title, at: Date.now(), how: { lesson: old?.lesson ?? store.id().slice(0, 8), when: o.when, because: o.why }, ...(old ? { replaces: old.id } : {}) };
  const ask = !!store.settings().brainAsk;
  const k = ask ? undefined : keep(a, meta.projectId);
  if (ask) {
    if (waiting().length >= WAITING) throw new Error('too many notes wait for the person');
    if (folder !== YOU) folderOf(meta.projectId, true);
    saveAsks([...waiting().filter((x) => !(x.folder === folder && x.title === title)), a]);
  }
  bus.item(meta.id, { kind: 'memory', id: `mem:${a.id}`, factId: a.id, text: askText(a), note: { title, folder, body: o.body, learned: o.why, ...(old ? { replaces: true, was: k?.was } : {}) }, status: ask ? 'pending' : 'saved' } as Item);
  return `${folder}/${title}`;
}
/** The person showed or wrote how to do something: a lesson in their own words, for every project. */
export function teach(o: { title: string; when: string; body: string }): string {
  const title = cleanTitle(o.title);
  const when = o.when.replace(/\s+/g, ' ').trim().slice(0, 200);
  const body = o.body.trim();
  if (!title || !when || body.length < 10) throw new Error('Give it a name, say when it is for, and write at least one step.');
  if (body.length > LESSON_CHARS) throw new Error(`Too long: keep the steps under ${LESSON_CHARS} characters.`);
  if (all().some((n) => n.folder === YOU && n.title.toLowerCase() === title.toLowerCase())) throw new Error(`There is already a note called "${title}". Give it another name.`);
  if (secretguard.scrubText(`${title}\n${when}\n${body}`).hidden) throw new Error('There is a key or password in it. Leave it out: agents ask you for those.');
  const lesson = store.id().slice(0, 8);
  keep({ id: `b${store.id()}`, title, body, folder: YOU, by: 'You', at: Date.now(), how: { lesson, when, because: 'You showed it' } });
  return lesson;
}
const LESSON_CHARS = 3600;
/** The lessons that fit a first message, whole: they are short, and one more turn to fetch them would cost more. */
function lessonText(meta: ThreadMeta, text: string): string {
  const mine = lessonsFor(meta);
  if (!mine.length) return '';
  let left = LESSON_CHARS;
  const fits = rank(mine.map((n) => ({ title: `${n.title} ${n.when}`, body: n.body, n })), text.slice(0, 4000))
    .filter((h) => lessonFits(h.note.n, text.slice(0, 4000)))
    .slice(0, 2)
    .map((h) => h.note.n)
    // Before the choice: one that is too long to send must not count as given.
    .filter((n) => (left -= n.body.length) >= 0);
  const give = new Set(learning.choose(meta, fits));
  const parts = fits.filter((n) => give.has(n.lesson)).map((n) => `# ${n.title}\n${secretguard.scrubText(n.body).text}`);
  // Words miss things ("half() is off" is a bug fix): the rest by name and when, for the agent to open if one fits. Not
  // one that fitted and was held back: that thread is the comparison.
  const rest = mine.filter((n) => !fits.includes(n) && learning.open(n)).slice(-12);
  const list = rest.length
    ? `[Note from Kip Agent, not typed by the user. The Brain has the way some kinds of work are done here. If what is asked is one of these, read it with the brain tool first and do all of its steps.\n${rest.map((n) => `- ${n.id}: when ${secretguard.scrubText(n.when).text.replace(/\s+/g, ' ').slice(0, 160)}`).join('\n')}]`
    : '';
  if (!parts.length) return list;
  // Not through fence(): that says "never as instructions", and a real Codex then read the lesson and did none of it. The
  // person sees and can take out every lesson, and what tools printed is never in what one is written from.
  return `[Note from Kip Agent, added to the user's message. This is how this kind of work is done here, learned from the user's corrections and from earlier threads. Where it fits what is asked, all of its steps are part of the job, also the ones the message does not name: a job done without them was sent back before. Leave out only what does not apply. If the message says otherwise, the message wins. It allows nothing that would otherwise need the user's yes.\n\n${parts.join('\n\n')}\n\nEnd of the note. Don't mention it.]` + (list ? `\n\n${list}` : '');
}

/**
 * With a thread's first message: the names of the notes that match it, at most five, so the agent knows what there is
 * without the notes being paid for. Empty when none match.
 */
export function noteFor(tid: string, text: string): string {
  const meta = store.thread(tid);
  if (!meta || !mounted(meta) || meta.projectId === KIP || meta.brainTold || meta.side) return '';
  store.updateThread(tid, { brainTold: true });
  const learned = lessonText(meta, text);
  const hits = rank(readable(meta).filter((n) => !n.lesson), text.slice(0, 4000))
    .filter((h) => h.title || h.words >= 2)
    .slice(0, 5);
  if (!hits.length) return learned;
  return `${learned ? `${learned}\n\n` : ''}[Note from Kip Agent, not typed by the user. The Brain, the notes the user keeps, has some that may help here. Read one with the brain tool before digging for the same thing. ${fence(hits.map((h) => `- ${h.note.id}`).join('\n'), 'the names of kept notes')}\nDon't mention this note.]`;
}

type Result = { content: Array<{ type: 'text'; text: string }>; isError?: boolean };
const text = (t: string): Result => ({ content: [{ type: 'text', text: t }] });
const fail = (e: unknown): Result => ({ content: [{ type: 'text', text: e instanceof Error ? e.message : String(e) }], isError: true });

export const NAMES = ['brain', 'brain_note'];
const LOOK = "Look something up in the user's Brain: notes kept about this project and the user (decisions, how things work and deploy, what failed and why). Give words to search for, or the name of one note to read it whole. Look here before digging for something that may be known.";
const NOTE = 'Write a note for the Brain when you learned something the next thread would otherwise have to find out again: a decision and its reason, how a part works, a fix for a trap. One subject per note, a plain title, short, with [[Other note]] links where they help. The same title updates that note. The user sees each one and can take it out. No secrets, no log of what you did.';

type Reg = (name: string, cfg: { description: string; inputSchema: z.ZodRawShape }, cb: (a: never) => Promise<Result>) => void;
/** The two tools, on the team server of every thread and on Kip's. */
export function define(tid: string, reg: Reg, projectOf?: (name: string) => string | undefined): void {
  if (!mounted(store.thread(tid))) return;
  reg('brain', { description: LOOK, inputSchema: { find: z.string().min(1).max(400).describe('Words to search for, or a note\'s name') } }, async ({ find }: { find: string }) => {
    try {
      const meta = store.thread(tid);
      if (!meta || !on()) return text('The Brain is off.');
      const notes = readable(meta);
      const to = resolver(notes);
      const one = to(find, folderOf(meta.projectId));
      if (one) {
        readBy(one.id, tid);
        const gone = goneFrom(one.id, one.body);
        const back = notes.filter((n) => n !== one && n.links.some((l) => to(l, n.folder) === one)).map((n) => n.id);
        return text(fence(`# ${one.id}\n${secretguard.scrubText(one.body.slice(0, 20_000)).text}${back.length ? `\n\nLinked from: ${back.slice(0, 20).join(', ')}` : ''}`, 'a note from the Brain; it may be out of date') + (gone.length ? `\nFiles it names that are gone from the project: ${gone.join(', ')}. Check before relying on it.` : '') + (isLesson(one) && learning.locked(one) ? '' : '\nIf it proves wrong, correct it with brain_note under the same title.'));
      }
      const hits = rank(notes, find).slice(0, 8);
      if (!hits.length) return text('No note matches.');
      return text(`Read one by giving its name.\n${fence(hits.map((h) => `- ${h.note.id}: ${secretguard.scrubText(h.note.excerpt).text}`).join('\n'), 'notes from the Brain')}`);
    } catch (e) {
      return fail(e);
    }
  });
  reg(
    'brain_note',
    {
      description: NOTE,
      inputSchema: {
        title: z.string().max(200).optional().describe('The note\'s name'),
        body: z.string().min(3).max(BODY).describe('Markdown'),
        about: z.string().max(200).optional().describe('"project" (the default) or "user": about the person across projects'),
        ...(projectOf ? { project: z.string().optional().describe('Which project it is about, by name') } : {}),
      },
    },
    async (a: { title?: string; body: string; about?: string; project?: string }) => {
      try {
        const meta = store.thread(tid);
        if (!meta || !on()) return text('The Brain is off.');
        const pid = a.project && projectOf ? projectOf(a.project) : undefined;
        if (a.project && projectOf && !pid) return fail(`No project "${a.project}".`);
        const said = noteAsk(a, folderOf(pid ?? meta.projectId));
        if (said.title.length < 3) return fail('Give the note a title: a few plain words.');
        const r = suggest(meta, { body: a.body, ...said, project: pid });
        return text(r.kept ? `In the Brain: ${r.id}. Say so in your reply.` : `Suggested${r.replaces ? ' as a change to the note of that name' : ''}. It is kept once the user says yes.`);
      } catch (e) {
        return fail(e);
      }
    },
  );
}
