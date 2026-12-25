import assert from 'node:assert/strict';
import { test } from 'node:test';
import { hard, hardIn, only, quick, read, refuse, steps, stepsIn, tell, terminal, wantsComputer, type RawNode } from '../shared/hands';

const b = { x: 10, y: 10, width: 50, height: 20 };
const none = { x: 0, y: 0, width: 0, height: 0 };
const tree: RawNode = {
  role: 'window', name: 'Form', ref_id: '@s:e1', available_actions: ['Select'], bounds: b,
  children: [
    { role: 'group', ref_id: '@s:e2', value: 'Form', available_actions: ['SetValue'], bounds: b, children: [{ role: 'button', name: 'Close', ref_id: '@s:e3', available_actions: ['Click'], bounds: b }] },
    { role: 'textfield', name: 'City', ref_id: '@s:e4', value: 'Oslo', available_actions: ['SetValue', 'TypeText'], bounds: b },
    { role: 'textfield', name: 'Code', ref_id: '@s:e5', value: 'hunter2', states: ['secure'], available_actions: ['SetValue'], bounds: b },
    { role: 'button', name: 'Hidden', ref_id: '@s:e6', available_actions: ['Click'], bounds: none },
    { role: 'statictext', name: 'Three things', bounds: b },
    { role: 'listbox', name: 'Items', ref_id: '@s:e7', available_actions: ['Select', 'Scroll'], bounds: b, children: [
      { role: 'scrollbar', name: 'V', ref_id: '@s:e8', available_actions: ['SetValue'], bounds: b },
      ...Array.from({ length: 40 }, (_, i) => ({ role: 'option', name: `Item ${i + 1}`, ref_id: `@s:o${i}`, available_actions: ['Click'], states: i > 5 ? ['offscreen'] : [], bounds: i > 5 ? none : b })),
    ] },
  ],
};

test('a window reads as short lines, without frames, hidden parts, scrollbars or a password', () => {
  const r = read(tree, 'a');
  assert.deepEqual(r.lines.slice(0, 4), ['a1 button "Close"', 'a2 textfield "City" = "Oslo"', 'a3 textfield "Code" (password box: only the person fills it in)', 'a4 listbox "Items"']);
  assert.ok(!JSON.stringify(r).includes('hunter2'));
  assert.ok(!r.lines.some((l) => /Hidden|"V"/.test(l)));
  assert.match(r.lines.at(-1)!, /28 more rows: select on a4/);
  assert.ok(read(tree, 'a', { words: true }).lines.includes('  Three things'));
  assert.equal(read(tree, 'a', { max: 2 }).more > 0, true);
});

test('a step needs the part\'s own name and never a password box', () => {
  const [, city, code] = read(tree, 'a').parts;
  assert.equal(refuse({ do: 'set', part: 'a2', name: 'city', text: 'x' }, city), null);
  assert.match(refuse({ do: 'set', part: 'a2', name: 'Save', text: 'x' }, city)!, /not "Save"/);
  assert.match(refuse({ do: 'set', part: 'a3', name: 'Code', text: 'x' }, code)!, /password/);
  assert.match(refuse({ do: 'click', part: 'a99', name: '' }, undefined)!, /no part/);
  assert.match(refuse({ do: 'type', part: 'a2', name: 'City' }, city)!, /needs text/);
});

test('sending, deleting and paying ask first', () => {
  for (const n of ['Send', 'Delete all', 'Pay now', 'Place order', 'Löschen', 'Enviar mensaje', '删除', 'Удалить']) assert.ok(hard(n), n);
  for (const n of ['Save', 'Next', 'Sender', 'Postal code', 'Orders', 'Cancel', 'Payload', '']) assert.ok(!hard(n), n);
  assert.deepEqual(hardIn([{ do: 'click', name: 'Save' }, { do: 'click', name: 'Send' }, { do: 'set', name: 'Send to', text: 'x' }, { do: 'select', name: 'Action', text: 'Delete' }]), ['Send', 'Action']);
  assert.deepEqual(hardIn('x'), []);
});

test('a box to tick never counts as sending', () => assert.deepEqual(hardIn([{ do: 'check', name: 'Send me news' }]), []));

test('the steps are found however an agent passes them', () => {
  const steps = [{ do: 'click', part: 'a1', name: 'Save' }];
  assert.equal(stepsIn({ server: 'desktop', tool: 'do', arguments: { steps } })?.length, 1);
  assert.equal(stepsIn({ steps })?.length, 1);
  assert.equal(stepsIn({ steps: [{ text: 'a plan' }] }), null);
  assert.equal(stepsIn(undefined), null);
});

test('what was typed is never told', () => {
  assert.equal(tell({ do: 'set', part: 'a', name: 'City', text: 'secret' }), 'fill in "City"');
});

test('quick commands', () => {
  assert.deepEqual(quick('Hey Kip, open Notepad please.'), { do: 'open', app: 'Notepad' });
  assert.deepEqual(quick('scroll down a lot'), { do: 'scroll', way: 'down', amount: 12 });
  assert.deepEqual(quick('press the "Go on" button'), { do: 'press', name: 'Go on' });
  assert.deepEqual(quick('switch to Discord'), { do: 'show', window: 'Discord' });
  assert.equal(quick('fix the login bug'), null);
  assert.equal(quick('open a pull request for the login bug and then tell me what the reviewers said'), null);
});

test('a name means one thing or nothing', () => {
  const l = ['Google Chrome', 'Paint', 'Paint 3D', 'Notepad'];
  const f = (w: string): string | null => only(l, (x) => x, w);
  assert.equal(f('chrome'), 'Google Chrome');
  assert.equal(f('paint'), 'Paint');
  assert.equal(f('note'), null);
  assert.equal(only(['A b', 'B b'], (x) => x, 'b'), null);
});

test('typing into a terminal is for the command tool', () => {
  assert.ok(terminal('WindowsTerminal.exe') && terminal('iTerm2') && !terminal('Notepad.exe'));
});

test('what the person showed becomes steps, without what they typed', () => {
  assert.equal(
    steps([{ app: 'Notepad', role: 'MenuItem', name: 'File' }, { app: 'Notepad', role: 'Edit', name: 'Name', typed: true }, { app: 'Notepad', role: 'Edit', name: 'Pin', typed: true, secure: true }, { app: 'Mail', role: 'Button', name: 'New' }, { app: 'Mail', role: 'Button', name: 'New' }, { app: 'Mail', role: 'Pane', name: '' }]),
    '1. In Notepad: open the menu entry "File"\n2. Fill in "Name"\n3. Ask the person to fill in "Pin" (a password box)\n4. In Mail: press "New"\n5. Press "New"',
  );
});

test('a wish only Desktop control can do is seen, and coding talk is not', () => {
  assert.deepEqual(wantsComputer('open spotify'), { app: 'spotify' });
  assert.deepEqual(wantsComputer('Hey Kip, can you open up Spotify and play some lofi?'), { app: 'Spotify' });
  assert.deepEqual(wantsComputer('please launch the calculator app'), { app: 'the calculator' });
  assert.equal(wantsComputer('try computer use, open spotify'), true);
  assert.equal(wantsComputer('fix the login bug, then open a pull request'), null);
  assert.equal(wantsComputer('why does the page open slowly'), null);
});
