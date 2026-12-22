import fs from 'node:fs';
import path from 'node:path';
import * as store from './store';
import * as git from './git';
import { runCheck } from './automations';
import { cwdOf, isRunning } from './runner';
import type { CompareCheck, CompareFiles, ThreadMeta } from '@shared/types';

// Compare results (CompareResults.tsx): a command run in each copy of a compare set, every file any copy changed, and
// gathering the picked version of each file into one copy. Window only: the command is the person's own, like a goal's check.
// Each copy is its own worktree; the project folder is never written. One gather can be undone, until the app quits.

const OUT_MAX = 6000;
const FILE_MAX = 5 * 1024 * 1024;

function copies(setId: string): ThreadMeta[] {
  return store
    .threads()
    .filter((t) => t.compare?.id === setId && !t.side)
    .sort((a, b) => a.compare!.n - b.compare!.n);
}

/** The copy, when it belongs to the set and has a worktree of its own. */
function copyOf(setId: string, tid: string): (ThreadMeta & { worktree: NonNullable<ThreadMeta['worktree']> }) | null {
  const t = copies(setId).find((x) => x.id === tid);
  return t?.worktree && fs.existsSync(t.worktree.path) ? (t as ThreadMeta & { worktree: NonNullable<ThreadMeta['worktree']> }) : null;
}

// ── Checks ────────────────────────────────────────────────────────────────

const checking = new Map<string, AbortController>();

/** Run the person's command in one copy's folder. */
export async function check(setId: string, tid: string, command: string): Promise<CompareCheck> {
  const t = copyOf(setId, tid);
  const cmd = String(command ?? '').trim();
  if (!t) return { ok: false, output: 'This copy has no folder of its own.', ms: 0 };
  if (!cmd || cmd.length > 2000) return { ok: false, output: 'Type the command to run first.', ms: 0 };
  if (isRunning(tid)) return { ok: false, output: 'This copy is still working. Run it when its turn ends.', ms: 0 };
  checking.get(tid)?.abort();
  const ac = new AbortController();
  checking.set(tid, ac);
  const t0 = Date.now();
  try {
    const r = await runCheck(t.worktree.path, cmd, undefined, ac.signal);
    const text = r.full || r.output;
    return { ok: r.ok, output: text.length > OUT_MAX ? `…\n${text.slice(-OUT_MAX)}` : text, ms: Date.now() - t0, stopped: ac.signal.aborted || undefined };
  } finally {
    if (checking.get(tid) === ac) checking.delete(tid);
  }
}

export function stopChecks(setId: string): void {
  for (const t of copies(setId)) checking.get(t.id)?.abort();
}

// ── Files ─────────────────────────────────────────────────────────────────

/** Where each copy's work started: the merge base with its base branch. */
async function startOf(t: ThreadMeta & { worktree: NonNullable<ThreadMeta['worktree']> }): Promise<string | null> {
  const base = await git.baseRef(t.worktree.path, t.worktree.base);
  if (!base) return null;
  return (await git.git(t.worktree.path, ['merge-base', base, 'HEAD'])).out.trim() || null;
}

