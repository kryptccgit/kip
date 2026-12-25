import type { OwnCss } from '@shared/profile';
import { lookVars, useLookNow } from './look';

// The person's own CSS (Settings, Customize), on the main window only. It can restyle anything, with two things held:
// it reaches no address (cleanCssText), and what has [data-guard] (an approval card, the notice that brings the app's own
// look back) looks as the app draws it and stays in sight and pressable: its rules do not reach in there (fence), and a
// look now and then says whether the page around it still shows it.
export { safeLook, useSafeLook } from './look';

// ── What may be in it ──

/** Functions that take an address as plain text in quotes. */
const PICTURES = /image-set$|^image$/;
/** Everything else that may stand in a set of pictures: nothing in these can hold an address, or fetch one kept elsewhere. */
const HARMLESS = /^(type|(-webkit-)?(repeating-)?(linear|radial|conic)-gradient|rgba?|hsla?|hwb|lab|lch|oklab|oklch|color|color-mix|calc|min|max|clamp)$/;
/** One that takes an address. Any name that ends so counts: browsers differ in where a name begins (`u+1url(`). */
const ADDRESS = /(url|src)$/;
const HEXDIGIT = /[0-9a-f]/i;
const NAME = /[-\w\u0080-\uffff]/;

/** The character a backslash at `i` stands for, and where the text goes on. */
function escape(s: string, i: number): [string, number] {
  let j = i + 1;
  let hex = '';
  while (hex.length < 6 && j < s.length && HEXDIGIT.test(s[j])) hex += s[j++];
  if (!hex) return [s[j] ?? '', Math.min(s.length, j + 1)];
  if (/[ \t\n]/.test(s[j] ?? '')) j++;
  const n = parseInt(hex, 16);
  return [n && n <= 0x10ffff ? String.fromCodePoint(n) : '\ufffd', j];
}
/** A quoted text from its opening quote: what it says, and where it ends. */
function quoted(s: string, i: number): [string, number] {
  const q = s[i];
  let out = '';
  let j = i + 1;
  while (j < s.length && s[j] !== q && s[j] !== '\n') {
    if (s[j] !== '\\') out += s[j++];
    else if (s[j + 1] === '\n') j += 2;
    else {
      const [c, to] = escape(s, j);
      out += c;
      j = to;
    }
  }
  return [out, s[j] === q ? j + 1 : j];
}
/** A name (a property, a function, a word) with its escapes read. Empty when there is none here. */
function named(s: string, i: number): [string, number] {
  let out = '';
  let j = i;
  while (j < s.length) {
    if (NAME.test(s[j])) out += s[j++];
    else if (s[j] === '\\' && j + 1 < s.length && s[j + 1] !== '\n') {
      const [c, to] = escape(s, j);
      out += c;
      j = to;
    } else break;
  }
  return [out, j];
}
const comment = (s: string, i: number): number => {
  const end = s.indexOf('*/', i + 2);
  return end < 0 ? s.length : end + 2;
};
const DATA = /^[\s\u0000-\u001f]*data:/i;

/** A url( from just after its bracket: what it points at, and where it ends. Empty when more than an address is in it. */
function address(s: string, i: number): [string, number] {
  let j = i;
  // CSS's own spaces alone: before any other the browser reads a quote as part of the address.
  while (/[ \t\n]/.test(s[j] ?? '')) j++;
  if (s[j] === '"' || s[j] === "'") {
    const [text, to] = quoted(s, j);
    const end = closing(s, to);
    return [/^[ \t\n]*\)?$/.test(s.slice(to, end)) ? text : '', end];
  }
  let out = '';
  while (j < s.length && s[j] !== ')') {
    if (s[j] !== '\\') out += s[j++];
    else {
      const [c, to] = escape(s, j);
      out += c;
      j = to;
    }
  }
  return [out, Math.min(s.length, j + 1)];
}
/** Where a bracket opened just before `i` closes, quotes and comments skipped. */
function closing(s: string, i: number): number {
  let depth = 1;
  let j = i;
  while (j < s.length) {
    if (s[j] === '"' || s[j] === "'") j = quoted(s, j)[1];
    else if (s.startsWith('/*', j)) j = comment(s, j);
    else {
      const [name, to] = named(s, j);
      if (s[to] === '(' && ADDRESS.test(name.toLowerCase())) j = address(s, to + 1)[1];
      else if (to > j) j = to;
      else {
        if (s[j] === '(') depth++;
        if (s[j] === ')' && !--depth) return j + 1;
        j++;
      }
    }
  }
  return s.length;
}

