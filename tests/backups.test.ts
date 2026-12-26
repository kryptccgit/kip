import assert from 'node:assert/strict';
import { beforeEach, mock, test } from 'node:test';
import * as settle from '../electron/settle';
import { pickBackup, waitFor } from '../shared/backups';
import type { ThreadMeta } from '../shared/types';

const LIST = ['claude::sonnet', 'or::m1', 'codex::'];
const pick = (o: { from?: string; tried?: string[]; accountWide?: boolean; out?: string[]; known?: string[]; off?: string[]; list?: string[] }): string | null =>
  pickBackup(o.list ?? LIST, { other: (a, b) => a !== b && a.startsWith('codex') && b.startsWith('codex'), from: o.from ?? 'claude::opus', tried: new Set(o.tried), accountWide: o.accountWide ?? false, ok: (k) => !o.off?.includes(k), out: (k) => (o.known?.includes(k) ? 'known' : o.out?.includes(k) ? 'guess' : null) });

test('the first backup that is on and not out', () => {
  assert.equal(pick({}), 'claude::sonnet');
  assert.equal(pick({ out: ['claude::sonnet'] }), 'or::m1');
  assert.equal(pick({ out: ['claude::sonnet'], off: ['or::m1'] }), 'codex::');
});
test('the same account is no way out of its own limit, and is one out of a limit on one model', () => {
  assert.equal(pick({ accountWide: true }), 'or::m1');
  assert.equal(pick({ accountWide: false }), 'claude::sonnet');
  assert.equal(pick({ accountWide: true, from: 'codex::', list: ['codex::gpt', 'or::m1'] }), 'or::m1');
  // An entry without a provider is Claude's.
  assert.equal(pick({ accountWide: true, list: ['sonnet', 'or::m1'] }), 'or::m1');
});
test('all of them out by a guess: the order of the list, so a wrong mark strands nobody', () => {
  assert.equal(pick({ out: LIST }), 'claude::sonnet');
  assert.equal(pick({ out: LIST, tried: ['claude::sonnet'] }), 'or::m1');
});
test('out until a time it gave: not used, the thread keeps its session and waits', () => {
  assert.equal(pick({ known: LIST }), null);
  assert.equal(pick({ known: ['claude::sonnet', 'or::m1'], out: ['codex::'] }), 'codex::');
  assert.equal(pick({ known: ['or::m1'], list: ['or::m1'] }), null);
});
test("an account's limit: never the same account, also with nothing else left", () => {
  assert.equal(pick({ accountWide: true, list: ['claude::sonnet'] }), null);
  assert.equal(pick({ accountWide: true, out: LIST }), 'or::m1');
  assert.equal(pick({ accountWide: true, out: ['claude::sonnet'], known: ['or::m1', 'codex::'] }), null);
});
test('what was tried never comes back, and an empty list has nowhere to go', () => {
  assert.equal(pick({ tried: LIST }), null);
  assert.equal(pick({ tried: LIST, out: LIST }), null);
  assert.equal(pick({ off: LIST }), null);
  assert.equal(pick({ list: [] }), null);
});

test('another account of what ran out is never the backup, also with nothing else left', () => {
  const list = ['codex-work::', 'or::m1'];
  assert.equal(pick({ from: 'codex::', list, accountWide: true }), 'or::m1');
  assert.equal(pick({ from: 'codex::', list, accountWide: false }), 'or::m1', 'nor for a limit on one model');
  assert.equal(pick({ from: 'codex::', list: ['codex-work::'] }), null);
  assert.equal(pick({ from: 'codex-work::', list: ['codex::'] }), null, 'both ways');
  assert.equal(pick({ from: 'or::m1', list: ['codex::', 'codex-work::'], tried: ['codex::'] }), null, 'nor after a stop elsewhere');
  assert.equal(pick({ from: 'claude::opus', list }), 'codex-work::', 'a thread on another service may use it');
});

