import { createHash } from 'node:crypto';
import { app } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import { PRESET_TOKENS, TOKEN_PRESETS, tokenPresetOf, type TokenPresetId } from '../shared/tokenPresets';
import { PASSES, call, did, inDollars, judge, oneLower, passed, perPass, propose, rerun, tuneKey, tunedOf, withPicks, type Judged } from '../shared/tune';
import { DEFAULT_ROUTING, claudeLabel, firstModel, type AutoSuggest, MODELS, TIERS, type Decision, type Effort, type FindBefore, type FindEstimate, type FindModel, type FindResult, type ScanArm, type ScanBefore, type ScanCost, type ScanEstimate, type ScanResult, type ScanRun, type ScanSize, type ScanState, type ScanTarget, type Settings, type ThreadMeta, type Tier, type TunedSet } from '../shared/types';
import { outage } from '../shared/outage';
import * as agentmodels from './agentmodels';
import * as free from './free';
import * as prices from './prices';
import * as route from './route';
import * as safefile from './safefile';
import { EASY, HARDER, TASKS_REV, WARM, lay, sizeOf, type Task } from './scantasks';
import * as store from './store';
import * as usage from './usage';

// The usage scan: the person's own AI does a few small tasks (scantasks.ts), each run is checked by the app, and what
// the runs say is decided in shared/tune.ts. Two things use it:
//   tune  one or more models, each under a few usage sets (a Token use preset, or that at a lower effort; for an
//         agent, which presets do not shape, Auto model off or on). The cheapest set that passed everything is kept for that model (`Settings.tuned`), and new
//         conversations on it carry it. The app-wide preset is not touched.
//   find  several models on the same tasks. The cheapest that pass are offered for Auto's tiers.
// It is the only way to know what a preset or a model is worth on an AI the app has never heard of.
//
// It spends the person's tokens, so: it starts only from its buttons in the window, it says beforehand about how
// much, it runs one short thread at a time, and it stops by itself at the spending ceiling, at twice its estimate,
// and when a run takes too long. Each run is a thread of its own in a folder of the app's, listed nowhere and
// deleted afterwards. A run carries its preset on its own meta (`store.settingsFor`), so the settings and every
// other thread stay as they are until a result is applied.

export interface Deps {
  send(tid: string, text: string): Promise<void>;
  stop(tid: string): Promise<void>;
  /** End the thread's session and forget the thread. */
  remove(tid: string): Promise<void>;
  decide(tid: string, itemId: string, d: Decision): void;
  /** The window's own save, with everything a settings change sets off. */
  save(patch: Partial<Settings>): void;
  capWhy(): string | null;
  /** Signed in with a subscription, not a key: dollars are list prices, not a bill. */
  onPlan(pid: string): boolean;
  changed(): void;
  log(level: 'info' | 'warn', msg: string): void;
}
let deps: Deps;

const RUN_MS = 6 * 60_000;
const LATE = 'it took too long';
const OUT = 500;
/** What comes before the task in a thread's first message (reminders, instruction files): a guess for the estimate, about what a fresh profile carried. */
const HEAD = 3000;
/** A result older than this says little about what a model or its server does now. */
const OLD_MS = 90 * 86_400_000;
/** What a result was measured with: a preset or a task that changes makes the results before it old. */
const REV = createHash('sha256').update(JSON.stringify([TASKS_REV, TOKEN_PRESETS.map((p) => [p.id, p.settings, p.subagentTier])])).digest('hex').slice(0, 12);

const ALL: Task[] = [...EASY, ...HARDER];
const tasksFor = (size: ScanSize): Task[] => (size === 'deep' ? ALL : EASY);
const idsOf = (ts: Task[]): string[] => ts.map((t) => t.id);

// ── What is connected ─────────────────────────────────────────────────────

const isAgent = (pid: string): boolean => store.provider(pid)?.kind === 'acp';

/** Every model and agent switched on now, as `provider::model` (an agent's models as far as their prices were seen). */
function connected(): string[] {
  const out: string[] = [];
  const priced = store.settings().pricedModels ?? {};
  for (const p of store.providers()) {
    if (!p.enabled) continue;
    out.push(`${p.id}::`);
    for (const m of p.kind === 'acp' ? (priced[p.id] ?? []).map((x) => x.value) : p.models ?? []) if (m) out.push(`${p.id}::${m}`);
  }
  return out.sort();
}

const nameOf = (key: string): string => {
  const i = key.indexOf('::');
  const p = store.provider(key.slice(0, i));
  const model = key.slice(i + 2);
  if (p?.kind === 'claude' && model) return claudeLabel(model);
  return model ? `${model} (${p?.name ?? key.slice(0, i)})` : p?.name ?? key.slice(0, i);
};

/** What was connected since the last scan: a new agent or server first, then single models. Nothing before a first scan. */
function fresh(): string[] {
  if (!saved.seen) return [];
  const had = new Set(saved.seen);
  const now = connected().filter((k) => !had.has(k));
  const whole = now.filter((k) => k.endsWith('::'));
  // A new agent or server brings its models with it: name it once.
  const rest = now.filter((k) => !k.endsWith('::') && !whole.some((w) => k.startsWith(w)));
  return [...whole, ...rest].map(nameOf).slice(0, 6);
}

/** Results in use that no longer say what they did: the presets or the tasks changed since, or they are old. */
function stale(): string[] {
  const s = store.settings();
  return saved.results
    .filter((r) => tunedOf(s, r.provider, r.model) && store.provider(r.provider)?.enabled && (r.rev !== REV || Date.now() - r.at > OLD_MS))
    .map((r) => nameOf(tuneKey(r.provider, r.model)))
    .slice(0, 6);
}

// ── The plan and its estimate ─────────────────────────────────────────────

interface ArmPlan {
  id: string;
  label: string;
  preset?: TokenPresetId;
  effort?: Effort;
  auto: boolean;
}
const labelOf = (id: TokenPresetId): string => TOKEN_PRESETS.find((p) => p.id === id)!.label;
const presetArm = (id: TokenPresetId): ArmPlan => ({ id, label: labelOf(id), preset: id, auto: false });

