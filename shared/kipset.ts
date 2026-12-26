// Which settings Kip may change when he is asked to (electron/kipset.ts has the tools). A list of what is allowed, so a
// setting added to the app stays the person's until it gets a line here. What guards the person (streamer mode, asking
// first, hidden secrets, permissions) he makes stricter at once, and looser only after a yes on a card (`asks`): a page or a
// file he reads could ask him for that. Keys, sign-ins, addresses, programs, spending caps and what lets others reach this
// computer are not here.

import { CENTER_KEYS } from './center';
import { TOKEN_PRESETS, tokenPresetPatch, type TokenPresetId } from './tokenPresets';
import { MODES, type Settings } from './types';

type Value = string | number | boolean;
export interface KipSetting {
  key: keyof Settings;
  /** As the page calls it. */
  name: string;
  page: string;
  /** What it is while the settings hold nothing. */
  unset: Value;
  /** `any`: only the numbers its menu offers, or the menu would show nothing. */
  of: 'switch' | readonly string[] | [low: number, high: number] | { any: readonly number[] } | RegExp;
  /** The values he may set, when not all: the strict side of a guard. */
  only?: readonly Value[];
  note?: string;
}
const row = (page: string) => (key: keyof Settings, name: string, unset: Value, of: KipSetting['of'] = 'switch', note?: string): KipSetting => ({ key, name, page, unset, of, ...(note ? { note } : {}) });
/** `only`: the strict side of a guard, set at once. The other side shows the person a card first. */
const strict = (page: string, key: keyof Settings, name: string, unset: Value, only: Value, of: KipSetting['of'] = 'switch'): KipSetting => ({ key, name, page, unset, of, only: [only] });
const [general, tokens, overlays, kip] = ['General', 'Token use', 'Overlays', 'Kip'].map(row);