const MIN = 60_000;
const HOUR = 60 * MIN;
const now = 1_800_000_000_000;
const end = (key: string, ms: number, free?: true) => ({ key, until: now + ms, ...(free ? { free } : {}) });
const back = (ms: number) => end('claude::opus', ms);
const own = (ms: number) => end('or::m1', ms);
test('a passing overload on a backup does not wait days for the first model', () => {
  for (const why of ['rate', 'overloaded'] as const) {
    assert.equal(waitFor(why, now, { back: back(72 * HOUR) }), null, why);
    assert.equal(waitFor(why, now, { back: back(11 * MIN) }), null, why);
    // Minutes away, or back already: that is where it goes.
    assert.equal(waitFor(why, now, { back: back(9 * MIN) })?.key, 'claude::opus', why);
    assert.equal(waitFor(why, now, { back: back(0) })?.key, 'claude::opus', why);
    // Its own known end still counts, and so does a free model that wakes.
    assert.equal(waitFor(why, now, { back: back(72 * HOUR), own: own(HOUR) })?.key, 'or::m1', why);
    assert.equal(waitFor(why, now, { back: back(72 * HOUR), free: end('free::auto', 5 * MIN, true) })?.free, true, why);
  }
  for (const why of ['limit', 'credit'] as const) assert.equal(waitFor(why, now, { back: back(72 * HOUR) })?.key, 'claude::opus', why);
});
test('the first that is back, and on a tie the first model', () => {
  assert.equal(waitFor('limit', now, { back: back(3 * HOUR), own: own(3 * HOUR) })?.key, 'claude::opus');
  assert.equal(waitFor('limit', now, { back: back(3 * HOUR + 50_000), own: own(3 * HOUR) })?.key, 'claude::opus');
  assert.equal(waitFor('limit', now, { back: back(3 * HOUR + 2 * MIN), own: own(3 * HOUR) })?.key, 'or::m1');
  assert.equal(waitFor('limit', now, { back: back(3 * HOUR), own: own(4 * HOUR) })?.key, 'claude::opus');
});
test('nothing with an end, or an end past eight days: no wait', () => {
  assert.equal(waitFor('credit', now, {}), null);
  assert.equal(waitFor('limit', now, { own: own(9 * 24 * HOUR) }), null);
  assert.equal(waitFor('limit', now, { own: own(9 * 24 * HOUR), back: back(HOUR) })?.key, 'claude::opus');
});

// Settling a thread that waits (electron/settle.ts).
const DAY = 24 * HOUR;
let threads: Record<string, ThreadMeta>;
let said: Array<[string, boolean, boolean]>;
(globalThis as { __fake?: unknown }).__fake = {
  './store': {
    threads: () => Object.values(threads),
    thread: (id: string) => threads[id],
    updateThread: (id: string, p: object) => Object.assign(threads[id], p),
    settings: () => ({ autoSettleDays: 3 }),
  },
  // Which thread, whether its owner is told (also when another model was picked meanwhile), and whether it was settled already.
  './runner': { cancelWait: (id: string, say = false, gone = false) => void said.push([id, say && gone, !!threads[id].settledAt]) },
};
const t = (id: string, wait?: ThreadMeta['wait']): ThreadMeta => ({ id, projectId: 'p', updatedAt: Date.now() - 5 * DAY, wait }) as ThreadMeta;
beforeEach(() => void (said = []));
test('settled by hand: the wait ends and its owner is told', async () => {
  threads = { a: t('a', { until: Date.now() + DAY, why: 'usage limit', n: 1 }) };
  settle.init({ isRunning: () => false, waiting: () => false } as never);
  settle.shutdown();
  assert.equal(await settle.settle('a'), 'Archived.');
  assert.deepEqual(said, [['a', true, false]]);
  assert.ok(threads.a.settledAt);
});
test('threads settle by themselves, but not one that carries on at a reset', async () => {
  mock.timers.enable({ apis: ['setTimeout', 'setInterval'] });
  const wait = { until: Date.now() + DAY, why: 'usage limit', n: 1 };
  threads = { waits: t('waits', wait), moved: t('moved', { ...wait, moved: true }), idle: t('idle') };
  settle.init({ isRunning: () => false, waiting: () => false } as never);
  mock.timers.tick(60_000);
  for (let i = 0; i < 10; i++) {
    await new Promise((r) => setImmediate(r));
    mock.timers.tick(50);
  }
  settle.shutdown();
  mock.timers.reset();
  assert.deepEqual(Object.values(threads).map((x) => [x.id, !!x.settledAt]), [['waits', false], ['moved', true], ['idle', true]]);
});
