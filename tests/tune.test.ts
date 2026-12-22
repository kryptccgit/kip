// The usage scan: what its runs mean (shared/tune.ts), and that each task has exactly the one right answer it checks for.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { call, effortFor, judge, oneLower, outcome, propose, rerun, runsOn, settle, shown, versus, withPicks } from '../shared/tune';
import { agentLabel } from '../shared/modelNames';
import { outage } from '../shared/outage';
import { apiError } from '../electron/runnerlogic';
import { EASY, HARDER, lay, quoteAnswer, sizeOf } from '../electron/scantasks';
import { DEFAULT_ROUTING, KIP, type FindModel, type ScanArm, type ScanRun, type Settings, type ThreadMeta } from '../shared/types';

const run = (task: string, cost: number | null, ok = true, ms = 1000, model = 'm'): ScanRun => ({ task, ok, model, input: 0, output: 0, cacheRead: 0, cacheWrite: 1000 * (cost ?? 1), cost, ms });
const T3 = ['a', 'b', 'c'];
const arm = (id: string, costs: number[], over: Partial<ScanArm> = {}): ScanArm => ({ id, label: id, preset: id as ScanArm['preset'], auto: false, runs: costs.map((c, i) => run(T3[i % 3], c)), ...over });

test('a clear saving is picked after one pass', () => {
  // The figures of the real Sonnet scan of 2026-12-18: 47%, 81% and 78% less.
  const j = judge([arm('full', [0.1, 0.15, 0.16]), arm('saver', [0.053, 0.0285, 0.035])], 3);
  assert.equal(j.pick?.preset, 'saver');
  assert.equal(j.again, undefined);
});

test('a saving that could be luck is run again, and after three passes is called a tie', () => {
  const full = [0.1, 0.1, 0.1];
  const lean = [0.07, 0.12, 0.08];
  assert.deepEqual(judge([arm('full', full), arm('saver', lean)], 3).again, ['full', 'saver']);
  const j = judge([arm('full', [...full, ...full, ...full]), arm('saver', [...lean, 0.13, 0.07, 0.09, 0.08, 0.12, 0.09])], 3);
  assert.equal(j.pick, undefined);
  assert.equal(j.close, true);
});

test('a small saving that holds up over three passes is picked, and one under 5% is not', () => {
  const full = [0.1, 0.2, 0.3, 0.1, 0.2, 0.3, 0.1, 0.2, 0.3];
  assert.equal(judge([arm('full', full), arm('saver', full.map((x, i) => x * (0.88 + (i % 3) * 0.01)))], 3).pick?.saves, 11);
  const j = judge([arm('full', full), arm('saver', full.map((x) => x * 0.98))], 3);
  assert.equal(j.pick, undefined);
  assert.equal(j.again, undefined, 'plainly the same: no more runs');
});

test('a set that failed once is never picked, and everything on is kept when only it passed', () => {
  const bad = arm('saver', [0.01, 0.01, 0.01]);
  bad.runs[1].ok = false;
  const j = judge([arm('full', [0.1, 0.1, 0.1]), bad], 3);
  assert.deepEqual(j.pick, { arm: 'full', preset: 'full', saves: 0 });
  // An agent has no presets: nothing to keep.
  assert.equal(judge([arm('own', [1, 1, 1], { preset: undefined }), { ...bad, auto: true, preset: undefined }], 3).pick, undefined);
});

test('nothing passed, or it ended early: no pick', () => {
  const a = arm('full', [1, 1, 1]);
  const b = arm('saver', [1, 1, 1]);
  a.runs[0].ok = b.runs[0].ok = false;
  assert.equal(judge([a, b], 3).pick, undefined);
  assert.equal(judge([arm('full', [1, 1])], 3).pick, undefined);
});

test('Auto that landed on the same model is not a set of its own', () => {
  const j = judge([arm('full', [1, 1, 1]), arm('saver', [0.3, 0.3, 0.31]), arm('auto', [0.1, 0.1, 0.1], { preset: 'saver', auto: true })], 3);
  assert.equal(j.pick?.arm, 'saver');
});

