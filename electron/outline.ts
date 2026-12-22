// Outline first (Settings, Token use): a whole read of a long file is answered with its first lines and an outline
// of the rest by line number, and the agent reads the parts it needs with offset and limit.
//
// Why: what a tool hands back stays in the conversation and is read again on every later step (about fifty times on a
// long thread), so a 1,500-line file read whole to change one function is paid for all the way to the end. It runs in
// the PostToolUse hook like Trim, so nothing sits between a thread and its model, it works on any model Claude Code
// runs, and what was shortened stays that way in the transcript: the prompt cache is not disturbed.
//
// It never touches a read that names its own range (offset, limit, pages) or says allow_large: the agent asked for
// exactly that. A file with no outline worth the name (data, a log, minified code) is left whole.

import path from 'node:path';
import { KIP } from '../shared/types';
import * as store from './store';

/** Lines of the file's start that stay as they are: the header comment and the imports say what the file is. */
const HEAD = 40;
const HEAD_CHARS = 3000;
/** An outline longer than this is cut to its outermost declarations, then to this many characters. */
const BUDGET = 9000;
const MOST = 160;
const FEWEST = 5;

/** The length in lines from which a whole read is outlined. 0: off. */
export const over = (tid?: string): number => {
  const n = store.settingsFor(tid ? store.thread(tid) : undefined).readOutline;
  return typeof n === 'number' && Number.isFinite(n) && n > 0 ? Math.max(200, Math.round(n)) : 0;
};

interface Mark {
  /** 1-based line number. */
  n: number;
  indent: number;
  text: string;
  /** Only a name bound at the outer level (a constant): the first to go when the outline is too long. */
  weak?: boolean;
}

const CODE = new Set(['ts', 'tsx', 'js', 'jsx', 'mjs', 'cjs', 'mts', 'cts', 'py', 'pyi', 'go', 'rs', 'java', 'kt', 'kts', 'scala', 'swift', 'cs', 'rb', 'php', 'c', 'h', 'cc', 'cpp', 'cxx', 'hpp', 'hh', 'm', 'mm', 'lua', 'dart', 'ex', 'exs', 'erl', 'hs', 'ml', 'fs', 'vb', 'pl', 'pm', 'r', 'jl', 'zig', 'nim', 'groovy', 'gd', 'sol', 'vue', 'svelte', 'astro', 'sh', 'bash', 'zsh', 'ps1', 'psm1', 'sql', 'proto', 'graphql', 'gql', 'tf', 'hcl']);
const C_LIKE = new Set(['c', 'h', 'cc', 'cpp', 'cxx', 'hpp', 'hh', 'm', 'mm']);
const PROSE = new Set(['md', 'mdx', 'markdown', 'rst', 'txt', 'adoc', 'org']);
const STYLE = new Set(['css', 'scss', 'sass', 'less', 'styl']);
const MARKUP = new Set(['html', 'htm', 'xml', 'svg', 'xhtml']);
const KEYED = new Set(['yaml', 'yml', 'toml', 'ini', 'cfg', 'conf', 'properties', 'env']);

