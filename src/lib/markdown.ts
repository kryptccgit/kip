// The Markdown reader behind components/Markdown.tsx: text in, blocks and inline spans out.
// No React and no DOM here, so the rules (what is a fence, what is math, what is money) can be
// checked on their own.
import { linksIn } from '../../shared/termlink';

export interface Block {
  kind: 'code' | 'math' | 'heading' | 'quote' | 'table' | 'list' | 'para';
  /** The block's own text. Two blocks of one kind with the same text (and lang, closed) draw the same. */
  text: string;
  /** code: the word after the fence, lower case ('' when there is none). */
  lang?: string;
  /** code, math: the closing mark has arrived. A reply streams in, so the last block may still be open. */
  closed?: boolean;
  /** heading: 1 to 4. */
  level?: number;
  /** list */
  ordered?: boolean;
  start?: number;
  /** `n`: the item's own number. A bullet has none, also inside a numbered list. */
  items?: Array<{ text: string; depth: number; n?: number }>;
  /** table: the head row, then the body rows (the |---| row is dropped). */
  rows?: string[][];
}

export type Span =
  | { t: 'text' | 'bold' | 'em' | 'code'; s: string }
  | { t: 'link'; s: string; href: string }
  | { t: 'math'; s: string; display: boolean };

interface Fence {
  indent: number;
  mark: string;
  lang: string;
}

