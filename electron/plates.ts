// Boilerplate: the person's plates (shared/plates.ts), kept in a file of their own beside the index, and the two
// things done with one: its text handed to the window for a thread's message box, and its files written into a
// folder.
//
// Saving, removing, importing and using a plate happen from the window only: using one writes files, and a plate
// may be someone else's. Never give Kip, an agent, an automation, the phone or the CLI a way to do any of them.
// Files go only inside the folder they are meant for, never under .git, and a file that is already there is
// left alone unless the person ticked it.
import { app } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import type { Plate, PlateBrief, PlateFile, PlateFilePreview, PlateWritten } from '../shared/types';
import { PLATE_LIMITS, briefOf, cleanPath, cleanPlate, exportPlate, fill, parsePlate, sizeOf, type ParsedPlate } from '../shared/plates';
import * as activity from './activity';
import * as codesearch from './codesearch';
import * as safefile from './safefile';

const file = (): string => path.join(app.getPath('userData'), 'data', 'plates.json');
let all: Plate[] | null = null;
let log: (level: 'info' | 'warn', text: string) => void = () => undefined;

export function init(o: { log: typeof log }): void {
  log = o.log;
}

function load(): Plate[] {
  if (all) return all;
  const raw = safefile.readJson<{ plates?: unknown[] }>(file(), { plates: [] }, (m) => log('warn', m));
  all = (Array.isArray(raw?.plates) ? raw.plates : []).map((p) => cleanPlate(p)).filter((p): p is Plate => !!p && !!p.id);
  return all;
}
function persist(): void {
  fs.mkdirSync(path.dirname(file()), { recursive: true });
  safefile.writeJson(file(), { plates: all ?? [] });
}

export const list = (): PlateBrief[] => load().map(briefOf);
export const get = (id: string): Plate | null => load().find((p) => p.id === id) ?? null;

/** Add or change one. The window only. */
export function save(raw: unknown): { list: PlateBrief[]; id: string } {
  const p = cleanPlate(raw);
  if (!p) throw new Error('A plate needs a name.');
  if (!p.body && !p.files?.length) throw new Error('A plate needs some text or a file.');
  const now = [...load()];
  if (!p.id) p.id = randomUUID().slice(0, 12);
  const i = now.findIndex((x) => x.id === p.id);
  if (i < 0 && now.length >= PLATE_LIMITS.many) throw new Error(`That is ${PLATE_LIMITS.many} plates. Remove one first.`);
  if (i < 0) now.push(p);
  else now[i] = p;
  if (now.reduce((a, x) => a + sizeOf(x), 0) > PLATE_LIMITS.all) throw new Error('Your plates together are over 20 MB of text. Remove one, or make this one smaller.');
  all = now;
  persist();
  return { list: list(), id: p.id };
}

export function remove(id: string): PlateBrief[] {
  all = load().filter((p) => p.id !== id);
  persist();
  return list();
}

// ── Text from the person's own files ──

const SKIP_DIRS = new Set(['.git', 'node_modules', '.venv', 'venv', '__pycache__', 'dist', 'build', 'target', '.next', '.cache']);

/** A file's text, or why it was not taken. Plain UTF-8 only: a plate is text. */
function readText(abs: string): { text: string } | { why: string } {
  let buf: Buffer;
  try {
    const st = fs.statSync(abs);
    if (!st.isFile()) return { why: 'not a file' };
    if (st.size > PLATE_LIMITS.fileText * 4) return { why: 'too large' };
    buf = fs.readFileSync(abs);
  } catch (e) {
    return { why: (e as Error).message.split('\n')[0].slice(0, 120) };
  }
  if (buf.subarray(0, 8000).includes(0)) return { why: 'not a text file' };
  let text: string;
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(buf).replace(/^﻿/, '');
  } catch {
    return { why: 'not plain text (UTF-8)' };
  }
  if (text.length > PLATE_LIMITS.fileText) return { why: 'too large' };
  return { text: text.replace(/\r\n?/g, '\n') };
}

export interface Picked {
  files: PlateFile[];
  /** What was left out and why, for the person to read. */
  notes: string[];
}

