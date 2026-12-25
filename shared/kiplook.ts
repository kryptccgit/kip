// What Kip may change about how the app looks, worked out on one profile (electron/kiplook.ts has the tools). He asks for
// parts, never for a whole profile: what he leaves out stays, and what the person wrote into a widget cannot be lost.
// Everything passes the same cleaning as the person's own changes, and what came out other than asked is told to him.

import { accentOf, cleanLook, darkestOnBlack, LIVE_BACKDROPS, PLAIN, type Backdrop, type Look } from './look';
import { cleanHosts } from './widgetcode';
import { classicWidgets, cleanProfile, cleanWidget, COLS, HEAD_FIXED, MAX_HOMES, MAX_ROWS, MAX_WIDGETS, RAIL_IDS, SIDE_FIXED, WIDGETS, type HeadPart, type HomeScreen, type Part, type Profile, type SidePart, type Widget, type WidgetOpt } from './profile';

export type BackdropAsk = Partial<Backdrop>;
export interface WidgetAsk {
  id?: string;
  type?: string;
  x?: number;
  y?: number;
  w?: number;
  h?: number;
  z?: number;
  card?: string;
  title?: string;
  opts?: Record<string, WidgetOpt>;
}
export interface ScreenAsk {
  /** Its name or id. Missing: the one on screen. */
  screen?: string;
  new?: boolean;
  rename?: string;
  remove?: boolean;
  show?: boolean;
  clear?: boolean;
  /** null: none of its own. */
  backdrop?: BackdropAsk | null;
  add?: WidgetAsk[];
  change?: WidgetAsk[];
  take_off?: string[];
}
export interface LayoutAsk {
  sidebar?: string;
  rail?: string;
  names?: boolean;
  panels?: string;
  composer?: string;
  topButtons?: boolean;
  links?: boolean;
  hide?: string[];
  show?: string[];
  order?: string[];
}
/** The look's own backdrops: behind everything, behind a thread, behind the sidebar and the bar. */
export const BG_KEYS = ['bg', 'threadBg', 'barBg'] as const;
type BgKey = (typeof BG_KEYS)[number];
export interface LookAsk {
  /** null takes a value off: back to the app's own. */
  look?: { [K in keyof Omit<Look, BgKey>]?: Look[K] | null } & { [K in BgKey]?: BackdropAsk | null };
  layout?: LayoutAsk;
  pins?: string[];
  css?: string;
  screens?: ScreenAsk[];
}

/** In front of CSS Kip wrote, so he can change his own and never the person's. */
export const BY_KIP = '/* By Kip */';

/** Widgets that hold the person's own words, and the option they are in. */
const WORDS: Partial<Record<Widget['type'], string>> = { note: 'text', todo: 'items', links: 'items', made: 'data' };
const wordsOf = (w: Widget): WidgetOpt | undefined => (WORDS[w.type] ? w.opts[WORDS[w.type]!] : undefined);
const filled = (v: WidgetOpt | undefined): boolean => (Array.isArray(v) || typeof v === 'string' ? v.length > 0 : false);

function backdrop(was: Backdrop | undefined, ask: BackdropAsk): Backdrop {
  const b = { ...(was ?? PLAIN), ...ask };
  // A scene or colours named without the kind mean that kind.
  if (!ask.kind) b.kind = ask.file ? b.kind : ask.live ? 'live' : ask.colors && b.kind === 'plain' ? (ask.colors.length > 1 ? 'gradient' : 'color') : b.kind;
  return b;
}
const name = (p: { name: string }): string => p.name.trim().toLowerCase();
const same = (a: unknown, b: unknown): boolean => JSON.stringify(a)?.toLowerCase() === JSON.stringify(b)?.toLowerCase();
const hits = (a: Widget, b: Widget): boolean => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