interface Plan {
  arms: ArmPlan[];
  /** Quick and deep: a stricter preset that fails a task hands over to the next one up. */
  ladder: TokenPresetId[];
  /** An agent only: as it is, against Auto moving it between its own models. For the rest, `find` is what compares models. */
  auto: boolean;
  presets: boolean;
  /** Deep, on Claude itself: the best set once more at one effort lower. */
  lower: Effort | null;
}

function planFor(pid: string, size: ScanSize, alone: boolean): Plan {
  if (isAgent(pid)) return { arms: [{ id: 'own', label: 'As it is', auto: false }], ladder: [], auto: alone && route.staysOn(pid), presets: false, lower: null };
  const lower = size === 'deep' && store.provider(pid)?.kind === 'claude' ? oneLower(store.settings().defaultEffort) : null;
  if (size === 'full') return { arms: (['full', 'balanced', 'lean', 'saver'] as const).map(presetArm), ladder: [], auto: false, presets: true, lower };
  return { arms: [presetArm('full'), presetArm('saver')], ladder: ['lean', 'balanced'], auto: false, presets: true, lower };
}

/** List prices for the estimate. A cache write is taken at twice the input price where that is more: Claude's hour-long cache costs that, and an estimate should not come out under the bill. */
function priceFor(pid: string, model: string): prices.Price | null {
  const p = prices.of(pid, model) ?? (model ? prices.estimate(model) : null);
  return p ? { ...p, cacheWrite: Math.max(p.cacheWrite, p.input * 2) } : null;
}

interface Sum {
  tokens: number;
  usd: number | null;
}
const plus = (a: Sum, b: Sum): Sum => ({ tokens: a.tokens + b.tokens, usd: a.usd === null || b.usd === null ? null : a.usd + b.usd });
const NONE: Sum = { tokens: 0, usd: 0 };
const sumOf = (xs: Sum[]): Sum => xs.reduce(plus, NONE);

const startOf = (preset: TokenPresetId | undefined): number => (preset ? PRESET_TOKENS[preset] : 12_000) + HEAD;

function runCost(pid: string, model: string, preset: TokenPresetId | undefined, t: Task): Sum {
  const prefix = startOf(preset);
  const size = sizeOf(t);
  const from = preset ? TOKEN_PRESETS.find((p) => p.id === preset)!.settings.readOutline : 0;
  const ctx = from > 0 && size.lines >= Math.max(200, from) ? size.outlined : size.whole;
  // The start of every request is read from the cache (the arm was warmed); what the task reads is written once and read on the calls after it.
  const tokens = size.calls * prefix + ctx * (size.calls - 1) + OUT;
  const p = priceFor(pid, model);
  if (!p) return { tokens, usd: null };
  return { tokens, usd: (size.calls * prefix * p.cacheRead + ctx * p.cacheWrite + (size.calls - 2) * ctx * p.cacheRead + OUT * p.output) / 1e6 };
}

/** One tiny turn that writes the start of an arm's requests to the cache. */
function warmCost(pid: string, model: string, preset: TokenPresetId | undefined): Sum {
  const prefix = startOf(preset);
  const p = priceFor(pid, model);
  return { tokens: prefix + 20, usd: p ? (prefix * p.cacheWrite + 20 * p.output) / 1e6 : null };
}

/** Claude Code threads are warmed. An agent keeps its own cache its own way, and all of its arms go without. */
const warms = (pid: string): boolean => !isAgent(pid);

/** One set once through these tasks. An Auto set is not warmed (nobody knows which model a message goes to): its first run writes instead. */
const armCost = (pid: string, model: string, preset: TokenPresetId | undefined, tasks: Task[]): Sum => sumOf([...(warms(pid) ? [warmCost(pid, model, preset)] : []), ...tasks.map((t) => runCost(pid, model, preset, t))]);

const target = (t?: Partial<ScanTarget>): ScanTarget => {
  const s = store.settings();
  const want = store.provider(t?.provider || s.defaultProvider || 'claude');
  const p = want?.enabled ? want : store.provider('claude')!;
  if (p.kind === 'acp') return { provider: p.id, model: '' };
  return { provider: p.id, model: t?.model || (p.id === (s.defaultProvider || 'claude') ? s.defaultModel : firstModel(p)) };
};
const targets = (list: Array<Partial<ScanTarget>> | undefined): ScanTarget[] => {
  const out = new Map<string, ScanTarget>();
  for (const t of (list?.length ? list : [{}]).map(target)) out.set(tuneKey(t.provider, t.model), t);
  return [...out.values()];
};

/** The free models are always in the menu: with no free service on, nothing would answer. */
const noFree = (pid: string): boolean => pid === 'free' && !free.routes().length;
const NO_FREE = 'Free models are not set up yet. Turn a free service on first, in Settings, Models.';

function blockedFor(t: ScanTarget, pl: Plan, alone: boolean): string | undefined {
  const name = store.provider(t.provider)!.name;
  if (!pl.presets && !alone) return `${name} runs its own tools, so presets do not shape it. Scan it alone to try Auto model on it.`;
  if (!pl.presets && !pl.auto) return `${name} runs its own tools, so the Token use presets do not shape it, and it has no model tiers for Auto to move between: there is nothing to compare yet.`;
  if (pl.presets && !t.model) return 'Pick a model first.';
  if (noFree(t.provider)) return NO_FREE;
  return undefined;
}

