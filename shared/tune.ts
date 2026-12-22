import type { Effort, FindModel, FindResult, RoutingSettings, ScanArm, ScanResult, ScanRun, Settings, ThreadMeta, Tier, TunedSet } from './types';
import { serviceTiers, startsOnAuto, untouched, type ServiceLike } from './agentTiers';
import { DEFAULT_CLAUDE, EFFORTS, KIP, TIERS } from './types';

// What a scan's runs mean, and what is in use because of one. No state and no I/O: electron/scan.ts runs the tasks,
// this file decides, and tests/tune.test.ts holds it to that.

// ── What is tuned ─────────────────────────────────────────────────────────

export const tuneKey = (provider: string | undefined, model: string): string => `${provider ?? 'claude'}::${model}`;

export const tunedOf = (s: Pick<Settings, 'tuned'>, provider: string | undefined, model: string): TunedSet | undefined => s.tuned?.[tuneKey(provider, model)];

/**
 * What a thread really runs on, as something to tune: an agent whole (it is tuned as it is, whichever of its models is
 * picked), else Auto's everyday model where Auto sorts it, else its own model. Without `at` it is what new threads
 * start on. The tiers are chosen as `route.tiersOn` does: the person's own, else the server's.
 */
export function runsOn(
  s: Pick<Settings, 'defaultProvider' | 'defaultModel' | 'routing' | 'pricedModels' | 'claudeOut'>,
  providers: ServiceLike[],
  at?: { provider?: string; model: string; auto?: boolean },
): string {
  const want = at ? at.provider ?? 'claude' : s.defaultProvider || 'claude';
  const p = providers.find((x) => x.id === want && (at || x.enabled));
  const pid = p?.id ?? 'claude';
  if (p?.kind === 'acp') return tuneKey(pid, '');
  const own = tuneKey(pid, at ? at.model : p ? s.defaultModel : DEFAULT_CLAUDE);
  // A new thread on free models, or on a server with nothing to sort, does not start on Auto: it keeps its own model.
  if (!s.routing.enabled || !(at ? at.auto : startsOnAuto(s, p))) return own;
  const usable = (k: string): boolean => {
    const x = providers.find((y) => k.startsWith(`${y.id}::`));
    return !!x?.enabled && x.kind !== 'acp' && !(x.kind === 'claude' && s.claudeOut);
  };
  const mine = !untouched(s.routing) && TIERS.some((t) => (s.routing.tiers[t] ?? []).some(usable));
  const server = mine ? undefined : serviceTiers(p, s.pricedModels?.[pid], s.routing).tiers.normal;
  return server ? tuneKey(pid, server) : (s.routing.tiers.normal ?? []).find(usable) ?? own;
}

/**
 * Whose models Auto picks among on this provider, by name, for "Auto · Codex": an agent or a server stays inside its
 * own, else the services the tiers name now. The tiers are chosen as `route.tiersOn` does. '' when none can answer.
 */
export function autoRunsOn(s: Pick<Settings, 'defaultProvider' | 'routing' | 'pricedModels' | 'claudeOut'>, providers: Array<ServiceLike & { name: string }>, at = s.defaultProvider || 'claude'): string {
  const p = providers.find((x) => x.id === at && x.enabled);
  if (p?.kind === 'acp') return p.name;
  const by = (k: string): (typeof providers)[number] | undefined => providers.find((y) => k.startsWith(`${y.id}::`) && y.enabled && y.kind !== 'acp' && !(y.kind === 'claude' && s.claudeOut));
  const first = TIERS.flatMap((t) => (s.routing.tiers?.[t] ?? []).map(by).find(Boolean) ?? []);
  if (p && (untouched(s.routing) || !first.length) && serviceTiers(p, s.pricedModels?.[p.id], s.routing).tiers.normal) return p.name;
  return [...new Set(first.map((x) => (x.kind === 'claude' ? 'Claude' : x.name)))].join(', ');
}

/**
 * The tuned preset a conversation carries. Settled when its first session starts and kept in `meta.tuned`, because the
 * preset shapes the tool list and system prompt: a scan, or a model change halfway, must never change those under a
 * cached conversation. One that began before this existed has none; a copy that starts a session of its own is asked again. Kip is left on the app-wide settings, and a scan's
 * own runs carry the preset they measure.
 */
