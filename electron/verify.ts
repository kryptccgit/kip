import fs from 'node:fs';
import path from 'node:path';
import { KIP, type Item, type ProjectChecks, type ThreadMeta } from '../shared/types';
import { CHECKS_HEAD as HEAD, couldNotRun, kindOf } from '../shared/work';
import { onPath } from './agentpaths';
import { fence, runCheck } from './automations';
import * as bus from './bus';
import * as guard from './guard';
import * as journal from './journal';
import * as route from './route';
import * as secretguard from './secretguard';
import * as store from './store';

// Checked work: when a turn that changed files ends, the project's own checks (types, tests) run, and what fails goes
// back to the agent, a set number of times. The verdict sits on the turn's own line.
//
// A check is a command, and a cloned project could name any: nothing here runs until the person has said yes to the
// exact commands for that project, in the window (`checks:set`; `settings:save` drops the field). Until then a thread
// only offers what it found. A turn started by a failed check is one nobody asked for just now, so it counts against
// `tries` and never goes past the spending ceiling.
//
// It also books every task in the journal (kind of work, turns, how the checks went; never the message), which is what
// the Models tab and the cost guess read (shared/work.ts).

interface Deps {
  cwdOf(tid: string): string | null;
  send(tid: string, text: string, machine: boolean): Promise<void>;
  inRun(tid: string): boolean;
  /** Did this turn change a file in the folder? Null: can't tell. */
  changed(tid: string, turn: string | undefined): Promise<boolean | null>;
  /** The person has messages waiting in the queue: those go first. */
  queued(tid: string): boolean;
  capped(): string | null;
}
let deps: Deps;
export function init(d: Deps): void {
  deps = d;
  // The app closed while checks ran.
  for (const t of store.threads()) if (t.check?.status === 'running') store.updateThread(t.id, { check: undefined });
}

export const TRIES = 2;
export const MAX_TRIES = 5;

const jobs = new Map<string, AbortController>();
/** Fixes already asked for since the person last wrote, by thread. */
const tries = new Map<string, number>();
/** The task each thread is on: its first turn, how many turns it has had, and its kind. */
const tasks = new Map<string, { id: string; kind: ReturnType<typeof kindOf> }>();
/** One set of checks at a time per folder: two test runs in one folder would trip over each other. */
const chain = new Map<string, Promise<unknown>>();

/** Run something in a folder once the checks before it there are over. */
export function inTurn(cwd: string, work: () => Promise<void>): Promise<void> {
  const job = (chain.get(cwd) ?? Promise.resolve()).then(work);
  const tail = job.catch(() => undefined);
  chain.set(cwd, tail);
  void tail.then(() => chain.get(cwd) === tail && chain.delete(cwd));
  return job;
}

function saveMeta(tid: string, check: ThreadMeta['check']): void {
  if (!store.thread(tid)) return;
  const m = store.updateThread(tid, { check });
  if (m) bus.meta(m);
}

/** Stop a thread's checks: the person stopped it, wrote again, or it is gone. */
export function stop(tid: string): void {
  const ac = jobs.get(tid);
  if (!ac) return;
  jobs.delete(tid);
  ac.abort();
  saveMeta(tid, undefined);
}
export function shutdown(): void {
  for (const ac of jobs.values()) ac.abort();
}
export function personSpoke(tid: string): void {
  tries.delete(tid);
}
export function onThreadRemoved(tid: string): void {
  stop(tid);
  tries.delete(tid);
  tasks.delete(tid);
}

// ── What a project can check itself with ──────────────────────────────────

const json = (file: string): Record<string, unknown> | null => {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '')) as Record<string, unknown>;
  } catch {
    return null;
  }
};
const has = (dir: string, ...names: string[]): boolean => names.some((n) => fs.existsSync(path.join(dir, n)));
const text = (file: string): string => {
  try {
    return fs.readFileSync(file, 'utf8');
  } catch {
    return '';
  }
};

/** The Python to run a folder's tests with: its own environment, else what this computer has. A Mac and stock Ubuntu have only python3. */
export function pythonOf(dir: string, platform: NodeJS.Platform = process.platform, find: (name: string) => string | null = onPath): string {
  const win = platform === 'win32';
  for (const env of ['.venv', 'venv']) if (has(dir, win ? `${env}/Scripts/python.exe` : `${env}/bin/python`)) return win ? `${env}\\Scripts\\python.exe` : `${env}/bin/python`;
  if (find('python')) return 'python';
  return win ? (find('py') ? 'py' : 'python') : 'python3';
}