export function estimate(list?: Array<Partial<ScanTarget>>): ScanEstimate {
  const ts = targets(list);
  const alone = ts.length === 1;
  const models = ts.map((t) => {
    const pl = planFor(t.provider, 'quick', alone);
    const why = blockedFor(t, pl, alone);
    return { ...t, providerName: store.provider(t.provider)!.name, presets: pl.presets, ...(why ? { blocked: why } : {}) };
  });
  const open = models.filter((m) => !m.blocked);
  const sized = (size: ScanSize): ScanCost => {
    const usual: Sum[] = [];
    const extra: Sum[] = [];
    for (const m of open) {
      const pl = planFor(m.provider, size, alone);
      const cost = (p: TokenPresetId | undefined): Sum => armCost(m.provider, m.model, p, tasksFor(size));
      const lean = pl.presets ? ('saver' as const) : undefined;
      const mid = pl.presets ? ('balanced' as const) : undefined;
      usual.push(...pl.arms.map((a) => cost(a.preset)), ...(pl.auto ? [cost(undefined)] : []), ...(pl.lower ? [cost(lean)] : []));
      // The most: every preset, then two that are close run again on each pass left, and the lower effort against its set as well.
      extra.push(...pl.ladder.map(cost));
      for (let i = 1; i < PASSES; i++) extra.push(cost(pl.arms[0].preset), cost(mid), ...(pl.lower ? [cost(mid)] : []));
    }
    const n = tasksFor(size).length;
    const a = sumOf(usual);
    const b = sumOf([...usual, ...extra]);
    return { runs: usual.length * n, upTo: (usual.length + extra.length) * n, tokens: a.tokens, maxTokens: b.tokens, usd: a.usd, maxUsd: b.usd };
  };
  const was = alone ? saved.results.find((r) => r.provider === ts[0].provider && r.model === ts[0].model) : undefined;
  const runs = was?.arms.flatMap((a) => a.runs) ?? [];
  return {
    models,
    quick: sized('quick'),
    full: sized('full'),
    deep: sized('deep'),
    ...(was && runs.some(tokensOf) ? { last: { runs: runs.length, ...spentBy(was.arms) } } : {}),
    plan: open.some((m) => deps.onPlan(m.provider)),
    ...(open.length ? {} : { blocked: models[0]?.blocked ?? 'Pick a model first.' }),
  };
}

// ── Running ───────────────────────────────────────────────────────────────

const tokensOf = (r: Pick<ScanRun, 'input' | 'output' | 'cacheRead' | 'cacheWrite'>): number => r.input + r.output + r.cacheRead + r.cacheWrite;

/** Everything a scan used, warm-ups included. */
const spentBy = (arms: Array<Pick<ScanArm, 'runs' | 'warm'>>): Sum =>
  sumOf(arms.flatMap((a) => [...a.runs.map((r) => ({ tokens: tokensOf(r), usd: r.cost })), ...(a.warm ? [{ tokens: a.warm.tokens, usd: a.warm.cost }] : [])]));

interface Saved {
  /** The last result of each model, newest first. */
  results: ScanResult[];
  find?: FindResult;
  /** What was connected at the last scan (`provider::model`), to notice a new connection later. */
  seen?: string[];
}
let saved: Saved = { results: [] };
/** `out`: it stopped because the model at hand cannot answer now, so the next model of the same press still gets its turn. */
let running: { kind: 'tune' | 'find'; stop: boolean; why?: string; out?: boolean; tid?: string; done: number; total: number; now?: string; tokens: number; end?: (why: 'done' | 'failed') => void } | null = null;

const file = (): string => path.join(app.getPath('userData'), 'scan.json');

/** The saved results. Before 2026-12-21 there was one, for whichever model was scanned last. */
function load(): Saved {
  const j = safefile.readJson<Partial<Saved> & { result?: ScanResult & { seen?: string[] } }>(file(), {});
  if (Array.isArray(j.results)) return { results: j.results.filter((r) => Array.isArray(r?.arms)), ...(Array.isArray(j.find?.models) ? { find: j.find } : {}), ...(Array.isArray(j.seen) ? { seen: j.seen } : {}) };
  const old = j.result;
  if (!old || !Array.isArray(old.arms)) return { results: [] };
  return { results: [{ ...old, tasks: old.tasks ?? EASY.length, rev: old.rev ?? '' }], ...(old.seen ? { seen: old.seen } : {}) };
}

export function init(d: Deps): void {
  deps = d;
  saved = load();
  // The app closed under a scan: its threads and folders go.
  sweep();
}

function sweep(): void {
  const gone = store.clearScan();
  const root = path.resolve(store.scanRoot());
  for (const p of gone) {
    // Only a folder the app made, directly under its own scan folder. The agent that worked in it may take a moment
    // to let go of it (Windows): tried again for a few seconds, and whatever stays goes at the next start.
    if (path.dirname(path.resolve(p.path)) === root) void fs.promises.rm(p.path, { recursive: true, force: true, maxRetries: 12, retryDelay: 500 }).catch((e: Error) => deps.log('warn', `scan: folder kept for now: ${e.message}`));
  }
  // Folders a crash or a locked file left behind, with no project to them any more.
  if (!running) {
    try {
      for (const name of fs.readdirSync(root)) void fs.promises.rm(path.join(root, name), { recursive: true, force: true, maxRetries: 4, retryDelay: 500 }).catch(() => undefined);
    } catch {
      /* no scan folder yet */
    }
  }
}

export const owns = (tid: string): boolean => !!store.thread(tid)?.scan;

export const state = (): ScanState => ({
  running: !!running,
  ...(running ? { kind: running.kind } : {}),
  done: running?.done ?? 0,
  total: running?.total ?? 0,
  now: running?.now,
  tokens: running?.tokens ?? 0,
  results: saved.results,
  ...(saved.find ? { find: saved.find } : {}),
  fresh: fresh(),
  stale: stale(),
});

/** A run's thread finished a turn, or waits on someone. */
export function onThread(tid: string, why: 'done' | 'needs' | 'failed'): void {
  if (!running || running.tid !== tid) return;
  if (why !== 'needs') return void running.end?.(why);
  // The ask is announced before the session starts waiting on it: answer once it does.
  setTimeout(() => answer(tid), 150);
}