/** An opening fence: three or more backticks or tildes, then maybe a language. */
function fenceOf(line: string): Fence | null {
  const m = /^(\s*)(`{3,}|~{3,})(.*)$/.exec(line);
  if (!m) return null;
  // ```code``` on one line is inline code, not a fence.
  if (m[2][0] === '`' && m[3].includes('`')) return null;
  const lang = (/[\w#+.-]+/.exec(m[3])?.[0] ?? '').replace(/^\.+/, '').toLowerCase();
  return { indent: m[1].length, mark: m[2], lang };
}

/** The line that ends a fence: only its own mark, at least as long as the opener. */
function closes(line: string, f: Fence): boolean {
  const t = line.trim();
  return t.length >= f.mark.length && t === f.mark[0].repeat(t.length);
}

const isItem = (l: string | undefined): boolean => l !== undefined && /^\s*([-*]|\d+\.)\s/.test(l);

/** A line that cannot carry on the paragraph above it. */
const startsBlock = (l: string): boolean => /^(#{1,4}\s|>|\s*\||\s*([-*]|\d+\.)\s|\s*(`{3,}|~{3,})|\s*(\$\$|\\\[))/.test(l);

export const cells = (row: string): string[] => row.trim().replace(/^\||\|$/g, '').split('|').map((c) => c.trim());

/**
 * Display math that starts a line: $$ … $$ or \[ … \], on one line or over several.
 * Display math has no blank lines, so an opener that never closes stops at the first one
 * instead of taking the rest of the reply with it.
 */
function mathAt(lines: string[], i: number): { text: string; closed: boolean; next: number } | null {
  const t = lines[i].trim();
  const close = t.startsWith('$$') ? '$$' : t.startsWith('\\[') ? '\\]' : null;
  if (!close) return null;
  const rest = t.slice(2);
  const at = rest.indexOf(close);
  if (at >= 0) {
    // One line, and only when the closing mark ends it: "$$x$$ and so on" is a paragraph.
    const inner = rest.slice(0, at).trim();
    if (at !== rest.length - 2 || !inner) return null;
    return { text: inner, closed: true, next: i + 1 };
  }
  const body: string[] = rest.trim() ? [rest] : [];
  let j = i + 1;
  for (; j < lines.length; j++) {
    const l = lines[j].trimEnd();
    if (!l.trim()) break;
    if (l.endsWith(close)) {
      const head = l.slice(0, -2);
      if (head.trim()) body.push(head);
      return { text: body.join('\n').trim(), closed: true, next: j + 1 };
    }
    body.push(l);
  }
  // Still open: the raw text, marks and all.
  return { text: lines.slice(i, j).join('\n'), closed: false, next: j };
}

export const blocks = (source: string): Block[] => read(source).list;

/** A text as it was read, to read on from when more of it comes. */
export interface Read {
  text: string;
  list: Block[];
  /** Where the last block but one starts in the text. More text can still join the last two (a "-" that becomes a list's next item), never what is above them. */
  from: number;
}

/** Read a text. With what was read of it before: only from the last two blocks on, so a long reply costs no more per piece than a short one. */
export function read(source: string, was?: Read | null): Read {
  const text = source.includes('\r') ? source.replace(/\r/g, '') : source;
  const at = was?.from && text.startsWith(was.text.slice(0, was.from)) ? was.from : 0;
  const lines = (at ? text.slice(at) : text).split('\n');
  const out: Block[] = at ? was!.list.slice(0, -2) : [];
  /** The line each new block starts on. */
  const starts: number[] = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim()) {
      i++;
      continue;
    }
    starts[out.length] = i;
    const fence = fenceOf(line);
    if (fence) {
      const body: string[] = [];
      let closed = false;
      i++;
      while (i < lines.length) {
        if (closes(lines[i], fence)) {
          closed = true;
          i++;
          break;
        }
        // A fence inside a list is indented: its lines lose that indent.
        const l = lines[i++];
        const pad = /^\s*/.exec(l)![0].length;
        body.push(l.slice(Math.min(pad, fence.indent)));
      }
      out.push({ kind: 'code', text: body.join('\n'), lang: fence.lang, closed });
      continue;
    }
    const math = mathAt(lines, i);
    if (math) {
      if (math.text) out.push({ kind: 'math', text: math.text, closed: math.closed });
      i = math.next;
      continue;
    }
    if (/^#{1,4}\s/.test(line)) {
      out.push({ kind: 'heading', level: /^#+/.exec(line)![0].length, text: line.replace(/^#+\s/, '') });
      i++;
    } else if (line.startsWith('>')) {
      const body: string[] = [];
      while (i < lines.length && lines[i].startsWith('>')) body.push(lines[i++].replace(/^>\s?/, ''));
      out.push({ kind: 'quote', text: body.join(' ') });
    } else if (line.trim().startsWith('|')) {
      const raw: string[] = [];
      while (i < lines.length && lines[i].trim().startsWith('|')) raw.push(lines[i++]);
      const [head, , ...body] = raw;
      out.push({ kind: 'table', text: raw.join('\n'), rows: [cells(head), ...body.map(cells)] });
    } else if (isItem(line)) {
      const ordered = /^\s*\d+\./.test(line);
      const start = ordered ? Number(/\d+/.exec(line)![0]) : undefined;
      const items: NonNullable<Block['items']> = [];
      // The last number at each indent: "1. 1. 1." counts on, and bullets between the steps take no number.
      const count = new Map<number, number>();
      const from = i;
      while (i < lines.length) {
        if (fenceOf(lines[i])) break; // the code block is drawn on its own; a numbered list picks its count back up after it
        if (isItem(lines[i])) {
          const [, pad, mark] = /^(\s*)([-*]|\d+\.)\s/.exec(lines[i])!;
          const indent = pad.replace(/\t/g, '    ').length;
          for (const k of count.keys()) if (k > indent) count.delete(k);
          const was = count.get(indent);
          const n = /\d/.test(mark) ? (was === undefined ? parseInt(mark, 10) : was + 1) : undefined;
          if (n !== undefined) count.set(indent, n);
          items.push({ text: lines[i].replace(/^\s*([-*]|\d+\.)\s/, ''), depth: indent >= 2 ? 1 : 0, n });
          i++;
        } else if (items.length && /^\s{2,}\S/.test(lines[i])) {
          // An indented continuation line belongs to the item above it.
          items[items.length - 1].text += ` ${lines[i].trim()}`;
          i++;
        } else if (!lines[i].trim() && isItem(lines[i + 1])) {
          // A blank line between items keeps one list (and its numbering) going.
          i++;
        } else break;
      }
      out.push({ kind: 'list', text: lines.slice(from, i).join('\n'), ordered, start, items });
    } else {
      // This line is taken whatever it looks like, so the loop always moves on: a line that starts with # and is not a
      // heading (a hashtag, "#1", a heading still being typed) used to be left where it was, forever.
      const body: string[] = [lines[i++]];
      while (i < lines.length && lines[i].trim() && !startsBlock(lines[i])) body.push(lines[i++]);
      out.push({ kind: 'para', text: body.join(' ') });
    }
  }
  // Not known when the two that were read again became one: the next read starts over.
  const line = starts[out.length - 2];
  return { text, list: out, from: line === undefined ? 0 : lines.slice(0, line).reduce((n, l) => n + l.length + 1, at) };
}

/** Whether a block draws the same as the one that was there before (so a streaming reply redraws only its last block). */
export function sameBlock(a: Block, b: Block): boolean {
  return a.kind === b.kind && a.text === b.text && a.lang === b.lang && a.closed === b.closed && a.level === b.level;
}

// Inline marks, leftmost first:
//   `code`
//   $$display$$   \[display\]   \(inline\)
//   $inline$      with the money rule below
//   \$            a dollar sign, nothing more
//   **bold**   [label](href)   *italic*   a bare http(s) address
//
// Money is not math. "$5 and $10" stays text because an opening $ has no space after it, a closing $ has
// none before it, and a closing $ is not followed by a digit. Two more guards for a coding tool: neither $ touches
// a word on its outside, so "US$5" and "$HOME/$USER" stay text too.
const INLINE =
  /(`[^`]+`|\$\$(?!\$)[^$]+?\$\$|\\\[.+?\\\]|\\\(.+?\\\)|(?<![\\$\w])\$(?![\s$])(?:\\.|[^$\\]){1,2000}?(?<!\s)\$(?![\w$])|\\\$|\*\*[^*]+\*\*|\[[^\]]+\]\((?:[^()]|\([^()]*\))+\)|\*[^*\s][^*]*\*|https?:\/\/[^\s"'<>`]+)/g;

