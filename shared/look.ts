// How the app looks (Settings, Appearance): one object in settings, applied in the window as CSS variables and a few
// classes on <html> (src/lib/look.ts), and as the main window's zoom (main.ts).
//
// Within Krypt's look on purpose: always dark, one gradient accent, glass over a near-black backdrop, no coloured
// glow. A theme changes the accent and the tone of the black; the Krypt logo and wordmark keep the brand colours
// whatever is picked (`.text-krypt-brand`).

export type LookBackdrop = 'neutral' | 'black' | 'cool' | 'warm';
export type LookGlass = 'clear' | 'normal' | 'solid';
export type LookCode = 'muted' | 'vivid' | 'plain';
export type LookWidth = 'narrow' | 'normal' | 'wide';

export interface Look {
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
  /** The font replies and your messages are set in. The rest of the app stays in Chakra Petch. */
  readFont: 'chakra' | 'system';
  codeFont: 'jetbrains' | 'system';
  codeColors: LookCode;
  /** How wide a conversation runs. */
  width: LookWidth;
  /** 'system' follows the computer's reduce-motion setting. */
  motion: 'full' | 'reduced' | 'system';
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

export const SCALES = [0.9, 1, 1.1, 1.25];

const HEX = /^#[0-9a-f]{6}$/i;
const pick = <T extends string>(v: unknown, of: readonly T[], unless: T): T => (typeof v === 'string' && (of as readonly string[]).includes(v) ? (v as T) : unless);

/** Only known values survive: a look pasted from someone else can hold nothing but colours and choices. */
export function cleanLook(raw: unknown): Look {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const d = DEFAULT_LOOK;
  const accent = Array.isArray(r.accent) && r.accent.length === 3 && r.accent.every((c) => typeof c === 'string' && HEX.test(c)) ? (r.accent.map((c: string) => c.toUpperCase()) as [string, string, string]) : undefined;
  const theme = r.theme === 'custom' && accent ? 'custom' : pick(r.theme, THEMES.map((t) => t.id), d.theme);
  const scale = typeof r.scale === 'number' && Number.isFinite(r.scale) ? Math.min(1.5, Math.max(0.8, Math.round(r.scale * 100) / 100)) : d.scale;
  return {
    theme,
    ...(accent ? { accent } : {}),
    backdrop: pick(r.backdrop, ['neutral', 'black', 'cool', 'warm'] as const, d.backdrop),
    grid: typeof r.grid === 'boolean' ? r.grid : d.grid,
    grain: typeof r.grain === 'boolean' ? r.grain : d.grain,
    glass: pick(r.glass, ['clear', 'normal', 'solid'] as const, d.glass),
    tight: typeof r.tight === 'boolean' ? r.tight : d.tight,
    scale,
    readFont: pick(r.readFont, ['chakra', 'system'] as const, d.readFont),
    codeFont: pick(r.codeFont, ['jetbrains', 'system'] as const, d.codeFont),
    codeColors: pick(r.codeColors, ['muted', 'vivid', 'plain'] as const, d.codeColors),
    width: pick(r.width, ['narrow', 'normal', 'wide'] as const, d.width),
    motion: pick(r.motion, ['full', 'reduced', 'system'] as const, d.motion),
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
