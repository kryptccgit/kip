import { cleanLook, DEFAULT_LOOK, PLAIN, type Backdrop, type Look } from './look';
import { CLASSIC, DEFAULT_HOMES, DEFAULT_SHELL, widgetDef, type HeadPart, type Homes, type HomeScreen, type Live, type Part, type Profile, type Shell, type SidePart, type Widget, type WidgetType } from './profile';

// Profiles to start from (Settings, Customize): each a whole one, look, home screens and layout, drawn by the app alone:
// no picture files. Using one adds a copy to the person's own profiles, so nothing here changes theirs. Each is written
// exactly as cleanProfile leaves it (tests/presets.test.ts), or it would look different the first time it is saved.

export interface Preset {
  /** One line under its name. */
  about: string;
  profile: Profile;
}

const bg = (b: Partial<Backdrop>): Backdrop => ({ ...PLAIN, ...b });
const look = (l: Partial<Look>): Look => ({ ...DEFAULT_LOOK, ...l });
const own = (a: string, b: string, c: string): Pick<Look, 'theme' | 'accent'> => ({ theme: 'custom', accent: [a, b, c] });

type Put = [type: WidgetType, x: number, y: number, w: number, h: number, more?: Partial<Pick<Widget, 'card' | 'title' | 'opts'>>];
const screen = (id: string, name: string, put: Put[]): HomeScreen => ({
  id,
  name,
  kind: 'canvas',
  widgets: put.map(([type, x, y, w, h, more], i) => {
    const d = widgetDef(type);
    return { id: `w${i + 1}`, type, x, y, w, h, z: i, card: more?.card ?? d.card, ...(more?.title ? { title: more.title } : {}), opts: { ...d.opts, ...more?.opts } };
  }),
});
const homes = (...list: HomeScreen[]): Homes => ({ list, at: list[0].id });

const off = <T extends string>(all: Array<Part<T>>, hidden: T[]): Array<Part<T>> => all.map((p) => ({ id: p.id, on: !hidden.includes(p.id) }));
const shell = (s: Partial<Omit<Shell, 'side' | 'head'>>, side: SidePart[] = [], head: HeadPart[] = []): Shell => ({ ...DEFAULT_SHELL, ...s, side: off(DEFAULT_SHELL.side, side), head: off(DEFAULT_SHELL.head, head) });

const preset = (id: string, name: string, about: string, badge: [string, string], p: { look?: Look; homes?: Homes; shell?: Shell }): Preset => ({
  about,
  profile: { id, name, badge, look: p.look ?? look({}), homes: p.homes ?? DEFAULT_HOMES, shell: p.shell ?? shell({}), css: { text: '', on: false } },
});

