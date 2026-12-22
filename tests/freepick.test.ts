import assert from 'node:assert/strict';
import test from 'node:test';
import { paced, slowLast, type Pace } from '../shared/freepick';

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
