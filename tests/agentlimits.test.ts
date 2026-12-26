import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { app } from 'electron';
import { planRows, refresh, refusedRow, resetOf, resetSoon, rows, statTokens } from '../electron/agentlimits';
import { longestFirst, main, short } from '../shared/limitring';
import type { LimitInfo } from '../shared/types';

const kryptRows = (x: unknown, now: number): LimitInfo[] => planRows('kryptcode', 'Krypt Code', x, now);

test('Krypt Code: three windows from its own answer, and nothing from another shape', () => {
  const rows = kryptRows({ data: { go: { rolling: { percent: 0, limited: false, resetsAt: 9 }, weekly: { percent: 5.3, limited: false, resetsAt: 9 }, monthly: { percent: 100, limited: true, resetsAt: 9 } } } }, 1);
  assert.deepEqual(rows.map((r) => [r.name, r.utilization, r.status]), [['Krypt Code 5-hour', 0, 'allowed'], ['Krypt Code weekly', 0.053, 'allowed'], ['Krypt Code monthly', 1, 'rejected']]);
  for (const x of [null, {}, { data: null }, { data: { go: 'x' } }, { data: { go: { weekly: { percent: 'a' } } } }]) assert.deepEqual(kryptRows(x, 1), []);
});

test('a refusal by its own service is said, any other failure is not, and its token count is read', () => {
  const r = refusedRow('kryptcode', 'Krypt Code', '{"message":"budgets are unavailable: StatusCode: non 2xx status code (401 GET https://x)"}\nHTTP 503', 1);
  assert.deepEqual([r?.type, r?.value], ['agent:kryptcode:refused', 'Not shared']);
  assert.equal(refusedRow('kryptcode', 'Krypt Code', 'HTTP 503 Service Unavailable', 1), null);
  assert.equal(statTokens('{"tokens":{"input":5,"output":2,"reasoning":1,"cache":{"read":10,"write":0}}}'), 18);
  assert.deepEqual(['', '{}', '{"tokens":3}'].map(statTokens), [null, null, null]);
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

// Codex's own session file is the one source that needs no network and no program.
const home = fs.mkdtempSync(path.join(os.tmpdir(), 'krypt-codex-'));
process.env.CODEX_HOME = home;
process.on('exit', () => fs.rmSync(home, { recursive: true, force: true }));
let off: string[] = [];
let added: Array<{ id: string; kind: string; name: string; enabled: boolean; accountOf: string }> = [];
(globalThis as { __fake?: unknown }).__fake = { './store': { settings: () => ({ agentLimitsOff: off }), providers: () => [...added], provider: (id: string) => (id === 'codex' ? { id, kind: 'acp', enabled: true } : added.find((p) => p.id === id)) } };
const MIN = 60_000;
const said = (primary: [number, number], secondary: [number, number], home0 = home): void => {
  const w = ([pct, inMin]: [number, number], minutes: number) => ({ used_percent: pct, window_minutes: minutes, resets_at: Math.round((Date.now() + inMin * MIN) / 1000) });
  const dir = path.join(home0, 'sessions', '2026', '12', '24');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'rollout-1.jsonl'), `${JSON.stringify({ timestamp: new Date().toISOString(), type: 'event_msg', payload: { type: 'token_count', rate_limits: { primary: w(primary, 300), secondary: w(secondary, 10080) } } })}\n`);
};
const inMin = (t: number | null): number | null => (t == null ? null : Math.round((t - Date.now()) / MIN));

test('when a full window resets: the last of them, and nothing under 95%', async () => {
  said([94, 60], [40, 5000]);
  assert.equal(await resetSoon('codex', 300), null);
  said([95, 60], [40, 5000]);
  assert.equal(inMin(await resetSoon('codex')), 60);
  said([100, 60], [97, 5000]);
  assert.equal(inMin(await resetSoon('codex')), 5000);
  assert.equal(inMin(resetOf('codex')), 5000);
  // Kept rows whose reset has passed by now say nothing.
  assert.equal(resetOf('codex', Date.now() + 6000 * MIN), null);
  assert.equal(resetOf('claude'), null);
});
test('tool allowances, token counts, balances and other AIs are no limit on its turns', () => {
  const now = 1_000;
  const row = (type: string, utilization?: number, resetsAt: number | undefined = 9_000): LimitInfo => ({ type, status: 'allowed', utilization, resetsAt, at: 1 });
  const ask = (...rows: LimitInfo[]): number | null => resetOf('zai', now, rows);
  assert.equal(ask(row('agent:zai:tools', 1), row('agent:zai:own', 1), row('agent:zai:refused', 1), row('agent:zai:credit'), row('agent:codex:primary', 1), row('five_hour', 1)), null);
  assert.equal(ask(row('agent:zai:tokens', 1, 500)), null);
  assert.equal(ask(row('agent:zai:tokens', 0.96), row('agent:zai:tools', 1, 20_000)), 9_000);
  // Its service says the window is used up, whatever the share.
  assert.equal(ask({ ...row('agent:zai:tokens', 0.9), status: 'rejected' }), 9_000);
});
test('a line written a moment after the refusal is still read, and threads refused together share one look', async () => {
  said([10, 60], [10, 5000]);
  setTimeout(() => said([100, 45], [10, 5000]), 400);
  const both = await Promise.all([resetSoon('codex'), resetSoon('codex')]);
  assert.deepEqual(both.map(inMin), [45, 45]);
});
test('two Codex accounts: each is read from its own folder, under its own name', async () => {
  const work = { id: 'codex-0a1b2c3d', kind: 'acp', name: 'Codex (Work)', enabled: true, accountOf: 'codex' };
  added = [work];
  const its = path.join(app.getPath('userData'), 'accounts', work.id);
  try {
    said([20, 60], [30, 5000]);
    said([100, 90], [40, 5000], its);
    await refresh(true);
    assert.deepEqual(rows().map((r) => [r.type, r.name, r.utilization]), [
      ['agent:codex:primary', 'Codex 5-hour', 0.2], ['agent:codex:secondary', 'Codex weekly', 0.3],
      ['agent:codex-0a1b2c3d:primary', 'Codex (Work) 5-hour', 1], ['agent:codex-0a1b2c3d:secondary', 'Codex (Work) weekly', 0.4],
    ]);
    assert.equal(inMin(await resetSoon(work.id)), 90);
    assert.equal(resetOf('codex'), null, 'one that is full says nothing about the other');
    off = [work.id];
    await refresh(true);
    assert.deepEqual(rows().map((r) => r.type), ['agent:codex:primary', 'agent:codex:secondary']);
  } finally {
    off = [];
    added = [];
    fs.rmSync(its, { recursive: true, force: true });
  }
});
test('a source the person switched off is not read', async () => {
  said([100, 45], [10, 5000]);
  off = ['codex'];
  assert.equal(await resetSoon('codex'), null);
  off = [];
});
