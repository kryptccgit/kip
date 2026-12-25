import type { Item } from './types';
import { readable } from './shell';

// The Live view: what an AI is doing right now, drawn as the thing itself (the file as it is written, the terminal, the
// window it presses in). Everything here is made from what the agent really sent. No I/O.

type Tool = Extract<Item, { kind: 'tool' }>;

/** A tool call while the model still writes it. Only engines that stream a call's input have one. */
export interface LiveDraft {
  tid: string;
  /** The id its finished call will have. */
  id: string;
  name: string;
  /** The text fields so far; `open` is the one being written. */
  input: Record<string, string>;
  open: string;
  /** Lines of a long file left out before what is sent. */
  skipped?: number;
}
/** A picture of what the agent works in, taken for the person watching. It is never kept or sent to a model. */
export interface LiveFrame {
  tid: string;
  /** A data address. */
  img: string;
  label: string;
  /** Where it pressed, as parts of the picture's width and height (0 to 1). */
  mark?: { x: number; y: number; w: number; h: number };
}

/** What a command has printed so far, from an engine that hands a call's result over only at its end. */
export interface LiveOut {
  tid: string;
  id: string;
  out: string;
}
export interface LiveFile {
  path: string;
  what: 'new' | 'changed' | 'gone';
}
/** The files that changed in the thread's folder while a command ran. */
export interface LiveFiles {
  tid: string;
  id: string;
  files: LiveFile[];
  /** How many more there are than are listed, and how many that git ignores. */
  more: number;
  ignored: number;
}
/** The most files one command lists. */
export const FILES = 60;
/** Folders that tools fill by themselves: thousands of files nobody reads. */
export const noise = (name: string): boolean => /(^|[\\/])(\.git|node_modules|__pycache__|\.venv|\.cache|\.next|\.turbo|\.gradle|\.pytest_cache|\.mypy_cache)([\\/]|$)/.test(name);
export function listed(all: LiveFile[]): { files: LiveFile[]; more: number } {
  const files = [...all].sort((a, b) => a.path.localeCompare(b.path));
  return { files: files.slice(0, FILES), more: Math.max(0, files.length - FILES) };
}

const ESC: Record<string, string> = { n: '\n', t: '\t', r: '\r', b: '\b', f: '\f', '"': '"', '\\': '\\', '/': '/' };
/** The text fields of a JSON object that is not whole yet, at any depth: the last of a name wins. */
export function partial(raw: string): { input: Record<string, string>; open: string } {
  const input: Record<string, string> = {};
  let open = '';
  let key = '';
  let i = 0;
  while (i < raw.length) {
    if (raw[i] !== '"') {
      if (raw[i] === ',' || raw[i] === '{') key = '';
      i++;
      continue;
    }
    let out = '';
    let whole = false;
    let from = ++i;
    while (i < raw.length) {
      const c = raw[i];
      if (c === '"') {
        whole = true;
        break;
      }
      if (c !== '\\') {
        i++;
        continue;
      }
      const e = raw[i + 1];
      const size = e === 'u' ? 6 : 2;
      out += raw.slice(from, i);
      // Cut in the middle of an escape: the rest is on its way.
      if (i + size > raw.length) {
        from = i = raw.length;
        break;
      }
      out += e === 'u' ? String.fromCharCode(parseInt(raw.slice(i + 2, i + 6), 16) || 0xfffd) : (ESC[e] ?? e);
      from = i += size;
    }
    out += raw.slice(from, i);
    if (whole) i++;
    if (key) {
      input[key] = out;
      open = whole ? '' : key;
      key = '';
      continue;
    }
    // A name is one only with its colon; a word in a list is not.
    const colon = /^\s*:/.exec(raw.slice(i, i + 20));
    if (whole && colon) {
      key = out;
      i += colon[0].length;
    }
  }
  return { input, open };
}

