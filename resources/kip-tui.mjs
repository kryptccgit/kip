// The chat `kip` opens in a terminal: a box to type in, replies drawn as they come, approvals, pickers. What is finished
// goes into the terminal's own scrollback; only the last few lines (the reply being written, the box) are redrawn.
// Kip Agent copies this file next to kip.mjs. No packages: node alone, or Kip Agent's own runtime.

import { spawn, execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// ── Text ──────────────────────────────────────────────────────────────────

/** What an agent wrote may hold terminal codes: they would move the cursor or change the title. */
export const clean = (s) => String(s ?? '').replace(/\r\n?/g, '\n').replace(/\x1b\[[0-9;?]*[ -/]*[@-~]/g, '').replace(/\t/g, '    ').replace(/[\u0000-\u0009\u000b-\u001f\u007f-\u009f\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, '');

const seg = new Intl.Segmenter(undefined, { granularity: 'grapheme' });
export const graphemes = (s) => (/^[\x20-\x7e]*$/.test(s) ? [...s] : [...seg.segment(s)].map((x) => x.segment));
const wide = (c) => (c >= 0x1100 && c <= 0x115f) || (c >= 0x2e80 && c <= 0x303e) || (c >= 0x3041 && c <= 0xa4cf) || (c >= 0xac00 && c <= 0xd7a3) || (c >= 0xf900 && c <= 0xfaff) || (c >= 0xfe30 && c <= 0xfe6f) || (c >= 0xff00 && c <= 0xff60) || (c >= 0xffe0 && c <= 0xffe6) || (c >= 0x1f300 && c <= 0x1f64f) || (c >= 0x1f680 && c <= 0x1f6ff) || (c >= 0x1f900 && c <= 0x1faff) || (c >= 0x20000 && c <= 0x3fffd);
const gw = (g) => {
  const c = g.codePointAt(0);
  if (c < 0x20 || (c >= 0x300 && c <= 0x36f) || c === 0x200b || c === 0x200d || c === 0xfeff) return 0;
  return wide(c) || (g.length > 1 && /\ufe0f|\p{Emoji_Modifier}|\u200d/u.test(g)) || (/\p{Emoji_Presentation}/u.test(g)) ? 2 : 1;
};
export const width = (s) => (/^[\x20-\x7e]*$/.test(s) ? s.length : graphemes(s).reduce((n, g) => n + gw(g), 0));
export function cut(s, max) {
  if (width(s) <= max) return s;
  let out = '';
  let n = 0;
  for (const g of graphemes(s)) {
    if (n + gw(g) > max - 1) break;
    out += g;
    n += gw(g);
  }
  return `${out}…`;
}

// A line is spans: [text, style]. A style is terminal colour codes ("1;36"), '' for none.
let colors = true;
export const paint = (spans) => spans.map(([t, s]) => (s && colors && t ? `\x1b[${s}m${t}\x1b[0m` : t)).join('');
const size = (spans) => spans.reduce((n, [t]) => n + width(t), 0);
const st = (...s) => s.filter(Boolean).join(';');
export const C = { dim: '2', bold: '1', red: '31', green: '32', yellow: '33', blue: '34', cyan: '36', magenta: '35', accent: '35', accent2: '35' };

const lum = ([r, g, b]) => [r, g, b].map((v) => v / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)).reduce((n, v, i) => n + v * [0.2126, 0.7152, 0.0722][i], 0);
export const contrast = (a, b) => (Math.max(lum(a), lum(b)) + 0.05) / (Math.min(lum(a), lum(b)) + 0.05);
/** A colour as this background can show it: darker on white, lighter on black, until it reads. */
export function readable(rgb, bg) {
  const to = lum(bg) > 0.35 ? 0 : 255;
  let c = rgb;
  for (let i = 1; i <= 20 && contrast(c, bg) < 4.5; i++) c = rgb.map((v) => Math.round(v + (to - v) * (i / 20)));
  return c;
}
/** What a terminal answers when asked for its background: "11;rgb:ffff/ffff/ffff". */
export function background(osc) {
  const m = /^11;rgba?:([\da-f]{2,4})\/([\da-f]{2,4})\/([\da-f]{2,4})/i.exec(osc);
  return m ? m.slice(1).map((x) => parseInt(x.slice(0, 2), 16)) : null;
}

/** Break spans into lines of at most `cols`, at spaces where there is one. `first` and `rest` go before the lines. */
export function wrap(spans, cols, first = [], rest = first.map(([t, s]) => [' '.repeat(width(t)), s])) {
  const out = [];
  let line = [...first];
  let room = Math.max(4, cols - size(first));
  let left = room;
  const push = (t, s) => {
    const l = line[line.length - 1];
    if (l && l[1] === s && line.length > first.length) l[0] += t;
    else line.push([t, s]);
  };
  const next = () => {
    out.push(line);
    line = rest.map((x) => [...x]);
    room = Math.max(4, cols - size(rest));
    left = room;
  };
  // A word may change style halfway ("**why**,"): it moves down whole.
  const words = [];
  for (const [t, s] of spans) {
    for (const part of t.split(/(\n| +)/)) {
      if (!part) continue;
      const last = words[words.length - 1];
      if (part === '\n' || part[0] === ' ') words.push({ gap: part, s });
      else if (last && !last.gap) last.parts.push([part, s]);
      else words.push({ parts: [[part, s]] });
    }
  }
  for (const x of words) {
    if (x.gap === '\n') {
      next();
      continue;
    }
    const w = x.gap ? x.gap.length : size(x.parts);
    if (x.gap) {
      if (w <= left) {
        push(x.gap, x.s);
        left -= w;
      } else next();
      continue;
    }
    if (w > left && left < room) {
      // The spaces before a word that moves down stay behind.
      const l = line[line.length - 1];
      l[0] = l[0].replace(/ +$/, '');
      next();
    }
    for (const [t, s] of x.parts) {
      if (w <= room) push(t, s);
      else {
        for (const g of graphemes(t)) {
          if (gw(g) > left) next();
          push(g, s);
          left -= gw(g);
        }
      }
    }
    if (w <= room) left -= w;
  }
  out.push(line);
  return out;
}
export const lines = (spans, cols, first, rest) => wrap(spans, cols, first, rest).map(paint);

// ── Markdown ──────────────────────────────────────────────────────────────

export function inline(s, base = '') {
  const out = [];
  const re = /(`+)([^`]|[^`][\s\S]*?[^`])\1(?!`)|\*\*(?=\S)([\s\S]*?\S)\*\*|__(?=\S)([\s\S]*?\S)__|(?<![\w*])\*(?=[^\s*])([^*\n]*?[^\s*])\*(?!\w)|(?<!\w)_(?=[^\s_])([^_\n]*?[^\s_])_(?!\w)|~~(?=\S)([\s\S]*?\S)~~|!?\[([^\]\n]*)\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g;
  let at = 0;
  for (let m; (m = re.exec(s)); at = re.lastIndex) {
    if (m.index > at) out.push([s.slice(at, m.index), base]);
    if (m[2] !== undefined) out.push([m[2], st(base, C.accent2)]);
    else if (m[3] ?? m[4]) out.push(...inline(m[3] ?? m[4], st(base, C.bold)));
    else if (m[5] ?? m[6]) out.push(...inline(m[5] ?? m[6], st(base, '3')));
    else if (m[7]) out.push(...inline(m[7], st(base, '9')));
    else {
      out.push([m[8] || m[9], st(base, '4')]);
      if (m[8] && m[8] !== m[9] && !m[9].startsWith('#')) out.push([` (${m[9]})`, st(base, C.dim)]);
    }
  }
  if (at < s.length) out.push([s.slice(at), base]);
  return out.map(([t, x]) => [t.replace(/\\([\\`*_{}[\]()#+.!|<>~-])/g, '$1'), x]);
}

const WORDS = new Set('abstract as async await bool break case catch char class const continue def default del do double elif else end enum except export extends extern false False final finally float fn for from func function if impl implements import in int interface is lambda let long match mod module mut namespace new nil None not null or package pass private protected pub public raise return self static struct super switch this throw trait true True try type typeof undefined union unsafe use using var void where while with yield echo fi then done local select insert update delete create table SELECT FROM WHERE INSERT UPDATE DELETE CREATE TABLE JOIN AND OR NOT NULL'.split(' '));
/** One line of code in a few colours: comments, strings, numbers, the words most languages share. */
export function code(l, lang = '') {
  if (/^(text|txt|plain|markdown|md|log|output)$/i.test(lang)) return [[l, '']];
  if (/^(diff|patch)$/i.test(lang)) return [[l, l[0] === '+' ? C.green : l[0] === '-' ? C.red : l.startsWith('@@') ? C.cyan : '']];
  const out = [];
  const hash = /^(py|python|sh|bash|shell|zsh|ps1|powershell|rb|ruby|ya?ml|toml|ini|r|perl|make|dockerfile|)$/i.test(lang);
  const re = new RegExp(`(\\/\\/.*$|\\/\\*.*?(?:\\*\\/|$)${hash ? '|(?<=^|\\s)#.*$' : ''}${/sql|lua/i.test(lang) ? '|--.*$' : ''})|("(?:\\\\.|[^"\\\\])*"?|'(?:\\\\.|[^'\\\\])*'|\`(?:\\\\.|[^\`\\\\])*\`?)|\\b(\\d[\\d_.xa-fA-F]*)\\b|([A-Za-z_$][\\w$]*)(?=(\\s*\\()?)`, 'g');
  let at = 0;
  for (let m; (m = re.exec(l)); at = re.lastIndex) {
    if (m.index > at) out.push([l.slice(at, m.index), '']);
    out.push([m[0], m[1] ? C.dim : m[2] ? C.green : m[3] ? C.yellow : WORDS.has(m[4]) ? C.magenta : m[5] ? C.blue : '']);
  }
  if (at < l.length) out.push([l.slice(at), '']);
  return out;
}

const cells = (l) => l.trim().replace(/^\||(?<!\\)\|$/g, '').split(/(?<!\\)\|/).map((c) => c.trim().replace(/\\\|/g, '|'));
function table(rows, cols) {
  const head = cells(rows[0]);
  const body = rows.slice(2).map(cells);
  const n = head.length;
  const all = [head, ...body].map((r) => Array.from({ length: n }, (_, i) => inline(r[i] ?? '')));
  const want = Array.from({ length: n }, (_, i) => Math.max(3, ...all.map((r) => size(r[i]))));
  const room = cols - (3 * n + 1);
  // Too wide: the widest columns give way first.
  while (want.reduce((a, b) => a + b, 0) > room && Math.max(...want) > 6) want[want.indexOf(Math.max(...want))]--;
  const bar = (l, m, r) => paint([[l + want.map((w) => '─'.repeat(w + 2)).join(m) + r, C.dim]]);
  const out = [bar('┌', '┬', '┐')];
  all.forEach((r, ri) => {
    const parts = r.map((c, i) => wrap(ri ? c : c.map(([t, s]) => [t, st(C.bold, s)]), want[i]));
    for (let k = 0; k < Math.max(...parts.map((p) => p.length)); k++) {
      out.push(paint([['│', C.dim], ...parts.flatMap((p, i) => [[' ', ''], ...(p[k] ?? []), [' '.repeat(Math.max(0, want[i] - size(p[k] ?? []))) + ' ', ''], ['│', C.dim]])]));
    }
    if (!ri) out.push(bar('├', '┼', '┤'));
  });
  return [...out, bar('└', '┴', '┘')];
}

/** Markdown as finished lines, at most `cols` wide. */
export function markdown(text, cols) {
  const out = [];
  const src = text.split('\n');
  for (let i = 0; i < src.length; i++) {
    const l = src[i];
    const fence = /^(\s*)(`{3,}|~{3,})\s*([\w+#.-]*)/.exec(l);
    if (fence) {
      const end = new RegExp(`^\\s*${fence[2][0]}{${fence[2].length},}\\s*$`);
      for (i++; i < src.length && !end.test(src[i]); i++) out.push(...lines(code(src[i].startsWith(fence[1]) ? src[i].slice(fence[1].length) : src[i], fence[3]), cols, [['  ', '']], [['  ', '']]));
      continue;
    }
    if (!l.trim()) {
      if (out.length && out[out.length - 1] !== '') out.push('');
      continue;
    }
    let m = /^\s{0,3}(#{1,6})\s+(.*?)\s*#*\s*$/.exec(l);
    if (m) {
      out.push(...lines(inline(m[2], st(C.bold, m[1].length < 3 ? C.accent : '')), cols));
      continue;
    }
    if (/^\s{0,3}([-*_])(\s*\1){2,}\s*$/.test(l)) {
      out.push(paint([['─'.repeat(Math.min(cols, 40)), C.dim]]));
      continue;
    }
    if (l.includes('|') && /^\s*\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?\s*$/.test(src[i + 1] ?? '') && (src[i + 1] ?? '').includes('-') && cells(l).length === cells(src[i + 1]).length && cells(l).length > 1) {
      let j = i + 2;
      while (j < src.length && src[j].includes('|') && src[j].trim()) j++;
      out.push(...table(src.slice(i, j), cols));
      i = j - 1;
      continue;
    }
    m = /^(\s*)([-*+]|\d{1,9}[.)])\s+(?:\[([ xX])\]\s+)?(.*)$/.exec(l);
    if (m) {
      const mark = m[3] !== undefined ? (m[3] === ' ' ? '☐' : '☑') : /\d/.test(m[2]) ? m[2] : '•';
      out.push(...lines(inline(m[4]), cols, [[' '.repeat(Math.min(m[1].length, 12)), ''], [`${mark} `, C.accent]]));
      continue;
    }
    m = /^\s{0,3}>\s?(.*)$/.exec(l);
    if (m) {
      out.push(...lines(inline(m[1], C.dim), cols, [['│ ', C.accent]], [['│ ', C.accent]]));
      continue;
    }
    const lead = /^ */.exec(l)[0].slice(0, 12);
    out.push(...lines(inline(l.trim()), cols, lead ? [[lead, '']] : []));
  }
  while (out[out.length - 1] === '') out.pop();
  return out;
}

/** How much of a reply still being written is finished for good: up to the last empty line that is not inside a code block. */
export function settled(text) {
  let at = 0;
  let safe = 0;
  let fence = '';
  for (const l of text.split('\n')) {
    const next = at + l.length + 1;
    if (next > text.length) break;
    const m = /^\s*(`{3,}|~{3,})(.*)$/.exec(l);
    if (fence) {
      if (m && m[1][0] === fence[0] && m[1].length >= fence.length && !m[2].trim()) {
        fence = '';
        safe = next;
      }
    } else if (m) fence = m[1];
    else if (!l.trim()) safe = next;
    at = next;
  }
  return safe;
}

/** Where a long piece without an empty line may be cut already: not in a table. `open` is the code block it is cut inside of. */
export function early(text, keep = 8) {
  const ls = text.split('\n');
  let fence = '';
  let open = '';
  let at = 0;
  let best = { n: 0, open: '' };
  for (let i = 0; i < ls.length - keep; i++) {
    const m = /^\s*(`{3,}|~{3,})(.*)$/.exec(ls[i]);
    if (fence) {
      if (m && m[1][0] === fence[0] && m[1].length >= fence.length && !m[2].trim()) fence = '';
    } else if (m) [fence, open] = [m[1], ls[i]];
    at += ls[i].length + 1;
    if (fence || !(ls[i].includes('|') || ls[i + 1].includes('|'))) best = { n: at, open: fence ? open : '' };
  }
  return best;
}

// ── Keys ──────────────────────────────────────────────────────────────────

const NAMED = { A: 'up', B: 'down', C: 'right', D: 'left', H: 'home', F: 'end', Z: 'backtab' };
const TILDE = { 1: 'home', 3: 'delete', 4: 'end', 5: 'pageup', 6: 'pagedown', 7: 'home', 8: 'end' };
/** Bytes from the terminal as keys: {name, ctrl, alt, shift} or {text}, and {paste}. `rest` is a code that is not whole yet. */
export function keysIn(buf) {
  const out = [];
  let i = 0;
  while (i < buf.length) {
    if (buf.startsWith('\x1b[200~', i)) {
      const end = buf.indexOf('\x1b[201~', i);
      if (end < 0) return { keys: out, rest: buf.slice(i) };
      out.push({ paste: buf.slice(i + 6, end).replace(/\r\n?/g, '\n') });
      i = end + 6;
      continue;
    }
    const c = buf[i];
    if (c === '\x1b') {
      const s = buf.slice(i);
      let m = /^\x1b\[(?:(\d+)(?:;(\d+))?(?:;[\d:]+)?)?([A-HZu~IO])/.exec(s) ?? /^\x1bO()()([A-HF])/.exec(s);
      if (m) {
        i += m[0].length;
        const mod = Math.max(0, Number(m[2] || 1) - 1);
        const k = { shift: !!(mod & 1), alt: !!(mod & 2), ctrl: !!(mod & 4) };
        if (m[3] === 'u') {
          const n = Number(m[1]);
          const name = { 13: 'enter', 27: 'escape', 9: k.shift ? 'backtab' : 'tab', 127: 'backspace' }[n];
          if (name) out.push({ ...k, name });
          else if (k.ctrl || k.alt) out.push({ ...k, name: String.fromCodePoint(n).toLowerCase() });
          else out.push({ text: String.fromCodePoint(n) });
        } else if (m[3] === '~') {
          if (TILDE[m[1]]) out.push({ ...k, name: TILDE[m[1]] });
        } else if (NAMED[m[3]]) out.push({ ...k, name: NAMED[m[3]] });
        else if (m[3] === 'I' || m[3] === 'O') out.push({ focus: m[3] === 'I' });
        continue;
      }
      // The terminal's answer to a question (its background), and whether its window is in front.
      m = /^\x1b\](\d[^\x07\x1b]*)(?:\x07|\x1b\\)/.exec(s);
      if (m) {
        out.push({ osc: m[1] });
        i += m[0].length;
        continue;
      }
      if (/^\x1b\]\d[^\x07\x1b]*\x1b?$/.test(s)) return { keys: out, rest: s };
      if (/^\x1b(\[[\d;:]*)?$/.test(s) && s.length > 1) return { keys: out, rest: s };
      m = /^\x1b\[[0-9;?<>=]*[ -/]*[@-~]/.exec(s);
      if (m) {
        i += m[0].length;
        continue;
      }
      if (s.length === 1) return { keys: out, rest: s };
      if (s[1] === '\x1b') {
        out.push({ name: 'escape' });
        i++;
        continue;
      }
      out.push(s[1] === '\r' || s[1] === '\n' ? { name: 'enter', alt: true } : s[1] === '\x7f' || s[1] === '\b' ? { name: 'backspace', alt: true } : { name: s[1], alt: true });
      i += 2;
      continue;
    }
    if (c === '\r') out.push({ name: 'enter' });
    else if (c === '\n') out.push({ name: 'enter', ctrl: true });
    else if (c === '\t') out.push({ name: 'tab' });
    else if (c === '\x7f' || c === '\b') out.push({ name: 'backspace' });
    else if (c === '\x1f') out.push({ name: '_', ctrl: true });
    else if (c < ' ') out.push({ name: String.fromCharCode(c.charCodeAt(0) + 96), ctrl: true });
    else {
      let j = i;
      while (j < buf.length && buf[j] >= ' ' && buf[j] !== '\x7f') j++;
      out.push({ text: buf.slice(i, j) });
      i = j;
      continue;
    }
    i++;
  }
  return { keys: out, rest: '' };
}

// ── The box ───────────────────────────────────────────────────────────────

/** The text being typed and where the caret is. */
export class Box {
  constructor(text = '') {
    this.text = text;
    this.at = text.length;
    this.killed = '';
    this.was = [];
    this.last = '';
  }
  /** Kept for undo. Letters typed in a row are one step. */
  mark(kind) {
    if (kind !== 'type' || this.last !== 'type') this.was = [...this.was.slice(-199), [this.text, this.at]];
    this.last = kind;
  }
  undo() {
    const w = this.was.pop();
    if (w) [this.text, this.at] = w;
    this.last = '';
    return !!w;
  }
  set(text) {
    if (text === this.text) return void (this.at = text.length);
    this.mark('set');
    this.text = text;
    this.at = text.length;
  }
  put(t) {
    this.mark(t.length < 3 && /\S/.test(t) ? 'type' : 'put');
    this.text = this.text.slice(0, this.at) + t + this.text.slice(this.at);
    this.at += t.length;
  }
  cutTo(to) {
    const [a, b] = [Math.min(to, this.at), Math.max(to, this.at)];
    if (a === b) return;
    this.mark(b - a < 3 ? 'back' : 'cut');
    this.killed = this.text.slice(a, b);
    this.text = this.text.slice(0, a) + this.text.slice(b);
    this.at = a;
  }
  step(d) {
    if (d < 0) return this.at - (graphemes(this.text.slice(Math.max(0, this.at - 24), this.at)).pop()?.length ?? 0);
    return this.at + (graphemes(this.text.slice(this.at, this.at + 24))[0]?.length ?? 0);
  }
  word(d) {
    if (d < 0) return this.text.slice(0, this.at).replace(/[^\s]*\s*$/, '').length;
    return this.at + /^\s*[^\s]*/.exec(this.text.slice(this.at))[0].length;
  }
  lineStart() {
    return this.text.lastIndexOf('\n', this.at - 1) + 1;
  }
  lineEnd() {
    const e = this.text.indexOf('\n', this.at);
    return e < 0 ? this.text.length : e;
  }
  /** Up or down a line. False at the first or last: the history's turn. */
  vertical(d) {
    const s = this.lineStart();
    const col = this.at - s;
    if (d < 0) {
      if (!s) return false;
      const p = this.text.lastIndexOf('\n', s - 2) + 1;
      this.at = Math.min(p + col, s - 1);
    } else {
      const e = this.lineEnd();
      if (e === this.text.length) return false;
      const n = this.text.indexOf('\n', e + 1);
      this.at = Math.min(e + 1 + col, n < 0 ? this.text.length : n);
    }
    return true;
  }
  /** An editing key. True when it was one. */
  key(k) {
    if (k.text) return this.put(k.text), true;
    const n = k.name;
    if (n === 'backspace') return this.at && (k.alt || k.ctrl ? this.cutTo(this.word(-1)) : this.cutTo(this.step(-1))), true;
    if (n === 'delete') return this.cutTo(this.step(1)), true;
    if (n === 'left') return (this.at = k.ctrl || k.alt ? this.word(-1) : this.step(-1)), true;
    if (n === 'right') return (this.at = k.ctrl || k.alt ? this.word(1) : this.step(1)), true;
    if (n === 'home') return (this.at = this.lineStart()), true;
    if (n === 'end') return (this.at = this.lineEnd()), true;
    if (k.alt && n === 'b') return (this.at = this.word(-1)), true;
    if (k.alt && n === 'f') return (this.at = this.word(1)), true;
    if (k.alt && n === 'd') return this.cutTo(this.word(1)), true;
    if (!k.ctrl) return false;
    if (n === 'a') return (this.at = this.lineStart()), true;
    if (n === 'e') return (this.at = this.lineEnd()), true;
    if (n === 'b') return (this.at = this.step(-1)), true;
    if (n === 'f') return (this.at = this.step(1)), true;
    if (n === 'h') return this.at && this.cutTo(this.step(-1)), true;
    if (n === 'w') return this.cutTo(this.word(-1)), true;
    if (n === 'u') return this.cutTo(this.lineStart()), true;
    if (n === 'k') return this.cutTo(this.at === this.lineEnd() ? Math.min(this.text.length, this.at + 1) : this.lineEnd()), true;
    if (n === 'y') return this.put(this.killed), true;
    if (n === '_' || (n === 'z' && process.platform === 'win32')) return this.undo(), true;
    return false;
  }
  /** Its lines at `cols`, and the caret's place in them. */
  draw(cols) {
    const out = [];
    let row = 0;
    let col = 0;
    let at = 0;
    for (const l of this.text.split('\n')) {
      let line = '';
      let w = 0;
      if (at === this.at) [row, col] = [out.length, 0];
      for (const g of graphemes(l)) {
        if (w + gw(g) > cols) {
          out.push(line);
          line = '';
          w = 0;
          if (at === this.at) [row, col] = [out.length, 0];
        }
        line += g;
        w += gw(g);
        at += g.length;
        if (at === this.at) [row, col] = [out.length, w];
      }
      out.push(line);
      at++;
    }
    if (col >= cols) {
      row++;
      col = 0;
      if (row >= out.length) out.push('');
    }
    return { lines: out, row, col };
  }
}

/**
 * vi's keys on the box. v: { on: false while letters are typed, wait: what a d, c or y still needs }.
 * True: taken. 'up' and 'down': past the first or last line, so the history's turn. False: a key like any other.
 */
export function vi(b, k, v) {
  if (!v.on) {
    if (k.name !== 'escape') return false;
    v.on = true;
    v.wait = '';
    if (b.at > b.lineStart()) b.at = b.step(-1);
    return true;
  }
  if (k.name === 'escape' && v.wait) return (v.wait = ''), true;
  if (k.name === 'backspace') return (b.at = b.step(-1)), true;
  if (!k.text) return false;
  const insert = (at = b.at) => ((b.at = at), (v.on = false));
  const goes = (c) => {
    const rest = b.text.slice(b.at);
    if (c === 'h') return Math.max(b.lineStart(), b.step(-1));
    if (c === 'l') return Math.min(b.lineEnd(), b.step(1));
    if (c === '0') return b.lineStart();
    if (c === '^') return b.lineStart() + /^[ ]*/.exec(b.text.slice(b.lineStart()))[0].length;
    if (c === '$') return b.lineEnd();
    if (c === 'w') return b.at + /^(?:[\w]+|[^\w\s]+)?\s*/.exec(rest)[0].length;
    if (c === 'e') return b.at + Math.max(0, (/^.\s*(?:[\w]+|[^\w\s]+)/s.exec(rest)?.[0].length ?? rest.length) - 1);
    if (c === 'b') return b.at - (/(?:[\w]+|[^\w\s]+)\s*$/.exec(b.text.slice(0, b.at))?.[0].length ?? b.at);
    if (c === 'G') return b.text.length;
    return null;
  };
  let out = true;
  for (const c of k.text) {
    if (!v.on) {
      b.put(c);
      continue;
    }
    const w = v.wait;
    v.wait = '';
    if (w === 'g') {
      if (c === 'g') b.at = 0;
      continue;
    }
    if (w) {
      if (c === w) {
        const [a, e] = [b.lineStart(), b.lineEnd()];
        if (w === 'y') b.killed = b.text.slice(a, e);
        else if (w === 'c') (b.at = a), b.cutTo(e);
        else (b.at = e < b.text.length ? a : Math.max(0, a - 1)), b.cutTo(Math.min(b.text.length, e + 1));
      } else {
        const t = goes(w === 'c' && c === 'w' ? 'e' : c);
        if (t === null) continue;
        const to = c === 'e' || (w === 'c' && c === 'w') ? Math.min(b.text.length, t + 1) : t;
        if (w === 'y') b.killed = b.text.slice(Math.min(b.at, to), Math.max(b.at, to));
        else b.cutTo(to);
      }
      if (w === 'c') insert();
      continue;
    }
    const t = goes(c);
    if (t !== null) b.at = t;
    else if ('dcyg'.includes(c)) v.wait = c;
    else if (c === 'i') insert();
    else if (c === 'a') insert(Math.min(b.lineEnd(), b.step(1)));
    else if (c === 'I') insert(goes('^'));
    else if (c === 'A') insert(b.lineEnd());
    else if (c === 'o') insert(b.lineEnd()), b.put('\n');
    else if (c === 'O') insert(b.lineStart()), b.put('\n'), (b.at -= 1);
    else if (c === 'x') b.at < b.lineEnd() && b.cutTo(b.step(1));
    else if (c === 'D') b.cutTo(b.lineEnd());
    else if (c === 'C') b.cutTo(b.lineEnd()), insert();
    else if (c === 'p') (b.at = Math.min(b.text.length, b.step(1))), b.put(b.killed);
    else if (c === 'P') b.put(b.killed);
    else if (c === 'u') b.undo();
    else if (c === 'j') out = b.vertical(1) || 'down';
    else if (c === 'k') out = b.vertical(-1) || 'up';
    else if (!b.text && '/!@#'.includes(c)) insert(), b.put(c);
  }
  return out;
}

/** The best matches for what was typed: whole, then from the start, then of a word or a path's last part, then the letters in order. */
export function matches(list, q, of = (x) => x) {
  const s = q.toLowerCase();
  if (!s) return list;
  const score = (x) => {
    const t = of(x).toLowerCase();
    if (t === s) return 0;
    if (t.startsWith(s)) return 1;
    const base = t.slice(t.lastIndexOf('/', t.length - 2) + 1);
    if (base.startsWith(s)) return 2;
    if (new RegExp(`[\\s/_.:-]${s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`).test(t)) return 3;
    if (t.includes(s)) return 4;
    let i = 0;
    for (const c of t) if (c === s[i]) i++;
    return i === s.length ? 5 + t.length / 1000 : Infinity;
  };
  return list.map((x, i) => [score(x), i, x]).filter((x) => x[0] < Infinity).sort((a, b) => a[0] - b[0] || a[1] - b[1]).map((x) => x[2]);
}

// ── Files for @ ───────────────────────────────────────────────────────────

const SKIP = new Set(['node_modules', '.git', 'dist', 'build', 'out', '.next', '.venv', 'venv', '__pycache__', 'target', '.cache', 'AppData', 'Library']);
/** The folder's files: git's list, or a look around that ends after half a second (this may be someone's whole home folder). */
export async function filesIn(cwd) {
  const git = await new Promise((r) => execFile('git', ['ls-files', '-co', '--exclude-standard'], { cwd, windowsHide: true, maxBuffer: 32e6, timeout: 8000 }, (e, out) => r(e ? null : out.split('\n').filter(Boolean).slice(0, 30_000))));
  if (git) return git;
  const out = [];
  const todo = [''];
  for (const end = Date.now() + 500; todo.length && out.length < 10_000 && Date.now() < end; ) {
    const rel = todo.shift();
    for (const e of await fs.promises.readdir(path.join(cwd, rel), { withFileTypes: true }).catch(() => [])) {
      const r = rel ? `${rel}/${e.name}` : e.name;
      if (e.isDirectory()) {
        out.push(`${r}/`);
        if (!SKIP.has(e.name) && !e.name.startsWith('.')) todo.push(r);
      } else if (e.isFile()) out.push(r);
    }
  }
  return out;
}

const pad = (s, n) => s + ' '.repeat(Math.max(0, n - width(s)));
const PIC = /\.(png|jpe?g|gif|webp|bmp)$/i;
const ago = (t) => {
  const s = (Date.now() - t) / 1000;
  return s < 60 ? 'now' : s < 3600 ? `${Math.round(s / 60)}m` : s < 86400 ? `${Math.round(s / 3600)}h` : `${Math.round(s / 86400)}d`;
};
const RAN = '\n\nWhat I ran in the terminal before this:\n';
const FROM = '\n\nThe end of another thread of mine, ';
const BROUGHT = '\n\nFrom an earlier conversation, which I picked to go along with this:\n';
const took = (s) => (s < 60 ? `${s}s` : `${Math.floor(s / 60)}m ${s % 60}s`);
const kilo = (n) => (n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1000 ? `${Math.round(n / 1000)}k` : String(n));

/** The program that finishes an edit in its own window has to say so when it is done. */
export const editorOf = (env, platform = process.platform) => {
  const e = (env.VISUAL || env.EDITOR || '').trim() || (platform === 'win32' ? 'notepad' : 'vi');
  return /(^|[\\/])(code|code-insiders|cursor|codium|windsurf|subl|zed)(\.cmd|\.exe)?"?$/i.test(e) ? `${e} --wait` : e;
};
/** Names of files, for a step that read or searched. */
const about = (it) => clean(it.line).replace(/^(Reading|Searching for|Searching the web:|Read|Search(ed)?( for)?)\s+/i, '');
/** Steps that only looked, as one line: "Read 5 files, searched 2 times". */
export function looks(run) {
  const n = (k) => run.filter((x) => x.look === k).length;
  const [r, s, w] = [n('read'), n('search'), n('web')];
  const words = [r && `read ${r} file${r === 1 ? '' : 's'}`, s && `searched ${s === 1 ? 'once' : `${s} times`}`, w && `${w} look${w === 1 ? '' : 's'} on the web`].filter(Boolean).join(', ');
  return [words.replace(/^./, (c) => c.toUpperCase()), [...new Set(run.map(about))].join(', ')];
}
/** What was typed before, the oldest first, this folder's own last: the up arrow meets those first. */
export function ordered(hist, cwd) {
  const of = (x) => (typeof x === 'string' ? { t: x } : x);
  const all = hist.map(of).filter((x) => typeof x?.t === 'string');
  const here = all.filter((x) => x.d === cwd).map((x) => x.t);
  return [...new Set([...all.map((x) => x.t).filter((t) => !here.includes(t)), ...here].reverse())].reverse();
}

/** The app's accent in what this terminal can show. */
function tint(hex, env, bg) {
  let [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  if (bg) [r, g, b] = readable([r, g, b], bg);
  if (/truecolor|24bit/i.test(env.COLORTERM ?? '') || env.WT_SESSION || process.platform === 'win32') return `38;2;${r};${g};${b}`;
  const six = (v) => (v < 48 ? 0 : v < 115 ? 1 : Math.round((v - 35) / 40));
  return `38;5;${16 + 36 * six(r) + 6 * six(g) + six(b)}`;
}

// ── The chat ──────────────────────────────────────────────────────────────

/** The line of a thread that hit a limit. A wait can last days, so it names the day when that is not today. */
export function waitWords(wait, on, now = Date.now()) {
  if (wait.moved) return `Now on ${clean(on)}. Say carry on to go on with the task.`;
  const d = new Date(wait.until);
  const days = Math.round((new Date(wait.until).setHours(0, 0, 0, 0) - new Date(now).setHours(0, 0, 0, 0)) / 86_400_000);
  const day = days <= 0 ? '' : days === 1 ? 'tomorrow ' : `${d.toLocaleDateString('en-US', days < 7 ? { weekday: 'long' } : { month: 'short', day: 'numeric' })} `;
  const when = wait.until > now ? `${day}at ${d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}` : 'in a moment';
  // Not every wait on free models is a used-up limit: without internet it says so (freeWhy in shared/when.ts).
  const none = /^no free service/i.test(wait.why) ? clean(wait.why[0].toUpperCase() + wait.why.slice(1)) : 'Every free model is resting';
  return wait.free ? `${none}. It tries again ${when}.` : `Out of quota (${clean(wait.why)}). It carries on by itself ${when}.`;
}

export const COMMANDS = [
  ['model', 'Change the AI or the model, also halfway through', '[name]'],
  ['mode', 'How much it may do without asking (shift+tab)', '[ask|edit|auto|plan|full]'],
  ['effort', 'How hard it thinks', '[level]'],
  ['new', 'Start a new thread (/clear does too)'],
  ['resume', 'Carry on a thread from this folder', '[words]'],
  ['threads', 'All your threads, in every folder'],
  ['kip', 'Talk to Kip himself', '[message]'],
  ['rewind', 'Go back to an earlier message (esc esc)'],
  ['fork', 'Carry on in a copy of this thread'],
  ['compact', 'Shorten what the AI remembers of this thread'],
  ['usage', 'Your limits, and what this thread used'],
  ['copy', 'Copy the last reply'],
  ['paste', 'Send the picture on your clipboard (alt+v)'],
  ['commit', 'Have it commit what changed', '[note]'],
  ['init', 'Have it write an AGENTS.md for this folder'],
  ['rename', 'Name this thread', '<name>'],
  ['history', 'Show this thread from its start'],
  ['editor', 'Write the message in your own editor (ctrl+g)'],
  ['statusline', 'What the line under the box shows'],
  ['theme', 'Colours for a dark or a light terminal', '[auto|dark|light]'],
  ['vim', "vi's keys in the box, on and off"],
  ['bell', 'A sound when it is done or needs you, on and off'],
  ['project', 'Make this folder a project in Kip Agent'],
  ['open', 'Show this thread in Kip Agent'],
  ['stop', 'Stop it (esc)'],
  ['help', 'Keys and commands'],
  ['exit', 'Leave. What is running keeps running'],
];
const ALIAS = { clear: 'new', ai: 'model', undo: 'rewind', quit: 'exit', cost: 'usage', context: 'usage', back: 'rewind', continue: 'resume' };
export const MODE_WORDS = { ask: 'default', edit: 'acceptEdits', edits: 'acceptEdits', full: 'bypassPermissions', yolo: 'bypassPermissions', auto: 'auto', plan: 'plan' };
const PROMPTS = {
  init: 'Look through this folder and write an AGENTS.md for the next AI that works here: how to build, run and test it, how it is laid out, and what is not obvious from the code. If there is one, improve it. Keep it short.',
  commit: 'Commit the current changes in this folder: look at the diff, stage what belongs together, and write a clear message in the style of the recent ones. Do not push.',
};

/**
 * Run the chat until the person leaves. `call(verb, body)` asks the app; `input` is the keyboard.
 * o: { cwd, dataDir, prompt, resume (true: pick one), last (carry on the newest), agent, model, mode, worktree }
 */
export async function chat(call, input, o) {
  const env = process.env;
  const out = process.stdout;
  colors = !env.NO_COLOR && env.TERM !== 'dumb';
  const cols = () => Math.max(12, (out.columns || 80) - 1);
  const rows = () => Math.max(6, out.rows || 24);
  const fancy = process.platform !== 'win32' || !!env.WT_SESSION || !!env.TERM_PROGRAM;
  const SPIN = fancy ? ['⠋', '⠙', '⠹', '⠸', '⠼', '⠴', '⠦', '⠧', '⠇', '⠏'] : ['|', '/', '-', '\\'];

  const sit = await call('sit', { cwd: o.cwd, agent: o.agent, model: o.model, mode: o.mode });
  // What this person set for the chat (/vim, /statusline, /theme, /bell), and what was in the box when they left a folder.
  const read = (f, or) => {
    try {
      return JSON.parse(fs.readFileSync(path.join(o.dataDir, f), 'utf8')) ?? or;
    } catch {
      return or;
    }
  };
  const write = (f, v) => {
    try {
      fs.writeFileSync(path.join(o.dataDir, f), JSON.stringify(v), { mode: 0o600 });
    } catch {
      /* not worth a word */
    }
  };
  const prefs = { vim: false, hide: ['cost', 'folder'], theme: 'auto', bell: true, plan: true, ...read('cli-chat.json', {}) };
  const setPref = (k, v) => {
    prefs[k] = v;
    write('cli-chat.json', { ...read('cli-chat.json', {}), [k]: v });
  };
  let bg = null; // the terminal's background, when it says
  function theme() {
    const b = prefs.theme === 'light' ? [255, 255, 255] : prefs.theme === 'dark' ? [12, 12, 12] : bg ?? (/;(7|15)$/.test(env.COLORFGBG ?? '') ? [255, 255, 255] : null);
    C.accent = tint(sit.accent[1], env, b);
    C.accent2 = tint(sit.accent[0], env, b);
    // The plain yellow, cyan and green of most terminals can't be read on white.
    const light = b && lum(b) > 0.35;
    Object.assign(C, light ? { dim: '38;5;242', yellow: '38;5;130', cyan: '38;5;24', green: '38;5;28', red: '38;5;124', blue: '38;5;25', magenta: '38;5;90' } : { dim: '2', yellow: '33', cyan: '36', green: '32', red: '31', blue: '34', magenta: '35' });
  }
  theme();
  // A progress mark on the tab: elsewhere the same code is a notification.
  const progress = (n) => (process.platform === 'win32' || /wezterm|ghostty/i.test(env.TERM_PROGRAM ?? '')) && !env.TMUX && out.write(`\x1b]9;4;${n};0\x07`);
  let front = null; // whether the terminal is in front, where it tells
  /** A long turn ended, or it needs the person: nothing when they are looking. */
  function ring(words) {
    if (!prefs.bell || front) return;
    if (!env.TMUX && /iTerm|ghostty|wezterm/i.test(env.TERM_PROGRAM ?? '')) out.write(`\x1b]9;${clean(words).replace(/\n/g, ' ').slice(0, 120)}\x07`);
    out.write('\x07');
  }

  /** What a new thread will start with. */
  const draft = { ...(sit.pick ?? {}), mode: sit.mode, effort: sit.effort, picked: !!o.model };
  let tid = '';
  let meta = null;
  let running = false;
  let others = { working: 0, needs: 0 };
  let items = []; // from `base` on: what is not printed for good yet
  let base = 0;
  let tag = '';
  let gen = 0; // goes up when another thread is shown: answers for the one before are dropped
  let loaded = () => {}; // the thread shown is on screen
  let lastWords = '';
  const partly = new Map(); // a reply's id → { n: how much of its text is printed, open: the code block that ended in }
  let whole = false; // /history: from the start, however long
  let todos = null; // its plan as it is now
  let planned = new Map(); // what of the plan is printed: step → status
  let away = false; // the app is closed
  let paused = false; // someone else has the terminal: their editor
  let since = 0;
  let sending = '';
  let full = false; // ctrl+o: whole outputs
  let folder = sit.folder;

  const box = new Box();
  const modal = { on: false, wait: '' };
  let ais = null; // for /model as it is typed
  let threadsHere = null;
  let brought = null; // {label, text}: goes along with the next message
  let bang = ''; // output of ! commands, told with the next message
  const chips = new Map(); // "[Pasted text #1 …]" → the text; "[Picture 1]" → {file}
  let nth = 0;
  let panel = null;
  const put = new Set(); // cards set aside with esc
  let menuAt = 0;
  let menuOff = '';
  let files = null;
  let skills = [];
  let flash = '';
  let flashTimer;
  let lastEsc = 0;
  let lastC = 0;
  let done = false;
  let finish;
  const over = new Promise((r) => (finish = r));

  // History: this person's messages, over all folders, as a shell keeps them.
  let hist = ordered(read('cli-history.json', []), o.cwd);
  let histAt = -1;
  let histDraft = '';
  const remember = (t) => {
    hist = [...hist.filter((x) => x !== t), t];
    // Read again: another terminal may have added to it.
    write('cli-history.json', [...read('cli-history.json', []).filter((x) => (x?.t ?? x) !== t), { t, d: o.cwd }].slice(-800));
  };
  /** What is in the box, kept for the next time in this folder. */
  let kept = '';
  let keepTimer;
  function keep() {
    clearTimeout(keepTimer);
    let t = box.text;
    for (const [k, v] of chips) t = t.split(k).join(v.text ?? '');
    if (t === kept) return;
    kept = t;
    const { [o.cwd]: _, ...rest } = read('cli-drafts.json', {});
    write('cli-drafts.json', Object.fromEntries([...Object.entries(rest).slice(-49), ...(t.trim() ? [[o.cwd, t.slice(0, 100_000)]] : [])]));
  }

  // Files beside this one that add commands: kip-x-*.mjs, each `export default (ui) => ({ commands, run, alias, prefix, status })`.
  //   commands: [[name, about, hint?]]   run: { name: async (arg) => {} }   alias: { other: name }
  //   args: { name: (typed) => [{ label, note }] } offers what may come after the command
  //   prefix: { '#': async (rest) => {} } for a first letter of its own   status: () => spans for the line under the box
  const extra = { commands: [], run: {}, alias: {}, prefix: {}, args: {}, status: [] };
  let page = null;
  let lent = false;
  let pageTimer;

  // ── Drawing ──
  let above = []; // lines to print for good with the next frame
  let shown = []; // the lines under them now on screen
  let caret = 0; // the row of `shown` the cursor is on
  let shownCols = cols();
  let shownRows = rows();
  let shownCol = 0;
  let blank = true; // the last line printed was empty
  const say = (...ls) => {
    for (const l of ls) {
      if (l === '' && blank) continue;
      above.push(l);
      blank = l === '';
    }
    draw();
  };
  const note = (t, s = C.dim) => say(...lines([[clean(t), s]], cols(), [['  ', '']]));
  let queued = false;
  let movedAt = 0; // when the window last changed size
  const STILL = 120;
  function draw() {
    if (queued || done || paused) return;
    queued = true;
    setTimeout(() => {
      queued = false;
      if (done || paused) return;
      // Node hears of a new size late, and a frame counted for the old one lands on the wrong rows: lines stay twice.
      // So the size is asked for before each frame, and nothing is drawn while the window is being dragged.
      out._refreshSize?.();
      if (Date.now() - movedAt < STILL) return draw();
      frame();
    }, Math.max(16, STILL - (Date.now() - movedAt)));
  }
  /** Rows the lines on screen take now: a narrower window has folded them. */
  const plainWidth = (l) => width(l.replace(/\x1b\[[0-9;]*m/g, ''));
  const height = (ls) => (shownCols === cols() ? ls.length : ls.reduce((n, l) => n + Math.max(1, Math.ceil(plainWidth(l) / (out.columns || 80))), 0));
  /**
   * A view over the whole window, on the terminal's other screen: the chat is as it was after it.
   * v: { draw(cols, rows) → lines, key(k) → true when it took it, every: ms to draw again, closed() }. Esc and q leave it.
   */
  function openPage(v) {
    if (!page) out.write('\x1b[?1049h\x1b[?25l');
    page = v;
    clearInterval(pageTimer);
    if (v.every) pageTimer = setInterval(draw, v.every);
    draw();
  }
  function closePage() {
    if (!page) return;
    const v = page;
    page = null;
    clearInterval(pageTimer);
    out.write('\x1b[?1049l\x1b[?25h');
    v.closed?.();
    draw();
    cards();
  }
  function framePage() {
    const h = out.rows || 24;
    const ls = page.draw(cols(), h).slice(0, h);
    out.write(`\x1b[?2026h\x1b[H${Array.from({ length: h }, (_, i) => `${ls[i] ?? ''}\x1b[0m\x1b[K`).join('\r\n')}\x1b[?2026l`);
  }
  function frame() {
    if (lent) return;
    if (page) return framePage();
    const f = compose();
    f.lines = f.lines.map((l) => fit(l, cols()));
    const same = shownCols === cols() && shownRows === rows() && !above.length;
    let from = 0;
    if (same) while (from < f.lines.length && from < shown.length && f.lines[from] === shown[from]) from++;
    const go = (d) => (d < 0 ? `\x1b[${-d}A` : d ? `\x1b[${d}B` : '');
    let s = '';
    let at = caret; // the row the cursor is on
    if (!same) {
      const up = Math.min(height(shown.slice(0, caret)), rows() - 1);
      // Drawn over, not wiped first: nothing blinks. A window of another width has folded the lines, so there it is.
      s += `${go(-up)}\r${shownCols === cols() ? '' : '\x1b[J'}${[...above, ...f.lines].map((l) => `${l}\x1b[K`).join('\r\n')}\x1b[J`;
      above = [];
      at = f.lines.length - 1;
    } else if (from < f.lines.length || from < shown.length) {
      if (from < shown.length) s += `${go(from - at)}\r`;
      else if (shown.length) s += `${go(shown.length - 1 - at)}\r\n`;
      at = from;
      let end = f.lines.length;
      if (end === shown.length) while (f.lines[end - 1] === shown[end - 1]) end--;
      for (let i = from; i < end; i++) {
        if (i > from) s += '\r\n';
        if (f.lines[i] !== shown[i]) s += `${f.lines[i]}\x1b[K`;
        at = i;
      }
      if (f.lines.length < shown.length) {
        if (from < f.lines.length) s += '\r\n';
        s += '\x1b[J';
        at = f.lines.length;
      }
    }
    if (!s && f.row === caret && f.col === shownCol && !!f.hide === hidden) return;
    s += `${go(f.row - at)}\r${f.col ? `\x1b[${f.col}C` : ''}`;
    out.write(`\x1b[?2026h\x1b[?25l${s}${f.hide ? '' : '\x1b[?25h'}\x1b[?2026l`);
    shown = f.lines;
    shownCols = cols();
    shownRows = rows();
    caret = f.row;
    shownCol = f.col;
    hidden = !!f.hide;
  }
  let hidden = false;
  /** A drawn line, cut where the window ends: one that folds would push the rest out of place. */
  function fit(l, max) {
    if (l.length <= max || plainWidth(l) <= max) return l;
    let left = max - 1;
    let r = '';
    for (const part of l.split(/(\x1b\[[0-9;]*m)/)) {
      if (part.startsWith('\x1b')) r += part;
      else if (left > 0) {
        const c = width(part) <= left ? part : cut(part, left);
        r += c;
        left -= width(c);
      }
    }
    return `${r}\x1b[0m`;
  }

  const diffLines = (edits, max) =>
    edits.flatMap((e) => {
      const show = e.rows.slice(0, max);
      const more = e.rows.length - show.length;
      return [
        paint([['  └ ', C.dim], [clean(short(e.path)), ''], [`  +${e.add}`, C.green], [` -${e.del}`, C.red]]),
        ...show.map(([k, l]) => paint([[`    ${cut(`${k === '…' ? '⋯' : k} ${clean(l)}`, cols() - 5)}`, k === '+' ? C.green : k === '-' ? C.red : C.dim]])),
        ...(more > 0 ? [paint([[`    … ${more} more lines (ctrl+o shows all)`, C.dim]])] : []),
      ];
    });
  const short = (p) => {
    const r = p && path.isAbsolute(p) ? path.relative(meta?.cwd || o.cwd, p) : p;
    return r && !r.startsWith('..') && !path.isAbsolute(r) ? r : (p ?? '').replace(os.homedir(), '~');
  };
  function toolLines(it) {
    if (it.sub && !full) return [];
    // The plan is pinned above the box while it works: here only what it ticked off since.
    if (it.todos?.length && prefs.plan && planned.size && !full) return it.todos.filter((t) => t.status === 'completed' && planned.get(t.text) !== 'completed').flatMap((t) => lines([[clean(t.text), C.dim]], cols(), [['☑ ', C.green]]));
    if (it.todos?.length) return [paint([['● ', C.accent], ['Plan', C.bold]]), ...it.todos.flatMap((t) => lines([[clean(t.text), t.status === 'completed' ? st(C.dim, '9') : t.status === 'in_progress' ? C.bold : '']], cols(), [['  ', ''], [t.status === 'completed' ? '☑ ' : '☐ ', t.status === 'in_progress' ? C.accent : C.dim]]))];
    const dot = [`${it.sub ? '  ' : ''}● `, it.status === 'error' ? C.red : it.status === 'done' ? C.green : C.accent];
    const head = it.cmd ? [['$ ', C.dim], [cut(clean(it.cmd).replace(/\n/g, ' ⏎ '), full ? 4000 : 400), C.bold]] : [[clean(it.line), C.bold]];
    const ls = lines(head, cols(), [dot]);
    if (it.edits.length && it.status !== 'error') return [...ls, ...diffLines(it.edits, full ? 200 : 16)];
    const res = clean(it.result).replace(/\n+$/, '').split('\n').filter((l, i, a) => a.length > 1 || l);
    const looked = (it.look || /^(Skill|Agent|Task)$/.test(it.name)) && it.status === 'done';
    const steps = helped.get(it.id);
    if (!res.length) return steps ? [...ls, paint([[`  └ ${steps} step${steps === 1 ? '' : 's'}`, C.dim]])] : ls;
    if (looked && !full) return [...ls, paint([[`  └ ${steps ? `${steps} step${steps === 1 ? '' : 's'}, ` : ''}${res.length} line${res.length === 1 ? '' : 's'}`, C.dim]])];
    const max = full ? 200 : it.status === 'error' ? 8 : 4;
    const show = res.slice(0, max);
    return [...ls, ...show.map((l, i) => paint([[`${i ? '    ' : '  └ '}`, C.dim], [cut(l, cols() - 5), it.status === 'error' ? C.red : C.dim]])), ...(res.length > max ? [paint([[`    … ${res.length - max} more lines${full ? '' : ' (ctrl+o shows all)'}`, C.dim]])] : [])];
  }
  const helped = new Map(); // a helper's id → the steps it took
  /** Helpers at work, each with what it does now. */
  function tree(list) {
    const w = cols();
    const what = (h) => clean(h.it.line).replace(/^Subagent:\s*/, '');
    const now = (h) => (h.now ? clean(h.now) : 'thinking');
    const n = (h) => ` · ${h.n} step${h.n === 1 ? '' : 's'}`;
    if (list.length === 1) return [paint([['● ', C.accent], [cut(`Helper: ${what(list[0])}`, w - 14), C.bold], [n(list[0]), C.dim]]), paint([[`  └ ${cut(now(list[0]), w - 5)}`, C.dim]])];
    return [
      paint([['● ', C.accent], [`${list.length} helpers`, C.bold]]),
      ...list.slice(0, 8).flatMap((h, i) => {
        const last = i === Math.min(list.length, 8) - 1;
        return [paint([[last ? '  └ ' : '  ├ ', C.dim], [cut(what(h), w - 20), ''], [h.it.status === 'running' ? n(h) : `${n(h)}, done`, C.dim]]), ...(h.it.status === 'running' ? [paint([[`${last ? '    ' : '  │ '}  ${cut(now(h), w - 8)}`, C.dim]])] : [])];
      }),
      ...(list.length > 8 ? [paint([[`    and ${list.length - 8} more`, C.dim]])] : []),
    ];
  }
  const helpers = () => {
    const by = new Map();
    for (const it of items) {
      const h = it.parent && by.get(it.parent);
      if (h) {
        h.n += it.kind === 'tool' ? 1 : 0;
        if (it.kind === 'tool' && (it.status === 'running' || !h.busy)) [h.now, h.busy] = [it.line, it.status === 'running'];
      } else if (it.kind === 'tool' && !it.sub) by.set(it.id, { it, n: 0, now: '' });
    }
    return [...by.values()].filter((h) => h.n || /^(Agent|Task)$/.test(h.it.name));
  };
  /** Reads and searches one after the other are one line. */
  const quiet = (it) => !full && it.kind === 'tool' && it.look && it.status === 'done' && !it.sub && !it.edits.length;
  const nothing = (it, i) => (it.sub && !full && (it.kind === 'tool' || it.kind === 'text')) || (it.kind === 'thinking' && !full && i < items.length - 1) || (it.kind === 'text' && !it.text.trim() && i < items.length - 1);
  function runOf(from) {
    const run = [];
    let i = from;
    for (; i < items.length && (quiet(items[i]) || nothing(items[i], i)); i++) if (quiet(items[i])) run.push(items[i]);
    return { run, end: i, more: i === items.length || (items[i].kind === 'tool' && !!items[i].look && items[i].status === 'running') || (items[i].kind === 'thinking' && i === items.length - 1) };
  }
  const runLines = (run) => {
    if (run.length < 2) return toolLines(run[0]);
    const [head, names] = looks(run);
    return [paint([['● ', C.green], [cut(head, cols() - 3), C.bold]]), paint([[`  └ ${cut(names, cols() - 5)}`, C.dim]])];
  };
  /** An item as lines, once it is finished. Null: still going. */
  function final(it, last) {
    switch (it.kind) {
      case 'user':
        return ['', ...said(it), ...(it.text.includes(FROM) ? [paint([['  with the end of another thread', C.dim]])] : []), ...(it.text.includes(BROUGHT) ? [paint([['  with an earlier conversation', C.dim]])] : []), ...(it.text.includes(RAN) ? [paint([['  with what you ran before it', C.dim]])] : []), ...(it.files?.length ? [paint([[`  with ${it.files.map(clean).join(', ')}`, C.dim]])] : []), ...(it.routed ? [paint([[`  Auto picked ${clean(it.routed)}`, C.dim]])] : []), ''];
      case 'text':
        if (last && running) return null;
        return (it.sub && !full) || !it.text.trim() ? [] : [...replyLines(left(it), !partly.has(it.id)), ''];
      case 'thinking':
        return last && running ? null : full && it.text.trim() ? [...lines([[clean(it.text).trim(), st(C.dim, '3')]], cols(), [['  ', '']]), ''] : [];
      case 'tool':
        {
        // A step of a helper that works on behind the talk holds nothing up.
        if (it.status === 'running' && running && !(it.sub && !full && !items.some((x) => x.id === it.parent))) return null;
        const ls = toolLines(it);
        for (const t of it.todos ?? []) planned.set(t.text, t.status);
        return ls.length ? [...ls, ''] : [];
      }
      case 'approval':
        return it.status === 'pending' ? null : it.status === 'denied' && !it.stopped ? [paint([['  You said no.', C.dim]]), ''] : [];
      case 'question':
        return it.status === 'pending' ? null : it.answers ? [...Object.entries(it.answers).flatMap(([q, a]) => lines([[`${clean(q)} `, C.dim], [clean(a), '']], cols(), [['  ', '']])), ''] : [];
      case 'plan':
        return it.status === 'pending' ? null : [paint([['● ', C.accent], [it.status === 'approved' ? 'Plan approved' : 'Plan sent back', C.bold]]), ''];
      case 'result': {
        const s = [it.durationMs >= 1000 ? took(Math.round(it.durationMs / 1000)) : '', it.costUsd > 0 ? `$${it.costUsd.toFixed(it.costUsd < 0.1 ? 3 : 2)}` : '', it.tps ? `${Math.round(it.tps)} tokens/s${it.tpsRough ? ' (estimate)' : ''}` : ''].filter(Boolean).join(' · ');
        if (!it.ok && it.error && lastWords.trim() === clean(it.error).trim()) return [];
        return it.ok ? (s ? [paint([[`  ${s}`, C.dim]]), ''] : []) : [...lines([[clean(it.error || 'It stopped with an error.'), C.red]], cols(), [['✗ ', C.red]]), ''];
      }
      case 'notice':
        return [...lines([[clean(it.text), it.level === 'error' ? C.red : it.level === 'warn' ? C.yellow : C.dim]], cols(), [['  ', '']]), ''];
      case 'signin': case 'checkpoint': case 'handover': case 'secret':
        return it.status === 'pending' ? null : [];
      case 'memory':
        return it.status === 'pending' && !put.has(it.id) ? null : [];
      default:
        return [];
    }
  }
  /** What of a reply is not printed yet, as Markdown of its own. */
  const left = (it) => {
    const p = partly.get(it.id);
    const t = clean(it.text);
    return p ? (p.open ? `${p.open}\n` : '') + t.slice(p.n) : t;
  };
  const mineOf = (t) => clean(t).split(BROUGHT)[0].split(RAN)[0].split(FROM)[0];
  /** The person's own words; of a very long message the start. */
  function said(it) {
    const ls = lines([[mineOf(it.text), it.machine ? C.dim : '']], cols(), [['❯ ', st(C.bold, it.machine ? C.dim : C.accent)]]);
    const max = it.machine ? 6 : 30;
    return ls.length > max + 3 && !full ? [...ls.slice(0, max), paint([[`  … ${ls.length - max} more lines (ctrl+o shows all)`, C.dim]])] : ls;
  }
  const replyLines = (t, first) => {
    const ls = markdown(t, Math.max(8, cols() - 2));
    return ls.map((l, i) => (first && !i ? paint([['● ', C.accent]]) : '  ') + l);
  };

  /** Print what is finished, in order; what is behind something unfinished waits under it. */
  function settle() {
    while (items.length) {
      const it = items[0];
      if (quiet(it)) {
        const g = runOf(0);
        if (g.more && running) return; // more of the kind may follow
        const ls = runLines(g.run);
        items.splice(0, g.end);
        base += g.end;
        say(...ls, '');
        continue;
      }
      const steps = it.kind === 'tool' && !it.sub ? items.filter((x) => x.parent === it.id && x.kind === 'tool').length : 0;
      if (steps) helped.set(it.id, steps);
      const ls = final(it, items.length === 1);
      if (ls && it.kind === 'text') lastWords = clean(it.text);
      if (!ls) {
        // A long reply: its finished paragraphs go up while it writes on, and a long block of code line by line.
        if (it.kind === 'text' && (!it.sub || full)) {
          const p = partly.get(it.id) ?? { n: 0, open: '' };
          const text = left(it);
          const lead = p.open ? p.open.length + 1 : 0;
          let n = settled(text);
          let open = '';
          if (n <= lead || !text.slice(lead, n).trim()) ({ n, open } = text.length > 1500 || text.split('\n').length > 24 ? early(text) : { n: 0, open });
          if (n > lead && text.slice(lead, n).trim()) {
            const part = replyLines(text.slice(0, n), !p.n);
            if (part.length) {
              partly.set(it.id, { n: p.n + n - lead, open });
              say(...part, ...(open || !/\n\s*\n$|(`{3,}|~{3,})\s*\n$/.test(text.slice(0, n)) ? [] : ['']));
            }
          }
        }
        return;
      }
      items.shift();
      base++;
      partly.delete(it.id);
      if (ls.length) say(...ls);
    }
  }

  function live(room) {
    const ls = [];
    const crew = helpers();
    if (crew.length && !full && !panel) ls.push(...tree(crew), '');
    for (let i = 0; i < items.length; i++) {
      const it = items[i];
      if (it.kind === 'text' && !it.sub) {
        const rest = left(it);
        if (rest.trim()) ls.push(...replyLines(rest, !partly.has(it.id)), '');
      } else if (quiet(it)) {
        const g = runOf(i);
        ls.push(...runLines(g.run));
        i = g.end - 1;
      } else if (it.kind === 'tool' && (!it.sub || full) && !(panel && it.status === 'running') && !(!full && crew.some((h) => h.it === it)) && !(it.todos?.length && prefs.plan && !full)) {
        const t = toolLines(it);
        ls.push(...(it.status === 'running' ? t.slice(0, 6) : t.slice(0, 12)));
      }
    }
    // Two lines at least stay for what is going on under it.
    return ls.length > room ? ls.slice(-room) : ls;
  }

  const face = () => ['╭─────╮', '│ ● ● │', '╰─────╯'];
  function header() {
    const f = face();
    const p = sit.pick ? `${clean(draft.ai)}${draft.modelName ? ` · ${clean(draft.modelName)}` : ''}` : 'No AI is set up yet: /open, then Settings, Models';
    const where = o.cwd.replace(os.homedir(), '~');
    say('', paint([[`${f[0]}  `, C.accent], ['Kip', C.bold], [` ${sit.version}`, C.dim]]), paint([[`${f[1]}  `, C.accent], [cut(p, cols() - 9), '']]), paint([[`${f[2]}  `, C.accent], [cut(where, cols() - 9), C.dim]]), '');
    if (!o.prompt && !o.last && !o.resume) say(paint([['  Type what you want done. / for commands, @ for files, ! for a shell command.', C.dim]]), ...(sit.last && !tid ? [paint([['  Tab carries on: ', C.dim], [cut(clean(sit.last.title), Math.max(8, cols() - 26)), ''], [`  ${ago(sit.last.at)}`, C.dim]])] : []), '');
  }

  const modeNow = () => (meta ? meta.modes.find((m) => m.id === meta.mode) ?? sit.modes.find((m) => m.id === meta.mode) ?? { name: meta.mode, rank: 1 } : sit.modes.find((m) => m.id === draft.mode));
  function footer() {
    const m = modeNow();
    const who = meta ? (meta.isKip ? 'Kip' : `${meta.auto ? 'Auto: ' : ''}${meta.ai}${meta.modelName ? ` · ${meta.modelName}` : ''}`) : `${draft.ai ?? ''}${draft.modelName ? ` · ${draft.modelName}` : ''}`;
    const effort = meta ? (meta.efforts.length ? meta.efforts.find((e) => e.id === meta.effort)?.name : '') : '';
    const on = (k) => !prefs.hide.includes(k);
    const vi = prefs.vim ? [[modal.on ? '  NORMAL' : '  INSERT', C.dim]] : [];
    const left = [...vi, [`  ${clean(m?.name ?? '')}`, m?.rank === 4 ? C.red : m?.rank === 0 ? C.cyan : C.accent], [`${on('ai') ? ` · ${clean(who)}` : ''}${effort && on('effort') ? ` · ${clean(effort)}` : ''}`, C.dim]];
    const right = [];
    if (meta?.context?.max && on('context')) {
      const pct = Math.round((meta.context.used / meta.context.max) * 100);
      right.push([`${pct}% full`, pct >= 80 ? C.yellow : C.dim]);
    }
    if (meta?.costUsd > 0 && on('cost')) right.push([`$${meta.costUsd.toFixed(2)}`, C.dim]);
    if (others.needs) right.push([`${others.needs} need${others.needs === 1 ? 's' : ''} you: /threads`, C.yellow]);
    else if (others.working && on('threads')) right.push([`${others.working} more working`, C.dim]);
    if (on('more')) for (const f of extra.status) right.push(...(f() ?? []));
    if (on('folder')) right.push([clean(folder.name), C.dim]);
    if (meta?.branch && on('branch')) right.push([clean(meta.branch), C.dim]);
    if (flash) return [paint([[`  ${cut(flash, cols() - 3)}`, C.yellow]])];
    const r = right.flatMap((x, i) => (i ? [[' · ', C.dim], x] : [x]));
    const gap = cols() - size(left) - size(r);
    return gap > 1 ? [paint([...left, [' '.repeat(gap), ''], ...r])] : [paint([[cut(left.map((x) => x[0]).join(''), cols()), C.dim]]), ...(r.length ? [paint([['  ', ''], ...r])] : [])].slice(0, 2);
  }

  /** What the box offers now: commands after /, files after @. */
  function offers() {
    if (panel || box.text === menuOff) return null;
    const t = box.text.slice(0, box.at);
    let m = /^\/([\w:.-]*)$/.exec(t);
    // Another name of a command, typed in full: enter runs it, not the nearest match (/top is not /stop).
    if (m && (Object.hasOwn(extra.alias, m[1]) || Object.hasOwn(ALIAS, m[1]))) return null;
    if (m) {
      const seen = new Set();
      const all = [...[...COMMANDS, ...extra.commands].map(([name, about, hint]) => ({ name, about, hint, own: true })), ...(meta?.commands ?? []).map((c) => ({ name: c.name, about: c.note, hint: c.hint })), ...skills.map((s) => ({ name: s.name, about: s.note }))].filter((c) => !seen.has(c.name) && seen.add(c.name));
      return { from: 0, list: matches(all, m[1], (c) => c.name).slice(0, 50).map((c) => ({ label: `/${c.name}`, note: clean(c.about ?? '').split('\n')[0], insert: `/${c.name}${c.hint ? ' ' : ''}`, go: !/^</.test(c.hint ?? '') })) };
    }
    m = /^\/([\w:.-]+) ([^\n]*)$/.exec(t);
    if (m) {
      const list = args(extra.alias[m[1]] ?? ALIAS[m[1]] ?? m[1], m[2]);
      return list?.length ? { from: t.length - m[2].length, arg: true, list: matches(list, m[2], (x) => `${x.label}`).slice(0, 50).map((x) => ({ label: clean(x.label), note: clean(x.note ?? '').split('\n')[0], insert: x.insert ?? x.label, go: true })) } : null;
    }
    if (t[0] === '!') return tabbed === t ? { from: t.length - word(t).length, list: paths(word(t)) } : null;
    m = /(?:^|\s)@([^\s"]*)$/.exec(t);
    if (m) {
      if (!files) {
        files = [];
        void filesIn(meta?.cwd || o.cwd).then((f) => {
          files = f;
          draw();
        });
      }
      const of = m[1] ? matches(threadsHere ?? [], m[1], (x) => x.title).slice(0, 5) : [];
      if (!threadsHere) {
        threadsHere = [];
        void call('list', { cwd: o.cwd }).then((r) => ((threadsHere = r.threads.filter((x) => x.id !== tid)), draw()), () => {});
      }
      return { from: t.length - m[1].length - 1, list: [...matches(files, m[1].replace(/\\/g, '/')).slice(0, 45).map((f) => ({ label: f, note: f.endsWith('/') ? 'folder' : '', insert: `@${/\s/.test(f) ? `"${f}"` : f} ` })), ...of.map((x) => ({ label: clean(x.title), note: `thread, ${ago(x.at)}`, thread: x, insert: '' }))] };
    }
    return null;
  }
  let tabbed = '';
  const word = (t) => /(?:"[^"]*|[^\s"!]*)$/.exec(t)[0];
  /** Paths that go on with what is typed after "!", as a shell offers them. */
  function paths(w) {
    const q = w[0] === '"';
    const typed = q ? w.slice(1) : w;
    const cutAt = Math.max(typed.lastIndexOf('/'), process.platform === 'win32' ? typed.lastIndexOf('\\') : -1) + 1;
    const dir = typed.slice(0, cutAt);
    const at = path.resolve(meta?.cwd || o.cwd, dir.replace(/^~(?=[\\/]|$)/, os.homedir()) || '.');
    let list = [];
    try {
      list = fs.readdirSync(at, { withFileTypes: true });
    } catch {
      return [];
    }
    const start = typed.slice(cutAt).toLowerCase();
    return list
      .filter((e) => e.name.toLowerCase().startsWith(start) && (start[0] === '.' || e.name[0] !== '.'))
      .slice(0, 200)
      .map((e) => {
        const p = dir + e.name;
        const d = e.isDirectory();
        return { label: clean(e.name) + (d ? '/' : ''), insert: /\s/.test(p) ? `"${p}${d ? '/' : '" '}` : `${p}${d ? '/' : ' '}` };
      });
  }
  /** What may come after a command. */
  function args(cmd, typed) {
    if (Object.hasOwn(extra.args, cmd)) return extra.args[cmd](typed);
    if (cmd === 'mode') return (meta?.modes.length ? meta.modes : sit.modes).map((m) => ({ label: m.name, note: m.note }));
    if (cmd === 'effort') return meta ? meta.efforts.map((e) => ({ label: e.name })) : sit.efforts.map((e) => ({ label: e }));
    if (cmd === 'theme') return ['auto', 'dark', 'light'].map((label) => ({ label }));
    if (cmd === 'model') {
      if (!ais) {
        ais = [];
        void call('menu').then((r) => ((ais = r.ais), draw()), () => (ais = null));
      }
      return ais.flatMap((a) => (a.models.length ? a.models.map((m) => ({ label: m.name, note: a.name, insert: `${a.name} ${m.name}` })) : [{ label: a.name, note: 'the model it picks itself' }]));
    }
    if ((cmd === 'resume' || cmd === 'threads') && typed) {
      if (!threadsHere) {
        threadsHere = [];
        void call('list', { cwd: o.cwd }).then((r) => ((threadsHere = r.threads), draw()), () => {});
      }
      return cmd === 'resume' ? threadsHere.map((t) => ({ label: t.title, note: ago(t.at), insert: t.id.slice(0, 8) })) : null;
    }
    return null;
  }
  function listLines(list, at, max, row) {
    const top = Math.max(0, Math.min(at - Math.floor(max / 2), list.length - max));
    const ls = list.slice(top, top + max).map((x, i) => row(x, top + i === at));
    if (list.length > max) ls.push(paint([[`    ${at + 1} of ${list.length}`, C.dim]]));
    return ls;
  }

  function panelLines(room) {
    const p = panel;
    const w = cols();
    const ls = [paint([['─'.repeat(w), C.accent]]), ...lines([[clean(p.title), C.bold]], w, [['  ', '']])];
    let row = 0;
    let col = 0;
    let hide = true;
    const list = p.shown();
    const max = Math.max(2, Math.min(p.search ? 12 : 9, room - 8));
    if (p.body?.length) {
      const keep = Math.max(2, room - Math.min(list.length, max) - 6);
      ls.push(...(p.body.length > keep ? [...p.body.slice(0, keep - 1), paint([[`    … ${p.body.length - keep + 1} more lines (ctrl+o shows all)`, C.dim]])] : p.body), '');
    }
    if (p.search) {
      const b = p.box.draw(w - 6);
      row = ls.length;
      col = 4 + b.col;
      hide = false;
      ls.push(paint([['  > ', C.accent], [b.lines[0] || '', '']]) + (p.box.text ? '' : paint([[p.search, C.dim]])));
    }
    if (p.asking) {
      const b = p.box.draw(w - 6);
      row = ls.length + b.row;
      col = 4 + b.col;
      hide = false;
      ls.push(...b.lines.map((l, i) => paint([[i ? '    ' : '  ❯ ', C.accent], [l, '']])), '', paint([['  enter sends it, esc goes back', C.dim]]));
      return { ls, row, col, hide };
    }
    ls.push(
      ...listLines(list, p.at, max, (x, on) => {
        const mark = p.multi ? (p.on.has(x) ? '☑ ' : '☐ ') : '';
        const n = p.search ? '' : `${p.options.indexOf(x) + 1}. `;
        const label = cut(`${n}${mark}${clean(x.label)}`, w - 5);
        const rest = w - 7 - width(label);
        return paint([[on ? '  ❯ ' : '    ', C.accent], [label, on ? st(C.bold, C.accent) : ''], ...(x.note && rest > 8 ? [[`  ${cut(clean(x.note).split('\n')[0], rest)}`, C.dim]] : [])]);
      }),
    );
    if (!list.length) ls.push(paint([['    Nothing matches.', C.dim]]));
    if (p.writing) {
      const b = box.draw(w - 6);
      const top = Math.max(0, b.row - 3);
      ls.push('');
      row = ls.length + b.row - top;
      col = 4 + b.col;
      hide = false;
      ls.push(...b.lines.slice(top, top + 4).map((l, i) => paint([[i + top ? '    ' : '  ❯ ', C.accent], [l, '']])), paint([['  enter sends this as a message and the question stays, esc goes back to it', C.dim]]));
      return { ls, row, col, hide };
    }
    ls.push(paint([[`  ${p.hint ?? (p.multi ? 'space ticks, enter is done, esc leaves it' : 'enter picks, esc leaves it')}`, C.dim]]));
    return { ls, row, col, hide };
  }

  let tick = 0;
  function compose() {
    const w = cols();
    const H = rows() - 1;
    let foot;
    let row = 0;
    let col = 0;
    let hide = false;
    if (panel) {
      const p = panelLines(H);
      foot = p.ls;
      ({ row, col, hide } = p);
    } else {
      const shell = box.text.startsWith('!');
      const edge = shell ? C.yellow : C.dim;
      const b = box.draw(w - 6);
      const max = Math.max(3, Math.floor(H / 2));
      const top = Math.max(0, Math.min(b.row - max + 1, b.lines.length - max));
      foot = [
        paint([[`╭${'─'.repeat(w - 2)}╮`, edge]]),
        ...b.lines.slice(top, top + max).map((l, i) => {
          const ghost = !box.text && !i ? (running ? cut('Say more: it goes in with this turn or after it', w - 7) : '') : '';
          return paint([['│ ', edge], [i + top ? '  ' : '❯ ', shell ? C.yellow : C.accent], [l || ghost, ghost ? C.dim : ''], [' '.repeat(Math.max(0, w - 6 - width(l || ghost))), ''], [' │', edge]]);
        }),
        paint([[`╰${'─'.repeat(w - 2)}╯`, edge]]),
      ];
      row = 1 + b.row - top;
      col = 4 + b.col;
      const of = offers();
      if (of?.list.length) {
        menuAt = Math.min(menuAt, of.list.length - 1);
        const wide = Math.min(Math.max(...of.list.map((x) => width(x.label))), Math.floor(w * 0.6));
        foot.push(...listLines(of.list, menuAt, Math.min(8, Math.max(3, H - foot.length - 4)), (x, on) => paint([[on ? '  ❯ ' : '    ', C.accent], [pad(cut(x.label, wide), wide), on ? st(C.bold, C.accent) : ''], [x.note ? `  ${cut(x.note, Math.max(4, w - wide - 8))}` : '', C.dim]])));
      } else foot.push(...footer());
    }
    const mid = [];
    if (meta?.queue.length && !panel) {
      for (const q of meta.queue.slice(0, 3)) mid.push(paint([[`  ${meta.queuePaused ? 'On hold' : 'Next'}: ${cut(clean(q.text).replace(/\n/g, ' '), w - 14)}`, C.dim]]));
      mid.push(paint([[meta.queuePaused ? '  Enter on an empty box sends them. Up arrow takes the last one back.' : '  Up arrow takes the last one back.', C.dim]]));
    }
    const plan = running && prefs.plan && !panel && todos?.some((t) => t.status !== 'completed') ? todos : null;
    if (plan && H > 14) {
      const n = plan.filter((t) => t.status === 'completed').length;
      const first = Math.max(0, plan.findIndex((t) => t.status !== 'completed'));
      const show = plan.slice(first, first + Math.min(6, H - 14));
      mid.push(paint([[`  Plan, ${n} of ${plan.length} done`, C.dim], ['  ctrl+t hides it', C.dim]]), ...show.map((t) => paint([[t.status === 'completed' ? '  ☑ ' : '  ☐ ', t.status === 'in_progress' ? C.accent : C.dim], [cut(clean(t.text).replace(/\n/g, ' '), w - 5), t.status === 'in_progress' ? C.bold : C.dim]])));
      if (first + show.length < plan.length) mid.push(paint([[`    and ${plan.length - first - show.length} more`, C.dim]]));
    }
    const busy = running || sending;
    if (away) mid.push(paint([[`  ${cut('Kip Agent is closed. This carries on when it is back. Enter starts it.', w - 3)}`, C.yellow]]));
    else if (busy && !panel) {
      const s = Math.floor((Date.now() - (since || Date.now())) / 1000);
      const now = [...items].reverse().find((i) => i.kind === 'tool' && i.status === 'running' && !i.sub);
      const doing = sending && !running ? 'Sending' : now ? (now.cmd ? 'Running a command' : clean(now.line)) : items.some((i) => i.kind === 'text') ? 'Writing' : 'Thinking';
      const tail = ` ${took(s)}${w > 40 ? ' · esc stops it' : ''}`;
      mid.push(paint([[`${SPIN[tick % SPIN.length]} `, C.accent], [cut(doing, Math.max(4, w - 3 - tail.length)), C.accent], [tail, C.dim]]));
    } else if (meta?.wait && !panel) mid.push(paint([[`  ${cut(waitWords(meta.wait, meta.modelName || meta.ai), w - 3)}`, C.yellow]]));
    if (mid.length) mid.push('');
    const up = live(Math.max(0, H - foot.length - mid.length - 1));
    const all = [...up, ...(up.length && up[up.length - 1] !== '' ? [''] : []), ...mid, ...foot];
    const lines2 = all.slice(-H);
    return { lines: lines2, row: Math.max(0, lines2.length - foot.length + row), col, hide };
  }

  const tell = (t, ms = 2500) => {
    flash = t;
    clearTimeout(flashTimer);
    flashTimer = setTimeout(() => {
      flash = '';
      draw();
    }, ms);
    draw();
  };
  const fail = (e) => {
    if (e.code === 5 && !e.refused && tid) return gone();
    say('', ...lines([[clean(e.message), C.red]], cols(), [['✗ ', C.red]]), '');
    if (e.refused) leave();
  };
  /** The app closed, or starts again: the chat waits, and what was typed stays. */
  function gone() {
    if (away) return;
    away = true;
    running = false;
    sending = '';
    if (panel?.card) panel = null;
    progress(0);
    title();
    draw();
  }
  let starting = null;
  const wake = () => (starting ??= Promise.resolve(o.start?.()).finally(() => (starting = null)));
  const guard = (p) => Promise.resolve(p).catch(fail);

  // ── Panels ──
  /** options: [{label, note, value, ask}] ; ask: the pick opens a line to type in. done(value, text). */
  function open(p) {
    panel = {
      at: 0, on: new Set(), box: new Box(), asking: null, opened: Date.now(), ...p,
      // Still typing when it came up: that goes on into the box.
      writing: !!p.card && !!box.text && Date.now() - lastTyped < 600,
      shown() {
        return this.search ? matches(this.options, this.box.text, (x) => `${x.label} ${x.note ?? ''}`) : this.options;
      },
    };
    const i = p.options.findIndex((x) => x.now);
    if (i > 0) panel.at = i;
    draw();
  }
  function close() {
    panel = null;
    draw();
    cards();
  }
  /**
   * Words typed while a card waits are a message, never an answer: "also add…" once pressed a, "and don't ask again".
   * A letter that answers does so only when nothing follows it. True when the key is dealt with.
   */
  function cardText(p, k) {
    const early = Date.now() < p.opened + 350;
    const plain = k.name === 'enter' && !k.ctrl && !k.alt && !k.shift;
    const of = (t) => (/^[1-9]$/.test(t) ? p.options[Number(t) - 1] : p.options[p.keys?.[t.toLowerCase()]]);
    const was = p.held;
    p.held = null;
    clearTimeout(p.clock);
    if (was && plain) return choose(p, of(was)), true;
    if (!p.writing) {
      if (!k.text && k.paste === undefined) {
        if (was) box.put(was);
        return early;
      }
      if (k.text === ' ' && p.multi) return false;
      if (!was && of(k.text ?? '')) {
        if (/\d/.test(k.text) && !early) return false;
        p.held = k.text;
        p.clock = setTimeout(() => {
          if (panel !== p || !p.held) return;
          p.held = null;
          choose(p, of(k.text));
          draw();
        }, early ? 500 : 350);
        return true;
      }
      const other = p.options.find((x) => x.must);
      if (other) {
        // A question with room for words of one's own: these are them.
        p.asking = other;
        p.box.set(was ?? '');
        if (k.paste !== undefined) p.box.put(clean(k.paste));
        else p.box.key(k);
        return true;
      }
      p.fresh = !box.text;
      p.writing = true;
      if (was) box.put(was);
    }
    lastTyped = Date.now();
    if (k.name === 'escape' || k.name === 'up' || k.name === 'down' || (k.ctrl && k.name === 'c')) p.writing = false;
    else if (plain) {
      const said = p.fresh ? { y: 'y', yes: 'y', ok: 'y', n: 'n', no: 'n' }[box.text.trim().toLowerCase()] : undefined;
      p.writing = false;
      if (said && of(said)) {
        box.set('');
        choose(p, of(said));
      } else enter();
    } else if (k.paste !== undefined) box.put(clean(k.paste));
    else box.key(k);
    if (!box.text) p.writing = false;
    clearTimeout(keepTimer);
    keepTimer = setTimeout(keep, 1500);
    return true;
  }
  function panelKey(k) {
    const p = panel;
    const list = p.shown();
    if (p.card && !p.asking && cardText(p, k)) return draw();
    if (p.asking) {
      if (k.name === 'escape') {
        p.asking = null;
        p.box.set('');
      } else if (k.name === 'enter' && !k.ctrl && !k.alt && !k.shift) {
        const t = p.box.text.trim();
        if (!t && p.asking.must) return;
        const x = p.asking;
        close2(p, x, t);
      } else if (k.name === 'enter') p.box.put('\n');
      else if (k.paste) p.box.put(clean(k.paste));
      else p.box.key(k) || (k.name === 'up' ? p.box.vertical(-1) : k.name === 'down' && p.box.vertical(1));
      return draw();
    }
    if (k.name === 'escape' || (k.ctrl && k.name === 'c')) {
      panel = null;
      p.cancel?.();
      draw();
      return cards();
    }
    if (k.ctrl && k.name === 'o') {
      if (p.whole) say(...p.whole(), '');
      return;
    }
    if (k.name === 'up' || (k.ctrl && k.name === 'p')) p.at = (p.at - 1 + list.length) % Math.max(1, list.length);
    else if (k.name === 'down' || (k.ctrl && k.name === 'n') || k.name === 'tab') p.at = (p.at + 1) % Math.max(1, list.length);
    else if (k.name === 'pagedown') p.at = Math.min(list.length - 1, p.at + 8);
    else if (k.name === 'pageup') p.at = Math.max(0, p.at - 8);
    else if (k.name === 'enter') {
      if (p.multi && !list[p.at]?.ask) {
        panel = null;
        p.done([...p.on].map((x) => x.value));
        draw();
        return cards();
      }
      if (list[p.at]) choose(p, list[p.at]);
    } else if (p.search) {
      if (k.paste) p.box.put(clean(k.paste).replace(/\n/g, ' '));
      else p.box.key(k);
      p.at = 0;
    } else if (k.text === ' ' && p.multi && list[p.at] && !list[p.at].ask) p.on.has(list[p.at]) ? p.on.delete(list[p.at]) : p.on.add(list[p.at]);
    else if (/^[1-9]$/.test(k.text ?? '') && list[Number(k.text) - 1]) {
      p.at = Number(k.text) - 1;
      if (p.multi && !list[p.at].ask) p.on.has(list[p.at]) ? p.on.delete(list[p.at]) : p.on.add(list[p.at]);
      else choose(p, list[p.at]);
    } else if (k.text && p.keys?.[k.text.toLowerCase()] !== undefined) choose(p, p.options[p.keys[k.text.toLowerCase()]]);
    draw();
  }
  function choose(p, x) {
    if (x.ask) {
      p.asking = x;
      p.box.set('');
      return draw();
    }
    close2(p, x, '');
  }
  function close2(p, x, t) {
    panel = null;
    p.done(x.value, t);
    draw();
    cards();
  }

  // ── What waits for the person ──
  const answered = new Set();
  function cards() {
    if (page || (panel && !panel.card)) return;
    const it = items.find((i) => i.status === 'pending' && !put.has(i.id) && !answered.has(i.id) && ['approval', 'question', 'plan', 'checkpoint', 'handover', 'signin', 'secret', 'memory'].includes(i.kind));
    if (panel?.card && panel.card !== it?.id) panel = null; // answered somewhere else
    if (!it || panel) return draw();
    setTimeout(title);
    const send = (d) => {
      answered.add(it.id);
      since = Date.now();
      guard(call('answer', { thread: tid, item: it.id, d }));
    };
    const later = () => {
      put.add(it.id);
      tell('Set aside. Answer it in Kip Agent, or type /answer.', 5000);
    };
    ring(it.kind === 'question' ? 'Kip has a question' : 'Kip needs you');
    const body = (t) => lines([[clean(t), '']], cols(), [['  ', '']]);
    if (it.kind === 'approval') {
      const edits = it.edits.length ? diffLines(it.edits, 200) : [];
      const what = it.cmd ? lines([[clean(it.cmd), C.bold]], cols(), [['  $ ', C.dim]]) : it.detail && !edits.length ? body(it.detail) : [];
      const lead = [...what, ...edits];
      if (it.reason) lead.push(...lines([[clean(it.reason), C.dim]], cols(), [['  ', '']]));
      // Its plain no is ours: that one takes along what to do instead.
      const own = it.options?.filter((x) => x.kind !== 'reject_once').map((x) => ({ label: x.name, value: { kind: 'approval', allow: /^allow/.test(x.kind), optionId: x.id } }));
      const opts = own ?? [
        { label: 'Yes', value: { kind: 'approval', allow: true } },
        ...(it.canAlways ? [{ label: "Yes, and don't ask again", note: it.always?.note, value: { kind: 'approval', allow: true, always: true } }] : []),
      ];
      open({
        card: it.id, title: it.title, body: lead, whole: () => ['', ...lead], options: [...opts, { label: 'No', note: 'say what to do instead, or just press enter', ask: true, value: 'no' }],
        keys: { y: 0, n: opts.length }, hint: 'enter picks, esc says no and stops it',
        done: (v, t) => send(v === 'no' ? { kind: 'approval', allow: false, message: t || undefined, ...(own ? { optionId: (it.options.find((x) => x.kind === 'reject_once') ?? it.options.find((x) => /^reject/.test(x.kind)))?.id } : {}) } : v),
        cancel: () => {
          send({ kind: 'approval', allow: false });
          stop();
        },
      });
    } else if (it.kind === 'plan') {
      const lead = markdown(clean(it.plan), cols() - 4).map((l) => `  ${l}`);
      say('', paint([['● ', C.accent], ['Its plan', C.bold]]), '', ...lead, '');
      open({ card: it.id, title: 'Go ahead with this plan?', options: [{ label: 'Yes', value: true }, { label: 'No, keep planning', note: 'say what to change', ask: true, value: false }], keys: { y: 0, n: 1 }, done: (v, t) => send({ kind: 'plan', approve: v, feedback: t || undefined }), cancel: later });
    } else if (it.kind === 'question') {
      const got = {};
      const step = (n) => {
        const q = it.questions[n];
        if (!q) return send({ kind: 'question', answers: got });
        const next = (a) => {
          got[q.question] = a;
          step(n + 1);
        };
        open({
          card: it.id, title: q.question, multi: !!q.multiSelect, options: [...(q.options ?? []).map((x) => ({ label: x.label, note: x.description, value: x.label })), { label: 'Something else', ask: true, must: true, value: null }],
          done: (v, t) => {
            const p = v === null ? t : Array.isArray(v) ? v.join(', ') : v;
            if (p) next(p);
            else step(n);
          },
          cancel: () => send({ kind: 'question', answers: null }),
        });
      };
      step(0);
    } else if (it.kind === 'checkpoint') open({ card: it.id, title: it.text, options: [{ label: 'Keep going', value: true }, { label: 'Stop here', value: false }], keys: { y: 0, n: 1 }, done: (v) => send({ kind: 'checkpoint', go: v }), cancel: later });
    else if (it.kind === 'handover') open({ card: it.id, title: it.byPerson ? 'You have the browser.' : `It needs you in Chrome: ${it.reason}`, options: [{ label: "Done, it can go on", value: true }, { label: "I won't do it", value: false }], done: (v) => send({ kind: 'handover', done: v }), cancel: later });
    else if (it.kind === 'memory') open({ card: it.id, title: 'Remember this?', body: body(it.text), options: [{ label: 'Yes', value: true }, { label: 'No', value: false }], keys: { y: 0, n: 1 }, done: (v) => send({ kind: 'memory', save: v }), cancel: () => void put.add(it.id) });
    else {
      const t = it.kind === 'secret' ? `It asks for a secret (${it.name}). Secrets are typed in Kip Agent only.` : `${it.agent} needs you to sign in. That happens in Kip Agent.`;
      open({ card: it.id, title: t, options: [{ label: 'Show Kip Agent', value: true }, { label: 'Later', value: false }], done: (v) => (put.add(it.id), v && guard(call('/open', { thread: tid }))), cancel: later });
    }
  }

  // ── The thread ──
  let seenTitle = '';
  function title() {
    const t = `${running ? '✳ ' : panel?.card ? '● ' : ''}${meta && meta.title !== 'New thread' ? clean(meta.title) : folder.name} · Kip`;
    if (t === seenTitle) return;
    seenTitle = t;
    out.write(`\x1b]0;${t}\x07`);
  }
  async function follow() {
    const g = gen;
    while (!done && g === gen && tid) {
      let v;
      try {
        v = await call('view', { thread: tid, from: base, tag, ...(!tag && !base && !whole ? { tail: TAIL } : {}) });
      } catch (e) {
        if (done || g !== gen) return;
        fail(e);
        if (e.refused) return;
        await new Promise((r) => setTimeout(r, e.code === 5 ? 700 : 1500));
        tag = '';
        continue;
      }
      if (done || g !== gen) return;
      if (away) {
        away = false;
        tell('Kip Agent is back.');
      }
      const at = v.total - v.items.length;
      // Shorter than what is printed: gone back in the app or here.
      if (v.total < base) {
        redo();
        continue;
      }
      if (!base && at > 0) {
        base = at;
        say(paint([[`  ${v.before ? `${v.before} earlier message${v.before === 1 ? '' : 's'} of yours and what followed are` : 'The start of it is'} not shown. /history shows it all.`, C.dim]]), '');
      }
      if (at > base) {
        await new Promise((r) => setTimeout(r, 200));
        continue;
      }
      tag = v.tag;
      const was = running;
      meta = v.meta;
      others = v.others;
      running = v.running;
      items = v.items;
      if (running && !was) since = Date.now();
      for (const it of items) if (it.todos?.length && !it.sub) todos = it.todos;
      if (running || items.length) sending = '';
      if (was && !running) {
        progress(0);
        if (since && Date.now() - since > 15_000 && !items.some((i) => i.status === 'pending')) ring(`${meta.title === 'New thread' ? folder.name : meta.title}: done`);
        files = null;
      } else if (running && !was) progress(3);
      settle();
      cards();
      title();
      draw();
      loaded();
    }
  }
  /** Show another thread, or this one from the start. */
  function show(id, wipe) {
    gen++;
    if (id !== tid) whole = false;
    tid = id;
    meta = null;
    running = false;
    items = [];
    base = 0;
    tag = '';
    sending = '';
    partly.clear();
    helped.clear();
    planned.clear();
    todos = null;
    away = false;
    files = null;
    threadsHere = null;
    if (wipe) {
      out.write('\x1b[2J\x1b[3J\x1b[H');
      shown = [];
      above = [];
      caret = 0;
      header();
    }
    title();
    draw();
    if (!tid) return Promise.resolve();
    void follow();
    return new Promise((r) => {
      loaded = r;
      setTimeout(r, 5000);
    });
  }
  const redo = () => show(tid, true);
  const TAIL = 150;

  async function submit(text, how) {
    const had = new Map(chips);
    const ran = bang;
    // Pasted blocks go back in as they were; pictures go along as files.
    const pics = [];
    let t = text;
    for (const [k, v] of chips) {
      if (!t.includes(k)) continue;
      if (v.file) pics.push(v.file);
      if (v.text !== undefined) t = t.split(k).join(v.text);
    }
    // Only what the person typed names a picture, not what another thread said.
    for (const m of t.matchAll(/@(?:"([^"]+)"|(\S+))/g)) {
      const f = path.resolve(meta?.cwd || o.cwd, m[1] ?? m[2]);
      if (PIC.test(f) && fs.existsSync(f)) pics.push(f);
    }
    // Another thread named with @: its end goes along, so any AI can use it.
    for (const [k, v] of had) {
      if (!v.thread || !text.includes(k)) continue;
      const { items: its } = await call('view', { thread: v.thread.id, from: 0, tail: 60 });
      const talk = its.filter((i) => (i.kind === 'user' && !i.machine) || (i.kind === 'text' && !i.sub)).map((i) => `${i.kind === 'user' ? 'Me' : 'AI'}: ${mineOf(i.text)}`).join('\n\n');
      t += `${FROM}"${v.thread.title}":\n${talk.length > 12_000 ? `…${talk.slice(-12_000)}` : talk}`;
    }
    // Not behind a command: it would read it as its own words.
    const along = t.startsWith('/') ? null : brought;
    if (along) {
      t = `${t}${BROUGHT}${along.text}`;
      brought = null;
    }
    if (bang) t = `${t}${RAN}${bang}`;
    bang = '';
    chips.clear();
    sending = t;
    since = Date.now();
    draw();
    const go = async () => {
      if (!tid) {
        if (!draft.provider) throw new Error('No AI is set up yet. /open shows Kip Agent: Settings, Models.');
        const r = await call('begin', { cwd: o.cwd, pick: draft, mode: draft.mode, effort: draft.effort, worktree: !!o.worktree });
        await call('say', { thread: r.id, text: t, files: pics });
        show(r.id);
        sending = t;
      } else await call('say', { thread: tid, text: t, files: pics, how });
    };
    try {
      // Closed: it starts, and the message goes in then. Only when it is sure that the message never got there.
      await (away ? wake().then(go) : go().catch((e) => {
        if (!e.unsent || !o.start) throw e;
        tell('Starting Kip Agent.', 20_000);
        return wake().then(go);
      }));
      setTimeout(() => {
        if (sending === t && !running) {
          sending = '';
          draw();
        }
      }, 20_000);
    } catch (e) {
      sending = '';
      // Back as it was, with what it carried.
      if (!box.text) box.set(text);
      for (const [k, v] of had) chips.set(k, v);
      bang = ran + bang;
      brought = along ?? brought;
      throw e;
    }
  }

  // ── Commands ──
  const need = () => {
    if (tid) return true;
    tell('There is no thread yet. Type what you want done.');
    return false;
  };
  function stop() {
    if (!running) return;
    tell('Stopping it.');
    guard(call('halt', { thread: tid }));
  }
  async function pickModel(words) {
    const { ais } = await call('menu');
    // The AI in use first; the rest as they come in the app.
    const cur = meta?.provider ?? draft.provider;
    const rows2 = [...ais.sort((a, b) => Number(b.id === cur) - Number(a.id === cur)).flatMap((a) => (a.models.length ? a.models : [{ id: '', name: a.name, note: '', own: true }]).map((m) => ({ label: m.name, note: m.own ? 'the model it picks itself' : `${a.name}${m.note ? ` · ${m.note}` : ''}`, value: { provider: a.id, model: m.id, ai: a.name, modelName: m.id ? m.name : '', named: false, picked: !!m.id }, now: a.id === cur && m.id === (meta?.model ?? draft.model) })))];
    if (sit.auto && tid) rows2.unshift({ label: 'Auto', note: 'picks a model for each message', value: { auto: true } });
    const take = async (v) => {
      if (tid) {
        await call('set', v.auto ? { thread: tid, auto: true } : { thread: tid, provider: v.provider, model: v.model });
        if (!v.auto) Object.assign(draft, v);
      } else Object.assign(draft, v);
      tell(v.auto ? 'Auto picks from here on.' : `${v.ai}${v.modelName ? ` · ${v.modelName}` : ''} from here on.`);
    };
    if (words) {
      // "codex gpt-5" names both; one word may be an AI or a model.
      const q = words.toLowerCase();
      const hit = rows2.find((r) => r.label.toLowerCase() === q || r.value.model === q) ?? ais.map((a) => a.name.toLowerCase() === q && rows2.find((r) => r.value.provider === a.id)).find(Boolean) ?? matches(rows2, q, (r) => `${r.value.ai ?? ''} ${r.label}`)[0] ?? matches(rows2, q, (r) => r.label)[0];
      if (!hit) return tell(`Nothing called "${words}" is on. /model lists them.`);
      return take(hit.value);
    }
    open({ title: 'Which AI?', search: 'Type to search', options: rows2, done: (v) => guard(take(v)) });
  }
  async function setMode(id) {
    if (tid) {
      await call('set', { thread: tid, mode: id });
      if (meta) meta.mode = id;
    }
    // Another agent's own mode ids mean nothing to the next thread.
    if (sit.modes.some((m) => m.id === id)) draft.mode = id;
    draw();
  }
  function pickMode(word) {
    const list = meta?.modes.length ? meta.modes : sit.modes;
    if (word) {
      const id = MODE_WORDS[word.toLowerCase()] ?? word;
      const want = sit.modes.find((m) => m.id === id)?.rank;
      const hit = list.find((m) => m.id === id || m.name.toLowerCase() === word.toLowerCase()) ?? list.find((m) => m.rank === want);
      return hit ? setMode(hit.id) : tell(`There is no mode "${word}" here. /mode lists them.`);
    }
    open({ title: 'How much may it do without asking?', options: list.map((m) => ({ label: m.name, note: m.note, value: m.id, now: m.id === (meta?.mode ?? draft.mode) })), done: (v) => guard(setMode(v)) });
  }
  async function pickThread(all, words) {
    const r = await call('list', { cwd: o.cwd, all });
    if (!r.threads.length) return tell(all ? 'You have no threads yet.' : 'No threads in this folder yet. /threads shows all.');
    const options = r.threads.map((t) => ({ label: t.title, note: `${t.state ? `${t.state === 'needs' ? 'needs you' : t.state} · ` : ''}${ago(t.at)} · ${t.ai}${all ? ` · ${t.folder}` : ''}`, value: t.id }));
    const hit = words && (r.threads.find((t) => t.id.startsWith(words)) ?? matches(r.threads, words, (t) => t.title)[0]);
    if (hit) return show(hit.id, true);
    open({ title: all ? 'Your threads' : 'Threads in this folder', search: 'Type to search', options, done: (v) => show(v, true) });
  }
  async function rewindTo() {
    if (!need()) return;
    if (running) return tell('It is working. Esc stops it first.');
    const v = await call('view', { thread: tid, from: 0, only: 'user' });
    const mine = v.items.filter((i) => !i.machine).reverse();
    if (!mine.length) return tell('Nothing to go back to.');
    open({
      title: 'Go back to before which message?',
      options: mine.map((i) => ({ label: cut(mineOf(i.text).replace(/\n/g, ' '), 90), value: i })),
      search: 'Type to search',
      done: (i) =>
        open({
          title: 'Go back with what?',
          options: [...(i.back ? [{ label: 'The chat and the files', value: 'both' }, { label: 'The files only', value: 'files' }] : []), { label: 'The chat only', note: i.back ? '' : 'there is no copy of the files from then', value: 'chat' }],
          done: (what) =>
            guard(
              call('back', { thread: tid, item: i.id, what }).then(async (r) => {
                if (what !== 'files') {
                  await redo();
                  box.set(mineOf(i.text));
                }
                note(r.message);
              }),
            ),
        }),
    });
  }
  async function usage() {
    const { limits } = await call('limits');
    const ls = ['', paint([['● ', C.accent], ['Usage', C.bold]])];
    if (meta?.context?.max) {
      ls.push(paint([[`  This thread: ${kilo(meta.context.used)} of ${kilo(meta.context.max)} tokens in its memory${meta.costUsd > 0 ? `, $${meta.costUsd.toFixed(2)} so far` : ''}`, '']]));
      for (const p of meta.context.parts ?? []) ls.push(paint([[`    ${clean(p.name)}: ${kilo(p.tokens)}`, C.dim]]));
    }
    const WIN = { five_hour: '5 hours', seven_day: '7 days', seven_day_opus: '7 days, Opus', seven_day_sonnet: '7 days, Sonnet' };
    for (const l of limits) {
      const name = l.name ?? (WIN[l.type] ? `Claude, ${WIN[l.type]}` : '');
      if (!name || l.brief) continue;
      const pct = l.utilization === undefined ? null : Math.round(l.utilization <= 1 ? l.utilization * 100 : l.utilization);
      const val = l.value ?? (pct !== null ? `${pct}% used` : l.why ?? '');
      if (!val) continue;
      const bar = pct !== null && !l.value ? [['█'.repeat(Math.round(Math.min(100, pct) / 5)), pct >= 90 ? C.red : pct >= 70 ? C.yellow : C.accent], ['░'.repeat(20 - Math.round(Math.min(100, pct) / 5)) + ' ', C.dim]] : [];
      ls.push(paint([['  ', ''], ...bar, [`${clean(name)}: ${clean(val)}`, ''], [l.resetsAt ? `  resets ${new Date(l.resetsAt).toLocaleString([], { weekday: 'short', hour: '2-digit', minute: '2-digit' })}` : '', C.dim]]));
    }
    if (ls.length === 2) ls.push(paint([['  Nothing measured yet.', C.dim]]));
    say(...ls, '');
  }
  function help() {
    const keys = [['enter', 'send it'], ['ctrl+j, or \\ then enter', 'a new line'], ['esc', 'stop it. Twice on an empty box: go back to an earlier message'], ['shift+tab', 'the next mode'], ['@', 'name a file'], ['!', 'run a shell command yourself; the AI sees what it printed'], ['#', 'remember something about you, for every AI'], ['up, down', 'earlier messages'], ['ctrl+r', 'search them'], ['ctrl+o', 'whole outputs and thinking, on and off'], ['alt+v', 'the picture on your clipboard'], ['ctrl+g', 'write it in your own editor'], ['ctrl+t', 'the plan above the box, on and off'], [process.platform === 'win32' ? 'ctrl+z' : 'ctrl+_', 'undo in the box'], ['tab', 'after "!" or a command: what can follow'], ['ctrl+l', 'draw it all again'], ['ctrl+c', 'empty the box. Twice: leave']];
    const w = Math.max(...keys.map((k) => width(k[0])));
    const cw = Math.max(...[...COMMANDS, ...extra.commands].map(([n, , h]) => width(`/${n} ${h ?? ''}`)));
    say('', paint([['● ', C.accent], ['Keys', C.bold]]), ...keys.map(([k, t]) => paint([[`  ${k.padEnd(w)}  `, C.accent2], [cut(t, cols() - w - 5), '']])), '', paint([['● ', C.accent], ['Commands', C.bold]]), ...[...COMMANDS, ...extra.commands].map(([n, t, h]) => paint([[`  ${`/${n} ${h ?? ''}`.padEnd(cw)}  `, C.accent2], [cut(t, Math.max(8, cols() - cw - 5)), '']])), '', paint([['  A skill or a command of the AI itself works the same way: /name.', C.dim]]), '');
  }
  const lastReply = async () => (tid ? [...(await call('view', { thread: tid, from: 0, only: 'text' })).items].reverse().find((i) => !i.sub && i.text.trim())?.text : undefined);
  async function picture() {
    const { path: f } = await call('picture');
    if (!f) return tell('There is no picture on the clipboard.');
    const k = `[Picture ${++nth}]`;
    chips.set(k, { file: f });
    box.put(`${k} `);
    draw();
  }

  async function command(line) {
    const m = /^\/([\w:.-]+)\s*([\s\S]*)$/.exec(line);
    if (!m) return submit(line);
    const cmd = extra.alias[m[1]] ?? ALIAS[m[1]] ?? m[1];
    const arg = m[2].trim();
    if (Object.hasOwn(extra.run, cmd)) return extra.run[cmd](arg);
    switch (cmd) {
      case 'help': return help();
      case 'exit': return leave();
      case 'new': return show('', true);
      case 'model': return pickModel(arg);
      case 'mode': return pickMode(arg);
      case 'effort': {
        const list = meta ? meta.efforts : sit.efforts.map((e) => ({ id: e, name: e }));
        if (!list.length) return tell('This AI has no such setting.');
        const set = async (id) => {
          if (tid) await call('set', { thread: tid, effort: id, effortId: meta?.effortId });
          if (sit.efforts.includes(id)) draft.effort = id;
          tell(`Effort: ${id}.`);
        };
        const hit = arg && list.find((e) => e.id === arg.toLowerCase() || e.name.toLowerCase() === arg.toLowerCase());
        if (hit) return set(hit.id);
        return open({ title: 'How hard should it think?', options: list.map((e) => ({ label: e.name, value: e.id, now: e.id === (meta?.effort ?? draft.effort) })), done: (v) => guard(set(v)) });
      }
      case 'resume': return pickThread(false, arg);
      case 'threads': return pickThread(true, arg);
      case 'kip': {
        const r = await call('kip');
        await show(r.id, true);
        if (arg) await submit(arg);
        return;
      }
      case 'rewind': return rewindTo();
      case 'fork': {
        if (!need()) return;
        const r = await call('fork', { thread: tid });
        await show(r.id, true);
        return note('This is a copy. The first thread stays as it was.');
      }
      case 'compact': return need() && submit(line);
      case 'usage': return usage();
      case 'copy': {
        const t = await lastReply();
        if (!t) return tell('There is no reply to copy yet.');
        await call('copy', { text: t });
        return tell('Copied.');
      }
      case 'paste': return picture();
      case 'answer': return put.clear(), cards();
      case 'init': case 'commit': return submit(PROMPTS[cmd] + (arg ? `\n\n${arg}` : ''));
      case 'rename': return need() && (arg ? (await call('set', { thread: tid, title: arg }), tell('Renamed.')) : tell('Say the name: /rename and the name.'));
      case 'history': return need() && ((whole = true), redo());
      case 'editor': return editor();
      case 'vim':
        setPref('vim', !prefs.vim);
        Object.assign(modal, { on: false, wait: '' });
        return tell(prefs.vim ? "vi's keys are on. Esc leaves insert mode; esc again stops the AI." : "vi's keys are off.", 4000);
      case 'bell': return setPref('bell', !prefs.bell), tell(prefs.bell ? 'It rings when it is done or needs you and you are looking elsewhere.' : 'No more sound.', 4000);
      case 'theme': {
        const set = (v) => (setPref('theme', v), theme(), tid ? redo() : show('', true));
        if (['auto', 'dark', 'light'].includes(arg)) return set(arg);
        return open({ title: 'Colours for which background?', options: [{ label: 'As the terminal says', note: bg ? '' : 'yours does not say, so dark', value: 'auto' }, { label: 'Dark', value: 'dark' }, { label: 'Light', value: 'light' }].map((x) => ({ ...x, now: x.value === prefs.theme })), done: set });
      }
      case 'statusline':
        open({ title: 'What should the line under the box show?', multi: true, options: PARTS.map(([value, label]) => ({ label, value })), done: (v) => (setPref('hide', PARTS.map((p) => p[0]).filter((p) => !v.includes(p))), draw()) });
        for (const x of panel.options) if (!prefs.hide.includes(x.value)) panel.on.add(x);
        return draw();
      case 'project': {
        const r = await call('keep', { cwd: o.cwd });
        folder = { name: r.name, project: true };
        return tell(r.had ? `It is in ${r.name} already.` : `${r.name} is a project now.`);
      }
      case 'open': return void (await call('/open', { thread: tid || undefined }));
      case 'stop': return running ? stop() : tell('It is not working.');
      default:
        if (!skills.length) skills = (await call('skills').catch(() => ({ skills: [] }))).skills;
        if ([...(meta?.commands ?? []), ...skills].some((c) => c.name === m[1])) return submit(line);
        // A path is no command: "/etc/hosts is wrong".
        if (/[/.]/.test(line.split(/\s/)[0].slice(1))) return submit(line);
        box.set(line);
        return tell(`There is no /${m[1]}. Type / to see them.`);
    }
  }
  /** The message in the person's own editor. The terminal is the editor's until it ends. */
  async function editor() {
    const cmd = editorOf(env);
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kip-'));
    const f = path.join(dir, 'message.md');
    fs.writeFileSync(f, box.text, { mode: 0o600 });
    flash = 'Your editor has the message. Close it to come back.';
    frame();
    paused = true;
    restore();
    input.pause();
    const n = await new Promise((r) => spawn(`${cmd} "${f}"`, { shell: true, stdio: [input.fd ?? 'inherit', 'inherit', 'inherit'] }).on('error', () => r(-1)).on('close', r));
    const t = fs.readFileSync(f, 'utf8').replace(/^\ufeff/, '').replace(/\r\n?/g, '\n').replace(/\n$/, '');
    fs.rmSync(dir, { recursive: true, force: true });
    paused = false;
    flash = '';
    setup();
    if (n) tell(`${cmd} did not work here. Set EDITOR to the one you use.`, 5000);
    else box.set(t);
    draw();
    cards();
  }
  const PARTS = [['ai', 'The AI and its model'], ['effort', 'How hard it thinks'], ['context', 'How full its memory is'], ['cost', 'What the thread cost, where the AI says'], ['threads', 'Other threads at work'], ['more', 'What else there is to say'], ['folder', 'The folder'], ['branch', 'The branch, for a thread with its own copy']];

  /** ! runs in the person's own shell, in this folder. */
  function shell(cmd) {
    return new Promise((resolve) => {
      const cwd = meta?.cwd || o.cwd;
      let text = '';
      let left = '';
      const child = spawn(cmd, { shell: true, cwd, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
      say('', ...lines([[clean(cmd), C.bold]], cols(), [['! ', C.yellow]]));
      const add = (d) => {
        text += d;
        const ls = (left + clean(String(d))).split('\n');
        left = ls.pop();
        if (ls.length) say(...ls.map((l) => `  ${cut(l, cols() - 3)}` || ' '));
      };
      child.stdout.setEncoding('utf8').on('data', add);
      child.stderr.setEncoding('utf8').on('data', add);
      child.on('error', (e) => add(`${e.message}\n`));
      job = child;
      child.on('close', (n) => {
        job = null;
        if (left) say(`  ${cut(left, cols() - 3)}`);
        say(...(n ? [paint([[`  It ended with ${n}.`, C.red]])] : []), '');
        const t = clean(text);
        bang += `$ ${cmd}\n${t.length > 8000 ? `${t.slice(0, 4000)}\n…\n${t.slice(-4000)}` : t}\n`;
        resolve();
      });
    });
  }
  let job = null;
  function killJob() {
    if (process.platform === 'win32') execFile('taskkill', ['/pid', String(job.pid), '/t', '/f'], { windowsHide: true }, () => {});
    else job.kill('SIGINT');
  }

  function enter() {
    const text = box.text.trim();
    if (!text) {
      if (meta?.queuePaused && meta.queue.length) guard(call('queue', { thread: tid, do: 'go' }));
      return;
    }
    if (job) return tell('Your command is still running. Esc stops it.');
    box.set('');
    Object.assign(modal, { on: false, wait: '' });
    menuOff = '';
    histAt = -1;
    setTimeout(keep);
    if (![...chips.keys()].some((k) => text.includes(k))) remember(text);
    if (Object.hasOwn(extra.prefix, text[0]) && text.length > 1) return void guard(extra.prefix[text[0]](text.slice(1).trim()));
    if (text.startsWith('!') && text.length > 1) return void guard(shell(text.slice(1).trim()));
    guard(text.startsWith('/') && !text.includes('\n') ? command(text) : submit(text));
  }
  function recall(d) {
    if (histAt < 0) {
      if (d > 0 || !hist.length) return;
      histDraft = box.text;
      histAt = hist.length;
    }
    histAt += d;
    if (histAt < 0) histAt = 0;
    if (histAt >= hist.length) {
      histAt = -1;
      box.set(histDraft);
    } else box.set(hist[histAt]);
    menuOff = box.text;
  }

  // ── Keys ──
  let lastTyped = 0;
  function key(k) {
    if (k.osc !== undefined) {
      const c = background(k.osc);
      if (c) (bg = c), theme(), draw(), heard();
      return;
    }
    if (k.focus !== undefined) return void (front = k.focus);
    if (page) {
      if (page.key?.(k)) return draw();
      if (k.name === 'escape' || k.text === 'q' || (k.ctrl && k.name === 'c')) closePage();
      return;
    }
    if (panel) return panelKey(k);
    if (k.text || k.paste !== undefined) lastTyped = Date.now();
    clearTimeout(keepTimer);
    keepTimer = setTimeout(keep, 1500);
    if (prefs.vim && !(k.name === 'escape' && !modal.on && offers()?.list.length)) {
      const was = box.text;
      const v = vi(box, k, modal);
      if (v) {
        if (typeof v === 'string') recall(v === 'up' ? -1 : 1);
        else if (box.text !== was) histAt = -1;
        return draw();
      }
      if (modal.on && k.text) return;
    }
    if (k.name === 'tab' && !box.text && !tid && sit.last) return void show(sit.last.id, true);
    if (k.name === 'tab' && box.text[0] === '!' && tabbed !== box.text.slice(0, box.at)) {
      tabbed = box.text.slice(0, box.at);
      menuAt = 0;
      menuOff = '';
      const l = offers()?.list ?? [];
      if (l.length !== 1) return l.length ? draw() : tell('No file starts with that.');
    }
    const of = offers();
    const menu = of?.list.length ? of.list : null;
    if (menu) {
      if (k.name === 'up' || k.name === 'down') {
        menuAt = (menuAt + (k.name === 'up' ? -1 : 1) + menu.length) % menu.length;
        return draw();
      }
      // "/model" and enter with nothing after it: the whole list, not the first of it.
      const bare = of.arg && k.name === 'enter' && of.from === box.at && !menuAt;
      if (!bare && (k.name === 'tab' || (k.name === 'enter' && !k.ctrl && !k.alt && !k.shift))) {
        const x = menu[Math.min(menuAt, menu.length - 1)];
        if (x.thread) {
          const c = `[Thread ${++nth}: ${cut(clean(x.thread.title).replace(/[[\]\n]/g, ' '), 40)}]`;
          chips.set(c, { thread: x.thread });
          x.insert = `${c} `;
        }
        box.mark('set');
        box.text = box.text.slice(0, of.from) + x.insert + box.text.slice(box.at);
        box.at = of.from + x.insert.length;
        menuAt = 0;
        // A command that needs nothing more goes at once; one with words to add waits for them on tab.
        if (k.name === 'enter' && (of.arg || (of.from === 0 && x.label.startsWith('/'))) && x.go) return enter();
        return draw();
      }
      if (k.name === 'escape') {
        menuOff = box.text;
        return draw();
      }
    }
    if (k.paste !== undefined) {
      const t = clean(k.paste);
      const file = t.trim().replace(/^["']|["']$/g, '').replace(/\\ /g, ' ');
      if (!t.trim()) return void guard(picture()); // some terminals send an empty paste for a picture
      if (PIC.test(file) && !file.includes('\n') && path.isAbsolute(file) && fs.existsSync(file)) {
        const c = `[Picture ${++nth}]`;
        chips.set(c, { file });
        box.put(`${c} `);
      } else if (t.split('\n').length > 6 || t.length > 1200) {
        const c = `[Pasted text ${++nth}, ${t.split('\n').length} lines]`;
        chips.set(c, { text: t });
        box.put(c);
      } else box.put(t);
      return draw();
    }
    if (k.name === 'enter') {
      if (k.ctrl || k.alt || k.shift) box.put('\n');
      else if (box.text[box.at - 1] === '\\') {
        box.cutTo(box.at - 1);
        box.put('\n');
      } else enter();
      return draw();
    }
    if (k.name === 'escape') {
      if (job) return killJob();
      if (running) return stop();
      if (Date.now() - lastEsc < 700) {
        lastEsc = 0;
        if (box.text) box.set('');
        else if (tid) return void guard(rewindTo());
      } else lastEsc = Date.now();
      return draw();
    }
    if (k.name === 'backtab') {
      const list = meta?.modes.length ? meta.modes : sit.modes;
      const i = list.findIndex((m) => m.id === (meta?.mode ?? draft.mode));
      // Full access is picked by name (/mode full), or kept going from: never a step on the way round.
      const ring = list.filter((m) => m.rank !== 4 || m.id === list[i]?.id);
      const now = ring.findIndex((m) => m.id === list[i]?.id);
      if (ring.length > 1) guard(setMode(ring[(now + 1) % ring.length].id));
      return;
    }
    if (k.name === 'up' || k.name === 'down') {
      const d = k.name === 'up' ? -1 : 1;
      if (d < 0 && !box.text && meta?.queue.length) {
        const q = meta.queue[meta.queue.length - 1];
        box.set(clean(q.text));
        guard(call('queue', { thread: tid, do: 'drop', id: q.id }));
      } else if (histAt >= 0 || !box.vertical(d)) recall(d);
      return draw();
    }
    if (k.alt && k.name === 'v') return void guard(picture());
    if (k.ctrl) {
      if (k.name === 'c') {
        if (job) return killJob();
        if (box.text) {
          box.set('');
          return draw();
        }
        if (Date.now() - lastC < 1500) return leave();
        lastC = Date.now();
        if (running) stop();
        return tell(running ? 'Stopping it. Ctrl+C again leaves; what is running in other threads goes on.' : 'Ctrl+C again leaves.', 1500);
      }
      if (k.name === 'g') return void guard(editor());
      if (k.name === 't') {
        setPref('plan', !prefs.plan);
        return tell(prefs.plan ? 'The plan shows above the box while it works.' : 'The plan is hidden.');
      }
      if (k.name === 'd' && !box.text) return leave();
      if (k.name === 'd') return box.cutTo(box.step(1)), draw();
      if (k.name === 'l') return redo();
      if (k.name === 'o') {
        full = !full;
        if (tid) redo();
        return tell(full ? 'Whole outputs. Ctrl+O folds them again.' : 'Folded again.');
      }
      if (k.name === 'r') {
        if (!hist.length) return tell('No earlier messages.');
        return open({ title: 'Earlier messages', search: 'Type to search', options: [...hist].reverse().map((h) => ({ label: h.replace(/\n/g, ' '), value: h })), done: (v) => box.set(v) });
      }
      if (k.name === 'z' && process.platform !== 'win32') {
        restore();
        process.once('SIGCONT', () => {
          setup();
          shown = [];
          caret = 0;
          shownCol = 0;
          draw();
        });
        return process.kill(process.pid, 'SIGTSTP');
      }
    }
    const before = box.text;
    if (box.key(k)) {
      if (box.text !== before) {
        histAt = -1;
        menuAt = 0;
        if (menuOff !== box.text) menuOff = '';
      }
      draw();
    }
  }

  let buf = '';
  let bufTimer;
  let heard = () => {};
  let marks = false; // this terminal marks a paste as one
  const onData = (d) => {
    if (d.includes('\x1b[200~')) marks = true;
    // One that does not sends the lines as if typed: several at once are a paste, or each line would be sent.
    else if (!marks && !buf && d.length > 20 && !d.includes('\x1b') && /[^\r\n][\r\n]+[^\r\n]/.test(d)) return key({ paste: d.replace(/\r\n?/g, '\n') });
    buf += d;
    clearTimeout(bufTimer);
    const r = keysIn(buf);
    buf = r.rest;
    for (const k of r.keys) if (!done) key(k);
    // Esc alone looks like the start of a longer code: it is Esc when nothing follows.
    if (buf && !buf.startsWith('\x1b[200~')) {
      bufTimer = setTimeout(() => {
        const lone = buf === '\x1b';
        buf = '';
        if (lone && !done) key({ name: 'escape' });
      }, 40);
    }
  };
  function setup() {
    input.setRawMode?.(true);
    input.setEncoding('utf8');
    input.resume();
    // Pastes marked as such; shift+enter told apart from enter where the terminal can.
    out.write(`\x1b[?2004h\x1b[?1004h${process.platform === 'win32' ? '' : '\x1b[>1u'}`);
  }
  function restore() {
    out.write(`\x1b[?2004l\x1b[?1004l${process.platform === 'win32' ? '' : '\x1b[<u'}\x1b[?25h`);
    progress(0);
    try {
      input.setRawMode?.(false);
    } catch {
      /* the terminal is gone */
    }
  }
  function leave() {
    if (done) return;
    keep();
    closePage();
    panel = null;
    box.set('');
    // The box goes; the talk stays in the scrollback.
    const up = Math.min(height(shown.slice(0, caret)), rows() - 1);
    out.write(`${up ? `\x1b[${up}A` : ''}\r\x1b[J${above.length ? `${above.join('\r\n')}\r\n` : ''}`);
    done = true;
    out.write('\x1b]0;\x07');
    if (tid) out.write(`${paint([[running ? 'It works on in Kip Agent. ' : '', ''], ['Carry this thread on with: kip -c', C.dim]])}\r\n`);
    restore();
    finish(0);
  }

  /** Another program has the terminal until `run` ends: the person's own editor. */
  async function lend(run) {
    lent = true;
    input.off('data', onData);
    input.pause();
    restore();
    if (page) out.write('\x1b[?1049l');
    try {
      return await run();
    } finally {
      lent = false;
      setup();
      input.on('data', onData);
      if (page) out.write('\x1b[?1049h\x1b[?25l\x1b[2J');
      else shownCols = 0;
      draw();
    }
  }
  const onResize = () => {
    movedAt = Date.now();
    draw();
  };
  const spin = setInterval(() => {
    if ((!running && !sending) || page || panel) return;
    tick++;
    draw();
  }, 120);
  const bye = () => restore();
  process.on('exit', bye);
  process.on('SIGTERM', leave);
  process.on('SIGHUP', leave);
  input.on('data', onData);
  input.on('end', leave);
  out.on('resize', onResize);
  const ui = {
    call, say, note, tell, open, submit, show, redo, page: openPage, closePage, draw, command, need, stop, pickThread, cwd: o.cwd, dataDir: o.dataDir,
    worktree: !!o.worktree, prefs, setPref, edit: editor, ring, lend,
    lines, paint, wrap, cut, clean, width, markdown, code, C, cols, rows, ago, took, kilo, matches, diffLines, box,
    /** Text that goes along with the next message ({label, text}), or null for none. */
    get brought() { return brought; }, set brought(v) { brought = v; draw(); },
    get tid() { return tid; }, get meta() { return meta; }, get running() { return running; }, get draft() { return draft; }, get sit() { return sit; }, get busy() { return !!panel || !!page || !!box.text; },
  };
  const here = path.dirname(fileURLToPath(import.meta.url));
  for (const f of fs.readdirSync(here).filter((x) => /^kip-x-[\w-]+\.mjs$/.test(x)).sort()) {
    const x = (await import(new URL(f, import.meta.url).href)).default(ui);
    extra.commands.push(...(x.commands ?? []));
    Object.assign(extra.run, x.run);
    Object.assign(extra.alias, x.alias);
    Object.assign(extra.prefix, x.prefix);
    Object.assign(extra.args, x.args);
    if (x.status) extra.status.push(x.status);
  }
  setup();
  // Asked first, so the first screen has colours that read. One that does not answer costs a twentieth of a second.
  await new Promise((r) => {
    heard = r;
    if (prefs.theme === 'auto') out.write('\x1b]11;?\x07');
    setTimeout(r, prefs.theme === 'auto' ? 50 : 0);
  });
  heard = () => {};
  header();
  title();
  void call('skills').then((r) => (skills = r.skills), () => {});
  if (o.last || typeof o.resume === 'string') {
    const id = typeof o.resume === 'string' ? (await call('list', { all: true })).threads.find((t) => t.id.startsWith(o.resume))?.id : sit.last?.id;
    if (id) show(id);
    else note(typeof o.resume === 'string' ? `No thread ${o.resume}. This is a new one.` : 'There is no thread in this folder to carry on, so this is a new one.');
  } else if (o.resume) await guard(pickThread(false));
  const was = read('cli-drafts.json', {})[o.cwd];
  if (was && !o.prompt && !box.text) {
    box.set(was);
    kept = was;
    tell('This was in the box when you left. Ctrl+C empties it.', 5000);
  }
  if (o.prompt) await guard(o.prompt.startsWith('/') && !o.prompt.includes('\n') ? command(o.prompt) : submit(o.prompt));
  draw();
  const codeOut = await over;
  clearInterval(spin);
  clearTimeout(flashTimer);
  clearTimeout(keepTimer);
  input.off('data', onData);
  input.pause();
  out.off('resize', onResize);
  process.off('exit', bye);
  process.off('SIGTERM', leave);
  process.off('SIGHUP', leave);
  return codeOut;
}
