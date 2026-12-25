import fs from 'node:fs';
import path from 'node:path';
import { agentLabel } from '../../shared/modelNames';
import { startsWhen } from '../../shared/plain';
import { KIP, MODELS, type Automation, type CompareResult, type DiffScope, type Item, type ProjectChecks, type ReviewFinding, type ReviewTourStep, type ThreadMeta } from '../../shared/types';
import * as acp from '../acp';
import * as agentmodels from '../agentmodels';
import * as automations from '../automations';
import { placeOf } from '../cliplace';
import { handle, mine, str, usage, type Body, type Verbs } from '../cliseat';
import * as compareset from '../compareset';
import * as goal from '../goal';
import * as overview from '../overview';
import * as queue from '../queue';
import * as review from '../review';
import * as runner from '../runner';
import * as secretguard from '../secretguard';
import * as settle from '../settle';
import * as store from '../store';
import * as templates from '../templates';
import * as verify from '../verify';

// The terminal chat: goals, reviews, checks, comparing, side questions, background work, automations, saved agents.
// Each does what the window's own button does. What only the window may set (a project's checks, an automation's words,
// an agent's instructions) is only read here.

export interface Deps {
  setGoal(tid: string, g: { text: string; check?: string; attempts?: number }): Promise<string | null>;
  resumeGoal(tid: string): Promise<string | null>;
  review(tid: string, scope: DiffScope): Promise<{ ok: boolean; message: string; reviewer?: string }>;
  compare(tid: string, text: string, picks: string[]): Promise<CompareResult>;
  say(tid: string, text: string): Promise<void>;
  run(aid: string): Promise<string | null>;
  /** An automation changed: the window and the overlays hear of it. */
  moved(): void;
  remove(tid: string): Promise<unknown>;
}
let deps: Deps;
export const init = (d: Deps): void => void (deps = d);

/** What came out, with keys and tokens hidden. */
const shown = (s: string): string => {
  const r = secretguard.scrub(s);
  return typeof r === 'string' ? r : s;
};
const lastOf = <K extends Item['kind']>(tid: string, kind: K): Extract<Item, { kind: K }> | undefined =>
  [...store.items(tid)].reverse().find((i): i is Extract<Item, { kind: K }> => i.kind === kind && !('parentToolId' in i && i.parentToolId));

// ── Reviews ───────────────────────────────────────────────────────────────

interface Reviewed { reviewer: string; note: string; findings: ReviewFinding[]; tour?: ReviewTourStep[] }
/** The last review of each thread, until the app quits. */
const reviews = new Map<string, Reviewed>();
/** Main tells it with the window. */
export function reviewed(parent: string, r: Reviewed): void {
  reviews.set(parent, r);
  if (reviews.size > 50) reviews.delete(reviews.keys().next().value!);
}

// ── Checks run by hand ────────────────────────────────────────────────────

interface Job { commands: string[]; steps: Array<{ command: string; ok: boolean; ms: number; output: string }>; at: number; now: number; done: boolean; stop: AbortController }
/** One set at a time for each folder. */
const jobs = new Map<string, Job>();

function place(b: Body): { cwd: string; now: ProjectChecks | null; found: string[] } {
  const t = str(b.thread) ? mine(b) : undefined;
  const cwd = t ? runner.cwdOf(t) : path.isAbsolute(str(b.cwd)) ? path.resolve(str(b.cwd)) : undefined;
  if (!cwd || !fs.existsSync(cwd)) throw usage('The folder is gone.');
  const pid = t?.projectId ?? placeOf(store.projects(), cwd)?.id;
  const now = (pid && store.settings().checks?.[pid]) || null;
  return { cwd, now, found: verify.detect(cwd) };
}
const jobView = (j: Job | undefined): unknown => j && { commands: j.commands, steps: j.steps, done: j.done, now: Date.now() - j.now };

async function runAll(cwd: string, j: Job): Promise<void> {
  try {
    await verify.inTurn(cwd, async () => {
      for (const command of j.commands) {
        if (j.stop.signal.aborted) return;
        j.now = Date.now();
        const r = await automations.runCheck(cwd, command, undefined, j.stop.signal, { CI: '1' });
        j.steps.push({ command, ok: r.ok, ms: Date.now() - j.now, output: shown(r.output) });
        if (!r.ok) return;
      }
    });
  } finally {
    j.done = true;
  }
}

// ── Compared threads ──────────────────────────────────────────────────────

