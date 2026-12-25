import assert from 'node:assert/strict';
import test from 'node:test';
import { applyLook, BY_KIP, GUIDE, sayProfile, takeBack, type LookAsk } from '../shared/kiplook';
import { cleanProfile, keepLive, profileOp, profilesOf, putProfile, WIDGETS, type Profile, type ProfileState, type Widget } from '../shared/profile';
import { lookFields } from '../shared/plain';
import * as kiplook from '../electron/kiplook';

const fresh = (): Profile => profilesOf({}).list[0];
const did = (p: Profile, ask: LookAsk): { profile: Profile; notes: string[] } => {
  const r = applyLook(p, ask);
  if (typeof r === 'string') throw new Error(r);
  return r;
};
const screen = (p: Profile) => p.homes.list.find((h) => h.id === p.homes.at)!;
const mine = (): Profile => did(fresh(), { screens: [{ add: [{ type: 'note', opts: { text: 'my words' } }, { type: 'todo', opts: { items: ['milk'] } }, { type: 'clock' }] }] }).profile;

test('only what was asked changes, and it comes out clean', () => {
  const p = fresh();
  const { profile, notes } = did(p, { look: { accent: ['#66CCFF', '#88AAFF', '#CC99FF'], bg: { live: 'rain', colors: ['#112233'] } }, layout: { sidebar: 'right' } });
  assert.equal(profile.look.theme, 'custom');
  assert.equal(profile.look.bg?.kind, 'live');
  assert.equal(profile.shell.sidebar, 'right');
  assert.deepEqual(profile.homes, p.homes);
  assert.deepEqual(notes, []);
  assert.deepEqual(cleanProfile(profile), profile);
  assert.deepEqual(p, fresh(), 'the one passed in is untouched');
});
test('he is told when a colour could not be what he asked, and null takes one off', () => {
  const { profile, notes } = did(fresh(), { look: { surface: '#FFFFFF', ink: '#FFEEDD' } });
  assert.match(notes.join(), /surface is/);
  assert.equal(did(profile, { look: { ink: null } }).profile.look.ink, undefined);
  assert.match(did(fresh(), { look: { accent: ['#000000', '#111111', '#222222'] } }).notes.join(), /too dark/);
});
test('the classic home becomes widgets when one is added', () => {
  const { profile } = did(fresh(), { screens: [{ add: [{ type: 'clock' }] }] });
  assert.ok(['ask', 'pickup', 'clock'].every((t) => screen(profile).widgets.some((w) => w.type === t)));
  const clock = screen(profile).widgets.at(-1)!;
  assert.ok(screen(profile).widgets.slice(0, -1).every((w) => w.y + w.h <= clock.y), 'under the rest');
});
test('what the person wrote cannot be read, replaced or thrown away', () => {
  const p = mine();
  assert.ok(!/my words|milk/.test(sayProfile(p)));
  const [note, todo] = ['note', 'todo'].map((t) => screen(p).widgets.find((w) => w.type === t)!);
  const r = did(p, { screens: [{ clear: true, change: [{ id: note.id, opts: { text: 'his' } }, { id: todo.id, x: 3, opts: { items: ['eggs'] } }] }] });
  assert.deepEqual(screen(r.profile).widgets.map((w) => w.type), ['note', 'todo']);
  assert.equal(screen(r.profile).widgets[0].opts.text, 'my words');
  assert.deepEqual(screen(r.profile).widgets[1].opts.items, ['0|milk', '0|eggs']);
  assert.match(String(applyLook(did(p, { screens: [{ new: true, rename: 'B' }] }).profile, { screens: [{ screen: 'home', remove: true }] })), /user's own/);
});
test('CSS: his own only, and always off', () => {
  const a = did(fresh(), { css: 'body { color: red }' });
  assert.deepEqual([a.profile.css.on, a.profile.css.text.startsWith(BY_KIP)], [false, true]);
  assert.equal(did({ ...a.profile, css: { ...a.profile.css, on: true } }, { css: 'a {}' }).profile.css.on, false);
  assert.equal(typeof applyLook({ ...fresh(), css: { text: 'b {}', on: true } }, { css: 'a {}' }), 'string');
});
test('parts: order among themselves, hidden, and two that stay', () => {
  const { profile, notes } = did(fresh(), { layout: { order: ['limits', 'new'], hide: ['version', 'projects'] } });
  assert.deepEqual(profile.shell.side.map((x) => x.id), ['brand', 'limits', 'kip', 'projects', 'new', 'status', 'version']);
  assert.deepEqual(profile.shell.side.filter((x) => !x.on).map((x) => x.id), ['version']);
  assert.match(notes.join(), /projects can be moved but not hidden/);
});
test('names that are not there are answered with the ones that are', () => {
  assert.match(String(applyLook(fresh(), { screens: [{ screen: 'Work', show: true }] })), /There are: Home/);
  assert.match(String(applyLook(fresh(), { screens: [{ change: [{ id: 'zz', x: 1 }] }] })), /ask/);
  for (const w of WIDGETS) assert.ok(GUIDE.includes(`  ${w.type}: `));
});
test('taken back whole while nobody touched it', () => {
  const p = mine();
  for (const ask of [{ look: { round: 0, bg: { live: 'stars' as const } } }, { layout: { hide: ['kip'], rail: 'top' } }, { pins: ['board'] }, { css: 'a {}' }, { screens: [{ add: [{ type: 'usage' }], rename: 'X' }, { new: true, rename: 'Two' }] }]) {
    const { profile } = did(p, ask);
    assert.notDeepEqual(profile, p);
    assert.deepEqual(takeBack(profile, p, profile), p, JSON.stringify(ask));
  }
  assert.deepEqual(takeBack(did(fresh(), { screens: [{ add: [{ type: 'clock' }] }] }).profile, fresh(), did(fresh(), { screens: [{ add: [{ type: 'clock' }] }] }).profile), fresh(), 'classic again');
});
test('taken back, what the person did since stays', () => {
  const p = mine();
  const after = did(p, { look: { round: 0, theme: 'ember' }, screens: [{ add: [{ type: 'usage' }], take_off: [screen(p).widgets.find((w) => w.type === 'clock')!.id] }] }).profile;
  const now = structuredClone(after);
  now.look.theme = 'tide';
  screen(now).widgets.find((w) => w.type === 'note')!.opts.text = 'newer words';
  const back = takeBack(now, p, after);
  assert.equal(back.look.theme, 'tide');
  assert.equal(back.look.round, undefined);
  const has = screen(back).widgets.map((w) => w.type);
  assert.ok(has.includes('clock') && !has.includes('usage'));
  assert.equal(screen(back).widgets.find((w) => w.type === 'note')!.opts.text, 'newer words');
});

/** The tools, on settings held here. */
function app(): { s: ProfileState; said: Array<[string, number]>; run: (name: string, a?: object) => Promise<{ text: string; bad: boolean }> } {
  const box = { s: {} as ProfileState, said: [] as Array<[string, number]> };
  kiplook.init({ settings: () => box.s, save: (p) => void (box.s = { ...box.s, ...p }), said: (t, id) => void box.said.push([t, id]), fence: (t) => t, tryOut: async (code) => (/for\(;;\)/.test(code) ? { hangs: true, errors: [] } : { errors: /boom/.test(code) ? ['boom (line 1)'] : [] }) });
  type Made = { name: string; run: (a: object, x: object) => Promise<{ content: Array<{ text: string }>; isError?: boolean }> };
  const list = kiplook.tools(((name: string, _d: string, _s: object, run: Made['run']) => ({ name, run })) as never) as unknown as Made[];
  return Object.assign(box, {
    run: async (name: string, a: object = {}) => {
      const r = await list.find((t) => t.name === name)!.run(a, {});
      return { text: r.content[0].text, bad: !!r.isError };
    },
  });
}
test('a new look is a profile of its own, and undo goes back to the one before', async () => {
  const a = app();
  a.s = { ...a.s, ...keepLive(a.s, { look: { ...fresh().look, scale: 1.2 } }) };
  const r = await a.run('change_look', { new_profile: 'Tokyo rain', from: 'Midnight', look: { bg: { live: 'rain' } } });
  assert.ok(!r.bad, r.text);
  const { list, at } = profilesOf(a.s);
  assert.deepEqual(list.map((p) => p.name), ['My Kip', 'Tokyo rain']);
  assert.equal(list[1].id, at);
  assert.equal(a.s.look?.scale, 1.2, 'text size comes along');
  assert.equal(a.said.length, 1);
  assert.ok(kiplook.undo(a.said[0][1]).ok);
  assert.deepEqual(profilesOf(a.s).list.map((p) => p.name), ['My Kip']);
  assert.equal(a.s.look?.bg, undefined);
  assert.equal(kiplook.undo(a.said[0][1]).ok, false, 'only once');
});
test('a new profile the person worked on is kept by undo', async () => {
  const a = app();
  await a.run('change_look', { new_profile: 'B' });
  a.s = { ...a.s, ...keepLive(a.s, { look: { ...a.s.look!, round: 2 } }) };
  await a.run('undo_change');
  assert.deepEqual(profilesOf(a.s).list.map((p) => p.name), ['My Kip', 'B']);
  assert.equal(profilesOf(a.s).at, profilesOf(a.s).list[0].id);
});
test('a small change goes into the profile in use, also when undone from another', async () => {
  const a = app();
  a.s = { ...a.s, ...(profileOp(a.s, { op: 'add', name: 'Two' }) as ProfileState) };
  await a.run('change_look', { look: { theme: 'ember' } });
  assert.equal(a.s.look?.theme, 'ember');
  assert.ok(!(await a.run('use_profile', { name: 'my kip' })).bad);
  assert.equal(a.s.look?.theme, 'krypt');
  await a.run('undo_change');
  assert.equal(profilesOf(a.s).list[1].look.theme, 'krypt');
  assert.equal(profilesOf(a.s).at, 'main');
});
test('refused in words: a preset over a profile, an address for a picture, a name nobody has', async () => {
  const a = app();
  for (const x of [{ from: 'Aurora' }, {}, { new_profile: 'X', from: 'Nope' }, { look: { bg: { picture: '\\\\host\\share\\a.png' } } }, { look: { bg: { picture: 'a.png' } } }]) assert.ok((await a.run('change_look', x)).bad, JSON.stringify(x));
  assert.ok((await a.run('use_profile', { name: 'zzz' })).bad);
  assert.deepEqual(a.s, {});
});
test('putProfile leaves one unnamed profile unnamed', () => {
  assert.equal(putProfile({}, { ...fresh(), look: { ...fresh().look, theme: 'moss' } }).profiles, undefined);
});
test('the approval says it in words', () => {
  const f = lookFields({ new_profile: 'Rain', look: { bg: { live: 'rain', dim: 0.2 }, round: 0 }, layout: { hide: ['version'] }, screens: [{ clear: true, add: [{ type: 'clock' }, { type: 'ask' }] }], css: 'a {}' });
  assert.deepEqual(f, { new_profile: 'Rain', backdrop: 'live rain, dim 0.2', round: '0', hide: 'version', home_screens: 'clear on; add clock, ask', css: 'a {}\n(stays off until you switch it on)' });
});
test('a widget he writes is tried first, and he can read, change and undo it', async () => {
  const a = app();
  for (const [html, why] of [['<script>for(;;);</script>', /loop/], ['<script>boom()</script>', /boom \(line 1\)/]] as const) {
    const r = await a.run('make_widget', { html, name: 'Bad' });
    assert.ok(r.bad && why.test(r.text), r.text);
  }
  assert.ok((await a.run('make_widget', { html: '<b>x</b>', online: ['127.0.0.1'] })).bad);
  assert.deepEqual(a.s, {}, 'nothing saved');
  const r = await a.run('make_widget', { html: '<b>water</b>', name: 'Water', online: ['api.a.co'] });
  assert.ok(!r.bad && /until the user presses Allow/.test(r.text), r.text);
  const at = (): Widget | undefined => profilesOf(a.s).list[0].homes.list[0].widgets.find((w) => w.type === 'made');
  assert.deepEqual([at()!.title, at()!.opts.code, at()!.opts.online], ['Water', '<b>water</b>', false]);
  assert.match((await a.run('read_widget', { id: at()!.id })).text, /<b>water<\/b>/);
  assert.ok(!(await a.run('make_widget', { id: at()!.id, html: '<b>two</b>' })).bad);
  assert.deepEqual([at()!.opts.code, at()!.title, at()!.opts.hosts], ['<b>two</b>', 'Water', ['api.a.co']]);
  assert.ok(kiplook.undo(a.said[1][1]).ok);
  assert.equal(at()!.opts.code, '<b>water</b>');
  assert.ok(kiplook.undo(a.said[0][1]).ok);
  assert.equal(at(), undefined);
  assert.ok((await a.run('change_look', { screens: [{ add: [{ type: 'made' }] }] })).bad);
});
