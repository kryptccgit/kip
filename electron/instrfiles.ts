// Instruction check (Plugins, Spend less): how much a project's instruction files add to every request. They sit at
// the start of each one, in every thread of the project, for the whole of every conversation: a large file is paid
// for on every step. The check reads the files the thread's agent loads by itself, gives each a rough size, and says
// so once per project when the total is large. It changes nothing and sends nothing: the person edits their own files.
//
// Sizes are a count of characters over four, which is rough: the model's own count differs by language and by
// content. They are for ranking the files and their parts, and are always shown as "about".

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { InstrReport, InstrFile } from '../shared/types';

/** Told above this many tokens (about 40 KB of text). */
export const WARN_AT = 10_000;
const MAX_FILE = 2_000_000;
const MAX_FILES = 60;
const HOPS = 4;

const tokens = (chars: number): number => Math.ceil(chars / 4);

function read(file: string): string | null {
  try {
    const st = fs.statSync(file);
    if (!st.isFile() || st.size > MAX_FILE) return null;
    return fs.readFileSync(file, 'utf8');
  } catch {
    return null;
  }
}

/** A rule file with a paths list loads only when one of those files is opened: it is not part of every request. */
const hasPaths = (text: string): boolean => {
  const m = /^---\r?\n([\s\S]*?)\r?\n---/.exec(text);
  return !!m && /^paths\s*:/m.test(m[1]);
};

/** The parts of a file by its headings, largest first. */
function sections(text: string): Array<{ title: string; tokens: number }> {
  const out: Array<{ title: string; chars: number }> = [];
  let cur = { title: '(before the first heading)', chars: 0 };
  let code = false;
  for (const line of text.split(/\r?\n/)) {
    if (/^\s*(```|~~~)/.test(line)) code = !code;
    const h = !code && /^#{1,3}\s+(.+?)\s*#*$/.exec(line);
    if (h) {
      if (cur.chars > 0) out.push(cur);
      cur = { title: h[1].slice(0, 80), chars: 0 };
    }
    cur.chars += line.length + 1;
  }
  if (cur.chars > 0) out.push(cur);
  return out
    .map((s) => ({ title: s.title, tokens: tokens(s.chars) }))
    .sort((a, b) => b.tokens - a.tokens)
    .slice(0, 3);
}

/** Files a file pulls in with @path lines (Claude Code's imports), outside code blocks. */
export function imports(text: string, dir: string): string[] {
  const out: string[] = [];
  let code = false;
  for (const line of text.split(/\r?\n/)) {
    if (/^\s*(```|~~~)/.test(line)) code = !code;
    if (code) continue;
    for (const m of line.replace(/`[^`]*`/g, '').matchAll(/(?:^|\s)@((?:~\/|\.{0,2}\/)?[\w.\-/\\]+\.(?:md|mdc|txt))/g)) {
      const p = m[1];
      out.push(p.startsWith('~/') ? path.join(os.homedir(), p.slice(2)) : path.resolve(dir, p));
    }
  }
  return out;
}

function rulesIn(dir: string): string[] {
  const out: string[] = [];
  const go = (d: string, depth: number): void => {
    if (depth > 3 || out.length > MAX_FILES) return;
    let names: fs.Dirent[];
    try {
      names = fs.readdirSync(d, { withFileTypes: true });
    } catch {
      return;
    }
    for (const n of names) {
      const p = path.join(d, n.name);
      if (n.isDirectory()) go(p, depth + 1);
      else if (n.isFile() && n.name.toLowerCase().endsWith('.md')) out.push(p);
    }
  };
  go(dir, 0);
  return out;
}

/**
 * What the agent loads by itself in this folder. `claudeHome` is Claude Code's own folder (the person's own
 * CLAUDE.md there goes into every project); null for another agent, which reads AGENTS.md (and its own file, by
 * the names given).
 */
export function scan(root: string, o: { claudeHome: string | null; names?: string[] }): InstrReport {
  const seen = new Set<string>();
  const files: InstrFile[] = [];
  const show = (file: string): string => {
    const rel = path.relative(root, file);
    return rel.startsWith('..') || path.isAbsolute(rel) ? file.replace(os.homedir(), '~') : rel.replace(/\\/g, '/');
  };
  const add = (file: string, hop: number, rule = false): void => {
    const key = path.resolve(file).toLowerCase();
    if (seen.has(key) || files.length >= MAX_FILES) return;
    const text = read(file);
    if (text === null) return;
    if (rule && hasPaths(text)) return;
    seen.add(key);
    files.push({ file: show(file), bytes: Buffer.byteLength(text), tokens: tokens(text.length), sections: text.length >= 8000 ? sections(text) : [] });
    if (o.claudeHome !== null && hop < HOPS) for (const p of imports(text, path.dirname(file))) add(p, hop + 1);
  };
  if (o.claudeHome !== null) {
    add(path.join(o.claudeHome, 'CLAUDE.md'), 0);
    for (const n of ['CLAUDE.md', 'CLAUDE.local.md', path.join('.claude', 'CLAUDE.md')]) add(path.join(root, n), 0);
    for (const f of rulesIn(path.join(root, '.claude', 'rules'))) add(f, 0, true);
    // The engine reads AGENTS.md where a project has no CLAUDE.md, and the app gives it another agent's file when there is neither.
    if (!read(path.join(root, 'CLAUDE.md')) && !read(path.join(root, '.claude', 'CLAUDE.md'))) for (const n of o.names ?? []) add(path.join(root, n), 0);
  } else {
    for (const n of o.names ?? ['AGENTS.md']) add(path.join(root, n), 0);
  }
  files.sort((a, b) => b.tokens - a.tokens);
  const total = files.reduce((n, f) => n + f.tokens, 0);
  return { total, files, warn: total >= WARN_AT };
}

const round = (n: number): string => (n >= 1000 ? `${(Math.round(n / 100) * 100).toLocaleString('en-US')}` : String(n));

/** The line for a thread, when the files are large. `claude`: the advice about rule files with a paths list applies. */
export function line(r: InstrReport, claude: boolean): string {
  const top = r.files.slice(0, 3).map((f) => `${f.file} (about ${round(f.tokens)}${f.sections[0] && f.sections[0].tokens >= f.tokens * 0.25 ? `; its longest part is "${f.sections[0].title}"` : ''})`);
  return [
    `This project's instruction files come to about ${round(r.total)} tokens, and every request in every thread here carries them.`,
    `The largest: ${top.join(', ')}.`,
    claude ? 'Notes that only matter for some files can move into .claude/rules files with a paths list: those load only when one of the listed files is opened.' : 'Keep in them only what every task needs.',
    'Plugins, Instruction check lists every file and part. Nothing was changed.',
  ].join(' ');
}
