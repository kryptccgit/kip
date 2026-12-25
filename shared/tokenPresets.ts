import type { RoutingSettings, Settings } from './types';

// Token presets: one click sets the knobs in Settings, Token use (and the
// subagent cap in Auto model) together. Each knob stays its own setting, so a
// preset is only a starting point; changing any of them afterwards shows
// "Custom". A preset holds every knob it owns, so matching is exact.

export type TokenPresetId = 'full' | 'balanced' | 'lean' | 'saver';

type Knobs = Pick<Settings, 'leanTools' | 'bashOnly' | 'threadSkills' | 'compactAt' | 'prWatchWakes' | 'ownMcp' | 'browser' | 'readOutline' | 'pageRead' | 'webHelper' | 'checksHelper' | 'lookTool' | 'freshOffer' | 'cacheFit'>;

export interface TokenPreset {
  id: TokenPresetId;
  label: string;
  /** What it is for, in a line. */
  note: string;
  /** What it gives up, when it gives something up. */
  cost?: string;
  settings: Knobs;
  subagentTier: RoutingSettings['subagentTier'];
}

export const TOKEN_PRESETS: TokenPreset[] = [
  {
    id: 'full',
    label: 'Everything on',
    note: "All of the built-in tools, both shells, every skill, your own MCP servers everywhere, long files and web pages read whole. The most each request can carry.",
    settings: { leanTools: false, bashOnly: false, threadSkills: 'all', compactAt: 0, prWatchWakes: 0, ownMcp: { kip: true, automations: true }, browser: true, readOutline: 0, pageRead: 'full', webHelper: false, checksHelper: false, lookTool: false, freshOffer: false, cacheFit: false },
    subagentTier: 'same',
  },
  {
    id: 'balanced',
    label: 'Balanced',
    note: 'The default. Drops the tools that do nothing in this app and the second shell, lists a page\'s links on screen first, gives an outline in place of a file of 1,500 lines or more read whole, and offers a new thread when one grows long.',
    settings: { leanTools: true, bashOnly: true, threadSkills: 'all', compactAt: 0, prWatchWakes: 4, ownMcp: { kip: false, automations: false }, browser: true, readOutline: 1500, pageRead: 'lean', webHelper: false, checksHelper: false, lookTool: false, freshOffer: true, cacheFit: false },
    subagentTier: 'same',
  },
  {
    id: 'lean',
    label: 'Lean',
    note: 'Balanced, plus long conversations compact at 400k tokens, subagents run on the everyday model at most, files are outlined from 1,000 lines, web pages and test runs go to helpers on the quick model, and the cache length follows how you pause.',
    cost: 'Early turns of a very long conversation are kept as a summary sooner; subagents may be less thorough; a long file takes a second read for the part that matters. The test-run helper and cache fit are Labs: not yet proven at real work.',
    settings: { leanTools: true, bashOnly: true, threadSkills: 'all', compactAt: 400_000, prWatchWakes: 4, ownMcp: { kip: false, automations: false }, browser: true, readOutline: 1000, pageRead: 'lean', webHelper: true, checksHelper: true, lookTool: false, freshOffer: true, cacheFit: true },
    subagentTier: 'normal',
  },
  {
    id: 'saver',
    label: 'Saver',
    note: 'The least each request can carry: no skills, no Chrome tools, no Desktop control, compaction at 200k, subagents on the small model, files outlined from 600 lines, the shortest page reads, helpers for web pages and test runs, a cache length that follows your pauses, PR Watch holds after two wake-ups.',
    cost: 'Skills, browser control and Desktop control are off for every thread (Desktop control can be turned back on), and long conversations lose detail earliest. The test-run helper and cache fit are Labs: not yet proven at real work.',
    settings: { leanTools: true, bashOnly: true, threadSkills: [], compactAt: 200_000, prWatchWakes: 2, ownMcp: { kip: false, automations: false }, browser: false, readOutline: 600, pageRead: 'tight', webHelper: true, checksHelper: true, lookTool: false, freshOffer: true, cacheFit: true },
    subagentTier: 'small',
  },
];

/**
 * What each preset leaves in every request before the conversation (tools, system prompt, skills), measured on a
 * thread on Claude itself against the mock (the MANYTOOLS task). Change only from a new measurement, never by estimate.
 */
export const PRESET_TOKENS: Record<TokenPresetId, number> = { full: 28_000, balanced: 21_000, lean: 21_000, saver: 13_000 };