/**
 * CSS with every way to an address outside taken out: @import whole, and any picture that is not written out as data:
 * becomes `none`. Read the way a browser reads it, letter by letter: `\75rl(` is a url( too, and `ur/**\/l(` is not.
 * Everything else comes back as it was, line for line.
 */
export function cleanCssText(text: string): string {
  let was = text.replace(/\r\n?|\f/g, '\n').replace(/\0/g, '\ufffd');
  // What is left must be clean read afresh too. Text that keeps changing was made to slip through.
  for (let n = 0; n < 8; n++) {
    const now = cleaned(was);
    if (now === was) return now;
    was = now;
  }
  return '';
}
function cleaned(s: string): string {
  let out = '';
  let i = 0;
  while (i < s.length) {
    const c = s[i];
    if (s.startsWith('/*', i)) {
      const to = comment(s, i);
      out += s.slice(i, to);
      // One left open would swallow what comes after it here, but not in the browser's count of lines.
      i = to;
    } else if (c === '"' || c === "'") {
      const to = quoted(s, i)[1];
      out += s.slice(i, to);
      i = to;
    } else if (c === '@') {
      const [name, to] = named(s, i + 1);
      if (name.toLowerCase() !== 'import') {
        out += s.slice(i, to);
        i = to;
        continue;
      }
      let j = to;
      while (j < s.length && s[j] !== ';' && s[j] !== '{' && s[j] !== '}') {
        if (s[j] === '"' || s[j] === "'") j = quoted(s, j)[1];
        else if (s.startsWith('/*', j)) j = comment(s, j);
        else if (s[j] === '\\') j = escape(s, j)[1];
        else {
          const [fn, after] = named(s, j);
          if (fn && s[after] === '(') j = ADDRESS.test(fn.toLowerCase()) ? address(s, after + 1)[1] : closing(s, after + 1);
          else j = fn ? after : j + 1;
        }
      }
      // A space in its place, or what stood on either side of it would become one word.
      out += ` ${s.slice(i, j).replace(/[^\n]/g, '')}`;
      i = s[j] === ';' ? j + 1 : j;
    } else if (NAME.test(c) || c === '\\') {
      const [name, to] = named(s, i);
      const fn = s[to] === '(' ? name.toLowerCase() : '';
      if (ADDRESS.test(fn)) {
        const [at, end] = address(s, to + 1);
        out += fn === 'url' && DATA.test(at) ? s.slice(i, end) : 'none';
        i = end;
      } else if (PICTURES.test(fn)) {
        const end = closing(s, to + 1);
        out += outside(s.slice(to + 1, end)) ? 'none' : s.slice(i, end);
        i = end;
      } else {
        // The guard's own layer can't be joined.
        out += name.toLowerCase() === LAYER ? `${LAYER}-own` : to > i ? s.slice(i, to) : c;
        i = Math.max(to, i + 1);
      }
    } else {
      out += c;
      i++;
    }
  }
  return out;
}
/** Whether what is inside a set of pictures reaches out: one that is not data:, or one named somewhere else. */
function outside(s: string): boolean {
  let i = 0;
  while (i < s.length) {
    if (s.startsWith('/*', i)) i = comment(s, i);
    else if (s[i] === '"' || s[i] === "'") {
      const [text, to] = quoted(s, i);
      if (!DATA.test(text)) return true;
      i = to;
    } else {
      const [name, to] = named(s, i);
      const fn = s[to] === '(' ? name.toLowerCase() : '';
      if (fn === 'url') {
        const [at, end] = address(s, to + 1);
        if (!DATA.test(at)) return true;
        i = end;
      } else if (fn === 'type') i = closing(s, to + 1);
      else if (fn && !HARMLESS.test(fn)) return true;
      else i = Math.max(to, i + 1);
    }
  }
  return false;
}

// ── What is wrong with it ──

