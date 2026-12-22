// The Brain's notes as text (electron/brain.ts keeps the files): plain Markdown with [[links]] and a few lines of
// frontmatter, the way Obsidian reads them, so the folder opens there as a vault.

export interface BrainNote {
  /** The path inside the Brain folder without .md, with forward slashes: "Kip Agent/How it deploys". */
  id: string;
  title: string;
  folder: string;
  at: number;
  /** Titles or paths this note links to, as written. */
  links: string[];
  /** Who wrote it first, when an agent did, and the thread it came from. */
  by?: string;
  tid?: string;
  thread?: string;
  excerpt: string;
  /** How many threads read it. */
  threads?: number;
  /** A lesson (electron/learn.ts): its lasting id, and the kind of work it is for. */
  lesson?: string;
  when?: string;
}
/** A note an agent would like kept, waiting for the person. */
export interface BrainAsk {
  id: string;
  title: string;
  body: string;
  folder: string;
  by?: string;
  tid?: string;
  thread?: string;
  at: number;
  /** The kept note it would change. */
  replaces?: string;
  /** A lesson: its id, the kind of work it is for, and what it was learned from. */
  how?: { lesson: string; when: string; because: string };
}
export interface BrainView {
  on: boolean;
  root: string;
  notes: BrainNote[];
  asks: BrainAsk[];
  /** Folder name of each project that has one, by project id. */
  projects: Record<string, string>;
}
export interface BrainOpen {
  id: string;
  body: string;
  /** The file's time when it was read: a save is refused when the file changed since. */
  at: number;
  /** Earlier versions, newest first, by their time. */
  versions: number[];
  /** How many threads read it, and when one last did. */
  threads: number;
  readAt?: number;
  /** Files it names that are no longer in its project. */
  gone: string[];
}

/** Notes about the person rather than one project. */
export const YOU = 'You';

