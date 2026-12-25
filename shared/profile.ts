// Profiles: everything about how the person's Kip looks and is laid out, kept under a name and swapped in one press.
//
// The live values stay plain settings (`look`, `homes`, `shell`, `css`, `railPins`), so the window reads them the way it
// reads any setting. `profiles` holds every profile and `profileId` the one in use. Main is the only writer of those two:
// a save of a live value goes into the profile in use (`keepLive`), and everything else is an operation (`profileOp`).
// A profile can come from someone else's file, so everything passes `cleanProfile`: known choices, plain numbers in
// range, #rrggbb colours and short text. Custom CSS from a file arrives switched off.
//
// Nobody's app changes by itself: with nothing saved, every default below is the app as it always was.

import { cleanBackdrop, cleanLook, type Backdrop, type Look } from './look';

// ── Home screens ──

/** The home canvas: this many columns across whatever the width, rows of a fixed height. Widgets may overlap. */
export const COLS = 24;
export const ROW = 24;
export const MAX_ROWS = 160;
export const MAX_WIDGETS = 40;
export const MAX_HOMES = 12;
export const MAX_PROFILES = 30;

export type WidgetType =
  | 'title' | 'ask' | 'actions' | 'pickup' | 'kip' | 'clock' | 'calendar' | 'note' | 'todo' | 'timer' | 'image'
  | 'usage' | 'chart' | 'limits' | 'status' | 'automations' | 'projects' | 'threads' | 'links' | 'pages' | 'brain' | 'profiles' | 'text' | 'divider' | 'made';

export type WidgetOpt = string | number | boolean | string[];
export type WidgetCard = 'glass' | 'solid' | 'clear';
export interface Widget {
  id: string;
  type: WidgetType;
  /** Grid cells: x and w in columns, y and h in rows. */
  x: number;
  y: number;
  w: number;
  h: number;
  /** Stacking where two overlap. */
  z: number;
  /** What it is drawn on. */
  card: WidgetCard;
  /** The person's own heading for it. */
  title?: string;
  opts: Record<string, WidgetOpt>;
}

export interface WidgetDef {
  type: WidgetType;
  name: string;
  /** What it shows, for the picker. */
  note: string;
  group: 'Start' | 'Your work' | 'Usage' | 'Personal' | 'Decoration';
  w: number;
  h: number;
  minW: number;
  minH: number;
  card: WidgetCard;
  /** What its options start as. The widget's own settings panel edits these and nothing else. */
  opts: Record<string, WidgetOpt>;
}

