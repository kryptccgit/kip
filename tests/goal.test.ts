import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import * as goal from '../electron/goal';
import type { Item, ThreadMeta } from '../shared/types';

let threads: Record<string, ThreadMeta>;
let items: Item[];
let sent: string[];
let busy: boolean;
let cap: string | null;

const store = {
  thread: (id: string) => threads[id],
  threads: () => Object.values(threads),
  items: () => items,
  settings: () => ({ goalTurns: 5 }),
  updateThread: (id: string, p: Partial<ThreadMeta>) => (threads[id] = { ...threads[id], ...p }),
};
(globalThis as { __fake?: unknown }).__fake = {
  './store': store,
  './automations': { saidGoal: () => ({ met: false, why: 'two tests are left' }) },
};

const init = (): void =>
  goal.init({
    cwdOf: () => null,
    inRun: () => false,
    busy: () => busy,
    capped: () => cap,
    send: async (_tid, text, machine) => {
      sent.push(text);
      items.push({ kind: 'user', id: `u${items.length}`, text, machine: machine || undefined } as Item);
    },
  });
const ended = (ok: boolean): void => void items.push({ kind: 'result', id: `r${items.length}`, ok } as Item);
const now = () => threads.t.goal!;
const wait = { until: Date.now() + 60_000, why: 'usage limit', n: 1 };

beforeEach(async () => {
  threads = { t: { id: 't', projectId: 'p' } as ThreadMeta };
  items = [];
  sent = [];
  busy = false;
  cap = null;
  init();
  assert.equal(await goal.set('t', { text: 'All tests pass' }), null);
});

test('another model picked during the wait pauses the goal, and Carry on in the thread takes it along', async () => {
  ended(false);
  await goal.onTurn('t', 'waiting');
  await goal.onTurn('t', 'failed', 'You picked another model during the wait. Carry on when you are ready.');
  assert.equal(now().status, 'paused');
  assert.match(now().note!, /another model/);
  goal.takeUp('t');
  assert.equal(now().status, 'on');
  assert.equal(now().tries, 1);
  assert.equal(sent.length, 1, 'the thread has its own message');
  // The runner's carry-on, not the goal's own words: its end is checked all the same.
  items.push({ kind: 'user', id: 'c', text: 'Carry on with the task.', machine: true } as Item);
  ended(true);
  await goal.onTurn('t', 'done');
  assert.equal(now().tries, 2);
  assert.match(sent[1], /The goal is not met yet/);
  await goal.set('t', { text: 'Other' });
  goal.takeUp('t');
  assert.equal(now().out, undefined, 'one that is on is left as it is');
});

test('a limit holds the goal, and the reset carries it on with its own words and the same try', async () => {
  ended(false);
  await goal.onTurn('t', 'waiting');
  assert.equal(now().status, 'on');
  assert.equal(now().out, true);
  assert.equal(sent.length, 1);
  await goal.resume('t');
  assert.equal(now().out, undefined);
  assert.equal(now().tries, 1);
  assert.match(sent[1], /^Carry on toward the goal\./);
  ended(true);
  await goal.onTurn('t', 'done');
  assert.equal(now().tries, 2);
  assert.match(sent[2], /^The goal is not met yet/);
});

test('Stop during the wait pauses it', () => {
  threads.t.goal = { ...now(), out: true };
  goal.pause('t', 'You stopped it.');
  assert.equal(now().status, 'paused');
  assert.equal(now().out, undefined);
});

test('a wait that was called off pauses it with the reason', async () => {
  ended(false);
  await goal.onTurn('t', 'waiting');
  await goal.onTurn('t', 'failed', 'Its wait for the limit to reset was stopped.');
  assert.equal(now().status, 'paused');
  assert.equal(now().note, 'Its wait for the limit to reset was stopped.');
});

test('any other failed turn still pauses it', async () => {
  ended(false);
  await goal.onTurn('t', 'failed');
  assert.equal(now().status, 'paused');
  assert.equal(sent.length, 1);
});

test('the limit of a turn the goal did not ask for leaves the goal alone', async () => {
  ended(true);
  items.push({ kind: 'user', id: 'own', text: 'What does this file do?' } as Item);
  ended(false);
  await goal.onTurn('t', 'waiting');
  assert.equal(now().out, undefined);
});

test('it does not nag while its teammates work, and goes on after the last answer', async () => {
  busy = true;
  ended(true);
  await goal.onTurn('t', 'done');
  assert.equal(now().team, true);
  assert.equal(now().tries, 1);
  assert.equal(sent.length, 1);
  // The last teammate's answer woke the lead: that turn is the one to check.
  busy = false;
  items.push({ kind: 'user', id: 'answer', text: 'Your teammate finished.', machine: true } as Item);
  ended(true);
  await goal.onTurn('t', 'done');
  assert.equal(now().team, undefined);
  assert.equal(now().tries, 2);
  assert.equal(sent.length, 2);
});

test('the spending ceiling stops the next try', async () => {
  cap = 'The ceiling is reached.';
  ended(true);
  await goal.onTurn('t', 'done');
  assert.equal(now().status, 'paused');
  assert.equal(sent.length, 1);
});

test('after a restart only a goal whose thread still waits goes on', () => {
  threads.t.goal = { ...now(), out: true };
  threads.t.wait = wait;
  init();
  assert.equal(now().status, 'on');
  threads.t.wait = { ...wait, moved: true };
  init();
  assert.equal(now().status, 'paused');
});
