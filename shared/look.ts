// How the app looks (Settings, Appearance): one object in settings, applied in the window as CSS variables and a few
// classes on <html> (src/lib/look.ts), and as the main window's zoom (main.ts).
//
// Out of the box it is Krypt's look: dark, one gradient accent, glass over a near-black backdrop, no coloured glow.
// From there it is the person's: light or dark, a backdrop of their own, text and panel colours, glass, corners, fonts.
// Two things hold whatever is picked: text and panels stay apart enough to read (`fitted` moves a colour that does not
// go with the mode on screen), and the Krypt logo and wordmark keep the brand colours (`.text-krypt-brand`).

export type LookBackdrop = 'neutral' | 'black' | 'cool' | 'warm';
export type LookGlass = 'clear' | 'normal' | 'solid';
export type LookCode = 'muted' | 'vivid' | 'plain';
export type LookWidth = 'narrow' | 'normal' | 'wide';

/** Fonts for the app and for replies. All but `system`, `serif` and `own` come with it (public/fonts). */
export const LOOK_FONTS = ['chakra', 'system', 'inter', 'grotesk', 'outfit', 'rounded', 'lora', 'serif', 'oxanium', 'marcellus', 'rajdhani', 'pixel', 'mono', 'own'] as const;
export type LookFont = (typeof LOOK_FONTS)[number];
export const CODE_FONTS = ['jetbrains', 'fira', 'plex', 'spacemono', 'system'] as const;
export type CodeFont = (typeof CODE_FONTS)[number];
/** How a page and a new message come in, and what a button or card does under the pointer. */
export const ENTERS = ['none', 'fade', 'rise', 'slide', 'zoom', 'blur'] as const;
export const HOVERS = ['none', 'lift', 'grow', 'glow'] as const;
export const BUBBLES = ['glass', 'accent', 'outline', 'plain'] as const;

/** Moving backdrops drawn by the app (src/components/backdrops). */
export const LIVE_BACKDROPS = ['aurora', 'mesh', 'stars', 'warp', 'waves', 'rain', 'particles', 'grid', 'embers', 'bubbles', 'marble', 'blossom', 'city'] as const;
export type LiveBackdrop = (typeof LIVE_BACKDROPS)[number];
/** What is behind everything. `plain` is the app's own near-black. */
export interface Backdrop {
  kind: 'plain' | 'color' | 'gradient' | 'image' | 'video' | 'live';
  /** One to four, as #rrggbb: the colour, the gradient's stops, or what a moving one is drawn in. */
  colors: string[];
  /** A gradient's direction in degrees. */
  angle: number;
  /** A picture or video, by the name electron/backdrops.ts gave its copy. Never a path or an address. */
  file?: string;
  live: LiveBackdrop;
  /** A moving one's speed, and a video's: 1 is normal. */
  speed: number;
  fit: 'cover' | 'contain' | 'tile';
  /** Which part of a picture stays in sight, in percent. */
  x: number;
  y: number;
  /** Black over it, 0 to 0.9, so text reads. */
  dim: number;
  /** Blur in px. */
  blur: number;
}

export type LookMode = 'dark' | 'light' | 'system';

