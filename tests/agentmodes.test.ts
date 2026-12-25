// An agent's access level, which Codex reports as its mode and as an option too (shared/agentmodes.ts).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { asksLine, modeRank, pairMode, savedMode } from '../shared/agentmodes';

const modes = [
  { id: 'read-only', name: 'Read-only', description: 'Requires approval to edit files and run commands.' },
  { id: 'workspace-write', name: 'Workspace access' },
  { id: 'agent-full-access', name: 'Full access' },
];
const state = (mode: string | undefined, option: string, list = modes) => ({
  modes: list,
  mode,
  options: [
    { id: 'mode', category: 'mode', value: option, choices: modes.map((m) => ({ value: m.id })) },
    { id: 'model', category: 'model', value: 'a', choices: [{ value: 'a' }, { value: 'b' }] },
  ],
});
const both = (s: ReturnType<typeof state>) => [s.mode, s.options[0].value];

test('Codex’s modes, by its own words: one that asks only outside the folder edits freely in it', () => {
  const rank = (id: string, name: string, description: string) => modeRank({ id, name, description });
  assert.equal(rank('read-only', 'Read-only', 'Requires approval to edit files and access the internet.'), 1);
  assert.equal(rank('workspace-write', 'Workspace access', 'Edit workspace files; ask before writing outside the workspace or accessing the network.'), 2);
  assert.equal(rank('agent', 'Auto review', 'Only ask for actions detected as potentially unsafe'), 3);
  assert.equal(rank('agent-full-access', 'Full access', 'Unrestricted access to the internet and any file on your computer'), 4);
  assert.equal(rank('manual', 'Manual', 'Asks before it edits files.'), 1);
  assert.equal(rank('build', 'Build', 'Asks before editing. Commands outside the folder are refused.'), 1);
});
test('a stricter mode picked with no session open is not undone by the saved option', () => {
  const was = state('workspace-write', 'workspace-write');
  const now = pairMode(was, { ...was, mode: 'read-only' }, 'read-only');
  assert.deepEqual(both(now), ['read-only', 'read-only']);
  assert.equal(savedMode(now), 'read-only');
});
test('a pick in the option moves the mode', () => {
  assert.deepEqual(both(pairMode(state('agent-full-access', 'agent-full-access'), state('agent-full-access', 'read-only'))), ['read-only', 'read-only']);
});
test('another option changed: the mode stays, also in a thread saved while the two disagreed', () => {
  const was = state('read-only', 'workspace-write');
  assert.deepEqual(both(pairMode(was, { ...was })), ['read-only', 'workspace-write']);
  assert.equal(savedMode(was), 'read-only');
  assert.equal(savedMode(state('agent-full-access', 'read-only')), 'read-only');
});
test('an agent with only the option, or only modes, keeps what it has', () => {
  const only = state(undefined, 'workspace-write', []);
  assert.deepEqual(both(pairMode(undefined, only)), [undefined, 'workspace-write']);
  assert.equal(savedMode(only), undefined);
  assert.equal(savedMode({ modes, mode: 'read-only', options: [] }), 'read-only');
  assert.equal(savedMode(undefined), undefined);
});

test('only an ask-first mode that is a read-only sandbox gets the line about asking', () => {
  assert.match(asksLine({ id: 'read-only', name: 'Ask first', description: 'Requires approval to edit files and access the internet.' }) ?? '', /ask for approval/);
  // A read-only mode that only plans, one that edits, one that asks nothing, and an agent's plain default.
  assert.equal(asksLine({ id: 'read-only', name: 'Read-only', description: 'Reads and plans.' }), null);
  assert.equal(asksLine({ id: 'workspace-write', name: 'Workspace access' }), null);
  assert.equal(asksLine({ id: 'agent-full-access', name: 'Full access' }), null);
  assert.equal(asksLine({ id: 'default', name: 'Default' }), null);
  assert.equal(asksLine(undefined), null);
});
