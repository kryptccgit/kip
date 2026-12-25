import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import { ChevronDown, ChevronUp, Search, X } from 'lucide-react';
import { FindText } from '../lib/findText';
import { useApp } from '../state/store';

// Find in thread. The transcript isn't virtualized, so every message is in the
// DOM: matches are found by walking its text nodes and painted with the CSS
// Custom Highlight API (::highlight rules in index.css). Nothing is wrapped or
// inserted, so React, the Markdown renderer and a streaming reply never see a
// change; a MutationObserver looks again as the text grows. The text of each
// message is kept between two letters (lib/findText.ts).
// A long thread draws its rest while the bar is open already. Until it has, the
// count says "12+", and a match is only gone to once nothing that is still
// missing could come before it: it ends where it would have with all there.

const ALL = 'krypt-find';
const CURRENT = 'krypt-find-current';
/** Past this many, the count reads "2000+": a one-letter search in a long thread shouldn't stall the window. */
const MAX = 2000;

const canPaint = (): boolean => typeof CSS !== 'undefined' && 'highlights' in CSS && typeof Highlight !== 'undefined';

function paint(ranges: Range[], current: number): void {
  if (!canPaint()) return;
  if (!ranges.length) {
    CSS.highlights.delete(ALL);
    CSS.highlights.delete(CURRENT);
    return;
  }
  CSS.highlights.set(ALL, new Highlight(...ranges));
  if (current < 0) return void CSS.highlights.delete(CURRENT);
  const cur = new Highlight(ranges[current]);
  cur.priority = 1;
  CSS.highlights.set(CURRENT, cur);
}

function unpaint(): void {
  if (!canPaint()) return;
  CSS.highlights.delete(ALL);
  CSS.highlights.delete(CURRENT);
}

/** Whether a match comes after a gap in the rows. */
const after = (gap: HTMLElement, r: Range): boolean => !!(gap.compareDocumentPosition(r.startContainer) & Node.DOCUMENT_POSITION_FOLLOWING);

/** The bar over a transcript. root is the transcript's scrolling element, missing the marks of the gaps in it, in order, and drawing whether there are any: rows that are still to come. */
export function FindBar({ root, missing, drawing }: { root: RefObject<HTMLElement>; missing: () => HTMLElement[]; drawing: boolean }) {
  const nonce = useApp((s) => s.find);
  const close = useApp((s) => s.closeFind);
  const [query, setQuery] = useState('');
  const [count, setCount] = useState(0);
  const [current, setCurrent] = useState(0);
  /** Whether the last look went through everything. Not `drawing`: that ends a moment before the count is the whole one. */
  const [whole, setWhole] = useState(true);
  const input = useRef<HTMLInputElement>(null);
  const [text] = useState(() => new FindText());
  const seen = useRef<MutationObserver | null>(null);
  const ranges = useRef<Range[]>([]);
  /** The match the reader is on. -1: not known yet, what is still to be drawn decides. */
  const index = useRef(0);
  /** Steps asked for that need a row which is not there yet. */
  const owed = useRef(0);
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

  /** Takes the owed steps, as far as what is drawn can tell. True when it took any. */
  const walk = useCallback((): boolean => {
    const found = ranges.current;
    const n = found.length;
    const gaps = missing();
    const before = owed.current;
    if (!n && !gaps.length) owed.current = 0;
    while (owed.current && n && index.current >= 0) {
      const by = Math.sign(owed.current);
      const i = index.current;
      const to = i + by;
      if (gaps.length && (to < 0 || to >= n || gaps.some((g) => after(g, found[Math.max(i, to)]) && !after(g, found[Math.min(i, to)])))) break;
      index.current = (to + n) % n;
      owed.current -= by;
    }
    return !!n && owed.current !== before;
  }, [missing]);

  /** Look again. fresh: new words, so start at the first match on screen or below; else stay on the match we were on. */
  const search = useCallback(
    (fresh: boolean): void => {
      const el = root.current;
      // What changed a moment ago and was not told yet.
      if (seen.current) text.changed(seen.current.takeRecords());
      const was = ranges.current[index.current];
      const found = el ? text.ranges(el, words.current, MAX) : [];
      ranges.current = found;
      if (fresh) owed.current = 0;
      const first = fresh || index.current < 0;
      let i = Math.min(index.current, Math.max(0, found.length - 1));
      if (first && el) {
        const top = el.getBoundingClientRect().top;
        const below = missing().filter((g) => g.getBoundingClientRect().bottom > top);
        const at = found.findIndex((r) => r.getBoundingClientRect().bottom > top);
        // The first one of the thread when none is further down.
        i = Math.max(0, at);
        const gaps = at < 0 && !below.length ? missing() : below;
        if (words.current && gaps.length && (!found[i] || (at < 0 && below.length) || gaps.some((g) => after(g, found[i])))) i = -1;
      } else if (was) {
        // More was drawn before it.
        const same = found.findIndex((r) => r.startContainer === was.startContainer && r.startOffset === was.startOffset);
        if (same >= 0) i = same;
      }
      index.current = i;
      const moved = walk();
      setCount(found.length);
      setWhole(!missing().length);
      setCurrent(index.current);
      paint(found, index.current);
      if (((first && i >= 0) || moved) && found[index.current]) reveal(found[index.current]);
    },
    [root, missing, reveal, walk, text],
  );

  const step = (by: 1 | -1): void => {
    if (!ranges.current.length && !drawing) return;
    owed.current += by;
    if (!walk()) return;
    setCurrent(index.current);
    paint(ranges.current, index.current);
    reveal(ranges.current[index.current]);
  };

  useEffect(() => search(true), [query, search]);

  // The transcript changed under the matches (a reply streaming in, another thread opened): look again, a few times a second at most.
  useEffect(() => {
    const el = root.current;
    if (!el) return;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const mo = new MutationObserver((records) => {
      if (!text.changed(records) || !words.current || timer) return;
      timer = setTimeout(() => {
        timer = null;
        search(false);
      }, 180);
    });
    mo.observe(el, { subtree: true, childList: true, characterData: true });
    seen.current = mo;
    return () => {
      seen.current = null;
      mo.disconnect();
      if (timer) clearTimeout(timer);
    };
  }, [root, search, text]);

  // All there now: the count is the whole one, and what waited for the rest is known.
  useEffect(() => {
    if (!drawing && words.current) search(false);
  }, [drawing, search]);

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
      <span className="min-w-[64px] shrink-0 px-1 text-right font-mono text-[10px] text-white/40">{!query ? '' : count ? `${current < 0 ? '…' : current + 1} of ${count >= MAX ? `${MAX}+` : whole ? count : `${count}+`}` : !whole ? 'Looking…' : 'No matches'}</span>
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