export interface Look {
  /** Light text on dark panels, the other way round, or as the computer is set. Missing: dark. */
  mode?: LookMode;
  /** A preset's id, or 'custom' for `accent`. */
  theme: string;
  /** Three colours, left to right, as #rrggbb. Used when `theme` is 'custom'. */
  accent?: [string, string, string];
  backdrop: LookBackdrop;
  /** The faint grid and the grain behind the glass. */
  grid: boolean;
  grain: boolean;
  /** How much the backdrop shows through a card. */
  glass: LookGlass;
  /** Tighter corners on cards, buttons and fields. */
  tight: boolean;
  /** The main window's zoom: everything, text and spacing alike. */
  scale: number;
  /** The font replies and your messages are set in. `app`: the app's own. */
  readFont: Exclude<LookFont, 'own'> | 'app';
  codeFont: CodeFont;
  codeColors: LookCode;
  /** How wide a conversation runs. */
  width: LookWidth;
  /** 'system' follows the computer's reduce-motion setting. */
  motion: 'full' | 'reduced' | 'system';
  /** What is behind everything. Missing: the app's own. */
  bg?: Backdrop;
  /** Behind an open thread, and behind the sidebar and the bar. Missing: the one behind everything. */
  threadBg?: Backdrop;
  barBg?: Backdrop;
  /** The colour text and lines are drawn in. Missing: white. */
  ink?: string;
  /** The colour cards and panels are tinted. Missing: the app's own near-black. */
  surface?: string;
  /** Finer than `glass`: how solid cards are (0.2 to 1) and how much they blur (0 to 40 px). Missing: `glass` decides. */
  solid?: number;
  blur?: number;
  /** Corners, as a share of the app's own: 0 square, 1 as shipped, 2 rounder. Missing: `tight` decides. */
  round?: number;
  /** The font of the app itself, and of replies when `readFont` is 'app'. `ownFont` names one installed on this computer. */
  appFont?: LookFont;
  ownFont?: string;
  /** Size of replies and the person's messages, as a share of the app's. */
  readSize?: number;
  /** The person's messages, and replies on a card of their own. Missing: glass, and none. */
  bubble?: (typeof BUBBLES)[number];
  replies?: 'plain' | 'card';
  /** Missing: none. `pace` is how fast `enter` goes: 1 as made, 2 twice as fast. */
  enter?: (typeof ENTERS)[number];
  hover?: (typeof HOVERS)[number];
  pace?: number;
  /** The accent moves through its three colours on the main buttons. */
  flow?: boolean;
}

export interface LookTheme {
  id: string;
  name: string;
  accent: [string, string, string];
}

/** The accents on offer. Each one is readable with white text on it, except where `light` says otherwise (it is worked out). */
export const THEMES: LookTheme[] = [
  { id: 'krypt', name: 'Krypt', accent: ['#6366F1', '#A855F7', '#EC4899'] },
  { id: 'violet', name: 'Violet', accent: ['#6D28D9', '#9333EA', '#C026D3'] },
  { id: 'tide', name: 'Tide', accent: ['#0284C7', '#2563EB', '#4F46E5'] },
  { id: 'moss', name: 'Moss', accent: ['#047857', '#0D9488', '#0369A1'] },
  { id: 'ember', name: 'Ember', accent: ['#C2410C', '#DC2626', '#BE123C'] },
  { id: 'rose', name: 'Rose', accent: ['#BE123C', '#DB2777', '#A21CAF'] },
  { id: 'graphite', name: 'Graphite', accent: ['#A1A1AA', '#D4D4D8', '#F4F4F5'] },
];

export const DEFAULT_LOOK: Look = {
  theme: 'krypt',
  backdrop: 'neutral',
  grid: true,
  grain: true,
  glass: 'normal',
  tight: false,
  scale: 1,
  readFont: 'chakra',
  codeFont: 'jetbrains',
  codeColors: 'muted',
  width: 'normal',
  motion: 'system',
};

export const PLAIN: Backdrop = { kind: 'plain', colors: ['#6366F1', '#A855F7', '#EC4899'], angle: 135, live: 'aurora', speed: 1, fit: 'cover', x: 50, y: 50, dim: 0.35, blur: 0 };

export const SCALES = [0.9, 1, 1.1, 1.25];

const HEX = /^#[0-9a-f]{6}$/i;
const pick = <T extends string>(v: unknown, of: readonly T[], unless: T): T => (typeof v === 'string' && (of as readonly string[]).includes(v) ? (v as T) : unless);

const num = (v: unknown, lo: number, hi: number, unless: number): number => (typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, Math.round(v * 100) / 100)) : unless);
const color = (v: unknown): string | undefined => (typeof v === 'string' && HEX.test(v) ? v.toUpperCase() : undefined);
/** A file name as backdrops.ts makes them: a hash and an ending. */
export const BACKDROP_FILE = /^[a-f0-9]{16,64}\.(png|jpg|jpeg|webp|gif|avif|mp4|webm)$/;

