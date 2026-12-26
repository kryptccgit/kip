import fs from 'node:fs';
import { waits } from '../shared/turnend';
import { KIP, type ThreadMeta } from '../shared/types';
import * as bus from './bus';
import * as git from './git';
import * as runner from './runner';
import * as store from './store';

// Archiving a thread (called settling in the code, and in the window until 2026-12-26): done with it. It leaves the sidebar's main list and its
// worktree is removed a few seconds later (only when nothing in it is
// uncommitted and nothing git ignores in it is the only copy; the branch
// stays if it has commits nothing else has), so an
// undo in between costs nothing. A new message brings it back, and its
// worktree with it, from the branch. Threads nobody touched for a while
// settle on their own, and a merged pull request settles its thread.

const GRACE_MS = 6000;
const timers = new Map<string, ReturnType<typeof setTimeout>>();

export interface Deps {
  isRunning(tid: string): boolean;
  /** Close the thread's terminal before its folder goes. */
  killTerminal(cwd: string): void;
  /** Close the thread's idle agent session: its process sits in the folder, and Windows won't delete a folder a process sits in. */
  release(tid: string): void;
  log(level: 'info' | 'warn' | 'error', msg: string): void;
  /** Anything still waits on the person in this thread. */
  waiting(tid: string): boolean;
  /** A worktree came back: copy its files and run its setup again, as for a new one. */
  restored(tid: string): Promise<void>;
  /** The project's teardown command, run in a worktree about to be removed (only one the person allowed). */
  teardown?(t: ThreadMeta): Promise<void>;
  /** The recycle bin, for a worktree's build output. */
  trash(abs: string): Promise<void>;
}

let deps: Deps;
let sweep: ReturnType<typeof setInterval> | null = null;

export function init(d: Deps): void {
  deps = d;
  // A removal that was cut short when the app closed: pick it up again.
  for (const t of store.threads()) if (t.settledAt && t.worktree && fs.existsSync(t.worktree.path) && !timers.has(t.id)) timers.set(t.id, setTimeout(() => void removeFolder(t.id), 20_000));
  setTimeout(() => void autoSettle(), 60_000).unref?.();
  sweep = setInterval(() => void autoSettle(), 60 * 60_000);
  sweep.unref?.();
}

export function shutdown(): void {
  if (sweep) clearInterval(sweep);
  // Removals still in their undo window happen now: the person settled those threads.
  for (const [tid, t] of timers) {
    clearTimeout(t);
    void removeFolder(tid);
  }
  timers.clear();
}

function emit(m: ThreadMeta | undefined): void {
  if (m) bus.meta(m);
}

/** The branch a worktree's threads come back on: every thread in that folder, since a fork and a reviewer share it. */
function setBranch(folder: string, branch: string): void {
  for (const x of store.threads()) {
    const w = x.worktree;
    if (w?.path === folder && w.branch !== branch) emit(store.updateThread(x.id, { worktree: { ...w, branch, first: w.first ?? w.branch } }));
  }
}

/**
 * A clean worktree about to go. `why`: what keeps it all the same, in words that follow "Its worktree" ('' when it can
 * go). `branch`: what is checked out in it. `bin`: its build output, for the recycle bin.
 */
export async function leaving(folder: string, repo: string): Promise<{ why: string; branch: string; bin: string[] }> {
  const branch = await git.branchOf(folder);
  if (!branch) return { why: 'is on no branch, so its commits could be lost', branch, bin: [] };
  const { keep, bin } = await git.ignoredLeft(folder, repo);
  return { why: keep.length ? `holds files git ignores and the project does not have (${git.someOf(keep)})` : '', branch, bin };
}