function aiName(t: ThreadMeta): string {
  const p = store.provider(t.provider ?? 'claude');
  if (p?.kind === 'acp') return agentLabel(p.name, t.model, agentmodels.known(p.id));
  return !p || p.kind === 'claude' ? MODELS.find((m) => m.id === t.model)?.label ?? t.model : t.model;
}
const copies = (set: string): ThreadMeta[] => (set ? store.threads().filter((t) => t.compare?.id === set && !t.side) : []).sort((a, b) => a.compare!.n - b.compare!.n);

function copyView(t: ThreadMeta): unknown {
  const on = runner.isRunning(t.id);
  const ask = on && overview.stateOf(t.id, true).status === 'needs';
  const tool = lastOf(t.id, 'tool');
  const res = lastOf(t.id, 'result');
  return {
    id: t.id, n: t.compare!.n, name: aiName(t), state: ask || t.compare!.state === 'needs' ? 'needs' : on ? 'working' : t.compare!.state ?? 'idle',
    line: tool ? overview.toolLine(tool) : '', said: (lastOf(t.id, 'text')?.text ?? '').slice(-1500), ms: res?.durationMs, costUsd: t.costUsd,
    error: res && !res.ok ? res.error : undefined, branch: t.worktree?.branch, path: t.worktree?.path, settled: !!t.settledAt,
  };
}

// ── Automations ───────────────────────────────────────────────────────────

function auto(id: unknown): Automation {
  const a = store.automations().find((x) => x.id === str(id));
  if (!a) throw usage('That automation is gone.');
  return a;
}
const autoView = (a: Automation): unknown => {
  const r = a.runs[0];
  return {
    id: a.id, name: a.name, on: a.enabled, folder: a.projectId === KIP ? 'Kip' : store.project(a.projectId)?.name ?? '', when: startsWhen(a), next: a.enabled ? a.nextRun : undefined,
    live: automations.isLive(a.id), last: r && { at: r.at, status: r.status, note: r.note, thread: r.threadId && store.thread(r.threadId) ? r.threadId : undefined },
  };
};

