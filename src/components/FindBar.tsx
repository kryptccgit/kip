import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import { ChevronDown, ChevronUp, Search, X } from 'lucide-react';
import { useApp } from '../state/store';

// Find in thread. The transcript isn't virtualized, so every message is in the
// DOM: matches are found by walking its text nodes and painted with the CSS
// Custom Highlight API (::highlight rules in index.css). Nothing is wrapped or
// inserted, so React, the Markdown renderer and a streaming reply never see a
// change; a MutationObserver looks again as the text grows.

const ALL = 'krypt-find';
const CURRENT = 'krypt-find-current';
/** Where matches are looked for: the person's messages and the agent's text (marked in Transcript.tsx). */
const AREAS = '[data-find]';
/** Text that isn't on screen as text: a diagram's drawing, and the copy of a formula kept for screen readers. */
const SKIP = 'svg, style, script, .katex-mathml';
/** A match never runs from one of these into the next. */
const BLOCKS = 'p, li, pre, td, th, h1, h2, h3, h4, h5, h6, blockquote, dt, dd, summary, figcaption, [data-find]';
/** Past this many, the count reads "2000+": a one-letter search in a long thread shouldn't stall the window. */
const MAX = 2000;

const escapeRe = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Every place the words appear under root, in reading order. A match may run across elements (bold, a link, code colours). */
export function findRanges(root: HTMLElement, query: string): Range[] {
  if (!query) return [];
  const out: Range[] = [];
  const re = new RegExp(escapeRe(query), 'gi');
  for (const area of root.querySelectorAll<HTMLElement>(AREAS)) {
    const walker = document.createTreeWalker(area, NodeFilter.SHOW_TEXT, {
      acceptNode: (n) => (n.parentElement?.closest(SKIP) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT),
    });
    // The area's text as one string, with where each text node starts in it.
    const nodes: Text[] = [];
    const starts: number[] = [];
    let hay = '';
    let lastBlock: Element | null = null;
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      const t = n as Text;
      if (!t.data) continue;
      const block = t.parentElement?.closest(BLOCKS) ?? area;
      if (nodes.length && block !== lastBlock) hay += '\n';
      lastBlock = block;
      nodes.push(t);
      starts.push(hay.length);
      hay += t.data;
    }
    if (!nodes.length) continue;
    // The text node holding a position in that string.
    const at = (pos: number): number => {
      let lo = 0;
      let hi = nodes.length - 1;
      while (lo < hi) {
        const mid = (lo + hi + 1) >> 1;
        if (starts[mid] <= pos) lo = mid;
        else hi = mid - 1;
      }
      return lo;
    };
    re.lastIndex = 0;
    for (let m = re.exec(hay); m; m = re.exec(hay)) {
      const a = at(m.index);
      const b = at(m.index + m[0].length - 1);
      const from = m.index - starts[a];
      const to = m.index + m[0].length - starts[b];
      // In the gap between two blocks: not a place in the text.
      if (from > nodes[a].length || to > nodes[b].length) continue;
      const r = document.createRange();
      r.setStart(nodes[a], from);
      r.setEnd(nodes[b], to);
      out.push(r);
      if (out.length >= MAX) return out;
    }
  }
  return out;
}

const canPaint = (): boolean => typeof CSS !== 'undefined' && 'highlights' in CSS && typeof Highlight !== 'undefined';

function paint(ranges: Range[], current: number): void {
  if (!canPaint()) return;
  if (!ranges.length) {
    CSS.highlights.delete(ALL);
    CSS.highlights.delete(CURRENT);
    return;
  }
  CSS.highlights.set(ALL, new Highlight(...ranges));
  const cur = new Highlight(ranges[current]);
  cur.priority = 1;
  CSS.highlights.set(CURRENT, cur);
}

function unpaint(): void {
  if (!canPaint()) return;
  CSS.highlights.delete(ALL);
  CSS.highlights.delete(CURRENT);
}

