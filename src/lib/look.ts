import { create } from 'zustand';
import { accentOf, asText, cleanLook, DEFAULT_LOOK, fitted, lightAccent, onPaper, type Backdrop, type LiveBackdrop, type Look, type LookFont } from '@shared/look';

// Puts a look (Settings, Appearance) on the page: CSS variables and a few classes on <html>. The stylesheet and the
// Tailwind colours read them (src/index.css, tailwind.config.js), so nothing else has to re-render. Runs in the main
// window and in Kip's island alike; the zoom is the main window's alone and is set in main.

const BACKDROP: Record<Look['backdrop'], { bg: string; void: string }> = {
  neutral: { bg: '#07070A', void: '#0A0A0F' },
  black: { bg: '#000000', void: '#000000' },
  cool: { bg: '#05070B', void: '#080A10' },
  warm: { bg: '#0A0807', void: '#0E0B0A' },
};
/** The same on a light page. */
const PAPER: Record<Look['backdrop'], { bg: string; void: string }> = {
  neutral: { bg: '#E9E9EE', void: '#EEEEF2' },
  black: { bg: '#FFFFFF', void: '#FFFFFF' },
  cool: { bg: '#E4EAF1', void: '#EAEFF5' },
  warm: { bg: '#F0EBE3', void: '#F4F0E9' },
};
const GLASS: Record<Look['glass'], { a: number; b: number; blur: number }> = {
  clear: { a: 0.6, b: 0.7, blur: 22 },
  normal: { a: 0.84, b: 0.9, blur: 16 },
  solid: { a: 0.97, b: 0.985, blur: 10 },
};
const CHAKRA = "'Chakra Petch', Inter, system-ui, -apple-system, sans-serif";
const SYSTEM = "'Segoe UI Variable Text', 'Segoe UI', system-ui, -apple-system, 'Helvetica Neue', sans-serif";
const MONO: Record<Look['codeFont'], string> = {
  jetbrains: "'JetBrains Mono', ui-monospace, monospace",
  fira: "'Fira Code', 'JetBrains Mono', ui-monospace, monospace",
  plex: "'IBM Plex Mono', 'JetBrains Mono', ui-monospace, monospace",
  spacemono: "'Space Mono', 'JetBrains Mono', ui-monospace, monospace",
  system: "'Cascadia Code', 'Cascadia Mono', Consolas, 'SF Mono', Menlo, ui-monospace, monospace",
};
/** Fonts for the whole app. Each ends in ones every system has, for the letters the ones that come with the app lack. */
const APP_FONT: Record<Exclude<LookFont, 'own'>, string> = {
  chakra: CHAKRA,
  system: SYSTEM,
  inter: `Inter, ${SYSTEM}`,
  grotesk: `'Space Grotesk', ${SYSTEM}`,
  outfit: `Outfit, ${SYSTEM}`,
  lora: "Lora, Georgia, Cambria, 'Noto Serif', serif",
  oxanium: `Oxanium, ${SYSTEM}`,
  marcellus: "Marcellus, Georgia, Cambria, 'Noto Serif', serif",
  rajdhani: `Rajdhani, ${SYSTEM}`,
  pixel: `'Pixelify Sans', ${SYSTEM}`,
  rounded: "ui-rounded, 'SF Pro Rounded', Nunito, 'Varela Round', 'Arial Rounded MT Bold', 'Segoe UI Variable Display', Candara, system-ui, sans-serif",
  serif: "ui-serif, 'New York', 'Iowan Old Style', 'Sitka Text', Georgia, Cambria, 'Noto Serif', serif",
  mono: MONO.jetbrains,
};
const WIDTH: Record<Look['width'], number> = { narrow: 720, normal: 860, wide: 1080 };

/**
 * Every dark surface as `r g b`: its shipped colour, and its share of the person's own panel colour. The shares keep the
 * same steps between them, and none is over 1, so nothing is brighter than the colour `cleanLook` found dark enough.
 */