/** The session went idle: the turn is over, however it ended. */
export function onRunning(tid: string, on: boolean): void {
  if (!on && running?.tid === tid) setTimeout(() => running?.tid === tid && running.end?.('done'), 1500);
}

const inside = (dir: string, p: string): boolean => {
  const rel = path.relative(dir, path.resolve(dir, p));
  return !!rel && !rel.startsWith('..') && !path.isAbsolute(rel);
};

/** Every string in a tool's input that reads like a path. */
function pathsIn(v: unknown, out: string[] = []): string[] {
  if (typeof v === 'string') {
    if (v.length < 400 && !v.includes('\n') && (path.isAbsolute(v) || /^\.{1,2}[\\/]/.test(v) || /^[\w./\\-]+\.(json|js|md|txt)$/.test(v))) out.push(v);
  } else if (Array.isArray(v)) for (const x of v) pathsIn(x, out);
  else if (v && typeof v === 'object') for (const x of Object.values(v)) pathsIn(x, out);
  return out;
}

/**
 * Nobody is watching a scan, so it answers its own asks: yes to a file edit inside the scan's own folder, no to
 * everything else (a command, a file somewhere else, a question, a plan, a sign-in).
 */
function answer(tid: string): void {
  const meta = store.thread(tid);
  const dir = meta ? store.project(meta.projectId)?.path : undefined;
  for (const it of store.items(tid)) {
    if (!('status' in it) || it.status !== 'pending') continue;
    if (it.kind === 'approval') {
      const edit = /^(Edit|Write|MultiEdit)$/.test(it.toolName) || it.toolKind === 'edit';
      const paths = pathsIn(it.input);
      const ok = !!dir && edit && paths.length > 0 && paths.every((p) => inside(dir, p));
      const pick = it.options?.find((o) => (ok ? o.kind === 'allow_once' : o.kind === 'reject_once'));
      deps.decide(tid, it.id, { kind: 'approval', allow: ok, ...(pick ? { optionId: pick.id } : {}), ...(ok ? {} : { message: 'This is an unattended test: only edits to files in this folder are allowed.' }) });
    } else if (it.kind === 'question') deps.decide(tid, it.id, { kind: 'question', answers: null });
    else if (it.kind === 'plan') deps.decide(tid, it.id, { kind: 'plan', approve: false, feedback: 'No plan is needed: make the change.' });
    else if (it.kind === 'signin') {
      deps.decide(tid, it.id, { kind: 'signin', methodId: null });
      if (running) running.why = 'The agent is not signed in. Sign in from a thread of its own, then scan again.';
      void stop();
      // Said in the result, also when nothing had run yet.
      if (running) running.out = true;
    } else if (it.kind === 'checkpoint') deps.decide(tid, it.id, { kind: 'checkpoint', go: false });
    else if (it.kind === 'handover') deps.decide(tid, it.id, { kind: 'handover', done: false });
  }
}

/** End it because the model does not answer, whatever is said about its work: that is no reading of its settings. */
function outOf(why: string): void {
  if (!running || running.stop) return;
  running.why = why;
  running.out = true;
  running.stop = true;
}

/** Why a run got no answer, from what its own thread says: the breaker can be switched off, or hold an older entry. */
function outageIn(tid: string): ReturnType<typeof outage> {
  let unsent = false;
  for (const it of store.items(tid)) {
    // A local server that is closed, or free models that went off, is only a warning: the message never went.
    const said = it.kind === 'result' && !it.ok ? it.error : it.kind === 'notice' && (it.level === 'error' || (it.level === 'warn' && it.text.includes("so this wasn't sent"))) ? it.text : undefined;
    const o = said ? outage(said) : null;
    if (o) return o;
    // An agent that could not start: it failed before any turn.
    if (it.kind === 'result' && !it.ok && it.turns === 0) unsent = true;
  }
  return unsent ? 'reach' : null;
}

async function one(pid: string, model: string, arm: ArmPlan, t: Task, projectId: string, dir: string): Promise<ScanRun> {
  const made = store.createThread(projectId);
  const agent = isAgent(pid);
  const meta = store.updateThread(made.id, {
    provider: pid,
    // Empty for an agent scanned as it is; one of its own when its models are compared.
    model,
    effort: arm.effort ?? store.settings().defaultEffort,
    // Edits in its own folder go through; a command would ask, and the scan says no.
    ...(agent ? {} : { mode: 'acceptEdits' as const }),
    title: `Usage scan: ${arm.label}, ${t.label.toLowerCase()}`,
    scan: arm.preset ? { preset: arm.preset } : {},
    auto: arm.auto,
  }) as ThreadMeta;
  const tid = meta.id;
  const began = Date.now();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let why: string | undefined;
  // Nothing may wait on a person here: whatever is still pending is answered again.
  const asks = setInterval(() => answer(tid), 2500);
  try {
    running!.tid = tid;
    const ended = new Promise<'done' | 'failed'>((resolve) => {
      running!.end = resolve;
      timer = setTimeout(() => {
        why = LATE;
        void deps.stop(tid).catch(() => undefined);
        setTimeout(() => resolve('failed'), 4000);
      }, RUN_MS);
    });
    await deps.send(tid, t.prompt);
    const how = await ended;
    if (how === 'failed' && !why) why = 'the run failed';
    // The turn's usage row is written as it ends.
    await new Promise((r) => setTimeout(r, 400));
  } catch (e) {
    why = (e as Error).message.slice(0, 160);
  } finally {
    if (timer) clearTimeout(timer);
    clearInterval(asks);
    if (running) {
      running.end = undefined;
      running.tid = undefined;
    }
  }
  const used = usage.ofThread(tid, began);
  // The warm-up is no task: only its thread says whether anybody answered.
  const failed = (): string | undefined => t.check(dir) ?? undefined;
  if (!running?.stop && why !== LATE && (t === WARM || failed())) {
    const o = outageIn(tid);
    if (o) outOf(o === 'limit' ? `${nameOf(tuneKey(pid, model))} did not answer: its limit or credit is used up, or its service is busy. Try again later.` : `${nameOf(tuneKey(pid, model))} could not be reached, or refused the sign-in or key. Try it in a thread first.`);
  }
  const miss = running?.stop ? 'stopped' : failed();
  const own = agent ? store.thread(tid)?.agent : undefined;
  const level = route.thoughtOption(own)?.value;
  // Only a run that passed: one that failed before it asked anything used nothing.
  const unmeasured = !miss && used.rows === 0;
  await deps.remove(tid).catch((e: Error) => deps.log('warn', `scan: thread ${tid} kept: ${e.message}`));
  // A run that passed its check passed, even when the turn ended oddly; one that did not says the plainest reason.
  return { task: t.id, ok: !miss, ...(miss ? { why: why ?? miss } : {}), model: route.modelOption(own)?.value || used.model || model, ...(level ? { level } : {}), ...(unmeasured ? { unmeasured } : {}), input: used.input, output: used.output, cacheRead: used.cacheRead, cacheWrite: used.cacheWrite, cost: unmeasured ? null : used.cost, ms: Date.now() - began };
}