interface Checks {
  /** Both answer whether the browser takes it. */
  selector(text: string): boolean;
  declaration(name: string, value: string): boolean;
}
const browser = (): Checks | undefined =>
  typeof CSS === 'undefined' || typeof document === 'undefined'
    ? undefined
    : {
        selector: (text) => {
          try {
            document.createDocumentFragment().querySelector(text);
            return true;
          } catch {
            return false;
          }
        },
        declaration: (name, value) => CSS.supports(name, value),
      };
/** Blocks whose own insides are not properties and rules on the page (steps of an animation, a font's description). */
const OPAQUE = /^@(-webkit-)?(keyframes|font-face|font-feature-values|font-palette-values|property|counter-style|page|view-transition|position-try|function)\b/i;

/**
 * What is wrong with some CSS, as sentences with a line number; the browser drops such parts without a word. Only what can
 * be told for certain: a value with var() in it is only known once it is used.
 */
export function cssProblems(text: string, ask: Checks | undefined = browser()): string[] {
  const s = text.replace(/\r\n?|\f/g, '\n');
  const out: string[] = [];
  const line = (at: number): number => s.slice(0, at).split('\n').length;
  const say = (at: number, what: string): void => void (out.length < 20 && out.push(`Line ${line(at)}: ${what}`));
  const short = (t: string): string => (t.length > 60 ? `${t.slice(0, 57)}...` : t);
  const open: Array<{ at: number; opaque: boolean }> = [];
  let start = 0;
  // The part being read, without its comments.
  let part = '';
  const begin = (at: number): void => {
    start = at;
    part = '';
  };
  const first = (): number => start + Math.max(0, s.slice(start).search(/\S/));
  const property = (): void => {
    const t = part.trim();
    if (!t || t.startsWith('@') || !open.length || open.at(-1)!.opaque) return;
    const m = /^([-\w]+)\s*:([^]*)$/.exec(t);
    if (!m) return say(first(), `"${short(t)}" is not a property and a value.`);
    const value = m[2].replace(/!\s*important\s*$/i, '').trim();
    if (m[1].startsWith('--') || !ask || /\b(var|env|attr|if)\(/i.test(value)) return;
    if (!ask.declaration(m[1], 'inherit')) say(first(), `"${m[1]}" is not a property the app knows.`);
    else if (!ask.declaration(m[1], value)) say(first(), `"${short(value)}" does not work for ${m[1]}.`);
  };
  let i = 0;
  while (i < s.length) {
    const c = s[i];
    if (s.startsWith('/*', i)) {
      if (s.indexOf('*/', i + 2) < 0) say(i, 'This comment is never closed.');
      const to = comment(s, i);
      // Kept as empty space, so a line's number is still right.
      if (!part.trim()) start = to;
      i = to;
    } else if (c === '"' || c === "'") {
      const to = quoted(s, i)[1];
      if (to - i < 2 || s[to - 1] !== c) say(i, 'This quote is never closed.');
      part += s.slice(i, to);
      i = to;
    } else if (c === '(') {
      const to = /url$/i.test(part) ? address(s, i + 1)[1] : closing(s, i + 1);
      if (s[to - 1] !== ')') say(i, 'This bracket is never closed.');
      part += s.slice(i, to);
      i = to;
    } else if (c === '\\') {
      const to = escape(s, i)[1];
      part += s.slice(i, to);
      i = to;
    } else if (c === '{') {
      const head = part.trim();
      const opaque = !!open.at(-1)?.opaque || OPAQUE.test(head);
      if (!head) say(i, 'There is nothing in front of this {.');
      else if (!head.startsWith('@') && !opaque && ask && !ask.selector(head)) say(first(), `"${short(head)}" does not name any part of the page.`);
      open.push({ at: i, opaque });
      begin(++i);
    } else if (c === '}') {
      property();
      if (!open.pop()) say(i, 'One } too many.');
      begin(++i);
    } else if (c === ';') {
      property();
      begin(++i);
    } else {
      part += c;
      i++;
    }
  }
  if (open.length) say(open.at(-1)!.at, 'This { is never closed.');
  else if (part.trim()) say(first(), `"${short(part.trim())}" has no { after it.`);
  return out;
}

// ── On the page ──

const LAYER = 'kip-guard';
/**
 * The person's CSS, kept from matching a guarded part or anything in it. In a scope a rule means what is below the page's
 * root; `:where(:scope, *)` in each has it mean the root as well, as it does outside one.
 */
function fence(sheet: CSSStyleSheet, text: string): void {
  const wrap = (body: string): void => sheet.replaceSync(`@scope (:root) to ([data-guard]) {${body}\n}`);
  wrap(text);
  if (sheet.cssRules.length !== 1) {
    // One } too many would end the scope early. Read on its own and written out again, every rule is closed.
    sheet.replaceSync(text);
    wrap([...sheet.cssRules].map((r) => r.cssText).join('\n'));
  }
  const each = (rules: CSSRuleList): void => {
    for (const r of rules) {
      if (r instanceof CSSStyleRule) r.selectorText = withRoot(r.selectorText);
      else if (r instanceof CSSScopeRule) continue;
      else if ('cssRules' in r && !(r instanceof CSSKeyframesRule)) each(r.cssRules as CSSRuleList);
    }
  };
  if (sheet.cssRules[0] instanceof CSSScopeRule) each(sheet.cssRules[0].cssRules);
}
/** A list of selectors in which each also means the scope's own root. One that names the scope already does. */
export function withRoot(selector: string): string {
  const parts: string[] = [];
  let from = 0;
  let depth = 0;
  let i = 0;
  while (i < selector.length) {
    const c = selector[i];
    if (c === '"' || c === "'") i = quoted(selector, i)[1];
    else if (c === '\\') i = escape(selector, i)[1];
    else {
      if (c === '(' || c === '[') depth++;
      if (c === ')' || c === ']') depth--;
      if (c === ',' && !depth) {
        parts.push(selector.slice(from, i));
        from = i + 1;
      }
      i++;
    }
  }
  parts.push(selector.slice(from));
  return parts
    .map((p) => {
      const t = p.trim();
      if (/&|:scope\b/.test(t)) return t;
      // The name of a tag comes first in a selector.
      const at = t[0] === '*' ? 1 : named(t, 0)[1];
      return `${t.slice(0, at)}:where(:scope, *)${t.slice(at)}`;
    })
    .join(', ');
}

// What a guarded part takes from the page around it is the app's own: the colours and fonts of the look, and plain text.
// !important in a layer beats !important outside one, and the first layer beats the later ones: this sheet goes first.
// Only there while the person's CSS is.
const guardText = (): string => `@layer ${LAYER} {
  [data-guard] {
    ${Object.entries(lookVars(useLookNow.getState().look, useLookNow.getState().light).vars).map(([name, value]) => `${name}: ${value} !important;`).join(' ')}
    visibility: visible !important; opacity: 1 !important; pointer-events: auto !important; clip-path: none !important; filter: none !important; max-height: none !important;
    font-family: var(--k-font-app) !important; font-style: normal !important; letter-spacing: normal !important; word-spacing: normal !important; text-indent: 0 !important; text-transform: none !important;
    -webkit-text-fill-color: currentcolor !important; -webkit-text-stroke: 0 !important; -webkit-text-security: none !important; text-shadow: none !important; direction: ltr !important; zoom: 1 !important;
  }
  [data-guard].glass-card { color: rgb(var(--k-ink)) !important; }
  [data-guard] :is(button, input, textarea, select, a, label) { visibility: visible !important; pointer-events: auto !important; }
}`;

const TRY = 'agent.cssTry';
const TRY_MS = 5000;
const mark = (on: boolean): void => {
  try {
    if (on) localStorage.setItem(TRY, '1');
    else localStorage.removeItem(TRY);
  } catch {
    /* storage is off: only the key and the watch below are left */
  }
  // Chromium writes it to disk seconds later, or a minute: a crash before that would find the mark missing, or still there.
  void window.krypt?.flushStorage?.()?.catch(() => undefined);
};
/** Whether the app went away within five seconds of the person's CSS going on, the last time it did. Asked once, at start. */
export function cssFailed(): boolean {
  try {
    const was = localStorage.getItem(TRY) === '1';
    mark(false);
    return was;
  } catch {
    return false;
  }
}

let own: CSSStyleSheet | null = null;
let guard: CSSStyleSheet | null = null;
let shown = '';
let trying: ReturnType<typeof setTimeout> | null = null;
/** The window has drawn itself with the CSS now on. */
let drawn = false;
/** Guarded parts out of reach: why, and whether it was asked if the CSS is to blame. */
let known = new WeakMap<Element, { why: Element | string; asked: boolean }>();
/** When it was last looked at whether a layer that lets the mouse through lies over a part. */
let looked = new WeakMap<Element, number>();

// The window closed or loaded again in good order: no fault of the CSS, unless nothing was ever drawn with it.
if (typeof window !== 'undefined') window.addEventListener('pagehide', () => (drawn || document.hidden) && mark(false));

/** Puts the person's CSS on the page, or takes it off: when it is switched off, empty, or the safe look is on. */
export function applyOwnCss(css: OwnCss | undefined, safe: boolean): void {
  const text = css?.on && !safe ? cleanCssText(css.text).trim() : '';
  if (text === shown) return;
  shown = text;
  if (trying) clearTimeout(trying);
  trying = null;
  if (!text) {
    mark(false);
    const mine = [own, guard];
    document.adoptedStyleSheets = document.adoptedStyleSheets.filter((x) => !mine.includes(x));
    return;
  }
  mark(true);
  trying = setTimeout(() => mark(false), TRY_MS);
  drawn = false;
  known = new WeakMap();
  looked = new WeakMap();
  requestAnimationFrame(() => requestAnimationFrame(() => (drawn = true)));
  if (!own || !guard) {
    own = new CSSStyleSheet();
    guard = new CSSStyleSheet();
    // The look is put on the page first, and the CSS after it.
    useLookNow.subscribe((s, was) => s.look !== was.look && guard!.replaceSync(guardText()));
  }
  guard.replaceSync(guardText());
  fence(own, text);
  if (!document.adoptedStyleSheets.includes(own)) document.adoptedStyleSheets = [...document.adoptedStyleSheets, guard, own];
}

/** How much a layer hides what is under it, 0 to 1. A pattern counts by its clearest colour: faint lines hide nothing. */
export function hides(st: { opacity: string; backgroundColor: string; backgroundImage: string }): number {
  const alpha = (c: string): number => {
    const a = /[,/]\s*([\d.]+%?)\s*\)$/.exec(c);
    return c === 'transparent' ? 0 : c.startsWith('rgb(') && !c.includes('/') ? 1 : a ? parseFloat(a[1]) / (a[1].endsWith('%') ? 100 : 1) : 1;
  };
  const image = st.backgroundImage;
  const stops = image.match(/\b(rgba?|hsla?|hwb|lab|lch|oklab|oklch|color)\([^()]*\)|\btransparent\b/g) ?? [];
  const drawing = !image || image === 'none' ? 0 : image.includes('url(') ? 1 : Math.min(1, ...stops.map(alpha));
  return Number(st.opacity) * Math.max(alpha(st.backgroundColor), drawing);
}
const HIDDEN = 0.6;