export interface Row {
  t: 'add' | 'del' | 'same' | 'gap';
  text: string;
  /** Its number in the file, where that is known. */
  n?: number;
}
const split = (t: string): string[] => (t === '' ? [] : t.replace(/\r\n/g, '\n').replace(/\n$/, '').split('\n'));
const NEAR = 3;
/** What changed between two texts, with a few lines around it. `whole`: they are the entire file, so lines have numbers. */
export function changed(before: string, after: string, whole: boolean): Row[] {
  const a = split(before);
  const b = split(after);
  let s = 0;
  while (s < a.length && s < b.length && a[s] === b[s]) s++;
  let ea = a.length;
  let eb = b.length;
  while (ea > s && eb > s && a[ea - 1] === b[eb - 1]) ea--, eb--;
  const all: Row[] = [];
  const same = (from: number, to: number, shift: number): void => {
    for (let i = from; i < to; i++) all.push({ t: 'same', text: b[i + shift], n: i + shift + 1 });
  };
  same(0, s, 0);
  const x = a.slice(s, ea);
  const y = b.slice(s, eb);
  const del = (text: string): number => all.push({ t: 'del', text });
  const add = (j: number): number => all.push({ t: 'add', text: y[j], n: s + j + 1 });
  if (x.length * y.length > 250_000 || !x.length || !y.length) {
    x.forEach(del);
    y.forEach((_, j) => add(j));
  } else {
    // The longest lines in common: two changes far apart in one file stay two.
    const w = y.length + 1;
    const len = new Uint32Array((x.length + 1) * w);
    for (let i = x.length - 1; i >= 0; i--) for (let j = y.length - 1; j >= 0; j--) len[i * w + j] = x[i] === y[j] ? len[(i + 1) * w + j + 1] + 1 : Math.max(len[(i + 1) * w + j], len[i * w + j + 1]);
    let i = 0;
    let j = 0;
    while (i < x.length || j < y.length) {
      if (i < x.length && j < y.length && x[i] === y[j]) {
        all.push({ t: 'same', text: y[j], n: s + j + 1 });
        i++, j++;
      } else if (i < x.length && (j >= y.length || len[(i + 1) * w + j] >= len[i * w + j + 1])) del(x[i++]);
      else add(j++);
    }
  }
  same(ea, a.length, eb - ea);
  const keep = all.map((r) => r.t !== 'same');
  const show = all.map((_, i) => keep.slice(Math.max(0, i - NEAR), i + NEAR + 1).some(Boolean));
  const out: Row[] = [];
  for (const [i, r] of all.entries()) {
    if (show[i]) out.push(whole ? r : { t: r.t, text: r.text });
    else if (out[out.length - 1]?.t !== 'gap') out.push({ t: 'gap', text: '' });
  }
  return out;
}

export type Scene =
  /** A file being changed. `fresh`: all of it is written at once. `writing`: the model is at its last line now. */
  | { kind: 'code'; file: string; rows: Row[]; fresh: boolean; writing?: boolean }
  | { kind: 'term'; command: string; out: string; writing?: boolean }
  | { kind: 'read'; file: string; rows: Row[] }
  | { kind: 'find'; what: string; hits: string[] }
  | { kind: 'web'; at: string; text: string }
  /** Its hands on the computer or in the browser: a picture goes with it. */
  | { kind: 'screen'; where: Hands; text: string }
  | { kind: 'list'; rows: Array<{ text: string; state: string }> }
  | { kind: 'say'; text: string }
  | { kind: 'think'; text: string }
  | { kind: 'tool'; fields: Array<[string, string]>; text: string };

const str = (v: unknown): string => (typeof v === 'string' ? v : '');
/** The most lines a scene draws. */
export const ROWS = 400;
const numbered = (text: string): Row[] =>
  split(text)
    .slice(0, ROWS)
    .map((l) => {
      const m = /^\s*(\d+)(?:→|\t)(.*)$/.exec(l);
      return m ? { t: 'same', text: m[2], n: Number(m[1]) } : { t: 'same', text: l };
    });