const SURFACES: Record<string, [shipped: string, share: number]> = {
  '--k-card-1': ['20 20 24', 1],
  '--k-card-2': ['11 11 14', 0.6],
  '--k-tile-1': ['26 26 31', 1],
  '--k-tile-2': ['12 12 15', 0.62],
  '--k-chrome-1': ['15 15 18', 0.8],
  '--k-chrome-2': ['9 9 11', 0.5],
  '--k-modal-1': ['21 21 25', 0.95],
  '--k-modal-2': ['12 12 15', 0.6],
  '--k-hero-1': ['16 16 20', 0.85],
  '--k-hero-2': ['10 10 13', 0.55],
  '--k-well-1': ['4 3 10', 0.2],
  '--k-well-2': ['10 9 18', 0.4],
  '--k-well-3': ['14 12 24', 0.55],
  '--k-panel': ['17 17 26', 0.95],
  '--k-surface': ['20 20 25', 1],
};
/** The same surfaces on a light page: paper instead of black, wells a step darker instead of deeper. */
const LIGHT: Record<string, [shipped: string, share: number]> = {
  '--k-card-1': ['255 255 255', 1],
  '--k-card-2': ['249 249 251', 0.98],
  '--k-tile-1': ['255 255 255', 1],
  '--k-tile-2': ['248 248 251', 0.98],
  '--k-chrome-1': ['248 248 251', 0.97],
  '--k-chrome-2': ['243 243 247', 0.95],
  '--k-modal-1': ['253 253 254', 0.99],
  '--k-modal-2': ['247 247 250', 0.97],
  '--k-hero-1': ['253 253 254', 0.99],
  '--k-hero-2': ['247 247 250', 0.97],
  '--k-well-1': ['226 226 233', 0.88],
  '--k-well-2': ['232 232 238', 0.9],
  '--k-well-3': ['226 226 233', 0.88],
  '--k-panel': ['250 250 252', 0.98],
  '--k-surface': ['252 252 254', 0.99],
};
/** How solid each surface is, top and bottom of its gradient, when `solid` does not say. Cards themselves follow `glass`. */
const SOLID: Record<string, [string, string]> = { body: ['0.82', '0.88'], tile: ['0.66', '0.78'], chrome: ['0.78', '0.74'], hero: ['0.66', '0.74'] };

/** On a light page the see-through ones are more solid: a pale card that shows what is behind it only looks dirty. */
const SOLID_LIGHT: typeof SOLID = { body: ['0.9', '0.94'], tile: ['0.86', '0.9'], chrome: ['0.86', '0.86'], hero: ['0.88', '0.92'] };

const channels = (hex: string): number[] => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const rgb = (hex: string, share = 1): string => channels(hex).map((c) => Math.round(c * share)).join(' ');
const toward = (hex: string, to: number, share: number): string => channels(hex).map((c) => Math.round(c * (1 - share) + to * share)).join(' ');
const round2 = (n: number): number => Math.round(n * 100) / 100;

/** Everything a look sets on <html>. With the default look every value is the one written in index.css (tests/look.test.ts). */
export function lookVars(l: Look, light = false): { vars: Record<string, string>; classes: Record<string, boolean> } {
  const accent = accentOf(l);
  const { ink, surface } = fitted(l, light);
  const said = light ? accent.map(asText) : accent;
  const b = (light ? PAPER : BACKDROP)[l.backdrop];
  const g = GLASS[l.glass];
  const a1 = l.solid ?? g.a;
  const a2 = l.solid === undefined ? g.b : round2(Math.min(1, l.solid + 0.06));
  const card = (x: number, y: number): string => `linear-gradient(160deg, rgb(var(--k-card-1) / ${x}), rgb(var(--k-card-2) / ${y}))`;
  const app = l.appFont === 'own' ? (l.ownFont ? `'${l.ownFont}', ${CHAKRA}` : CHAKRA) : APP_FONT[l.appFont ?? 'chakra'];
  const vars: Record<string, string> = {
    '--k-a1': rgb(accent[0]),
    '--k-a2': rgb(accent[1]),
    '--k-a3': rgb(accent[2]),
    '--k-a2-hex': accent[1],
    // The accent as text: on a light page a darker one.
    '--k-t1': rgb(said[0]),
    '--k-t2': rgb(said[1]),
    '--k-t3': rgb(said[2]),
    // The plan limit rings: Krypt's own violet, or the accent of any other theme.
    '--k-ring': l.theme === DEFAULT_LOOK.theme ? '139 92 246' : rgb(accent[1]),
    '--k-bg': b.bg,
    '--k-void': b.void,
    '--k-ink': ink ? rgb(ink) : light ? '22 22 29' : '255 255 255',
    '--k-muted': light ? (ink ? toward(ink, 255, 0.3) : '82 82 94') : ink ? rgb(ink, 0.66) : '161 161 170',
    '--glass-frost-bg': card(a1, a2),
    // Menus and what else floats over the page: never so clear that the text under it reads through.
    '--glass-float-bg': l.solid === undefined ? card(a1, a2) : card(Math.max(0.94, a1), Math.max(0.96, a2)),
    '--k-blur': `${l.blur ?? g.blur}px`,
    '--k-blur-tile': `${l.blur ?? 14}px`,
    '--k-round': String(l.round ?? 1),
    '--k-font-app': app,
    '--k-font-read': l.readFont === 'app' ? app : APP_FONT[l.readFont],
    '--k-read-zoom': String(l.readSize ?? 1),
    '--k-font-mono': MONO[l.codeFont],
    '--k-read': `${WIDTH[l.width]}px`,
  };
  for (const [name, [shipped, share]] of Object.entries(light ? LIGHT : SURFACES)) vars[name] = surface ? rgb(surface, share) : shipped;
  for (const [name, [x, y]] of Object.entries(light ? SOLID_LIGHT : SOLID)) {
    vars[`--k-${name}-a1`] = l.solid === undefined ? x : String(a1);
    vars[`--k-${name}-a2`] = l.solid === undefined ? y : String(a2);
  }
  return {
    vars,
    classes: {
      'look-light': light,
      'accent-light': lightAccent(accent),
      'look-nogrid': !l.grid,
      'look-nograin': !l.grain,
      // A number for the corners replaces the switch.
      'look-tight': l.tight && l.round === undefined,
      'look-surface': !!l.surface,
      'code-vivid': l.codeColors === 'vivid',
      'code-plain': l.codeColors === 'plain',
      'bubble-accent': l.bubble === 'accent',
      'bubble-outline': l.bubble === 'outline',
      'bubble-plain': l.bubble === 'plain',
      'replies-card': l.replies === 'card',
      'hover-lift': l.hover === 'lift',
      'hover-grow': l.hover === 'grow',
      'hover-glow': l.hover === 'glow',
      'look-flow': !!l.flow,
    },
  };
}

