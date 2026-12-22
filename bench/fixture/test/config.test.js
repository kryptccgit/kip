import { test } from 'node:test';
import assert from 'node:assert/strict';
import { resolveConfig, DEFAULTS, ConfigError } from '../src/index.js';

test('defaults', () => {
  const config = resolveConfig();
  assert.equal(config.currency, 'USD');
  assert.equal(config.returnDays, 30);
  assert.equal(config.shipping.freeOverCents, 10000);
  assert.equal(config.queue.maxAttempts, 3);
  assert.deepEqual(config.holidays, []);
});

test('top-level overrides', () => {
  const config = resolveConfig({ returnDays: 14, holidays: ['2026-12-25'] });
  assert.equal(config.returnDays, 14);
  assert.deepEqual(config.holidays, ['2026-12-25']);
  assert.equal(config.currency, DEFAULTS.currency);
});

test('the result is frozen', () => {
  const config = resolveConfig();
  assert.throws(() => {
    config.shipping.freeOverCents = 1;
  }, TypeError);
});

test('rejects unknown and bad settings, listing every problem', () => {
  try {
    resolveConfig({ currency: 'dollars', cacheSize: 0, shipping: { speed: 3 }, retrunDays: 3 });
    assert.fail('should have thrown');
  } catch (error) {
    assert.ok(error instanceof ConfigError);
    assert.deepEqual(error.problems.sort(), [
      'cacheSize must be a whole number of at least 1',
      'currency must be a three-letter code',
      'unknown setting retrunDays',
      'unknown setting shipping.speed',
    ]);
  }
});

test('rejects holidays that are not dates', () => {
  assert.throws(() => resolveConfig({ holidays: ['2026-02-30'] }), /not a date/);
});
