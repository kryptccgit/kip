import assert from 'node:assert/strict';
import { beforeEach, mock, test } from 'node:test';
import * as automations from '../electron/automations';
import * as breaker from '../electron/breaker';
import type { Automation, Item, ThreadMeta } from '../shared/types';

const MIN = 60_000;
const HOUR = 60 * MIN;
const NINE = new Date(2026, 11, 14, 9, 0, 0).getTime();

let list: Automation[];
let started: string[] = [];
let error: string;
let breakerOn: boolean;
const store = {
  automations: () => list,
  saveAutomations: (l: Automation[]) => (list = l),
  project: () => ({ id: 'p', name: 'p', path: '.' }),
  provider: (id: string) => ({ id, name: id === 'codex' ? 'Codex' : 'Claude', kind: id === 'codex' ? 'acp' : 'claude', enabled: true, models: [] }),
  providers: () => [],
  settings: () => ({ breaker: breakerOn, failover: [], runLimits: { usd: 0 } }),
  thread: (id: string) => ({ id, projectId: 'p' }) as ThreadMeta,
  items: () => [{ kind: 'user', id: 'u', text: 'go' }, { kind: 'result', id: 'r', ok: false, error }] as Item[],
  id: () => `id${Math.random()}`,
};
(globalThis as { __fake?: unknown }).__fake = { './store': store };

const daily = (o: Partial<Automation> = {}): Automation =>
  ({ id: 'a', name: 'a', projectId: 'p', prompt: 'go', provider: 'codex', model: '', enabled: true, schedule: { kind: 'daily', time: '09:00', days: [0, 1, 2, 3, 4, 5, 6] }, threadPer: 'run', runs: [], failures: 0, nextRun: NINE, ...o }) as Automation;

const a = (): Automation => list[0];
const settle = async (): Promise<void> => {
  for (let i = 0; i < 30; i++) await Promise.resolve();
};
/** The runs that started end well. */
const endAll = (): void => started.forEach((_, i) => automations.onThread(`t${i + 1}`, 'done'));
/** Time passes in steps of the app's own heartbeat. */
const pass = async (ms: number): Promise<void> => {
  for (let left = ms; left > 0; left -= 30_000) {
    mock.timers.tick(Math.min(left, 30_000));
    await settle();
    endAll();
  }
};

beforeEach(() => {
  // One a test started itself.
  endAll();
  mock.timers.reset();
  mock.timers.enable({ apis: ['Date', 'setTimeout', 'setInterval'], now: NINE - 5 * MIN });
  started = [];
  error = '';
  breakerOn = true;
  breaker.clear('codex');
  breaker.clear('codex', 'big');
});
const init = (x: Automation): void => {
  list = [x];
  automations.init(
    new Proxy(
      {
        newThread: async () => {
          started.push(new Date().toTimeString().slice(0, 5));
          return { id: `t${started.length}`, projectId: 'p' } as ThreadMeta;
        },
      } as Record<string, unknown>,
      { get: (o, k: string) => o[k] ?? (() => undefined) },
    ) as never,
  );
};
const outUntil = (t: number): void => breaker.mark('codex', 'limit', t);

test('a daily run held for a limit runs once when it resets, the same day', async () => {
  init(daily());
  outUntil(NINE + 2 * HOUR);
  await pass(10 * MIN);
  assert.equal(started.length, 0);
  assert.equal(a().owedAt, NINE + 2 * HOUR + 5000);
  assert.equal(a().runs.length, 1);
  assert.match(a().runs[0].note!, /^Codex is out \(usage limit\)\. .*This one runs /);
  await pass(3 * HOUR);
  assert.deepEqual(started, ['11:00']);
  assert.equal(a().owedAt, undefined);
  assert.equal(a().nextRun, NINE + 24 * HOUR);
});

test('held again when its later time comes: the same row, the new time', async () => {
  init(daily());
  outUntil(NINE + HOUR);
  await pass(10 * MIN);
  outUntil(NINE + 3 * HOUR);
  await pass(HOUR);
  assert.equal(started.length, 0);
  assert.equal(a().runs.length, 1);
  assert.equal(a().owedAt, NINE + 3 * HOUR + 5000);
  await pass(3 * HOUR);
  assert.equal(started.length, 1);
});

test('its next time comes first: no extra run', async () => {
  init(daily({ schedule: { kind: 'cron', expr: '0 9,10 * * *' } as Automation['schedule'] }));
  outUntil(NINE + 90 * MIN);
  await pass(10 * MIN);
  assert.equal(a().owedAt, undefined);
  assert.equal(a().nextRun, NINE + HOUR);
});

test('a limit that lasts past midnight gives no extra run', async () => {
  init(daily());
  outUntil(NINE + 20 * HOUR);
  await pass(10 * MIN);
  assert.equal(a().owedAt, undefined);
  await pass(23 * HOUR);
  assert.equal(started.length, 0);
});

test('a time that passed while the app was closed is dropped, unless it catches up that day', () => {
  mock.timers.setTime(NINE + 5 * HOUR);
  const next = { nextRun: NINE + 24 * HOUR, owedAt: NINE + 2 * HOUR };
  init(daily(next));
  assert.equal(a().owedAt, undefined);
  init(daily({ ...next, catchUp: true }));
  assert.equal(a().owedAt, NINE + 2 * HOUR);
  mock.timers.setTime(NINE + 20 * HOUR);
  init(daily({ ...next, catchUp: true }));
  assert.equal(a().owedAt, undefined);
});

test('an agent on Auto is held by its account, not by one of its models', async () => {
  init(daily({ auto: true, model: 'big' }));
  breaker.mark('codex::big', 'limit', NINE + 2 * HOUR);
  assert.equal(automations.holding('a'), null);
  outUntil(NINE + 2 * HOUR);
  assert.match(automations.holding('a')!, /^Codex is out/);
});

for (const [said, on, counted] of [
  ["You've hit your usage limit. Try again later.", true, 0],
  ["You've hit your usage limit. Try again later.", false, 0],
  ['Your credit balance is too low', true, 0],
  // Nothing holds the runs then, and credit does not come back by itself.
  ['Your credit balance is too low', false, 1],
  ['The command crashed.', true, 1],
] as const)
  test(`a run that ends with "${said}" counts ${counted}, breaker ${on ? 'on' : 'off'}`, async () => {
    breakerOn = on;
    init(daily());
    error = said;
    const r = await automations.run('a', 'manual');
    assert.equal(r.error, undefined);
    automations.onThread('t1', 'failed');
    assert.equal(a().failures, counted);
    assert.equal(a().runs[0].status, 'failed');
    assert.equal(/does not count/.test(a().runs[0].note ?? ''), counted === 0);
    assert.equal(automations.outAgain('t1'), false);
  });
