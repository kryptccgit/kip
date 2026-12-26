import assert from 'node:assert/strict';
import test from 'node:test';
import { matchKey, shellKeeps, winsInTerminal, type KeyPress } from '../src/lib/keys';

const ctrl = (letter: string, more: Partial<KeyPress> = {}): KeyPress => ({ key: letter, code: `Key${letter.toUpperCase()}`, ctrlKey: true, metaKey: false, altKey: false, shiftKey: false, ...more });

test('the terminal gives up the app-wide shortcuts, but not the keys a shell needs', () => {
  for (const k of ['k', 'n', 'b']) assert.equal(winsInTerminal(ctrl(k)), true, k);
  assert.equal(winsInTerminal(ctrl(',', { code: 'Comma' })), true);
  for (const k of ['d', 'p', 'f', 'c', 'v', 'r', 's']) assert.equal(winsInTerminal(ctrl(k)), false, k);
  assert.equal(winsInTerminal(ctrl('k', { ctrlKey: false })), false, 'a plain letter');
  // The message box's and the thread's own keys are the shell's here.
  assert.equal(winsInTerminal(ctrl('Enter', { code: 'Enter', ctrlKey: false })), false);
  assert.equal(winsInTerminal(ctrl('Escape', { code: 'Escape', ctrlKey: false })), false);
});

test('the terminal follows shortcuts the person changed', () => {
  assert.equal(winsInTerminal(ctrl('k'), { palette: 'Ctrl+P' }), false);
  assert.equal(winsInTerminal(ctrl('p'), { palette: 'Ctrl+P' }), true);
  assert.equal(winsInTerminal(ctrl('c'), { palette: 'Ctrl+C' }), false, 'Ctrl+C always stops the program');
  assert.equal(shellKeeps('changes'), true);
  assert.equal(shellKeeps('changes', { changes: 'Ctrl+Shift+D' }), false);
  assert.equal(winsInTerminal(ctrl('D', { shiftKey: true }), { changes: 'Ctrl+Shift+D' }), true);
});

test('a press with no key (autofill, a text expander) is no shortcut and no error', () => {
  const e = { ctrlKey: false, metaKey: false, altKey: false, shiftKey: false } as unknown as KeyPress;
  assert.equal(matchKey(e, 'palette'), false);
  assert.equal(winsInTerminal(e), false);
});
