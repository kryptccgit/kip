import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EventQueue, ManualScheduler } from '../src/index.js';

function recorder(failures = {}) {
  const log = [];
  const handler = async (event) => {
    log.push(`${event.type}#${event.attempt}`);
    if ((failures[event.type] ?? 0) >= event.attempt) throw new Error(`${event.type} failed`);
  };
  return { log, handler };
}

test('handles events for one key in order', async () => {
  const { log, handler } = recorder();
  const queue = new EventQueue({ handler, scheduler: new ManualScheduler() });
  queue.push({ key: 'A', type: 'one' });
  queue.push({ key: 'A', type: 'two' });
  queue.push({ key: 'A', type: 'three' });
  await queue.idle();
  assert.deepEqual(log, ['one#1', 'two#1', 'three#1']);
  assert.equal(queue.pending(), 0);
});

test('keys do not wait for each other', async () => {
  const order = [];
  let release;
  const gate = new Promise((resolve) => {
    release = resolve;
  });
  const queue = new EventQueue({
    scheduler: new ManualScheduler(),
    handler: async (event) => {
      if (event.key === 'slow') await gate;
      order.push(event.key);
    },
  });
  queue.push({ key: 'slow', type: 'x' });
  queue.push({ key: 'fast', type: 'x' });
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(order, ['fast']);
  release();
  await queue.idle();
  assert.deepEqual(order, ['fast', 'slow']);
});

test('retries after a doubling backoff', async () => {
  const scheduler = new ManualScheduler();
  const { log, handler } = recorder({ pay: 2 });
  const queue = new EventQueue({ handler, scheduler, backoffMs: 100 });
  queue.push({ key: 'A', type: 'pay' });
  await queue.idle();
  assert.deepEqual(log, ['pay#1']);
  assert.equal(queue.pending('A'), 1);
  scheduler.advance(99);
  await queue.idle();
  assert.deepEqual(log, ['pay#1']);
  scheduler.advance(1);
  await queue.idle();
  assert.deepEqual(log, ['pay#1', 'pay#2']);
  scheduler.advance(200);
  await queue.idle();
  assert.deepEqual(log, ['pay#1', 'pay#2', 'pay#3']);
  assert.deepEqual(
    queue.handled().map((e) => e.attempts),
    [3],
  );
});

test('events queued behind a retry wait for it', async () => {
  const scheduler = new ManualScheduler();
  const { log, handler } = recorder({ pay: 1 });
  const queue = new EventQueue({ handler, scheduler, backoffMs: 50 });
  queue.push({ key: 'A', type: 'pay' });
  queue.push({ key: 'A', type: 'ship' });
  await queue.idle();
  scheduler.advance(50);
  await queue.idle();
  assert.deepEqual(log, ['pay#1', 'pay#2', 'ship#1']);
});

test('gives up after maxAttempts and moves on', async () => {
  const scheduler = new ManualScheduler();
  const { log, handler } = recorder({ pay: 99 });
  const queue = new EventQueue({ handler, scheduler, maxAttempts: 2, backoffMs: 10 });
  queue.push({ key: 'A', type: 'pay' });
  queue.push({ key: 'A', type: 'ship' });
  await queue.idle();
  scheduler.advance(10);
  await queue.idle();
  assert.deepEqual(log, ['pay#1', 'pay#2', 'ship#1']);
  const [dead] = queue.deadLetters();
  assert.equal(dead.type, 'pay');
  assert.equal(dead.attempts, 2);
  assert.equal(dead.error, 'pay failed');
});