export function cleanBackdrop(raw: unknown): Backdrop {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const d = PLAIN;
  const colors = (Array.isArray(r.colors) ? r.colors : []).map(color).filter((c): c is string => !!c).slice(0, 4);
  const file = typeof r.file === 'string' && BACKDROP_FILE.test(r.file) ? r.file : undefined;
  const kind = pick(r.kind, ['plain', 'color', 'gradient', 'image', 'video', 'live'] as const, d.kind);
  return {
    // A picture whose file did not come along is no picture.
    kind: (kind === 'image' || kind === 'video') && !file ? 'plain' : kind,
    colors: colors.length ? colors : [...d.colors],
    angle: num(r.angle, 0, 360, d.angle),
    ...(file ? { file } : {}),
    live: pick(r.live, LIVE_BACKDROPS, d.live),
    speed: num(r.speed, 0.1, 3, d.speed),
    fit: pick(r.fit, ['cover', 'contain', 'tile'] as const, d.fit),
    x: num(r.x, 0, 100, d.x),
    y: num(r.y, 0, 100, d.y),
    dim: num(r.dim, 0, 0.9, d.dim),
    blur: num(r.blur, 0, 40, d.blur),
  };
}

/** The same colour the other way up: a dark blue becomes a pale one, and back. */
export const flip = (hex: string): string => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  const move = 255 - Math.max(r, g, b) - Math.min(r, g, b);
  return `#${[r, g, b].map((c) => (c + move).toString(16).padStart(2, '0')).join('')}`.toUpperCase();
};
/** The colours a backdrop is drawn in on a light page: the dark ones turned over, so dark text reads there. */
export const onPaper = (hex: string): string => {
  let c = lum(hex) < 0.3 ? flip(hex) : hex;
  for (let i = 0; i < 12 && lum(c) < 0.45; i++) c = mix(c, 255, 0.2);
  return c;
};

const mix = (hex: string, to: number, share: number): string => `#${[1, 3, 5].map((i) => Math.round(parseInt(hex.slice(i, i + 2), 16) * (1 - share) + to * share).toString(16).padStart(2, '0')).join('')}`.toUpperCase();
/** A panel colour light text still reads on (at most this bright), and a text colour that still reads on a panel. */
export const readable = {
  surface: (hex: string): string => {
    let c = hex;
    for (let i = 0; i < 20 && lum(c) > 0.045; i++) c = mix(c, 0, 0.15);
    return c;
  },
  ink: (hex: string): string => {
    let c = hex;
    for (let i = 0; i < 20 && lum(c) < 0.55; i++) c = mix(c, 255, 0.15);
    return c;
  },
};
/** The person's text and panel colours as they go with a light or a dark page. One picked for the other is turned over. */
export function fitted(look: Look, light: boolean): { ink?: string; surface?: string } {
  const { ink, surface } = look;
  if (!light) return { ...(ink ? { ink: readable.ink(lum(ink) < 0.18 ? flip(ink) : ink) } : {}), ...(surface ? { surface: readable.surface(lum(surface) > 0.4 ? flip(surface) : surface) } : {}) };
  const up = (hex: string): string => {
    let c = lum(hex) < 0.4 ? flip(hex) : hex;
    for (let i = 0; i < 30 && lum(c) < 0.8; i++) c = mix(c, 255, 0.15);
    return c;
  };
  const down = (hex: string): string => {
    let c = lum(hex) > 0.4 ? flip(hex) : hex;
    for (let i = 0; i < 30 && lum(c) > 0.03; i++) c = mix(c, 0, 0.15);
    return c;
  };
  return { ...(ink ? { ink: down(ink) } : {}), ...(surface ? { surface: up(surface) } : {}) };
}
/** A colour dark enough to be read as text on a light page. */
export function asText(hex: string): string {
  let c = hex;
  for (let i = 0; i < 30 && 1.05 / (lum(c) + 0.05) < 5.6; i++) c = mix(c, 0, 0.08);
  return c;
}