async function removeFolder(tid: string): Promise<void> {
  timers.delete(tid);
  const t = store.thread(tid);
  const proj = t && store.project(t.projectId);
  if (!t?.settledAt || !t.worktree || !proj || !fs.existsSync(t.worktree.path)) return;
  const here = t.worktree.path;
  if (deps.isRunning(tid) || !(await git.isClean(here)) || (await leaving(here, proj.path)).why) return;
  // A fork or a reviewer works in the same folder: it goes only when every thread in it is settled.
  const inUse = (): boolean => store.threads().some((x) => x.id !== tid && !x.settledAt && x.worktree?.path === here);
  if (inUse()) return;
  for (const x of store.threads()) if (x.worktree?.path === here && !deps.isRunning(x.id)) deps.release(x.id);
  // A process that was just closed holds its folder a moment longer.
  await new Promise((r) => setTimeout(r, 1500));
  // Unsettled, or a message sent, in that moment: leave it.
  if (!store.thread(tid)?.settledAt || deps.isRunning(tid) || inUse() || !fs.existsSync(here)) return;
  deps.killTerminal(t.worktree.path);
  await deps.teardown?.(t);
  // Asked again: the teardown may have written files (a dump of its database).
  const { why, branch, bin } = await leaving(here, proj.path);
  if (why) return deps.log('info', `settle: kept ${here}: it ${why}`);
  // The teardown can take minutes: Undo, a new message or another thread in the folder since then keeps it.
  if (!store.thread(tid)?.settledAt || deps.isRunning(tid) || inUse() || !fs.existsSync(here)) return;
  if (!(await git.binBuilt(here, bin, deps.trash))) return deps.log('warn', `settle: kept ${here}: its build output would not go to the recycle bin`);
  // Another branch may have been checked out in it since it was made: that is where the work is.
  setBranch(here, branch);
  // Settling keeps the branch (a pushed one counts as merged, and -d would take it): unsettle rebuilds the folder from it.
  const r = await git.removeWorktree(proj.path, t.worktree.path);
  if (!r.ok) deps.log('warn', `settle: kept ${t.worktree.path}: ${r.message}`);
}

/** Settle a thread. Says what happens to its folder. */
export async function settle(tid: string): Promise<string> {
  const t = store.thread(tid);
  if (!t) throw new Error('Thread not found.');
  if (t.projectId === KIP || t.side) throw new Error('Kip and side chats are not archived.');
  if (deps.isRunning(tid)) throw new Error('Stop the agent first.');
  // It would carry on by itself at its limit's reset, with its folder gone. Whoever waits on it hears that it does not.
  runner.cancelWait(tid, true, true);
  // Queued messages are the person's own words: they stay, paused, for Resume once the thread is back.
  emit(store.updateThread(tid, { settledAt: Date.now(), ...(t.queue?.length ? { queuePaused: true } : {}), pr: t.pr ? { ...t.pr, watch: false } : undefined }));
  if (!t.worktree || !fs.existsSync(t.worktree.path)) return 'Archived.';
  if (!(await git.isClean(t.worktree.path))) return `Archived. Its worktree has uncommitted changes, so it stays: ${t.worktree.path}`;
  const here = t.worktree.path;
  const proj = store.project(t.projectId);
  const why = proj ? (await leaving(here, proj.path)).why : '';
  if (why) return `Archived. Its worktree ${why}, so it stays: ${here}`;
  const others = store.threads().filter((x) => x.id !== tid && !x.settledAt && x.worktree?.path === here).length;
  if (others) return `Archived. Its worktree stays while ${others === 1 ? 'another thread works' : `${others} other threads work`} in it.`;
  const old = timers.get(tid);
  if (old) clearTimeout(old);
  timers.set(tid, setTimeout(() => void removeFolder(tid), GRACE_MS));
  return 'Archived. Its worktree goes in a few seconds; the branch stays.';
}

/** Bring a settled thread back, and its worktree if it was removed. */
export async function unsettle(tid: string): Promise<string> {
  const t = store.thread(tid);
  if (!t?.settledAt) return '';
  const pending = timers.get(tid);
  if (pending) {
    clearTimeout(pending);
    timers.delete(tid);
  }
  emit(store.updateThread(tid, { settledAt: undefined }));
  const proj = store.project(t.projectId);
  if (t.worktree && proj && !fs.existsSync(t.worktree.path)) {
    const r = await git.restoreWorktree(proj.path, t.worktree.path, t.worktree.branch, t.worktree.first);
    // Not the branch the work was on: said in the thread too, since a message that brings it back shows no toast.
    if (!r.ok || (r.branch && r.branch !== t.worktree.branch)) bus.notice(tid, 'warn', r.message);
    if (r.ok) {
      if (r.branch) setBranch(t.worktree.path, r.branch);
      await deps.restored(tid);
    }
    return r.message;
  }
  return 'Back.';
}

/** Settle threads nobody touched for the set number of days. One at a time with a gap: each reads and writes a file, and a hundred in a row held the app up for seconds. */
async function autoSettle(): Promise<void> {
  const days = store.settings().autoSettleDays;
  if (!days || days <= 0) return;
  const cutoff = Date.now() - days * 86_400_000;
  for (const { id } of [...store.threads()]) {
    const t = store.thread(id);
    if (!t || t.settledAt || t.pinned || t.side || t.projectId === KIP || t.updatedAt > cutoff) continue;
    if (deps.isRunning(t.id) || deps.waiting(t.id) || waits(t) || t.queue?.length || t.pr?.watch || t.goal?.status === 'on') continue;
    await settle(t.id).catch(() => undefined);
    await new Promise((r) => setTimeout(r, 50));
  }
}
