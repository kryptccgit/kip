// How much of its allowance an AI has left, off the limit rows (shared/headroom.ts).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { headLine, headOf, modelFull } from '../shared/headroom';
import type { LimitInfo } from '../shared/types';

const NOW = 1_800_000_000_000;
const HOUR = 3600_000;
const row = (type: string | undefined, utilization: number | undefined, o: Partial<LimitInfo> = {}): LimitInfo => ({ status: 'allowed', type, utilization, at: NOW, ...o });

test('Claude: its fullest window, whatever the reset is counted in', () => {
  const rows = [row('five_hour', 0.42, { resetsAt: (NOW + HOUR) / 1000 }), row('seven_day', 0.81, { resetsAt: NOW + 48 * HOUR }), row(undefined, 0.1), row('agent:codex:primary', 0.99)];
  assert.deepEqual(headOf('claude', rows, NOW), { use: 0.81, out: false, resetsAt: NOW + 48 * HOUR, at: NOW });
  assert.equal(headOf('claude', [rows[0]], NOW).resetsAt, NOW + HOUR);
  assert.equal(headOf('claude', [row(undefined, undefined, { status: 'rejected' })], NOW).out, true, 'a refusal that named no window');
});
test('any other AI: its own rows only', () => {
  const rows = [row('five_hour', 0.9), row('agent:codex:primary', 0.3, { resetsAt: NOW + HOUR }), row('agent:codex:secondary', 1, { status: 'rejected', resetsAt: NOW + 30 * HOUR }), row('agent:minimax:weekly', 0.5)];
  assert.deepEqual(headOf('codex', rows, NOW), { use: 1, out: true, resetsAt: NOW + 30 * HOUR, at: NOW });
  assert.deepEqual(headOf('minimax', rows, NOW).use, 0.5);
  assert.deepEqual(headOf('gemini', rows, NOW), { use: null, out: false });
});
test('two full windows: out until the later one resets', () => {
  const full = (type: string, h: number): LimitInfo => row(type, 1, { status: 'rejected', resetsAt: NOW + h * HOUR });
  for (const rows of [[full('five_hour', 2), full('seven_day', 50)], [full('seven_day', 50), full('five_hour', 2)]]) assert.equal(headOf('claude', rows, NOW).resetsAt, NOW + 50 * HOUR);
  assert.equal(headOf('claude', [full('five_hour', 2), row('seven_day', 0.9, { resetsAt: NOW + 50 * HOUR })], NOW).resetsAt, NOW + 2 * HOUR);
});
test('a balance or a key limit is money, not a window, and never counts as full', () => {
  const credit = row('agent:deepseek:usd', undefined, { status: 'rejected', value: '$0.00 left' });
  assert.deepEqual(headOf('deepseek', [credit], NOW), { use: null, out: false, value: '$0.00 left', at: NOW });
  const key = [row('agent:openrouter:key', 0.9), row('agent:openrouter:credit', undefined, { value: '$4.12 left' })];
  assert.deepEqual(headOf('openrouter', key, NOW), { use: null, out: false, value: "90% of the key's limit used, $4.12 left", at: NOW });
});
test('tools, own counts, a refusal to say, and the free models say nothing', () => {
  const rows = [row('agent:zai:tools', 1, { status: 'rejected' }), row('agent:opencode:own', undefined, { used: { month: 5, week: 1, hours: 0 } }), row('agent:opencode:refused', undefined, { value: 'Not shared' }), row('agent:free:groq', undefined, { value: 'Ready' })];
  for (const id of ['zai', 'opencode', 'free']) assert.deepEqual(headOf(id, rows, NOW), { use: null, out: false }, id);
});
test('a window that has reset, and an extra usage row, are not used', () => {
  for (const r of [row('five_hour', 1, { status: 'rejected', resetsAt: NOW - 1 }), row('overage', 1, { status: 'rejected' }), row('seven_day_overage_included', 1, { status: 'rejected' })]) assert.deepEqual(headOf('claude', [r], NOW), { use: null, out: false }, r.type);
  assert.equal(headOf('codex', [row('agent:codex:primary', 1, { status: 'rejected', resetsAt: NOW - 1 })], NOW).out, false);
});
test('one model with a full week: that model, not the plan', () => {
  const rows = [row('five_hour', 0.2), row('seven_day_opus', 1, { status: 'rejected', resetsAt: NOW + HOUR }), row('seven_day_model:fable', 0.99), row('seven_day_overage_included', 1, { status: 'rejected' })];
  assert.equal(headOf('claude', rows, NOW).use, 0.2);
  assert.deepEqual(['claude-opus-5-6', 'claude-sonnet-5-6', 'claude-fable-5-2'].map((m) => modelFull(m, rows, NOW)), [true, false, false]);
  assert.equal(modelFull('claude-opus-5-6', rows, NOW + 2 * HOUR), false, 'after its reset');
  assert.equal(modelFull('claude-opus-5-6', [row('seven_day_model:-', 1)], NOW), false, 'a name with nothing to go by');
});
test('the line for a list of AIs', () => {
  assert.equal(headLine('gemini', [], NOW), '');
  assert.equal(headLine('codex', [row('agent:codex:primary', 0.42)], NOW), '42% of its limit used');
  assert.match(headLine('codex', [row('agent:codex:primary', 1, { status: 'rejected', resetsAt: NOW + HOUR, at: NOW - 3 * HOUR })], NOW), /^limit reached, resets .+, as of 3 h ago$/);
  assert.equal(headLine('deepseek', [row('agent:deepseek:usd', undefined, { value: '$4.12 left' })], NOW), '$4.12 left');
});
