// Smallest change: which conversations get the block, and that the answer is settled once (the prompt cache).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BLOCK, pick } from '../electron/smallcode';
import { KIP, DEFAULT_SETTINGS, type ThreadMeta } from '../shared/types';
import { PLUGINS } from '../shared/plugins';

const thread = (over: Partial<ThreadMeta> = {}): ThreadMeta => ({ projectId: 'p1', ...over }) as ThreadMeta;

test('a new conversation follows the switch', () => {
  assert.equal(pick(thread(), true), true);
  assert.equal(pick(thread(), false), false);
});

test('a conversation keeps what it began with, whatever the switch says now', () => {
  assert.equal(pick(thread({ smallCode: true, sessionId: 's' }), false), true);
  assert.equal(pick(thread({ smallCode: false, sessionId: 's' }), true), false);
  assert.equal(pick(thread({ sessionId: 's' }), true), false, 'began before the switch existed');
});

test('threads that write no code, and the usage scan, go without', () => {
  assert.equal(pick(thread({ projectId: KIP }), true), false);
  assert.equal(pick(thread({ reviewOf: 't1' }), true), false);
  assert.equal(pick(thread({ scan: {} as ThreadMeta['scan'] }), true), false);
  assert.equal(pick(thread({ reping: { role: 'driver' } as ThreadMeta['reping'] }), true), false);
  assert.equal(pick(thread({ reping: { role: 'worker' } as ThreadMeta['reping'] }), true), true);
});

test('off by default, with a plugin card, and the safety line is in the block', () => {
  assert.ok(!DEFAULT_SETTINGS.smallCode);
  assert.equal(PLUGINS.find((p) => p.id === 'small')?.setting, 'smallCode');
  assert.match(BLOCK, /Never cut: validation at trust boundaries, error handling that prevents data loss, security/);
});
