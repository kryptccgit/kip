import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import zlib from 'node:zlib';
import type { Item } from '../shared/types';
import { readJson, whileHeld, writeText } from './safefile';

// A long transcript is not written whole for every few words of a reply. store.ts writes `<id>.json` whole when the
// thread has been quiet for a while; until then each save adds one line to `<id>.tail` beside it.
//   first line   {"of":"<sha1 of the .json these lines go on top of>"}
//   then         [[place, item], ...]   what changed since the line before: a new item, or one that is replaced
//   at the end   {"into":"<sha1>"}      the .json that all of this goes into, said just before that is written
// The .json stays what it always was, so an older version, or a tail that is broken or gone, costs the newest words only.
// A tail that went into the .json there is over. One of any other .json (an older version wrote since) does not count,
// but its words are kept beside it. A line cut short by a kill does not count, nor anything after it: nothing is ever
// added to a tail that this run of the app did not begin.

/** Below this a whole write costs about what a line does (2 to 4 ms): short threads are written as before. */
const MIN = 256 * 1024;
/** A tail is at most this long: what a kill leaves to read at the next start stays small. */
const MOST = 2 * 1024 * 1024;
/** Nor is it older while a turn runs: what an older version, opened after a kill, would miss. */
const OLDEST_MS = 60_000;

/** The whole file as this run wrote it, and the tail on top of it. */
export interface Base {
  of: string;
  /** Bytes in the tail. 0: none was begun. */
  tail: number;
  /** When it was begun, and when a line last came. */
  since: number;
  last: number;
  /** A sum for each item as it is on disk: one that differs with no line for it was changed without a word to store.ts. */
  sums: number[];
}

export const tailOf = (file: string): string => file.replace(/\.json$/, '.tail');
const sum = (b: Buffer): string => crypto.createHash('sha1').update(b).digest('hex');
export const full = (b: Base): boolean => b.tail > MOST || (b.tail > 0 && Date.now() - b.since > OLDEST_MS);

/** Adds what changed. Throws when it can't: the whole file is written then, and this base is over. */
export function add(file: string, b: Base, changed: Array<[number, Item]>): void {
  const said = changed.map(([i, it]) => [i, JSON.stringify(it)] as const);
  const line = Buffer.from(`${b.tail ? '' : `${JSON.stringify({ of: b.of })}\n`}[${said.map(([i, it]) => `[${i},${it}]`).join()}]\n`);
  // Begun anew over whatever is left there; after that only a file that is as long as it was left.
  const fd = fs.openSync(tailOf(file), b.tail ? 'a' : 'w');
  try {
    if (b.tail && fs.fstatSync(fd).size !== b.tail) throw new Error('its tail was changed by another program');
    fs.writeFileSync(fd, line);
    fs.fsyncSync(fd);
  } finally {
    fs.closeSync(fd);
  }
  if (!b.tail) b.since = Date.now();
  b.last = Date.now();
  b.tail += line.length;
  for (const [i, it] of said) b.sums[i] = zlib.crc32(it);
}

/**
 * Writes the whole transcript. A tail there does not count from then on, and is `drop`ped next. Returns what a new tail
 * can go on top of, null for a short one. `was`: what is on disk so far, and the places that changed since.
 */
export function whole(file: string, list: Item[], tail: boolean, was?: { base: Base; changed: Set<number> }): Base | null {
  const sums: number[] = [];
  let all = '';
  for (const it of list) {
    const one = JSON.stringify(it);
    sums.push(zlib.crc32(one));
    all += all ? `,${one}` : one;
  }
  const text = Buffer.from(`[${all}]`);
  const long = text.length >= MIN;
  if (was) strays(file, list, sums, was.base.sums, was.changed);
  const of = long || tail ? sum(text) : '';
  // The same as the file under the tail (a change taken back): that tail would count again. It has to go, the file is right.
  if (tail && head(file) === of && onDisk(file) === of) fs.rmSync(tailOf(file), { force: true });
  else {
    if (tail) goesInto(file, of);
    writeText(file, text, { backup: false });
  }
  return long ? { of, tail: 0, since: 0, last: 0, sums } : null;
}

/** An item changed in place that store.ts was not told of. It is right on disk now; until now a kill would have lost it. */
function strays(file: string, list: Item[], sums: number[], was: number[], changed: Set<number>): void {
  const at = sums.flatMap((n, i) => (n === was[i] || changed.has(i) ? [] : [i]));
  if (!at.length && list.length >= was.length) return;
  const which = at.slice(0, 5).map((i) => `${i} (${list[i].kind})`).join(', ') || `${was.length - list.length} taken away`;
  console.warn(`thread ${path.basename(file, '.json')}: ${at.length || 'some'} items changed without a word to the store, saved only now: ${which}`);
}

/** Says in the tail which file it goes into. Best effort: without it the tail's words are kept aside at the next start. */
function goesInto(file: string, sha: string): void {
  try {
    const fd = fs.openSync(tailOf(file), 'a');
    try {
      // On a line of its own, also after one that was cut short.
      fs.writeFileSync(fd, `\n${JSON.stringify({ into: sha })}\n`);
    } finally {
      fs.closeSync(fd);
    }
  } catch {
    /* held, or the disk is full */
  }
}

