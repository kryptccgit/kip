// Where Auto sends a message when the service it would use is short of room, out, or the wrong model was named
// (electron/route.ts on stand-in services; no model is called).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as breaker from '../electron/breaker';
import * as route from '../electron/route';
import { DEFAULT_ROUTING, type LimitInfo, type RoutingSettings, type ThreadMeta } from '../shared/types';

const HOUR = 3600_000;
let threads: Record<string, ThreadMeta> = {};
let rows: LimitInfo[] = [];
let settings: { routing: RoutingSettings; breaker?: boolean };
const PROVIDERS = [
  { id: 'claude', kind: 'claude', name: 'Claude', enabled: true },
  { id: 'minimax', kind: 'endpoint', name: 'MiniMax', enabled: true, baseUrl: 'https://a' },
  { id: 'openai', kind: 'endpoint', name: 'OpenAI', enabled: true, baseUrl: 'https://b' },
  { id: 'openai2', kind: 'endpoint', name: 'OpenAI, second key', enabled: true, baseUrl: 'https://b' },
];
Object.assign(globalThis, {
  __fake: {
    './store': {
      settings: () => settings,
      settingsFor: () => settings,
      threads: () => Object.values(threads),
      thread: (id: string) => threads[id],
      provider: (id: string) => PROVIDERS.find((p) => p.id === id),
      providers: () => PROVIDERS,
      updateThread: (id: string, p: object) => Object.assign(threads[id], p),
    },
  },
});
route.init({ rows: () => rows, judge: async () => '', log: () => undefined });

const set = (tiers: RoutingSettings['tiers'], more: Partial<RoutingSettings> = {}): void => {
  settings = { routing: { ...DEFAULT_ROUTING, ...more, tiers } };
  rows = [];
  for (const p of PROVIDERS) breaker.clear(p.id);
};
const CLAUDE = { small: ['claude::claude-haiku-5-5', 'openai::gpt-mini'], normal: ['claude::claude-sonnet-5-6', 'openai::gpt-big'], hard: ['claude::claude-opus-5-6'] };
const MINIMAX = { small: ['minimax::m3', 'claude::claude-haiku-5-5'], normal: ['minimax::m3', 'claude::claude-sonnet-5-6'], hard: ['claude::claude-opus-5-6'] };
const claudeAt = (u: number): LimitInfo[] => [{ status: u >= 1 ? 'rejected' : 'allowed', type: 'five_hour', utilization: u, resetsAt: Date.now() + HOUR, at: Date.now() }];
const minimaxAt = (u: number): LimitInfo[] => [{ status: u >= 1 ? 'rejected' : 'allowed', type: 'agent:minimax:weekly', utilization: u, resetsAt: Date.now() + HOUR, at: Date.now() }];

/** A thread on this model: warm (a minute ago), or its first message. */
const on = (key?: string, tier: 'small' | 'normal' | 'hard' = 'normal', more: Partial<ThreadMeta> = {}): ThreadMeta => {
  const [provider, model] = (key ?? 'claude::claude-opus-5-6').split('::');
  return { id: 't', projectId: '', title: '', provider, model, effort: 'high', mode: 'ask', auto: true, createdAt: 0, updatedAt: 0, costUsd: 0, ...(key ? { sessionId: 's', route: { tier, key, why: '', at: Date.now() - 60_000 } } : {}), ...more } as unknown as ThreadMeta;
};
const go = async (meta: ThreadMeta, text = 'add a test for calc.py', idle = 60_000, machine = false): Promise<{ key: string; tier: string; why: string } | null> => route.choose(meta, text, 0, Date.now() - idle, machine);