const fresh = (text: string, skipped = 0): Row[] => split(text).map((l, i) => ({ t: 'add', text: l, n: skipped + i + 1 }));

/** A command that does nothing but write one file, as agents without a tool for it do: the file and its text. */
export function writes(command: string): { file: string; text: string } | null {
  const c = command.replace(/\r\n/g, '\n').trim();
  const name = `(?:'([^'\\n]+)'|"([^"$\`\\n]+)"|([^\\s'"$\`;|&<>()]+))`;
  const ps = new RegExp(`^@'\\n([\\s\\S]*?)\\n?'@ *\\| *(?:Set-Content|Out-File)((?: +-(?:NoNewline|Force|Encoding +[\\w-]+))*) +(?:-(?:LiteralPath|Path|FilePath) +)?${name}((?: +-(?:NoNewline|Force|Encoding +[\\w-]+))*)$`, 'i').exec(c);
  if (ps) return { file: ps[3] ?? ps[4] ?? ps[5], text: ps[1] };
  const sh = new RegExp(`^cat +> *${name} *<<-? *(['"]?)(\\w+)\\4\\n([\\s\\S]*?)\\n?\\5$`).exec(c);
  return sh ? { file: sh[1] ?? sh[2] ?? sh[3], text: sh[6] } : null;
}

export type Hands = 'computer' | 'browser' | 'preview' | 'phone';
const HANDS: Record<string, Hands> = { desktop: 'computer', chrome: 'browser', preview: 'preview', android: 'phone', iphone: 'phone' };
/** What it works in with a call: the person's computer or browser, its own preview page, a phone. Agents name the same tool in their own ways. Lists and logs of a page or phone are read, not seen. */
export function handsOf(t: Pick<Tool, 'name' | 'title' | 'input'>): Hands | null {
  const m = /^(?:mcp__)?(desktop|chrome|preview|android|iphone)(?:__|: |\/|\.|_)([a-z_]+)$/.exec(t.name.startsWith('mcp__') ? t.name : (t.title ?? ''));
  return m && !(m[1] !== 'desktop' && m[1] !== 'chrome' && /^(console|record|logs|apps)$/.test(m[2])) ? HANDS[m[1]] : null;
}

/** What a tool call looks like. `cwd`: the thread's folder. */
export function sceneOf(t: Tool, cwd?: string): Scene {
  const i = t.input ?? {};
  const result = t.result ?? '';
  const hands = handsOf(t);
  if (hands) return { kind: 'screen', where: hands, text: result };
  const d = t.diffs?.[t.diffs.length - 1];
  if (d) return d.oldText == null ? { kind: 'code', file: d.path, rows: fresh(d.newText), fresh: true } : { kind: 'code', file: d.path, rows: changed(d.oldText, d.newText, true), fresh: false };
  switch (t.name) {
    case 'Write':
      return { kind: 'code', file: str(i.file_path), rows: fresh(str(i.content)), fresh: true };
    case 'Edit':
      return { kind: 'code', file: str(i.file_path), rows: changed(str(i.old_string), str(i.new_string), false), fresh: false };
    case 'MultiEdit': {
      const edits = (Array.isArray(i.edits) ? i.edits : []) as Array<Record<string, unknown>>;
      return { kind: 'code', file: str(i.file_path), rows: edits.flatMap((e, n): Row[] => [...(n ? [{ t: 'gap' as const, text: '' }] : []), ...changed(str(e?.old_string), str(e?.new_string), false)]), fresh: false };
    }
    case 'TodoWrite':
      return { kind: 'list', rows: ((Array.isArray(i.todos) ? i.todos : []) as Array<Record<string, unknown>>).map((x) => ({ text: str(x?.content), state: str(x?.status) })) };
    case 'Read':
      return { kind: 'read', file: str(i.file_path), rows: t.status === 'done' ? numbered(result) : [] };
    case 'Grep':
    case 'Glob':
      return { kind: 'find', what: str(i.pattern), hits: split(result).slice(0, ROWS) };
    case 'WebFetch':
    case 'WebSearch':
      return { kind: 'web', at: str(i.url) || str(i.query), text: result };
  }
  const command = i.command ?? i.cmd;
  if (t.name === 'Bash' || t.name === 'PowerShell' || t.toolKind === 'execute') {
    const line = command === undefined ? (t.title ?? '') : readable(command, cwd);
    // One that failed shows why, in the terminal.
    const w = t.status === 'error' ? null : writes(line);
    return w ? { kind: 'code', file: w.file, rows: fresh(w.text), fresh: true } : { kind: 'term', command: line, out: result };
  }
  const named = (t.title ?? '').replace(/^(Read|Search|Fetch)(ing)?\s+/i, '');
  if (t.toolKind === 'read') return { kind: 'read', file: named, rows: numbered(result) };
  if (t.toolKind === 'search') return { kind: 'find', what: named, hits: split(result).slice(0, ROWS) };
  if (t.toolKind === 'fetch') return { kind: 'web', at: named, text: result };
  const fields = Object.entries(i).flatMap(([k, v]): Array<[string, string]> => (v == null || v === '' ? [] : [[k.replace(/_/g, ' '), typeof v === 'string' ? v : JSON.stringify(v)]]));
  return { kind: 'tool', fields: fields.slice(0, 12), text: result };
}