test('one run says nothing about the noise, and free runs are compared by tokens', () => {
  assert.equal(call([run('a', 1)], [run('a', 0.1)], true).is, 'unsure');
  const free = (f: number): ScanRun[] => T3.map((t) => ({ ...run(t, 0), cacheWrite: 1000 * f }));
  assert.equal(judge([{ ...arm('full', []), runs: free(10) }, { ...arm('saver', []), runs: free(4) }], 3).pick?.saves, 60);
  assert.equal(versus([run('a', 1)], [run('b', 1)], true), null);
});

const meta = (over: Partial<ThreadMeta> = {}): ThreadMeta => ({ projectId: 'p', provider: 'claude', model: 'x', effort: 'high', ...over }) as ThreadMeta;
const S = { defaultEffort: 'high', tuned: { 'claude::x': { preset: 'saver', at: 1, saves: 60, effort: 'medium' }, 'srv::y': { preset: 'lean', at: 1, saves: 20 } } } as unknown as Settings;

test('a conversation settles on its model once and keeps it', () => {
  assert.equal(settle(meta(), S), 'saver');
  assert.equal(settle(meta({ provider: 'srv', model: 'y' }), S), 'lean');
  assert.equal(settle(meta({ model: 'other' }), S), null);
  assert.equal(settle(meta({ sessionId: 's', tuned: null }), S), null, 'a scan later does not reach it');
  assert.equal(settle(meta({ sessionId: 's', tuned: 'lean' }), S), 'lean', 'nor does another result');
  assert.equal(settle(meta({ sessionId: 's' }), S), null, 'began before this existed');
  assert.equal(settle(meta({ projectId: KIP }), S), null);
  assert.equal(settle(meta({ scan: {} }), S), null);
});

test('an empty thread takes the effort of the model it moves to, unless one was picked', () => {
  assert.equal(effortFor(S, 'srv::y', 'claude::x', 'high'), 'medium');
  assert.equal(effortFor(S, 'claude::x', 'srv::y', 'medium'), 'high');
  assert.equal(effortFor(S, 'claude::x', 'srv::y', 'max'), 'max');
  assert.equal(oneLower('high'), 'medium');
  assert.equal(oneLower('low'), null);
});

const EZ = ['e1', 'e2'];
const ALL = [...EZ, 'h1'];
const model = (key: string, cost: number | null, over: { fails?: string[]; times?: number; ms?: number } = {}): FindModel => ({
  key,
  label: key,
  runs: Array.from({ length: over.times ?? 2 }, () => ALL.filter((t) => t !== 'h1' || !over.fails?.some((f) => EZ.includes(f))).map((t) => run(t, cost, !over.fails?.includes(t), over.ms))).flat(),
});

test('quick goes to the cheapest that does easy tasks, everyday to the cheapest that does them all', () => {
  const p = propose([model('big', 5), model('mid', 2), model('tiny', 0.5, { fails: ['h1'] }), model('toy', 0.1, { fails: ['e1'] })], EZ, ALL, { small: 'big', normal: 'big', hard: 'big' });
  assert.deepEqual(p.tiers, { small: 'tiny', normal: 'mid' });
});

test('a pick on one pass has to be confirmed first', () => {
  assert.deepEqual(propose([model('big', 5), model('mid', 2, { times: 1 })], EZ, ALL, {}).confirm, { key: 'mid', tasks: ALL });
});

test('hard work moves only off a model that failed or is not there', () => {
  assert.equal(propose([model('big', 5), model('mid', 2)], EZ, ALL, { hard: 'elsewhere' }).tiers.hard, undefined);
  assert.equal(propose([model('big', 5), model('mid', 2), model('old', 9, { fails: ['h1'] })], EZ, ALL, { hard: 'old' }).tiers.hard, 'big');
  assert.equal(propose([model('big', 5), model('mid', 2)], EZ, ALL, {}).tiers.hard, 'big');
});

test('what a tier has stays when it is about as cheap; no price leaves a model out; all free goes by time', () => {
  assert.deepEqual(propose([model('a', 1), model('b', 1.03)], EZ, ALL, { small: 'b', normal: 'b', hard: 'b' }).tiers, {});
  const p = propose([model('a', 1), model('b', null)], EZ, ALL, { hard: 'a' });
  assert.equal(p.tiers.normal, 'a');
  assert.match(p.verdict, /no price known: b/);
  assert.equal(propose([model('slow', 0, { ms: 9000 }), model('fast', 0, { ms: 2000 })], EZ, ALL, { hard: 'slow' }).tiers.normal, 'fast');
  assert.deepEqual(propose([model('a', 1, { fails: ['e1'] }), model('b', 2, { fails: ['e2'] })], EZ, ALL, { small: 'a', normal: 'a', hard: 'z' }).tiers, {});
});