/** One usage set once through the tasks, in a folder of its own: its threads share the start of their requests, and so the cache. */
async function arm(pid: string, model: string, plan: ArmPlan, tasks: Task[], who: string): Promise<ScanArm> {
  const out: ScanArm = { id: plan.id, label: plan.label, ...(plan.preset ? { preset: plan.preset } : {}), ...(plan.effort ? { effort: plan.effort } : {}), auto: plan.auto, runs: [] };
  const proj = store.addScanProject('Usage scan');
  try {
    // Every task's files from the start, so the folder is the same in each of the set's runs.
    lay(proj.path, tasks);
    // Warm the cache first: otherwise the first run of every arm pays to write the start of its requests, and an arm
    // that shares that start with an earlier one (the same preset with Auto, two presets with one tool list) gets it
    // for nothing and looks cheaper than it is. Seen on real Claude on 2026-12-18.
    if (warms(pid) && !plan.auto && !halt()) {
      running!.now = `${who}${plan.label}: warming the cache`;
      deps.changed();
      const w = await one(pid, model, plan, WARM, proj.id, proj.path);
      out.warm = { tokens: tokensOf(w), cost: w.cost };
      running!.tokens += tokensOf(w);
    }
    for (const t of tasks) {
      if (halt()) break;
      running!.now = `${who}${plan.label}: ${t.label.toLowerCase()}`;
      deps.changed();
      // What an earlier run changed or made is put right first.
      lay(proj.path, tasks);
      const r = await one(pid, model, plan, t, proj.id, proj.path);
      // Cut short, or never answered: no reading of this set.
      if (running!.stop && !r.ok) break;
      out.runs.push(r);
      running!.done += 1;
      running!.tokens += tokensOf(r);
      deps.changed();
    }
  } finally {
    sweep();
  }
  // Every task failed and not a token was used: a wrong key, a server that is off. An agent may just not say what it uses.
  if (!isAgent(pid) && out.runs.length && out.runs.every((r) => !r.ok && r.why !== LATE && !tokensOf(r))) outOf(`${nameOf(tuneKey(pid, model))} never answered. Try it in a thread first.`);
  return out;
}

/** Another pass, added to what was done before. */
function add(to: Pick<ScanArm, 'runs' | 'warm'>, more: Pick<ScanArm, 'runs' | 'warm'>): void {
  to.runs.push(...more.runs);
  if (more.warm) to.warm = to.warm ? { tokens: to.warm.tokens + more.warm.tokens, cost: to.warm.cost === null || more.warm.cost === null ? null : to.warm.cost + more.warm.cost } : more.warm;
}

let budget = 0;
/** More runs than the usual were needed: the screen counts them in, and so does the stop at twice the estimate. */
function grow(runs: number, tokens: number): void {
  if (!running) return;
  running.total += runs;
  budget += tokens * 2;
}
/** Why the scan may not start another run, said once. */
function halt(): boolean {
  if (!running) return true;
  if (running.stop) return true;
  const cap = deps.capWhy();
  if (cap) running.why = cap;
  else if (budget > 0 && running.tokens > budget) running.why = 'It used more than twice its estimate, so it stopped.';
  if (running.why) running.stop = true;
  return running.stop;
}

export async function stop(): Promise<void> {
  if (!running) return;
  running.stop = true;
  running.out = false;
  running.why ??= 'You stopped it.';
  const tid = running.tid;
  if (tid) await deps.stop(tid).catch(() => undefined);
}