export const WIDGETS: WidgetDef[] = [
  { type: 'title', name: 'Greeting', note: 'A big line at the top. Your words, or one that follows the time of day.', group: 'Start', w: 14, h: 3, minW: 5, minH: 2, card: 'clear', opts: { text: '', size: 'l', align: 'left' } },
  { type: 'ask', name: 'Message box', note: 'Start a thread from here: folder, model and mode.', group: 'Start', w: 14, h: 7, minW: 9, minH: 6, card: 'glass', opts: {} },
  { type: 'actions', name: 'Quick buttons', note: 'Open a folder, ask Kip, tune, new thread. Pick which.', group: 'Start', w: 14, h: 2, minW: 4, minH: 2, card: 'clear', opts: { show: ['folder', 'kip', 'tune'] } },
  { type: 'pickup', name: 'Pick up where you left off', note: 'What waits on you, what is working, and your latest threads.', group: 'Your work', w: 12, h: 11, minW: 7, minH: 5, card: 'glass', opts: {} },
  { type: 'threads', name: 'Threads', note: 'A list you choose: all, one project, pinned or unread.', group: 'Your work', w: 8, h: 11, minW: 5, minH: 4, card: 'glass', opts: { which: 'recent', project: '', count: 8 } },
  { type: 'projects', name: 'Projects', note: 'Your folders as tiles. Press one to start a thread in it.', group: 'Your work', w: 12, h: 7, minW: 5, minH: 4, card: 'glass', opts: { count: 8 } },
  { type: 'status', name: 'Right now', note: 'How many agents work, how many need you.', group: 'Your work', w: 6, h: 4, minW: 4, minH: 3, card: 'glass', opts: {} },
  { type: 'automations', name: 'Automations', note: 'What runs next, and what is running.', group: 'Your work', w: 8, h: 7, minW: 5, minH: 4, card: 'glass', opts: { count: 5 } },
  { type: 'brain', name: 'Brain', note: 'Suggested notes to look at, and a way in.', group: 'Your work', w: 6, h: 4, minW: 5, minH: 3, card: 'glass', opts: {} },
  { type: 'usage', name: 'Usage', note: 'Tokens used and saved, for today, a week or a month.', group: 'Usage', w: 6, h: 5, minW: 4, minH: 4, card: 'glass', opts: { days: 30 } },
  { type: 'chart', name: 'Usage by day', note: 'A bar for each day.', group: 'Usage', w: 12, h: 7, minW: 7, minH: 5, card: 'glass', opts: { days: 30 } },
  { type: 'limits', name: 'Plan limits', note: 'The rings from the sidebar, for every AI that tells its limits.', group: 'Usage', w: 8, h: 5, minW: 4, minH: 4, card: 'glass', opts: {} },
  { type: 'clock', name: 'Clock', note: 'Time and date. Digital or with hands.', group: 'Personal', w: 6, h: 4, minW: 4, minH: 3, card: 'clear', opts: { face: 'digital', seconds: false, h24: 'system', date: true } },
  { type: 'calendar', name: 'Calendar', note: 'This month, with today marked.', group: 'Personal', w: 7, h: 9, minW: 6, minH: 8, card: 'glass', opts: {} },
  { type: 'note', name: 'Note', note: 'Write anything. It stays on this home screen.', group: 'Personal', w: 7, h: 7, minW: 4, minH: 3, card: 'glass', opts: { text: '', tint: '' } },
  { type: 'todo', name: 'To do', note: 'A list of your own with ticks. No agent reads it.', group: 'Personal', w: 7, h: 8, minW: 5, minH: 4, card: 'glass', opts: { items: [] } },
  { type: 'timer', name: 'Timer', note: 'A focus timer: work, then a break.', group: 'Personal', w: 6, h: 6, minW: 5, minH: 5, card: 'glass', opts: { work: 25, rest: 5 } },
  { type: 'links', name: 'Links', note: 'Your own web links as buttons.', group: 'Personal', w: 8, h: 4, minW: 4, minH: 2, card: 'glass', opts: { items: [] } },
  { type: 'pages', name: 'App pages', note: 'Buttons to the pages of Kip you use most.', group: 'Personal', w: 8, h: 4, minW: 3, minH: 2, card: 'glass', opts: { show: ['board', 'automations', 'plugins', 'activity'] } },
  { type: 'profiles', name: 'Profile switcher', note: 'Your profiles as buttons.', group: 'Personal', w: 8, h: 3, minW: 4, minH: 2, card: 'glass', opts: {} },
  { type: 'kip', name: 'Kip', note: 'Kip himself. Press him to talk.', group: 'Decoration', w: 5, h: 5, minW: 3, minH: 3, card: 'clear', opts: { kind: 'head' } },
  { type: 'image', name: 'Picture', note: 'Any picture or GIF from this computer.', group: 'Decoration', w: 8, h: 8, minW: 2, minH: 2, card: 'clear', opts: { file: '', fit: 'cover', round: true } },
  { type: 'text', name: 'Text', note: 'Words on the backdrop, in the size and colour you pick.', group: 'Decoration', w: 8, h: 2, minW: 2, minH: 1, card: 'clear', opts: { text: 'Your text', size: 24, color: '', align: 'left', bold: true } },
  { type: 'made', name: 'Your own', note: 'Anything you ask Kip for, or write yourself: a countdown, the weather, a tracker.', group: 'Personal', w: 8, h: 6, minW: 2, minH: 1, card: 'glass', opts: { code: '', hosts: [], online: false, data: '' } },
  { type: 'divider', name: 'Line', note: 'A thin line between parts.', group: 'Decoration', w: 12, h: 1, minW: 1, minH: 1, card: 'clear', opts: { dir: 'across' } },
];
export const widgetDef = (t: WidgetType): WidgetDef => WIDGETS.find((w) => w.type === t)!;

type Put = [type: WidgetType, x: number, y: number, w: number, h: number, opts?: Record<string, WidgetOpt>];
/** Widgets from short rows, on their usual card. */
export const lay = (...list: Put[]): Widget[] =>
  list.map(([type, x, y, w, h, opts], i) => {
    const def = widgetDef(type);
    return { id: `w${i + 1}`, type, x, y, w, h, z: 0, card: def.card, opts: { ...structuredClone(def.opts), ...opts } };
  });