/** The profile with what was asked, and what Kip should know about it. A sentence: nothing was changed, and why. */
export function applyLook(from: Profile, ask: LookAsk, simple = false): { profile: Profile; notes: string[] } | string {
  const p = structuredClone(from) as Profile;
  const notes: string[] = [];

  if (ask.look) {
    const { bg, threadBg, barBg, ...rest } = ask.look;
    const look = { ...p.look } as Record<string, unknown>;
    for (const [k, v] of Object.entries(rest)) if (v === null) delete look[k]; else if (v !== undefined) look[k] = v;
    if (rest.accent && !rest.theme) look.theme = 'custom';
    if (rest.ownFont && !rest.appFont) look.appFont = 'own';
    for (const [k, b] of Object.entries({ bg, threadBg, barBg }) as Array<[BgKey, BackdropAsk | null | undefined]>) if (b === null) delete look[k]; else if (b) look[k] = backdrop(p.look[k], b);
    const clean = cleanLook(look);
    for (const [k, v] of Object.entries(look)) if (!(BG_KEYS as readonly string[]).includes(k) && rest[k as keyof typeof rest] !== undefined && !same(clean[k as keyof Look], v)) notes.push(`${k} is ${JSON.stringify(clean[k as keyof Look] ?? null)}, not ${JSON.stringify(v)}: ${k === 'surface' || k === 'ink' ? 'text has to stay readable on panels' : 'that value is not one it takes'}.`);
    if (rest.accent && clean.mode !== 'light' && darkestOnBlack(accentOf(clean)) < 4.5) notes.push('One of the accent colours is too dark to read as text on a dark panel: lighten it.');
    p.look = clean;
  }

  if (ask.layout) {
    const { hide = [], show = [], order = [], ...rest } = ask.layout;
    const s = p.shell as unknown as Record<string, unknown>;
    if (rest.sidebar) delete p.shell.closed;
    for (const [k, v] of Object.entries(rest)) if (v !== undefined) s[k] = v;
    const arrange = <T extends string>(all: Array<Part<T>>, fixed: readonly T[]): Array<Part<T>> => {
      const at = (id: string): number => (order.includes(id) ? order.indexOf(id) : order.length);
      // Those named take the places those named had, in the order asked; the others do not move.
      const named = all.filter((x) => order.includes(x.id)).sort((a, b) => at(a.id) - at(b.id));
      return all
        .map((x) => (order.includes(x.id) ? named.shift()! : x))
        .map((x) => {
          if (hide.includes(x.id) && fixed.includes(x.id)) notes.push(`${x.id} can be moved but not hidden.`);
          return { id: x.id, on: fixed.includes(x.id) || (hide.includes(x.id) ? false : show.includes(x.id) || x.on) };
        });
    };
    p.shell.side = arrange<SidePart>(p.shell.side, SIDE_FIXED);
    p.shell.head = arrange<HeadPart>(p.shell.head, HEAD_FIXED);
  }

  if (ask.pins) p.railPins = ask.pins.filter((x) => (RAIL_IDS as readonly string[]).includes(x));

  if (ask.css !== undefined) {
    if (p.css.text.trim() && !p.css.text.startsWith(BY_KIP)) return 'This profile has CSS the user wrote, and you may not replace it. Put yours in a new profile that does not start from this one.';
    p.css = { text: ask.css.trim() ? `${BY_KIP}\n${ask.css.trim()}` : '', on: false };
    if (ask.css.trim()) notes.push('The CSS is saved but off. Tell the user: they read it and switch it on in Settings, Customize, Your CSS.');
  }

  for (const a of ask.screens ?? []) {
    const no = screen(p, a, simple, notes);
    if (no) return no;
  }

  const profile = cleanProfile(p);
  const on = profile.homes.list.find((h) => h.id === profile.homes.at)!;
  if (ask.screens?.length && on.kind === 'canvas') {
    const over: string[] = [];
    on.widgets.forEach((w, i) => on.widgets.slice(i + 1).forEach((v) => hits(w, v) && over.push(`${w.id} (${w.type}) and ${v.id} (${v.type})`)));
    if (over.length) notes.push(`These overlap: ${over.slice(0, 8).join('; ')}. Fine when meant, else move them.`);
    if (!profile.homes.list.some((h) => h.kind === 'classic' || h.widgets.some((w) => w.type === 'ask'))) notes.push('No home screen has a message box (ask), so nothing can be started from home.');
  }
  return { profile, notes };
}

