// Pictures and videos for backdrops, and profiles as files: what is taken, what is served, what leaves with a profile
// and what a file from somebody else can bring in. On real files in a folder of the test's own.
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, beforeEach, test } from 'node:test';
import { app } from 'electron';
import { INSIDE_MAX, cleanOp, fileName, forFile, packing, parse, read, renamed, write } from '../electron/myprofiles';
import { PICTURE_MAX, keepBytes, keepFile, rangeOf, serve, sniff, sweep } from '../electron/backdrops';
import { BACKDROP_FILE } from '../shared/look';
import { cleanProfile, filesUsed, keepLive, profileOp, type Profile, type ProfileState } from '../shared/profile';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'krypt backdrops '));
(app as { getPath: (n: string) => string }).getPath = () => dir;
const kept = path.join(dir, 'data', 'backdrops');
const list = (): string[] => (fs.existsSync(kept) ? fs.readdirSync(kept) : []);
beforeEach(() => fs.rmSync(path.join(dir, 'data'), { recursive: true, force: true }));
after(() => fs.rmSync(dir, { recursive: true, force: true }));

const PNG = (s = 'one'): Buffer => Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), Buffer.from(`picture ${s}`)]);
const box = (major: string, ...also: string[]): Buffer => {
  const b = Buffer.concat([Buffer.alloc(4), Buffer.from(`ftyp${major}`), Buffer.alloc(4), Buffer.from(also.join(''))]);
  b.writeUInt32BE(b.length, 0);
  return Buffer.concat([b, Buffer.from('rest of the file')]);
};
const MP4 = box('isom', 'iso2', 'mp41');
const put = (name: string, b: Buffer): string => {
  const f = path.join(dir, name);
  fs.writeFileSync(f, b);
  return f;
};