/** The app's own home card as widgets: where changing a classic screen starts from. Simple has no quick buttons there. */
export const classicWidgets = (simple: boolean): Widget[] =>
  simple
    ? lay(['title', 5, 1, 11, 3], ['kip', 16, 0, 3, 4], ['ask', 5, 4, 14, 7], ['pickup', 5, 11, 14, 11])
    : lay(['title', 5, 1, 11, 3], ['kip', 16, 0, 3, 4], ['ask', 5, 4, 14, 7], ['actions', 5, 11, 14, 2], ['pickup', 5, 13, 14, 11]);

export interface HomeScreen {
  id: string;
  name: string;
  /** classic: the app's own home card, as it always was. canvas: `widgets`. */
  kind: 'classic' | 'canvas';
  widgets: Widget[];
  /** A backdrop for this screen alone. Missing: the look's. */
  bg?: Backdrop;
}
export interface Homes {
  list: HomeScreen[];
  /** The one on screen. */
  at: string;
}

// ── The shell: where the app's own parts sit ──

export interface Part<T extends string> {
  id: T;
  on: boolean;
}
export type SidePart = 'brand' | 'new' | 'kip' | 'projects' | 'limits' | 'status' | 'version';
export type HeadPart = 'chips' | 'connectors' | 'open' | 'side' | 'live' | 'preview' | 'terminal' | 'changes' | 'usage' | 'help';
/** Parts that can be moved but not hidden: without them a person can lose their threads, or what an agent changed. */
export const SIDE_FIXED: SidePart[] = ['brand', 'projects'];
export const HEAD_FIXED: HeadPart[] = ['changes'];

export interface Shell {
  /** hidden: only the icons stay, and the list slides over when the pointer reaches the edge. */
  sidebar: 'left' | 'right' | 'hidden';
  /** A sidebar that has a side, put away with the bar's Threads button. */
  closed?: boolean;
  /** side: beside the list. top and bottom: a bar across the window. Settings is always on it. */
  rail: 'side' | 'top' | 'bottom';
  /** On a bar across the window: each page's name beside its icon, like a website's menu. */
  names: boolean;
  /** Which side Changes, Preview and the side chat open on. */
  panels: 'right' | 'left';
  /** The sidebar's parts, top to bottom. */
  side: Array<Part<SidePart>>;
  /** The buttons in a thread's header, left to right. */
  head: Array<Part<HeadPart>>;
  /** Usage and Help at the top right of the home screen. */
  topButtons: boolean;
  /** krypt.cc and Discord on the bar. */
  links: boolean;
  /** The message box: at the bottom, or a floating card. */
  composer: 'bottom' | 'floating';
}

const SIDE_PARTS: SidePart[] = ['brand', 'new', 'kip', 'projects', 'limits', 'status', 'version'];
const HEAD_PARTS: HeadPart[] = ['chips', 'connectors', 'open', 'side', 'live', 'preview', 'terminal', 'changes', 'usage', 'help'];
export const DEFAULT_SHELL: Shell = {
  sidebar: 'left',
  rail: 'side',
  names: false,
  panels: 'right',
  side: SIDE_PARTS.map((id) => ({ id, on: true })),
  head: HEAD_PARTS.map((id) => ({ id, on: true })),
  topButtons: true,
  links: true,
  composer: 'bottom',
};
export const CLASSIC: HomeScreen = { id: 'home', name: 'Home', kind: 'classic', widgets: [] };
export const DEFAULT_HOMES: Homes = { list: [CLASSIC], at: 'home' };

/** Every icon that can be pinned, in the order the menu lists them. */
export const RAIL_IDS = ['list', 'search', 'brain', 'automations', 'workflows', 'activity', 'board', 'plugins', 'agents', 'repings', 'plates', 'models', 'connectors', 'overlays', 'computers'] as const;

/** The person's own CSS. `on` is theirs to set: a profile from a file arrives with it off. */
export interface OwnCss {
  text: string;
  on: boolean;
}
export const MAX_CSS = 60_000;

export interface Profile {
  id: string;
  name: string;
  /** Two colours for its badge. */
  badge: [string, string];
  look: Look;
  homes: Homes;
  shell: Shell;
  css: OwnCss;
  /** The bar's icons, as `settings.railPins`. Missing: the app's own. */
  railPins?: string[];
}
/** What a profile holds that the window reads as settings. */
export interface Live {
  look?: Look;
  homes?: Homes;
  shell?: Shell;
  css?: OwnCss;
  railPins?: string[];
}
export const LIVE_KEYS = ['look', 'homes', 'shell', 'css', 'railPins'] as const;
export interface ProfileState extends Live {
  profiles?: Profile[];
  profileId?: string;
}

