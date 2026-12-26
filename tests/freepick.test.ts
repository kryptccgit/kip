import assert from 'node:assert/strict';
import test from 'node:test';
import { autoPicks, bigFirst, hangRest, lifts, nextMidnight, nextStop, onThisComputer, paced, resetIn, routeOrder, slowLast, wakeAt, zeroNotFree, type Pace } from '../shared/freepick';

const now = 10_000_000;
const list = [{ id: 'a' }, { id: 'b' }, { id: 'c' }];
const order = (p: Record<string, Pace>, at = now): string => slowLast(list, (id) => p[id], at).map((x) => x.id).join('');

test('one slow answer does not move a free model, two do', () => {
  const one = paced(undefined, 40_000, now);
  assert.equal(order({ a: one }), 'abc');
  assert.equal(order({ a: paced(one, 30_000, now) }), 'bca');
});
test('a quick model keeps its place', () => assert.equal(order({ a: paced(paced(undefined, 2_000, now), 4_000, now) }), 'abc'));
test('all slow: the quickest first', () => {
  const p = (ms: number): Pace => ({ ms, n: 3, at: now });
  assert.equal(order({ a: p(50_000), b: p(20_000), c: p(30_000) }), 'bca');
});
test('a slow model gets another chance after a while', () => {
  const p = { a: { ms: 60_000, n: 5, at: now } };
  assert.equal(order(p, now + 31 * 60_000), 'abc');
  assert.equal(paced(p.a, 1_000, now + 31 * 60_000).ms, 1_000);
});

const at = (key: string, until = 0) => ({ key, until });
test('free rotation: the first one awake and not tried', () => {
  const stops = [at('opencode::a', now + 60_000), at('opencode::b'), at('free::auto'), at('kilo::x')];
  assert.equal(nextStop(stops, new Set(), now), 'opencode::b');
  assert.equal(nextStop(stops, new Set(['opencode::b', 'free::auto']), now), 'kilo::x');
  assert.equal(nextStop(stops, new Set(['opencode::b', 'free::auto', 'kilo::x']), now), null);
});
test('every free model resting: look again when the first wakes, never within five minutes', () => {
  assert.equal(wakeAt([at('a', now + 30 * 60_000), at('b', now + 20 * 60_000)], now), now + 20 * 60_000);
  assert.equal(wakeAt([at('a', now + 60_000)], now), now + 5 * 60_000);
  assert.equal(wakeAt([], now), null);
});
test('last stop: a model on this computer that can call tools', () => {
  const ollama = { id: 'ollama', kind: 'endpoint', local: true, enabled: true, models: ['nomic-embed-text', 'gemma:2b', 'qwen3:8b'], noTools: ['gemma:2b'] };
  assert.equal(onThisComputer([{ id: 'deepseek', kind: 'endpoint', enabled: true, models: ['chat'] }, ollama], new Set()), 'ollama::qwen3:8b');
  assert.equal(onThisComputer([ollama], new Set(['ollama::qwen3:8b'])), null);
  assert.equal(onThisComputer([{ ...ollama, enabled: false }], new Set()), null);
  assert.equal(onThisComputer([{ ...ollama, models: ['glm-5.3:cloud', 'flint:120b-cloud'] }], new Set()), null, "not Ollama's own servers");
});
test('priced at zero is not always free', () => {
  const ids = new Set(['kilo/recursive/flint-v1.1', 'kilo/recursive/flint-v1.1:free', 'kilo/reflection/beam-contributor']);
  for (const id of ['kilo/openrouter/auto', 'openrouter/openrouter/pareto-code', 'kilo/recursive/flint-v1.1', 'kilo/google/lyria-4']) assert.equal(zeroNotFree(id, ids), true, id);
  for (const id of ['kilo/openrouter/free', 'kilo/kilo-auto/free', 'kilo/recursive/flint-v1.1:free', 'kilo/reflection/beam-contributor', 'opencode/big-pickle']) assert.equal(zeroNotFree(id, ids), false, id);
});
test('small and single-purpose free models go last', () => {
  assert.deepEqual(bigFirst(['kilo/liquid/lfm-3-1.7b:free', 'kilo/scaledown/toolcall:free', 'kilo/nvidia/nemotron-3-ultra-550b-a55b:free', 'opencode/big-pickle', 'kilo/kilo-auto/free']), [
    'kilo/kilo-auto/free',
    'kilo/nvidia/nemotron-3-ultra-550b-a55b:free',
    'opencode/big-pickle',
    'kilo/liquid/lfm-3-1.7b:free',
    'kilo/scaledown/toolcall:free',
  ]);
});
test('the app takes every free model that can carry a thread, likely best first', () => {
  const hub = ['coding-glm-4.6-free', 'coding-glm-5.3-flash-free', 'coding-glm-5.3-free', 'coding-glm-5.4-free', 'dots-3-note-preview-free', 'flint-v1.1-free', 'lfm-3-1.7b-free', 'nemotron-3-ultra-550b-a55b-free', 'toolcall-free'];
  const got = autoPicks(hub, /^coding-glm-5\.3|^flint-v1\.1/);
  assert.deepEqual(got.slice(0, 3).sort(), ['coding-glm-5.3-flash-free', 'coding-glm-5.3-free', 'flint-v1.1-free']);
  assert.ok(got.indexOf('coding-glm-5.4-free') < got.indexOf('coding-glm-4.6-free'));
  assert.equal(got[got.length - 1], 'dots-3-note-preview-free');
  assert.ok(!got.includes('toolcall-free') && !got.includes('lfm-3-1.7b-free'));
});
test('a short window would compact every free thread sooner: left out, unless it is all there is', () => {
  assert.deepEqual(autoPicks(['a-glm', 'b-glm'], null, { 'a-glm': 64_000, 'b-glm': 200_000 }), ['b-glm']);
  assert.deepEqual(autoPicks(['a-glm'], null, { 'a-glm': 64_000 }), ['a-glm']);
});