/** Files the person picked one by one: each goes in under its own name. A file that may hold secrets is taken, and said. */
export function readFiles(paths: string[]): Picked {
  const out: Picked = { files: [], notes: [] };
  for (const abs of paths.slice(0, PLATE_LIMITS.files)) {
    const name = cleanPath(path.basename(abs));
    const r = readText(abs);
    if (!name || 'why' in r) {
      out.notes.push(`${path.basename(abs)}: ${!name ? 'its name cannot be used' : (r as { why: string }).why}.`);
      continue;
    }
    if (codesearch.secretFile(name)) out.notes.push(`${name} looks like a file that holds secrets. It is in the plate now: take it out if the plate will be shared.`);
    out.files.push({ path: name, text: r.text });
  }
  if (paths.length > PLATE_LIMITS.files) out.notes.push(`Only the first ${PLATE_LIMITS.files} files were taken.`);
  return out;
}

/** A folder's text files, each under its path inside the folder. Files that may hold secrets are left out, and said. */
export function readFolder(dir: string): Picked {
  const out: Picked = { files: [], notes: [] };
  let skipped = 0;
  let room = PLATE_LIMITS.total;
  let full = false;
  const walk = (at: string, rel: string, depth: number): void => {
    if (full || depth > 8) return;
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(at, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name));
    } catch {
      return;
    }
    for (const e of entries) {
      if (full) return;
      const r = rel ? `${rel}/${e.name}` : e.name;
      if (e.isSymbolicLink()) continue;
      if (e.isDirectory()) {
        if (!SKIP_DIRS.has(e.name)) walk(path.join(at, e.name), r, depth + 1);
        continue;
      }
      if (!e.isFile()) continue;
      const p = cleanPath(r);
      if (!p) {
        skipped++;
        continue;
      }
      if (codesearch.secretFile(p)) {
        out.notes.push(`${p} was left out: it looks like a file that holds secrets. Add it by itself if you mean to.`);
        continue;
      }
      const t = readText(path.join(at, e.name));
      if ('why' in t) {
        skipped++;
        continue;
      }
      if (out.files.length >= PLATE_LIMITS.files || t.text.length > room) {
        full = true;
        out.notes.push(`The folder holds more than a plate may (${PLATE_LIMITS.files} files, about 1 MB of text): the first ${out.files.length} were taken.`);
        return;
      }
      room -= t.text.length;
      out.files.push({ path: p, text: t.text });
    }
  };
  walk(dir, '', 0);
  if (skipped) out.notes.push(`${skipped} file${skipped > 1 ? 's were' : ' was'} left out: not plain text, too large, or a name that cannot be used.`);
  return out;
}

// ── Sharing ──

/** The text to share. Anything in it that looks like a key is masked: a shared plate is meant to leave this computer. */
export function text(id: string): string | null {
  const p = get(id);
  if (!p) return null;
  return exportPlate({ ...p, body: activity.redact(p.body), ...(p.files ? { files: p.files.map((f) => ({ path: f.path, text: activity.redact(f.text) })) } : {}) });
}
export const fileName = (p: Plate): string => `${p.name.replace(/[^\w .-]+/g, ' ').trim().slice(0, 50) || 'plate'}.kryptplate.json`;
/** Read someone else's plate. Nothing is saved: the window shows it, and the person adds it or not. */
export const read = (input: string): ParsedPlate => parsePlate(input);
export function readShared(from: string): ParsedPlate {
  try {
    if (fs.statSync(from).size > PLATE_LIMITS.share * 4) return { notes: [], error: 'That is too large to be a plate.' };
    return parsePlate(fs.readFileSync(from, 'utf8'));
  } catch (e) {
    return { notes: [], error: `Could not read it: ${(e as Error).message.split('\n')[0]}` };
  }
}

// ── Using one ──

/** The message a plate starts a thread with, its blanks filled. */
export const body = (p: Plate, values: Record<string, string>): string => fill(p.body, values);

/** Is this target inside the folder, links followed? The file itself must not be a link. */
function inside(root: string, target: string): boolean {
  let real: string;
  try {
    real = fs.realpathSync(root);
  } catch {
    return false;
  }
  let at = path.dirname(target);
  while (!fs.existsSync(at)) {
    const up = path.dirname(at);
    if (up === at) return false;
    at = up;
  }
  let realAt: string;
  try {
    realAt = fs.realpathSync(at);
  } catch {
    return false;
  }
  const rel = path.relative(real, realAt);
  if (rel.startsWith('..') || path.isAbsolute(rel)) return false;
  // Any other spelling of .git (an 8.3 short name such as GIT~1 on Windows): the native real path writes it out in full.
  try {
    const nrel = path.relative(fs.realpathSync.native(root), fs.realpathSync.native(at));
    if (nrel.split(/[\\/]/).some((p) => p.toLowerCase() === '.git')) return false;
  } catch {
    return false;
  }
  try {
    if (fs.lstatSync(target).isSymbolicLink()) return false;
  } catch {
    // Not there yet.
  }
  return true;
}

