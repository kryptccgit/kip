import assert from 'node:assert/strict';
import test from 'node:test';
import type { Automation } from '../shared/types';
import { nextAtLaunch, runCheck } from '../electron/automations';
import { formMissing, moreSet } from '../src/lib/autoform';

const HOUR = 3600_000;
const now = new Date(2026, 5, 10, 12, 0).getTime();
const every = { kind: 'interval' as const, minutes: 24 * 60 };

test('an interval keeps its time when the app opens again', () => {
  assert.equal(nextAtLaunch({ schedule: every, nextRun: now + 3 * HOUR }, now), now + 3 * HOUR, 'one that has never run is not pushed back');
  assert.equal(nextAtLaunch({ schedule: every, nextRun: now - 5 * HOUR, lastRun: now - 29 * HOUR }, now), now + 60_000, 'one missed while closed runs soon');
  assert.equal(nextAtLaunch({ schedule: every }, now), now + 24 * HOUR);
  assert.equal(nextAtLaunch({ schedule: every, nextRun: now + 9000 * HOUR }, now), now + 24 * HOUR, 'one saved under a wrong clock comes back');
  const daily = nextAtLaunch({ schedule: { kind: 'daily', time: '09:00', days: [0, 1, 2, 3, 4, 5, 6] }, nextRun: now - 3 * HOUR }, now)!;
  assert.ok(daily > now + 20 * HOUR, 'a daily one catches up on its own switch, not here');
});

test('a check command is ended when its run is over', async () => {
  const over = new AbortController();
  const t = Date.now();
  const going = runCheck(process.cwd(), 'node -e "setTimeout(()=>{},20000)"', undefined, over.signal);
  setTimeout(() => over.abort(), 300);
  const r = await going;
  assert.equal(r.ok, false);
  assert.ok(Date.now() - t < 15_000);
});

const base: Automation = { id: 'a', name: 'Check', enabled: true, projectId: 'p', prompt: 'Look', provider: 'claude', model: 'm', mode: 'auto', schedule: { kind: 'manual' }, threadPer: 'run', catchUp: true, createdAt: 0, failures: 0, runs: [] };
const why = (p: Partial<Automation>, agent = false): string | null => formMissing({ ...base, ...p }, { projects: ['p'], agent, now });

test('Save says what is missing', () => {
  assert.equal(why({}), null);
  assert.match(why({ name: ' ' })!, /name/);
  assert.match(why({ projectId: 'gone' })!, /project/);
  assert.match(why({ schedule: { kind: 'daily', time: '09:00', days: [] } })!, /day/);
  assert.match(why({ schedule: { kind: 'once', at: now - 1 } })!, /passed/);
  assert.equal(why({ enabled: false, schedule: { kind: 'once', at: now - 1 } }), null);
  assert.match(why({ model: '' })!, /model/);
  assert.equal(why({ model: '' }, true), null, 'an agent picks its own model');
  assert.match(why({ event: { kind: 'github', repo: '', on: ['pr'] } })!, /owner\/repo/);
});

test('a closed More options names what is set in it', () => {
  assert.deepEqual(moreSet(base), []);
  assert.deepEqual(moreSet({ ...base, worktree: true, goal: { text: 'x', attempts: 3 } }), ['a goal', 'its own worktree']);
});