/** A title that is safe as a file name everywhere, and inside [[ ]]. */
export function cleanTitle(s: string): string {
  const t = s
    .replace(/[\x00-\x1f<>:"/\\|?*#^[\]]/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/^[. ]+|[. ]+$/g, '')
    .slice(0, 100)
    .trim();
  return /^(con|prn|aux|nul|com\d|lpt\d)$/i.test(t) ? `${t} note` : t;
}

/** The frontmatter block as it is in the file ('' when there is none), and the text after it. */
export function split(raw: string): { head: string; body: string } {
  const s = raw.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n');
  const m = /^---\n([\s\S]*?)\n---(?:\n|$)/.exec(s);
  return m ? { head: m[1], body: s.slice(m[0].length).replace(/^\n+/, '') } : { head: '', body: s };
}
export function field(head: string, key: string): string | undefined {
  const m = new RegExp(`^${key}:[ \\t]*(.+)$`, 'm').exec(head);
  if (!m) return undefined;
  const v = m[1].trim();
  try {
    return v.startsWith('"') ? String(JSON.parse(v)) : v;
  } catch {
    return v;
  }
}
/** The file's text: the frontmatter it had, with these lines set. What a person or Obsidian put there stays. */
export function join(head: string, set: Record<string, string | undefined>, body: string): string {
  const lines = head ? head.split('\n') : [];
  for (const [k, v] of Object.entries(set)) {
    if (!v) continue;
    const line = `${k}: ${JSON.stringify(v)}`;
    const i = lines.findIndex((l) => l.startsWith(`${k}:`));
    if (i < 0) lines.push(line);
    else lines[i] = line;
  }
  return `${lines.length ? `---\n${lines.join('\n')}\n---\n\n` : ''}${body.trim()}\n`;
}

const LINK = /(```[\s\S]*?```|`[^`\n]*`)|\[\[([^\]\n|#]+)(#[^\]\n|]*)?(\|[^\]\n]*)?\]\]/g;
/** What a text links to, each once. Not inside code. */
export function linksIn(body: string): string[] {
  const out = new Set<string>();
  for (const m of body.matchAll(LINK)) if (m[2]?.trim()) out.add(m[2].trim());
  return [...out];
}
/** The same text with every link to one note pointing at its new name. */
export const relink = (body: string, hits: (target: string) => boolean, to: string): string =>
  body.replace(LINK, (all, code: string | undefined, target: string | undefined, head = '', label = '') => (code || !target || !hits(target.trim()) ? all : `[[${to}${head}${label}]]`));
/** Links as Markdown links the app's own renderer can show (`brain:` addresses). */
export const showLinks = (body: string): string =>
  body.replace(LINK, (all, code: string | undefined, target: string | undefined, _h, label?: string) => (code || !target ? all : `[${(label?.slice(1) || target).trim()}](brain:${encodeURIComponent(target.trim()).replace(/[()]/g, (c) => `%${c.charCodeAt(0).toString(16)}`)})`));

/**
 * The note a link means: its path, else its title in the same folder, else that title anywhere. Made once for a list of
 * notes: looking through all of them for each link took seconds in a big Brain.
 */
export function resolver<T extends { id: string; title: string; folder: string }>(notes: T[]): (target: string, from?: string) => T | undefined {
  const ids = new Map<string, T>();
  const titles = new Map<string, Array<{ n: T; i: number }>>();
  notes.forEach((n, i) => {
    const id = n.id.toLowerCase();
    if (!ids.has(id)) ids.set(id, n);
    const t = n.title.toLowerCase();
    const had = titles.get(t);
    if (had) had.push({ n, i });
    else titles.set(t, [{ n, i }]);
  });
  return (target, from) => {
    const t = target.trim().replace(/\.md$/i, '').toLowerCase();
    // Written the way a title is said ("Trap: old Node"), where the file name could not hold it all.
    const said = cleanTitle(t).toLowerCase();
    const same = [...new Set([t, said])].flatMap((x) => titles.get(x) ?? []).sort((a, b) => a.i - b.i);
    return ids.get(t) ?? (same.find((x) => x.n.folder === from) ?? same[0])?.n;
  };
}
/** One link. For many, make a resolver. */
export const resolve = <T extends { id: string; title: string; folder: string }>(target: string, notes: T[], from?: string): T | undefined => resolver(notes)(target, from);

/** What .krypt.json in the Brain folder keeps: each project's folder, and where the project was, by project id. */
export interface Folders {
  projects: Record<string, string>;
  paths: Record<string, string>;
}
/**
 * The folder a project's notes are in. A project removed and added again has a new id: its old folder is found by where
 * the project is on disk. From before that was written down, by its name, and only when no project here still uses it.
 */
export function projectFolder(f: Folders, p: { id: string; name: string; path: string }, here: (id: string) => boolean, same: (a: string, b: string) => boolean): string {
  if (f.projects[p.id]) return f.projects[p.id];
  const ids = Object.keys(f.projects);
  const left = ids.filter((id) => !here(id));
  const old = left.find((id) => f.paths[id] && same(f.paths[id], p.path));
  if (old) return f.projects[old];
  const base = cleanTitle(p.name) || 'Project';
  const mine = ids.filter((id) => f.projects[id].toLowerCase() === base.toLowerCase());
  if (mine.length && mine.every((id) => left.includes(id) && !f.paths[id])) return f.projects[mine[0]];
  const taken = new Set([YOU, ...Object.values(f.projects)].map((x) => x.toLowerCase()));
  let name = base;
  for (let i = 2; taken.has(name.toLowerCase()); i++) name = `${base} ${i}`;
  return name;
}

export const excerptOf = (body: string): string =>
  body
    .replace(/```[\s\S]*?(```|$)/g, ' ')
    .replace(/\[\[([^\]|#]+)[^\]]*\]\]/g, '$1')
    .replace(/[#>*_`]+/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 180);

const STOP = new Set(
  'the and for with that this from into your you are was were have has had not but all any can will would should could then than them they their there what when where which while who why how its also only just more most some such each other about after before over under again both few own same very please make need want use using get let add fix look into file files code thing things work does did'.split(' '),
);
export function wordsOf(s: string): string[] {
  const out = new Set<string>();
  for (const w of s.toLowerCase().match(/[\p{L}\p{N}_][\p{L}\p{N}_.-]*/gu) ?? []) {
    let k = w.replace(/[.-]+$/, '');
    if (k.length < 3 || STOP.has(k)) continue;
    // "deploys" and "deploy", "tests" and "test".
    if (k.length > 4) k = k.replace(/(?:ies)$/, 'y').replace(/(?<=[a-z]{3})(?:ing|ed|es|s)$/, '');
    out.add(k);
  }
  return [...out];
}
export interface Hit<T> {
  note: T;
  score: number;
  /** Words of the query found in the title, and anywhere. */
  title: number;
  words: number;
}
/** Notes that match a text, best first: a rare word counts for more, one in the title for three times as much. */
export function rank<T extends { title: string; body: string }>(notes: T[], query: string): Array<Hit<T>> {
  const q = wordsOf(query).slice(0, 40);
  if (!q.length) return [];
  const read = notes.map((note) => ({ note, t: new Set(wordsOf(note.title)), b: new Set(wordsOf(note.body)) }));
  const rare = new Map(q.map((w) => [w, Math.log(1 + notes.length / (1 + read.filter((r) => r.t.has(w) || r.b.has(w)).length))]));
  return read
    .map(({ note, t, b }) => {
      let score = 0;
      let title = 0;
      let words = 0;
      for (const w of q) {
        if (t.has(w)) title++;
        if (t.has(w) || b.has(w)) words++;
        score += (t.has(w) ? 3 : b.has(w) ? 1 : 0) * rare.get(w)!;
      }
      return { note, score, title, words };
    })
    .filter((x) => x.words)
    .sort((a, b) => b.score - a.score);
}

/** What the person's search finds, by id: the words as typed anywhere in a note first, then notes that match by word. */
export function findNotes(notes: Array<{ id: string; title: string; body: string }>, query: string): string[] {
  const t = query.trim().toLowerCase();
  if (!t) return [];
  const plain = notes.filter((n) => n.title.toLowerCase().includes(t) || n.body.toLowerCase().includes(t)).map((n) => n.id);
  return [...new Set([...plain, ...rank(notes, query).map((h) => h.note.id)])];
}

const VERB: Record<string, string> = { add: 'add', adds: 'add', adding: 'add', added: 'add', new: 'add', fix: 'fix', fixes: 'fix', fixing: 'fix', fixed: 'fix', bug: 'fix', bugs: 'fix' };
const verbs = (s: string): string[] => [...new Set((s.toLowerCase().match(/[a-z]+/g) ?? []).flatMap((w) => VERB[w] ?? []))];
const named = (s: string): string[] => [...new Set((s.toLowerCase().match(/[\w-]+\.[a-z]\w{0,7}\b/g) ?? []))];
/**
 * Whether a first message asks for the kind of work a lesson is about. Two words of its title or its "when", where
 * "add" and "fix" count (wordsOf leaves them out as too common to search by, but they say what kind of work it is); or
 * one and a file both name; or one and four words anywhere.
 */
export function lessonFits(l: { title: string; when: string; body: string }, query: string): boolean {
  const head = `${l.title} ${l.when}`;
  const hit = rank([{ title: head, body: l.body }], query)[0];
  const subject = hit?.title ?? 0;
  const files = named(`${head} ${l.body}`);
  // The very file the lesson is about is enough ("we now sell a scarf, put it in products.js"); one every project has is not.
  if (named(query).some((f) => files.includes(f) && !/^(readme|index|main|package|config|app|test)\b/.test(f))) return true;
  if (!subject) return false;
  const v = verbs(head);
  return subject >= 2 || hit!.words >= 4 || verbs(query).some((x) => v.includes(x)) || named(query).some((f) => files.includes(f));
}

/** The project files a note names in `backticks`: a path with a folder and an ending, never out of the project. */
export function filesIn(body: string): string[] {
  const out = new Set<string>();
  for (const m of body.matchAll(/`([^`\n]{3,200})`/g)) {
    const p = m[1].trim().replace(/\\/g, '/').replace(/^\.\//, '').replace(/:\d+(?:[:-]\d+)?$/, '');
    if (/^[\w@.()[\]-]+(?:\/[\w@.()[\]-]+)*\/[\w@.()[\]-]+\.[A-Za-z]\w{0,7}$/.test(p) && !p.split('/').includes('..')) out.add(p);
  }
  return [...out].slice(0, 20);
}

/**
 * What an AI meant by brain_note's fields. Small models put the subject in `about`, which used to be refused, again and
 * again (Copilot on a free model, 2026-12-22), and give the title as the Brain shows it, folder first ("shop/Deploy
 * port"), which made a second note instead of updating that one. Anything but "user" is about this project.
 */
export function noteAsk(a: { title?: string; about?: string }, folder: string): { title: string; about: 'project' | 'user' } {
  const about = a.about?.trim() ?? '';
  const user = /^user$/i.test(about);
  const title = a.title?.trim() || (user || /^project$/i.test(about) ? '' : about);
  for (const f of [folder, YOU]) if (f && title.toLowerCase().startsWith(`${f.toLowerCase()}/`)) return { title: title.slice(f.length + 1).trim(), about: user || (f === YOU && f !== folder) ? 'user' : 'project' };
  return { title, about: user ? 'user' : 'project' };
}
