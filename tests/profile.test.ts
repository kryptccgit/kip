import assert from 'node:assert/strict';
import test from 'node:test';
import { cleanLook, DEFAULT_LOOK, darkestOnBlack } from '../shared/look';
import { cleanHomes, cleanProfile, cleanShell, COLS, DEFAULT_HOMES, DEFAULT_SHELL, filesUsed, keepLive, MAX_PROFILES, profileOp, profilesOf, WIDGETS, type ProfileState } from '../shared/profile';

const run = (s: ProfileState, o: Parameters<typeof profileOp>[1]): ProfileState => {
  const r = profileOp(s, o);
  assert.notEqual(typeof r, 'string', String(r));
  return { ...s, ...(r as ProfileState) };
};

test('nothing saved is the app as it ships', () => {
  assert.deepEqual(cleanLook(undefined), DEFAULT_LOOK);
  assert.deepEqual(cleanHomes(undefined), DEFAULT_HOMES);
  assert.deepEqual(cleanShell(undefined), DEFAULT_SHELL);
  const { list, at } = profilesOf({});
  assert.equal(list.length, 1);
  assert.equal(at, 'main');
});
test('one person with one profile keeps no second copy of it', () => {
  const p = keepLive({}, { look: { ...DEFAULT_LOOK, theme: 'tide' } });
  assert.equal(p.profiles, undefined);
});
test('what is changed goes into the profile in use, and comes back with it', () => {
  let s: ProfileState = { look: { ...DEFAULT_LOOK, theme: 'moss' }, railPins: ['board'] };
  s = run(s, { op: 'add', name: 'Night' });
  assert.equal(s.look!.theme, 'krypt');
  assert.equal(s.railPins, undefined, 'the last profile’s pins do not stay');
  s = { ...s, ...keepLive(s, { look: { ...s.look!, theme: 'ember' } }) };
  s = run(s, { op: 'use', id: 'main' });
  assert.equal(s.look!.theme, 'moss');
  assert.deepEqual(s.railPins, ['board']);
  s = run(s, { op: 'use', id: s.profiles!.find((p) => p.name === 'Night')!.id });
  assert.equal(s.look!.theme, 'ember');
});
test('a save from the window cannot write the list', () => {
  const p = keepLive({}, { profiles: [], profileId: 'x' });
  assert.ok(!('profiles' in p) && !('profileId' in p));
});
test('copy, rename, move, delete, and the last one stays', () => {
  let s = run({}, { op: 'copy', id: 'main' });
  assert.deepEqual(s.profiles!.map((p) => p.name), ['My Kip', 'My Kip copy']);
  s = run(s, { op: 'copy', id: 'main', name: 'my kip' });
  assert.equal(s.profiles!.at(-1)!.name, 'my kip 2');
  s = run(s, { op: 'name', id: 'main', name: '  Work  ' });
  s = run(s, { op: 'move', id: 'main', to: 2 });
  assert.equal(s.profiles!.at(-1)!.name, 'Work');
  for (const p of [...s.profiles!].slice(0, 2)) s = run(s, { op: 'remove', id: p.id });
  assert.equal(s.profileId, 'main');
  assert.equal(typeof profileOp(s, { op: 'remove', id: 'main' }), 'string');
  assert.equal(typeof profileOp(s, { op: 'use', id: 'nope' }), 'string');
});
test('a rename never makes two of one name, and its own name is free to it', () => {
  let s = run({}, { op: 'add', name: 'Night' });
  const id = s.profileId!;
  s = run(s, { op: 'name', id, name: 'my kip' });
  assert.deepEqual(s.profiles!.map((p) => p.name), ['My Kip', 'my kip 2']);
  s = run(s, { op: 'name', id, name: 'my kip 2' });
  assert.equal(s.profiles![1].name, 'my kip 2');
  s = run(s, { op: 'name', id: 'main', name: 'MY KIP' });
  assert.equal(s.profiles![0].name, 'MY KIP');
});
test('there is a most', () => {
  let s: ProfileState = {};
  for (let i = 1; i < MAX_PROFILES; i++) s = run(s, { op: 'add', name: 'P' });
  assert.equal(new Set(s.profiles!.map((p) => p.id)).size, MAX_PROFILES);
  assert.equal(typeof profileOp(s, { op: 'add', name: 'P' }), 'string');
});
test('reset gives the shipped look and keeps the name and the others', () => {
  let s = run({ look: { ...DEFAULT_LOOK, theme: 'rose' } }, { op: 'add', name: 'B', from: { look: { theme: 'tide' }, css: { text: 'a{}', on: true } } });
  s = run(s, { op: 'reset' });
  assert.deepEqual(s.look, DEFAULT_LOOK);
  assert.equal(s.css!.text, '');
  assert.equal(s.profiles!.find((p) => p.id === s.profileId)!.name, 'B');
  assert.equal(s.profiles![0].look.theme, 'rose');
});
test('a file from someone else holds only what a profile holds', () => {
  const p = cleanProfile({
    id: '../../x',
    name: 'x'.repeat(200),
    evil: 1,
    look: { theme: 'nope', ink: 'red', surface: '#FFFFFF', ownFont: "x'; } body { display:none", bg: { kind: 'image', file: 'C:/secret.png' } },
    homes: { list: [{ kind: 'canvas', widgets: [{ type: 'script' }, { type: 'note', x: 999, w: 999, y: -5, opts: { text: 5, more: 'no' } }, null] }], at: 'gone' },
    shell: { sidebar: 'up', side: [{ id: 'projects', on: false }, { id: 'projects' }, { id: 'zzz' }] },
  });
  assert.match(p.id, /^p\d+$/);
  assert.equal(p.name.length, 40);
  assert.ok(!('evil' in p));
  assert.equal(p.look.ink, undefined);
  assert.equal(p.look.ownFont, undefined);
  assert.equal(p.look.bg!.kind, 'plain');
  assert.notEqual(p.look.surface, '#FFFFFF', 'a white panel would hide white text');
  const [w] = p.homes.list[0].widgets;
  assert.equal(p.homes.list[0].widgets.length, 1);
  assert.deepEqual([w.x, w.w, w.y], [0, COLS, 0]);
  assert.deepEqual(w.opts, { text: '', tint: '' });
  assert.equal(p.shell.sidebar, 'left');
  assert.deepEqual(p.shell.side[0], { id: 'projects', on: true });
  assert.equal(p.shell.side.length, DEFAULT_SHELL.side.length);
});
test('text stays readable whatever is picked', () => {
  const l = cleanLook({ ink: '#000000', surface: '#FFFF00' });
  assert.ok(darkestOnBlack([l.ink!, l.ink!, l.ink!]) > 7);
  assert.deepEqual(cleanLook(l), l, 'cleaning twice changes nothing');
});
test('every widget fits the canvas it starts on', () => {
  for (const w of WIDGETS) assert.ok(w.minW <= w.w && w.w <= COLS && w.minH <= w.h, w.type);
  assert.equal(new Set(WIDGETS.map((w) => w.type)).size, WIDGETS.length);
});
test('files in use are found wherever they are', () => {
  const f = (c: string): string => `${c.repeat(16)}.png`;
  const p = cleanProfile({ look: { bg: { kind: 'image', file: f('a') } }, homes: { list: [{ kind: 'canvas', bg: { kind: 'image', file: f('b') }, widgets: [{ type: 'image', opts: { file: f('c') } }] }] } });
  assert.deepEqual([...filesUsed([p])], [f('a'), f('b'), f('c')]);
});
