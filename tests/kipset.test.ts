import assert from 'node:assert/strict';
import test from 'node:test';
import { KIP_SETTINGS, loosens, presetPatch, saySettings, settingsBack, settingsPatch } from '../shared/kipset';
import type { Settings } from '../shared/types';
import * as kiplook from '../electron/kiplook';
import * as kipset from '../electron/kipset';

const S = { routing: { enabled: true, newThreads: false }, defaultProvider: 'claude', defaultModel: 'm', dock: false, loopGuard: true } as unknown as Settings;
const ask = (a: Record<string, unknown>, s = S) => settingsPatch(s, a);

test('by its key or by its name on the page, and only real changes', () => {
  assert.deepEqual(ask({ dock: true, 'Dock side': 'left', notifications: true }), { patch: { dock: true, dockSide: 'left' }, said: ['Show the dock: on', 'Dock side: left'], asks: [] });
});
test('values it does not take are refused with the ones it does', () => {
  for (const a of [{ dock: 'yes' }, { dockSide: 'top' }, { goalTurns: 99 }, { idleClose: 7 }, { voiceLanguage: 'x"y' }]) assert.equal(typeof ask(a), 'string', JSON.stringify(a));
  assert.match(String(ask({ idleClose: 7 })), /2, 5, 15/);
});
test('guards tighten at once and loosen only on a yes', () => {
  for (const key of ['hideSecrets', 'wipeGuard', 'loopGuard', 'breaker', 'unattendedLimits', 'confirmMemories']) assert.equal((ask({ [key]: false }) as { asks: string[] }).asks.length, 1, key);
  // The loose side is a question to the person, never a change by itself.
  assert.equal((ask({ screenShare: false }, { ...S, screenShare: true }) as { asks: string[] }).asks.length, 1);
  assert.equal((ask({ kipAsk: false }, { ...S, kipAsk: true }) as { asks: string[] }).asks.length, 1);
  assert.deepEqual((ask({ screenShare: true }) as { asks: string[] }).asks, []);
  assert.deepEqual((ask({ screenShare: true }) as { patch: object }).patch, { screenShare: true });
});
test('what decides who gets in or what may run is not there at all', () => {
  const never = ['rules', 'hooks', 'sandbox', 'kipMaxMode', 'spendCap', 'runLimits', 'phone', 'telegram', 'discordBot', 'link', 'linkReach', 'hookPort', 'cli', 'desktopTools', 'desktopAsk', 'previewTools', 'previewShare', 'dbTools', 'dockerTools', 'kryptPay', 'kryptPayChanges', 'marketo', 'marketoUse', 'ownMcp', 'ownMcpThreads', 'claudePath', 'homeDir', 'imageGenUrl', 'shareWords', 'templates', 'keys', 'prWatchWakes', 'kipWake', 'failover', 'profiles', 'css', 'look', 'providers'];
  for (const k of never) {
    assert.ok(!KIP_SETTINGS.some((d) => d.key === k), k);
    assert.equal(typeof ask({ [k]: true }), 'string');
  }
  assert.deepEqual((ask({ defaultMode: 'bypassPermissions' }) as { asks: string[] }).asks, ['Permissions of new threads: Full access']);
});
test('a preset does not hand out tools the person has off', () => {
  assert.equal(presetPatch(S, 'full').asks.length, 1);
  assert.equal(presetPatch({ ...S, browser: false }, 'balanced').asks.length, 1);
  assert.equal(presetPatch({ ...S, browser: true }, 'saver').patch.compactAt, 200_000);
});
test('undo keeps what changed since, and Kip cannot use it to loosen a guard', () => {
  assert.deepEqual(settingsBack({ ...S, dock: true, dockSide: 'right' }, { dock: false, dockSide: undefined }, { dock: true, dockSide: 'left' }), { dock: false });
  assert.equal(loosens({ screenShare: undefined }), 'Streamer mode');
  assert.equal(loosens({ dock: false }), null);
  let s = S;
  const said: number[] = [];
  kiplook.init({ settings: () => ({}), save: () => undefined, said: (_t, id) => void said.push(id), fence: (t) => t, tryOut: async () => ({ errors: [] }) });
  kipset.init({ settings: () => s, save: (p) => void (s = { ...s, ...p }), pick: () => 'none' });
  type Made = { name: string; run: (a: object) => Promise<{ content: Array<{ text: string }>; isError?: boolean }> };
  let yes = false;
  const asked: string[] = [];
  const list = kipset.tools(((name: string, _d: string, _s: object, run: Made['run']) => ({ name, run })) as never, async (_i, why) => (asked.push(why), yes)) as unknown as Made[];
  return list[1].run({ settings: { screenShare: true } }).then(async (r) => {
    assert.ok(!r.isError && s.screenShare);
    assert.equal(kiplook.undo(undefined, true).ok, false);
    assert.equal(s.screenShare, true);
    assert.ok(kiplook.undo(said[0]).ok);
    assert.ok(!s.screenShare);
    assert.ok((await list[1].run({ default_agent: 'x' })).isError);
    assert.equal(asked.length, 0, 'the strict side never asked');
    assert.ok((await list[1].run({ settings: { defaultMode: 'bypassPermissions' } })).isError && s.defaultMode !== 'bypassPermissions', 'a no changes nothing');
    yes = true;
    await list[1].run({ settings: { defaultMode: 'bypassPermissions' }, desktop_control: true });
    assert.equal(s.defaultMode, 'bypassPermissions');
    assert.equal(s.desktopTools, 'act');
    assert.match(asked[1], /Full access/);
  });
});
test('every setting is listed with what it takes', () => {
  const t = saySettings(S);
  for (const d of KIP_SETTINGS) assert.ok(t.includes(`${d.key} (`));
});