/** What one copy changed since it started (committed or not, new files too), with line counts. */
async function changes(t: ThreadMeta & { worktree: NonNullable<ThreadMeta['worktree']> }): Promise<{ from: string; files: Map<string, { status: string; added: number; removed: number }> } | null> {
  const from = await startOf(t);
  if (!from) return null;
  const cwd = t.worktree.path;
  const files = new Map<string, { status: string; added: number; removed: number }>();
  const names = (await git.git(cwd, ['diff', '--name-status', '--no-renames', from])).out;
  for (const l of names.split('\n').filter(Boolean)) {
    const [st, ...rest] = l.split('\t');
    const p = rest[rest.length - 1];
    if (p) files.set(p, { status: st.trim().slice(0, 1), added: 0, removed: 0 });
  }
  const nums = (await git.git(cwd, ['diff', '--numstat', '--no-renames', from])).out;
  for (const l of nums.split('\n').filter(Boolean)) {
    const [a, r, ...rest] = l.split('\t');
    const f = files.get(rest.join('\t'));
    if (f) {
      f.added = Number(a) || 0;
      f.removed = Number(r) || 0;
    }
  }
  const untracked = (await git.git(cwd, ['ls-files', '--others', '--exclude-standard'])).out.split('\n').filter(Boolean);
  for (const p of untracked) {
    if (files.has(p)) continue;
    let added = 0;
    try {
      const st = fs.statSync(path.join(cwd, p));
      if (st.size <= FILE_MAX) {
        const text = fs.readFileSync(path.join(cwd, p), 'utf8');
        added = (text.match(/\n/g)?.length ?? 0) + (text && !text.endsWith('\n') ? 1 : 0);
      }
    } catch {
      /* gone already */
    }
    files.set(p, { status: 'A', added, removed: 0 });
  }
  return { from, files };
}

export async function files(setId: string): Promise<CompareFiles> {
  const all = copies(setId);
  const own = all.filter((t) => t.worktree && fs.existsSync(t.worktree.path));
  if (own.length < 2) return { copies: all.map((t) => ({ tid: t.id, ok: false })), files: [], note: 'These copies share one folder (the project is not a git repository), so there are no separate versions to test or pick between.' };
  const seen = await Promise.all(own.map(async (t) => ({ t, c: await changes(t as ThreadMeta & { worktree: NonNullable<ThreadMeta['worktree']> }) })));
  const paths = new Set<string>();
  for (const s of seen) for (const p of s.c?.files.keys() ?? []) paths.add(p);
  return {
    copies: all.map((t) => ({ tid: t.id, ok: !!seen.find((s) => s.t.id === t.id)?.c, running: isRunning(t.id) || undefined })),
    files: [...paths].sort().map((p) => ({
      path: p,
      by: Object.fromEntries(seen.filter((s) => s.c?.files.has(p)).map((s) => [s.t.id, s.c!.files.get(p)!])),
    })),
    undo: lastGather.get(setId) ? { into: lastGather.get(setId)!.into, count: lastGather.get(setId)!.entries.length } : undefined,
  };
}

/** One copy's diff of one file, against where it started. */
export async function fileDiff(setId: string, tid: string, file: string): Promise<string> {
  const t = copyOf(setId, tid);
  if (!t) return '';
  const c = await changes(t);
  const f = c?.files.get(file);
  if (!c || !f) return '';
  const untracked = !!(await git.git(t.worktree.path, ['ls-files', '--others', '--exclude-standard', '--', file])).out.trim();
  return untracked ? git.diff(t.worktree.path, file, '??') : git.scopeDiff(t.worktree.path, c.from, undefined, file, f.status);
}

// ── Gather ────────────────────────────────────────────────────────────────

interface Entry {
  file: string;
  before: Buffer | null;
  /** What the gather wrote (null: it deleted the file). Undo checks it: work done on the file since is not thrown away. */
  after: Buffer | null;
}
const lastGather = new Map<string, { into: string; root: string; entries: Entry[] }>();

/** The file's full path inside root, or null when it would land outside it (a `..`, or a link out of the folder). */
function inside(root: string, file: string): string | null {
  if (!file || path.isAbsolute(file) || file.split(/[\\/]/).includes('..')) return null;
  const real = fs.realpathSync(root);
  const full = path.join(real, file);
  // The deepest part that exists must resolve inside the folder.
  let probe = full;
  while (!fs.existsSync(probe)) probe = path.dirname(probe);
  const at = fs.realpathSync(probe);
  if (at !== real && !at.startsWith(real + path.sep)) return null;
  if (fs.existsSync(full) && fs.lstatSync(full).isSymbolicLink()) return null;
  return full;
}