/** One model through its usage sets. Null when it was cut before anything ran. */
async function tune(t: ScanTarget, size: ScanSize, alone: boolean): Promise<ScanResult | null> {
  const { provider: pid, model } = t;
  const pl = planFor(pid, size, alone);
  const tasks = tasksFor(size);
  const n = tasks.length;
  const who = alone ? '' : `${model}, `;
  const arms: ScanArm[] = [];
  const plans = new Map<string, ArmPlan>();
  const byId = (id: string): ScanArm => arms.find((a) => a.id === id)!;
  const run = async (a: ArmPlan, planned: boolean): Promise<void> => {
    if (!planned) grow(n, armCost(pid, model, a.preset, tasks).tokens);
    plans.set(a.id, a);
    const got = await arm(pid, model, a, tasks, who);
    if (byId(a.id)) add(byId(a.id), got);
    else arms.push(got);
  };
  /** Decide, and run a close call again until it is not one or its passes are used up. */
  const settle = async (over: () => ScanArm[]): Promise<Judged> => {
    let j = judge(over(), n);
    while (j.again && !halt()) {
      // Only the side that is behind, or both when they are level.
      const least = Math.min(...j.again.map((id) => byId(id).runs.length));
      for (const id of j.again.filter((x) => byId(x).runs.length === least)) if (!halt()) await run(plans.get(id)!, false);
      j = judge(over(), n);
    }
    return j;
  };

  for (const a of pl.arms) if (!halt()) await run(a, true);
  // The leanest preset first; one that fails a task hands over to the next one up.
  for (const next of pl.ladder) {
    const lean = arms[arms.length - 1];
    // Nothing passed at either end: the model or its server is the trouble, and more sets would only cost more.
    if (halt() || !lean || lean.runs.length < n || passed(lean) === n || !arms.some(passed)) break;
    await run(presetArm(next), false);
  }
  if (pl.auto && arms.some(passed) && !halt()) await run({ id: 'auto', label: 'Auto model', auto: true }, true);
  let j = await settle(() => arms);

  // Deep: the set that won, once more at one effort lower, against itself at the usual one.
  if (pl.lower && j.pick?.preset && !halt()) {
    const won = byId(j.pick.arm);
    const low = pl.lower;
    await run({ id: 'effort', label: `${won.label}, ${low} effort`, preset: won.preset, effort: low, auto: false }, true);
    const e = await settle(() => [won, byId('effort')]);
    const tried = byId('effort');
    if (e.pick?.arm === 'effort') {
      // Its saving is said against everything on, like the preset's own.
      const whole = call(arms[0].runs, tried.runs, inDollars(arms)).saves;
      j = { pick: { arm: 'effort', preset: won.preset, effort: low, saves: Math.max(0, whole) }, verdict: `${j.verdict} At ${low} effort it still passed everything and cost ${e.pick.saves}% less than at ${store.settings().defaultEffort}.` };
    } else j = { ...j, verdict: `${j.verdict} At ${low} effort it ${passed(tried) < tried.runs.length ? 'failed a task' : 'was not clearly cheaper'}, so the effort stays.` };
  }

  // Nothing ran: nothing to show, unless the model did not answer, which is worth saying.
  if (!arms.some((a) => a.runs.length) && !(running?.out && arms.length)) return null;
  const why = running?.why;
  return {
    at: Date.now(),
    size,
    provider: pid,
    providerName: store.provider(pid)!.name,
    model,
    tasks: n,
    rev: REV,
    arms,
    base: arms[0].id,
    // A scan that was cut short is shown, but never changes a setting.
    ...(why ? { verdict: 'It ended early, so nothing was changed.', stopped: why } : { ...(j.pick ? { pick: j.pick } : {}), ...(j.close ? { close: true } : {}), verdict: j.verdict }),
  };
}

// ── What a result changes ─────────────────────────────────────────────────

/** The tuned list with one model's entry put in, or taken out. */
function withTuned(key: string, v: TunedSet | null): Record<string, TunedSet> {
  const all = { ...(store.settings().tuned ?? {}) };
  if (v) all[key] = v;
  else delete all[key];
  return all;
}

/** Use a result: with what was there before it, or before the earlier result still in use, so that is what comes back. */
function using(r: ScanResult): ScanResult {
  const before = apply(r);
  if (!before) return r;
  const { prior, cut: _cut, cutAt: _cutAt, ...rest } = r;
  void _cut;
  void _cutAt;
  return { ...rest, applied: { ...before, ...prior } };
}

/** Keep the pick for its model, and say what was there. Nothing about any other model, or the app-wide preset, changes. */
function apply(r: ScanResult): ScanBefore | undefined {
  const pick = r.pick;
  if (!pick) return undefined;
  const s = store.settings();
  const before: ScanBefore = {};
  let patch: Partial<Settings> = {};
  if (pick.preset) {
    const key = tuneKey(r.provider, r.model);
    before.tuned = s.tuned?.[key] ?? null;
    patch = { tuned: withTuned(key, { preset: pick.preset, ...(pick.effort ? { effort: pick.effort } : {}), at: r.at, saves: pick.saves }) };
  }
  if (pick.auto && !(s.routing.enabled && s.routing.newThreads)) {
    before.autoNew = { enabled: s.routing.enabled, newThreads: s.routing.newThreads };
    patch = { ...patch, routing: { ...s.routing, enabled: true, newThreads: true } };
  }
  if (!Object.keys(patch).length) return undefined;
  deps.save(patch);
  return before;
}

const resultOf = (key: string): ScanResult | undefined => saved.results.find((r) => tuneKey(r.provider, r.model) === key);
const swap = (r: ScanResult, to: ScanResult): void => {
  saved.results = saved.results.map((x) => (x === r ? to : x));
};
/** No longer in use. */
const unused = (r: ScanResult): ScanResult => {
  const { applied: _was, prior: _prior, ...rest } = r;
  void _was;
  void _prior;
  return rest;
};

/** Put back what a model's result changed. */
export function undo(key: string): ScanState {
  const r = resultOf(key);
  const b = r?.applied ?? r?.prior;
  if (!r || !b || running) return state();
  const s = store.settings();
  deps.save({
    ...(b.tuned !== undefined ? { tuned: withTuned(key, b.tuned) } : {}),
    ...(b.knobs ?? {}),
    ...(b.autoNew || b.subagentTier !== undefined ? { routing: { ...s.routing, ...(b.subagentTier !== undefined ? { subagentTier: b.subagentTier } : {}), ...(b.autoNew ?? {}) } } : {}),
  });
  swap(r, unused(r));
  keep();
  return state();
}

/** Use a model's result now (it ran with "apply" off, or was put back). */
export function applyOne(key: string): ScanState {
  const r = resultOf(key);
  if (!r?.pick || r.applied || running) return state();
  swap(r, using(r));
  keep();
  return state();
}

/** The model goes back to the app-wide preset. Its result stays to look at, and can be used again. */
export function clear(key: string): ScanState {
  if (running) return state();
  if (store.settings().tuned?.[key]) deps.save({ tuned: withTuned(key, null) });
  const r = resultOf(key);
  if (r?.applied || r?.prior) swap(r, unused(r));
  keep();
  return state();
}

function keep(): void {
  try {
    safefile.writeJson(file(), saved);
  } catch (e) {
    deps.log('warn', `scan: result not saved: ${(e as Error).message}`);
  }
  deps.changed();
}

