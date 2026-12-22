import assert from 'node:assert/strict';
import { test } from 'node:test';
import { planRows } from '../electron/agentlimits';
import { longestFirst, main, short } from '../shared/limitring';
import type { LimitInfo } from '../shared/types';

const kryptRows = (x: unknown, now: number): LimitInfo[] => planRows('kryptcode', 'Krypt Code', x, now);

test('Krypt Code: three windows from its own answer, and nothing from another shape', () => {
  const rows = kryptRows({ data: { go: { rolling: { percent: 0, limited: false, resetsAt: 9 }, weekly: { percent: 5.3, limited: false, resetsAt: 9 }, monthly: { percent: 100, limited: true, resetsAt: 9 } } } }, 1);
  assert.deepEqual(rows.map((r) => [r.name, r.utilization, r.status]), [['Krypt Code 5-hour', 0, 'allowed'], ['Krypt Code weekly', 0.053, 'allowed'], ['Krypt Code monthly', 1, 'rejected']]);
  for (const x of [null, {}, { data: null }, { data: { go: 'x' } }, { data: { go: { weekly: { percent: 'a' } } } }]) assert.deepEqual(kryptRows(x, 1), []);
});

test('the ring shows the month, else the week, and never one model or a tool count', () => {
  const r = (type: string, name = '', utilization: number | undefined = 0.1): LimitInfo => ({ type, name, utilization, status: 'allowed', at: 1 });
  assert.equal(main([r('five_hour'), r('seven_day'), r('seven_day_model:x', 'Claude weekly, X', 0.9)])?.type, 'seven_day');
  assert.equal(main([r('agent:kryptcode:rolling', 'Krypt Code 5-hour'), r('agent:kryptcode:monthly', 'Krypt Code monthly'), r('agent:kryptcode:weekly', 'Krypt Code weekly')])?.type, 'agent:kryptcode:monthly');
  assert.equal(main([r('agent:zai:tools', 'Z.ai tools this month', 0.9), r('agent:zai:tokens', 'Z.ai 5-hour')])?.type, 'agent:zai:tokens');
  assert.equal(main([]), undefined);
  assert.deepEqual(longestFirst([r('five_hour'), r('seven_day')]).map((x) => x.type), ['seven_day', 'five_hour']);
  assert.deepEqual([999, 45_300, 1_234_567, 254_000_000, 2_100_000_000].map(short), ['999', '45K', '1.2M', '254M', '2.1B']);
});