const MODS = '(?:(?:export|default|declare|public|private|protected|internal|static|final|abstract|async|override|virtual|inline|extern|unsafe|open|sealed|partial|readonly|pub(?:\\([^)]*\\))?)\\s+)*';
/** A line that names something: a function, a type, a class, a module. */
const DECL = new RegExp(`^\\s*${MODS}(?:function\\*?|class|interface|type|enum|struct|trait|impl|mod|namespace|module|def|fn|func|fun|object|record|protocol|extension|sub|macro_rules!|message|service|resource|CREATE|create|ALTER|alter)\\b.{2,}`);
/** A name bound at the outer level (`export const x = …`, `X = …` in Python). */
const TOP_BIND = new RegExp(`^${MODS}(?:const|let|var|val|static)\\s+[A-Za-z_$][\\w$]*`);
/** A method or a test: `name(args) {` one or two levels in, and `describe('…', () => {`. */
const METHOD = /^\s+(?:(?:public|private|protected|static|async|readonly|override|get|set|\*)\s+)*(?!(?:if|for|while|switch|catch|return|else|do|try|with|function|await|new|throw|typeof|super)\b)[A-Za-z_$#][\w$]*\s*(?:<[^>()]*>)?\([^;]*\)\s*(?::\s*[^{;]+)?\{\s*$/;
const TEST = /^\s*(?:describe|it|test|context|suite|bench)(?:\.\w+)?\(\s*['"`]/;
/** A banner a person put there to split the file. */
const BANNER = /^\s*(?:\/\/|#|--|;|\/\*+|\*)\s*(?:[-=─━═~*#]{4,}\s*\S|MARK:|#?region\b|\S.*[-=─━═~]{6,}\s*(?:\*\/)?\s*$)/;
const C_FUNC = /^[A-Za-z_][\w\s*&:<>,~[\]]*\([^;{}]*\)?\s*(?:const\s*)?\{?\s*$/;
const C_SKIP = /^(?:if|for|while|switch|return|else|do|typedef|using|#|\/\/|\/\*)/;

const indentOf = (l: string): number => {
  let n = 0;
  for (const ch of l) {
    if (ch === ' ') n++;
    else if (ch === '\t') n += 4;
    else break;
  }
  return n;
};

/** The lines of a file that say what is where. Empty for a kind of file with no outline to give. */
export function marks(lines: string[], file: string): Mark[] {
  const ext = path.extname(file).slice(1).toLowerCase();
  const out: Mark[] = [];
  const add = (i: number): void => void out.push({ n: i + 1, indent: indentOf(lines[i]), text: lines[i].trim() });
  if (PROSE.has(ext)) {
    let fenced = false;
    for (let i = 0; i < lines.length; i++) {
      if (/^\s*(?:```|~~~)/.test(lines[i])) fenced = !fenced;
      else if (!fenced && (/^#{1,6}\s+\S/.test(lines[i]) || (i > 0 && /^(?:={3,}|-{3,}|~{3,})\s*$/.test(lines[i]) && /\S/.test(lines[i - 1]) && lines[i - 1].length < 120 && ext !== 'md' && ext !== 'mdx' && ext !== 'markdown'))) {
        if (/^#/.test(lines[i])) out.push({ n: i + 1, indent: (lines[i].match(/^#+/)![0].length - 1) * 2, text: lines[i].trim() });
        else out.push({ n: i, indent: 0, text: lines[i - 1].trim() });
      }
    }
    return out;
  }
  if (STYLE.has(ext)) {
    for (let i = 0; i < lines.length; i++) if ((indentOf(lines[i]) === 0 && /[{,]\s*$/.test(lines[i]) && /^[^\s/*}]/.test(lines[i])) || BANNER.test(lines[i])) add(i);
    return out;
  }
  if (MARKUP.has(ext)) {
    for (let i = 0; i < lines.length; i++) if (/^\s*<(?:section|main|header|footer|nav|form|table|article|aside|dialog|h[1-6]|script|style|template|body|head|symbol|g\s+id|defs)\b/i.test(lines[i]) || /\sid=["'][^"']+["']/.test(lines[i])) add(i);
    return out;
  }
  if (KEYED.has(ext)) {
    for (let i = 0; i < lines.length; i++) if (/^(?:\[[^\]]+\]|[A-Za-z_][\w.-]*\s*[:=])/.test(lines[i])) add(i);
    return out;
  }
  if (!CODE.has(ext)) return out;
  const cLike = C_LIKE.has(ext);
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    if (l.length > 400 || !l.trim()) continue;
    if (DECL.test(l) || METHOD.test(l) || TEST.test(l) || BANNER.test(l) || (cLike && indentOf(l) === 0 && C_FUNC.test(l) && !C_SKIP.test(l) && l.includes('('))) add(i);
    // `const f = (a) => {` and `const f = function` are functions under another name; a plain constant is the weakest landmark.
    else if (TOP_BIND.test(l)) out.push({ n: i + 1, indent: 0, text: l.trim(), ...(/=\s*(?:async\s*)?(?:\([^)]*\)|[A-Za-z_$][\w$]*)\s*(?::\s*[^=]+)?=>|=\s*(?:async\s+)?function\b/.test(l) ? {} : { weak: true }) });
  }
  return out;
}

/** The outline as text, cut to what fits: the deepest declarations go first, then the tail. Null when there is too little to call one. */
export function outlineOf(lines: string[], file: string, after = HEAD): { text: string; shown: number; found: number; until?: number } | null {
  let m = marks(lines, file).filter((x) => x.n > after);
  const found = m.length;
  if (found < FEWEST) return null;
  // The outermost levels first: drop the deepest until it fits.
  const levels = [...new Set(m.map((x) => x.indent))].sort((a, b) => a - b);
  const size = (xs: Mark[], wide = 110): number => xs.reduce((n, x) => n + Math.min(x.text.length, wide) + 8, 0);
  while (levels.length > 1 && (m.length > MOST || size(m) > BUDGET)) {
    const deepest = levels.pop()!;
    m = m.filter((x) => x.indent < deepest);
  }
  // Still too long at the outer level: constants go before functions and types, so the outline reaches the file's end.
  if (m.length > MOST || size(m) > BUDGET) {
    const strong = m.filter((x) => !x.weak);
    if (strong.length >= FEWEST) m = strong;
  }
  if (m.length < FEWEST) return null;
  const base = levels[0] ?? 0;
  // A file with very many declarations: shorter lines, so the names of all of them fit.
  const wide = size(m) > BUDGET ? (size(m, 72) > BUDGET ? 48 : 72) : 110;
  const width = String(lines.length).length;
  const out: string[] = [];
  let used = 0;
  let shown = 0;
  for (const x of m) {
    const t = x.text.length > wide ? `${x.text.slice(0, wide - 1)}…` : x.text;
    const row = `${String(x.n).padStart(width)}  ${'  '.repeat(Math.min(3, Math.round((x.indent - base) / 2)))}${t}`;
    if (used + row.length > BUDGET || shown >= MOST) break;
    out.push(row);
    used += row.length + 1;
    shown++;
  }
  return { text: out.join('\n'), shown, found, ...(shown < m.length ? { until: m[shown - 1].n } : {}) };
}

// Counted for the settings page only, never as money saved on the usage page: the agent reads parts back afterwards,
// so the characters cut here are not what the thread saved.
let outlined = 0;
let savedChars = 0;
export const state = (): { outlined: number; savedChars: number } => ({ outlined, savedChars });

/**
 * After Read ran: what goes to the model in place of a long file read whole, and the outline to say beside it.
 * Undefined to leave the read as it is.
 */
export function wrap(tid: string, name: string, args: Record<string, unknown>, out: unknown): { output: unknown; note: string } | undefined {
  const from = over(tid);
  if (!from || name !== 'Read' || store.thread(tid)?.projectId === KIP) return undefined;
  if (args.offset != null || args.limit != null || args.pages != null || args.allow_large === true) return undefined;
  if (!out || typeof out !== 'object' || (out as { type?: unknown }).type !== 'text') return undefined;
  const f = (out as { file?: { filePath?: unknown; content?: unknown; numLines?: unknown; startLine?: unknown; totalLines?: unknown } }).file;
  if (!f || typeof f.content !== 'string' || typeof f.filePath !== 'string') return undefined;
  const total = typeof f.totalLines === 'number' ? f.totalLines : 0;
  if (total < from || (typeof f.startLine === 'number' && f.startLine > 1)) return undefined;
  const lines = f.content.replace(/\r\n/g, '\n').split('\n');
  // Claude Code already paged it (a first page of a file over its own cap): the outline covers what it gave.
  // Prose has long lines: the start is kept by size too, never under ten lines.
  let kept = Math.min(HEAD, lines.length);
  for (let i = 0, c = 0; i < kept; i++) {
    c += lines[i].length + 1;
    if (c > HEAD_CHARS && i >= 9) {
      kept = i + 1;
      break;
    }
  }
  // The outline starts where the kept start ends, so no line is in neither.
  const o = outlineOf(lines, f.filePath, kept);
  if (!o) return undefined;
  const head = lines.slice(0, kept).join('\n');
  const got = lines.length;
  const whole = got >= total;
  const note =
    `Kip Agent gave the first ${kept} of this file's ${total.toLocaleString('en-US')} lines (${path.basename(f.filePath)}), and this outline of ${whole ? 'the rest' : `what follows up to line ${got}`} by line number${o.until ? ` (it was too long to give whole: it stops at line ${o.until}, so use Grep past that)` : o.shown < o.found ? ` (${o.shown} of ${o.found} declarations, the outermost)` : ''}:\n` +
    `${o.text}\n` +
    `Read the parts you need with offset and limit; several ranges in one step is fine, and Grep finds a name's line. The file counts as read, so Edit works on any part you have seen. To have all of it after all, Read it with limit: ${total}.`;
  if (head.length + note.length > f.content.length * 0.6) return undefined;
  outlined++;
  savedChars += f.content.length - head.length - note.length;
  return { output: { ...(out as object), file: { ...f, content: head, numLines: kept } }, note };
}
