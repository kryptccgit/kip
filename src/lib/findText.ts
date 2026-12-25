// The text Find in thread looks through (components/FindBar.tsx). Reading it off the page is the slow part, so each
// message's text is kept between two letters, with where its text nodes are, until that message changes on the page:
// changed() takes what a MutationObserver saw and drops what it touched. No DOM globals beyond Range: tests hand in a small stand-in tree.

/** Where matches are looked for: the person's messages and the agent's text (marked in Transcript.tsx). Never one inside another. */
const AREAS = '[data-find]';
/** Text that isn't on screen as text: a diagram's drawing, and the copy of a formula kept for screen readers. */
const SKIP = 'svg, style, script, .katex-mathml';
/** A match never runs from one of these into the next. */
const BLOCKS = 'p, li, pre, td, th, h1, h2, h3, h4, h5, h6, blockquote, dt, dd, summary, figcaption, [data-find]';

const ELEMENT = 1;
const TEXT = 3;

const escapeRe = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** One message's text as one string, with where each text node starts in it. */
interface AreaText {
  hay: string;
  nodes: Text[];
  starts: number[];
}

function read(area: Element): AreaText {
  const out: AreaText = { hay: '', nodes: [], starts: [] };
  let last: Element | null = null;
  // Down the tree with the block each text is in, rather than up from every text node: a line of code is dozens of them.
  const walk = (el: Element, block: Element): void => {
    for (let n = el.firstChild; n; n = n.nextSibling) {
      if (n.nodeType === TEXT) {
        const t = n as Text;
        if (!t.data) continue;
        if (last && block !== last) out.hay += '\n';
        last = block;
        out.nodes.push(t);
        out.starts.push(out.hay.length);
        out.hay += t.data;
      } else if (n.nodeType === ELEMENT) {
        const e = n as Element;
        if (e.firstChild && !e.matches(SKIP)) walk(e, e.matches(BLOCKS) ? e : block);
      }
    }
  };
  walk(area, area);
  return out;
}

/** The text node holding a position in the string. */
function nodeAt(starts: number[], pos: number): number {
  let lo = 0;
  let hi = starts.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (starts[mid] <= pos) lo = mid;
    else hi = mid - 1;
  }
  return lo;
}

export class FindText {
  private texts = new WeakMap<Element, AreaText>();
  private areas: Element[] | null = null;

  /** What happened on the page. True when it touched something that is looked through. */
  changed(records: readonly MutationRecord[]): boolean {
    let any = false;
    let last: Node | null = null;
    for (const r of records) {
      const el = r.target.nodeType === ELEMENT ? (r.target as Element) : r.target.parentElement;
      if (r.type !== 'childList' && el === last) continue;
      last = el;
      const area = el?.closest(AREAS);
      if (area) {
        this.texts.delete(area);
        any = true;
      } else if (r.type === 'childList' && this.areas && [...r.addedNodes, ...r.removedNodes].some((n) => n.nodeType === ELEMENT && ((n as Element).matches(AREAS) || (n as Element).querySelector(AREAS)))) {
        this.areas = null;
        any = true;
      }
    }
    return any;
  }

  /** Every place the words appear under root, in reading order, `max` at most. A match may run across elements (bold, a link, code colours). */
  ranges(root: Element, query: string, max: number): Range[] {
    if (!query) return [];
    const out: Range[] = [];
    const re = new RegExp(escapeRe(query), 'gi');
    this.areas ??= [...root.querySelectorAll(AREAS)];
    for (const area of this.areas) {
      let text = this.texts.get(area);
      if (!text) this.texts.set(area, (text = read(area)));
      const { hay, nodes, starts } = text;
      re.lastIndex = 0;
      for (let m = re.exec(hay); m; m = re.exec(hay)) {
        const a = nodeAt(starts, m.index);
        const b = nodeAt(starts, m.index + m[0].length - 1);
        const from = m.index - starts[a];
        const to = m.index + m[0].length - starts[b];
        // In the gap between two blocks: not a place in the text.
        if (from > nodes[a].length || to > nodes[b].length) continue;
        const r = document.createRange();
        r.setStart(nodes[a], from);
        r.setEnd(nodes[b], to);
        out.push(r);
        if (out.length >= max) return out;
      }
    }
    return out;
  }
}