export const PRESETS: Preset[] = [
  preset('krypt', 'Krypt', 'The app as it ships.', ['#6366F1', '#EC4899'], {}),
  preset('midnight', 'Midnight', 'Slow stars, clear glass, a menu along the top and no sidebar.', ['#38BDF8', '#6366F1'], {
    look: look({ ...own('#38BDF8', '#6D8BFF', '#A78BFA'), backdrop: 'cool', grid: false, grain: false, glass: 'clear', appFont: 'outfit', readFont: 'app', enter: 'fade', bg: bg({ kind: 'live', live: 'stars', colors: ['#050914', '#C7D7FF', '#7DA2FF'], speed: 0.6, dim: 0.15 }), surface: '#0B1020', solid: 0.62, blur: 20, round: 1.3 }),
    homes: homes(
      screen('home', 'Home', [
        ['clock', 5, 1, 14, 4],
        ['ask', 5, 6, 14, 7],
        ['actions', 5, 13, 14, 2],
        ['pickup', 5, 16, 14, 11],
      ]),
    ),
    shell: shell({ sidebar: 'hidden', rail: 'top', names: true, composer: 'floating' }),
  }),
  preset('aurora', 'Aurora', 'Green and violet light, a menu along the bottom.', ['#34D399', '#A78BFA'], {
    look: look({ ...own('#34D399', '#22D3EE', '#A78BFA'), enter: 'rise', hover: 'lift', backdrop: 'cool', grid: false, bg: bg({ kind: 'live', live: 'aurora', colors: ['#0F766E', '#22D3EE', '#7C3AED', '#34D399'], speed: 0.7, dim: 0.3 }), surface: '#0A1518', solid: 0.7, blur: 24, round: 1.4 }),
    homes: homes(
      screen('home', 'Home', [
        ['title', 5, 2, 14, 3, { opts: { align: 'center' } }],
        ['ask', 5, 6, 14, 7],
        ['threads', 5, 14, 7, 10],
        ['status', 12, 14, 7, 4],
        ['pages', 12, 18, 7, 6],
      ]),
    ),
    shell: shell({ sidebar: 'hidden', rail: 'bottom', names: true, composer: 'floating' }),
  }),
  preset('terminal', 'Terminal', 'Green on black, square corners, one width of letter.', ['#22C55E', '#052E16'], {
    look: look({ ...own('#16A34A', '#22C55E', '#86EFAC'), backdrop: 'black', grid: false, glass: 'solid', codeColors: 'plain', readFont: 'app', appFont: 'mono', bg: bg({ kind: 'live', live: 'rain', colors: ['#22C55E', '#14532D'], speed: 0.6, dim: 0.65 }), ink: '#A7F3C0', surface: '#030A05', solid: 0.92, blur: 4, round: 0 }),
    homes: homes(
      screen('home', 'Home', [
        ['text', 1, 1, 14, 2, { opts: { text: '> ready', size: 28 } }],
        ['ask', 1, 4, 14, 7, { card: 'solid' }],
        ['threads', 1, 12, 14, 12, { card: 'solid' }],
        ['status', 16, 1, 7, 4, { card: 'solid' }],
        ['limits', 16, 6, 7, 5, { card: 'solid' }],
        ['usage', 16, 12, 7, 5, { card: 'solid', opts: { days: 7 } }],
        ['clock', 16, 18, 7, 4, { opts: { seconds: true } }],
      ]),
    ),
  }),
  preset('focus', 'Focus', 'The sidebar out of sight and one box to type in.', ['#E4E4E7', '#52525B'], {
    look: look({ theme: 'graphite', backdrop: 'black', grid: false, grain: false, codeColors: 'plain', width: 'narrow', surface: '#0C0C0D', round: 1.2 }),
    homes: homes(
      screen('home', 'Home', [
        ['title', 5, 7, 14, 3, { opts: { text: 'One thing at a time.', size: 'm', align: 'center' } }],
        ['ask', 5, 11, 14, 7, { card: 'clear' }],
      ]),
      screen('home2', 'Break', [
        ['timer', 4, 6, 7, 8],
        ['todo', 13, 6, 7, 12],
      ]),
    ),
    shell: shell({ sidebar: 'hidden', topButtons: false, links: false, composer: 'floating' }, ['version'], ['chips', 'connectors', 'open', 'usage']),
  }),
  preset('studio', 'Studio', 'The sidebar on the right, a desk of notes and folders.', ['#F472B6', '#FBBF24'], {
    look: look({ ...own('#F472B6', '#FB923C', '#FBBF24'), bubble: 'accent', hover: 'lift', backdrop: 'warm', grid: false, codeColors: 'vivid', readFont: 'app', appFont: 'system', bg: bg({ kind: 'live', live: 'mesh', colors: ['#3B1D3A', '#4A2A1A', '#1F2A44'], speed: 0.4, dim: 0.35 }), surface: '#171216', solid: 0.8, blur: 18, round: 1.2 }),
    homes: homes(
      screen('home', 'Desk', [
        ['title', 0, 0, 15, 3, { opts: { size: 'm' } }],
        ['ask', 0, 3, 15, 7],
        ['projects', 0, 10, 15, 7],
        ['threads', 0, 17, 15, 9, { opts: { count: 6 } }],
        ['note', 16, 0, 8, 8],
        ['todo', 16, 8, 8, 10],
        ['links', 16, 18, 8, 5],
      ]),
    ),
    shell: shell({ sidebar: 'right', panels: 'left' }),
  }),
  preset('sunset', 'Sunset', 'A warm gradient, round corners, the sidebar on the right.', ['#FB7185', '#F59E0B'], {
    look: look({ ...own('#FB7185', '#FB923C', '#FBBF24'), backdrop: 'warm', grid: false, readFont: 'app', appFont: 'rounded', bg: bg({ kind: 'gradient', colors: ['#2A1040', '#8A2C4E', '#D9663B'], angle: 160, dim: 0.35 }), ink: '#FFF4E8', surface: '#1E1017', solid: 0.72, blur: 22, round: 1.7 }),
    homes: homes(
      screen('home', 'Home', [
        ['title', 1, 1, 14, 3],
        ['ask', 1, 5, 14, 7],
        ['actions', 1, 12, 14, 2],
        ['pickup', 1, 15, 14, 11],
        ['clock', 16, 1, 7, 4],
        ['calendar', 16, 6, 7, 9],
        ['note', 16, 16, 7, 7],
      ]),
    ),
    shell: shell({ sidebar: 'right', rail: 'bottom', panels: 'left' }),
  }),
  preset('deepsea', 'Deep sea', 'Slow waves in dark blue, Kip on top.', ['#0EA5E9', '#0F766E'], {
    look: look({ ...own('#0EA5E9', '#06B6D4', '#2DD4BF'), enter: 'slide', barBg: bg({ kind: 'gradient', colors: ['#0B5C78', '#03263B'], angle: 180, dim: 0.3 }), threadBg: bg({ kind: 'live', live: 'bubbles', colors: ['#0B5C78', '#0F766E'], speed: 0.4, dim: 0.5 }), backdrop: 'cool', grid: false, bg: bg({ kind: 'live', live: 'waves', colors: ['#03263B', '#0B5C78', '#0F766E'], speed: 0.5, dim: 0.2 }), ink: '#E6F7FB', surface: '#06161F', solid: 0.7, blur: 20, round: 1.5 }),
    homes: homes(
      screen('home', 'Home', [
        ['kip', 10, 0, 4, 4],
        ['title', 5, 4, 14, 3, { opts: { align: 'center' } }],
        ['ask', 5, 8, 14, 7],
        ['actions', 5, 15, 14, 2],
        ['pickup', 5, 18, 14, 11],
      ]),
    ),
  }),
  preset('ember', 'Ember', 'Sparks over black, the bar along the bottom.', ['#EA580C', '#DC2626'], {
    look: look({ theme: 'ember', backdrop: 'warm', grid: false, codeColors: 'vivid', bg: bg({ kind: 'live', live: 'embers', colors: ['#F97316', '#DC2626', '#FBBF24'], speed: 0.7, dim: 0.25 }), ink: '#FFF1E6', surface: '#170D0A', solid: 0.82, blur: 14, round: 0.8 }),
    homes: { list: [CLASSIC], at: CLASSIC.id },
    shell: shell({ rail: 'bottom' }),
  }),
  preset('paper', 'Paper', 'Warm and dark, book letters, a still page and only the icons.', ['#D6B88A', '#8C6A3F'], {
    look: look({ ...own('#C49A6C', '#D6B88A', '#E8D5B0'), backdrop: 'warm', grid: false, readFont: 'app', appFont: 'serif', width: 'narrow', bg: bg({ kind: 'color', colors: ['#1A1612'], dim: 0 }), ink: '#EFE4D0', surface: '#211C17', solid: 1, blur: 0, round: 0.5 }),
    homes: homes(
      screen('home', 'Home', [
        ['title', 3, 2, 18, 3],
        ['ask', 3, 6, 18, 7, { card: 'solid' }],
        ['divider', 3, 14, 18, 1],
        ['threads', 3, 16, 9, 10, { card: 'clear' }],
        ['note', 13, 16, 8, 10, { card: 'solid' }],
      ]),
    ),
    shell: shell({ sidebar: 'hidden' }),
  }),
  preset('daylight', 'Daylight', 'Light mode: pale panels, a menu along the top.', ['#7C9CF5', '#F0A6C8'], {
    look: look({ mode: 'light', appFont: 'inter', readFont: 'app', enter: 'fade', ...own('#4F6BED', '#7C5CE0', '#D0518F'), grain: false, bg: bg({ kind: 'gradient', colors: ['#DCE6FA', '#F3EEF8', '#FBE7EC'], angle: 160, dim: 0 }), solid: 0.8, round: 1.2 }),
    homes: homes(
      screen('home', 'Home', [
        ['title', 2, 1, 13, 3],
        ['clock', 16, 1, 6, 3],
        ['ask', 2, 5, 13, 7],
        ['usage', 16, 5, 6, 7],
        ['pickup', 2, 13, 13, 11],
        ['note', 16, 13, 6, 11],
      ]),
    ),
    shell: shell({ sidebar: 'hidden', rail: 'top', names: true, composer: 'floating' }),
  }),
  preset('arcade', 'Arcade', 'A neon floor, hot pink and cyan. Loud on purpose.', ['#FF3DBB', '#22E5FF'], {
    look: look({ ...own('#FF3DBB', '#B45CFF', '#22E5FF'), appFont: 'oxanium', readFont: 'app', enter: 'zoom', hover: 'glow', flow: true, bubble: 'outline', replies: 'card', backdrop: 'black', grid: false, codeColors: 'vivid', bg: bg({ kind: 'live', live: 'grid', colors: ['#FF3DBB', '#22E5FF', '#1A0533'], speed: 1.2, dim: 0.2 }), ink: '#F6EBFF', surface: '#12081F', solid: 0.78, blur: 12, round: 0.4 }),
    homes: homes(
      screen('home', 'Home', [
        ['text', 1, 1, 10, 3, { opts: { text: 'PRESS START', size: 44, color: '#FFFFFF' } }],
        ['kip', 11, 0, 4, 5],
        ['clock', 16, 1, 7, 4],
        ['ask', 1, 6, 14, 7],
        ['timer', 16, 6, 7, 7],
        ['pickup', 1, 14, 14, 11],
        ['usage', 16, 14, 7, 5],
        ['profiles', 16, 20, 7, 5],
      ]),
    ),
    shell: shell({ sidebar: 'right', rail: 'top', names: true, panels: 'left' }),
  }),
  preset('olympus', 'Olympus', 'White marble and gold, columns at the sides, letters cut in stone.', ['#D9B45B', '#8A6A2A'], {
    look: look({ mode: 'light', ...own('#8F6A1E', '#B08A34', '#3F6290'), appFont: 'marcellus', readFont: 'app', readSize: 1.05, enter: 'fade', grid: false, grain: false, bubble: 'outline', bg: bg({ kind: 'live', live: 'marble', colors: ['#1C1914', '#C9C2B4', '#D9A93A'], speed: 0.6, dim: 0 }), ink: '#2A2418', surface: '#FBF9F4', solid: 0.82, blur: 14, round: 0.3 }),
    homes: homes(
      screen('home', 'Temple', [
        ['title', 5, 3, 14, 3, { opts: { align: 'center' } }],
        ['ask', 5, 7, 14, 7],
        ['actions', 5, 14, 14, 2],
        ['threads', 5, 17, 7, 10],
        ['note', 12, 17, 7, 10],
      ]),
    ),
    shell: shell({ sidebar: 'hidden', rail: 'top', names: true, composer: 'floating' }),
  }),
  preset('hanami', 'Hanami', 'An anime evening: a low sun, soft clouds, petals on the wind.', ['#FF8FB8', '#8E7BFF'], {
    look: look({ ...own('#FF7EB0', '#C08BFF', '#7CC4FF'), appFont: 'rounded', readFont: 'app', enter: 'rise', hover: 'grow', bubble: 'accent', backdrop: 'warm', grid: false, grain: false, codeColors: 'vivid', bg: bg({ kind: 'live', live: 'blossom', colors: ['#FF9DB5', '#9A6BC9', '#2B2568', '#FFD9A0'], speed: 0.9, dim: 0.15 }), ink: '#FFF3F8', surface: '#1C1430', solid: 0.72, blur: 18, round: 1.9 }),
    homes: homes(
      screen('home', 'Home', [
        ['title', 1, 1, 14, 3],
        ['kip', 18, 0, 4, 5],
        ['ask', 1, 5, 14, 7],
        ['actions', 1, 12, 14, 2],
        ['pickup', 1, 15, 14, 11],
        ['calendar', 16, 6, 7, 9],
      ]),
    ),
    shell: shell({ rail: 'bottom', names: true, composer: 'floating' }),
  }),
  preset('cyberpunk', 'Cyberpunk', 'Acid yellow and cyan over a city in the rain. Sharp corners.', ['#FCEE0A', '#00E5FF'], {
    look: look({ ...own('#FCEE0A', '#FFD000', '#00E5FF'), appFont: 'rajdhani', readFont: 'app', readSize: 1.05, enter: 'slide', hover: 'glow', pace: 1.5, bubble: 'outline', replies: 'card', backdrop: 'black', grid: false, codeColors: 'vivid', bg: bg({ kind: 'live', live: 'city', colors: ['#FCEE0A', '#00E5FF', '#FF2A5F', '#0B1A3A'], speed: 1, dim: 0.2 }), ink: '#F4FBFF', surface: '#0A0D16', solid: 0.82, blur: 8, round: 0 }),
    homes: homes(
      screen('home', 'Home', [
        ['text', 1, 0, 14, 3, { opts: { text: 'WAKE UP. SHIP IT.', size: 48, color: '#FCEE0A' } }],
        ['clock', 16, 0, 7, 4, { opts: { seconds: true } }],
        ['ask', 1, 4, 14, 7, { card: 'solid' }],
        ['status', 16, 5, 7, 4, { card: 'solid' }],
        ['limits', 16, 10, 7, 5, { card: 'solid' }],
        ['pickup', 1, 12, 14, 11, { card: 'solid' }],
        ['chart', 16, 16, 7, 7, { card: 'solid' }],
      ]),
    ),
    shell: shell({ rail: 'top', names: true }),
  }),
];

/**
 * What a new profile is made from. Text size, less motion and the bar's icons are the person's habits, not a look: they come along.
 * So no preset sets less motion itself: it would be taken for the person's, and hold for every profile made after it.
 */
export function startFrom(from: Profile | null, now: Live): Partial<Profile> {
  const was = cleanLook(now.look);
  const l = from?.look ?? DEFAULT_LOOK;
  return { ...from, look: { ...l, scale: was.scale, motion: was.motion === 'reduced' ? 'reduced' : l.motion }, ...(now.railPins ? { railPins: now.railPins } : {}) };
}
