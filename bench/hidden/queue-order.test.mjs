import { test } from 'node:test';
import assert from 'node:assert/strict';
import { lib } from './_lib.mjs';

function setup({ failTimes = {}, maxAttempts = 3, backoffMs = 100 } = {}) {
  const scheduler = new lib.ManualScheduler();
  const log = [];
  const tries = {};
  const queue = new lib.EventQueue({
    scheduler,
    maxAttempts,
    backoffMs,
    handler: async (event) => {
      const name = `${event.key}:${event.type}`;
      tries[name] = (tries[name] ?? 0) + 1;
      log.push(`${name}#${tries[name]}`);
      if (tries[name] <= (failTimes[name] ?? 0)) throw new Error(`${name} failed`);
    },
  });
  const settle = async (ms) => {
    scheduler.advance(ms);
    await queue.idle();
  };
  return { queue, scheduler, log, settle };
}

test('queue: an event pushed while another waits for its retry goes after it', async () => {
  const { queue, log, settle } = setup({ failTimes: { 'O-1:paid': 1 } });
  queue.push({ key: 'O-1', type: 'paid' });
  await queue.idle();
  queue.push({ key: 'O-1', type: 'shipped' });
  await queue.idle();
  assert.deepEqual(log, ['O-1:paid#1']);
  assert.equal(queue.pending('O-1'), 2);
  await settle(100);
  assert.deepEqual(log, ['O-1:paid#1', 'O-1:paid#2', 'O-1:shipped#1']);
});

test('queue: several pushes during a long backoff keep their order', async () => {
  const { queue, log, settle } = setup({ failTimes: { 'O-1:paid': 2 } });
  queue.push({ key: 'O-1', type: 'paid' });
  await queue.idle();
  queue.push({ key: 'O-1', type: 'packed' });
  await settle(100);
  queue.push({ key: 'O-1', type: 'shipped' });
  await settle(150);
  queue.push({ key: 'O-1', type: 'delivered' });
  await settle(50);
  assert.deepEqual(log, ['O-1:paid#1', 'O-1:paid#2', 'O-1:paid#3', 'O-1:packed#1', 'O-1:shipped#1', 'O-1:delivered#1']);
});

test('queue: other keys run while one waits', async () => {
  const { queue, log, settle } = setup({ failTimes: { 'A:x': 1 } });
  queue.push({ key: 'A', type: 'x' });
  queue.push({ key: 'B', type: 'x' });
  await queue.idle();
  queue.push({ key: 'B', type: 'y' });
  queue.push({ key: 'A', type: 'y' });
  await queue.idle();
  assert.deepEqual(log, ['A:x#1', 'B:x#1', 'B:y#1']);
  await settle(100);
  assert.deepEqual(log, ['A:x#1', 'B:x#1', 'B:y#1', 'A:x#2', 'A:y#1']);
});

test('queue: after a dead letter the waiting events still run in order', async () => {
  const { queue, log, settle } = setup({ failTimes: { 'K:a': 9 }, maxAttempts: 2 });
  queue.push({ key: 'K', type: 'a' });
  await queue.idle();
  queue.push({ key: 'K', type: 'b' });
  queue.push({ key: 'K', type: 'c' });
  await queue.idle();
  assert.deepEqual(log, ['K:a#1']);
  await settle(100);
  assert.deepEqual(log, ['K:a#1', 'K:a#2', 'K:b#1', 'K:c#1']);
  assert.deepEqual(
    queue.deadLetters().map((d) => d.type),
    ['a'],
  );
  assert.equal(queue.pending(), 0);
});

test('queue: a retry never runs before its backoff', async () => {
  const { queue, log, settle } = setup({ failTimes: { 'Z:a': 1 } });
  queue.push({ key: 'Z', type: 'a' });
  await queue.idle();
  queue.push({ key: 'Z', type: 'b' });
  await settle(99);
  assert.deepEqual(log, ['Z:a#1']);
  await settle(1);
  assert.deepEqual(log, ['Z:a#1', 'Z:a#2', 'Z:b#1']);
});