function screen(p: Profile, a: ScreenAsk, simple: boolean, notes: string[]): string | null {
  const list = p.homes.list;
  let h: HomeScreen | undefined;
  if (a.new) {
    if (list.length >= MAX_HOMES) return `There are ${MAX_HOMES} home screens, the most there can be.`;
    let n = 1;
    while (list.some((x) => x.id === `k${n}`)) n++;
    h = { id: `k${n}`, name: a.rename ?? a.screen ?? `Home ${list.length + 1}`, kind: 'canvas', widgets: [] };
    list.push(h);
    if (a.show !== false) p.homes.at = h.id;
  } else {
    const want = (a.screen ?? p.homes.at).trim().toLowerCase();
    h = list.find((x) => x.id.toLowerCase() === want) ?? list.find((x) => name(x) === want);
    if (!h) return `There is no home screen "${a.screen}". There are: ${list.map((x) => x.name).join(', ')}.`;
    if (a.rename) h.name = a.rename;
    if (a.show) p.homes.at = h.id;
  }
  if (a.remove) {
    if (list.length < 2) return 'That is the only home screen. Change it, or add another first.';
    if (h.widgets.some((w) => filled(wordsOf(w)))) return `"${h.name}" holds the user's own notes, to-dos or links. Only they delete it, on the home screen.`;
    p.homes.list = list.filter((x) => x !== h);
    if (p.homes.at === h.id) p.homes.at = p.homes.list[0].id;
    return null;
  }
  if (a.backdrop === null) delete h.bg;
  else if (a.backdrop) h.bg = backdrop(h.bg, a.backdrop);

  if (!a.clear && !a.add?.length && !a.change?.length && !a.take_off?.length) return null;
  if (h.kind === 'classic') {
    h.kind = 'canvas';
    h.widgets = structuredClone(classicWidgets(simple));
  }
  const keep: string[] = [];
  const off = (w: Widget): boolean => {
    if (!filled(wordsOf(w))) return true;
    keep.push(`${w.id} (${w.type})`);
    return false;
  };
  if (a.clear) h.widgets = h.widgets.filter((w) => !off(w));
  for (const id of a.take_off ?? []) {
    const w = h.widgets.find((x) => x.id === id);
    if (!w) return `There is no widget ${id} on "${h.name}". It has: ${h.widgets.map((x) => `${x.id} (${x.type})`).join(', ') || 'none'}.`;
    // One he or the person wrote goes when he is asked: Undo brings it back with what it kept.
    if (w.type === 'made' || off(w)) h.widgets = h.widgets.filter((x) => x !== w);
  }
  if (keep.length) notes.push(`Left on "${h.name}", with the user's own words in them: ${keep.join(', ')}. Only the user removes those.`);
  for (const c of a.change ?? []) {
    const w = h.widgets.find((x) => x.id === c.id);
    if (!w) return `There is no widget ${c.id} on "${h.name}". It has: ${h.widgets.map((x) => `${x.id} (${x.type})`).join(', ') || 'none'}.`;
    const { id: _id, type: _type, opts, ...rest } = c;
    Object.assign(w, Object.fromEntries(Object.entries(rest).filter(([, v]) => v !== undefined)));
    if (opts) w.opts = options(w, opts, notes);
  }
  for (const n of a.add ?? []) {
    const def = WIDGETS.find((d) => d.type === n.type);
    if (!def) return `There is no widget "${n.type}". There are: ${WIDGETS.map((d) => d.type).join(', ')}.`;
    if (h.widgets.length >= MAX_WIDGETS) return `"${h.name}" has ${MAX_WIDGETS} widgets, the most there can be.`;
    let i = 1;
    while (h.widgets.some((x) => x.id === `k${i}`)) i++;
    // Without a place: under everything else.
    const under = Math.min(MAX_ROWS - (n.h ?? def.h), h.widgets.reduce((y, w) => Math.max(y, w.y + w.h), 0));
    const w: Widget = { id: `k${i}`, type: def.type, x: n.x ?? 0, y: n.y ?? under, w: n.w ?? def.w, h: n.h ?? def.h, z: n.z ?? Math.max(0, ...h.widgets.map((x) => x.z)), card: (n.card as Widget['card']) ?? def.card, ...(n.title ? { title: n.title } : {}), opts: structuredClone(def.opts) };
    if (n.opts) w.opts = options(w, n.opts, notes);
    const size = [Math.max(def.minW, Math.min(COLS, w.w)), Math.max(def.minH, Math.min(60, w.h))];
    if (size[0] !== w.w || size[1] !== w.h) notes.push(`${w.id} (${w.type}) is ${size[0]} by ${size[1]}: it cannot be ${w.w} by ${w.h}.`);
    if (w.x + size[0] > COLS) notes.push(`${w.id} (${w.type}) was moved left to fit in ${COLS} columns.`);
    h.widgets.push(w);
  }
  return null;
}

