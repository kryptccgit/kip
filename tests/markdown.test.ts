// How a reply is read: the number each step shows, and where an address ends.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { blocks, read, spans, type Read } from '../src/lib/markdown';

const nums = (s: string): Array<number | undefined> => blocks(s).flatMap((b) => (b.items ?? []).map((i) => i.n));
const _ = undefined;

test('bullets under a step take no number', () => {
  assert.deepEqual(nums('1. Install\n   - do x\n   - do y\n2. Run'), [1, _, _, 2]);
  assert.deepEqual(nums('1. **A**\n- d\n- e\n2. **B**'), [1, _, _, 2]);
});

test('numbers under bullets start again under each one', () => {
  assert.deepEqual(nums('- A\n  1. x\n  2. y\n- B\n  1. z'), [_, 1, 2, _, 1]);
  assert.deepEqual(nums('1. A\n   1. x\n      1. deep\n   2. y\n2. B'), [1, 1, 1, 2, 2]);
});

test('a list counts on from its first number', () => {
  assert.deepEqual(nums('1. a\n1. b\n1. c'), [1, 2, 3]);
  assert.deepEqual(nums('3. a\n4. b'), [3, 4]);
  assert.deepEqual(nums('1. a\n```\nx\n```\n2. b'), [1, 2]);
  assert.deepEqual(nums('1. a\n```\nx\n```\n- note\n2. b'), [1, _, 2]);
});

const links = (s: string): string[] => spans(s).flatMap((x) => (x.t === 'link' ? [x.href] : []));
const text = (s: string): string => spans(s).map((x) => x.s).join('');

test('the mark after an address is not part of it', () => {
  for (const [s, url] of [
    ['Your app is at http://localhost:5173.', 'http://localhost:5173'],
    ['http://localhost:5173, then', 'http://localhost:5173'],
    ['<http://localhost:3000>', 'http://localhost:3000'],
    ['(see https://x.dev/a)', 'https://x.dev/a'],
    ['"https://x.dev/a"', 'https://x.dev/a'],
    ['https://x.dev/Foo_(bar).', 'https://x.dev/Foo_(bar)'],
  ]) {
    assert.deepEqual(links(s), [url]);
    assert.equal(text(s), s);
  }
  assert.deepEqual(links('[Foo](https://x.dev/Foo_(bar)) and [b](https://x.dev/b)'), ['https://x.dev/Foo_(bar)', 'https://x.dev/b']);
  assert.deepEqual(links('**open https://x.dev**'), []);
  assert.deepEqual(links('https://'), []);
});

test('a reply read piece by piece comes out as when it is read whole', () => {
  const bits = ['\n', '\n', '\n\n', '- ', '1. ', '  ', 'words', ' more', '#', '## ', '> ', '|', '| a | b |\n', '```', '~~~', '`', 'ts\n', '$$', '\\[', '\\]', 'x', '\r\n', '\t'];
  let seed = 7;
  const next = (n: number): number => (seed = (seed * 48271) % 2147483647) % n;
  for (let run = 0; run < 400; run++) {
    let text = '';
    let was: Read | null = null;
    for (let i = 0; i < 60; i++) {
      text += bits[next(bits.length)];
      was = read(text, was);
      assert.deepEqual(was.list, blocks(text), JSON.stringify(text));
    }
  }
});
