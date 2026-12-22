// How dollars are written, and whose they are (src/lib/format.ts, src/lib/planCost.ts).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { smallUsd } from '../src/lib/format';
import { claudeShare } from '../src/lib/planCost';
import type { Item } from '../shared/types';

test('a cheap turn never reads as free', () => {
  assert.equal(smallUsd(0.00032749), '$0.00033');
  assert.equal(smallUsd(0.0026), '$0.003');
  assert.equal(smallUsd(0.4), '$0.400');
  assert.equal(smallUsd(0.0000004), '<$0.000001');
  assert.equal(smallUsd(0), '$0');
});

const turn = (costUsd: number, provider?: string): Item => ({ kind: 'result', id: `${costUsd}${provider}`, ok: true, costUsd, provider, durationMs: 1, turns: 1 });

test('a thread that moved keeps what each turn ran on', () => {
  assert.equal(claudeShare([turn(0.1, 'claude')], 'codex'), 'all');
  assert.equal(claudeShare([turn(0.1, 'claude'), turn(0, 'codex')], 'codex'), 'all', 'a turn with no cost says nothing about the sum');
  assert.equal(claudeShare([turn(0.1, 'openrouter')], 'claude'), 'none');
  assert.equal(claudeShare([turn(0.1, 'openrouter'), turn(0.1, 'claude')], undefined), 'some');
});
test('turns from before that was kept go by what the thread is on', () => {
  assert.equal(claudeShare([turn(0.1)], undefined), 'all');
  assert.equal(claudeShare([turn(0.1)], 'codex'), 'none');
  assert.equal(claudeShare([], 'claude'), 'all');
});
