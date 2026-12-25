// The terminal chat's memory pages, without an app: what # takes, the editor, the gist of an old conversation, and that no line is too wide.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { gistOf, type Said } from '../shared/pasttalk';
// @ts-expect-error plain JavaScript, as it ships
import * as tui from '../resources/kip-tui.mjs';
// @ts-expect-error plain JavaScript, as it ships
import mind, { editorFor, isFact, standing } from '../resources/kip-x-mind.mjs';

test('# remembers a line; headings, issue numbers and pastes stay messages', () => {
  assert.ok(isFact('I use pnpm'));
  for (const t of ['', '# Heading', '42 is broken', 'Plan\n\nfirst this', '[Pasted text 1, 30 lines]']) assert.ok(!isFact(t), t);
});
test('the editor: VISUAL before EDITOR, windowed ones told to wait, the rest get the terminal', () => {
  assert.deepEqual(editorFor({}, 'win32'), { cmd: 'notepad', own: true });
  assert.deepEqual(editorFor({}, 'linux'), { cmd: 'nano', own: false });
  assert.deepEqual(editorFor({ EDITOR: 'nano', VISUAL: 'code' }, 'linux'), { cmd: 'code --wait', own: true });
  assert.deepEqual(editorFor({ EDITOR: 'code -w' }, 'linux'), { cmd: 'code -w', own: true });
  assert.deepEqual(editorFor({ EDITOR: '"C:\\Program Files\\Vim\\vim.exe" -n' }, 'win32'), { cmd: '"C:\\Program Files\\Vim\\vim.exe" -n', own: false });
});
test('a lesson nobody tried says so, and never shows a made-up count', () => {
  const none = { n: 0, rough: 0, tools: 0 };
  assert.equal(standing({ state: 'trying', given: none, held: none }), 'On trial. No thread has tried it yet.');
  assert.match(standing({ state: 'helps', given: { n: 5, rough: 1, tools: 3 }, held: { n: 4, rough: 3, tools: 3 } }), /With it 1 of 5 went wrong, without it 3 of 4 went wrong\./);
});
test('the gist: how it began, later asks, how it ended, within its size', () => {
  const said: Said[] = [{ role: 'assistant', text: 'hello' }, { role: 'user', text: 'fix the login' }];
  for (let i = 0; i < 60; i++) said.push({ role: 'user', text: `ask ${i} ${'x'.repeat(300)}` }, { role: 'assistant', text: 'y'.repeat(5000) });
  said.push({ role: 'user', text: 'and ship it' }, { role: 'assistant', text: 'Shipped as 1.2.' });
  const g = gistOf(said, 6000);
  assert.ok(g.length <= 6000, String(g.length));
  assert.match(g, /^It began with:\nfix the login/);
  assert.match(g, /- ask 58 /);
  assert.match(g, /Agent: Shipped as 1\.2\.$/);
  assert.equal(gistOf([]), '');
  assert.equal(gistOf([{ role: 'user', text: 'only this' }]), 'It began with:\nonly this');
});

const plain = (l: string): string => l.replace(/\x1b\[[0-9;]*m/g, '');
/** The extension on a window that is only a list of lines. */
function rig(answers: Record<string, (b: Record<string, unknown>) => unknown>, cols = 60) {
  const calls: Array<[string, Record<string, unknown>]> = [];
  const r = { page: null as null | { draw(w: number, h: number): string[]; key(k: unknown): unknown }, said: [] as string[], calls, sent: [] as string[] };
  const ui = {
    ...tui, call: async (v: string, b: Record<string, unknown> = {}) => (calls.push([v, b]), answers[v](b)),
    say: (...l: string[]) => void r.said.push(...l), note: (t: string) => void r.said.push(t), tell: (t: string) => void r.said.push(t), draw: () => undefined, cols: () => cols, ago: () => 'now',
    page: (p: typeof r.page) => (r.page = p), closePage: () => (r.page = null), submit: (t: string) => void r.sent.push(t), cwd: 'C:/x', tid: '', running: false, brought: null, C: tui.C,
  };
  return { r, ui, x: mind(ui) };
}
const tick = (): Promise<void> => new Promise((ok) => setTimeout(ok, 120));
test('every page fits the window, and terminal codes in a note do not reach it', async () => {
  const bad = `\x1b[2J日本語 ${'long '.repeat(80)}\x07`;
  const { r, x } = rig({ facts: () => ({ shared: true, asks: [{ id: 'b1', title: bad, body: bad, folder: 'You' }], facts: [{ id: 'm1', text: bad, at: 1, proposed: true, thread: bad }, { id: 'm2', text: bad, at: 1 }] }) });
  await x.run.memory('');
  await tick();
  for (const w of [20, 47, 60, 100]) {
    const ls = r.page!.draw(w, 24).map((l) => (assert.ok(!/\x1b\[2J|\x07/.test(l)), plain(l)));
    assert.ok(ls.length <= 24, `${ls.length} rows`);
    for (const l of ls) assert.ok(tui.width(l) <= w, `${w}: ${l}`);
  }
});
test('forgetting takes the key twice, and a heading is sent as typed', async () => {
  const { r, x } = rig({ facts: () => ({ shared: true, asks: [], facts: [{ id: 'm2', text: 'likes tea', at: 1 }] }), factdrop: () => ({ gone: [] }) });
  await x.run.memory('');
  await tick();
  r.page!.key({ name: 'd', ctrl: true });
  assert.ok(!r.calls.some(([v]) => v === 'factdrop'));
  r.page!.key({ name: 'd', ctrl: true });
  assert.deepEqual(r.calls.find(([v]) => v === 'factdrop')?.[1], { id: 'm2' });
  await x.prefix['#']('12 is broken');
  assert.deepEqual(r.sent, ['#12 is broken']);
});
