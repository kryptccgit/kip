// The rules of a Kip job (shared/kipjobs.ts).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { endPart, endTask, keepEnd, MAX_ASKS, reopenTask } from '../shared/kipjobs';
import type { KipJob } from '../shared/types';

const MIN = 60_000;
const job = (...tids: string[]): KipJob => ({ id: 'j', title: 'Job', at: 0, status: 'working', tasks: tids.map((tid) => ({ tid, title: tid, agent: 'A', status: 'working' })) });

test('the last task in settles the job, and a failed one keeps its reason', () => {
  const j = job('a', 'b');
  assert.equal(endTask(j, 'a', 'failed', { why: 'signed out', now: 1 }), 'none');
  assert.equal(endTask(j, 'b', 'done', { answer: 'Fixed.', now: 2 }), 'settled');
  assert.deepEqual(j.tasks.map((t) => [t.status, t.why, t.answer]), [['failed', 'signed out', '(no answer)'], ['done', undefined, 'Fixed.']]);
});

test('a task that waits for a limit stays open, is told once, and ends with its real answer', () => {
  const j = job('a');
  assert.equal(endTask(j, 'a', 'waiting', { why: 'usage limit', until: 10 * MIN, now: 0 }), 'none', 'a short wait is not worth a word');
  assert.equal(endTask(j, 'a', 'waiting', { why: 'usage limit', until: 100 * MIN, now: 11 * MIN }), 'told-wait');
  assert.equal(endTask(j, 'a', 'waiting', { why: 'usage limit', until: 200 * MIN, now: 101 * MIN }), 'none', 'said before');
  assert.equal(j.tasks[0].status, 'working');
  assert.equal(j.tasks[0].waitsUntil, 200 * MIN);
  assert.equal(endTask(j, 'a', 'done', { answer: 'Login fixed.', now: 201 * MIN }), 'settled');
  assert.equal(j.tasks[0].answer, 'Login fixed.');
  assert.equal(j.tasks[0].waitsUntil, undefined);
  assert.equal(j.tasks[0].why, undefined);
});

test('a later turn in the thread does not touch a task that is in, nor a stopped job', () => {
  const j = job('a', 'b');
  endTask(j, 'a', 'done', { answer: 'Fixed.', now: 1 });
  assert.equal(endTask(j, 'a', 'failed', { why: 'stopped', now: 2 }), 'none');
  assert.deepEqual([j.tasks[0].status, j.tasks[0].answer, j.tasks[0].at], ['done', 'Fixed.', 1]);
  j.status = 'stopped';
  assert.equal(endTask(j, 'b', 'done', { now: 3 }), 'none');
  assert.equal(j.tasks[1].status, 'working');
});

test('Kip may send a task on three times', () => {
  const j = job('a');
  for (let i = 0; i < MAX_ASKS; i++) {
    endTask(j, 'a', 'done', { answer: 'Should I continue?', now: i });
    j.status = 'done';
    assert.equal(reopenTask(j, 'a'), 'back');
    assert.deepEqual([j.status, j.tasks[0].status], ['working', 'working']);
    assert.equal(reopenTask(j, 'a'), 'back', 'one still open does not count again');
  }
  endTask(j, 'a', 'done', { now: 9 });
  j.status = 'done';
  assert.equal(reopenTask(j, 'a'), 'full');
  assert.equal(j.status, 'done');
  assert.equal(reopenTask(j, 'other'), 'none');
  j.status = 'stopped';
  assert.equal(reopenTask(j, 'a'), 'none');
});

test('a long answer keeps its end and says what is missing', () => {
  const long = `${'reading a file\n'.repeat(400)}RESULT: run the migration first.`;
  const k = keepEnd(long, 4000);
  assert.equal(k.text.length, 4000);
  assert.equal(k.missing, long.length - 4000);
  assert.ok(k.text.endsWith('RESULT: run the migration first.'));
  assert.deepEqual(keepEnd('short', 4000), { text: 'short', missing: 0 });
  assert.equal(endPart('short', 4000, 'x'), 'short');
  assert.match(endPart('a'.repeat(5234), 4000, 'read_thread shows them'), /^\(The first 1,234 characters are left out: read_thread shows them\.\)\na+$/);
});
