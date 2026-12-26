import assert from 'node:assert/strict';
import { test } from 'node:test';
import { pickShare, type ShareAi } from '../shared/spread';

const ai = (id: string, use: number | null, o: Partial<ShareAi> = {}): ShareAi => ({ id, head: { use, out: false }, busy: 0, last: 0, ...o });
const pick = (...l: ShareAi[]): string | undefined => pickShare(l)?.id;

test('one that is out is never picked, and with all of them out there is no pick', () => {
  assert.equal(pick(ai('a', 0.1, { out: true }), ai('b', 0.8)), 'b');
  assert.equal(pick(ai('a', 0.1, { head: { use: 0.1, out: true } }), ai('b', 0.8)), 'b');
  assert.equal(pick(ai('a', 0.1, { out: true })), undefined);
  assert.equal(pick(), undefined);
});

test('a burst of tasks spreads, though no reading has moved yet', () => {
  const l = [ai('a', 0.85), ai('b', 0.1), ai('c', 0.3)];
  const got = Array.from({ length: 6 }, () => {
    const p = pickShare(l)!;
    p.busy++;
    return p.id;
  });
  assert.deepEqual(got, ['b', 'c', 'a', 'b', 'c', 'a']);
});

test('nearly full ones wait until the rest are', () => {
  assert.equal(pick(ai('a', 0.93), ai('b', 0.5, { busy: 4 })), 'b');
  assert.equal(pick(ai('a', 0.97), ai('b', 0.93)), 'b');
});

test('one that charges per use only when no plan, free or local one has room', () => {
  assert.equal(pick(ai('key', null, { paid: true }), ai('plan', 0.8, { busy: 3 })), 'plan');
  assert.equal(pick(ai('key', null, { paid: true }), ai('plan', 0.95)), 'key');
});

test('no reading is neither empty nor full, and a tie goes to the one used longest ago', () => {
  assert.equal(pick(ai('quiet', null), ai('b', 0.7)), 'quiet');
  assert.equal(pick(ai('quiet', null), ai('b', 0.2)), 'b');
  assert.equal(pick(ai('a', null, { last: 9 }), ai('b', null, { last: 4 })), 'b');
});

// ── electron/spread.ts on stand-ins ──
import * as breaker from '../electron/breaker';
import * as spread from '../electron/spread';

const AIS = [
  { id: 'claude', name: 'Claude', kind: 'claude', enabled: true },
  { id: 'codex', name: 'Codex', kind: 'acp', enabled: true, command: 'codex' },
  { id: 'or', name: 'OpenRouter', kind: 'endpoint', enabled: true, models: ['m'] },
];
let settings: Record<string, unknown> = {};
(globalThis as unknown as { __fake: Record<string, unknown> }).__fake = {
  './store': { settings: () => settings, providers: () => AIS, provider: (id: string) => AIS.find((p) => p.id === id), threads: () => [], setLimits: () => undefined },
  './kip': { pickAgent: (id: string) => ({ provider: id, model: id === 'codex' ? '' : `${id}-model` }) },
  './runner': { canStart: (p: { enabled: boolean }) => p.enabled, kindOf: (p: { id: string }) => (p.id === 'or' ? 'paid' : 'plan'), isRunning: () => false },
};

test('off, fewer than two ticked, or the lead on an AI that is not ticked: everything starts where it did', () => {
  settings = {};
  assert.equal(spread.pick(), null);
  settings = { share: { on: false, ais: ['claude', 'codex'] } };
  assert.equal(spread.pick(), null);
  settings = { share: { on: true, ais: ['claude', 'gone'] } };
  assert.equal(spread.pick(), null);
  settings = { share: { on: true, ais: ['claude', 'codex'] } };
  assert.equal(spread.pick('or'), null);
});

test('only ticked AIs, spread, and never one that is out', () => {
  settings = { share: { on: true, ais: ['claude', 'codex'] } };
  const got = [1, 2, 3, 4].map(() => spread.pick()!.provider);
  assert.deepEqual([got.filter((x) => x === 'claude').length, got.filter((x) => x === 'codex').length], [2, 2]);
  breaker.mark('codex', 'limit', Date.now() + 3600_000);
  assert.deepEqual([1, 2, 3].map(() => spread.pick()!.provider), ['claude', 'claude', 'claude']);
  assert.equal(spread.pick()!.why, 'Started on Claude. New work is shared between Claude and Codex.');
  breaker.mark('claude', 'limit', Date.now() + 3600_000);
  assert.equal(spread.pick(), null);
});

test('accounts of one service: one of them takes part, and none by itself while the other is out', () => {
  AIS.push({ id: 'codex-0a1b2c3d', name: 'Codex (Work)', kind: 'acp', enabled: true, command: 'codex', accountOf: 'codex' } as (typeof AIS)[number]);
  breaker.clear('claude');
  breaker.clear('codex');
  // Many picks: the ones the tests above made still count for a minute.
  const three = (): string[] => [...new Set(Array.from({ length: 60 }).map(() => spread.pick()!.provider))].sort();
  settings = { share: { on: true, ais: ['claude', 'codex', 'codex-0a1b2c3d'] } };
  assert.deepEqual(three(), ['claude', 'codex']);
  settings = { share: { on: true, ais: ['claude', 'codex-0a1b2c3d'] } };
  assert.deepEqual(three(), ['claude', 'codex-0a1b2c3d']);
  breaker.mark('codex', 'limit', Date.now() + 3600_000);
  assert.deepEqual(three(), ['claude']);
  settings = { ...settings, defaultProvider: 'codex-0a1b2c3d' };
  assert.ok(three().includes('codex-0a1b2c3d'), 'the person put new threads there');
  breaker.clear('codex');
  AIS.pop();
});