for (const [name, tiers, at, first, other] of [
  ['Claude', CLAUDE, claudeAt, 'claude::claude-sonnet-5-6', 'openai::gpt-big'],
  ['MiniMax', MINIMAX, minimaxAt, 'minimax::m3', 'claude::claude-sonnet-5-6'],
] as const) {
  test(`${name} first: a new thread moves at 85%, a warm one at 96%`, async () => {
    set(tiers as never);
    rows = at(0.5);
    assert.equal((await go(on()))?.key, first);
    rows = at(0.85);
    const moved = await go(on());
    assert.equal(moved?.key, other);
    assert.match(moved!.why, new RegExp(`${name} is at 85% of its limit`));
    const held = await go(on(first));
    assert.equal(held?.key, first);
    assert.match(held!.why, /stays until 95%/);
    assert.equal((await go(on(first), undefined, 3 * HOUR))?.key, other, 'gone cold');
    rows = at(0.96);
    assert.equal((await go(on(first)))?.key, other);
    rows = at(1);
    assert.match((await go(on(first)))!.why, new RegExp(`${name} has reached its limit`));
  });
}
test('the guard off: only a limit that is reached moves work', async () => {
  set(CLAUDE, { limitGuard: { on: false, at: 80 } });
  rows = claudeAt(0.97);
  assert.equal((await go(on()))?.key, 'claude::claude-sonnet-5-6');
  rows = claudeAt(1);
  assert.equal((await go(on()))?.key, 'openai::gpt-big');
});
test('a hard message stays on the first service, and a thread that was moved is not sent back while warm', async () => {
  set({ ...CLAUDE, hard: ['claude::claude-opus-5-6', 'openai::gpt-big'] });
  rows = claudeAt(0.85);
  assert.equal((await go(on(), 'use the best model: fix the parser'))?.key, 'claude::claude-opus-5-6');
  assert.equal((await go(on('openai::gpt-big'), 'that still fails'))?.key, 'openai::gpt-big');
  assert.equal((await go(on('openai::gpt-big')))?.key, 'openai::gpt-big');
});
test('the service it moves to has room itself, unless the first one is out', async () => {
  set({ small: [], normal: ['claude::claude-sonnet-5-6', 'minimax::m3'], hard: [] });
  rows = [...claudeAt(0.85), ...minimaxAt(0.9)];
  assert.equal((await go(on()))?.key, 'claude::claude-sonnet-5-6');
  rows = [...claudeAt(1), ...minimaxAt(0.9)];
  assert.equal((await go(on()))?.key, 'minimax::m3');
});
test('never to a second key of the same service', async () => {
  set({ small: [], normal: ['openai::gpt-big', 'openai2::gpt-big'], hard: [] });
  rows = [{ status: 'rejected', type: 'agent:openai:weekly', utilization: 1, at: Date.now() }];
  assert.equal((await go(on()))?.key, 'openai::gpt-big');
});
test('a model with a full week of its own is passed over, and an extra usage row is not', async () => {
  set(CLAUDE);
  rows = [{ status: 'rejected', type: 'seven_day_sonnet', utilization: 1, resetsAt: Date.now() + HOUR, at: Date.now() }];
  assert.equal(route.usable('claude::claude-sonnet-5-6'), false);
  assert.equal(route.usable('claude::claude-opus-5-6'), true);
  assert.equal((await go(on()))?.key, 'openai::gpt-big');
  rows = [{ status: 'rejected', type: 'overage', utilization: 1, at: Date.now() }];
  assert.equal((await go(on()))?.key, 'claude::claude-sonnet-5-6');
});
test('what the breaker marks out is skipped, and used again once it answers', () => {
  set(CLAUDE);
  breaker.mark('claude::claude-sonnet-5-6', 'limit', Date.now() + 72 * HOUR);
  assert.equal(route.usable('claude::claude-sonnet-5-6'), false);
  breaker.clear('claude', 'claude-sonnet-5-6');
  assert.equal(route.usable('claude::claude-sonnet-5-6'), true);
});
test('a model asked for by name, across services', async () => {
  set(CLAUDE);
  rows = claudeAt(0.85);
  assert.equal((await go(on(), 'use sonnet for this: fix the parser'))?.key, 'claude::claude-sonnet-5-6', 'the guard does not overrule it');
  assert.equal((await go(on('claude::claude-opus-5-6', 'hard'), 'switch to haiku and rename the label'))?.key, 'claude::claude-haiku-5-5', 'down, also while cached');
  assert.equal((await go(on(), 'use gpt-big for this'))?.key, 'openai::gpt-big');
  rows = claudeAt(1);
  assert.equal((await go(on(), 'use sonnet for this: fix the parser'))?.key, 'openai::gpt-big', 'a service that is out cannot do it');
});

