// When a command an agent runs itself is over (shared/agentmodes.ts, used by termMeta in acp.ts).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { commandOver } from '../shared/agentmodes';

test('a call with no terminal (a file read in Codex) is over when it says completed or failed', () => {
  assert.equal(commandOver(false, 'completed'), true);
  assert.equal(commandOver(false, 'failed', {}), true);
  assert.equal(commandOver(false, 'in_progress', { terminal_output_delta: { data: 'x' } }), false);
  assert.equal(commandOver(false, null), false);
});
test('a command with a terminal is over only when its exit is told', () => {
  assert.equal(commandOver(true, 'completed', {}), false);
  assert.equal(commandOver(true, 'failed'), false);
  assert.equal(commandOver(true, undefined, { terminal_exit: { exit_code: 0 } }), true);
});
