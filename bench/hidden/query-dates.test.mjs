import { test } from 'node:test';
import assert from 'node:assert/strict';
import { order, cli, scratch, plain } from './_lib.mjs';

const PLACED = {
  'D-1': '2026-02-27',
  'D-2': '2026-03-01',
  'D-3': '2026-03-13',
  'D-4': '2026-03-16',
  'D-5': '2026-03-31',
  'D-6': '2026-04-01',
  'D-7': '2026-04-02',
  'D-8': '2026-04-06',
  'D-9': '2026-04-08',
};

function files() {
  const orders = Object.entries(PLACED).map(([id, placedOn]) => ({ ...plain(order({ id, placedOn })), status: 'paid', history: [] }));
  return scratch({ 'orders.json': orders, 'config.json': { holidays: ['2026-04-03', '2026-03-30'] } });
}

function search(box, query, ...extra) {
  const result = cli(['search', query, '--orders', box.path('orders.json'), '--config', box.path('config.json'), '--format', 'json', ...extra]);
  assert.equal(result.code, 0, `${query}: ${result.err}`);
  return JSON.parse(result.out).map((o) => o.id);
}

test('dates: absolute dates', () => {
  const box = files();
  try {
    assert.deepEqual(search(box, 'placed >= 2026-03-01 and placed < 2026-04-01'), ['D-2', 'D-3', 'D-4', 'D-5']);
    assert.deepEqual(search(box, 'placed = 2026-03-16'), ['D-4']);
    assert.deepEqual(search(box, 'placed != 2026-03-16 and placed <= 2026-03-13'), ['D-1', 'D-2', 'D-3']);
    assert.deepEqual(search(box, 'placed > 2026-04-02'), ['D-8', 'D-9']);
  } finally {
    box.cleanup();
  }
});

test('dates: days before today', () => {
  const box = files();
  try {
    assert.deepEqual(search(box, 'placed >= -30d', '--today', '2026-04-08'), ['D-3', 'D-4', 'D-5', 'D-6', 'D-7', 'D-8', 'D-9']);
    assert.deepEqual(search(box, 'placed < -7d', '--today', '2026-04-08'), ['D-1', 'D-2', 'D-3', 'D-4', 'D-5']);
    assert.deepEqual(search(box, 'placed = -1d', '--today', '2026-04-03'), ['D-7']);
  } finally {
    box.cleanup();
  }
});

test('dates: business days before today skip weekends and config holidays', () => {
  const box = files();
  try {
    // 2026-04-08 minus 5 business days, skipping 04-03 and 03-30: 04-07, 04-06, 04-02, 04-01, 03-31.
    assert.deepEqual(search(box, 'placed >= -5bd', '--today', '2026-04-08'), ['D-5', 'D-6', 'D-7', 'D-8', 'D-9']);
    assert.deepEqual(search(box, 'placed >= -4bd', '--today', '2026-04-08'), ['D-6', 'D-7', 'D-8', 'D-9']);
    // 10 business days back from 2026-03-31: 03-27 ... 03-16, then 03-13 (03-30 is a holiday).
    assert.deepEqual(search(box, 'placed >= -10bd and placed < 2026-03-31', '--today', '2026-03-31'), ['D-4']);
    assert.deepEqual(search(box, 'placed >= -11bd and placed < 2026-03-31', '--today', '2026-03-31'), ['D-3', 'D-4']);
  } finally {
    box.cleanup();
  }
});

test('dates: bad dates are refused', () => {
  const box = files();
  try {
    for (const query of ['placed > 2026-02-30', 'placed > soon', 'placed ~ 2026']) {
      const result = cli(['search', query, '--orders', box.path('orders.json'), '--config', box.path('config.json')]);
      assert.notEqual(result.code, 0, query);
    }
    const badToday = cli(['search', 'placed > -3d', '--orders', box.path('orders.json'), '--today', '04/08/2026']);
    assert.notEqual(badToday.code, 0);
  } finally {
    box.cleanup();
  }
});