/** How bright a moving backdrop gets, as a share of its brightest colour: measured on its frames, all but the brightest hundredth. */
const LIT: Record<LiveBackdrop, number> = { aurora: 0.9, mesh: 1.2, stars: 0.5, warp: 1.1, waves: 0.8, rain: 0.6, particles: 0.35, grid: 1, embers: 0.9, bubbles: 0.86, marble: 0.5, blossom: 1.05, city: 0.75 };
/** Those with small white lights, which stand between letters like dots and accents. */
const SPARKS = new Set<LiveBackdrop>(['stars', 'warp', 'rain', 'particles', 'embers']);
/** Brightest a surface may get, 0 to 255, with light text on it. */
const BRIGHTEST = 66;

/**
 * Roughly the brightest spot of a backdrop, 0 to 255, its dimming counted. A picture could be white anywhere. On a light
 * page it is the darkest spot that counts, from white: a moving one is shown turned over there (BackdropView.tsx).
 */
export function peakOf(bg: Backdrop, light = false): number {
  if (bg.kind === 'plain') return 0;
  const shine = (hex: string): number => {
    const [r, g, b] = channels(hex);
    return Math.sqrt(0.3 * r * r + 0.59 * g * g + 0.11 * b * b);
  };
  if (light && (bg.kind === 'color' || bg.kind === 'gradient')) return (255 - Math.min(...(bg.kind === 'color' ? bg.colors.slice(0, 1) : bg.colors).map((c) => shine(onPaper(c))))) * (1 - bg.dim);
  const top = bg.kind === 'image' || bg.kind === 'video' ? 255 : bg.kind === 'color' ? shine(bg.colors[0]) : Math.max(...bg.colors.map(shine)) * (bg.kind === 'live' ? LIT[bg.live] : 1);
  return Math.min(255, top) * (1 - bg.dim);
}

/**
 * What keeps text readable over the backdrop on screen: `--k-under`, a black layer (white on a light page) under the glass of cards (only as
 * strong as their see-through needs), and `--k-veil`, how dark the main column gets where text sits right on the
 * backdrop (.k-veil). An empty value takes the variable off, and the plain backdrop has neither.
 */