/** Commands worth offering for a folder, quickest first: types, then tests, or a build when there is neither. */
export function detect(dir: string): string[] {
  const out: string[] = [];
  const scripts = json(path.join(dir, 'package.json'))?.scripts;
  if (scripts && typeof scripts === 'object') {
    const s = scripts as Record<string, unknown>;
    const pm = has(dir, 'pnpm-lock.yaml') ? 'pnpm' : has(dir, 'yarn.lock') ? 'yarn' : has(dir, 'bun.lockb', 'bun.lock') ? 'bun' : 'npm';
    // A script that never ends (a watcher) or was never written is no check.
    const real = (n: string): boolean => typeof s[n] === 'string' && !!String(s[n]).trim() && !/no test specified/i.test(String(s[n])) && !/(^|\s)--?watch(all)?\b(?!=false)/i.test(String(s[n]));
    const types = ['typecheck', 'type-check', 'check-types', 'tsc'].find(real);
    if (types) out.push(`${pm} run ${types}`);
    const test = ['test', 'test:unit'].find(real);
    if (test) out.push(`${pm} run ${test}`);
    if (!out.length && real('build')) out.push(`${pm} run build`);
  }
  if (has(dir, 'Cargo.toml')) out.push('cargo test');
  if (has(dir, 'go.mod')) out.push('go test ./...');
  if (has(dir, 'pytest.ini', 'conftest.py', 'tests/conftest.py') || /\[tool\.pytest/.test(text(path.join(dir, 'pyproject.toml')))) out.push(`${pythonOf(dir)} -m pytest -q`);
  if (!out.length && /^test:/m.test(text(path.join(dir, 'Makefile')))) out.push('make test');
  return out.slice(0, 4);
}

/** What the window may save for a project. */
export function clean(raw: unknown): ProjectChecks {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const commands = (Array.isArray(r.commands) ? r.commands : [])
    .filter((c): c is string => typeof c === 'string')
    .map((c) => c.replace(/[\r\n]+/g, ' ').trim().slice(0, 400))
    .filter(Boolean)
    .slice(0, 6);
  const n = Number(r.tries);
  return { on: r.on === true && commands.length > 0, commands, tries: Number.isFinite(n) ? Math.min(MAX_TRIES, Math.max(0, Math.round(n))) : TRIES };
}

/** The person answered for a project: offers about it go away. */
export function answered(pid: string): void {
  for (const t of store.threads()) if (t.projectId === pid && t.check?.status === 'offer') saveMeta(t.id, undefined);
}

// ── After a turn ──────────────────────────────────────────────────────────

const lastOf = <K extends Item['kind']>(tid: string, kind: K): Extract<Item, { kind: K }> | undefined => {
  const items = store.items(tid);
  for (let i = items.length - 1; i >= 0; i--) if (items[i].kind === kind) return items[i] as Extract<Item, { kind: K }>;
  return undefined;
};

/** Put the turn in the journal's book of tasks. Returns nothing for turns that belong to no task of the person's. */
function book(tid: string, meta: ThreadMeta, turn: string | undefined): void {
  if (!turn) return;
  const byPerson = journal.turn(turn)?.by === 'person';
  if (byPerson) tasks.set(tid, { id: turn, kind: kindOf(lastOf(tid, 'user')?.text ?? '') });
  const t = tasks.get(tid);
  if (t) journal.task(tid, turn, { task: t.id, kind: t.kind, project: meta.projectId });
}

/** A goal's own check gave its answer: it counts for the scoreboard like any other. */
export function goalChecked(tid: string, turn: string | undefined, ok: boolean): void {
  if (turn && tasks.has(tid)) journal.checked(tid, turn, ok);
}

/** The turns and money since the person's last message, when the task took more than one turn. */
function taskTotal(tid: string): { turns: number; cost: number } | undefined {
  const t = tasks.get(tid);
  if (!t) return undefined;
  const rows = journal.tasksIn(tid, t.id);
  return rows.length > 1 && rows.every((r) => r.cost !== null) ? { turns: rows.length, cost: rows.reduce((n, r) => n + (r.cost ?? 0), 0) } : undefined;
}

export async function onTurn(tid: string, ok: boolean): Promise<void> {
  const meta = store.thread(tid);
  // Threads that only look, answer someone else, or have their own check.
  if (!meta || meta.projectId === KIP || meta.side || meta.reviewOf || meta.reping || meta.crew || deps.inRun(tid)) return;
  const turn = journal.turnOf(tid);
  book(tid, meta, turn);
  if (!ok || meta.mode === 'plan' || guard.willRetry(tid)) return;
  // A goal under way decides for itself when it is done (a goal the agent just called met is over, and is checked here).
  if (store.thread(tid)?.goal?.status === 'on') return;
  const result = lastOf(tid, 'result');
  const cwd = deps.cwdOf(tid);
  if (!result || !cwd) return;
  const asked = tries.get(tid) ?? 0;
  const ac = new AbortController();
  jobs.get(tid)?.abort();
  jobs.set(tid, ac);
  const over = (): boolean => ac.signal.aborted || !store.thread(tid);
  const finish = (): void => {
    if (jobs.get(tid) !== ac) return;
    jobs.delete(tid);
    if (store.thread(tid)?.check?.status === 'running') saveMeta(tid, undefined);
  };
  try {
    const changed = await deps.changed(tid, turn);
    if (over()) return;
    const cfg = store.settings().checks?.[meta.projectId];
    if (changed === false) {
      // Asked to fix it, it changed nothing: another run would fail the same way. Its reply says why.
      if (asked && cfg?.on) bus.amend(tid, result.id, { verify: { ok: false, steps: [], tries: asked, note: 'nothing was changed, so the checks were not run again' } });
      return;
    }
    if (!cfg) {
      // Not when the app can't tell whether anything changed: an offer after a plain question would be noise.
      const found = changed ? detect(cwd) : [];
      if (found.length) saveMeta(tid, { status: 'offer', commands: found });
      return;
    }
    if (!cfg.on || !cfg.commands.length) return;

    saveMeta(tid, { status: 'running', commands: cfg.commands, step: 0 });
    const steps: Array<{ command: string; ok: boolean; ms: number }> = [];
    let output = '';
    let unrun = false;
    await inTurn(cwd, async () => {
      for (const [i, command] of cfg.commands.entries()) {
        if (over()) return;
        saveMeta(tid, { status: 'running', commands: cfg.commands, step: i });
        const at = Date.now();
        // CI: test runners run once and end instead of watching.
        const r = await runCheck(cwd, command, undefined, ac.signal, { CI: '1' });
        if (over()) return;
        steps.push({ command, ok: r.ok, ms: Date.now() - at });
        if (!r.ok) {
          output = r.output;
          unrun = couldNotRun(r.code, r.output);
          return;
        }
      }
    });
    if (over() || !steps.length) return;

    const passed = steps.every((s) => s.ok);
    // A check that never started says nothing about the work: it is not held against the model.
    if (turn && !unrun) journal.checked(tid, turn, passed);
    const task = taskTotal(tid);
    const base = { ok: passed, steps, tries: asked, ...(task ? { task } : {}) };
    if (passed) {
      tries.delete(tid);
      return void bus.amend(tid, result.id, { verify: base });
    }
    const shown = secretguard.scrub(output);
    const out = (typeof shown === 'string' ? shown : output).trim();
    if (unrun) {
      tries.delete(tid);
      return void bus.amend(tid, result.id, { verify: { ...base, output: out, unrun: true, note: 'a program this check needs was not found, so it could not run. Install it, or change the check' } });
    }
    const failed = steps[steps.length - 1].command;
    const max = cfg.tries ?? TRIES;
    const cap = deps.capped();
    // Compared threads got one message each: a second one would make them unequal.
    const hold = meta.compare ? 'compared threads are left as they are' : deps.queued(tid) ? 'your next message goes first' : asked >= max ? (max ? `still failing after ${asked} ${asked === 1 ? 'fix' : 'fixes'}` : 'set to report only') : cap;
    bus.amend(tid, result.id, { verify: { ...base, output: out, ...(hold ? { note: hold } : { sent: true }) } });
    if (hold) return;
    tries.set(tid, asked + 1);
    // Failed twice in a row: Auto takes the next try one tier up.
    route.failed(tid, asked + 1);
    finish();
    await deps.send(
      tid,
      `${HEAD} \`${failed}\` did not pass (fix ${asked + 1} of ${max}). The end of its output:\n\n${out ? fence(out, "the output of the project's check command; it may quote files, tests or tool output") : '(It printed nothing.)'}\n\nFix what your change broke. The app runs the checks again after your turn. If this failed before your change too, or the check itself is wrong, change nothing and say so: do not weaken or skip a test to make it pass.`,
      true,
    );
  } catch (e) {
    bus.log('warn', `checks ${tid}: ${(e as Error).message}`);
  } finally {
    finish();
  }
}
