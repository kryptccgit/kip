import assert from 'node:assert/strict';
import { test } from 'node:test';
import { filesOf, runsFor } from '../electron/hooks';
import { always, apiError, factChanges, nothingAt, refusedBy, retryLine, serviceSaid, unfinishedAfter, unused } from '../electron/runnerlogic';
import { outage } from '../shared/outage';
import type { Item, PermissionMode } from '../shared/types';

const RANK: PermissionMode[] = ['plan', 'default', 'acceptEdits', 'auto', 'bypassPermissions'];
const it = (x: object): Item => x as Item;

test('always: a mode is kept up to the cap and said', () => {
  const edits = [{ type: 'setMode', mode: 'acceptEdits', destination: 'session' }];
  const a = always(edits, RANK, 'acceptEdits');
  assert.equal(a.mode, 'acceptEdits');
  assert.equal(a.edits, true);
  assert.deepEqual(always(edits, RANK, null).list, []);
  assert.deepEqual(always([{ type: 'setMode', mode: 'bypassPermissions' }], RANK, 'acceptEdits').list, []);
  const r = always([{ type: 'addRules', destination: 'localSettings', rules: [{ toolName: 'Bash', ruleContent: 'npm test:*' }] }], RANK, null);
  assert.equal(r.mode, undefined);
  assert.match(r.note, /in this project for: Bash\(npm test:\*\)$/);
  const dir = { type: 'addDirectories', destination: 'session', directories: ['/tmp/x'] };
  assert.match(always([...edits, dir], RANK, 'acceptEdits').note, /file changes in this thread\. .*also work in \/tmp\/x\.$/);
  assert.match(always([...edits, dir], RANK, null).note, /in this thread about this folder\. .*\/tmp\/x\.$/);
});

test('always: a tool is named in words', () => {
  const note = (toolName: string, destination = 'localSettings'): string => always([{ type: 'addRules', destination, rules: [{ toolName }] }], RANK, null).note;
  assert.equal(note('mcp__krypt__create_automation'), 'Allow, and from now on Kip can set up automations without asking you.');
  assert.match(note('mcp__krypt__update_automation', 'session'), /change your automations without asking you, in this conversation\.$/);
  assert.match(note('mcp__slack__post_message'), /in this project for: Post message \(slack\)$/);
  assert.match(note('mcp__slack'), /for: everything from slack$/);
  assert.match(note('WebFetch'), /for: WebFetch$/);
});

test('a code nobody knows is still said', () => {
  assert.match(apiError('something_new'), /something_new/);
  assert.doesNotMatch(apiError('overloaded'), /overloaded/);
});

test('rewind: a stopped turn after the last finished one', () => {
  const end = it({ kind: 'result', id: 'r' });
  const said = it({ kind: 'user', id: 'u', checkpoint: 'c' });
  assert.equal(unfinishedAfter([said, end], end), false);
  assert.equal(unfinishedAfter([said, end, said], end), true);
  assert.equal(unfinishedAfter([said, end, it({ kind: 'user', id: 'x' }), it({ kind: 'notice', id: 'n' })], end), false);
});

test('a thread with only its first message lost nothing', () => {
  assert.equal(unused([]), true);
  assert.equal(unused([it({ kind: 'user', id: 'u' })]), true);
  assert.equal(unused([it({ kind: 'user', id: 'u' }), it({ kind: 'text', id: 't' })]), false);
});

test('facts: one that fell out of the newest is not taken back, a removed one is', () => {
  const r = factChanges(['a', 'b'], ['b', 'c'], ['a', 'b', 'c']);
  assert.deepEqual([r.added, r.gone, r.told], [['c'], [], ['a', 'b', 'c']]);
  assert.deepEqual(factChanges(r.told, ['b', 'c'], ['b', 'c']).gone, ['a']);
  // Sharing turned off: every one is taken back.
  assert.deepEqual(factChanges(['a', 'b'], [], []).gone, ['a', 'b']);
});

test('a refused key: what the service said, once, with where to fix it', () => {
  assert.equal(serviceSaid('Failed to authenticate. API Error: 401 {"type":"error","error":{"type":"authentication_error","message":"bad key"}}'), 'bad key');
  assert.equal(serviceSaid('API Error: 400 LM is slow to answer: nothing came.'), 'LM is slow to answer: nothing came.');
  assert.equal(serviceSaid('Not logged in · Please run /login'), '');
  assert.equal(refusedBy('DeepSeek', 401, true, 'bad key'), 'DeepSeek refused the key (401). Check the key in Settings, Models, or pick another model below. It said: bad key');
  // The app's router says the name first: not twice.
  assert.match(refusedBy('My server', 401, true, 'My server refused the key. Invalid API key'), /It said: Invalid API key$/);
  assert.equal(refusedBy('Kimi', 401, false), 'Kimi wants a key (401), and none is saved. Paste it in Settings, Models, or pick another model below.');
  assert.match(refusedBy('Kimi', 403, true), /^Kimi refused this request \(403\)/);
  assert.match(nothingAt('My server', 'localhost:9'), /^Could not reach My server at localhost:9: /);
  // All of them are the service's failure, not a model that got a task wrong.
  for (const t of [refusedBy('K', 401, true), refusedBy('K', 403, true), refusedBy('K', 401, false), nothingAt('K', 'h'), 'K is slow to answer: it took the message']) assert.equal(outage(t), 'reach', t);
});

test('trying again is said in words', () => {
  assert.equal(retryLine('Z.ai', { status: 529, max: 10, endpoint: true }), 'Z.ai is having trouble (error 529). Trying again by itself, up to 10 times. Press Stop to end it.');
  assert.match(retryLine('Z.ai', { status: 429, max: 1, endpoint: true }), /no more requests just now \(429\)\. .* up to 1 time\./);
  assert.match(retryLine('Z.ai', { status: null, max: 10, endpoint: true }), /cannot be reached.*server address in Settings, Models\.$/);
  assert.doesNotMatch(retryLine('Claude', { status: null, max: 10, endpoint: false }), /server address/);
  assert.match(retryLine('Claude', { status: null, max: 10, silentMs: 180_000, endpoint: false }), /has sent nothing for 3 min/);
});

test('hooks: the files of a call, whatever the agent calls the field', () => {
  assert.deepEqual(filesOf({ filePath: 'a.ts' }), ['a.ts']);
  assert.deepEqual(filesOf({ command: 'ls' }), []);
  assert.deepEqual(filesOf({ path: 'x' }, ['a', 'b', 'a']), ['a', 'b']);
  assert.deepEqual(runsFor('fmt "$KRYPT_FILE"', ['a', 'b']), ['a', 'b']);
  assert.deepEqual(runsFor('fmt "$KRYPT_FILE"', []), []);
  assert.deepEqual(runsFor('npm run lint', ['a', 'b']), ['a']);
  assert.deepEqual(runsFor('npm run lint', []), ['']);
});