/** Is something that is not a folder sitting where one of this file's folders would go? */
function blocked(target: string): boolean {
  let at = path.dirname(target);
  for (;;) {
    try {
      return !fs.statSync(at).isDirectory();
    } catch {
      const up = path.dirname(at);
      if (up === at) return true;
      at = up;
    }
  }
}

interface Planned extends PlateFilePreview {
  target?: string;
  text: string;
}

function plan(root: string, p: Plate, values: Record<string, string>): Planned[] {
  const seen = new Set<string>();
  return (p.files ?? []).map((f): Planned => {
    const text = fill(f.text, values);
    const bytes = Buffer.byteLength(text);
    const rel = cleanPath(fill(f.path, values));
    if (!rel) return { path: fill(f.path, values).slice(0, PLATE_LIMITS.path), state: 'refused', bytes, text, why: 'With the blanks filled, its name is not a path inside the folder.' };
    if (seen.has(rel.toLowerCase())) return { path: rel, state: 'refused', bytes, text, why: 'Two files end up with this name.' };
    seen.add(rel.toLowerCase());
    const target = path.join(root, rel);
    if (!inside(root, target)) return { path: rel, state: 'refused', bytes, text, why: 'It would land outside the folder.' };
    if (blocked(target)) return { path: rel, state: 'refused', bytes, text, why: 'A file is where one of its folders would go.' };
    let st: fs.Stats | null = null;
    try {
      st = fs.statSync(target);
    } catch {
      // Not there: a new file.
    }
    if (!st) return { path: rel, state: 'new', bytes, text, target };
    if (!st.isFile()) return { path: rel, state: 'refused', bytes, text, why: 'A folder with this name is already there.' };
    let same = false;
    try {
      same = st.size <= PLATE_LIMITS.fileText * 4 && fs.readFileSync(target, 'utf8').replace(/\r\n?/g, '\n') === text;
    } catch {
      // Unreadable: treated as different.
    }
    return { path: rel, state: same ? 'same' : 'differs', bytes, text, target };
  });
}

/** What using a plate here would do to each of its files. Writes nothing. */
export function preview(root: string, p: Plate, values: Record<string, string>): PlateFilePreview[] {
  return plan(root, p, values).map(({ path: rel, state, bytes, why }) => ({ path: rel, state, bytes, ...(why ? { why } : {}) }));
}

/**
 * Write a plate's files into a folder. A new file is written; one that is already there and differs is written
 * over only when the person ticked it (`replace`); everything else is left as it is.
 */
export function writeInto(root: string, p: Plate, values: Record<string, string>, replace: string[]): PlateWritten {
  const out: PlateWritten = { written: [], replaced: [], kept: [], refused: [] };
  const over = new Set(replace.map((x) => x.toLowerCase()));
  for (const f of plan(root, p, values)) {
    if (f.state === 'refused' || !f.target) {
      out.refused.push({ path: f.path, why: f.why ?? 'It could not be written.' });
      continue;
    }
    if (f.state === 'same' || (f.state === 'differs' && !over.has(f.path.toLowerCase()))) {
      out.kept.push(f.path);
      continue;
    }
    try {
      fs.mkdirSync(path.dirname(f.target), { recursive: true });
      // 'wx' fails if a file appeared since the look: a new file never lands on top of another.
      fs.writeFileSync(f.target, f.text, { flag: f.state === 'new' ? 'wx' : 'w' });
      (f.state === 'new' ? out.written : out.replaced).push(f.path);
    } catch (e) {
      out.refused.push({ path: f.path, why: (e as Error).message.split('\n')[0].slice(0, 160) });
    }
  }
  if (out.written.length || out.replaced.length) log('info', `plate "${p.name}": ${out.written.length} file(s) written, ${out.replaced.length} replaced in ${root}`);
  return out;
}
