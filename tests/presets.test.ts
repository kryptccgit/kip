import assert from 'node:assert/strict';
import test from 'node:test';
import { accentOf, darkestOnBlack, DEFAULT_LOOK } from '../shared/look';
import { cleanProfile, COLS, DEFAULT_HOMES, DEFAULT_SHELL, filesUsed, MAX_WIDGETS, profileOp, profilesOf } from '../shared/profile';
import { bindingOf, conflictsOf, KEY_ACTIONS, matchKey, winsInTerminal, withBinding, type KeyPress } from '../src/lib/keys';
import { PRESETS, startFrom } from '../shared/profilePresets';
import { readLook } from '../src/components/settings/customize/pasted';

const lum = (hex: string): number => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a: string, b: string): number => (Math.max(lum(a), lum(b)) + 0.05) / (Math.min(lum(a), lum(b)) + 0.05);

test('ten or more presets, no two alike', () => {
  assert.ok(PRESETS.length >= 10);
  for (const of of [(i: number) => PRESETS[i].profile.name, (i: number) => PRESETS[i].profile.id, (i: number) => JSON.stringify(PRESETS[i].profile.look)]) assert.equal(new Set(PRESETS.map((_, i) => of(i))).size, PRESETS.length);
});
test('presets differ in how the window is built, not only in colour', () => {
  const built = PRESETS.map(({ profile: { shell: s } }) => [s.sidebar, s.rail, s.names].join());
  assert.ok(new Set(built).size >= 7);
  assert.ok(built.filter((b) => b === 'left,side,false').length <= 3, 'the classic one');
});
test('the first is the app as it ships', () => {
  const p = PRESETS[0].profile;
  assert.deepEqual([p.look, p.homes, p.shell], [DEFAULT_LOOK, DEFAULT_HOMES, DEFAULT_SHELL]);
});
for (const { profile: p } of PRESETS) {
  test(`${p.name}: complete, readable, nothing on top of anything`, () => {
    assert.deepEqual(cleanProfile(p), p, 'cleaning changes nothing');
    assert.equal(filesUsed([p]).size, 0, 'no picture files');
    const light = p.look.mode === 'light';
    assert.ok(contrast(p.look.ink ?? (light ? '#16161D' : '#FFFFFF'), p.look.surface ?? (light ? '#F9F9FB' : '#0A0A0F')) >= 7);
    // The accent is drawn as text too. Themes the app always had are what they are.
    if (p.look.theme === 'custom' && !light) assert.ok(darkestOnBlack(accentOf(p.look)) >= 4.5);
    for (const h of p.homes.list) {
      assert.ok(h.widgets.length <= MAX_WIDGETS);
      for (const [i, a] of h.widgets.entries()) {
        assert.ok(a.x + a.w <= COLS, a.type);
        for (const b of h.widgets.slice(i + 1)) assert.ok(a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y, `${h.name}: ${a.type} over ${b.type}`);
      }
    }
    // Somewhere to start a thread, whatever the home looks like.
    assert.ok(p.homes.list.some((h) => h.kind === 'classic' || h.widgets.some((w) => w.type === 'ask')));
  });
}
test('a new profile keeps the person’s text size, less motion and bar', () => {
  const now = { look: { ...DEFAULT_LOOK, scale: 1.25, motion: 'reduced' as const }, railPins: ['board'] };
  const midnight = PRESETS.find((p) => p.profile.id === 'midnight')!.profile;
  const s = profileOp(now, { op: 'add', name: midnight.name, from: startFrom(midnight, now) });
  assert.ok(typeof s !== 'string');
  const { list, at } = profilesOf(s);
  const made = list.find((p) => p.id === at)!;
  assert.deepEqual([made.name, made.look.scale, made.look.motion, made.railPins], ['Midnight', 1.25, 'reduced', ['board']]);
  assert.equal(made.look.bg!.live, 'stars');
  assert.deepEqual(made.homes, midnight.homes);
  assert.equal(list[0].look.scale, 1.25, 'the one before is as it was');
});
test('a preset’s own choices are never taken for the person’s habits', () => {
  const aurora = PRESETS.find((p) => p.profile.id === 'aurora')!.profile;
  for (const { profile: p } of PRESETS) assert.equal(startFrom(aurora, { look: p.look }).look!.motion, 'system', p.name);
});
test('only a look is taken for a look', () => {
  for (const { profile: p } of PRESETS) assert.deepEqual(readLook(JSON.stringify(p.look)), p.look, p.name);
  for (const t of ['', 'null', '[]', '{}', '"krypt"', '{"name":"my-package","version":"1.0.0"}', '{"theme":"dark","width":"wide"}', '{"bg":{}}', '{"bg":null,"theme":"custom"}']) assert.equal(typeof readLook(t), 'string', t);
  assert.match(readLook('{"kipProfile":1,"profile":{}}') as string, /Import a file/);
  assert.equal((readLook('{"theme":"moss"}') as { theme: string }).theme, 'moss');
  assert.equal((readLook('{"bg":{"kind":"live","live":"rain"}}') as { bg: { live: string } }).bg.live, 'rain');
});
test('no two shortcuts ship on one combination, nor on one another window takes', () => {
  for (const a of KEY_ACTIONS) assert.deepEqual(conflictsOf(a.id), [], a.id);
  // The island, the command center's own list, stopping desktop control, and the way back to the standard look.
  const taken = ['Ctrl+Alt+K', 'Ctrl+Alt+Space', 'Ctrl+Alt+J', 'Ctrl+Alt+Enter', 'Ctrl+Alt+End', 'Ctrl+Alt+0'];
  for (const id of ['nextProfile', 'editHome'] as const) assert.ok(!taken.includes(bindingOf(id)));
});
test('a default that came later gives way to a combination the person already uses', () => {
  const press: KeyPress = { key: 'e', code: 'KeyE', ctrlKey: true, altKey: true, metaKey: false, shiftKey: false };
  const mine = { board: 'Ctrl+Alt+E' };
  assert.equal(matchKey(press, 'board', mine), true);
  assert.equal(matchKey(press, 'editHome', mine), false);
  assert.equal(bindingOf('editHome', mine), '');
  assert.deepEqual(conflictsOf('board', mine), []);
  assert.equal(bindingOf('nextProfile', mine), 'Ctrl+Alt+P', 'the other one stays');
  assert.equal(bindingOf('editHome', { gone: 'Ctrl+Alt+E' }), 'Ctrl+Alt+E', 'an action that is no more holds nothing');
  assert.equal(bindingOf('palette', { board: 'Ctrl+K' }), 'Ctrl+K', 'the older defaults are as they were');
  // Asked for by hand all the same: kept, and shown as shared.
  const both = withBinding(mine, 'editHome', 'Ctrl+Alt+E');
  assert.deepEqual(both, { board: 'Ctrl+Alt+E', editHome: 'Ctrl+Alt+E' });
  assert.equal(conflictsOf('editHome', both).length, 1);
  assert.deepEqual(withBinding({}, 'editHome', 'Ctrl+Alt+E'), {});
});
test('AltGr types its letter, in the terminal too', () => {
  const press = (key: string, altGr: boolean): KeyPress => ({ key, code: 'KeyE', ctrlKey: true, altKey: true, metaKey: false, shiftKey: false, getModifierState: (m) => m === 'AltGraph' && altGr });
  assert.equal(matchKey(press('e', false), 'editHome'), true);
  assert.equal(matchKey(press('\u20ac', true), 'editHome'), false, 'the euro sign');
  assert.equal(winsInTerminal(press('\u20ac', true)), false);
  assert.equal(matchKey(press('\u20ac', true), 'preview', { preview: 'Ctrl+Alt+E' }), true, 'one they picked themselves stays theirs');
});