/**
 * Why nobody could see this and press it: a word, or what lies over it. Null when somebody could. Below or above the part
 * in view counts as reachable, of the window or of a list: it can be scrolled to.
 */
function lostTo(el: Element): Element | string | null {
  const r = el.getBoundingClientRect();
  if (r.width < 8 || r.height < 8 || r.right < 4 || r.left > innerWidth - 4) return 'size';
  if (!el.checkVisibility({ opacityProperty: true, visibilityProperty: true })) return 'hidden';
  let seen = 1;
  for (let a: Element | null = el; a; a = a.parentElement) {
    const st = getComputedStyle(a);
    seen *= Number(st.opacity);
    if (st.maskImage !== 'none') return 'mask';
    if (/url\(|(?:opacity|brightness|contrast)\(0(?:\.[0-3]\d*)?\)|blur\((?:[3-9]|\d\d)/.test(st.filter)) return 'filter';
  }
  if (seen < 0.3) return 'faint';
  // The app's text is sized by the page's own (rem), and all of it can be shrunk by a zoom or a scale.
  const wide = (el as HTMLElement).offsetWidth;
  const size = (e: Element): number => parseFloat(getComputedStyle(e).fontSize);
  if (Math.min(size(document.documentElement), size(el) || 16) * ((el as Element & { currentCSSZoom?: number }).currentCSSZoom ?? 1) * (wide ? Math.min(1, r.width / wide) : 1) < 8.5) return 'small';
  const [x, y] = [r.left + r.width / 2, r.top + r.height / 2];
  if (x < 0 || x > innerWidth || y < 0 || y > innerHeight) return null;
  for (let a = el.parentElement; a; a = a.parentElement) {
    const b = a.getBoundingClientRect();
    if ((y < b.top || y > b.bottom) && b.height > 40 && a.scrollHeight > a.clientHeight + 1 && /auto|scroll/.test(getComputedStyle(a).overflowY)) return null;
  }
  const top = document.elementFromPoint(x, y);
  return !top ? 'nothing' : el.contains(top) ? null : top;
}
/** A layer that hides a part from sight and lets the mouse through, which `elementFromPoint` passes over. */
function painted(el: Element): Element | null {
  const r = el.getBoundingClientRect();
  for (const over of document.elementsFromPoint(r.left + r.width / 2, r.top + r.height / 2)) {
    if (el.contains(over)) break;
    // A layer drawn before or after a part of the page is found as that part.
    const layers = ['::before', '::after'].map((p) => getComputedStyle(over, p)).filter((st) => st.content !== 'none' && /fixed|absolute/.test(st.position));
    if (!over.contains(el)) layers.push(getComputedStyle(over));
    if (layers.some((st) => hides(st) > HIDDEN)) return over;
  }
  return null;
}
let touch: CSSStyleSheet | null = null;
/** With every layer open to the mouse. A pass over the page's styles, so not often. */
function touching<T>(look: () => T): T {
  if (!touch) {
    touch = new CSSStyleSheet();
    touch.replaceSync('*, *::before, *::after { pointer-events: auto !important; }');
  }
  const sheets = [...document.adoptedStyleSheets];
  document.adoptedStyleSheets = [touch, ...sheets];
  try {
    return look();
  } finally {
    document.adoptedStyleSheets = sheets;
  }
}

/** What `look` answers with the person's CSS off. Nothing on the page moves for it. */
function without<T>(look: () => T): T {
  // The page can be shorter for that moment, which would leave every list in it scrolled to somewhere else.
  const at = [...document.querySelectorAll('*')].filter((e) => e.scrollTop || e.scrollLeft).map((e) => [e, e.scrollTop, e.scrollLeft] as const);
  own!.disabled = true;
  try {
    return look();
  } finally {
    own!.disabled = false;
    for (const [e, top, left] of at) {
      if (e.scrollTop !== top) e.scrollTop = top;
      if (e.scrollLeft !== left) e.scrollLeft = left;
    }
  }
}

const PAINTED_MS = 10_000;
/** The app's own things that lie over the page: what is under one waits its turn. */
const OVER = '[role="dialog"], [role="menu"], [role="listbox"], [role="tooltip"], [data-guard]';

/**
 * Looks now and then, while the person's CSS is on, whether it took a guarded part or the whole main pane out of reach
 * (its parent hidden, a layer drawn over everything). One is out of reach because of the CSS when it is back with the CSS
 * off. That is asked once for each reason, and not for what is over again a moment later: switching the CSS starts its
 * animations again. `page`: it was the pane.
 */
export function watchGuards(lost: (page: boolean) => void): () => void {
  const t = setInterval(() => {
    if (!shown || !own || document.hidden) return;
    const page = document.querySelector('main[data-veil]');
    const parts = [...(page ? [page] : []), ...document.querySelectorAll('[data-guard], [data-guard] button:enabled')];
    const why = new Map(parts.map((el) => [el, lostTo(el)]));
    const now = performance.now();
    const due = parts.filter((el) => !why.get(el) && now - (looked.get(el) ?? -Infinity) > PAINTED_MS);
    if (due.length)
      touching(() => {
        for (const el of due) {
          looked.set(el, now);
          why.set(el, painted(el));
        }
      });
    for (const el of parts) {
      const at = why.get(el);
      const was = known.get(el);
      if (!at) {
        // Seen again. What the mouse passes through is only known to be gone where it was looked for.
        if (was && (typeof was.why === 'string' || due.includes(el))) known.delete(el);
        continue;
      }
      if (was?.why === at && was.asked) continue;
      if (typeof at !== 'string' && at.closest(OVER)) continue;
      if (was?.why !== at) {
        known.set(el, { why: at, asked: false });
        looked.delete(el);
        continue;
      }
      was.asked = true;
      if (!without(() => lostTo(el) ?? touching(() => painted(el)))) return lost(el === page);
    }
  }, 1500);
  return () => clearInterval(t);
}
