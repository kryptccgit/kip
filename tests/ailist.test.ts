// The list of AIs for Kip and for team leads (electron/ailist.ts).
import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import { aiLines } from '../electron/ailist';
import * as breaker from '../electron/breaker';

const now = Date.now();
const providers = [
  { id: 'free', kind: 'endpoint', name: 'AAA free', enabled: true, models: ['auto', 'x'] },
  { id: 'zeta', kind: 'acp', name: 'Zeta', enabled: true },
  { id: 'claude', kind: 'claude', name: 'Claude', enabled: true },
  { id: 'local', kind: 'endpoint', name: 'Home server', enabled: true, local: true, models: ['tiny'] },
  { id: 'empty', kind: 'endpoint', name: 'Empty', enabled: true, models: [] },
  { id: 'beta', kind: 'acp', name: 'beta', enabled: true },
  { id: 'off', kind: 'acp', name: 'Off', enabled: false },
];
let settings: Record<string, unknown>;
beforeEach(() => {
  settings = { defaultProvider: 'zeta', failover: ['local::tiny'], agentModels: { zeta: { models: [{ value: 'z-1', name: 'Z 1' }] } } };
  (globalThis as { __fake?: unknown }).__fake = { './store': { settings: () => settings, providers: () => providers, provider: (id: string) => providers.find((p) => p.id === id) } };
  for (const p of providers) breaker.clear(p.id);
});
const names = (l: string[]): string[] => l.map((x) => /^- (.+?) \(/.exec(x)![1]);

test('by name, free ones last, nothing that is off or has no model', () => {
  assert.deepEqual(names(aiLines([], now)), ['beta', 'Claude', 'Home server', 'Zeta', 'AAA free']);
  settings.claudeOut = true;
  assert.deepEqual(names(aiLines([], now)), ['beta', 'Home server', 'Zeta', 'AAA free']);
});

test('one that is out says until when, also with a backup and with no model listed', () => {
  breaker.mark('beta', 'limit', now + 3 * 3600_000);
  breaker.mark('zeta::z-1', 'limit', now + 3600_000);
  breaker.mark('local', 'limit');
  const line = (n: string): string => aiLines([], now).find((l) => l.startsWith(`- ${n} `))!;
  assert.match(line('beta'), / · OUT until (?!about)/);
  assert.match(line('Zeta'), / · z-1 OUT until /);
  assert.match(line('Home server'), / · OUT until about /, 'a time nobody gave is a guess');
  assert.doesNotMatch(line('Claude'), /OUT/);
});

test('what is left is shown for any AI, and never made up', () => {
  const rows = [{ type: 'agent:beta:week', status: 'allowed' as const, utilization: 0.97, resetsAt: now + 86_400_000, at: now }];
  const l = aiLines(rows, now);
  assert.match(l.find((x) => x.startsWith('- beta'))!, /97%/);
  for (const n of ['Claude', 'Zeta', 'Home server', 'AAA free']) assert.doesNotMatch(l.find((x) => x.startsWith(`- ${n}`))!, /%/, n);
});