export const KIP_SETTINGS: KipSetting[] = [
  general('experience', 'Simple or Advanced', 'advanced', ['simple', 'advanced']),
  general('notifications', 'Notifications', true),
  general('keepInTray', 'Keep running in the tray when closed', true),
  general('openAtLogin', 'Start with the computer', true),
  general('autoUpdate', 'Look for updates by itself', true),
  general('flatVisuals', 'Flat visuals', false, 'switch', 'no blur and nothing moving: for a slow computer'),
  general('defaultEffort', 'Effort', 'high', ['low', 'medium', 'high', 'xhigh', 'max']),
  general('followUp', 'Messages while it works', 'queue', ['queue', 'steer']),
  general('aiTitles', 'Name threads with the text model', true),
  general('autoSettleDays', 'Archive idle threads', 7, { any: [0, 3, 7, 14, 30] }, 'days, 0 never'),
  general('boardDays', 'Days the board looks back', 3, { any: [1, 3, 7, 30] }),
  general('goalTurns', 'Turns a goal may take', 5, [1, 20]),
  general('resumeAtReset', 'Carry on when a limit resets', false),
  general('pickUpCutOff', 'Carry on after the app closes mid-turn', false),
  general('usageUnit', 'Usage shown in', 'cost', ['cost', 'tokens']),
  general('planPrice', 'What the Claude plan costs a month', 0, [0, 10_000], 'dollars, 0 pays per token'),
  general('costGuess', 'Guess the cost before sending', true),
  general('showDid', 'Say what the app did', true),
  general('suggestNext', 'Suggest the next message', false),
  general('kryptCodeTip', 'Krypt Code tip', true),
  general('kryptFits', 'Krypt suggestions', true),
  general('readAloud', 'Read aloud button', true),
  general('readRate', 'Reading speed', 1, { any: [0.8, 1, 1.25, 1.5, 2] }),
  general('voiceEnd', 'When you stop talking', 'box', ['box', 'send', 'press'], 'the words go in the box, are sent, or it listens until the button is pressed'),
  general('voiceLanguage', 'Language you speak', '', /^([a-z]{2,3})?$/, 'ISO code like en or es, empty to detect it'),
  overlays('island', 'Show the island', false),
  overlays('islandAutoHide', 'Hide the island until needed', false),
  overlays('dock', 'Show the dock', false),
  overlays('dockSide', 'Dock side', 'right', ['left', 'right']),
  overlays('dockAutoHide', 'Hide the dock until needed', false),
  overlays('float', 'Show floating Kip', false),
  overlays('floatSize', 'Floating Kip size', 'medium', ['small', 'medium', 'large']),
  overlays('center', 'Command center', true),
  overlays('centerKey', 'Command center shortcut', CENTER_KEYS[0], CENTER_KEYS),
  tokens('compactAt', 'Compact at', 0, { any: [0, 400_000, 200_000, 150_000, 100_000] }, 'tokens, 0 leaves it to the agent'),
  tokens('leanTools', 'Leave out unused tools', true),
  tokens('readOutline', 'Outline long files first', 1500, [0, 20_000], 'lines, 0 off'),
  tokens('pageRead', 'Web page reads', 'lean', ['full', 'lean', 'tight']),
  tokens('webHelper', 'Browse in a helper', false),
  tokens('checksHelper', 'Checks in a helper', false),
  tokens('lookTool', 'Batch reads', false),
  tokens('freshOffer', 'Fresh thread offer', true),
  tokens('cacheFit', 'Cache fit', false),
  tokens('cacheTtl', 'Keep a conversation warm for', 'auto', ['auto', '5m', '1h']),
  tokens('smallCode', 'Smallest change', false),
  tokens('trim', 'Trim long tool output', false),
  tokens('idleClose', 'Close an idle agent after', 15, { any: [2, 5, 15, 30, 60] }, 'minutes'),
  kip('brain', 'Kip Brain', true),
  kip('learn', 'Learn from finished work', true),
  kip('kipReports', 'Threads report to Kip', true),
  strict('Streamer mode', 'screenShare', 'Streamer mode', false, true),
  strict('Streamer mode', 'shareMoney', 'Leave dollar figures readable in streamer mode', false, false),
  strict('General', 'discordPresence', 'Show what you work on in Discord', true, false),
  strict('Kip', 'kipAsk', 'Kip asks before he acts', false, true),
  strict('Kip', 'confirmMemories', 'Ask before keeping a fact', true, true),
  strict('Kip', 'brainAsk', 'Ask before a Brain note goes in', false, true),
  strict('Rules', 'hideSecrets', 'Hide secrets from the model', true, true),
  strict('Rules', 'wipeGuard', 'Guard deletes on empty variables', true, true),
  strict('Rules', 'fileGuard', 'Guard files two AIs work on', true, true),
  strict('Rules', 'loopGuard', 'Loop guard', true, true),
  strict('Auto model', 'breaker', 'Hold unattended work when a model is out', true, true),
  strict('General', 'unattendedLimits', 'Limit threads nobody typed into', true, true),
  { ...strict('General', 'defaultMode', 'Permissions of new threads', 'default', 'default', ['plan', 'default', 'acceptEdits', 'auto', 'bypassPermissions']), only: ['default', 'plan'] },
  strict('Token use', 'browser', 'Browser control', true, false),
];

export const valueOf = (s: Settings, d: KipSetting): Value => (s[d.key] as Value | undefined) ?? d.unset;
const range = (d: KipSetting): string => (d.of === 'switch' ? 'true, false' : d.of instanceof RegExp ? 'text' : 'any' in d.of ? d.of.any.join(', ') : typeof d.of[0] === 'number' ? `${d.of[0]} to ${d.of[1]}` : d.of.join(', '));
/** Every setting he may change, what it is now and what it takes. */
export function saySettings(s: Settings): string {
  const pages = [...new Set(KIP_SETTINGS.map((d) => d.page))];
  return pages
    .map((page) => `${page}\n${KIP_SETTINGS.filter((d) => d.page === page).map((d) => `  ${d.key} (${d.name}): ${JSON.stringify(valueOf(s, d))}. Takes ${range(d)}${d.only ? `, and asks the user first unless it is ${d.only.join(' or ')}` : ''}${d.note ? `; ${d.note}` : ''}`).join('\n')}`)
    .join('\n');
}

