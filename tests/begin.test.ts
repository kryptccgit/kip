import assert from 'node:assert/strict';
import test from 'node:test';
import { startsOnAuto } from '../shared/agentTiers';
import { DEFAULT_ROUTING, type ProviderView } from '../shared/types';
import { showCombo } from '../src/lib/keys';
import { anyAi } from '../src/lib/begin';

const P = (p: Partial<ProviderView>): ProviderView => ({ name: '', enabled: true, hasKey: false, ...p }) as ProviderView;

test('a computer with no AI set up is told apart from one with any', () => {
  const none = [P({ id: 'claude', kind: 'claude', signedOut: true }), P({ id: 'codex', kind: 'acp', enabled: false }), P({ id: 'free', kind: 'endpoint', models: ['auto'] }), P({ id: 'openai', kind: 'endpoint', hasKey: true })];
  assert.equal(anyAi(none), false);
  assert.equal(anyAi([...none, P({ id: 'gemini', kind: 'acp' })]), true);
  assert.equal(anyAi([...none, P({ id: 'ollama', kind: 'endpoint', models: ['qwen3'] })]), true);
  assert.equal(anyAi([P({ id: 'claude', kind: 'claude' })]), true, 'signed in, or not read yet');
  assert.equal(anyAi([P({ id: 'claude', kind: 'claude' }), P({ id: 'ollama', kind: 'endpoint', models: ['qwen3'] })], false), false, 'no engine to run them');
});

test('a new thread on free models never starts on Auto while Auto only knows Claude', () => {
  const s = { routing: { ...DEFAULT_ROUTING, enabled: true, newThreads: true } };
  assert.equal(startsOnAuto(s, P({ id: 'free', kind: 'endpoint', models: ['auto', 'kilo/x'] })), false);
  assert.equal(startsOnAuto(s, P({ id: 'ollama', kind: 'endpoint', local: true, models: ['qwen3:8b'] })), false);
  assert.equal(startsOnAuto(s, P({ id: 'ollama', kind: 'endpoint', local: true, models: ['qwen3:30b', 'qwen3:8b'] })), true, 'two sizes to choose between');
  assert.equal(startsOnAuto(s, P({ id: 'ollama', kind: 'endpoint', local: true, models: ['gemma:30b', 'qwen3:8b'], noTools: ['gemma:30b'] })), false, 'one of them cannot call tools');
  assert.equal(startsOnAuto(s, P({ id: 'claude', kind: 'claude' })), true);
  assert.equal(startsOnAuto(s, P({ id: 'other', kind: 'acp' })), false);
  assert.equal(startsOnAuto({ routing: { ...s.routing, newThreads: false } }, P({ id: 'claude', kind: 'claude' })), false);
});

test('a Mac keeps Cmd+` and Cmd+Tab for itself', () => {
  assert.equal(showCombo('Ctrl+`', true), 'Ctrl+`');
  assert.equal(showCombo('Ctrl+Shift+`', true), 'Ctrl+Shift+`');
  assert.equal(showCombo('Ctrl+K', true), 'Cmd+K');
});