test('a step up: the next bigger model that can answer, never the same or a smaller one', async () => {
  set({ small: ['claude::claude-haiku-5-5'], normal: ['claude::claude-sonnet-5-6'], hard: ['claude::claude-opus-5-6'] });
  const failing = (key: string, tier: 'small' | 'normal'): ThreadMeta => on(key, tier, { stepUp: Date.now() });
  const up = (m: ThreadMeta) => go(m, 'The goal is not met yet', 60_000, true);
  assert.equal((await up(failing('claude::claude-haiku-5-5', 'small')))?.key, 'claude::claude-sonnet-5-6');
  breaker.mark('claude::claude-sonnet-5-6', 'limit', Date.now() + HOUR);
  assert.equal((await up(failing('claude::claude-haiku-5-5', 'small')))?.key, 'claude::claude-opus-5-6');
  breaker.mark('claude::claude-opus-5-6', 'limit', Date.now() + HOUR);
  assert.equal(await up(failing('claude::claude-haiku-5-5', 'small')), null);
  assert.equal(await up(failing('claude::claude-sonnet-5-6', 'normal')), null);
});
test('the person asks for a bigger model: done, or why not', async () => {
  set({ small: ['claude::claude-haiku-5-5'], normal: ['claude::claude-sonnet-5-6'], hard: ['claude::claude-opus-5-6'] });
  const ask = (m: ThreadMeta): string | null => ((threads = { t: m }), route.bigger('t'));
  assert.equal(ask(on('claude::claude-sonnet-5-6')), null);
  const to = await go(threads.t, 'Try again on this model', 60_000, true);
  assert.equal(to?.key, 'claude::claude-opus-5-6');
  assert.match(to!.why, /you asked for a bigger model/);
  assert.match(ask(on('claude::claude-opus-5-6', 'hard'))!, /top one/);
  assert.match(ask(on('claude::claude-sonnet-5-6', 'normal', { auto: false }))!, /Auto is off/);
  assert.match(ask(on())!, /not picked/);
  assert.match(ask(on('claude::claude-sonnet-5-6', 'normal', { failedOver: { from: 'openai::gpt-big', at: Date.now() } }))!, /backup model/);
  assert.match(ask(on('claude::claude-sonnet-5-6', 'normal', { crew: 'lead' } as never))!, /Background work/);
  breaker.mark('claude::claude-opus-5-6', 'limit', Date.now() + HOUR);
  assert.match(ask(on('claude::claude-sonnet-5-6'))!, /out right now/);
  assert.match(route.bigger('gone')!, /gone/);
  // A check that fails later has its own reason.
  threads = { t: on('claude::claude-haiku-5-5', 'small', { stepUpWhy: 'you asked for a bigger model' }) };
  route.failed('t', 2);
  assert.match((await go(threads.t, 'x', 60_000, true))!.why, /check failed twice/);
});
test('one model in two tiers is not a step up, so nothing is left waiting for one', () => {
  set({ small: ['minimax::m1'], normal: ['minimax::m3'], hard: ['minimax::m3'] });
  threads = { t: on('minimax::m3') };
  route.failed('t', 2);
  assert.equal(threads.t.stepUp, undefined);
  assert.match(route.bigger('t')!, /No bigger model/);
});