/** Options as asked. The person's own words stay: a list gets Kip's lines after theirs, and a note with words in it keeps them. */
function options(w: Widget, ask: Record<string, WidgetOpt>, notes: string[]): Widget['opts'] {
  const out = { ...w.opts };
  for (const [k, v] of Object.entries(ask)) {
    if (w.type === 'made' && (k === 'data' || k === 'online')) {
      notes.push(`${k} of a made widget is not yours to set.`);
      continue;
    }
    if (w.type === 'made' && k === 'hosts') {
      // Other hosts than the person said yes to: asked again.
      out.hosts = cleanHosts(v);
      if (!same(out.hosts, w.opts.hosts)) out.online = false;
      continue;
    }
    if (!(k in out)) {
      notes.push(`${w.type} has no option "${k}". It has: ${Object.keys(out).join(', ') || 'none'}.`);
      continue;
    }
    if (k === WORDS[w.type] && Array.isArray(v)) out[k] = [...((out[k] as string[]) ?? []), ...v.map((x) => (w.type === 'todo' && !/^[01]\|/.test(x) ? `0|${x}` : x))];
    else if (k === WORDS[w.type] && filled(out[k])) notes.push(`${w.id} (note) has the user's words in it, so they stay.`);
    else out[k] = v;
  }
  return out;
}

/**
 * One change of Kip's taken back, on the profile as it is now. What the person changed after him stays: a value goes back
 * only while it is still the one he set.
 */
export function takeBack(now: Profile, before: Profile, after: Profile): Profile {
  const fields = <T extends object>(n: T, b: T, a: T): T => {
    const out = { ...n } as Record<string, unknown>;
    const [bb, aa] = [b, a] as Array<Record<string, unknown>>;
    for (const k of new Set([...Object.keys(bb), ...Object.keys(aa)])) {
      if (same(bb[k], aa[k]) || !same(out[k], aa[k])) continue;
      if (bb[k] === undefined) delete out[k];
      else out[k] = bb[k];
    }
    return out as T;
  };
  const list = now.homes.list.flatMap((n): HomeScreen[] => {
    const a = after.homes.list.find((x) => x.id === n.id);
    const b = before.homes.list.find((x) => x.id === n.id);
    // Made by Kip and untouched since: gone. Made by the person: theirs.
    if (!b) return a && same(a, n) ? [] : [n];
    if (!a) return [n];
    const head = fields({ ...n, widgets: [] }, { ...b, widgets: [] }, { ...a, widgets: [] });
    if (same(n.widgets, a.widgets)) return [{ ...head, widgets: b.widgets }];
    // The app's own card held none: what it turned into is what was there. Simple's has its threads fourth.
    const card = b.kind === 'classic' && a.kind === 'canvas';
    const old = card ? classicWidgets(a.widgets.some((x) => x.id === 'w4' && x.type === 'pickup')) : b.widgets;
    const widgets = n.widgets.flatMap((w): Widget[] => {
      const wa = a.widgets.find((x) => x.id === w.id);
      const wb = old.find((x) => x.id === w.id);
      // What a written widget kept by itself is no change of the person's.
      const bare = (x: Widget): Widget => (x.type === 'made' ? { ...x, opts: { ...x.opts, data: '', online: false } } : x);
      if (!wb) return wa && same(bare(wa), bare(w)) ? [] : [w];
      return wa ? [{ ...fields(w, wb, wa), opts: fields(w.opts, wb.opts, wa.opts) }] : [w];
    });
    const back = old.filter((w) => !a.widgets.some((x) => x.id === w.id) && !widgets.some((x) => x.id === w.id));
    if (card && same([...widgets, ...back].map((w) => cleanWidget(w)), old.map((w) => cleanWidget(w)))) return [{ ...head, kind: 'classic', widgets: [] }];
    // Kept as a canvas: the person has changed it since.
    return [{ ...head, kind: 'canvas', widgets: [...widgets, ...back] }];
  });
  for (const b of before.homes.list) if (!after.homes.list.some((x) => x.id === b.id) && !list.some((x) => x.id === b.id)) list.push(b);
  const at = same(now.homes.at, after.homes.at) ? before.homes.at : now.homes.at;
  const { railPins: _pins, ...rest } = now;
  const pins = same(now.railPins, after.railPins) ? before.railPins : now.railPins;
  return cleanProfile({ ...rest, look: fields(now.look, before.look, after.look), shell: fields(now.shell, before.shell, after.shell), css: same(now.css, after.css) ? before.css : now.css, homes: { list, at }, ...(pins ? { railPins: pins } : {}) });
}

