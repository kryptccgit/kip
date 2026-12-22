// What was said, read out of each coding agent's own history (shared/pasttalk.ts).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isBookkeeping, said, startedHere } from '../shared/pasttalk';
import { templateBlock } from '../shared/templates';

test('a session the app started itself is told by its first words', () => {
  assert.ok(startedHere('[Note from Kip Agent, not typed by the user. This is a side chat') && startedHere('[Note from Krypt Agent, not typed'));
  assert.ok(startedHere("# Skills\nThe user's skills, each a file of instructions for one kind of task.") && startedHere('# Project instructions, from AGENTS.md\nBe brief'));
  assert.ok(startedHere(templateBlock({ name: 'Bug hunter', instructions: 'Find bugs.' })));
  assert.ok(!startedHere('why does it say [Note from Kip Agent here?') && !startedHere('fix the login') && !startedHere('# Skills\nadd a page for these'));
});

test('each agent\'s shape', () => {
  const t = (j: unknown) => {
    const s = said(j);
    return s && `${s.role}:${s.text}`;
  };
  assert.equal(t({ type: 'response_item', payload: { type: 'message', role: 'user', content: [{ type: 'input_text', text: 'hi' }] } }), 'user:hi');
  assert.equal(t({ type: 'response_item', payload: { type: 'message', role: 'developer', content: [{ type: 'input_text', text: 'rules' }] } }), null);
  assert.equal(t({ type: 'response_item', payload: { type: 'custom_tool_call_output', output: [{ type: 'input_text', text: 'x' }] } }), null);
  assert.equal(t({ role: 'user', message: { content: [{ type: 'text', text: '<open_files>a</open_files>\n<user_query>\nfix it\n</user_query>' }] } }), 'user:fix it');
  assert.equal(t({ type: 'assistant', message: { content: [{ type: 'thinking', thinking: 'no' }, { type: 'text', text: 'done' }] } }), 'assistant:done');
  assert.equal(t({ type: 'gemini', content: 'sure', thoughts: [] }), 'assistant:sure');
  assert.equal(t({ type: 'user', content: [{ text: 'go' }] }), 'user:go');
  assert.equal(t({ type: 'assistant', message: { role: 'model', parts: [{ text: 'secretly', thought: true }, { text: 'ok' }] } }), 'assistant:ok');
  assert.equal(t({ type: 'user.message', data: { content: 'yo' } }), 'user:yo');
  assert.equal(t({ method: 'session/update', params: { update: { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'he' } } } }), 'assistant:he');
  for (const j of [null, 'x', [], {}, { type: 'event_msg', payload: { type: 'token_count' } }, { type: 'user' }]) assert.equal(t(j), null);
});
test('what a tool wrote in the person\'s name is not theirs', () => {
  assert.ok(isBookkeeping('<environment_context>\n  <cwd>') && isBookkeeping('# AGENTS.md instructions for C:\\x'));
  assert.ok(!isBookkeeping('fix the <div> please'));
});
