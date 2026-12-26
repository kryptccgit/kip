import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { available, layer, tally } from '../electron/ultra';
import { KIP } from '../shared/types';
import { ultraBar, ultraOn, workflowName } from '../shared/ultra';

const t = (x: object = {}) => ({ projectId: 'p', ...x }) as Parameters<typeof ultraOn>[0];

test('only a thread switched on, on Claude itself, opens with it', () => {
  assert.equal(ultraOn(t(), 'claude', false), false);
  assert.equal(ultraOn(t({ ultra: true }), 'claude', false), true);
  for (const kind of ['endpoint', 'acp']) assert.equal(ultraOn(t({ ultra: true }), kind, false), false);
  assert.equal(ultraOn(t({ ultra: true }), 'claude', true), false, 'an automation run');
  for (const x of [{ scan: {} }, { reping: { role: 'driver' } }]) assert.equal(ultraOn(t({ ultra: true, ...x }), 'claude', false), false);
  assert.equal(ultraOn(t({ ultra: true, side: 'x' }), 'claude', false), true, "a side chat keeps its thread's tools");
});

test("Kip's own chat can have it", () => {
  assert.equal(ultraBar(t({ projectId: KIP }), 'claude', 'Claude'), null);
  assert.equal(ultraOn(t({ ultra: true, projectId: KIP }), 'claude', false), true);
});

test('the switch says why it is not for a thread', () => {
  assert.equal(ultraBar(t(), 'claude', 'Claude'), null);
  assert.match(ultraBar(t(), 'acp', 'Codex') ?? '', /Claude only\. Codex/);
  for (const x of [{ side: 'a' }, { reviewOf: 'a' }, { scan: {} }, { reping: {} }, { crew: {} }]) assert.ok(ultraBar(t(x), 'claude', 'Claude'));
  assert.ok(ultraBar(t(), 'claude', 'Claude', true));
});

test("a person's own no to workflows is not written over", () => {
  const dir = fs.mkdtempSync(path.join(process.env.KRYPT_TEST_TMP!, 'ultra-'));
  assert.deepEqual(layer(dir, dir), { ultracode: true, enableWorkflows: true });
  fs.writeFileSync(path.join(dir, 'settings.json'), '{ "enableWorkflows" : false }');
  assert.deepEqual(layer(dir, dir), { ultracode: true });
});

test('a turn with a workflow ends with one result line', () => {
  const first = tally(null, { rid: 'a', ok: true, cost: 0.1, ms: 700, turns: 2 }, 1_000);
  assert.deepEqual(first, { rid: 'a', ok: true, cost: 0.1, ms: 700, turns: 2, at: 1_000 });
  const end = tally(first, { rid: 'b', ok: false, error: 'cut', cost: 0.4, ms: 50, turns: 1 }, 61_000);
  assert.deepEqual(end, { rid: 'a', ok: false, error: 'cut', cost: 0.5, ms: 60_700, turns: 3, at: 61_000 });
  assert.equal(tally({ ...end, at: 61_000 }, { rid: 'c', ok: true, cost: 0, ms: 9, turns: 1 }, 62_000).error, undefined);
});

test("a workflow's name comes from its script", () => {
  assert.equal(workflowName({ script: "export const meta = { name: 'find-bugs', description: 'x' }" }), 'find-bugs');
  assert.equal(workflowName({ name: 'saved' }), 'saved');
  assert.equal(workflowName({}), '');
});

test("Claude Code's own answer, or nothing", async () => {
  const q = (v: unknown) => ({ getSettings: async () => ({ applied: { ultracodeAvailable: v } }) });
  assert.equal(await available(q(true)), true);
  assert.equal(await available(q(false)), false);
  assert.equal(await available(q(undefined)), null);
  assert.equal(await available({}), null);
  assert.equal(await available({ getSettings: async () => Promise.reject(new Error('closed')) }), null);
});
