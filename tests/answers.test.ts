import assert from 'node:assert/strict';
import test from 'node:test';
import type { Item } from '../shared/types';
import { answers } from '../src/lib/working';

const of = (...list: Array<[kind: string, id: string, text?: string, parentToolId?: string]>): Item[] => list.map(([kind, id, text, parentToolId]) => ({ kind, id, text, parentToolId })) as unknown as Item[];
const got = (items: Item[], running = false, skip?: Set<string>): Array<[string, string]> => [...answers(items, running, skip)];

test('Copy sits under the end of each answer and takes all of it since the last tool', () => {
  const two = of(['user', 'u'], ['text', 'a', 'Let me look.'], ['tool', 't'], ['text', 'b', 'Part one.'], ['thinking', 'h', 'x'], ['text', 'c', 'Part two.'], ['result', 'r'], ['user', 'u2'], ['text', 'd', 'Second.'], ['result', 'r2']);
  assert.deepEqual(got(two), [['c', 'Part one.\n\nPart two.'], ['d', 'Second.']]);
});
test('none while the turn runs; stopped without an end it has one', () => {
  const now = of(['user', 'u'], ['text', 'a', 'One.'], ['result', 'r'], ['user', 'u2'], ['text', 'b', 'Half']);
  assert.deepEqual(got(now, true), [['a', 'One.']]);
  assert.deepEqual(got(now), [['a', 'One.'], ['b', 'Half']]);
});
test('a helper\'s words, an empty piece and a repeated error are not the answer', () => {
  const items = of(['user', 'u'], ['text', 'a', 'Mine.'], ['tool', 't'], ['text', 'n', 'Helper.', 't'], ['text', 'e', ' '], ['text', 'x', 'Error'], ['result', 'r']);
  assert.deepEqual(got(items, false, new Set(['x'])), [['a', 'Mine.']]);
});