const onDisk = (file: string): string => {
  try {
    return sum(fs.readFileSync(file));
  } catch {
    return '';
  }
};
const head = (file: string): string => {
  try {
    return (JSON.parse(fs.readFileSync(tailOf(file), 'utf8').split('\n', 1)[0]) as { of?: string }).of ?? 'none';
  } catch {
    return 'none';
  }
};

/** False when another program holds it. */
export function drop(file: string): boolean {
  try {
    fs.rmSync(tailOf(file), { force: true });
    return true;
  } catch {
    return false;
  }
}

const KEPT = '.tail.kept-';
/** The thread that a tail kept aside belongs to, null for any other file. */
export const keptOf = (name: string): string | null => (name.includes(KEPT) ? name.slice(0, name.indexOf(KEPT)) : null);
/** They go with their thread. */
export function dropKept(file: string): void {
  try {
    for (const f of fs.readdirSync(path.dirname(file))) if (keptOf(f) === path.basename(file, '.json')) fs.rmSync(path.join(path.dirname(file), f), { force: true });
  } catch {
    /* held: they stay */
  }
}

const heldBy = (file: string): Error => new Error(`${path.basename(file)} is held by another program and could not be read. Nothing was changed; try again.`);
const isHeld = (e: unknown): boolean => ['EBUSY', 'EPERM', 'EACCES'].includes((e as NodeJS.ErrnoException).code ?? '');

/** Words that can't be put into the transcript are never thrown away: the tail stays beside it under another name, and the log says so. */
function keep(file: string, why: string, copy = false): void {
  const t = tailOf(file);
  const to = file.replace(/\.json$/, `${KEPT}${Date.now()}`);
  try {
    whileHeld(() => (copy ? fs.copyFileSync(t, to) : fs.renameSync(t, to)));
    console.warn(`${path.basename(t)} ${why}: kept as ${path.basename(to)}`);
  } catch (e) {
    if (isHeld(e)) throw heldBy(t);
    console.warn(`${path.basename(t)} ${why}, and could not be kept: ${(e as Error).message}`);
  }
}

type Line = Array<[number, Item]> | { of?: string; into?: string } | null;
/** One line, null when it can't be read. */
function lineOf(text: string): Line {
  try {
    const x = JSON.parse(text) as Line;
    if (!Array.isArray(x)) return x && typeof x === 'object' ? x : null;
    return x.every((c) => Array.isArray(c) && Number.isInteger(c[0]) && c[0] >= 0 && typeof c[1]?.id === 'string' && typeof c[1].kind === 'string') ? x : null;
  } catch {
    return null;
  }
}

/** The transcript with its tail. A file that is held throws, as in readJson: never read as if it said less. */
export function read(file: string, onKept: () => void = () => undefined): Item[] {
  const aside = (why: string, copy = false): void => {
    keep(file, why, copy);
    onKept();
  };
  let raw = '';
  let unread = '';
  try {
    raw = whileHeld(() => fs.readFileSync(tailOf(file), 'utf8'));
  } catch (e) {
    if (isHeld(e)) throw heldBy(tailOf(file));
    if ((e as NodeJS.ErrnoException).code !== 'ENOENT') unread = (e as Error).message;
  }
  const list = readJson<Item[]>(file, [], (m) => console.warn(m));
  if (unread) aside(`could not be read (${unread})`);
  if (!raw) return list;
  let now = '';
  try {
    now = whileHeld(() => sum(fs.readFileSync(file)));
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw heldBy(file);
  }
  const texts = raw.split('\n');
  // What follows the last line end: nothing, or a line cut short. The save it belongs to was never completed.
  if (texts.pop()) console.warn(`${path.basename(tailOf(file))} ends within a line: the app stopped in the middle of a save`);
  const lines = texts.filter(Boolean).map(lineOf);
  // In there already: the app stopped between writing the whole and removing the tail.
  if (lines.some((l) => l && 'into' in l && l.into === now)) return list;
  // A line that failed (a full disk) is followed by no other, only by what it was to go into.
  const broken = (n: number): boolean => !lines[n] && (!lines[n + 1] || lines.slice(n + 1).some(Array.isArray));
  const first = lines[0];
  if (!first || !('of' in first) || first.of !== now) {
    if (lines.some((l, n) => broken(n) || (Array.isArray(l) && l.some(([i, it]) => !isDeepStrictEqual(list[i], it))))) aside(`belongs to another ${path.basename(file)} than the one there`);
    return list;
  }
  for (const [n, line] of lines.entries()) {
    if (line && !Array.isArray(line)) continue;
    // All of a line or none of it. Places follow on each other, so one past the end is not ours.
    let end = list.length;
    if (line?.every(([i]) => i < end || i === end++)) for (const [i, it] of line) list[i] = it;
    else {
      if (line || broken(n)) aside(`can't be read from line ${n + 1} on`, true);
      break;
    }
  }
  return list;
}
