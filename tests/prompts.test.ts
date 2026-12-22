import assert from 'node:assert/strict';
import test from 'node:test';
import { sum, typedDays } from '../shared/prompts';

const day = (ms: number): string => `d${Math.floor(ms / 100)}`;
const said = (id: string, at: number, machine?: true): never => ({ kind: 'user', id, text: 'x', at, ...(machine ? { machine } : {}) }) as never;
const thread = (meta: object, ...items: never[]): never => ({ meta: { createdAt: 0, ...meta }, items: () => items }) as never;

test('only what a person typed counts', () => {
  assert.deepEqual(typedDays([thread({}, said('a', 10), said('b', 110), said('c', 120, true), { kind: 'text', id: 't', text: 'y' } as never)], day), { d0: 1, d1: 1 });
});
test("Kip's, a crew's, a scan's and unwatched threads don't", () => {
  for (const m of [{ startedBy: 'kip' }, { crew: {} }, { scan: {} }, { unattended: true }, { reviewOf: 'x' }, { compare: { id: 'c', n: 2 } }]) assert.deepEqual(typedDays([thread(m, said('a', 10))], day), {});
});
test('a copied thread counts once, an imported one from when it came', () => {
  assert.deepEqual(typedDays([thread({}, said('a', 10)), thread({}, said('a', 10), said('b', 20)), thread({ imported: true, createdAt: 200 }, said('old', 50), said('new', 210))], day), { d0: 2, d2: 1 });
});
test('a span adds up from its first day', () => assert.equal(sum({ '2026-01-01': 2, '2026-01-05': 3 }, '2026-01-02'), 3));
