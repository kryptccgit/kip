// What a stopped workflow spent holds the ceiling for its own day and month, not for good (electron/usage.ts).
import assert from 'node:assert/strict';
import test, { mock } from 'node:test';

test('a workflow that was stopped counts today, not tomorrow', async () => {
  const usage = await import('../electron/usage');
  mock.timers.enable({ apis: ['Date'], now: new Date(2026, 0, 30, 23, 0).getTime() });
  usage.pending('t', 'claude', 12);
  assert.deepEqual(usage.spent(), { day: 12, month: 12 });
  assert.equal(usage.spent(false).day, 0);
  mock.timers.setTime(new Date(2026, 0, 31, 9, 0).getTime());
  assert.deepEqual(usage.spent(), { day: 0, month: 12 });
  mock.timers.setTime(new Date(2026, 1, 1, 9, 0).getTime());
  assert.deepEqual(usage.spent(), { day: 0, month: 0 });
  mock.timers.reset();
});