test('picks go first and what was there stays behind as backups; an agent keeps to its own list', () => {
  const r = withPicks(DEFAULT_ROUTING, undefined, { normal: 'srv::y' });
  assert.deepEqual(r.tiers.normal, ['srv::y', ...DEFAULT_ROUTING.tiers.normal]);
  assert.deepEqual(r.tiers.hard, DEFAULT_ROUTING.tiers.hard);
  assert.deepEqual(withPicks(DEFAULT_ROUTING, 'codex', { small: 'codex::mini' }), { tiers: DEFAULT_ROUTING.tiers, agents: { codex: { small: 'mini' } } });
});

// ── Agents ──
const own = (over: Partial<ScanRun>, cost: number | null = 1): ScanArm => arm('own', [], { preset: undefined, label: 'As it is', runs: T3.map((t) => ({ ...run(t, cost), ...over })) });
const auto = (over: Partial<ScanRun>, cost: number | null = 1): ScanArm => ({ ...own(over, cost), id: 'auto', label: 'Auto model', auto: true });

test('Auto that moved only the thinking level is a set of its own; one that moved nothing says just that', () => {
  assert.equal(judge([own({ level: 'high' }), auto({ level: 'low' }, 0.4)], 3).pick?.auto, true);
  const j = judge([own({ level: 'high' }), auto({ level: 'high' }, 0.4)], 3);
  assert.equal(j.pick, undefined);
  assert.match(j.verdict, /^Auto model sent these tasks to the same model \(m\)/);
  assert.doesNotMatch(j.verdict, /passed every task/);
});

test('an agent that does not say what it used is not compared by cost', () => {
  const quiet = { unmeasured: true, cacheWrite: 0 };
  const arms = [own({ ...quiet, model: 'a' }, null), auto({ ...quiet, model: 'b' }, null)];
  assert.match(judge(arms, 3).verdict, /does not report what it uses/);
  assert.equal(outcome({ arms, tasks: 3 }), 'unmeasured');
  // Nor is it called the same model when nobody named one.
  assert.match(judge([own({ ...quiet, model: '' }, null), auto({ ...quiet, model: '' }, null)], 3).verdict, /does not report/);
  // One that failed before it was asked anything has a zero that is no price: the others still go by time.
  const slow = model('slow', null, { ms: 9000 });
  assert.equal(propose([slow, model('fast', null, { ms: 2000 }), model('dead', 0, { fails: EZ })], EZ, ALL, {}).tiers.normal, 'fast');
});

test('how a result with no pick is listed', () => {
  const bad = arm('full', [1, 1, 1]);
  bad.runs[0].ok = false;
  assert.equal(outcome({ arms: [bad], tasks: 3 }), 'failed');
  assert.equal(outcome({ arms: [bad], tasks: 3, stopped: 'x' }), 'stopped');
  assert.equal(outcome({ arms: [arm('full', [1, 1, 1])], tasks: 3, close: true }), 'close');
  assert.equal(outcome({ arms: [arm('full', [1, 1, 1])], tasks: 3 }), 'nothing');
});

test('tuning again never loses a finished result or what was there before it', () => {
  type R = { at: number; stopped?: string; applied?: string; prior?: string; cut?: string; cutAt?: number };
  const good: R = { at: 1, applied: 'before' };
  const cut = rerun<string, R>(good, { at: 2, stopped: 'You stopped it.' });
  assert.deepEqual(cut, { at: 1, applied: 'before', cut: 'You stopped it.', cutAt: 2 });
  const next = rerun<string, R>(cut, { at: 3 });
  assert.deepEqual(next, { at: 3, prior: 'before' });
  assert.deepEqual(rerun<string, R>(next, { at: 4 }), { at: 4, prior: 'before' });
  assert.deepEqual(rerun<string, R>({ at: 1, stopped: 'x' }, { at: 2, stopped: 'y' }), { at: 2, stopped: 'y' });
});

