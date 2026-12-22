// Auto on any agent, from the lists the agent hands over (shared/agentTiers.ts, shared/modelNames.ts).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { guess, near, routable, tiersByPrice } from '../shared/agentTiers';
import { levelIn, match } from '../shared/modelNames';

const list = new Map(
  Object.entries({
    'gemini-4-neon': { p: 3, created: 9 }, 'gemini-3-neon': { p: 5, created: 1 }, 'gemini-4-hydrogen': { p: 1.5, created: 8 }, 'gemini-3.1-pro-preview': { p: 2, created: 2 },
    'claude-sonnet-5.6': { p: 2, created: 7 }, 'gpt-6-sol': { p: 2.1, created: 6 }, 'qwen3.8-max': { p: 4, created: 5 }, 'gpt-5.1-codex-max': { p: 6, created: 4 }, 'grok-4.7': { p: 2.2, created: 4 },
  }),
);
test('names as agents write them find their price', () => {
  const of = (n: string) => match(n, list)?.p ?? null;
  assert.deepEqual(['Gemini Neon (Medium)', 'Gemini Hydrogen (High)', 'gemini-4-neon-xhigh', 'Gemini 3.1 Pro (High)', 'claude-sonnet-5-6-thinking', 'openai/gpt-6-sol-high', 'qwen3.8-max', 'gpt-5.1-codex-max'].map(of), [3, 1.5, 3, 2, 2, 2.1, 4, 6]);
});
test('and what is not on the list finds nothing', () => {
  for (const n of ['auto', 'Auto (Gemini 3)', 'Orchestrator (Neon)', 'grok-build', 'gpt-7-sol', 'gemini', 'qwen3.9-max']) assert.equal(match(n, list), null, n);
});
test('one model per thinking level: the level that suits the tier', () => {
  assert.deepEqual([levelIn('sol-high'), levelIn('Gemini Neon (Low)'), levelIn('sol')], ['high', 'low', '']);
  const each = (m: string, p: number) => ['low', 'medium', 'high'].map((l) => ({ value: `${m}-${l}`, input: p, output: p }));
  assert.deepEqual(tiersByPrice([...each('astra', 10), ...each('sol', 2), ...each('luna', 0.1)]), { small: 'luna-low', normal: 'sol-medium', hard: 'astra-high' });
});
const m = (value: string, free?: boolean) => ({ value, name: value, free });
test('no prices: small by name, the rest on the model the agent is on', () => {
  assert.deepEqual(guess([m('auto'), m('gemini-pro'), m('gemini-flash')], 'auto'), { tiers: { small: 'gemini-flash', normal: 'auto', hard: 'auto' } });
  assert.deepEqual(guess([m('big'), m('big-mini')], 'big-mini'), { tiers: { small: 'big-mini', normal: 'big-mini', hard: 'big' } });
});
test('one model: its thinking level', () => {
  const levels = (value: string) => ({ value, choices: ['low', 'medium', 'high', 'max'].map((v) => m(v)) });
  assert.deepEqual(guess([m('grok-build')], 'grok-build', levels('medium')), { tiers: {}, effort: { small: 'low', normal: 'medium', hard: 'high' } });
  assert.equal(guess([m('grok-build')], 'grok-build', levels('max'))!.effort!.hard, 'max');
  assert.equal(guess([m('grok-build')], 'grok-build'), null);
});
test('never from free to paid, never to another service', () => {
  const all = [m('zen/a', true), m('zen/b', true), m('zen/c'), m('openai/d')];
  assert.deepEqual(near(all, 'zen/a').map((x) => x.value), ['zen/a', 'zen/b']);
  assert.deepEqual(near(all, 'zen/c').map((x) => x.value), ['zen/a', 'zen/b', 'zen/c']);
  assert.equal(near(all, undefined).length, 4);
});
test('an agent with a guess can be put on Auto, and not with sorting off', () => {
  const p = { id: 'x', kind: 'acp' }, g = guess([m('pro'), m('flash')], 'pro')!;
  assert.ok(routable(undefined, p, undefined, g));
  assert.ok(!routable({ byPrice: false, agents: {} } as never, p, undefined, g));
});
