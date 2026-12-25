import assert from 'node:assert/strict';
import test from 'node:test';
import { tooOld } from '../electron/agentpaths';

test('an Antigravity CLI too old for acp is told apart from other failures', () => {
  const said = 'Error: unexpected argument "acp". Prompts are read only from -p/--print, -i/--prompt-interactive, or stdin, so this argument would have been ignored.';
  assert.ok(tooOld('antigravity', 'agy', said));
  assert.ok(!tooOld('antigravity', 'agy', 'Error: not signed in'));
  assert.ok(!tooOld('antigravity', 'my-agy', said));
  assert.ok(!tooOld('codex', 'npx', said));
});
