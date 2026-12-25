// The terminal chat (resources/kip-tui.mjs) without a terminal, and who gets a seat in it.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { forPerson, placeOf } from '../electron/cliplace';
import { lineDiff } from '../shared/linediff';
// @ts-expect-error plain JavaScript, as it ships
import { background, Box, clean, COMMANDS, contrast, cut, early, editorOf, keysIn, looks, markdown, matches, ordered, readable, settled, vi, width, wrap } from '../resources/kip-tui.mjs';
// @ts-ignore the same
import mind from '../resources/kip-x-mind.mjs';
// @ts-ignore the same
import see from '../resources/kip-x-see.mjs';
// @ts-ignore the same
import work from '../resources/kip-x-work.mjs';

const plain = (ls: string[]): string[] => ls.map((l) => l.replace(/\x1b\[[0-9;]*m/g, ''));

test('widths: wide letters and emoji take two, marks none', () => {
  assert.equal(width('abc'), 3);
  assert.equal(width('日本'), 4);
  assert.equal(width('👍🏽'), 2);
  assert.equal(width('e\u0301'), 1);
  assert.equal(cut('日本語', 5), '日本…');
});
test('no line is wider than the window, and a word that changes style halfway stays whole', () => {
  const ls: string[][] = wrap([['a sentence that says ', ''], ['why', '3'], [', and more', '']], 25).map((l: [string, string][]) => l.map((x) => x[0]));
  assert.ok(ls.every((l) => width(l.join('')) <= 25));
  assert.ok(!ls.some((l) => l.join('').trimStart().startsWith(',')));
  for (const l of plain(markdown('| a | b |\n|---|---|\n| ' + 'long words '.repeat(20) + '| x |\n\n- ' + 'y'.repeat(200) + '\n\n```js\n' + 'z'.repeat(300) + '\n```', 60))) assert.ok(width(l) <= 60, l);
});
test('Markdown: marks go, code keeps its stars and underscores', () => {
  assert.deepEqual(plain(markdown('# Top\n\nUse `a_b_c` and **bold** in snake_case_name, 2 * 3 * 4.', 80)), ['Top', '', 'Use a_b_c and bold in snake_case_name, 2 * 3 * 4.']);
  assert.deepEqual(plain(markdown('- [x] done\n- [ ] not', 80)), ['☑ done', '☐ not']);
});
test('terminal codes an agent wrote never reach the terminal', () => {
  assert.equal(clean('a\x1b]0;title\x07b\x1b[2Jc\u202e'), 'a]0;titlebc');
});
test('a reply still being written is settled up to its last empty line outside code', () => {
  assert.equal(settled('one\n\ntwo'), 5);
  assert.equal(settled('```\na\n\nb'), 0);
  assert.equal(settled('```\na\n\nb\n```\nx'), 13);
});
test('keys: pastes whole, codes cut in two, esc alone left for the clock', () => {
  assert.deepEqual(keysIn('hi\r').keys, [{ text: 'hi' }, { name: 'enter' }]);
  assert.deepEqual(keysIn('\x1b[200~a\r\nb\x1b[201~').keys, [{ paste: 'a\nb' }]);
  assert.equal(keysIn('\x1b[200~half').rest, '\x1b[200~half');
  assert.equal(keysIn('\x1b[').rest, '\x1b[');
  assert.equal(keysIn('\x1b').rest, '\x1b');
  assert.equal(keysIn('\x1b[Z').keys[0].name, 'backtab');
  assert.deepEqual(keysIn('\x1b[13;2u').keys[0], { shift: true, alt: false, ctrl: false, name: 'enter' });
  assert.deepEqual(keysIn('\x1b[99;5u').keys[0], { shift: false, alt: false, ctrl: true, name: 'c' });
});
test('the box: whole letters, words, lines', () => {
  const b = new Box('one two👍🏽');
  b.key({ name: 'backspace' });
  assert.equal(b.text, 'one two');
  b.key({ name: 'w', ctrl: true });
  assert.equal(b.text, 'one ');
  b.key({ name: 'y', ctrl: true });
  b.put('\nmore');
  assert.equal(b.vertical(-1), true);
  assert.equal(b.at, 4);
  assert.equal(b.vertical(-1), false);
  assert.deepEqual(new Box('abcdef').draw(3), { lines: ['abc', 'def', ''], row: 2, col: 0 });
});
test('what was typed finds the name that starts with it first', () => {
  assert.equal(matches(['src/a/reparse.ts', 'src/parse.ts', 'x/p/a/r.ts'], 'par')[0], 'src/parse.ts');
});

test('a seat is for a person: never for what an agent started, but for a shell they opened in the app', () => {
  const app = 10;
  const all = [{ pid: 1, ppid: 0, t: 1 }, { pid: app, ppid: 1, t: 5 }, { pid: 20, ppid: app, t: 6 }, { pid: 21, ppid: 20, t: 7 }, { pid: 30, ppid: app, t: 6 }, { pid: 31, ppid: 30, t: 7 }, { pid: 40, ppid: 1, t: 3 }, { pid: 41, ppid: 40, t: 9 }, { pid: 50, ppid: app, t: 2 }];
  const seat = (pid: number): boolean => forPerson(pid, all, new Set([30]), new Set([20]), app);
  assert.equal(seat(41), true, 'a terminal of theirs');
  assert.equal(seat(21), false, "an agent's shell");
  assert.equal(seat(31), true, "the app's terminal panel");
  assert.equal(seat(50), true, 'a dead parent whose number the app has now');
  assert.equal(seat(99), false, 'nobody knows it');
});
test('a folder that is no project has a scratch place of its own, not one of a folder above it', () => {
  const list = [{ path: 'C:\\Users\\me', scratch: true }, { path: 'C:\\code' }];
  assert.equal(placeOf(list, 'c:\\users\\ME', 'win32'), list[0]);
  assert.equal(placeOf(list, 'C:\\Users\\me\\docs', 'win32'), undefined);
  assert.equal(placeOf(list, 'C:\\code\\x', 'win32'), list[1]);
});
test('changed lines, with what is around them', () => {
  const d = lineDiff('a\nb\nc\nd\ne\nf\n', 'a\nb\nc\nX\ne\nf\n', 50);
  assert.deepEqual(d, { rows: [[' ', 'b'], [' ', 'c'], ['-', 'd'], ['+', 'X'], [' ', 'e'], [' ', 'f']], add: 1, del: 1 });
  assert.equal(lineDiff('', 'x\n'.repeat(99), 10).rows.length, 11);
});
test('a long block without an empty line goes up in parts, a table never does', () => {
  const code = `\`\`\`js\n${'let a;\n'.repeat(20)}`;
  const cutAt = early(code);
  assert.equal(cutAt.open, '```js');
  assert.ok(cutAt.n > 0 && code[cutAt.n - 1] === '\n');
  assert.equal(early(`| a | b |\n|---|---|\n${'| 1 | 2 |\n'.repeat(20)}`).n, 0);
});
test('colours read on the background the terminal has', () => {
  assert.deepEqual(background('11;rgb:ffff/ffff/ffff'), [255, 255, 255]);
  assert.equal(background('10;rgb:ffff/ffff/ffff'), null);
  for (const bg of [[255, 255, 255], [12, 12, 12]]) assert.ok(contrast(readable([168, 85, 247], bg), bg) >= 4.5);
});
test("the terminal's answers are no keys: its background, its window in front or not", () => {
  assert.deepEqual(keysIn('\x1b]11;rgb:0000/0000/0000\x1b\\a').keys, [{ osc: '11;rgb:0000/0000/0000' }, { text: 'a' }]);
  assert.equal(keysIn('\x1b]11;rgb:00').rest, '\x1b]11;rgb:00');
  assert.deepEqual(keysIn('\x1b[I\x1b[O').keys, [{ focus: true }, { focus: false }]);
});
test('undo in the box: a word typed is one step, what was sent or emptied comes back', () => {
  const b = new Box();
  for (const c of 'one') b.key({ text: c });
  b.key({ text: ' ' });
  for (const c of 'two') b.key({ text: c });
  b.undo();
  assert.equal(b.text, 'one ');
  b.set('');
  b.undo();
  assert.equal(b.text, 'one ');
});
test("vi's keys", () => {
  const b = new Box('one two three');
  const v = { on: false, wait: '' };
  const type = (t: string): unknown => vi(b, { text: t }, v);
  vi(b, { name: 'escape' }, v);
  type('0dw');
  assert.equal(b.text, 'two three');
  type('wcwfour');
  assert.equal(b.text, 'two four');
  vi(b, { name: 'escape' }, v);
  type('u0x');
  assert.equal(vi(b, { text: 'k' }, v), 'up');
  type('dd');
  assert.equal(b.text, '');
});
test('earlier messages: this folder last, so the up arrow meets it first', () => {
  assert.deepEqual(ordered(['old', { t: 'here', d: '/a' }, { t: 'there', d: '/b' }], '/a'), ['old', 'there', 'here']);
});
test('steps that only looked are one line, whoever took them', () => {
  assert.deepEqual(looks([{ look: 'read', line: 'Reading a.ts' }, { look: 'read', line: 'Reading b.ts' }, { look: 'search', line: 'Searching for x' }]), ['Read 2 files, searched once', 'a.ts, b.ts, x']);
});
test('an editor with a window of its own is waited for', () => {
  assert.equal(editorOf({ EDITOR: 'code' }), 'code --wait');
  assert.equal(editorOf({ VISUAL: 'vim', EDITOR: 'code' }), 'vim');
  assert.equal(editorOf({}, 'win32'), 'notepad');
});

test('every command a part of the chat runs is in the menu once', async () => {
  const seen = new Map<string, number>(COMMANDS.map((c: string[]) => [c[0], 1]));
  const anything: unknown = new Proxy(() => undefined, { get: () => anything, apply: () => anything });
  for (const part of [mind, work, see]) {
    const x = (part as (ui: unknown) => { commands?: string[][]; run?: Record<string, unknown> })(anything);
    for (const [name] of x.commands ?? []) seen.set(name, (seen.get(name) ?? 0) + 1);
    // Short for /lessons now, and for a line that starts with #.
    for (const name of Object.keys(x.run ?? {})) assert.ok(['learn', 'remember'].includes(name) || seen.has(name), `/${name} runs and is not listed`);
  }
  assert.deepEqual([...seen].filter(([, n]) => n > 1), []);
});