/**
 * What Desktop control adds on top of that, on every preset but Saver: 16 tools and their instructions, 10,065 characters
 * more in the same first request with it on (2026-12-23, against the mock), at the 3.2 characters a token used above.
 */
export const DESKTOP_TOKENS = 3_000;
/** The start of each request on a preset. `desk`: the person has Desktop control on (shared/desk.ts deskChosen). */
export const presetStart = (id: TokenPresetId, desk: boolean): number => PRESET_TOKENS[id] + (desk && id !== 'saver' ? DESKTOP_TOKENS : 0);

/** How much smaller that part of each request is than with everything on, in whole percent. Not what a task costs: see PRESET_REAL. */
export const presetSaving = (id: TokenPresetId, desk = false): number => Math.round((1 - presetStart(id, desk) / presetStart('full', desk)) * 100);

/**
 * What a whole task cost against plain Claude Code (same Claude Code build, same model, no MCP servers), in whole
 * percent less, with Trim on. Measured on 2026-12-18 on a Claude plan with Opus 5.5: three small coding tasks (fix a
 * bug, add a flag with tests, find why a suite fails), three runs each, every run checked afterwards. The first
 * request shrinks by much more (presetSaving), but a task re-reads its whole conversation on every step, so most of
 * the cost is the conversation, not that start. Null: not run. Change only from a new run of that benchmark.
 */
export const PRESET_REAL: Record<TokenPresetId, number | null> = { full: null, balanced: 6, lean: null, saver: 35 };
/**
 * Auto model on Balanced against plain Claude Code on Opus 5.5, cost per passed task, on the 24 tasks under bench/
 * (2026-12-18, one run each): 52% less, with 23 of 24 passed against Opus's 24. Every message went to Sonnet 5.5 at
 * high effort (cheap first: nothing goes up on its wording). With Saver's knobs as well: 60% less, 24 of 24. Plain
 * Claude Code on Sonnet at its default effort: 61% less, 23 of 24. Before cheap first the same arm was 40% (two tasks
 * went to Opus); the 62% this once said was Sonnet at medium effort on three small tasks.
 * Change it only from a new `node bench/run.mjs` pass.
 */
export const AUTO_REAL = 52;


/** The three knobs added on 2026-12-18 (outline first, lean page reads, the web helper), for the one-time move of older installs. */
export const CONTEXT_KNOBS = ['readOutline', 'pageRead', 'webHelper'] as const;
/** The four added on 2026-12-19 with the Spend less plugins (checks helper, batch reads, fresh thread offer, cache fit), for the same move. */
export const SAVE_KNOBS = ['checksHelper', 'lookTool', 'freshOffer', 'cacheFit'] as const;

/** Fresh thread offer: the size of a thread (tokens in its window) from which the line shows, and how much more before it shows again after being closed. */
export const FRESH_AT = 200_000;
export const FRESH_AGAIN = 100_000;

const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);

/** The preset the settings match exactly, or null: the person tuned something by hand. */
export function tokenPresetOf(s: Settings): TokenPresetId | null {
  for (const p of TOKEN_PRESETS) {
    const k = p.settings;
    const hit =
      (s.leanTools !== false) === k.leanTools &&
      (s.bashOnly !== false) === k.bashOnly &&
      same(s.threadSkills ?? 'all', k.threadSkills) &&
      (s.compactAt ?? 0) === k.compactAt &&
      (s.prWatchWakes ?? 4) === k.prWatchWakes &&
      same(s.ownMcp ?? { kip: false, automations: false }, k.ownMcp) &&
      (s.browser !== false) === k.browser &&
      (s.readOutline ?? 1500) === k.readOutline &&
      (s.pageRead ?? 'lean') === k.pageRead &&
      !!s.webHelper === k.webHelper &&
      !!s.checksHelper === k.checksHelper &&
      !!s.lookTool === k.lookTool &&
      (s.freshOffer !== false) === k.freshOffer &&
      !!s.cacheFit === k.cacheFit &&
      (s.routing.subagentTier ?? 'same') === p.subagentTier;
    if (hit) return p.id;
  }
  return null;
}

/** The settings patch that applies a preset. Everything else in routing is kept. */
export function tokenPresetPatch(id: TokenPresetId, s: Settings): Partial<Settings> {
  const p = TOKEN_PRESETS.find((x) => x.id === id)!;
  return { ...p.settings, ...(id === 'saver' && s.desktopSaver ? { desktopSaver: false } : {}), routing: { ...s.routing, subagentTier: p.subagentTier } };
}
