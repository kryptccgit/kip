// Auto on a model server with nothing set up (shared/agentTiers.ts), and the figure a tuned Auto is shown with.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { canChat, nothingToSort, serviceTiers, sizeOfModel, untouched } from '../shared/agentTiers';
import { droppedLine, droppedPicks, freeSource, regex, wantsSignature } from '../shared/free';
import { shownAuto } from '../shared/tune';
import { DEFAULT_ROUTING, type FindModel, type ScanRun } from '../shared/types';

const at = (value: string, input: number, output: number) => ({ value, input, output });

test('a hosted server is sorted by list price, inside its own menu', () => {
  const p = { id: 'openai', kind: 'endpoint', enabled: true, models: ['big', 'mid', 'tiny'] };
  const priced = [at('big', 10, 40), at('mid', 2, 8), at('tiny', 0.1, 0.4), at('not-in-the-menu', 50, 200)];
  assert.deepEqual(serviceTiers(p, priced), { tiers: { small: 'tiny', normal: 'mid', hard: 'big' }, by: 'price' });
  assert.deepEqual(serviceTiers({ ...p, enabled: false }, priced).tiers, {});
});
test('a local server goes by the size in the names, and never by a price', () => {
  const p = { id: 'ollama', kind: 'endpoint', local: true, enabled: true, models: ['llama3.2:3b', 'qwen3-coder:30b', 'gemma3:12b', 'nomic-embed-text:1b'] };
  assert.deepEqual(serviceTiers(p, [at('llama3.2:3b', 9, 9), at('qwen3-coder:30b', 1, 1)]), { tiers: { small: 'gemma3:12b', normal: 'qwen3-coder:30b', hard: 'qwen3-coder:30b' }, by: 'size' });
});
test('nothing to sort: one model, no sizes, sizes too close, free models', () => {
  const p = { id: 'x', kind: 'endpoint', local: true, enabled: true };
  for (const models of [['a:7b'], ['alpha', 'beta'], ['a:7b', 'b:8b'], []]) assert.deepEqual(serviceTiers({ ...p, models }).tiers, {});
  assert.deepEqual(serviceTiers({ ...p, id: 'free', models: ['auto', 'a-70b', 'b-8b'] }).tiers, {});
});
test('the size of a model by its name', () => {
  assert.deepEqual(['qwen3-coder:30b', 'Llama-3.3-70B-Instruct', 'qwen3:0.6b', 'qwen3-30b-a3b', 'gpt-6', 'web2b'].map(sizeOfModel), [30, 70, 0.6, 30, null, null]);
});
test('the shipped tiers count as untouched until one changes', () => {
  assert.ok(untouched(structuredClone(DEFAULT_ROUTING)));
  assert.ok(!untouched({ tiers: { ...DEFAULT_ROUTING.tiers, small: [] } }));
});

test('background work on free or local models is not sent to Claude by itself', () => {
  const r = structuredClone(DEFAULT_ROUTING);
  const one = { id: 'ollama', kind: 'endpoint', local: true, enabled: true, models: ['qwen3-coder:30b'] };
  assert.ok(nothingToSort({ id: 'free', kind: 'endpoint', enabled: true, models: ['auto', 'a'] }, undefined, r));
  assert.ok(nothingToSort(one, undefined, r));
  assert.ok(nothingToSort(one, undefined, { ...r, tiers: { ...r.tiers, hard: ['claude::claude-next'] } }), 'a newer Claude switched in changes nothing');
  assert.ok(!nothingToSort({ ...one, models: ['qwen3-coder:30b', 'llama3.2:3b'] }, undefined, r), 'sorted inside the server');
  assert.ok(!nothingToSort(one, undefined, { ...r, tiers: { ...r.tiers, small: ['openai::mini'] } }), 'the person put another service in');
  assert.ok(!nothingToSort({ id: 'claude', kind: 'claude' }, undefined, r));
});
test('an embedding model is not one to talk to', () => {
  assert.deepEqual(['text-embedding-nomic-embed-text-v1.5', 'nomic-embed-text:latest', 'BAAI/bge-m3', 'zai-org/glm-4.7', 'qwen3-coder:30b'].map(canChat), [false, false, false, true, true]);
});
test('Gemini: only the free tier’s models, and which ones want their signature back', () => {
  const only = regex(freeSource('gemini')!.freeOnly)!;
  for (const m of ['gemini-2.5-flash-lite', 'gemini-3.1-flash-lite', 'gemini-3-flash-preview', 'gemini-3.8-flash', 'gemini-4-hydrogen', 'gemma-4-31b-it']) assert.ok(only.test(m), m);
  for (const m of ['gemini-4-neon', 'gemini-4-carbon', 'gemini-4-argon', 'gemini-3.1-pro-preview', 'gemini-3.1-flash-lite-image']) assert.ok(!only.test(m), m);
  assert.deepEqual(['gemini-3.1-flash-lite', 'gemini-4-hydrogen', 'gemini-2.5-flash-lite', 'gemma-4-31b-it'].map(wantsSignature), [true, true, false, false]);
});
test('free picks that were taken out are named, and stay named until the person has seen it', () => {
  assert.equal(droppedPicks(undefined, ['a', 'b'], ['a', 'b']), undefined);
  assert.deepEqual(droppedPicks(undefined, ['a', 'b'], ['a']), ['b']);
  assert.deepEqual(droppedPicks(['b'], ['a'], []), ['b', 'a']);
  assert.deepEqual(droppedPicks(['b'], ['a'], ['a']), ['b'], 'a later look that takes nothing out keeps the line');
  assert.equal(droppedLine('Google Gemini', ['x']), 'x is not on the list of free models for Google Gemini, so it was taken out of your picks.');
});

const run = (task: string, cost: number | null, ok = true): ScanRun => ({ task, ok, model: 'm', input: 1, output: 1, cacheRead: 0, cacheWrite: 0, cost, ms: 1 });
const model = (key: string, cost: number | null, ok = true): FindModel => ({ key, label: key, runs: ['a', 'b', 'c'].map((t) => run(t, cost, ok)) });
test('a tuned Auto is measured against the dearest model that did the same tasks', () => {
  const s = shownAuto({ models: [model('big', 0.4), model('mid', 0.1), model('half', 0.2)], chose: { normal: 'mid' } })!;
  assert.deepEqual([s.from, s.to, s.saves, s.ok, s.runs], ['big', 'mid', 75, 3, 3]);
});
test('no figure when it would not be true: a failed task, no price, no saving, stopped', () => {
  assert.equal(shownAuto({ models: [model('big', 0.4), model('mid', 0.1, false)], chose: { normal: 'mid' } }), null);
  assert.equal(shownAuto({ models: [model('big', null), model('mid', 0.1)], chose: { normal: 'mid' } }), null);
  assert.equal(shownAuto({ models: [model('big', 0.4), model('mid', 0.1)], chose: { normal: 'big' } }), null);
  assert.equal(shownAuto({ models: [model('big', 0.4), model('mid', 0.1)], chose: { normal: 'mid' }, stopped: 'Stopped.' }), null);
});