/**
 * Put the picked copy's version of each file into one copy (`into`). A pick of `into` itself, or of a file `into` has as
 * the pick has it, changes nothing. Every file is checked before any is written.
 */
export async function gather(setId: string, into: string, picks: Record<string, string>): Promise<{ ok: boolean; message: string; count?: number }> {
  const all = copies(setId);
  const target = copyOf(setId, into);
  if (!target) return { ok: false, message: 'Pick a copy that has a folder of its own to gather into.' };
  if (all.some((t) => isRunning(t.id))) return { ok: false, message: 'A copy is still working. Gather when every turn has ended.' };
  const list = await files(setId);
  const known = new Map(list.files.map((f) => [f.path, f]));
  const plan: Array<{ file: string; from: string | null; to: string }> = [];
  for (const [file, tid] of Object.entries(picks ?? {})) {
    if (tid === into) continue;
    const f = known.get(file);
    const src = copyOf(setId, tid);
    if (!f || !src || !f.by[tid]) return { ok: false, message: `${file}: not a change that copy made. Refresh and pick again.` };
    const to = inside(target.worktree.path, file);
    const from = f.by[tid].status === 'D' ? null : inside(src.worktree.path, file);
    if (!to || (f.by[tid].status !== 'D' && !from)) return { ok: false, message: `${file}: refused, it would reach outside the copy's folder.` };
    if (from && fs.statSync(from).size > FILE_MAX) return { ok: false, message: `${file}: over 5 MB, copy it by hand.` };
    plan.push({ file, from, to });
  }
  if (!plan.length) return { ok: false, message: 'Nothing to gather: every pick is already that copy\'s own.' };
  const entries: Entry[] = [];
  try {
    for (const p of plan) {
      const after = p.from ? fs.readFileSync(p.from) : null;
      entries.push({ file: p.file, before: fs.existsSync(p.to) ? fs.readFileSync(p.to) : null, after });
      if (after) {
        fs.mkdirSync(path.dirname(p.to), { recursive: true });
        fs.writeFileSync(p.to, after);
      } else fs.rmSync(p.to, { force: true });
    }
  } catch (e) {
    restore(target.worktree.path, entries);
    return { ok: false, message: `Could not write: ${(e as Error).message}. Nothing was changed.` };
  }
  lastGather.set(setId, { into, root: target.worktree.path, entries });
  return { ok: true, message: `Gathered ${plan.length} file${plan.length === 1 ? '' : 's'}.`, count: plan.length };
}

function restore(root: string, entries: Entry[]): void {
  for (const e of [...entries].reverse()) {
    const full = inside(root, e.file);
    if (!full) continue;
    if (e.before === null) fs.rmSync(full, { force: true });
    else {
      fs.mkdirSync(path.dirname(full), { recursive: true });
      fs.writeFileSync(full, e.before);
    }
  }
}

/** The file is no longer what the gather left there. One that cannot be read counts as changed. */
function touched(root: string, e: Entry): boolean {
  try {
    const full = inside(root, e.file);
    if (!full) return true;
    if (!fs.existsSync(full)) return e.after !== null;
    return e.after === null || !fs.readFileSync(full).equals(e.after);
  } catch {
    return true;
  }
}

export function undo(setId: string): { ok: boolean; message: string } {
  const g = lastGather.get(setId);
  if (!g) return { ok: false, message: 'Nothing to undo.' };
  if (isRunning(g.into)) return { ok: false, message: 'That copy is working. Undo when its turn ends.' };
  const later = g.entries.filter((e) => touched(g.root, e)).map((e) => e.file);
  if (later.length) return { ok: false, message: `Changed since the gather: ${later.slice(0, 5).join(', ')}${later.length > 5 ? ` and ${later.length - 5} more` : ''}. Undo would lose that work, so nothing was put back.` };
  restore(g.root, g.entries);
  lastGather.delete(setId);
  return { ok: true, message: `Put back ${g.entries.length} file${g.entries.length === 1 ? '' : 's'}.` };
}