const short = (o: object): string => JSON.stringify(o);
/** The profile in use, for Kip to read. The person's notes, to-dos and links are not in it. */
export function sayProfile(p: Profile): string {
  const on = (l: Array<Part<string>>): string => l.map((x) => (x.on ? x.id : `${x.id} (hidden)`)).join(', ');
  const { side, head, ...shell } = p.shell;
  return [
    `Look: ${short(p.look)}`,
    `Layout: ${short(shell)}. Sidebar parts: ${on(side)}. Thread header: ${on(head)}. Icons on the bar: ${p.railPins?.join(', ') ?? "the app's own"}.`,
    `CSS: ${!p.css.text.trim() ? 'none' : `${p.css.text.startsWith(BY_KIP) ? 'yours' : "the user's own"}, ${p.css.on ? 'on' : 'off'}`}.`,
    ...p.homes.list.map((h) => {
      const top = `Home screen "${h.name}"${h.id === p.homes.at ? ' (on screen)' : ''}${h.bg ? `, own backdrop ${short(h.bg)}` : ''}: `;
      if (h.kind === 'classic') return `${top}the app's own card. Adding a widget turns it into a canvas with greeting, Kip, message box and latest threads.`;
      const rows = h.widgets.map((w) => {
        const key = WORDS[w.type];
        const opts = w.type === 'made' ? { code: `${String(w.opts.code).length} characters, read_widget shows them`, ...(filled(w.opts.hosts) ? { hosts: w.opts.hosts, allowed: w.opts.online } : {}) } : key && filled(w.opts[key]) ? { ...w.opts, [key]: "(the user's own words, not shown to you)" } : w.opts;
        return `  ${w.id} ${w.type} x${w.x} y${w.y} w${w.w} h${w.h}${w.z ? ` z${w.z}` : ''} ${w.card}${w.title ? ` title ${JSON.stringify(w.title)}` : ''}${Object.keys(opts).length ? ` ${short(opts)}` : ''}`;
      });
      return `${top}${rows.length ? `\n${rows.join('\n')}` : 'empty'}`;
    }),
  ].join('\n');
}

/** What there is to work with. */
export const GUIDE = [
  `Home screens are a grid ${COLS} columns wide; a row is 24 px, and about 30 rows show in a normal window. x and y count from 0. Leave no accidental overlaps, line edges up, and keep a message box (ask) on the first screen.`,
  'Widgets, with their usual size, least size and options:',
  ...WIDGETS.filter((w) => w.type !== 'made').map((w) => `  ${w.type}: ${w.note} ${w.w}x${w.h}, least ${w.minW}x${w.minH}. ${Object.keys(w.opts).length ? short(w.opts) : ''}`.trimEnd()),
  '  made: anything else, written by you with make_widget. Use the ones above when one fits.',
  'Option values: title size s, m, l, xl; align left, center, right; clock face digital or analog, h24 system, 12, 24; threads which recent, pinned, unread, working; usage days 1, 7, 30, 90; chart days 7, 14, 30, 90; divider dir across or down; kip kind head, body, face; links items are "Name|https://address"; actions show: folder, kip, tune, thread, scratch, palette, board, automations, usage; pages show: board, automations, workflows, activity, brain, search, plugins, settings, models, connectors, rules, phone, appearance, kip, servers.',
  'Cards: glass, solid, or clear (no card, straight on the backdrop).',
  `Moving backdrops (live): ${LIVE_BACKDROPS.join(', ')}; colors are the 1 to 4 colours it is drawn in, speed 0.1 to 3 (0.4 to 0.8 is calm). dim 0 to 0.9 lays black (white in light mode) over it so text reads: 0.15 to 0.35 for dark scenes, more for bright ones.`,
  'mode is dark, light or system (as the computer is set). For light or dark mode set mode alone: all colours, panels and the backdrop turn over by themselves. When you pick colours: surface is the panel tint (near black, or near white in light mode), ink the text colour (light, or near black in light mode), accent three colours (in dark mode light enough to read on black). solid 0.2 to 1 is how solid cards are, blur 0 to 40, round 0 (square) to 2.',
  'bg is behind everything, threadBg behind an open conversation, barBg behind the sidebar and the bar; null takes one off. bubble: the user\'s own messages. replies card: each reply on a card. enter: how pages and messages come in, pace its speed (1 normal). hover: what buttons do under the pointer. flow: the accent drifts across the main buttons. readSize: size of messages alone, 1 normal.',
  `Sidebar parts: brand, new, kip, projects, limits, status, version. Thread header: chips, connectors, open, side, preview, terminal, changes, usage, help. Icons for the bar: ${RAIL_IDS.join(', ')}.`,
].join('\n');
