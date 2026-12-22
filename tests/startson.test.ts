// What new threads start on: when its AI is turned off (shared/startson.ts), whose models Auto picks among
// (shared/tune.ts, autoRunsOn), what Simple's menu says about an agent's models, and projects told apart in a list.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { insteadOf, startModel } from '../shared/startson';
import { autoRunsOn } from '../shared/tune';
import { DEFAULT_CLAUDE, DEFAULT_ROUTING, type ProviderView } from '../shared/types';
import { modelGroups, OFF } from '../src/lib/models';
import { projectPicks } from '../src/lib/newThread';
import { modelNotes, simpleGroups } from '../src/lib/simple';

const P = (p: Partial<ProviderView> & { id: string; kind: string }): ProviderView => ({ name: p.id, enabled: true, hasKey: false, ...p }) as ProviderView;
const claude = P({ id: 'claude', kind: 'claude', name: 'Claude' });
const codex = P({ id: 'codex', kind: 'acp', name: 'Codex', agentModels: ['gpt-6.3-astra', 'gpt-6.2-astra', 'gpt-6.2-sol', 'gpt-6.1-terra', 'gpt-6.1-sol', 'gpt-6-astra', 'gpt-6-sol', 'gpt-6-luna', 'gpt-5.6-luna'].map((value) => ({ value, name: value.slice(4) })) });
const ollama = P({ id: 'ollama', kind: 'endpoint', name: 'Ollama', local: true, models: ['qwen3:30b', 'qwen3:8b'] });
const free = P({ id: 'free', kind: 'endpoint', name: 'Free models', models: ['auto'] });
const off = P({ id: 'kryptcode', kind: 'acp', name: 'Krypt Code', enabled: false });

test('the AI new threads start on is turned off: the one used last, else one on a plan, else the rest', () => {
  assert.equal(insteadOf([claude, codex, off], false, ['kryptcode', 'codex', 'claude'])?.id, 'codex');
  assert.equal(insteadOf([codex, claude, off], false, [])?.id, 'claude', 'by name');
  assert.equal(insteadOf([claude, codex, off], true, ['claude'])?.id, 'codex', 'nobody signed in to Claude');
  assert.equal(insteadOf([claude, ollama, off], undefined, [])?.id, 'ollama', 'a sign-in nobody has read goes last');
  assert.equal(insteadOf([free, off], true, []), null, 'free models with no service on answer nothing');
  assert.equal(insteadOf([{ ...ollama, keyRefused: true }, off], true, []), null);
  assert.deepEqual([claude, codex, ollama, free].map(startModel), [DEFAULT_CLAUDE, '', 'qwen3:30b', 'auto']);
});

test('Auto says whose models it picks among', () => {
  const s = { defaultProvider: 'codex', routing: { ...DEFAULT_ROUTING, enabled: true, newThreads: true } };
  const all = [claude, codex, ollama, free, off];
  assert.equal(autoRunsOn(s, all), 'Codex');
  assert.equal(autoRunsOn(s, all, 'claude'), 'Claude');
  assert.equal(autoRunsOn(s, all, 'ollama'), 'Ollama');
  const mixed = { ...s, routing: { ...s.routing, tiers: { ...s.routing.tiers, small: ['ollama::qwen3:8b'] } } };
  assert.equal(autoRunsOn(mixed, all, 'claude'), 'Ollama, Claude');
  assert.equal(autoRunsOn({ ...s, claudeOut: true }, all, 'claude'), '', 'nothing can answer');
});

test('Simple says what an agent’s models are for, and that one is off', () => {
  const all = [claude, codex, off];
  const notes = modelNotes({}, all);
  const groups = modelGroups(all, { current: { pid: 'kryptcode', model: '' } });
  const g = simpleGroups(groups, 'kryptcode::', notes);
  const c = g.find((x) => x.label === 'Codex')!;
  assert.deepEqual(c.options.map((o) => o.label), ['Codex · its own pick', '6.3-astra · for hard work', '6.2-sol · good for most work', '6-luna · quick and cheap']);
  assert.equal(c.options.length + c.more!.length, 10, 'nothing is left out');
  assert.equal(g.find((x) => x.label === 'Krypt Code')!.hint, OFF);
});

test('chats without a project are told apart, and a scan’s folder is left out', () => {
  const projects = [{ id: 'a', name: 'shop' }, { id: 's1', name: 'Scratch', scratch: true }, { id: 's2', name: 'Scratch', scratch: true }, { id: 'x', name: 'scan', scan: true }];
  const threads = [{ projectId: 's1', title: 'Pear page' }, { projectId: 's2', title: 'Side', side: 't' }, { projectId: 's2', title: 'Snake game' }];
  assert.deepEqual(projectPicks(projects, threads).map((p) => p.name), ['shop', 'Scratch: Pear page', 'Scratch: Snake game']);
});