test('a tune opens on what threads really run on', () => {
  const P = [
    { id: 'claude', kind: 'claude', enabled: true },
    { id: 'codex', kind: 'acp', enabled: true },
    { id: 'off', kind: 'acp', enabled: false },
    { id: 'ollama', kind: 'endpoint', local: true, enabled: true, models: ['big:30b', 'small:3b'] },
    { id: 'lms', kind: 'endpoint', local: true, enabled: true, models: ['one'] },
    { id: 'free', kind: 'endpoint', enabled: true, models: ['auto', 'a'] },
  ];
  const s = (over: object, routing: object = {}): Settings => ({ defaultProvider: 'claude', defaultModel: 'mine', routing: { ...DEFAULT_ROUTING, enabled: true, newThreads: true, ...routing }, ...over }) as unknown as Settings;
  assert.equal(runsOn(s({}), P), DEFAULT_ROUTING.tiers.normal[0]);
  assert.equal(runsOn(s({}, { newThreads: false }), P), 'claude::mine');
  assert.equal(runsOn(s({ defaultProvider: 'codex', defaultModel: 'gpt' }), P), 'codex::');
  assert.ok(runsOn(s({ defaultProvider: 'off' }), P).startsWith('claude::'));
  assert.equal(runsOn(s({ defaultProvider: 'ollama', defaultModel: 'small:3b' }), P), 'ollama::big:30b');
  // Nothing to sort there: a new thread stays on it, Claude signed in or not.
  assert.equal(runsOn(s({ defaultProvider: 'lms', defaultModel: 'one' }), P), 'lms::one');
  assert.equal(runsOn(s({ defaultProvider: 'free', defaultModel: 'auto' }), P), 'free::auto');
  // The person's own tiers, less what cannot answer.
  const mine = { tiers: { ...DEFAULT_ROUTING.tiers, normal: ['claude::x', 'ollama::small:3b'] } };
  assert.equal(runsOn(s({ claudeOut: true }, mine), P), 'ollama::small:3b');
  // A thread: its agent on Auto too, its own model off Auto.
  assert.equal(runsOn(s({}), P, { provider: 'codex', model: 'gpt', auto: true }), 'codex::');
  assert.equal(runsOn(s({}), P, { provider: 'ollama', model: 'small:3b' }), 'ollama::small:3b');
});

test('a limit or a refused key is told from a wrong answer', () => {
  assert.equal(outage("You've hit your usage limit"), 'limit');
  assert.equal(outage('API Error: 429 too many requests'), 'limit');
  assert.equal(outage('Not logged in · Please run /login'), 'reach');
  assert.equal(outage('connect ECONNREFUSED 127.0.0.1:11434'), 'reach');
  assert.equal(outage('Hit the turn limit.'), null);
  assert.equal(outage('error max turns'), null);
  assert.equal(outage("You've hit your session limit · resets 3pm"), 'limit');
  // The app's own words for a service's error, which carry no code.
  for (const c of ['rate_limit', 'billing_error', 'overloaded', 'server_error']) assert.equal(outage(apiError(c)), 'limit', c);
  for (const c of ['authentication_failed', 'model_not_found', 'account_on_hold', 'verification_required', 'oauth_org_not_allowed']) assert.equal(outage(apiError(c)), 'reach', c);
  for (const c of ['invalid_request', 'max_output_tokens']) assert.equal(outage(apiError(c)), null, c);
});

test('two models of one agent have two names', () => {
  const listed = [{ value: 'sol', name: 'GPT-6.2 Sol' }, { value: 'opencode/big-pickle', name: 'OpenCode / Big Pickle' }];
  assert.equal(agentLabel('Codex', 'sol', listed), 'Codex GPT-6.2 Sol');
  assert.equal(agentLabel('Codex', 'luna', listed), 'Codex luna');
  assert.equal(agentLabel('OpenCode', 'opencode/big-pickle', listed), 'OpenCode Big Pickle');
  assert.equal(agentLabel('Codex', ''), 'Codex');
});

// ── The tasks ──
const tmp = (): string => fs.mkdtempSync(path.join(process.env.KRYPT_TEST_TMP!, 'scan-'));
const byId = (id: string) => [...EASY, ...HARDER].find((t) => t.id === id)!;
const edit = (dir: string, f: string, fn: (s: string) => string): void => fs.writeFileSync(path.join(dir, f), fn(fs.readFileSync(path.join(dir, f), 'utf8')));
const load = createRequire(import.meta.url);

