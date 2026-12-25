// What is out and until when: shared/out.ts, the breaker that holds the marks, and free rotation on top of it.
import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import * as breaker from '../electron/breaker';
import * as freerotate from '../electron/freerotate';
import { markFor, scopeOf, whyOf, type Mark } from '../shared/out';
import { ranOut } from '../shared/outage';
import type { ThreadMeta } from '../shared/types';

const MIN = 60_000;
const DAY = 24 * 60 * MIN;
const now = 10 * DAY;
const free = (value: string) => ({ value, name: value, free: true });
let settings: Record<string, unknown>;
const list = [
  { id: 'claude', kind: 'claude', enabled: true },
  { id: 'codex', kind: 'acp', enabled: true, command: 'codex' },
  { id: 'opencode', kind: 'acp', enabled: true, command: 'opencode' },
  { id: 'or', kind: 'endpoint', enabled: true },
];
(globalThis as { __fake?: unknown }).__fake = { './store': { settings: () => settings, provider: (id: string) => list.find((p) => p.id === id), providers: () => list } };
beforeEach(() => {
  settings = { failover: [], agentModels: { opencode: { models: [free('a/x-free'), free('a/y-free'), free('a/z-free'), { value: 'a/paid', name: 'paid' }] } } };
  for (const p of list) breaker.clear(p.id);
});
const mins = (m: Mark | null): number => Math.round(((m?.until ?? 0) - Date.now()) / MIN);

test('a known end survives a refusal without a time, whatever that one was about', () => {
  const had = markFor(undefined, 'claude', 'limit', now + 3 * DAY, now);
  for (const why of ['limit', 'rate', 'credit'] as const) assert.equal(markFor(had, 'claude', why, null, now).until, now + 3 * DAY, why);
  // Also when it ends before the guess would: it is the better word.
  const soon = markFor(undefined, 'claude', 'limit', now + 5 * MIN, now);
  assert.deepEqual([markFor(soon, 'claude', 'limit', null, now).until, markFor(soon, 'claude', 'limit', null, now).guess], [now + 5 * MIN, undefined]);
  // Once it has passed it holds nothing.
  assert.equal(markFor(had, 'claude', 'limit', null, now + 4 * DAY).guess, true);
});
test('of two known ends the later one stands, and a known end replaces a guess', () => {
  const near = markFor(undefined, 'k', 'limit', now + 60 * MIN, now);
  assert.equal(markFor(near, 'k', 'limit', now + DAY, now).until, now + DAY);
  assert.equal(markFor(markFor(near, 'k', 'limit', now + DAY, now), 'k', 'limit', now + 60 * MIN, now).until, now + DAY);
  const guess = markFor(undefined, 'k', 'limit', null, now);
  assert.deepEqual(markFor(guess, 'k', 'limit', now + 10 * MIN, now), { key: 'k', why: 'limit', until: now + 10 * MIN });
});
test('how long, and what: busy marks one model for two minutes, no credit the account for six hours', () => {
  assert.equal(markFor(undefined, 'k', 'rate', null, now).until, now + 2 * MIN);
  assert.equal(markFor(undefined, 'k', 'overloaded', null, now).until, now + 2 * MIN);
  assert.equal(markFor(undefined, 'k', 'limit', null, now).until, now + 30 * MIN);
  assert.deepEqual(markFor(undefined, 'k', 'credit', null, now), { key: 'k', why: 'credit', until: now + 6 * 60 * MIN, guess: true });
  assert.equal(scopeOf('or', 'm1', 'rate'), 'or::m1');
  assert.equal(scopeOf('or', 'm1', 'overloaded'), 'or::m1');
  assert.equal(scopeOf('or', 'm1', 'credit'), 'or');
  assert.equal(scopeOf('claude', 'opus', 'limit', 'five_hour'), 'claude');
  assert.equal(scopeOf('claude', 'opus', 'limit', 'seven_day_opus'), 'claude::opus');
  assert.equal(scopeOf('opencode', 'a/x-free', 'limit', undefined, true), 'opencode::a/x-free');
  assert.equal(scopeOf('codex', '', 'rate'), 'codex');
});
test('a trailing :: is one key', () => {
  breaker.mark('codex::', 'limit');
  assert.equal(breaker.outOf('codex', 'any')?.key, 'codex');
  assert.equal(breaker.outOf('codex', '')?.key, 'codex');
  assert.deepEqual(breaker.list().map((m) => m.key), ['codex']);
});
test('the account and one of its models both out: the one that ends last', () => {
  breaker.mark('claude', 'limit', Date.now() + 60 * MIN);
  breaker.mark('claude::opus', 'limit', Date.now() + DAY);
  assert.equal(breaker.outOf('claude', 'opus')?.key, 'claude::opus');
  assert.equal(breaker.outOf('claude', 'sonnet')?.key, 'claude');
});
test('the setting only decides whether unattended work is held', () => {
  settings.breaker = false;
  breaker.mark('codex', 'limit');
  assert.ok(breaker.outOf('codex', 'gpt'));
  assert.equal(breaker.blocked('codex', 'gpt'), null);
  settings.breaker = true;
  assert.ok(breaker.blocked('codex', 'gpt'));
});
test('a backup that works lets unattended work start, another agent only when asked for', () => {
  breaker.mark('claude', 'limit');
  settings.failover = ['codex::'];
  assert.ok(breaker.blocked('claude', 'opus'));
  assert.equal(breaker.blocked('claude', 'opus', { agents: true }), null);
  breaker.mark('codex', 'limit');
  assert.ok(breaker.blocked('claude', 'opus', { agents: true }));
  // An agent moves to a model server too.
  settings.failover = ['or::m1'];
  assert.equal(breaker.blocked('codex', 'gpt'), null);
  breaker.mark('or::m1', 'rate');
  assert.ok(breaker.blocked('codex', 'gpt'));
  // Its own other models are no way out of its limit.
  settings.failover = ['codex::other'];
  assert.ok(breaker.blocked('codex', 'gpt', { agents: true }));
});
test('a row says whether unattended work on it is really held', () => {
  const rows = (): unknown[] => breaker.list().map((m) => [m.key, m.why, m.held]);
  breaker.mark('claude::opus', 'overloaded');
  assert.deepEqual(rows(), [['claude::opus', 'overloaded', true]]);
  settings.failover = ['or::m1'];
  assert.deepEqual(rows(), [['claude::opus', 'overloaded', false]]);
  breaker.mark('or', 'credit');
  assert.deepEqual(rows(), [['claude::opus', 'overloaded', true], ['or', 'credit', true]]);
  settings.breaker = false;
  assert.deepEqual(rows(), [['claude::opus', 'overloaded', false], ['or', 'credit', false]]);
});
test('a resting free model is not listed, tells nobody and holds nothing back', () => {
  let told = 0;
  breaker.init(() => void told++);
  breaker.mark('opencode::a/x-free', 'limit', null, { free: true });
  assert.ok(breaker.outOf('opencode', 'a/x-free'));
  assert.deepEqual([breaker.list().length, told, breaker.blocked('opencode', 'a/x-free')], [0, 0, null]);
  breaker.clear('opencode', 'a/x-free');
  assert.deepEqual([breaker.outOf('opencode', 'a/x-free'), told], [null, 0]);
  // Out with nowhere to go is another matter, also on top of a rest.
  breaker.mark('opencode::a/x-free', 'limit', Date.now() + DAY, { free: true });
  breaker.mark('opencode::a/x-free', 'limit');
  assert.ok(breaker.blocked('opencode', 'a/x-free'));
  assert.equal(breaker.blocked('opencode', 'a/paid'), null);
  breaker.init(() => undefined);
});
test('a good turn clears the account and that model, not another one', () => {
  breaker.mark('claude', 'limit');
  breaker.mark('claude::opus', 'limit');
  breaker.mark('claude::sonnet', 'rate');
  breaker.clear('claude', 'sonnet');
  assert.deepEqual(breaker.list().map((m) => m.key), ['claude::opus']);
});
test('what was saved comes back, also from an older file', () => {
  breaker.restore([
    { key: 'claude', why: 'usage limit', until: Date.now() + DAY },
    { key: 'codex::', why: 'limit', until: Date.now() + DAY, guess: true, text: 'usage limit' },
    { key: 'or', why: 'credit', until: Date.now() - 1 },
  ]);
  assert.deepEqual(breaker.list().map((m) => [m.key, m.why, m.text, m.guess]), [['claude', 'limit', 'usage limit', undefined], ['codex', 'limit', 'usage limit', true]]);
});