test('what a file is comes from its first bytes', () => {
  const pad = (b: Buffer): Buffer => Buffer.concat([b, Buffer.alloc(16)]);
  assert.equal(sniff(PNG()), 'png');
  assert.equal(sniff(pad(Buffer.from('ffd8ffe0', 'hex'))), 'jpg');
  assert.equal(sniff(pad(Buffer.from('GIF89a'))), 'gif');
  assert.equal(sniff(pad(Buffer.from('RIFF1234WEBPVP8 '))), 'webp');
  assert.equal(sniff(pad(Buffer.from('RIFF1234WAVEfmt '))), null);
  assert.equal(sniff(box('avif', 'mif1')), 'avif');
  assert.equal(sniff(box('mif1', 'avif')), 'avif');
  assert.equal(sniff(MP4), 'mp4');
  assert.equal(sniff(box('mp42', 'isom')), 'mp4');
  assert.equal(sniff(box('heic', 'mif1', 'mp41')), null, 'an iPhone picture is not a video');
  assert.equal(sniff(box('qt  ')), null);
  assert.equal(sniff(box('M4A ', 'mp42')), null);
  const ebml = Buffer.from('1a45dfa39f4286810142f7810142f2810442f381084282', 'hex');
  assert.equal(sniff(pad(Buffer.concat([ebml, Buffer.from('\x84webm', 'latin1')]))), 'webm');
  assert.equal(sniff(pad(Buffer.concat([ebml, Buffer.from('\x88matroska', 'latin1')]))), null);
  assert.equal(sniff(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"></svg>')), null);
  assert.equal(sniff(Buffer.from('<!doctype html><script>')), null);
  assert.equal(sniff(Buffer.alloc(0)), null);
});

test('a picked file is copied under its hash, once', async () => {
  const big = Buffer.concat([MP4, crypto.randomBytes(3 * 1024 * 1024 + 7)]);
  const r = await keepFile(put('My holiday.mov', big), 'any');
  assert.deepEqual(r, { file: `${crypto.createHash('sha256').update(big).digest('hex').slice(0, 32)}.mp4`, video: true });
  assert.match(r.file!, BACKDROP_FILE);
  assert.ok(fs.readFileSync(path.join(kept, r.file!)).equals(big));
  assert.deepEqual(await keepBytes(big, 'any'), r, 'bytes and a file give one name');
  assert.deepEqual(list(), [r.file], 'and no temporary copy is left');
});

test('the wrong kind, too big and not a picture at all are refused in a sentence', async () => {
  assert.match((await keepFile(put('x.png', Buffer.from('<svg onload="alert(1)"></svg>')), 'image')).error!, /can't show/);
  assert.match((await keepFile(put('x.png', MP4), 'image')).error!, /That is a video/);
  assert.match((await keepFile(put('x.mp4', PNG()), 'video')).error!, /That is a picture/);
  assert.match((await keepBytes(Buffer.concat([PNG(), Buffer.alloc(PICTURE_MAX)]), 'image')).error!, /too big\. The most is 25 MB/);
  assert.match((await keepFile(path.join(dir, 'nowhere.png'), 'any')).error!, /Could not copy/);
  assert.match((await keepFile(dir, 'any')).error!, /\S/);
  assert.deepEqual(list(), []);
});

test('ranges', () => {
  assert.deepEqual(rangeOf('bytes=0-', 100), { start: 0, end: 99 });
  assert.deepEqual(rangeOf('bytes=10-19', 100), { start: 10, end: 19 });
  assert.deepEqual(rangeOf('bytes=90-500', 100), { start: 90, end: 99 });
  assert.deepEqual(rangeOf('bytes=-10', 100), { start: 90, end: 99 });
  assert.deepEqual(rangeOf('bytes=-500', 100), { start: 0, end: 99 });
  assert.equal(rangeOf('bytes=100-', 100), 'none');
  assert.equal(rangeOf('bytes=-0', 100), 'none');
  for (const h of [null, '', 'bytes=-', 'bytes=20-10', 'bytes=0-1,5-6', 'pages=1-2']) assert.equal(rangeOf(h, 100), null, String(h));
});

test('the window gets whole files, parts of them, and nothing else', async () => {
  const body = Buffer.concat([MP4, crypto.randomBytes(700_000)]);
  const { file } = await keepBytes(body, 'any');
  const get = (name: string, range?: string, method = 'GET'): Promise<Response> => serve({ url: `krypt-att://backdrops/${name}`, method, headers: new Headers(range ? { range } : {}) });
  const all = await get(file!);
  assert.equal(all.status, 200);
  assert.equal(all.headers.get('content-type'), 'video/mp4');
  assert.equal(all.headers.get('accept-ranges'), 'bytes');
  assert.ok(Buffer.from(await all.arrayBuffer()).equals(body));
  const part = await get(file!, 'bytes=5-300004');
  assert.equal(part.status, 206);
  assert.equal(part.headers.get('content-range'), `bytes 5-300004/${body.length}`);
  assert.equal(part.headers.get('content-length'), '300000');
  assert.ok(Buffer.from(await part.arrayBuffer()).equals(body.subarray(5, 300005)));
  assert.equal((await get(file!, `bytes=${body.length}-`)).status, 416);
  assert.equal((await (await get(file!, undefined, 'HEAD')).arrayBuffer()).byteLength, 0);
  // A seek drops the request before: the file is closed, so it can be deleted.
  const cut = (await get(file!, 'bytes=0-')).body!.getReader();
  await cut.read();
  await cut.cancel();
  fs.writeFileSync(path.join(dir, 'data', 'index.json'), 'secret');
  fs.writeFileSync(path.join(kept, 'evil.svg'), '<svg/>');
  for (const n of ['../index.json', '..%2Findex.json', '..%5Cindex.json', 'evil.svg', '%', '', `${'a'.repeat(32)}.png`, `sub%2F${file}`]) assert.equal((await get(n)).status, 404, n);
  assert.equal((await get(file!, undefined, 'POST')).status, 404);
});

test('at start only old copies nothing uses are deleted', async () => {
  const now = Date.now();
  const at = async (s: string, days: number): Promise<string> => {
    const { file } = await keepBytes(PNG(s), 'image');
    fs.utimesSync(path.join(kept, file!), new Date(now - days * 86400_000), new Date(now - days * 86400_000));
    return file!;
  };
  const used = await at('used', 9);
  const fresh = await at('fresh', 0.5);
  const backup = await at('backup', 9);
  const old = await at('old', 9);
  fs.writeFileSync(path.join(kept, 'mine.txt'), 'x');
  fs.utimesSync(path.join(kept, 'mine.txt'), 1, 1);
  fs.writeFileSync(path.join(dir, 'data', 'index.json.bak'), JSON.stringify({ x: backup }));
  const broken = path.join(dir, 'data', `index.json.corrupt-${now - 1000}`);
  fs.writeFileSync(broken, '');
  assert.equal(await sweep(new Set(), now), 0, 'settings were broken lately');
  fs.rmSync(broken);
  assert.equal(await sweep(new Set([used]), now), 1);
  assert.deepEqual(list().sort(), [used, fresh, backup, 'mine.txt'].sort());
  assert.ok(!list().includes(old));
  // Picked again just before the app closed: it counts as new.
  await at('again', 9);
  await keepBytes(PNG('again'), 'image');
  assert.equal(await sweep(new Set([used]), now), 0);
});

const full = (a: string, b: string, c: string): Profile =>
  cleanProfile({
    name: 'Night / shift',
    look: { theme: 'tide', bg: { kind: 'image', file: a } },
    css: { text: 'body { color: red }', on: true },
    homes: {
      list: [{
        kind: 'canvas',
        bg: { kind: 'video', file: b },
        widgets: [
          { type: 'image', opts: { file: c } },
          { type: 'note', opts: { text: 'my bank is', tint: '#112233' } },
          { type: 'todo', opts: { items: ['call the doctor'] } },
          { type: 'links', opts: { items: ['https://private.example'] } },
          { type: 'threads', opts: { which: 'project', project: 'abc-123', count: 4 } },
          { type: 'text', opts: { text: 'Good evening' } },
        ],
      }],
    },
  });
const N = (c: string, ext = 'png'): string => `${c.repeat(32)}.${ext}`;

test('what a person wrote for themselves stays out of the file, and their own profile keeps it', () => {
  const p = full(N('a'), N('b', 'mp4'), N('c'));
  const before = structuredClone(p);
  const r = forFile(p);
  assert.ok(r.left);
  assert.doesNotMatch(JSON.stringify(r.profile), /bank|doctor|private|abc-123/);
  assert.match(JSON.stringify(r.profile), /Good evening/);
  const threads = r.profile.homes.list[0].widgets.find((w) => w.type === 'threads')!;
  assert.deepEqual(threads.opts, { which: 'recent', project: '', count: 4 });
  assert.deepEqual(p, before);
  assert.equal(forFile(cleanProfile({})).left, false);
  // A picture left behind by a switch to a colour does not go along unseen.
  assert.equal(filesUsed([forFile(cleanProfile({ look: { bg: { kind: 'color', file: N('a') } } })).profile]).size, 0);
  assert.equal(fileName(p), 'Night shift.kip-profile');
  assert.equal(fileName({ ...p, name: '???' }), 'Profile.kip-profile');
});

test('pictures go in first, and what does not fit is told', () => {
  const r = packing([{ name: N('a', 'mp4'), size: INSIDE_MAX - 5 }, { name: N('b'), size: 10 }, { name: N('c', 'webm'), size: 20 }]);
  assert.deepEqual(r, { take: [N('b'), N('c', 'webm')], out: [N('a', 'mp4')] });
});

test('out as a file and in again: same look, no CSS running, files under names of their own', async () => {
  const a = await keepBytes(PNG('a'), 'image');
  const b = await keepBytes(MP4, 'any');
  const c = await keepBytes(PNG('c'), 'image');
  const p = full(a.file!, b.file!, c.file!);
  const out = await write(p, '1.2.3');
  assert.match(out.note!, /notes, to-dos, links/);
  // Somebody else's file: the names in it say nothing about what is in them.
  const body = out.body.replaceAll(a.file!, N('d')).replaceAll(b.file!, N('e', 'png')).replaceAll(c.file!, N('f'));
  fs.rmSync(kept, { recursive: true });
  const got = await read(put('p.kip-profile', Buffer.from(body)));
  assert.ok(typeof got !== 'string', String(got));
  assert.equal(got.note, undefined);
  assert.equal(got.profile.look.bg!.file, a.file);
  assert.deepEqual([got.profile.homes.list[0].bg!.kind, got.profile.homes.list[0].bg!.file], ['video', b.file]);
  assert.equal(got.profile.homes.list[0].widgets[0].opts.file, c.file);
  assert.deepEqual(got.profile.css, { text: 'body { color: red }', on: false });
  assert.deepEqual(list().sort(), [a.file, b.file, c.file].sort());
  const s = profileOp({}, { op: 'add', name: got.profile.name, from: got.profile });
  assert.ok(typeof s !== 'string');
  assert.equal(s.css!.on, false);
  assert.equal(s.look!.bg!.file, a.file);
});

test('files that are missing or not what they say leave nothing behind', async () => {
  const p = full(N('a'), N('b', 'mp4'), '../../index.json');
  const got = await read(put('p.json', Buffer.from(JSON.stringify({ kipProfile: 1, profile: p, files: { [N('a')]: Buffer.from('<svg/>').toString('base64'), [N('b', 'mp4')]: 7, '../../index.json': PNG().toString('base64') } }))));
  assert.ok(typeof got !== 'string');
  assert.equal(got.note, '2 pictures and 1 video did not come with this profile.');
  assert.equal(got.profile.look.bg!.kind, 'plain');
  assert.equal(got.profile.homes.list[0].bg!.kind, 'plain');
  assert.equal(got.profile.homes.list[0].widgets[0].opts.file, '');
  assert.deepEqual(list(), []);
  assert.equal(filesUsed([got.profile]).size, 0);
  // A video is no picture for a picture widget.
  assert.equal(renamed(p, new Map([['../../index.json', N('e', 'mp4')]])).homes.list[0].widgets[0].opts.file, '');
});

test('what is no profile file is told in a sentence', async () => {
  for (const t of ['', '{', 'null', '[]', '{"kipProfile":1}', '{"look":{}}', '{"kipProfile":2,"profile":{}}']) assert.equal(typeof parse(t), 'string', t);
  assert.match(parse('{"kipProfile":2,"profile":{}}') as string, /newer/);
  assert.equal(typeof await read(path.join(dir, 'no.kip-profile')), 'string');
});

test('only whole operations get through from the window', () => {
  for (const o of [null, 'use', {}, { op: 'use' }, { op: 'use', id: 5 }, { op: 'name', id: 'a' }, { op: 'move', id: 'a', to: '1' }, { op: 'move', id: 'a', to: NaN }, { op: 'add' }, { op: 'wipe' }]) assert.equal(cleanOp(o), null, JSON.stringify(o));
  assert.deepEqual(cleanOp({ op: 'name', id: 'a', name: 'b', badge: [1, 2], more: 1 }), { op: 'name', id: 'a', name: 'b' });
  assert.deepEqual(cleanOp({ op: 'reset', id: 'a' }), { op: 'reset' });
});

test('putting the bar back as it was clears it in the profile too', () => {
  let s: ProfileState = { railPins: ['board'], ...(profileOp({ railPins: ['board'] }, { op: 'copy', id: 'main' }) as ProfileState) };
  assert.deepEqual(s.railPins, ['board']);
  s = { ...s, ...keepLive(s, { railPins: undefined }) };
  assert.equal(s.railPins, undefined);
  assert.equal(s.profiles!.find((p) => p.id === s.profileId)!.railPins, undefined);
});