const up = ['a/1', 'a/2', 'b/1', 'c/1'].map((id) => ({ id, src: { id: id[0] } }));
const tryOrder = (o: Partial<Parameters<typeof routeOrder>[1]> = {}): string => routeOrder(up, { busy: () => 0, pace: () => undefined, bad: () => undefined, now, ...o }).map((r) => r.id).join(' ');
test('each thread keeps its own model, a new one starts at the top of the list', () => {
  assert.equal(tryOrder(), 'a/1 a/2 b/1 c/1');
  assert.equal(tryOrder({ mine: 'b/1' }), 'b/1 a/1 a/2 c/1');
  assert.equal(tryOrder({ mine: 'c/1' }), 'c/1 a/1 a/2 b/1');
  assert.equal(tryOrder({ mine: 'gone/1' }), 'a/1 a/2 b/1 c/1');
});
test('under load only a thread with no model yet goes elsewhere', () => {
  const busy = (n: Record<string, number>) => (s: string): number => n[s] ?? 0;
  assert.equal(tryOrder({ busy: busy({ a: 2 }) }), 'a/1 a/2 b/1 c/1');
  assert.equal(tryOrder({ busy: busy({ a: 3 }) }), 'b/1 c/1 a/1 a/2');
  assert.equal(tryOrder({ busy: busy({ a: 5, b: 3, c: 4 }) }), 'b/1 c/1 a/1 a/2');
  assert.equal(tryOrder({ busy: busy({ a: 5 }), mine: 'a/2' }), 'a/2 a/1 b/1 c/1');
});
test('two broken tool calls put a model last, one does not, and never the one the person picked', () => {
  const bad = (n: number, at = now) => (id: string): number[] | undefined => (id === 'a/1' ? Array<number>(n).fill(at) : undefined);
  assert.equal(tryOrder({ bad: bad(1) }), 'a/1 a/2 b/1 c/1');
  assert.equal(tryOrder({ bad: bad(2) }), 'a/2 b/1 c/1 a/1');
  assert.equal(tryOrder({ bad: bad(2), mine: 'a/1' }), 'a/2 b/1 c/1 a/1');
  assert.equal(tryOrder({ bad: bad(2), pin: 'a/1' }), 'a/1 a/2 b/1 c/1');
  assert.equal(tryOrder({ bad: bad(2, now - 31 * 60_000) }), 'a/1 a/2 b/1 c/1');
});
test('the pick comes first, slow or not', () => {
  const pace = (id: string): Pace | undefined => (id === 'c/1' ? { ms: 60_000, n: 3, at: now } : undefined);
  assert.equal(tryOrder({ pace, mine: 'c/1' }), 'a/1 a/2 b/1 c/1');
  assert.equal(tryOrder({ pace, pin: 'c/1', mine: 'b/1' }), 'c/1 b/1 a/1 a/2');
});
test('an answer asked for before a refusal does not lift its rest', () => {
  assert.equal(lifts(undefined, now), true);
  assert.equal(lifts(now - 1, now), true);
  assert.equal(lifts(now + 1, now), false);
});
test('a model that hangs rests longer each time', () => assert.deepEqual([1, 2, 3, 9].map(hangRest), [30_000, 300_000, 1_800_000, 1_800_000]));
test("a service's day ends at midnight on its own clock", () => {
  const next = (at: string, zone?: string): string => new Date(nextMidnight(Date.parse(at), zone)).toISOString();
  const la = 'America/Los_Angeles';
  assert.equal(next('2026-12-24T20:00:00Z'), '2026-12-25T00:00:00.000Z');
  assert.equal(next('2026-12-24T20:00:00Z', la), '2026-12-25T08:00:00.000Z');
  assert.equal(next('2026-12-25T07:59:59Z', la), '2026-12-25T08:00:00.000Z');
  assert.equal(next('2026-12-25T08:00:00Z', la), '2026-12-26T08:00:00.000Z');
  assert.equal(next('2026-07-24T20:00:00Z', la), '2026-07-25T07:00:00.000Z');
  // The two days the clocks change there.
  assert.equal(next('2026-03-08T09:00:00Z', la), '2026-03-09T07:00:00.000Z');
  assert.equal(next('2026-11-01T07:30:00Z', la), '2026-11-02T08:00:00.000Z');
});
test('X-RateLimit-Reset: a time in ms or seconds, or the seconds left', () => {
  const t = Date.parse('2026-12-24T12:00:00Z');
  assert.equal(resetIn(String(t + 42_000), t), 42_000);
  assert.equal(resetIn(String((t + 42_000) / 1000), t), 42_000);
  assert.equal(resetIn('42', t), 42_000);
  for (const v of [String(t - 1), '0', '', 'soon', null, undefined]) assert.equal(resetIn(v, t), null, String(v));
});