export function bgVars(l: Look, bg: Backdrop, light = false): Record<'--k-under' | '--k-veil', string> {
  if (bg.kind === 'plain') return { '--k-under': '', '--k-veil': '' };
  const peak = peakOf(bg, light);
  const wash = light ? '255 255 255' : '0 0 0';
  const a = l.solid ?? Math.min(GLASS[l.glass].a, 0.66);
  const through = a >= 1 ? 1 : (BRIGHTEST - 20 * a) / ((1 - a) * Math.max(1, peak));
  const under = round2(Math.max(0, 1 - through));
  // A picture or something that moves is busy whatever its brightness.
  const least = bg.kind === 'color' || bg.kind === 'gradient' ? 0 : bg.kind === 'live' && SPARKS.has(bg.live) ? 0.7 : 0.45;
  const veil = round2(Math.max(least, peak > BRIGHTEST ? (peak - BRIGHTEST) / (peak - 11) : 0));
  return { '--k-under': under ? `, linear-gradient(rgb(${wash} / ${under}), rgb(${wash} / ${under}))` : '', '--k-veil': veil ? String(veil) : '' };
}

/** The look on screen now, for the few parts drawn in code: the glass lenses and the backdrop. `still` is look-still, `light` the mode as it came out. */
export const useLookNow = create<{ look: Look; still: boolean; light: boolean }>(() => ({ look: DEFAULT_LOOK, still: false, light: false }));

/**
 * The safe look: the app as it ships, with the person's CSS off, over whatever is saved. For when a look or a line of CSS
 * made the app unusable. In memory only and never saved. The shell and the home screen read it too (useSafeLook).
 */
export const safeLook = create<{ on: boolean; set(on: boolean): void }>((set) => ({
  on: false,
  set: (on) => {
    set({ on });
    applyLook(wanted);
  },
}));
export const useSafeLook = (): boolean => safeLook((s) => s.on);

let lightQuery: MediaQueryList | null = null;
/** Whether a look comes out light here. The island hangs from the top of the screen like a notch, and is black like one. */
export const isLight = (l: Look): boolean => (typeof location === 'undefined' || location.hash !== '#island') && (l.mode === 'light' || (l.mode === 'system' && !!(lightQuery ??= matchMedia('(prefers-color-scheme: light)')).matches));

let reduceQuery: MediaQueryList | null = null;
/** The look last asked for, put back when the safe look goes. */
let wanted: unknown;
const syncMotion = (): void => {
  const { look, still: was } = useLookNow.getState();
  const still = look.motion === 'reduced' || (look.motion === 'system' && !!reduceQuery?.matches);
  document.documentElement.classList.toggle('look-still', still);
  if (still !== was) useLookNow.setState({ still });
};

let applied = '';
export function applyLook(raw: unknown): void {
  wanted = raw;
  const l = cleanLook(safeLook.getState().on ? undefined : raw);
  if (!reduceQuery && typeof matchMedia === 'function') {
    reduceQuery = matchMedia('(prefers-reduced-motion: reduce)');
    reduceQuery.addEventListener('change', syncMotion);
    lightQuery ??= matchMedia('(prefers-color-scheme: light)');
    lightQuery.addEventListener('change', () => applyLook(wanted));
  }
  // Every save of any setting comes through here: the same look again costs nothing.
  const light = isLight(l);
  const key = `${light}${JSON.stringify(l)}`;
  if (key === applied) return;
  applied = key;
  const root = document.documentElement;
  const { vars, classes } = lookVars(l, light);
  for (const [name, value] of Object.entries(vars)) root.style.setProperty(name, value);
  for (const [name, on] of Object.entries(classes)) root.classList.toggle(name, on);
  useLookNow.setState({ look: l, light });
  if (!location.hash) light ? localStorage.setItem('kip.light', '1') : localStorage.removeItem('kip.light');
  syncMotion();
}

/** Puts what the backdrop on screen asks of the glass and the main column on the page (GlassBackdrop.tsx). `home`: the home screen is showing. */
export function applyBackdrop(look: Look, bg: Backdrop, home: boolean): void {
  const root = document.documentElement;
  for (const [name, value] of Object.entries(bgVars(look, bg, isLight(look)))) root.style.setProperty(name, value);
  root.classList.toggle('look-bg', bg.kind !== 'plain');
  // Panes in the page's flow need no blur (index.css), unless they are so clear that its fine lines would show.
  root.classList.toggle('back-plain', bg.kind === 'plain' && (look.solid ?? GLASS[look.glass].a) >= 0.6);
  root.classList.toggle('look-home', home);
}

/** A CSS variable's value now, for the few places that need a colour in code (the terminal's cursor). */
export const lookVar = (name: string, unless: string): string => getComputedStyle(document.documentElement).getPropertyValue(name).trim() || unless;