test('no task passes untouched, and laying the files again undoes what a run did', () => {
  const dir = tmp();
  lay(dir, [...EASY, ...HARDER]);
  for (const t of [...EASY, ...HARDER]) assert.ok(t.check(dir), t.id);
  fs.writeFileSync(path.join(dir, 'answer.txt'), '17');
  assert.equal(byId('lookup').check(dir), null);
  lay(dir, EASY);
  assert.equal(byId('lookup').check(dir), 'no answer.txt');
  for (const t of HARDER) assert.ok(sizeOf(t).whole > 500 && sizeOf(t).lines > 10, t.id);
});

test('rename: right passes; the look-alikes, the quoted text or a missed file fail', () => {
  const dir = tmp();
  const good = (): void => {
    lay(dir, HARDER);
    for (const f of ['orders', 'cart', 'invoice', 'stats', 'index']) edit(dir, `shop/${f}.js`, (s) => s.replace(/(?<!')\bcalcTotal\b(?!')/g, 'orderTotal'));
  };
  good();
  assert.equal(byId('rename').check(dir), null);
  assert.deepEqual(load(path.join(dir, 'shop/index.js')).report([{ lines: [{ cents: 5, qty: 2 }] }]), { count: 1, cents: 10, top: 10 }, 'the wanted result still runs');
  edit(dir, 'shop/points.js', (s) => s.replaceAll('calcTotal', 'orderTotal'));
  assert.match(byId('rename').check(dir)!, /points/);
  good();
  edit(dir, 'shop/cart.js', (s) => s.replace("'calcTotal'", "'orderTotal'"));
  assert.match(byId('rename').check(dir)!, /cart/);
});

test('trace: the answer is what the files really return', () => {
  const dir = tmp();
  lay(dir, HARDER);
  const { quote } = load(path.join(dir, 'quote/quote.js'));
  assert.equal(quote({ sku: 'B-204', qty: 37, region: 'north', member: true }), quoteAnswer());
  fs.writeFileSync(path.join(dir, 'quote/answer.txt'), `${quoteAnswer()}\n`);
  assert.equal(byId('trace').check(dir), null);
  fs.writeFileSync(path.join(dir, 'quote/answer.txt'), String(quoteAnswer() - 1250));
  assert.equal(byId('trace').check(dir), 'the wrong answer');
});

test('audit: exactly one of the forty functions differs from its rule, and it is the one checked for', () => {
  const dir = tmp();
  lay(dir, HARDER);
  const fns = load(path.join(dir, 'rules/rules.js'));
  const wrong: number[] = [];
  for (const line of fs.readFileSync(path.join(dir, 'rules/rules.md'), 'utf8').split('\n')) {
    const m = /^(\d+)\. An account with (?:(\d+) or (more|fewer)|(more|fewer) than (\d+)) /.exec(line);
    if (!m) continue;
    const n = Number(m[2] ?? m[5]);
    const says = (x: number): boolean => (m[2] ? (m[3] === 'more' ? x >= n : x <= n) : m[4] === 'more' ? x > n : x < n);
    if ([n - 1, n, n + 1].some((x) => says(x) !== fns[`rule${m[1]}`](x))) wrong.push(Number(m[1]));
  }
  assert.equal(wrong.length, 1);
  fs.writeFileSync(path.join(dir, 'rules/answer.txt'), String(wrong[0]));
  assert.equal(byId('audit').check(dir), null);
});
test('the picture of a result agrees with its percentage, and there is none without a saving', () => {
  const arms = [arm('full', [0.4, 0.4, 0.46]), arm('saver', [0.17, 0.17, 0.17])];
  const pick = judge(arms, 3).pick;
  const s = shown({ arms, base: 'full', pick, tasks: 3 })!;
  assert.equal(s.saves, pick!.saves);
  assert.equal(Math.round((1 - s.now / s.was) * 100), s.saves);
  assert.ok(Math.abs(s.was - 0.42) < 1e-9 && Math.abs(s.now - 0.17) < 1e-9 && s.dollars);
  assert.deepEqual([s.ok, s.runs], [3, 3]);
  assert.equal(shown({ arms, base: 'full', pick: { arm: 'full', preset: 'full', saves: 0 }, tasks: 3 }), null);
  assert.equal(shown({ arms, base: 'full', tasks: 3 }), null);
});
