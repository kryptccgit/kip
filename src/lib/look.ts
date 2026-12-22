import { accentOf, cleanLook, lightAccent, type Look } from '@shared/look';

// Puts a look (Settings, Appearance) on the page: CSS variables and a few classes on <html>. The stylesheet and the
// Tailwind colours read them (src/index.css, tailwind.config.js), so nothing else has to re-render. Runs in the main
// window and in Kip's island alike; the zoom is the main window's alone and is set in main.

const BACKDROP: Record<Look['backdrop'], { bg: string; void: string }> = {
  neutral: { bg: '#07070A', void: '#0A0A0F' },
  black: { bg: '#000000', void: '#000000' },
  cool: { bg: '#05070B', void: '#080A10' },
  warm: { bg: '#0A0807', void: '#0E0B0A' },
};
const GLASS: Record<Look['glass'], { a: number; b: number; blur: number }> = {
  clear: { a: 0.6, b: 0.7, blur: 22 },
  normal: { a: 0.84, b: 0.9, blur: 16 },
  solid: { a: 0.97, b: 0.985, blur: 10 },
};
const FONT = {
  chakra: "'Chakra Petch', Inter, system-ui, -apple-system, sans-serif",
  system: "'Segoe UI Variable Text', 'Segoe UI', system-ui, -apple-system, 'Helvetica Neue', sans-serif",
};
const MONO = {
  jetbrains: "'JetBrains Mono', ui-monospace, monospace",
  system: "'Cascadia Code', 'Cascadia Mono', Consolas, 'SF Mono', Menlo, ui-monospace, monospace",
};
const WIDTH: Record<Look['width'], number> = { narrow: 720, normal: 860, wide: 1080 };

const rgb = (hex: string): string => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)).join(' ');

let reduceQuery: MediaQueryList | null = null;
let current: Look | null = null;
const syncMotion = (): void => {
  const l = current;
  if (!l) return;
  const still = l.motion === 'reduced' || (l.motion === 'system' && !!reduceQuery?.matches);
  document.documentElement.classList.toggle('look-still', still);
};

export function applyLook(raw: unknown): void {
  const l = cleanLook(raw);
  current = l;
  const root = document.documentElement;
  const v = (name: string, value: string): void => root.style.setProperty(name, value);
  const accent = accentOf(l);
  v('--k-a1', rgb(accent[0]));
  v('--k-a2', rgb(accent[1]));
  v('--k-a3', rgb(accent[2]));
  v('--k-a2-hex', accent[1]);
  const b = BACKDROP[l.backdrop];
  v('--k-bg', b.bg);
  v('--k-void', b.void);
  const g = GLASS[l.glass];
  v('--glass-frost-bg', `linear-gradient(160deg, rgba(20, 20, 24, ${g.a}), rgba(11, 11, 14, ${g.b}))`);
  v('--k-blur', `${g.blur}px`);
  v('--k-font-read', FONT[l.readFont]);
  v('--k-font-mono', MONO[l.codeFont]);
  v('--k-read', `${WIDTH[l.width]}px`);
  const c = root.classList;
  c.toggle('accent-light', lightAccent(accent));
  c.toggle('look-nogrid', !l.grid);
  c.toggle('look-nograin', !l.grain);
  c.toggle('look-tight', l.tight);
  c.toggle('code-vivid', l.codeColors === 'vivid');
  c.toggle('code-plain', l.codeColors === 'plain');
  if (!reduceQuery && typeof matchMedia === 'function') {
    reduceQuery = matchMedia('(prefers-reduced-motion: reduce)');
    reduceQuery.addEventListener('change', syncMotion);
  }
  syncMotion();
}

/** A CSS variable's value now, for the few places that need a colour in code (the terminal's cursor). */
export const lookVar = (name: string, unless: string): string => getComputedStyle(document.documentElement).getPropertyValue(name).trim() || unless;
