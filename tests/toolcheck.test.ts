import assert from 'node:assert/strict';
import test from 'node:test';
import { badAnswer, badCall } from '../shared/toolcheck';

const tools = ['Write', 'Bash', 'ListAgents'];
const needs = ['Write', 'Bash'];
const check = (name: string, args: string): string | null => badCall(name, args, tools, needs);

test('a good call passes', () => {
  assert.equal(check('Bash', '{"command":"ls"}'), null);
  assert.equal(check('Bash', ' {"command":"ls"}\n'), null);
});
test('input that is not JSON, or not an object', () => {
  assert.match(check('Write', '{"file_path":"a.ts","content":"line') ?? '', /not valid JSON/);
  assert.match(check('Bash', '{"command":"ls"}{"command":"ls"}') ?? '', /not valid JSON/);
  assert.match(check('Bash', '"{\\"command\\":\\"ls\\"}"') ?? '', /not an object/);
  assert.match(check('Bash', '["ls"]') ?? '', /not an object/);
});
test('a tool nobody gave it, or none', () => {
  assert.match(check('write_file', '{"path":"a"}') ?? '', /no tool called write_file/);
  assert.ok(check('', '{"command":"ls"}'));
  assert.ok(badCall('Bash', '{"command":"ls"}', []));
});
test('no input is fine for a tool that needs none', () => {
  for (const args of ['', ' ', '{}', 'null']) assert.equal(check('ListAgents', args), null, JSON.stringify(args));
  for (const args of ['', '{}', 'null']) assert.match(check('Write', args) ?? '', /without its input/, JSON.stringify(args));
});
test('a call cut off by the reply cap is unfinished, not broken', () => {
  const cut = [{ name: 'Write', args: '{"file_path":"a.ts","content":"li' }];
  assert.equal(badAnswer(cut, 'length', tools, needs), null);
  assert.ok(badAnswer(cut, 'tool_calls', tools, needs));
  assert.ok(badAnswer(cut, null, tools, needs));
  assert.ok(badAnswer([{ name: 'Bash', args: '{"command":"ls"}' }, ...cut], 'tool_calls', tools, needs));
  assert.equal(badAnswer([], 'stop', tools, needs), null);
});