export function spans(text: string): Span[] {
  const out: Span[] = [];
  const push = (s: string): void => {
    const last = out[out.length - 1];
    if (last && last.t === 'text') last.s += s;
    else if (s) out.push({ t: 'text', s });
  };
  let last = 0;
  let m: RegExpExecArray | null;
  INLINE.lastIndex = 0;
  while ((m = INLINE.exec(text))) {
    if (m.index > last) push(text.slice(last, m.index));
    const t = m[0];
    last = m.index + t.length;
    if (t === '\\$') push('$');
    else if (t.startsWith('`')) out.push({ t: 'code', s: t.slice(1, -1) });
    else if (t.startsWith('$$') || t.startsWith('\\[')) {
      const s = t.slice(2, -2).trim();
      if (s) out.push({ t: 'math', s, display: true });
      else push(t);
    } else if (t.startsWith('\\(')) {
      const s = t.slice(2, -2).trim();
      if (s) out.push({ t: 'math', s, display: false });
      else push(t);
    } else if (t.startsWith('$')) out.push({ t: 'math', s: t.slice(1, -1), display: false });
    else if (t.startsWith('**')) out.push({ t: 'bold', s: t.slice(2, -2) });
    else if (t.startsWith('[')) {
      const [, label, href] = /^\[([^\]]+)\]\((.+)\)$/s.exec(t)!;
      out.push({ t: 'link', s: label, href });
    } else if (t.startsWith('http')) {
      // The full stop, comma or bracket after an address is the sentence's: it is read again as text.
      const url = linksIn(t.replace(/\*+$/, ''))[0]?.url;
      if (url) {
        out.push({ t: 'link', s: url, href: url });
        last = INLINE.lastIndex = m.index + url.length;
      } else push(t);
    } else out.push({ t: 'em', s: t.slice(1, -1) });
  }
  if (last < text.length) push(text.slice(last));
  return out;
}