const on = (model: string): ThreadMeta => ({ id: 't', provider: 'opencode', model }) as ThreadMeta;
test('two threads refused on one free model say nothing about the others, two models do', () => {
  freerotate.freeLimit('opencode', 'a/x-free');
  freerotate.freeLimit('opencode', 'a/x-free');
  const done = new Set(['opencode::a/x-free']);
  assert.equal(freerotate.next(on('a/x-free'), done, false), 'opencode::a/y-free');
  assert.equal(freerotate.resting('opencode::a/y-free'), false);
  freerotate.freeLimit('opencode', 'a/y-free');
  assert.equal(freerotate.next(on('a/y-free'), done, false), null);
  assert.equal(mins(breaker.outOf('opencode', 'a/z-free')), 30);
  // The agent's paid models go on.
  assert.equal(breaker.outOf('opencode', 'a/paid'), null);
});
test('a whole allowance used up rests every free model at once', () => {
  freerotate.freeLimit('opencode', 'a/z-free', true);
  assert.deepEqual(['a/x-free', 'a/y-free', 'a/z-free'].map((m) => freerotate.resting(`opencode::${m}`)), [true, true, true]);
});
test('nowhere left: the thread looks again when the first rest ends', () => {
  for (const [m, min] of [['x', 50], ['y', 20], ['z', 90]] as const) freerotate.rest(`opencode::a/${m}-free`, 'limit', Date.now() + min * MIN);
  assert.equal(Math.round((freerotate.wake(on('a/x-free'), false)! - Date.now()) / MIN), 20);
  assert.equal(freerotate.wake(on('a/paid'), false), null);
});

test('what ran out, from what the service said', () => {
  assert.equal(ranOut('Something else broke'), null);
  assert.equal(ranOut("You've hit your usage limit."), 'usage limit');
  assert.equal(ranOut('Your credit balance is too low'), 'out of credits');
  assert.equal(ranOut('429 too many requests'), 'rate limited');
  assert.equal(ranOut('Overloaded'), 'overloaded');
  assert.equal(ranOut('API Error: 529 try later'), 'overloaded');
  // A plan's limit that comes as a plain rate limit: its own words say more.
  assert.equal(ranOut("You've hit your limit · resets 3pm", 'rate limit'), 'usage limit');
  assert.equal(ranOut('API Error: 429', 'rate limit'), 'rate limit');
  assert.equal(ranOut('Credit balance is too low', 'billing error'), 'billing error');
  assert.deepEqual(['usage limit', 'billing error', 'out of credits', 'rate limit', 'rate limited', 'overloaded'].map(whyOf), ['limit', 'credit', 'credit', 'rate', 'rate', 'overloaded']);
});
