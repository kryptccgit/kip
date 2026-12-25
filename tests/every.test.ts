import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { forFile } from '../electron/myprofiles';
import { applyLook } from '../shared/kiplook';
import { CODE_FONTS, cleanLook, DEFAULT_LOOK, LOOK_FONTS, PLAIN } from '../shared/look';
import { cleanProfile, filesUsed } from '../shared/profile';
import { lookVars } from '../src/lib/look';

const file = (c: string): string => `${c.repeat(32)}.png`;
const pic = (c: string) => ({ ...PLAIN, kind: 'image' as const, file: file(c) });

test('threads and the sidebar have backdrops of their own, and their pictures count as used', () => {
  const p = cleanProfile({ look: { bg: pic('a'), threadBg: pic('b'), barBg: pic('c') } });
  assert.deepEqual([...filesUsed([p])], [file('a'), file('b'), file('c')]);
  const l = cleanLook({ threadBg: { kind: 'image', file: '../../x.png' }, barBg: 'no' });
  assert.deepEqual([l.threadBg!.kind, l.barBg], ['plain', undefined]);
  assert.equal(cleanLook({}).threadBg, undefined);
});
test('a file for others leaves out a picture that is not used, there too', () => {
  const p = cleanProfile({ look: { threadBg: { kind: 'color', file: file('a') }, barBg: { kind: 'color', file: file('b') } } });
  assert.equal(filesUsed([forFile(p).profile]).size, 0);
});
test('only known values for fonts, bubbles and motion', () => {
  const l = cleanLook({ appFont: 'x', readFont: 'own', codeFont: 'x', bubble: 'x', replies: 'x', enter: 'x', hover: 'x', pace: 99, readSize: 9, flow: 'yes' });
  assert.deepEqual([l.appFont, l.readFont, l.codeFont, l.bubble, l.replies, l.enter, l.hover, l.pace, l.readSize, l.flow], ['chakra', 'chakra', 'jetbrains', 'glass', 'plain', 'none', 'none', 2.5, 1.5, undefined]);
});
test('every font named first is one the app brings, or the computer’s own', () => {
  const css = fs.readFileSync('public/fonts/fonts.css', 'utf8');
  const has = new Set([...css.matchAll(/font-family: '([^']+)'/g)].map((m) => m[1]));
  for (const m of css.matchAll(/url\('([^']+)'\)/g)) assert.ok(fs.existsSync(`public/fonts/${m[1]}`), m[1]);
  const first = (s: string): string => s.split(',')[0].replace(/'/g, '');
  for (const f of LOOK_FONTS) if (!['system', 'serif', 'rounded', 'own'].includes(f)) assert.ok(has.has(first(lookVars({ ...DEFAULT_LOOK, appFont: f }).vars['--k-font-app'])), f);
  assert.match(lookVars({ ...DEFAULT_LOOK, appFont: 'rounded' }).vars['--k-font-app'], /Nunito/);
  for (const f of CODE_FONTS) if (f !== 'system') assert.ok(has.has(first(lookVars({ ...DEFAULT_LOOK, codeFont: f }).vars['--k-font-mono'])), f);
});
test('Kip sets a backdrop for threads and takes it off again', () => {
  const p = cleanProfile({});
  const a = applyLook(p, { look: { threadBg: { live: 'stars' }, enter: 'rise', bubble: 'accent' } });
  assert.ok(typeof a !== 'string');
  assert.deepEqual([a.profile.look.threadBg!.kind, a.profile.look.bg, a.profile.look.enter, a.notes], ['live', undefined, 'rise', []]);
  const b = applyLook(a.profile, { look: { threadBg: null } });
  assert.ok(typeof b !== 'string' && b.profile.look.threadBg === undefined);
});