/** Only known values survive: a look pasted from someone else can hold nothing but colours and choices. */
export function cleanLook(raw: unknown): Look {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const d = DEFAULT_LOOK;
  const accent = Array.isArray(r.accent) && r.accent.length === 3 && r.accent.every((c) => typeof c === 'string' && HEX.test(c)) ? (r.accent.map((c: string) => c.toUpperCase()) as [string, string, string]) : undefined;
  const theme = r.theme === 'custom' && accent ? 'custom' : pick(r.theme, THEMES.map((t) => t.id), d.theme);
  const scale = typeof r.scale === 'number' && Number.isFinite(r.scale) ? Math.min(1.5, Math.max(0.8, Math.round(r.scale * 100) / 100)) : d.scale;
  const mode = r.mode === undefined ? undefined : pick(r.mode, ['dark', 'light', 'system'] as const, 'dark');
  // With a mode picked the colours are kept as they are, and fitted when they are drawn: there and back loses nothing.
  const [ink, surface] = [color(r.ink), color(r.surface)];
  return {
    ...(mode ? { mode } : {}),
    theme,
    ...(accent ? { accent } : {}),
    backdrop: pick(r.backdrop, ['neutral', 'black', 'cool', 'warm'] as const, d.backdrop),
    grid: typeof r.grid === 'boolean' ? r.grid : d.grid,
    grain: typeof r.grain === 'boolean' ? r.grain : d.grain,
    glass: pick(r.glass, ['clear', 'normal', 'solid'] as const, d.glass),
    tight: typeof r.tight === 'boolean' ? r.tight : d.tight,
    scale,
    readFont: pick(r.readFont, ['app', ...LOOK_FONTS.filter((f) => f !== 'own')] as const, d.readFont) as Look['readFont'],
    codeFont: pick(r.codeFont, CODE_FONTS, d.codeFont),
    codeColors: pick(r.codeColors, ['muted', 'vivid', 'plain'] as const, d.codeColors),
    width: pick(r.width, ['narrow', 'normal', 'wide'] as const, d.width),
    motion: pick(r.motion, ['full', 'reduced', 'system'] as const, d.motion),
    ...(r.bg && typeof r.bg === 'object' ? { bg: cleanBackdrop(r.bg) } : {}),
    ...(r.threadBg && typeof r.threadBg === 'object' ? { threadBg: cleanBackdrop(r.threadBg) } : {}),
    ...(r.barBg && typeof r.barBg === 'object' ? { barBg: cleanBackdrop(r.barBg) } : {}),
    ...(ink ? { ink: mode ? ink : readable.ink(ink) } : {}),
    ...(surface ? { surface: mode ? surface : readable.surface(surface) } : {}),
    ...(typeof r.solid === 'number' && Number.isFinite(r.solid) ? { solid: num(r.solid, 0.2, 1, 0.84) } : {}),
    ...(typeof r.blur === 'number' && Number.isFinite(r.blur) ? { blur: num(r.blur, 0, 40, 16) } : {}),
    ...(typeof r.round === 'number' && Number.isFinite(r.round) ? { round: num(r.round, 0, 2, 1) } : {}),
    ...(typeof r.appFont === 'string' ? { appFont: pick(r.appFont, LOOK_FONTS, 'chakra') } : {}),
    // Goes into a font-family between quotes: letters, digits, spaces and dashes only.
    ...(typeof r.ownFont === 'string' && /^[\p{L}\p{N}][\p{L}\p{N} _-]{0,59}$/u.test(r.ownFont.trim()) ? { ownFont: r.ownFont.trim() } : {}),
    ...(typeof r.readSize === 'number' && Number.isFinite(r.readSize) ? { readSize: num(r.readSize, 0.8, 1.5, 1) } : {}),
    ...(typeof r.bubble === 'string' ? { bubble: pick(r.bubble, BUBBLES, 'glass') } : {}),
    ...(typeof r.replies === 'string' ? { replies: pick(r.replies, ['plain', 'card'] as const, 'plain') } : {}),
    ...(typeof r.enter === 'string' ? { enter: pick(r.enter, ENTERS, 'none') } : {}),
    ...(typeof r.hover === 'string' ? { hover: pick(r.hover, HOVERS, 'none') } : {}),
    ...(typeof r.pace === 'number' && Number.isFinite(r.pace) ? { pace: num(r.pace, 0.4, 2.5, 1) } : {}),
    ...(typeof r.flow === 'boolean' ? { flow: r.flow } : {}),
  };
}

/** The three accent colours in use. */
export function accentOf(look: Look): [string, string, string] {
  if (look.theme === 'custom' && look.accent) return look.accent;
  return (THEMES.find((t) => t.id === look.theme) ?? THEMES[0]).accent;
}

const lum = (hex: string): number => {
  const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
};
/** White text on the accent reads worse than dark text: buttons on it switch to dark text. */
export const lightAccent = (accent: [string, string, string]): boolean => accent.reduce((n, c) => n + lum(c), 0) / 3 > 0.3;
/** The darkest of the three against the near-black backdrop: a contrast ratio. Under 3, accent text is hard to read. */
export const darkestOnBlack = (accent: [string, string, string]): number => Math.min(...accent.map((c) => (lum(c) + 0.05) / (0.003 + 0.05)));
