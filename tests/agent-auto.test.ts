// Auto on any agent, from the lists the agent hands over (shared/agentTiers.ts, shared/modelNames.ts,
// electron/route.ts).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as breaker from '../electron/breaker';
import * as route from '../electron/route';
import { guess, near, routable, tiersByPrice } from '../shared/agentTiers';
import { levelIn, match } from '../shared/modelNames';
import { DEFAULT_ROUTING, type ThreadMeta } from '../shared/types';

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

// The same through route.choose, on a stand-in agent with three models.
const HOUR = 3600_000;
const three = ['gpt-6-astra', 'gpt-6-sol', 'gpt-6-luna'];
const settings: Record<string, unknown> = { routing: { ...DEFAULT_ROUTING } };
Object.assign(globalThis, {
  __fake: { './store': { settings: () => settings, settingsFor: () => settings, threads: () => [], provider: (id: string) => ({ id, kind: id === 'claude' ? 'claude' : 'acp', name: id, enabled: true }), providers: () => [] } },
});
route.init({ rows: () => [], judge: async () => '', log: () => undefined });
const agent = (tier?: 'small' | 'normal' | 'hard', value = 'gpt-6-sol', more: object = {}): ThreadMeta =>
  ({
    id: 'a', projectId: '', title: '', provider: 'codex', model: '', effort: 'high', mode: 'ask', auto: true, createdAt: 0, updatedAt: 0, costUsd: 0,
    agent: { modes: [], options: [{ id: 'model', name: 'Model', category: 'model', value, choices: three.map((v) => ({ value: v, name: v })) }] },
    ...(tier ? { sessionId: 's', route: { tier, key: `codex::${value}`, why: '', at: Date.now() - HOUR } } : {}),
    ...more,
  }) as unknown as ThreadMeta;
const pick = async (meta: ThreadMeta, text: string, idle = HOUR, machine = false): Promise<string | undefined> => (await route.choose(meta, text, 0, Date.now() - idle, machine))?.key.split('::')[1];

test('a go-ahead keeps the model that planned the work; a thank you or more work does not', async () => {
  for (const t of ['go ahead', 'yes, build it like that', 'option 2', 'ok, do it']) assert.equal(await pick(agent('hard', 'gpt-6-astra'), t), 'gpt-6-astra', t);
  assert.equal(await pick(agent('hard', 'gpt-6-astra'), 'thanks!'), 'gpt-6-luna');
  assert.equal(await pick(agent('hard', 'gpt-6-astra'), 'yes, and also make the emails html'), 'gpt-6-sol');
});
test('a model by its name, up and down, whoever makes it', async () => {
  for (const t of ['use astra for this: fix the parser', 'switch to gpt-6-astra and fix the parser', 'can you please use Astra for this', 'fix the parser. Use `gpt-6-astra`', 'run it on the astra model']) assert.equal(await pick(agent(), t), 'gpt-6-astra', t);
  assert.equal(await pick(agent('hard', 'gpt-6-astra'), 'use luna for this: fix the parser', 1000), 'gpt-6-luna', 'down, while warm');
});
test('not when it is refused, only mentioned, or fits every model', async () => {
  for (const t of ["don't use astra, just fix the parser", 'please don’t use astra, fix the parser', "I don't want to use astra for this, fix the parser", 'we use astra for this in the cost page, fix the parser', 'compare our spend with astra and write it in costs.md', 'use astra for the summary endpoint in api.ts', 'add a button that says "switch to astra"', 'use gpt-6 for this: fix the parser', 'use opus for this: fix the parser']) assert.equal(await pick(agent(), t), 'gpt-6-sol', t);
});
test('a name that is also a plain word needs more than standing there', async () => {
  settings.routing = { ...DEFAULT_ROUTING, agents: { x: { small: 'gemini-4-flash-lite', normal: 'gemini-4-flash', hard: 'mistral-large' } } };
  const x = (): ThreadMeta => agent(undefined, 'gemini-4-flash', { provider: 'x', agent: undefined });
  assert.equal(await pick(x(), 'use flash lite for this: write the parser docs'), 'gemini-4-flash-lite');
  assert.equal(await pick(x(), 'use flash for this: write the parser docs'), 'gemini-4-flash');
  assert.equal(await pick(x(), 'use large, bold titles on the home page'), 'gemini-4-flash');
  assert.equal(await pick(x(), 'use the large model. the parser is hard'), 'mistral-large');
  settings.routing = { ...DEFAULT_ROUTING };
});
test('a step up on an agent: bigger only, and nothing when nothing bigger can answer', async () => {
  const failing = agent('normal', 'gpt-6-sol', { stepUp: Date.now() });
  assert.equal(await pick(failing, 'still failing', HOUR, true), 'gpt-6-astra');
  breaker.mark('codex::gpt-6-astra', 'limit', Date.now() + HOUR);
  assert.equal(await route.choose(failing, 'still failing', 0, 0, true), null);
  breaker.clear('codex');
});
test('one model sorted by thinking level: a step up thinks harder', async () => {
  const levels = ['low', 'medium', 'high'].map((v) => ({ value: v, name: v }));
  const one = (value: string) => ({ provider: 'grok', agent: { modes: [], options: [{ id: 'model', name: 'Model', category: 'model', value: 'grok-build', choices: [{ value: 'grok-build', name: 'Grok' }] }, { id: 't', name: 'T', category: 'thought_level', value, choices: levels }] } });
  settings.agentGuess = { grok: { tiers: {}, effort: { small: 'low', normal: 'medium', hard: 'high' } } };
  const up = (level: string) => route.choose(agent('normal', 'grok-build', { ...one(level), stepUp: Date.now() }), 'x', 0, 0, true);
  assert.equal((await up('medium'))?.agentEffort, 'high');
  assert.equal(await up('high'), null);
});
