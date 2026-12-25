import assert from 'node:assert/strict';
import test from 'node:test';
import { twoModes } from '../shared/agentmodes';
import { closedLabel, modelGroups } from '../src/lib/models';
import { answerName, askTitle, automationAsk, plainAsk, plainFields, simpleGroups } from '../src/lib/simple';
import type { ProviderView } from '../shared/types';
import { railSplit, railToggle } from '../src/lib/rail';

test('two choices out of an agent’s own modes', () => {
  const codex = [
    { id: 'read-only', name: 'Read-only', description: 'Requires approval to edit files and access the internet.' },
    { id: 'workspace-write', name: 'Workspace access', description: 'Edit workspace files; ask before writing outside the workspace or accessing the network.' },
    { id: 'agent', name: 'Auto review', description: 'Only ask for actions detected as potentially unsafe' },
    { id: 'agent-full-access', name: 'Full access', description: 'Unrestricted access to the internet and any file on your computer' },
  ];
  assert.deepEqual([twoModes(codex)?.ask.id, twoModes(codex)?.go.id], ['read-only', 'agent']);
  assert.equal(twoModes([{ id: 'plan', name: 'Plan' }, { id: 'full', name: 'Full access' }]), null, 'never the one that asks nothing');
  assert.equal(twoModes([]), null);
});
test('Simple’s bar: the Brain, and the rest behind the dots', () => {
  const s = railSplit(undefined, true);
  assert.deepEqual(s.pinned, ['list', 'brain']);
  assert.deepEqual(s.rest, ['search', 'automations', 'activity', 'board', 'plugins']);
  assert.deepEqual(railToggle(undefined, 'search', undefined, true), ['list', 'brain', 'search']);
  assert.deepEqual(railSplit(['search', 'models'], true, ['list', 'brain']).pinned, ['search'], 'a pin of their own stays');
});
test('an approval in plain words, whatever the agent calls its step', () => {
  assert.equal(askTitle('Set-Content -LiteralPath hello.txt', 'execute'), 'Can it run this command?');
  assert.ok(!plainAsk('Set-Content -LiteralPath hello.txt', 'execute').includes('Set-Content'));
  assert.equal(answerName('allow_once', 'Yes, proceed'), 'Yes');
  assert.match(answerName('allow_always', `Yes, and don't ask again for commands that start with \`${'x'.repeat(90)}\``), /for commands that start with/, 'what a lasting yes covers stays readable');
});

const prov = (p: Partial<ProviderView> & { id: string; kind: string }): ProviderView => ({ name: p.id, enabled: true, hasKey: false, ...p }) as ProviderView;
const list = (n: number, tag: string): Array<{ value: string; name: string }> => Array.from({ length: n }, (_, i) => ({ value: `${tag}${i}`, name: `${tag}${i}` }));
test('Simple’s model menu holds everything that is set up, short', () => {
  const all = [
    prov({ id: 'claude', kind: 'claude', name: 'Claude', signedOut: true }),
    prov({ id: 'ollama', kind: 'endpoint', name: 'Ollama', local: true, models: ['llama3', 'qwen3-coder:30b'] }),
    prov({ id: 'openrouter', kind: 'endpoint', name: 'OpenRouter', models: list(12, 'm').map((m) => m.value) }),
    prov({ id: 'codex', kind: 'acp', name: 'Codex', agentModels: list(4, 'gpt') }),
    prov({ id: 'opencode', kind: 'acp', name: 'OpenCode', agentModels: [{ value: 'pickle', name: 'Pickle', free: true }, ...list(20, 'paid')] }),
    prov({ id: 'free', kind: 'endpoint', name: 'Free models', models: ['auto', 'kilo/a'] }),
  ];
  const cur = { pid: 'openrouter', model: 'm11' };
  const full = modelGroups(all, { current: cur });
  const g = simpleGroups(full, 'openrouter::m11');
  assert.deepEqual(g.map((x) => x.label), ['Codex', 'Ollama · this machine', 'OpenCode', 'OpenRouter', 'Free', 'Claude'], 'by name, free last, a Claude nobody is signed in to after that');
  const at = (label: string) => g.find((x) => x.label.startsWith(label))!;
  assert.equal(at('Codex').options.length, 5, 'a short agent list is shown whole');
  assert.deepEqual([at('OpenCode').options.length, at('OpenCode').more?.length], [2, 20]);
  assert.ok(at('OpenRouter').options.some((o) => o.value === 'openrouter::m11'), 'the one in use is in sight');
  assert.doesNotMatch(at('Claude').hint!, /General/);
  const values = (x: typeof full): string[] => x.flatMap((y) => [...y.options, ...(y.more ?? [])].map((o) => o.value)).sort();
  assert.deepEqual(values(g), values(full), 'nothing is left out');
  // The closed button: short, or it was cut at every size.
  for (const x of [full, g]) assert.equal(closedLabel(x, 'free::auto'), 'Free models');
  assert.equal(closedLabel(full, 'opencode::pickle'), 'OpenCode / Pickle');
  assert.equal(closedLabel(full, 'nothing::here'), 'here');
  const gone = simpleGroups(modelGroups(all, { current: { pid: 'ollama', model: 'old' } }), 'ollama::old');
  assert.deepEqual(gone.filter((x) => x.options.some((o) => o.value === 'ollama::old')).map((x) => x.label), ['Now']);
});
test('an automation is named by its name, not a piece of its id', () => {
  const autos = [{ id: 'bcfb5c90-1', name: 'Good evening', schedule: { kind: 'daily' as const, time: '18:00', days: [1, 2] } }];
  assert.deepEqual(automationAsk('mcp__krypt__set_automation', { automation: 'bcfb5c90', on: false }, autos), { title: 'Can it turn off "Good evening"?', fields: { automation: 'Good evening', starts: 'Monday, Tuesday at 18:00' } });
  const watching = [{ ...autos[0], schedule: { kind: 'manual' as const }, event: { kind: 'files' as const, folder: 'in' } }];
  assert.equal(automationAsk('mcp__krypt__set_automation', { automation: 'bcfb5c90', on: true }, watching)?.fields.starts, 'By hand, or when something it watches happens');
  assert.equal(automationAsk('mcp__krypt__set_automation', { automation: 'nothing', on: true }, autos), null);
  assert.equal(automationAsk('mcp__krypt__start_thread', { automation: 'bcfb5c90' }, autos), null);
  assert.doesNotMatch(plainAsk('Write') + plainAsk('Edit') + plainAsk('x', 'edit'), /folder it works in/);
});

test('a plugin question lists every field in words', () => {
  assert.deepEqual(plainFields({ name: 'New files', days: [1, 5], worktree: false, max_runs: 3, to: { a: 1 } }), [
    ['Name', 'New files'],
    ['Days', 'Monday, Friday'],
    ['Worktree', 'No'],
    ['Max runs', '3'],
    ['To', '{\n  "a": 1\n}'],
  ]);
});
