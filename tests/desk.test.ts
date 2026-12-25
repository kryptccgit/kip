import assert from 'node:assert/strict';
import test from 'node:test';
import { deskPatch, deskReach, deskSaved } from '../shared/desk';
import { presetSaving, presetStart, tokenPresetOf, tokenPresetPatch } from '../shared/tokenPresets';
import { DEFAULT_SETTINGS, type Settings } from '../shared/types';

const S = (p: Partial<Settings> = {}): Settings => ({ ...DEFAULT_SETTINGS, ...p });
const on = (s: Settings, id: 'full' | 'balanced' | 'lean' | 'saver'): Settings => ({ ...s, ...tokenPresetPatch(id, s) });

test('never chosen: on for Windows, off where it was not tried', () => {
  assert.equal(deskReach(S(), 'win32'), 'act');
  assert.equal(deskReach(S(), 'darwin'), 'off');
  assert.equal(deskReach(S({ desktopTools: 'off' }), 'win32'), 'off', 'a choice stays');
  assert.equal(deskReach(S({ desktopTools: 'look' }), 'linux'), 'look');
});
test('Saver turns it off, the button turns it on there, and Saver stays Saver', () => {
  const s = on(S({ desktopTools: 'act' }), 'saver');
  assert.equal(deskReach(s, 'win32'), 'off');
  assert.ok(deskSaved(s, 'win32'));
  const back = { ...s, ...deskPatch(s, 'act') };
  assert.equal(deskReach(back, 'win32'), 'act');
  assert.equal(tokenPresetOf(back), 'saver');
  assert.equal(deskReach(on(back, 'saver'), 'win32'), 'off', 'picking Saver again');
  assert.equal(deskReach(on(s, 'balanced'), 'win32'), 'act', 'back on Balanced');
});
test('a thread with a preset of its own goes by that', () => {
  assert.equal(deskReach(S(), 'win32', 'saver'), 'off');
  assert.equal(deskReach(on(S(), 'saver'), 'win32', 'balanced'), 'act');
  assert.equal(deskReach({ ...S(), ...deskPatch(S(), 'act', 'saver') }, 'win32', 'saver'), 'act');
  assert.equal(deskPatch(S(), 'act').desktopSaver, undefined);
});
test('the figures shown count it where it is carried', () => {
  assert.equal(presetStart('balanced', true) - presetStart('balanced', false), 3000);
  assert.equal(presetStart('saver', true), presetStart('saver', false));
  assert.ok(presetSaving('saver', true) > presetSaving('saver'));
});