/** Why nothing may start now. */
const refuse = (blocked: string | undefined): string | null => {
  if (running) return 'A scan is already running.';
  if (blocked) return blocked;
  const cap = deps.capWhy();
  return cap ? `Not started: a scan spends tokens. ${cap}` : null;
};

/** Run something as the one scan there is, within its budget, and clean up after it whatever happens. */
function begin(kind: 'tune' | 'find', cost: Pick<ScanCost, 'runs' | 'tokens'>, work: () => Promise<void>): { ok: boolean; error?: string } {
  budget = Math.max(cost.tokens * 2, 600_000);
  running = { kind, stop: false, done: 0, total: cost.runs, tokens: 0 };
  deps.changed();
  void (async () => {
    try {
      sweep();
      await work();
    } catch (e) {
      deps.log('warn', `scan: ${(e as Error).message}`);
    } finally {
      running = null;
      sweep();
      keep();
    }
  })();
  return { ok: true };
}

/**
 * Scan one or more models. Only ever from its button in the window: it spends the person's tokens.
 * Returns at once; the work goes on in the background and `changed` tells the window.
 */
export function start(o: { targets?: Array<Partial<ScanTarget>>; size?: ScanSize; apply?: boolean }): { ok: boolean; error?: string } {
  const est = estimate(o.targets);
  const no = refuse(est.blocked);
  if (no) return { ok: false, error: no };
  const size = o.size === 'full' || o.size === 'deep' ? o.size : 'quick';
  const alone = est.models.length === 1;
  const list = est.models.filter((m) => !m.blocked);
  return begin('tune', est[size], async () => {
    for (const m of list) {
      // The one before did not answer: that says nothing about this one.
      if (running?.out) {
        running.out = running.stop = false;
        running.why = undefined;
      }
      if (halt()) break;
      let r: ScanResult | null = null;
      try {
        r = await tune({ provider: m.provider, model: m.model }, size, alone);
      } catch (e) {
        // One model that breaks does not cost the others their turn.
        deps.log('warn', `scan: ${m.model || m.provider}: ${(e as Error).message}`);
      }
      if (!r) continue;
      const next = rerun<ScanBefore, ScanResult>(resultOf(tuneKey(m.provider, m.model)), r);
      // A cut run has no pick; the finished result kept in its place is not used again by itself.
      saved.results = [o.apply !== false && !r.stopped ? using(next) : next, ...saved.results.filter((x) => x.provider !== m.provider || x.model !== m.model)].slice(0, 60);
      saved.seen = connected();
      keep();
    }
  });
}

// ── The cheapest model that works ─────────────────────────────────────────

const cut = (key: string): ScanTarget => {
  const i = key.indexOf('::');
  return { provider: key.slice(0, i), model: key.slice(i + 2) };
};

/** The models to compare: either one agent's own, or any mix of Claude, model servers and free models (they share Auto's tiers). */
function field(keys: string[]): { keys: string[]; agent?: string; blocked?: string } {
  const ok = [...new Set(keys)]
    .filter((k) => {
      const { provider, model } = cut(k);
      const p = store.provider(provider);
      return !!p?.enabled && !!model && (p.kind !== 'acp' || agentmodels.known(provider).some((m) => m.value === model));
    });
  const agent = ok.map((k) => cut(k).provider).find(isAgent);
  const out = { keys: ok, ...(agent ? { agent } : {}) };
  if (agent && ok.some((k) => cut(k).provider !== agent)) return { ...out, blocked: 'An agent moves only between its own models: compare those on their own.' };
  if (ok.some((k) => noFree(cut(k).provider))) return { ...out, blocked: NO_FREE };
  if (ok.length < 2) return { ...out, blocked: 'Pick at least two models to compare.' };
  return out;
}

/** The preset a model is tried with: what a new thread on it would carry. A hand-made mix is left as it is. */
const usualPreset = (t: ScanTarget): TokenPresetId | undefined => (isAgent(t.provider) ? undefined : (tunedOf(store.settings(), t.provider, t.model)?.preset ?? tokenPresetOf(store.settings()) ?? undefined));

export function findEstimate(keys: string[]): FindEstimate {
  const f = field(keys);
  const ts = f.keys.map(cut);
  const each = ts.map((t) => armCost(t.provider, t.model, usualPreset(t), ALL));
  // The pick is run a second time: at least one model, and at most every one of them.
  const again = [...each].sort((a, b) => (a.usd ?? 0) - (b.usd ?? 0) || a.tokens - b.tokens).slice(0, 1);
  const usual = sumOf([...each, ...again]);
  const max = sumOf([...each, ...each]);
  return {
    runs: (each.length + again.length) * ALL.length,
    upTo: each.length * 2 * ALL.length,
    tokens: usual.tokens,
    maxTokens: max.tokens,
    usd: usual.usd,
    maxUsd: max.usd,
    unpriced: ts.filter((t) => !priceFor(t.provider, t.model)).map((t) => t.model),
    plan: ts.some((t) => deps.onPlan(t.provider)),
    ...(f.blocked ? { blocked: f.blocked } : {}),
  };
}

/** The model each of Auto's tiers uses now. */
function present(agent: string | undefined): Partial<Record<Tier, string>> {
  if (agent) return Object.fromEntries(Object.entries(route.agentTiers(agent)).map(([t, v]) => [t, `${agent}::${v}`]));
  const tiers = route.tiersOn(store.settings().defaultProvider || 'claude');
  return Object.fromEntries(TIERS.map((t) => [t, tiers[t].find(route.usable)]).filter(([, k]) => k));
}