export function settle(meta: Pick<ThreadMeta, 'tuned' | 'sessionId' | 'projectId' | 'scan' | 'provider' | 'model'>, s: Pick<Settings, 'tuned'>): NonNullable<ThreadMeta['tuned']> | null {
  if (meta.sessionId) return meta.tuned ?? null;
  if (meta.projectId === KIP || meta.scan) return null;
  return tunedOf(s, meta.provider, meta.model)?.preset ?? null;
}

/** The effort a thread with nothing in it yet moves to with its model: only when it still has the one it started with. */
export function effortFor(s: Pick<Settings, 'tuned' | 'defaultEffort'>, from: string, to: string, now: Effort): Effort {
  const usual = (k: string): Effort => s.tuned?.[k]?.effort ?? s.defaultEffort;
  return now === usual(from) ? usual(to) : now;
}

export const oneLower = (e: Effort): Effort | null => {
  const i = EFFORTS.indexOf(e);
  return i > 0 ? EFFORTS[i - 1] : null;
};

// ── Comparing usage sets ──────────────────────────────────────────────────

/** A usage set must cost this many percent less to be worth a change. */
export const MARGIN = 5;
/** A close call is run again until each side has done every task this many times. */
export const PASSES = 3;

/** With no price for every run: tokens weighed the way most price lists weigh them. */
export const weighed = (r: ScanRun): number => r.input + r.cacheWrite * 1.25 + r.cacheRead * 0.1 + r.output * 5;
export const passed = (a: Pick<ScanArm, 'runs'>): number => a.runs.filter((r) => r.ok).length;
/** How many times it did every task. */
export const passes = (a: Pick<ScanArm, 'runs'>, n: number): number => Math.floor(a.runs.length / n);
const costOf = (r: ScanRun, dollars: boolean): number => (dollars ? r.cost ?? 0 : weighed(r));
/** What one pass over the tasks cost, on average. */
export const perPass = (a: Pick<ScanArm, 'runs'>, n: number, dollars: boolean): number => (a.runs.length ? (a.runs.reduce((t, r) => t + costOf(r, dollars), 0) / a.runs.length) * n : 0);
/** Compared in dollars only when every run has a price and something cost money: a free or local model is all zeros, and is compared by tokens. */
export const inDollars = (arms: Array<Pick<ScanArm, 'runs'>>): boolean => arms.every((a) => a.runs.every((r) => r.cost !== null)) && arms.some((a) => a.runs.some((r) => (r.cost ?? 0) > 0));

