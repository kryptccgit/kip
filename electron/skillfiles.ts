// Skill files: the person's own SKILL.md folders, made and changed from the window (Settings, Token use).
//
// Claude Code reads skills from its config folder (`skills/<name>/SKILL.md`, for every project) and from a
// project's `.claude/skills`. This module lists, writes, imports and removes only inside those folders, and
// only from the window: a skill is instructions an agent follows. Plugin skills are not touched.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { SkillFile } from '../shared/types';
import * as store from './store';

const MAX_BODY = 100_000;
const MAX_IMPORT_BYTES = 5_000_000;
const MAX_IMPORT_FILES = 200;
const NAME = /^[a-z0-9][a-z0-9-]{0,63}$/;

const configDir = (): string => process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude');
export const userDir = (): string => path.join(configDir(), 'skills');
const projectDir = (pid: string): string | null => {
  const p = store.project(pid);
  return p ? path.join(p.path, '.claude', 'skills') : null;
};
/** Where a skill may live: '' is the person's own folder, anything else a project id. */
const dirOf = (where: string): string | null => (where ? projectDir(where) : userDir());

const real = (p: string): string => {
  try {
    return fs.realpathSync(p);
  } catch {
    return path.resolve(p);
  }
};
const inside = (dir: string, p: string): boolean => {
  const a = real(dir);
  const b = real(p);
  return b !== a && b.startsWith(a + path.sep);
};

/** The name and description lines of a SKILL.md's front matter, and the rest. */
export function parse(text: string): { name: string; description: string; body: string } {
  const m = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/.exec(text);
  if (!m) return { name: '', description: '', body: text };
  const get = (k: string): string => {
    const line = new RegExp(`^${k}:\\s*(.*)$`, 'm').exec(m[1])?.[1]?.trim() ?? '';
    if (line.startsWith('"')) {
      try {
        const v: unknown = JSON.parse(line);
        if (typeof v === 'string') return v;
      } catch {
        /* not a JSON string: take it as written */
      }
    }
    return line.replace(/^(['"])(.*)\1$/, '$2');
  };
  return { name: get('name'), description: get('description'), body: m[2].replace(/^\r?\n/, '') };
}

const oneLine = (s: string, max: number): string => s.replace(/[\r\n]+/g, ' ').trim().slice(0, max);

function listIn(dir: string, where: string, label: string): SkillFile[] {
  let names: string[];
  try {
    names = fs.readdirSync(dir);
  } catch {
    return [];
  }
  const out: SkillFile[] = [];
  for (const n of names.slice(0, 300)) {
    const file = path.join(dir, n, 'SKILL.md');
    try {
      const st = fs.statSync(file);
      if (!st.isFile()) continue;
      const head = parse(fs.readFileSync(file, 'utf8').slice(0, 8000));
      out.push({ name: n, description: oneLine(head.description, 300), where, label, dir: path.join(dir, n), bytes: st.size });
    } catch {
      /* not a skill folder */
    }
  }
  return out.sort((a, b) => a.name.localeCompare(b.name));
}

export function list(): SkillFile[] {
  return [...listIn(userDir(), '', 'Every project'), ...store.projects().flatMap((p) => listIn(path.join(p.path, '.claude', 'skills'), p.id, p.name))];
}

const folder = (where: string, name: string): string | null => {
  const dir = dirOf(where);
  if (!dir || !NAME.test(name)) return null;
  return path.join(dir, name);
};

export function read(where: string, name: string): { description: string; body: string } | null {
  const f = folder(where, name);
  if (!f) return null;
  try {
    const t = fs.readFileSync(path.join(f, 'SKILL.md'), 'utf8').slice(0, MAX_BODY * 2);
    const p = parse(t);
    return { description: p.description, body: p.body };
  } catch {
    return null;
  }
}

/** Write a skill's SKILL.md (`fresh`: a new one, never over one that is there). Other files in its folder stay. */
export function save(s: { where: string; name: string; description: string; body: string; fresh?: boolean }): string | null {
  const name = String(s.name ?? '').trim();
  if (!NAME.test(name)) return 'A skill name is lower-case letters, digits and dashes, 64 at most.';
  const f = folder(String(s.where ?? ''), name);
  if (!f) return 'That project is gone.';
  const description = oneLine(String(s.description ?? ''), 1000);
  if (!description) return 'Say when the skill should be used: that line is how an agent decides to load it.';
  if (s.fresh && fs.existsSync(path.join(f, 'SKILL.md'))) return `You already have a skill called ${name}. Pick another name, or change that one in Settings, Token use.`;
  const body = String(s.body ?? '').replace(/\r\n/g, '\n').slice(0, MAX_BODY);
  try {
    fs.mkdirSync(f, { recursive: true });
    // Front matter values on one line, quoted so a colon in them stays text.
    fs.writeFileSync(path.join(f, 'SKILL.md'), `---\nname: ${name}\ndescription: ${JSON.stringify(description)}\n---\n\n${body.trim()}\n`);
    return null;
  } catch (e) {
    return `Could not write it: ${(e as Error).message}`;
  }
}

/** The folder to remove, checked: a skill folder of ours with a SKILL.md, by its real path. The window moves it to the bin. */
export function removable(where: string, name: string): string | null {
  const dir = dirOf(where);
  const f = folder(where, name);
  if (!dir || !f || !inside(dir, f) || !fs.existsSync(path.join(f, 'SKILL.md'))) return null;
  return f;
}

/** Copy a skill folder someone gave the person into their skills. Plain files only, bounded, never over one that is there. */
export function importFrom(src: string, where: string): { name?: string; error?: string } {
  const dir = dirOf(where);
  if (!dir) return { error: 'That project is gone.' };
  let st: fs.Stats;
  try {
    st = fs.statSync(src);
  } catch {
    return { error: 'That folder is gone.' };
  }
  if (!st.isDirectory() || !fs.existsSync(path.join(src, 'SKILL.md'))) return { error: 'That folder has no SKILL.md in it, so it is not a skill.' };
  const name = path.basename(src).toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 64);
  if (!NAME.test(name)) return { error: 'The folder needs a plain name (letters, digits, dashes).' };
  const dest = path.join(dir, name);
  if (fs.existsSync(dest)) return { error: `You already have a skill called ${name}. Remove it first, or rename the folder.` };
  const files: Array<{ from: string; to: string }> = [];
  let bytes = 0;
  const walk = (from: string, to: string, depth: number): string | null => {
    if (depth > 6) return 'The folder is nested too deep.';
    for (const e of fs.readdirSync(from, { withFileTypes: true })) {
      if (e.name === '.git' || e.name === 'node_modules') continue;
      const a = path.join(from, e.name);
      const b = path.join(to, e.name);
      // Links are skipped: a link could point anywhere on this computer.
      if (e.isSymbolicLink()) continue;
      if (e.isDirectory()) {
        const err = walk(a, b, depth + 1);
        if (err) return err;
      } else if (e.isFile()) {
        bytes += fs.statSync(a).size;
        files.push({ from: a, to: b });
        if (files.length > MAX_IMPORT_FILES || bytes > MAX_IMPORT_BYTES) return 'That folder is too large to be a skill (200 files or 5 MB at most).';
      }
    }
    return null;
  };
  try {
    const err = walk(src, dest, 0);
    if (err) return { error: err };
    for (const f of files) {
      fs.mkdirSync(path.dirname(f.to), { recursive: true });
      fs.copyFileSync(f.from, f.to);
    }
    return { name };
  } catch (e) {
    return { error: `Could not copy it: ${(e as Error).message}` };
  }
}
