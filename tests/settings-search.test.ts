// The settings search answers from a list of words made when the app is built (scripts/settings-labels.ts). It used to
// carry the settings pages' whole source and read the words out of that: the same questions must get the same answers.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { searchSettings } from '../src/lib/settingsIndex';
import { searchCustomize, tabWith } from '../src/components/settings/customize/find';
import { pages, customize } from './stubs/settings-labels';

const dir = path.join(process.env.KRYPT_TEST_ROOT!, 'src', 'components');
const source = (name: string, at: string): string => fs.readFileSync(path.join(dir, at, `${name}.tsx`), 'utf8');

test('every label of every page is in the list, in the order of the source', () => {
  let n = 0;
  for (const [file, got] of Object.entries(pages)) {
    const text = source(file, file === 'SettingsModal' ? '' : 'settings');
    const want: unknown[] = [];
    for (const m of text.matchAll(/<Row\s+label="([^"]+)"(?:\s+hint="([^"]*)")?/g)) want.push([m[1], m[2] ?? '']);
    for (const m of text.matchAll(/<Heading(?:\s+note="([^"]*)")?\s*>\s*([^<{]+?)\s*<\/Heading>/g)) want.push([m[2], m[1] ?? '']);
    assert.deepEqual(got, want, file);
    n += got.length;
  }
  for (const [file, got] of Object.entries(customize)) {
    const text = source(file, 'settings/customize');
    const want: unknown[] = [];
    for (const m of text.matchAll(/<(?:Row|Slide)\s+label="([^"]+)"(?:\s+hint="([^"]*)")?/g)) want.push([m[1], m[2] ?? '']);
    for (const m of text.matchAll(/<Heading(?:\s+note="([^"]*)")?\s*>\s*([^<{]+?)\s*<\/Heading>/g)) want.push([m[2], m[1] ?? '']);
    assert.deepEqual(got, want, file);
    n += got.length;
  }
  assert.ok(n > 150, `only ${n} labels found`);
  // The order decides which of two equal results stands first.
  assert.deepEqual(Object.keys(pages).slice(0, 2), ['SettingsModal', 'AgentsTab']);
});

test('a search finds rows, headings, hints, add-ons and the tabs of Customize', () => {
  const words = (q: string): string[] => searchSettings(q).map((h) => `${h.tab}: ${h.label}`);
  assert.ok(words(pages.RulesTab[0][0]).includes(`rules: ${pages.RulesTab[0][0]}`));
  assert.ok(searchSettings('phone').some((h) => h.tab === 'phone'));
  assert.ok(searchSettings('github').some((h) => h.tab === 'plugins'));
  assert.deepEqual(words('no such setting anywhere'), []);
  assert.deepEqual(searchSettings('  '), []);
  assert.ok(searchCustomize('css').some((h) => h.label === 'Your CSS' || /css/i.test(h.label)));
  const [label] = customize.ColoursTab[0];
  assert.equal(tabWith(label, 'text'), 'colours');
});