function check(d: KipSetting, v: unknown): Value | null {
  if (d.of === 'switch') return typeof v === 'boolean' ? v : null;
  if (d.of instanceof RegExp) return typeof v === 'string' && d.of.test(v) ? v : null;
  if ('any' in d.of) return typeof v === 'number' && d.of.any.includes(v) ? v : null;
  if (typeof d.of[0] === 'number') {
    const [low, high] = d.of as [number, number];
    if (typeof v !== 'number' || !Number.isFinite(v) || v < low || v > high) return null;
    return Math.round(v);
  }
  return typeof v === 'string' && (d.of as readonly string[]).includes(v) ? v : null;
}
const word = (v: Value): string => (v === true ? 'on' : v === false ? 'off' : v === '' ? 'automatic' : (MODES.find((m) => m.id === v)?.label ?? String(v)));

/** The settings as asked: what to save, and each change in words. A sentence: nothing is saved, and why. */
export function settingsPatch(s: Settings, ask: Record<string, unknown>): { patch: Partial<Settings>; said: string[]; asks: string[] } | string {
  const patch: Partial<Settings> = {};
  /** What loosens a guard: the person is asked first. */
  const asks: string[] = [];
  const said: string[] = [];
  for (const [key, v] of Object.entries(ask)) {
    const d = KIP_SETTINGS.find((x) => x.key === key) ?? KIP_SETTINGS.find((x) => x.name.toLowerCase() === key.trim().toLowerCase());
    if (!d) return `"${key}" is not a setting you can change. read_settings lists the ones you can; keys, sign-ins, spending limits and anything that lets others in are the user's own, in Settings.`;
    const to = check(d, v);
    if (to === null) return `${d.key} takes ${range(d)}${d.note ? ` (${d.note})` : ''}, not ${JSON.stringify(v)}.`;
    if (to === valueOf(s, d)) continue;
    if (d.only && !d.only.includes(to)) asks.push(`${d.name}: ${word(to)}`);
    (patch as Record<string, unknown>)[d.key] = to;
    said.push(`${d.name}: ${word(to)}`);
  }
  return { patch, said, asks };
}

/** A Token use preset. One that hands agents tools the person has off, or lifts a limit on work nobody asked for, asks first. */
export function presetPatch(s: Settings, id: TokenPresetId): { patch: Partial<Settings>; said: string[]; asks: string[] } {
  const p = TOKEN_PRESETS.find((x) => x.id === id)!;
  const k = p.settings;
  const own = s.ownMcp ?? { kip: false, automations: false };
  const wakes = (n: number): number => (n === 0 ? Infinity : n);
  const wider = (k.browser && s.browser === false) || (k.ownMcp.kip && !own.kip) || (k.ownMcp.automations && !own.automations) || wakes(k.prWatchWakes) > wakes(s.prWatchWakes ?? 4);
  return { patch: tokenPresetPatch(id, s), said: [`Token use: ${p.label}`], asks: wider ? [`Token use: ${p.label}, which also turns on tools or lifts a limit you set`] : [] };
}

/** What Kip asks to change, as fields for the approval card. */
export function settingFields(i: Record<string, unknown>): Record<string, unknown> {
  const { settings, ...rest } = i;
  const own = settings && typeof settings === 'object' ? Object.entries(settings) : [];
  return { ...rest, ...Object.fromEntries(own.map(([k, v]) => [KIP_SETTINGS.find((d) => d.key === k)?.name ?? k, word(v as Value)])) };
}

/** Undo: what is still as Kip left it goes back to what it was. */
export function settingsBack(now: Settings, before: Partial<Settings>, after: Partial<Settings>): Partial<Settings> {
  const out: Record<string, unknown> = {};
  for (const k of Object.keys(after) as Array<keyof Settings>) if (JSON.stringify(now[k]) === JSON.stringify(after[k])) out[k] = before[k];
  return out as Partial<Settings>;
}
/** Whether that undo would loosen something that guards the person: then only they do it. */
export const loosens = (patch: Partial<Settings>): string | null => KIP_SETTINGS.find((d) => d.only && d.key in patch && !d.only.includes((patch[d.key] as Value | undefined) ?? d.unset))?.name ?? null;