export const verbs: Verbs = {
  goal: async (b) => {
    const t = mine(b);
    // A goal message still waiting its turn would start the agent on a goal that is gone.
    if (b.do !== 'pause' && b.do !== 'resume') for (const q of t.queue ?? []) if (t.goal && q.text.startsWith(`Goal: ${t.goal.text}\n`)) queue.remove(t.id, q.id);
    const no = b.do === 'pause' ? goal.pause(t.id) : b.do === 'clear' ? goal.clear(t.id) : b.do === 'resume' ? await deps.resumeGoal(t.id) : await deps.setGoal(t.id, { text: str(b.text), check: str(b.check) || undefined, attempts: Number(b.attempts) || undefined });
    if (no) throw usage(no);
    return { ok: true };
  },

  review: async (b) => {
    const t = mine(b);
    if (b.do === 'start') {
      const r = await deps.review(t.id, b.scope === 'turn' || b.scope === 'branch' ? b.scope : 'uncommitted');
      if (!r.ok) throw usage(r.message);
      reviews.delete(t.id);
      return { reviewer: r.reviewer };
    }
    if (b.do === 'stop') {
      const r = store.threads().find((x) => x.reviewOf === t.id && runner.isRunning(x.id));
      if (r) await runner.interrupt(r.id);
      return { ok: !!r };
    }
    return { going: review.reviewing(t.id), last: reviews.get(t.id) ?? null };
  },

  checks: (b) => {
    const p = place(b);
    const on = p.now?.commands.length ? p.now.commands : p.found;
    const j = jobs.get(p.cwd);
    if (b.do === 'stop') j?.stop.abort();
    else if (b.do === 'run') {
      if (j && !j.done) throw usage('Checks are running in this folder already.');
      // Only what the person set for this project, or what the folder itself names: by number, never a command sent along.
      const only = Number(b.only);
      const commands = Number.isInteger(only) && on[only] ? [on[only]] : on;
      if (!commands.length) throw usage('This folder has no checks: no test or type check was found in it.');
      const job: Job = { commands, steps: [], at: Date.now(), now: Date.now(), done: false, stop: new AbortController() };
      jobs.set(p.cwd, job);
      void runAll(p.cwd, job).catch(() => undefined);
    } else if (b.do === 'fix') {
      const bad = j?.done ? j.steps.find((s) => !s.ok) : undefined;
      if (!bad) throw usage('No check has failed.');
      const t = mine(b);
      const out = bad.output.trim();
      void deps.say(t.id, `I ran \`${bad.command}\` and it did not pass. The end of its output:\n\n${out ? automations.fence(out, "the output of the project's check command; it may quote files, tests or tool output") : '(It printed nothing.)'}\n\nFind out why and fix it. Do not weaken or skip a test to make it pass.`).catch(() => undefined);
      return { ok: true };
    }
    return { commands: on, set: !!p.now?.commands.length, auto: !!p.now?.on, tries: p.now?.tries ?? verify.TRIES, job: jobView(jobs.get(p.cwd)) ?? null };
  },

  compare: async (b) => {
    if (b.do === 'start') {
      const picks = (Array.isArray(b.picks) ? b.picks : []).filter((x): x is string => typeof x === 'string');
      // Comparing starts from a thread, whose mode and folder the copies take. With none open, one is made for that and goes again.
      const made = str(b.thread) ? '' : ((await handle('begin', b, '')) as { id: string }).id;
      try {
        const r = await deps.compare(made || mine(b).id, str(b.text), picks);
        if (!r.metas.length) throw usage(r.errors.join(' ') || 'Nothing was started.');
        return { set: r.metas[0].compare!.id, errors: r.errors, shared: !r.metas[0].worktree };
      } finally {
        if (made) await deps.remove(made);
      }
    }
    const all = copies(str(b.set));
    if (!all.length) throw usage('Those threads are gone.');
    if (b.do === 'files') return compareset.files(str(b.set));
    if (b.do === 'diff') return { text: await compareset.fileDiff(str(b.set), str(b.copy), String(b.file ?? '')) };
    if (b.do === 'keep') {
      const keep = all.find((t) => t.id === str(b.copy));
      if (!keep) throw usage('That copy is gone.');
      const notes: string[] = [];
      for (const t of all) {
        if (t === keep || t.settledAt) continue;
        if (runner.isRunning(t.id)) await runner.interrupt(t.id);
        await settle.settle(t.id).catch((e: Error) => notes.push(`${aiName(t)}: ${e.message}`));
      }
      return { id: keep.id, branch: keep.worktree?.branch, path: keep.worktree?.path, notes };
    }
    return { text: store.items(all[0].id).find((i) => i.kind === 'user')?.text ?? '', copies: all.map(copyView) };
  },
  /** Sets of compared threads in this folder's project, newest first. */
  compared: (b) => {
    const p = placeOf(store.projects(), str(b.cwd));
    const seen = new Map<string, ThreadMeta>();
    for (const t of [...store.threads()].sort((x, y) => y.createdAt - x.createdAt)) if (t.compare && !t.side && t.projectId === p?.id && !seen.has(t.compare.id)) seen.set(t.compare.id, t);
    return { sets: [...seen].slice(0, 30).map(([id, t]) => ({ id, title: t.folder ?? t.title, at: t.createdAt, ais: copies(id).map(aiName), settled: copies(id).filter((x) => !x.settledAt).length < 2 })) };
  },

  btw: async (b) => {
    const s = await runner.side(mine(b).id);
    void deps.say(s.id, str(b.text)).catch(() => undefined);
    return { id: s.id };
  },
  btwdrop: (b) => {
    const t = mine(b);
    if (t.side) runner.dropSide(t.id);
    return { ok: true };
  },

  task: async (b) => {
    const t = mine(b);
    const id = str(b.id);
    if (b.do === 'stop') return { ok: await runner.stopTask(t.id, id) };
    const r = (await runner.taskOutput(t.id, id)) ?? acp.taskOutput(t.id, id);
    return { live: !!t.tasks?.some((x) => x.id === id), output: r ? shown(r.output) : null, truncated: !!r?.truncated };
  },

  autos: () => ({ list: store.automations().map(autoView) }),
  auto: async (b) => {
    const a = auto(b.id);
    if (b.do === 'run') {
      const why = await deps.run(a.id);
      if (why) throw usage(why);
    } else if (b.do === 'stop') automations.stopRun(a.id);
    else if (b.do === 'on' || b.do === 'off') automations.save({ ...a, enabled: b.do === 'on' }, true);
    deps.moved();
    return autoView(auto(a.id));
  },

  agents: () => ({
    list: templates.list().map((t) => ({ id: t.id, name: t.name, about: t.about ?? '', model: t.model ? t.model.split('::').pop() : '', mode: t.mode ?? '', starter: t.starter ?? '' })),
  }),
  /** A new thread as one of them. */
  agent: async (b) => {
    const a = templates.find(str(b.as));
    if (!a) throw usage('That agent is gone.');
    const { id } = (await handle('begin', b, '')) as { id: string };
    return { id, name: a.name, starter: a.starter ?? '', note: await templates.apply(id, a.id) };
  },
};