/** The bar over a transcript. root is the transcript's scrolling element. */
export function FindBar({ root }: { root: RefObject<HTMLElement> }) {
  const nonce = useApp((s) => s.find);
  const close = useApp((s) => s.closeFind);
  const [query, setQuery] = useState('');
  const [count, setCount] = useState(0);
  const [current, setCurrent] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const ranges = useRef<Range[]>([]);
  const index = useRef(0);
  const words = useRef('');
  words.current = query;
  /** What had the focus before the bar took it: it goes back there on close. */
  const before = useRef<Element | null>(null);

  // Opened, or the shortcut pressed again: take the focus, with the words selected to type over.
  useEffect(() => {
    if (document.activeElement !== input.current) before.current = document.activeElement;
    input.current?.focus();
    input.current?.select();
  }, [nonce]);

  /** Bring a match into view, below the bar. */
  const reveal = useCallback(
    (r: Range): void => {
      const el = root.current;
      if (!el) return;
      const box = el.getBoundingClientRect();
      const rect = r.getBoundingClientRect();
      if (rect.top >= box.top + 64 && rect.bottom <= box.bottom - 32) return;
      el.scrollTop += rect.top - box.top - el.clientHeight / 3;
      // The transcript follows a streaming reply while it sits at the bottom: tell it now that it was moved.
      el.dispatchEvent(new Event('scroll'));
    },
    [root],
  );

  /** Look again. fresh: new words, so start at the first match on screen or below; else stay on the match we were on. */
  const search = useCallback(
    (fresh: boolean): void => {
      const el = root.current;
      const found = el ? findRanges(el, words.current) : [];
      ranges.current = found;
      let i = Math.min(index.current, Math.max(0, found.length - 1));
      if (fresh && el) {
        const top = el.getBoundingClientRect().top;
        i = Math.max(0, found.findIndex((r) => r.getBoundingClientRect().bottom > top));
      }
      index.current = i;
      setCount(found.length);
      setCurrent(i);
      paint(found, i);
      if (fresh && found[i]) reveal(found[i]);
    },
    [root, reveal],
  );

  const step = (by: 1 | -1): void => {
    const n = ranges.current.length;
    if (!n) return;
    const i = (index.current + by + n) % n;
    index.current = i;
    setCurrent(i);
    paint(ranges.current, i);
    reveal(ranges.current[i]);
  };

  useEffect(() => search(true), [query, search]);

  // The transcript changed under the matches (a reply streaming in, another thread opened): look again, a few times a second at most.
  useEffect(() => {
    const el = root.current;
    if (!el) return;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const mo = new MutationObserver(() => {
      if (!words.current || timer) return;
      timer = setTimeout(() => {
        timer = null;
        search(false);
      }, 180);
    });
    mo.observe(el, { subtree: true, childList: true, characterData: true });
    return () => {
      mo.disconnect();
      if (timer) clearTimeout(timer);
    };
  }, [root, search]);

  // Closed: the highlights go, and the focus returns to where it was.
  useEffect(
    () => () => {
      unpaint();
      const el = before.current;
      if (el instanceof HTMLElement && el.isConnected) el.focus();
    },
    [],
  );

  const btn = 'rounded-md p-1 text-white/50 hover:bg-white/10 hover:text-white disabled:opacity-30 disabled:hover:bg-transparent';
  return (
    <div className="glass-card absolute right-6 top-3 z-20 flex items-center gap-1 rounded-xl py-1 pl-2.5 pr-1 text-xs">
      <Search className="h-3.5 w-3.5 shrink-0 text-krypt-muted" />
      <input
        ref={input}
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            step(e.shiftKey ? -1 : 1);
          } else if (e.key === 'Escape') {
            // Closes the bar only: the running turn carries on.
            e.preventDefault();
            e.stopPropagation();
            close();
          }
        }}
        placeholder="Find in thread"
        spellCheck={false}
        className="w-[200px] bg-transparent px-1 py-1 text-xs text-white outline-none placeholder:text-white/30"
      />
      <span className="min-w-[64px] shrink-0 px-1 text-right font-mono text-[10px] text-white/40">{!query ? '' : count ? `${current + 1} of ${count >= MAX ? `${MAX}+` : count}` : 'No matches'}</span>
      <button onClick={() => step(-1)} disabled={!count} title="Previous (Shift+Enter)" className={btn}>
        <ChevronUp className="h-3.5 w-3.5" />
      </button>
      <button onClick={() => step(1)} disabled={!count} title="Next (Enter)" className={btn}>
        <ChevronDown className="h-3.5 w-3.5" />
      </button>
      <button onClick={close} title="Close (Esc)" className={btn}>
        <X className="h-3.5 w-3.5" />
      </button>
    </div>
  );
}
