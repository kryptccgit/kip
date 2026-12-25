import assert from 'node:assert/strict';
import test from 'node:test';
import { applyLook, sayProfile, takeBack } from '../shared/kiplook';
import { profilesOf, type Profile } from '../shared/profile';
import { cleanHosts, pageOf, policy } from '../shared/widgetcode';
import { forFile, parse } from '../electron/myprofiles';

const fresh = (): Profile => profilesOf({}).list[0];
const did = (p: Profile, screens: object[]): Profile => {
  const r = applyLook(p, { screens } as never);
  if (typeof r === 'string') throw new Error(r);
  return r.profile;
};
const made = (p: Profile) => p.homes.list[0].widgets.find((w) => w.type === 'made')!;
const add = (opts: object): Profile => did(fresh(), [{ add: [{ type: 'made', opts }] }]);
const withOpts = (p: Profile, opts: object): Profile => {
  const q = structuredClone(p);
  Object.assign(made(q).opts, opts);
  return q;
};

test('only real web hosts, five at most', () => {
  assert.deepEqual(cleanHosts(['https://API.open-meteo.com/v1', 'a.b.co', 'a.b.co']), ['api.open-meteo.com', 'a.b.co']);
  for (const h of ['localhost', '127.0.0.1', '10.0.0.2', '[::1]', 'router.lan', 'pc.tail1.ts.net', 'nas.local', '*', '*.com', 'a.com; script-src *', "a.com 'unsafe-eval'", 'user@a.com', 'a.com:8080', '2130706433', '0x7f.1', '']) assert.deepEqual(cleanHosts([h]), [], h);
  assert.equal(cleanHosts(['a.co', 'b.co', 'c.co', 'd.co', 'e.co', 'f.co']).length, 5);
});
test('the policy lets nothing out until a host is allowed', () => {
  assert.match(policy([]), /default-src 'none'.*connect-src 'none'.*sandbox allow-scripts/);
  assert.ok(!/https?:/.test(policy([])));
  assert.match(policy(['a.co']), /connect-src https:\/\/a\.co;/);
  assert.ok(pageOf('<b>x</b>').indexOf('__kipErrors') < pageOf('<b>x</b>').indexOf('<b>x</b>'));
});
test('Kip cannot say yes to the network, nor keep a yes for other hosts', () => {
  assert.equal(made(add({ code: 'x', hosts: ['a.co'], online: true, data: 'z' })).opts.online, false);
  assert.equal(made(add({ code: 'x', data: 'z' })).opts.data, '');
  const yes = withOpts(add({ code: 'x', hosts: ['a.co'] }), { online: true });
  const id = made(yes).id;
  assert.equal(made(did(yes, [{ change: [{ id, opts: { code: 'y' } }] }])).opts.online, true);
  assert.equal(made(did(yes, [{ change: [{ id, opts: { hosts: ['b.co'] } }] }])).opts.online, false);
});
test('what it kept is not shown to Kip, and goes into no file', () => {
  const p = withOpts(add({ code: 'x', hosts: ['a.co'] }), { data: '"secret words"', online: true });
  assert.ok(!sayProfile(p).includes('secret words'));
  const f = forFile(p);
  assert.ok(f.left);
  assert.deepEqual([made(f.profile).opts.data, made(f.profile).opts.online, made(f.profile).opts.code], ['', false, 'x']);
  const back = parse(JSON.stringify({ kipProfile: 1, profile: p, files: {} }));
  assert.ok(typeof back !== 'string' && made(back.profile).opts.online === false);
});
test('undo: a new one goes though it kept something, a changed one keeps what it kept', () => {
  const p = fresh();
  const after = add({ code: 'x' });
  assert.deepEqual(takeBack(withOpts(after, { data: '1' }), p, after), p);
  const moved = withOpts(after, { data: '1' });
  moved.homes.list[0].widgets[0].x = 1;
  const left = takeBack(moved, p, after).homes.list[0];
  assert.deepEqual([left.kind, left.widgets.length, left.widgets[0].x], ['canvas', 5, 1]);
  const two = did(after, [{ change: [{ id: made(after).id, opts: { code: 'y' } }] }]);
  const back = takeBack(withOpts(two, { data: '7' }), after, two);
  assert.deepEqual([made(back).opts.code, made(back).opts.data], ['x', '7']);
});
