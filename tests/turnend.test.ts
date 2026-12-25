import assert from 'node:assert/strict';
import { test } from 'node:test';
import { askedAt, CARRY_ON, endOf, waits } from '../shared/turnend';
import type { Item } from '../shared/types';

const wait = { until: 1, why: 'usage limit', n: 1 };

test('a turn that did not go well is waiting only while a timer runs for it', () => {
  // ok, wait, stopped
  assert.equal(endOf(true, undefined, false), 'done');
  assert.equal(endOf(true, undefined, true), 'done');
  assert.equal(endOf(true, wait, false), 'done');
  assert.equal(endOf(true, wait, true), 'done');
  assert.equal(endOf(false, wait, false), 'waiting');
  assert.equal(endOf(false, wait, true), 'failed');
  assert.equal(endOf(false, undefined, false), 'failed');
  assert.equal(endOf(false, undefined, true), 'failed');
  assert.equal(endOf(false, { ...wait, moved: true }, false), 'failed');
});

test('a thread waits only while a timer runs for it', () => {
  assert.equal(waits(undefined), false);
  assert.equal(waits({}), false);
  assert.equal(waits({ wait }), true);
  assert.equal(waits({ wait: { ...wait, moved: true } }), false);
});

const user = (text: string, machine?: true): Item => ({ kind: 'user', id: text, text, at: 0, machine }) as Item;
const result = (ok: boolean): Item => ({ kind: 'result', id: `r${ok}`, ok }) as Item;

test('a carry-on after a failed turn still answers the message before it', () => {
  assert.equal(askedAt([]), -1);
  assert.equal(askedAt([user('a'), result(true)]), 0);
  for (const text of [...Object.values(CARRY_ON), 'Your last reply came back empty. Please continue with the task.', 'The last message was:\n\na'])
    assert.equal(askedAt([user('a'), result(false), user(text, true), result(true)]), 0, text);
  assert.equal(askedAt([user('a'), result(false), user(CARRY_ON.model, true), result(false), user(`${CARRY_ON.agent}\n\nThe user also sent`, true), result(true)]), 0);
  // Not a carry-on, or typed by the person: a request of its own, also after a turn that failed.
  assert.equal(askedAt([user('a'), result(true), user('next', true), result(true)]), 2);
  assert.equal(askedAt([user('a'), result(false), user('b'), result(true)]), 2);
  assert.equal(askedAt([user('a'), result(false), user('Message from thread "x" (1), mail 0a1b2c.', true), result(true)]), 2);
  assert.equal(askedAt([user('a'), result(false), user(CARRY_ON.reset), result(true)]), 2);
  // Nothing before it to go on with.
  assert.equal(askedAt([user(CARRY_ON.reset, true), result(true)]), 0);
  // Two messages into one turn: no result between them.
  assert.equal(askedAt([user('a'), user('b', true), result(true)]), 1);
});