export function median(ns: number[]): number {
  if (!ns.length) return 0;
  const s = [...ns].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

/** Student's t, one side 5%, by degrees of freedom (1 to 17: six tasks run three times). */
const T = [6.31, 2.92, 2.35, 2.13, 2.02, 1.94, 1.89, 1.86, 1.83, 1.81, 1.8, 1.78, 1.77, 1.76, 1.75, 1.75, 1.74];

/**
 * How much less `arm` cost than `base` on the same tasks, in percent, and the range the noise leaves open: each run is
 * paired with the other side's run of that task, and the spread of those ratios says how far one lucky run could have
 * carried the result. Null when they share no task.
 */
export function versus(base: ScanRun[], arm: ScanRun[], dollars: boolean): { saves: number; low: number; high: number; /** The average run on each side. */ was: number; now: number } | null {
  const left = new Map<string, ScanRun[]>();
  for (const r of base) left.set(r.task, [...(left.get(r.task) ?? []), r]);
  const logs: number[] = [];
  let a = 0;
  let b = 0;
  for (const r of arm) {
    const other = left.get(r.task)?.shift();
    if (!other) continue;
    const x = Math.max(costOf(r, dollars), 1e-9);
    const y = Math.max(costOf(other, dollars), 1e-9);
    a += x;
    b += y;
    logs.push(Math.log(x / y));
  }
  const n = logs.length;
  if (!n) return null;
  const mean = logs.reduce((t, x) => t + x, 0) / n;
  const sd = n > 1 ? Math.sqrt(logs.reduce((t, x) => t + (x - mean) ** 2, 0) / (n - 1)) : Infinity;
  const half = n > 1 ? (T[Math.min(n - 1, T.length) - 1] * sd) / Math.sqrt(n) : Infinity;
  const pct = (log: number): number => (1 - Math.exp(log)) * 100;
  return { saves: (1 - a / b) * 100, low: pct(mean + half), high: pct(mean - half), was: b / n, now: a / n };
}

type Call = 'worth' | 'same' | 'unsure';
/** Worth a change, plainly not, or too noisy to say yet. */
export function call(base: ScanRun[], arm: ScanRun[], dollars: boolean): { is: Call; saves: number } {
  const v = versus(base, arm, dollars);
  if (!v) return { is: 'unsure', saves: 0 };
  const saves = Math.round(v.saves);
  if (v.saves >= MARGIN && v.low > 0) return { is: 'worth', saves };
  return { is: v.high < MARGIN ? 'same' : 'unsure', saves };
}

const clean = (a: ScanArm, n: number): boolean => a.runs.length >= n && a.runs.every((r) => r.ok);
/** Auto that sent every task to the model its preset's own arm ran on, at the same thinking level, changed nothing: it is not a set of its own. A model nobody named is not known to be the same. */
function idle(a: ScanArm, arms: ScanArm[]): boolean {
  const twin = a.auto ? arms.find((x) => !x.auto && !x.effort && x.preset === a.preset) : undefined;
  return !!twin && a.runs.every((r, i) => {
    const o = twin.runs[Math.min(i, twin.runs.length - 1)];
    return !!r.model && r.model === o?.model && r.level === o.level;
  });
}
/** It ran without saying what it used: there is no cost to compare. */
const blank = (a: Pick<ScanArm, 'runs'>): boolean => a.runs.some((r) => r.unmeasured);

/** How a result with nothing to use came out, for the one line that lists it. */
export function outcome(r: Pick<ScanResult, 'stopped' | 'close' | 'arms' | 'tasks'>): 'stopped' | 'close' | 'failed' | 'unmeasured' | 'nothing' {
  if (r.stopped) return 'stopped';
  if (r.close) return 'close';
  if (!r.arms.some((a) => clean(a, r.tasks))) return 'failed';
  return r.arms.some(blank) ? 'unmeasured' : 'nothing';
}

/**
 * What is kept when a model, or Auto, is tuned again. A run that was cut short does not take the place of a finished
 * one: that stays, with why the new one ended. What was there before a result was used goes along to the next result
 * (`prior`, never `applied`: the new one is not in use), so it can still be put back.
 */
export function rerun<A, T extends { at: number; stopped?: string; applied?: A; prior?: A; cut?: string; cutAt?: number }>(old: T | undefined, next: T): T {
  if (!old) return next;
  if (next.stopped && !old.stopped) return { ...old, cut: next.stopped, cutAt: next.at };
  const before = old.applied ?? old.prior;
  return before ? { ...next, prior: before } : next;
}

export type Judged = Pick<ScanResult, 'pick' | 'verdict' | 'close'> & {
  /** Too close to say, and there are passes left: run these sets again before deciding. */
  again?: string[];
};

/**
 * What the arms say. The first arm is everything on (an agent: as it is). The pick is the cheapest set that passed
 * every task every time, when the saving is at least 5% and stands clear of the noise; everything on itself, when it
 * passed and nothing leaner did; otherwise nothing.
 */
export function judge(arms: ScanArm[], n: number): Judged {
  const base = arms[0];
  const whole = arms.filter((a) => a.runs.length >= n);
  if (!base || base.runs.length < n) return { verdict: 'It ended before the first usage set was through: nothing to compare.' };
  const dollars = inDollars(whole);
  const dull = whole.filter((a) => idle(a, whole));
  const same = dull.length ? ` Auto model sent these tasks to the same model (${dull[0].runs[0]?.model}), so it made no difference here.` : '';
  const name = base.label.toLowerCase();
  const others = whole.filter((a) => a !== base);
  if (!others.length) return { verdict: 'Nothing else was run to compare with.' };
  const best = others.filter((a) => !dull.includes(a) && clean(a, n)).sort((a, b) => perPass(a, n, dollars) - perPass(b, n, dollars))[0];
  const real = others.filter((a) => !dull.includes(a));
  if (!real.length) return { verdict: `${same.trim()} Nothing was changed.` };
  if (!best) {
    const tried = real.map((a) => `${a.label}: ${passed(a)} of ${a.runs.length}`).join(', ');
    if (clean(base, n) && base.preset) return { pick: { arm: base.id, preset: base.preset, saves: 0 }, verdict: `Only ${name} passed every task (${tried}), so this model needs it.${same}` };
    return { verdict: `No ${clean(base, n) ? 'other ' : ''}usage set passed every task (${tried}). Nothing was changed.${same}` };
  }
  const pick = (saves: number): ScanResult['pick'] => ({ arm: best.id, ...(best.preset ? { preset: best.preset } : {}), ...(best.auto ? { auto: true } : {}), saves });
  const c = call(base.runs, best.runs, dollars);
  const by = dollars ? '' : ', by tokens';
  const times = passes(best, n) > 1 ? `, ${passes(best, n)} times each` : '';
  const unknown = blank(base) || blank(best);
  if (unknown && clean(base, n)) return { verdict: `It does not report what it uses, so its cost cannot be compared. Nothing was changed.${same}` };
  if (!clean(base, n)) return { pick: pick(unknown ? 0 : c.saves), verdict: `${best.label} passed all ${n} tasks${times}, and ${name} did not (${passed(base)} of ${base.runs.length}).${same}` };
  if (c.is === 'worth') return { pick: pick(c.saves), verdict: `${best.label} passed all ${n} tasks${times} and cost ${c.saves}% less than ${name}${by}.${same}` };
  if (c.is === 'same') return { verdict: `On these tasks no set was at least ${MARGIN}% cheaper than ${name} (the closest, ${best.label}, cost ${c.saves > 0 ? `${c.saves}% less` : c.saves < 0 ? `${-c.saves}% more` : 'the same'}). Nothing was changed.${same}` };
  if (Math.min(passes(base, n), passes(best, n)) < PASSES) return { verdict: `Too close to call yet: ${best.label} against ${name}.`, again: [base.id, best.id] };
  return { close: true, verdict: `Too close to call: after ${PASSES} passes the difference between ${best.label} and ${name} is still inside the noise. Nothing was changed.${same}` };
}

// ── The cheapest model that works ─────────────────────────────────────────

const forTask = (m: FindModel, ids: string[]): ScanRun[] => m.runs.filter((r) => ids.includes(r.task));
/** Did every one of these tasks at least `times` times, and passed each time. */
export const did = (m: FindModel, ids: string[], times = 1): boolean => {
  const mine = forTask(m, ids);
  return mine.every((r) => r.ok) && ids.every((id) => mine.filter((r) => r.task === id).length >= times);
};

export type Proposed = Pick<FindResult, 'tiers' | 'verdict'> & {
  /** Chosen on one pass so far: run these tasks on it again before it is believed. */
  confirm?: { key: string; tasks: string[] };
};

/**
 * Auto's tiers from what each model passed. Quick: the cheapest that did every easy task. Everyday: the cheapest that
 * did every task, the harder ones included. Both have to do it twice. A tier's present model stays when it passed too
 * and costs about the same.
 *
 * Hard is not decided by price: six small tasks cannot show that a cheap model is good enough for the hardest work.
 * It changes only when its model is missing or failed here, and then to the dearest that did everything.
 */
export function propose(models: FindModel[], easy: string[], all: string[], now: Partial<Record<Tier, string>>): Proposed {
  const priced = (m: FindModel): boolean => m.runs.every((r) => r.cost !== null);
  // One that passed nothing may never have been asked anything: its zeros are no price.
  const some = models.some((m) => priced(m) && m.runs.some((r) => r.ok));
  // A model with no known price can't be ranked against one that has one. With no price anywhere, time decides.
  const field = some ? models.filter(priced) : models;
  const left = some ? models.filter((m) => !priced(m)) : [];
  const avg = (m: FindModel, ids: string[], f: (r: ScanRun) => number): number => {
    const mine = forTask(m, ids);
    return mine.reduce((t, r) => t + f(r), 0) / Math.max(1, mine.length);
  };
  const usd = (m: FindModel, ids: string[]): number => (some ? avg(m, ids, (r) => r.cost ?? 0) : 0);
  const ms = (m: FindModel, ids: string[]): number => avg(m, ids, (r) => r.ms);
  const cheapest = (ids: string[], tier: Tier): FindModel | undefined => {
    const ok = field.filter((m) => did(m, ids)).sort((a, b) => usd(a, ids) - usd(b, ids) || ms(a, ids) - ms(b, ids));
    const cur = ok.find((m) => m.key === now[tier]);
    // Free or unpriced: a fifth faster is worth a change, less is not. Priced: the scan's own margin.
    const near = (m: FindModel): boolean => (usd(ok[0], ids) > 0 ? usd(m, ids) <= usd(ok[0], ids) * (1 + MARGIN / 100) : usd(m, ids) === 0 && ms(m, ids) <= ms(ok[0], ids) * 1.2);
    return cur && near(cur) ? cur : ok[0];
  };
  const quick = cheapest(easy, 'small');
  const every = cheapest(all, 'normal');
  if (every && !did(every, all, 2)) return { tiers: {}, verdict: '', confirm: { key: every.key, tasks: all } };
  if (quick && !did(quick, easy, 2)) return { tiers: {}, verdict: '', confirm: { key: quick.key, tasks: easy } };

  const tiers: Partial<Record<Tier, string>> = {};
  if (quick && quick.key !== now.small) tiers.small = quick.key;
  if (every && every.key !== now.normal) tiers.normal = every.key;
  const top = models.find((m) => m.key === now.hard);
  if (every && (!now.hard || (top && !did(top, all)))) {
    const best = field.filter((m) => did(m, all)).sort((a, b) => usd(b, all) - usd(a, all))[0] ?? every;
    if (best.key !== now.hard) tiers.hard = usd(best, all) > 0 ? best.key : every.key;
  }
  const by = some ? (field.some((m) => usd(m, all) > 0) ? 'cheapest' : 'fastest') : 'fastest';
  const says = [
    every ? `${every.label} is the ${by} that passed all ${all.length} tasks twice: everyday work.` : `None passed all ${all.length} tasks: everyday work stays as it is.`,
    quick ? (quick === every ? 'It is also the pick for quick messages.' : `${quick.label} is the ${by} that passed the ${easy.length} easy ones twice: quick messages.`) : 'None passed even the easy ones.',
    tiers.hard ? `${field.find((m) => m.key === tiers.hard)!.label} takes hard work, because ${now.hard ? 'the model there failed a task' : 'nothing usable was there'}.` : 'Hard work keeps its model: six small tasks cannot show that a cheaper one is good enough for it.',
    ...(left.length ? [`Left out of the ranking, no price known: ${left.map((m) => m.label).join(', ')}.`] : []),
  ];
  return { tiers, verdict: says.join(' ') };
}

/** Auto's tiers with the picks first: what was there stays behind them as backups. */
export function withPicks(r: RoutingSettings, agent: string | undefined, picks: Partial<Record<Tier, string>>): Pick<RoutingSettings, 'tiers' | 'agents'> {
  const tiers = { ...r.tiers };
  if (agent) {
    const own = Object.fromEntries(Object.entries(picks).map(([t, k]) => [t, k.slice(k.indexOf('::') + 2)])) as Partial<Record<Tier, string>>;
    return { tiers, agents: { ...(r.agents ?? {}), [agent]: { ...(r.agents?.[agent] ?? {}), ...own } } };
  }
  for (const [t, k] of Object.entries(picks) as Array<[Tier, string]>) tiers[t] = [k, ...(r.tiers[t] ?? []).filter((x) => x !== k)];
  return { tiers, agents: r.agents };
}
/** The figures a result is shown with: what one task cost on each side, from the very runs the percentage was worked out on. Null when there is no saving to show. */
export function shown(r: Pick<ScanResult, 'arms' | 'base' | 'pick' | 'tasks'>): { was: number; now: number; saves: number; dollars: boolean; from: string; to: string; ok: number; runs: number } | null {
  const base = r.arms.find((a) => a.id === r.base);
  const best = r.arms.find((a) => a.id === r.pick?.arm);
  if (!r.pick || r.pick.saves <= 0 || !base || !best || base === best) return null;
  const dollars = inDollars(r.arms.filter((a) => a.runs.length >= r.tasks));
  const v = versus(base.runs, best.runs, dollars);
  if (!v || v.saves <= 0) return null;
  return { was: v.was, now: v.now, saves: Math.round(v.saves), dollars, from: base.label, to: best.label, ok: passed(best), runs: best.runs.length };
}
/**
 * A tuned Auto in one figure: everyday work on the model it goes to now, against the dearest model that did the same
 * tasks. Dollars only (tokens of two models do not compare), and only when the everyday model passed everything.
 */
export function shownAuto(f: Pick<FindResult, 'models' | 'chose' | 'stopped'>): NonNullable<ReturnType<typeof shown>> | null {
  const to = f.models.find((m) => m.key === f.chose?.normal);
  if (f.stopped || !to || !to.runs.length || passed(to) !== to.runs.length || !inDollars(f.models)) return null;
  const ids = [...new Set(to.runs.map((r) => r.task))];
  const cost = (m: FindModel): number => perPass({ runs: m.runs }, 1, true);
  const from = f.models.filter((m) => m !== to && ids.every((id) => m.runs.some((r) => r.task === id))).sort((a, b) => cost(b) - cost(a))[0];
  const v = from && versus(from.runs, to.runs, true);
  if (!v || Math.round(v.saves) < MARGIN) return null;
  return { was: v.was, now: v.now, saves: Math.round(v.saves), dollars: true, from: from.label, to: to.label, ok: passed(to), runs: to.runs.length };
}