/** A call that is still being written. Null while nothing of it says what it will be. */
export function draftScene(d: LiveDraft, cwd?: string): Scene | null {
  const i = d.input;
  if (d.name === 'Bash' || d.name === 'PowerShell') return i.command ? { kind: 'term', command: readable(i.command, cwd), out: '', writing: true } : null;
  if (!i.file_path || !['Write', 'Edit', 'MultiEdit'].includes(d.name)) return null;
  if (d.name === 'Write') return { kind: 'code', file: i.file_path, rows: fresh(i.content ?? '', d.skipped), fresh: true, writing: true };
  const rows: Row[] = [...split(i.old_string ?? '').map((text): Row => ({ t: 'del', text })), ...split(i.new_string ?? '').map((text): Row => ({ t: 'add', text }))];
  return { kind: 'code', file: i.file_path, rows, fresh: false, writing: true };
}

export type Step = Tool | Extract<Item, { kind: 'text' }> | Extract<Item, { kind: 'thinking' }>;
/** The steps a strip can go back through: calls and what was said, newest last. */
export const stepsOf = (items: readonly Item[], most = 60): Step[] =>
  items.filter((i): i is Step => i.kind === 'tool' || ((i.kind === 'text' || i.kind === 'thinking') && !!i.text.trim())).slice(-most);
/** The step to show: a call at work before anything else, else the newest. */
export function nowOf(steps: readonly Step[]): Step | undefined {
  for (let i = steps.length - 1; i >= 0; i--) {
    const s = steps[i];
    // A helper's own calls are what it does; the call that started it only waits.
    if (s.kind === 'tool' && s.status === 'running' && s.name !== 'Task' && s.name !== 'Agent') return s;
  }
  // Thinking between two presses: the window it works in stays in view.
  let i = steps.length - 1;
  while (i > 0 && steps[i].kind === 'thinking') i--;
  const s = steps[i];
  return s?.kind === 'tool' && handsOf(s) ? s : steps[steps.length - 1];
}
/** What the thread waits for the person to answer, or null. */
export const waitsOn = (items: readonly Item[]): Item | null => items.find((i) => 'status' in i && i.kind !== 'tool' && (i as { status?: string }).status === 'pending') ?? null;

/** The threads the Live window shows, and whether it stays on top. */
export interface LiveState {
  threads: Array<{ id: string; title: string; project: string; agent: string; status: 'working' | 'needs' | 'done' | 'failed' | 'idle'; at: number; cwd?: string }>;
  pinned: boolean;
}
