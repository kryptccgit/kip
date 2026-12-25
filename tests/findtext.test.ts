// Find in thread: which places are found, and that text kept from the last letter is never used once the page changed.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FindText } from '../src/lib/findText';

// As much of a page as the finder uses.
class N {
  parentElement: E | null = null;
  constructor(readonly nodeType: number) {}
  get nextSibling(): N | null {
    const all = this.parentElement?.kids ?? [];
    return all[all.indexOf(this) + 1] ?? null;
  }
}
class T extends N {
  /** How often the text was read. */
  reads = 0;
  constructor(public text: string) {
    super(3);
  }
  get data(): string {
    this.reads++;
    return this.text;
  }
  get length(): number {
    return this.text.length;
  }
}
class E extends N {
  kids: N[] = [];
  constructor(readonly tag: string, ...kids: Array<N | string>) {
    super(1);
    for (const k of kids) this.add(typeof k === 'string' ? new T(k) : k);
  }
  add(n: N): N {
    n.parentElement = this;
    this.kids.push(n);
    return n;
  }
  get firstChild(): N | null {
    return this.kids[0] ?? null;
  }
  matches(sel: string): boolean {
    return sel.split(', ').includes(this.tag);
  }
  closest(sel: string): E | null {
    return this.matches(sel) ? this : (this.parentElement?.closest(sel) ?? null);
  }
  querySelectorAll(sel: string): E[] {
    return this.kids.flatMap((k) => (k instanceof E ? [...(k.matches(sel) ? [k] : []), ...k.querySelectorAll(sel)] : []));
  }
  querySelector(sel: string): E | null {
    return this.querySelectorAll(sel)[0] ?? null;
  }
}
const AREA = '[data-find]';
const said = (...kids: Array<N | string>): E => new E(AREA, ...kids);
const words = (n: N): string => (n instanceof T ? n.text : (n as E).kids.map(words).join(''));

class R {
  s: [T, number] = [null as never, 0];
  e: [T, number] = [null as never, 0];
  setStart(n: T, o: number): void {
    this.s = [n, o];
  }
  setEnd(n: T, o: number): void {
    this.e = [n, o];
  }
}
(globalThis as Record<string, unknown>).document = { createRange: () => new R() };

const find = (f: FindText, root: E, q: string, max = 2000): string[] =>
  (f.ranges(root as never, q, max) as never as R[]).map((r) => (r.s[0] === r.e[0] ? r.s[0].text.slice(r.s[1], r.e[1]) : `${r.s[0].text.slice(r.s[1])}|${r.e[0].text.slice(0, r.e[1])}`));
const list = (target: N, added: N[] = [], removed: N[] = []): never => ({ type: 'childList', target, addedNodes: added, removedNodes: removed }) as never;
const typed = (target: N): never => ({ type: 'characterData', target, addedNodes: [], removedNodes: [] }) as never;

test('a match runs across bold and code colours, never from one block into the next', () => {
  const root = new E('div', said(new E('p', 'the pars', new E('b', 'er works')), new E('p', 'pars'), new E('p', 'er')), new E('div', 'parser outside'), said('Parser'));
  assert.deepEqual(find(new FindText(), root, 'parser'), ['pars|er', 'Parser']);
});

test('drawings and the copy of a formula for screen readers are left out', () => {
  const root = new E('div', said(new E('svg', new E('g', 'parser')), new E('.katex-mathml', 'parser'), new E('p', 'parser')));
  assert.deepEqual(find(new FindText(), root, 'parser'), ['parser']);
});

test('text around a block is told apart from it', () => {
  const root = new E('div', said('ab', new E('p', 'c'), 'd', new E('span', 'e')));
  const f = new FindText();
  assert.deepEqual(find(f, root, 'bc'), []);
  assert.deepEqual(find(f, root, 'cd'), []);
  assert.deepEqual(find(f, root, 'de'), ['d|e']);
});

test('signs are taken as they are, nothing typed finds nothing, and there is a most', () => {
  const root = new E('div', said('a.b a*b (a'), said('axb'));
  const f = new FindText();
  assert.deepEqual(find(f, root, 'a.b'), ['a.b']);
  assert.deepEqual(find(f, root, '(a'), ['(a']);
  assert.deepEqual(find(f, root, ''), []);
  assert.equal(find(f, root, 'a', 3).length, 3);
});

test('a message is read once for many letters, and again only when it changed', () => {
  const a = new T('one parser');
  const b = new T('two parsers');
  const root = new E('div', said(a), said(b));
  const f = new FindText();
  for (const q of ['p', 'pa', 'par']) find(f, root, q);
  const [ra, rb] = [a.reads, b.reads];
  b.text = 'parser and parser';
  assert.equal(f.changed([typed(b)]), true);
  assert.deepEqual(find(f, root, 'parser'), ['parser', 'parser', 'parser']);
  assert.equal(a.reads, ra);
  assert.ok(b.reads > rb);
});

test('nodes put into or taken out of a message count', () => {
  const p = new E('p', 'parser');
  const root = new E('div', said(p));
  const f = new FindText();
  find(f, root, 'parser');
  const more = p.add(new T(' parser'));
  assert.equal(f.changed([list(p, [more])]), true);
  assert.equal(find(f, root, 'parser').length, 2);
  p.kids.pop();
  assert.equal(f.changed([list(p, [], [more])]), true);
  assert.equal(find(f, root, 'parser').length, 1);
});

test('a new message is looked through and one that went is not; anything else on the page changes nothing', () => {
  const root = new E('div', said('parser'));
  const f = new FindText();
  find(f, root, 'parser');
  const row = new E('div', said('parser'));
  root.add(row);
  assert.equal(f.changed([list(root, [row])]), true);
  assert.equal(find(f, root, 'parser').length, 2);
  root.kids.pop();
  assert.equal(f.changed([list(root, [], [row])]), true);
  assert.equal(find(f, root, 'parser').length, 1);
  const tool = new E('div', 'output of parser');
  root.add(tool);
  assert.equal(f.changed([list(root, [tool]), typed(tool.kids[0])]), false);
  assert.equal(find(f, root, 'parser').length, 1);
});

test('kept text gives what a new look gives, over many changes', () => {
  let seed = 5;
  const rnd = (n: number): number => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) % n;
  const word = (): string => ['par', 'ser', 'parser', 'p', ' ', 'a'][rnd(6)];
  const some = (deep = 0): N => (deep > 2 || rnd(2) ? new T(word()) : new E(['p', 'b', 'span', 'svg', 'li'][rnd(5)], some(deep + 1), some(deep + 1)));
  const root = new E('div', ...Array.from({ length: 12 }, () => said(some(), some())));
  const kept = new FindText();
  for (let i = 0; i < 400; i++) {
    const all: N[] = [];
    const walk = (n: N): void => void (all.push(n), n instanceof E && n.kids.forEach(walk));
    walk(root);
    const n = all[rnd(all.length)];
    if (n instanceof T) {
      n.text = word();
      kept.changed([typed(n)]);
    } else if (n instanceof E && n !== root) {
      if (n.kids.length > 2) kept.changed([list(n, [], [n.kids.pop()!])]);
      else kept.changed([list(n, [n.add(some())])]);
    } else kept.changed([list(root, [root.add(said(some()))])]);
    for (const q of ['p', 'parser', 'rs']) assert.deepEqual(find(kept, root, q), find(new FindText(), root, q), `${q} after change ${i}`);
  }
  assert.ok(words(root).length > 0);
});
