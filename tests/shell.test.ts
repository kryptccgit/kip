import assert from 'node:assert/strict';
import test from 'node:test';
import { cleanShell, DEFAULT_SHELL, type Shell } from '../shared/profile';
import { badgeInk } from '../src/lib/badge';
import { headParts, listTop, mainInsets, panelRoom, railMenuAt, railPlace, sideChunks, underButtons } from '../src/lib/shellLayout';

const S = (p: Partial<Shell>): Shell => ({ ...DEFAULT_SHELL, ...p });
const only = (...ids: string[]): Shell['side'] => cleanShell({ side: [...ids.map((id) => ({ id, on: true })), ...DEFAULT_SHELL.side.filter((p) => !ids.includes(p.id)).map((p) => ({ id: p.id, on: false }))] }).side;

test('with nothing changed the frame is the app as it ships', () => {
  const { above, below, first } = sideChunks(DEFAULT_SHELL.side);
  assert.deepEqual(above.map((c) => c.ids), [['brand'], ['new'], ['kip']]);
  assert.deepEqual(below, [{ foot: true, ids: ['limits', 'status', 'version'] }]);
  for (const mac of [true, false]) assert.equal(listTop(DEFAULT_SHELL, mac, first), 0);
  assert.deepEqual(mainInsets(DEFAULT_SHELL, false), { l: 0, r: 150 });
  assert.deepEqual(mainInsets(DEFAULT_SHELL, true), { l: 0, r: 0 });
  assert.equal(railPlace(DEFAULT_SHELL), 'left');
  assert.deepEqual(headParts(DEFAULT_SHELL.head), { on: DEFAULT_SHELL.head.map((p) => p.id), foldAt: 'side' });
});
test('the main pane keeps clear only the corners it reaches', () => {
  assert.deepEqual(mainInsets(S({ sidebar: 'right' }), false), { l: 0, r: 0 });
  assert.deepEqual(mainInsets(S({ sidebar: 'right' }), true), { l: 80, r: 0 });
  assert.deepEqual(mainInsets(S({ sidebar: 'hidden' }), false), { l: 0, r: 150 });
  assert.deepEqual(mainInsets(S({ sidebar: 'hidden' }), true), { l: 32, r: 0 }, 'the icons cover part of them');
  assert.deepEqual(mainInsets(S({ sidebar: 'hidden', rail: 'bottom' }), true), { l: 80, r: 0 });
  assert.deepEqual(mainInsets(S({ rail: 'bottom' }), false), { l: 0, r: 150 });
  for (const sidebar of ['left', 'right', 'hidden'] as const) for (const mac of [true, false]) assert.deepEqual(mainInsets(S({ sidebar, rail: 'top' }), mac), { l: 0, r: 0 }, 'the bar takes them');
});
test('a sidebar on the right clears the buttons over it', () => {
  assert.equal(underButtons(S({ sidebar: 'right' }), false), true);
  assert.equal(underButtons(S({ sidebar: 'right' }), true), false);
  assert.equal(underButtons(S({ sidebar: 'right', rail: 'top' }), false), false);
  assert.equal(underButtons(S({ sidebar: 'left' }), false), false);
  for (const first of ['brand', 'new', 'projects', 'limits'] as const) assert.ok(listTop(S({ sidebar: 'right' }), false, first) >= 40, first);
});
test('parts keep their order around the projects', () => {
  const a = sideChunks(only('limits', 'version', 'new', 'projects', 'kip', 'status', 'brand'));
  assert.deepEqual(a.above, [{ foot: true, ids: ['limits', 'version'] }, { foot: false, ids: ['new'] }]);
  assert.deepEqual(a.below, [{ foot: false, ids: ['kip'] }, { foot: true, ids: ['status'] }, { foot: false, ids: ['brand'] }]);
  assert.equal(a.first, 'limits');
  const b = sideChunks(only('projects', 'brand'));
  assert.deepEqual(b.above, []);
  assert.equal(b.first, 'projects');
  assert.ok(listTop(S({}), false, 'projects') > 0, 'something to drag the window by');
});
test('a list that lost its order still shows every part once', () => {
  const { above, below } = sideChunks(cleanShell({ side: [{ id: 'version', on: true }, { id: 'version' }, 7] }).side);
  assert.deepEqual([...above, ...below].flatMap((c) => c.ids).sort(), ['brand', 'kip', 'limits', 'new', 'status', 'version']);
});
test('the More menu stands where the first button it holds stood', () => {
  const head = (ids: string[]): Shell['head'] => DEFAULT_SHELL.head.map((p) => ({ id: p.id, on: ids.includes(p.id) }));
  assert.equal(headParts(head(['open', 'terminal', 'changes'])).foldAt, 'terminal');
  assert.equal(headParts(head(['open', 'changes'])).foldAt, 'open');
  assert.equal(headParts(head(['changes'])).foldAt, null);
});
test('a side panel may take what the sidebar leaves', () => {
  assert.equal(panelRoom(S({}), 1500, 268), 1500 - 268 - 48 - 340);
  assert.equal(panelRoom(S({ sidebar: 'hidden' }), 1500, 268), 1500 - 48 - 340);
  assert.equal(panelRoom(S({ sidebar: 'hidden', rail: 'top' }), 1500, 268), 1500 - 340);
});
test('the rail’s menus open towards the page', () => {
  const r = { left: 1000, right: 1036, top: 100, bottom: 136 };
  assert.ok(railMenuAt('right', r, 248).x + 248 < r.left);
  assert.ok(railMenuAt('left', r, 248).x > r.right);
  assert.ok(railMenuAt('top', r, 248).y >= r.bottom);
  assert.ok(railMenuAt('bottom', r, 248).y < r.top);
});
test('the letter on a badge reads on any two colours', () => {
  const lum = (n: number[]): number => n.map((v) => v / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)).reduce((s, v, i) => s + v * [0.2126, 0.7152, 0.0722][i], 0);
  const rgb = (h: string): number[] => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
  const some = ['#000000', '#FFFFFF', '#6366F1', '#EC4899', '#22D3EE', '#F97316', '#808080', '#FACC15', '#1E3A8A'];
  for (const a of some)
    for (const b of some) {
      const l = lum(rgb(a).map((v, i) => (v + rgb(b)[i]) / 2));
      const contrast = badgeInk([a, b]) === '#000' ? (l + 0.05) / 0.05 : 1.05 / (l + 0.05);
      assert.ok(contrast >= 4.5, `${a} ${b}: ${contrast.toFixed(2)}`);
    }
});
test('a sidebar put away keeps its side, and the page takes its room', () => {
  assert.equal(cleanShell({ sidebar: 'right', closed: true }).closed, true);
  assert.equal(cleanShell({ sidebar: 'hidden', closed: true }).closed, undefined);
  assert.equal(cleanShell({}).closed, undefined);
  assert.equal(railPlace(S({ sidebar: 'right', closed: true })), 'right');
  assert.deepEqual(mainInsets(S({ closed: true }), false), { l: 0, r: 150 });
  assert.deepEqual(mainInsets(S({ closed: true }), true), { l: 32, r: 0 });
  assert.deepEqual(mainInsets(S({ sidebar: 'right', closed: true }), false), { l: 0, r: 102 });
  assert.deepEqual(mainInsets(S({ sidebar: 'right', rail: 'bottom', closed: true }), false), { l: 0, r: 150 });
  assert.equal(panelRoom(S({ closed: true }), 1500, 268), 1500 - 48 - 340);
});
