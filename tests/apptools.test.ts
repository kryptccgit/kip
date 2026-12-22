import assert from 'node:assert/strict';
import test from 'node:test';
import { agentError, appToolOf, callSign, fileTitle } from '../shared/apptools';

const known = ['mcp__crew__brain', 'mcp__crew__brain_note', 'mcp__trim__original'];
const call = (name: string, title: string, input: Record<string, unknown> = {}, diffs?: unknown[]) => appToolOf({ name, title, input, diffs }, known);

test('each agent’s way of naming an app tool', () => {
  assert.equal(call('execute', 'crew: brain', { server: 'crew', tool: 'brain', arguments: {} }), known[0]);
  for (const n of ['crew_brain', 'mcp__crew__brain', 'crew__brain', 'crew/brain', 'crew.brain', 'crew: brain']) assert.equal(call('other', n), known[0], n);
  assert.equal(call('crew_brain_note', 'Writing a note'), known[1]);
});
test('nothing else passes as one', () => {
  assert.equal(call('execute', 'crew: brain', { command: 'rm -rf .' }), null);
  assert.equal(call('execute', 'crew: brain', { server: 'other', tool: 'wipe' }), null);
  assert.equal(call('edit', 'crew: brain', {}, [{}]), null);
  assert.equal(call('edit', 'crew_brain', { file_path: 'a' }), null);
  for (const n of ['crew: stop', 'crew_brain && rm x', 'brain', '']) assert.equal(call('x', n), null, n);
});

test('the loop guard tells calls apart by what they turned out to be', () => {
  assert.equal(callSign({ title: 'bash', kind: 'execute', input: {}, where: ['C:/shop:'] }), null, 'a placeholder is not a call to compare');
  assert.notDeepEqual(callSign({ title: 'ls', input: { command: 'ls' } }), callSign({ title: 'ls', input: { command: 'cat a.js' } }));
  assert.deepEqual(callSign({ title: 'bash', input: { command: 'ls' } }), callSign({ title: 'ls', input: { command: 'ls' } }));
  assert.equal(callSign({ title: 'Edit files', kind: 'edit', input: {} }), null);
  assert.notDeepEqual(callSign({ kind: 'edit', diffs: [{ path: 'a', newText: 'x' }] }), callSign({ kind: 'edit', diffs: [{ path: 'a', newText: 'y' }] }));
  assert.ok(callSign({ title: 'Run npm test', kind: 'execute' }));
});

test('a file edit an agent asks about names its files', () => {
  assert.equal(fileTitle('Edit files', 'edit', ['C:\\Shop\\src\\c1.txt'], 'c:/shop'), 'Edit src/c1.txt');
  assert.equal(fileTitle('Edit files', 'edit', ['/home/a/shop/c1.txt', '/etc/hosts'], '/home/a/shop'), 'Edit c1.txt, /etc/hosts');
  assert.equal(fileTitle(undefined, 'delete', ['/s/a', '/s/b', '/s/c', '/s/d'], '/s'), 'Delete a, b, c and 1 more');
  assert.equal(fileTitle('Tidy the imports', 'edit', ['/s/a.ts'], '/s'), 'Tidy the imports: a.ts');
  // One that says it already, a call that is no edit, and one with no file named.
  assert.equal(fileTitle('Edit src/a.ts', 'edit', ['/s/src/a.ts'], '/s'), 'Edit src/a.ts');
  assert.equal(fileTitle('npm test', 'execute', ['/s/a.ts'], '/s'), 'npm test');
  assert.equal(fileTitle('Edit files', 'edit', []), 'Edit files');
});

test('an agent’s failure says why', () => {
  assert.equal(agentError({ message: 'Internal error', data: { details: '401 Your authentication token is invalid.' } }), '401 Your authentication token is invalid.');
  assert.equal(agentError({ message: 'Prompt failed', data: { error: { message: 'quota exceeded' } } }), 'Prompt failed: quota exceeded');
  assert.equal(agentError(new Error('gone')), 'gone');
  assert.equal(agentError({ message: 'Internal error: Free usage limit reached', data: { errorName: 'provider.free-limit' } }), 'Internal error: Free usage limit reached');
});