/** The models worth comparing for this person, from what is connected. Theirs ticked, other services offered. */
export function suggest(): AutoSuggest {
  const s = store.settings();
  const main = store.provider(s.defaultProvider || 'claude');
  const agent = main?.kind === 'acp' && main.enabled ? main.id : undefined;
  const now = present(agent);
  const on = [...new Set(TIERS.map((t) => now[t]).filter((k): k is string => !!k))];
  const more: string[] = [];
  if (agent) more.push(...agentmodels.known(agent).map((m) => `${agent}::${m.value}`));
  else {
    // The person's main service first, then two from each of the others: what those would use for quick and everyday work.
    const named = (p: { id: string; models?: string[] }): string[] => (p.models ?? []).filter((m) => m !== 'auto').map((m) => `${p.id}::${m}`);
    if (main?.kind === 'endpoint') more.push(...named(main).slice(0, 6));
    more.push(...TIERS.flatMap((t) => DEFAULT_ROUTING.tiers[t]).filter(route.usable));
    for (const p of store.providers()) {
      if (p.kind !== 'endpoint' || !p.enabled || p.id === main?.id) continue;
      const t = route.tiersOn(p.id);
      const own = [t.small[0], t.normal[0]].filter((k) => k?.startsWith(`${p.id}::`));
      more.push(...(own.length ? own : named(p).slice(0, 2)));
    }
  }
  const all = [...new Set([...on, ...more])].slice(0, 10);
  // Fewer than two to compare says nothing: tick the next ones of the same service.
  const mainId = agent ?? main?.id;
  for (const k of all) if (on.length < 2 && !on.includes(k) && cut(k).provider === mainId) on.push(k);
  return { ...(agent ? { agent } : {}), models: all.map((key) => ({ key, label: nameOf(key), on: on.includes(key) })), now };
}

export function findStart(keys: string[]): { ok: boolean; error?: string } {
  const f = field(keys);
  const no = refuse(f.blocked);
  if (no) return { ok: false, error: no };
  return begin('find', findEstimate(keys), async () => {
    const models: FindModel[] = [];
    const easy = idsOf(EASY);
    const all = idsOf(ALL);
    const now = present(f.agent);
    const go = async (m: FindModel, tasks: Task[]): Promise<void> => {
      const t = cut(m.key);
      const preset = usualPreset(t);
      // Claude models run at the effort Auto gives everyday work.
      const effort = store.provider(t.provider)?.kind === 'claude' && route.cfg().autoEffort ? route.cfg().effort.normal : undefined;
      add(m, await arm(t.provider, t.model, { id: m.key, label: m.label, ...(preset ? { preset } : {}), ...(effort ? { effort } : {}), auto: false }, tasks, ''));
      // One free model out of its allowance says nothing about the others: it is left out, and they get their turn.
      if (t.provider === 'free' && running?.out) {
        m.out = running.why;
        Object.assign(running, { stop: false, out: false, why: undefined });
      }
    };
    for (const key of f.keys) {
      if (halt()) break;
      const m: FindModel = { key, label: nameOf(key), runs: [] };
      models.push(m);
      await go(m, EASY);
      // One that fails an easy task is out: the harder ones would only cost more to say so again.
      if (!m.out && did(m, easy)) await go(m, HARDER);
      else if (running) running.total -= HARDER.length;
    }
    const rank = (): ReturnType<typeof propose> => propose(models.filter((m) => !m.out), easy, all, now);
    let p = rank();
    for (let first = true; p.confirm && !halt(); first = false) {
      const m = models.find((x) => x.key === p.confirm!.key)!;
      const tasks = ALL.filter((t) => p.confirm!.tasks.includes(t.id));
      const t = cut(m.key);
      // The first one was in the estimate.
      if (first) running!.total += tasks.length - ALL.length;
      else grow(tasks.length, armCost(t.provider, t.model, usualPreset(t), tasks).tokens);
      await go(m, tasks);
      p = rank();
    }
    if (!models.some((m) => m.runs.length) && !running?.out) return;
    const why = running?.why;
    saved.find = rerun<FindBefore, FindResult>(saved.find, {
      at: Date.now(),
      ...(f.agent ? { agent: f.agent } : {}),
      rev: REV,
      models,
      easy,
      ...(why ? { tiers: {}, verdict: 'It ended early, so there is nothing to suggest.', stopped: why } : { tiers: p.tiers, chose: { ...now, ...p.tiers }, verdict: p.verdict }),
    });
    saved.seen = connected();
  });
}

/** Put the picks first in Auto's tiers, and start new threads on Auto. What was there stays behind them as backups. */
export function findApply(): ScanState {
  const f = saved.find;
  if (!f || f.applied || running || !Object.keys(f.tiers).length) return state();
  const r = route.cfg();
  // The server's own tiers were only worked out, not saved: they go in with the picks, or the tiers with no pick would fall back to Claude's.
  const from = f.agent ? r : { ...r, tiers: route.tiersOn(store.settings().defaultProvider || 'claude') };
  deps.save({ routing: { ...r, ...withPicks(from, f.agent, f.tiers), enabled: true, newThreads: true } });
  const { prior, cut: _cut, cutAt: _cutAt, ...rest } = f;
  void _cut;
  void _cutAt;
  // An earlier result was still in use: what was there before that one is what comes back.
  saved.find = { ...rest, applied: prior ?? { tiers: r.tiers, ...(r.agents ? { agents: r.agents } : {}), enabled: r.enabled, newThreads: r.newThreads } };
  keep();
  return state();
}

export function findUndo(): ScanState {
  const f = saved.find;
  const b = f?.applied ?? f?.prior;
  if (!f || !b || running) return state();
  const { applied: _was, prior: _prior, ...rest } = f;
  void _was;
  void _prior;
  deps.save({ routing: { ...route.cfg(), tiers: b.tiers, agents: b.agents, enabled: b.enabled, newThreads: b.newThreads } });
  saved.find = rest;
  // It was worked out over an earlier result that is gone now: what it would change is told against what came back.
  if (!f.applied && f.chose) {
    const now = present(f.agent);
    saved.find = { ...rest, tiers: Object.fromEntries(Object.entries(f.chose).filter(([t, k]) => k && k !== now[t as Tier])) };
  }
  keep();
  return state();
}