// ── Cleaning ──

type Raw = Record<string, unknown>;
const obj = (v: unknown): Raw => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Raw) : {});
const one = <T extends string>(v: unknown, of: readonly T[], unless: T): T => (typeof v === 'string' && (of as readonly string[]).includes(v) ? (v as T) : unless);
const int = (v: unknown, lo: number, hi: number, unless: number): number => (typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, Math.round(v))) : unless);
const str = (v: unknown, max: number, unless = ''): string => (typeof v === 'string' ? v.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').slice(0, max) : unless);
const ID = /^[a-z0-9-]{1,40}$/i;
const HEX = /^#[0-9a-f]{6}$/i;
/** An id kept when it is one and not taken yet, else a new one that is not. */
const idOf = (v: unknown, taken: Set<string>, stem: string): string => {
  let id = typeof v === 'string' && ID.test(v) && !taken.has(v) ? v : '';
  for (let n = 1; !id; n++) if (!taken.has(`${stem}${n}`)) id = `${stem}${n}`;
  taken.add(id);
  return id;
};

function cleanOpts(raw: unknown, def: WidgetDef): Record<string, WidgetOpt> {
  const r = obj(raw);
  const out: Record<string, WidgetOpt> = {};
  // Only the options this kind of widget has, each of the type it starts as.
  for (const [k, d] of Object.entries(def.opts)) {
    const v = r[k];
    if (Array.isArray(d)) out[k] = Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string').slice(0, 100).map((x) => str(x, 2000)) : [...d];
    else if (typeof d === 'number') out[k] = typeof v === 'number' && Number.isFinite(v) ? Math.min(10_000, Math.max(0, v)) : d;
    else if (typeof d === 'boolean') out[k] = typeof v === 'boolean' ? v : d;
    else out[k] = typeof v === 'string' ? str(v, 20_000) : d;
  }
  return out;
}

export function cleanWidget(raw: unknown, taken = new Set<string>()): Widget | null {
  const r = obj(raw);
  const def = WIDGETS.find((w) => w.type === r.type);
  if (!def) return null;
  const w = int(r.w, def.minW, COLS, def.w);
  const h = int(r.h, def.minH, 60, def.h);
  const title = str(r.title, 80).trim();
  return {
    id: idOf(r.id, taken, 'w'),
    type: def.type,
    w,
    h,
    x: int(r.x, 0, COLS - w, 0),
    y: int(r.y, 0, MAX_ROWS - h, 0),
    z: int(r.z, 0, 9999, 0),
    card: one(r.card, ['glass', 'solid', 'clear'] as const, def.card),
    ...(title ? { title } : {}),
    opts: cleanOpts(r.opts, def),
  };
}

export function cleanHomes(raw: unknown): Homes {
  const r = obj(raw);
  const ids = new Set<string>();
  const list = (Array.isArray(r.list) ? r.list : []).slice(0, MAX_HOMES).map((h, i): HomeScreen => {
    const x = obj(h);
    const kind = one(x.kind, ['classic', 'canvas'] as const, 'classic');
    const taken = new Set<string>();
    const bg = x.bg === undefined || x.bg === null ? undefined : cleanBackdrop(x.bg);
    return {
      id: idOf(x.id, ids, 'home'),
      name: str(x.name, 40).trim() || (i ? `Home ${i + 1}` : 'Home'),
      kind,
      widgets: kind === 'canvas' && Array.isArray(x.widgets) ? x.widgets.slice(0, MAX_WIDGETS).map((w) => cleanWidget(w, taken)).filter((w): w is Widget => !!w) : [],
      ...(bg ? { bg } : {}),
    };
  });
  if (!list.length) return structuredClone(DEFAULT_HOMES);
  return { list, at: list.some((h) => h.id === r.at) ? (r.at as string) : list[0].id };
}

/** Every part once: the saved order, then parts added to the app since, on. */
function parts<T extends string>(raw: unknown, all: readonly T[], fixed: readonly T[]): Array<Part<T>> {
  const out: Array<Part<T>> = [];
  for (const p of Array.isArray(raw) ? raw : []) {
    const id = obj(p).id as T;
    if (all.includes(id) && !out.some((o) => o.id === id)) out.push({ id, on: fixed.includes(id) || obj(p).on !== false });
  }
  // One added after this was saved stands behind the one it follows in the app's own order.
  for (const [i, id] of all.entries()) if (!out.some((o) => o.id === id)) out.splice(i ? out.findIndex((o) => o.id === all[i - 1]) + 1 : out.length, 0, { id, on: true });
  return out;
}
export function cleanShell(raw: unknown): Shell {
  const r = obj(raw);
  const d = DEFAULT_SHELL;
  return {
    sidebar: one(r.sidebar, ['left', 'right', 'hidden'] as const, d.sidebar),
    ...(r.closed === true && r.sidebar !== 'hidden' ? { closed: true } : {}),
    rail: one(r.rail, ['side', 'top', 'bottom'] as const, d.rail),
    names: r.names === true,
    panels: one(r.panels, ['right', 'left'] as const, d.panels),
    side: parts(r.side, SIDE_PARTS, SIDE_FIXED),
    head: parts(r.head, HEAD_PARTS, HEAD_FIXED),
    topButtons: r.topButtons !== false,
    links: r.links !== false,
    composer: one(r.composer, ['bottom', 'floating'] as const, d.composer),
  };
}
export function cleanCss(raw: unknown): OwnCss {
  const r = obj(raw);
  return { text: str(r.text, MAX_CSS), on: r.on === true };
}
const cleanPins = (v: unknown): string[] | undefined => (Array.isArray(v) ? [...new Set(v.filter((x): x is string => typeof x === 'string' && ID.test(x)))].slice(0, 40) : undefined);
export const NAME_MAX = 40;
const nameOf = (v: unknown, unless: string): string => str(v, NAME_MAX).replace(/\s+/g, ' ').trim() || unless;

export function cleanProfile(raw: unknown, taken = new Set<string>()): Profile {
  const r = obj(raw);
  const look = cleanLook(r.look);
  const railPins = cleanPins(r.railPins);
  const badge = Array.isArray(r.badge) && r.badge.length === 2 && r.badge.every((c) => typeof c === 'string' && HEX.test(c)) ? (r.badge as [string, string]) : (['#6366F1', '#EC4899'] as [string, string]);
  return { id: idOf(r.id, taken, 'p'), name: nameOf(r.name, 'Profile'), badge, look, homes: cleanHomes(r.homes), shell: cleanShell(r.shell), css: cleanCss(r.css), ...(railPins ? { railPins } : {}) };
}

// ── The profile in use, and what is done with the list ──

/** The profile's own fields out of settings, defaults filled in. */
const liveOf = (s: Live): Omit<Profile, 'id' | 'name' | 'badge'> => {
  const railPins = cleanPins(s.railPins);
  return { look: cleanLook(s.look), homes: cleanHomes(s.homes), shell: cleanShell(s.shell), css: cleanCss(s.css), ...(railPins ? { railPins } : {}) };
};
/** Every profile, the one in use with what is on screen now. A person who never made one has exactly one. */
export function profilesOf(s: ProfileState): { list: Profile[]; at: string } {
  const taken = new Set<string>();
  const list = (s.profiles ?? []).slice(0, MAX_PROFILES).map((p) => cleanProfile(p, taken));
  if (!list.length) return { list: [{ id: 'main', name: 'My Kip', badge: ['#6366F1', '#EC4899'], ...liveOf(s) }], at: 'main' };
  const at = list.some((p) => p.id === s.profileId) ? s.profileId! : list[0].id;
  return { list: list.map((p) => (p.id === at ? { id: p.id, name: p.name, badge: p.badge, ...liveOf(s) } : p)), at };
}
/** Settings' fields for a profile put in use. `railPins` is written also when missing, or the last profile's would stay. */
const wear = (list: Profile[], id: string): ProfileState => {
  const p = list.find((x) => x.id === id) ?? list[0];
  return { profiles: list, profileId: p.id, look: p.look, homes: p.homes, shell: p.shell, css: p.css, railPins: p.railPins };
};

/** One profile of the list changed: what to save. The one in use shows it at once. */
export function putProfile(s: ProfileState, p: Profile): ProfileState {
  const { list, at } = profilesOf(s);
  // A person with one unnamed profile keeps having just that.
  if (!s.profiles?.length) return { look: p.look, homes: p.homes, shell: p.shell, css: p.css, railPins: p.railPins };
  return wear(list.map((x) => (x.id === p.id ? p : x)), at);
}

/** Main, on every save: live values are cleaned and go into the profile in use too. The list itself is not saved this way. */
export function keepLive<T extends ProfileState>(now: ProfileState, patch: T): T {
  const p: T = { ...patch };
  delete p.profiles;
  delete p.profileId;
  if (!LIVE_KEYS.some((k) => k in p)) return p;
  if ('look' in p) p.look = cleanLook(p.look);
  if ('homes' in p) p.homes = cleanHomes(p.homes);
  if ('shell' in p) p.shell = cleanShell(p.shell);
  if ('css' in p) p.css = cleanCss(p.css);
  if ('railPins' in p) p.railPins = cleanPins(p.railPins);
  // Nobody with one unnamed profile needs a second copy of it on disk.
  if (now.profiles?.length) {
    const all = profilesOf({ ...now, ...p });
    p.profiles = all.list;
    p.profileId = all.at;
  }
  return p;
}

export type ProfileOp =
  | { op: 'use'; id: string }
  /** From a preset, a file or nothing (the app's own look). Put in use at once. */
  | { op: 'add'; name: string; from?: unknown }
  | { op: 'copy'; id: string; name?: string }
  | { op: 'name'; id: string; name: string; badge?: [string, string] }
  | { op: 'move'; id: string; to: number }
  | { op: 'remove'; id: string }
  /** The profile in use back to the app's own look and layout. It keeps its name. */
  | { op: 'reset' };

/** What to save for an operation, or a sentence saying why not. */
export function profileOp(s: ProfileState, o: ProfileOp): ProfileState | string {
  const { list, at } = profilesOf(s);
  const free = (name: string, but?: string): string => {
    let n = name;
    for (let i = 2; list.some((p) => p.id !== but && p.name.toLowerCase() === n.toLowerCase()); i++) n = `${name.slice(0, NAME_MAX - 4)} ${i}`;
    return n;
  };
  const taken = (): Set<string> => new Set(list.map((p) => p.id));
  switch (o.op) {
    case 'use':
      return list.some((p) => p.id === o.id) ? wear(list, o.id) : 'That profile is gone.';
    case 'add':
    case 'copy': {
      if (list.length >= MAX_PROFILES) return `That is ${MAX_PROFILES} profiles, the most there can be. Delete one first.`;
      const src = o.op === 'copy' ? list.find((p) => p.id === o.id) : o.from;
      if (o.op === 'copy' && !src) return 'That profile is gone.';
      const p = cleanProfile({ ...obj(src), id: undefined, name: undefined }, taken());
      p.name = free(nameOf(o.name, o.op === 'copy' ? nameOf(`${(src as Profile).name} copy`, 'Profile') : 'Profile'));
      return wear([...list, p], p.id);
    }
    case 'name': {
      if (!list.some((p) => p.id === o.id)) return 'That profile is gone.';
      return { profiles: list.map((p) => (p.id === o.id ? { ...p, name: free(nameOf(o.name, p.name), p.id), ...(o.badge?.length === 2 && o.badge.every((c) => HEX.test(c)) ? { badge: o.badge } : {}) } : p)), profileId: at };
    }
    case 'move': {
      const p = list.find((x) => x.id === o.id);
      if (!p) return 'That profile is gone.';
      const rest = list.filter((x) => x.id !== o.id);
      rest.splice(int(o.to, 0, rest.length, rest.length), 0, p);
      return { profiles: rest, profileId: at };
    }
    case 'remove': {
      if (list.length < 2) return 'This is your only profile. Reset it instead.';
      const i = list.findIndex((p) => p.id === o.id);
      if (i < 0) return 'That profile is gone.';
      const rest = list.filter((p) => p.id !== o.id);
      return o.id === at ? wear(rest, rest[Math.max(0, i - 1)].id) : { profiles: rest, profileId: at };
    }
    case 'reset': {
      const p = list.find((x) => x.id === at)!;
      const fresh = cleanProfile({ id: p.id, name: p.name, badge: p.badge });
      return wear(list.map((x) => (x.id === at ? fresh : x)), at);
    }
  }
}

/** Every backdrop and picture file a set of profiles uses, by the name backdrops.ts gave it: the rest may be deleted. */
export function filesUsed(list: Profile[]): Set<string> {
  const out = new Set<string>();
  const bg = (b?: Backdrop): void => void (b?.file && out.add(b.file));
  for (const p of list) {
    for (const b of [p.look.bg, p.look.threadBg, p.look.barBg]) bg(b);
    for (const h of p.homes.list) {
      bg(h.bg);
      for (const w of h.widgets) if (w.type === 'image' && typeof w.opts.file === 'string' && w.opts.file) out.add(w.opts.file);
    }
  }
  return out;
}
