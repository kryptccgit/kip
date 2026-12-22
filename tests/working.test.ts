import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Item } from '../shared/types';
import { quietBefore, saidTwice } from '../src/lib/working';

const list = (...l: object[]): Item[] => l.map((x, i) => ({ id: String(i), ...x })) as Item[];
const user = { kind: 'user', text: 'hi' };
const notice = { kind: 'notice', level: 'info', text: 'n' };

test('working: a notice in the last place does not hide it', () => {
  assert.equal(quietBefore([]), 0);
  assert.equal(quietBefore(list(user)), 0);
  assert.equal(quietBefore(list(user, notice)), 0);
  assert.equal(quietBefore(list(user, { kind: 'tool', status: 'done' }, notice)), 0);
  assert.equal(quietBefore(list(user, { kind: 'text', text: 'a' }, notice)), 3);
});

test('working: silent while something on screen says it already', () => {
  assert.equal(quietBefore(list(user, { kind: 'tool', status: 'running' }, notice)), null);
  assert.equal(quietBefore(list(user, { kind: 'approval', status: 'pending' })), null);
  assert.equal(quietBefore(list(user, { kind: 'thinking', text: '' })), null);
});

test('an error is shown once: the reply that repeats it goes', () => {
  const failed = { kind: 'result', ok: false, error: 'X refused the key.' };
  assert.deepEqual([...saidTwice(list(user, { kind: 'text', text: 'X refused the key.\n' }, failed))], ['1']);
  assert.deepEqual([...saidTwice(list(user, { kind: 'text', text: 'Other words' }, failed))], []);
  // Of another turn, or a turn that went well: it stays.
  assert.deepEqual([...saidTwice(list(user, { kind: 'text', text: 'X refused the key.' }, user, failed))], []);
  assert.deepEqual([...saidTwice(list(user, { kind: 'text', text: 'a' }, { kind: 'result', ok: true }))], []);
});
