// Which rows of a long thread are drawn after a jump and while Find has the rest drawn.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { all, around, cut, fill, pace, sound as canBe, within, type Drawn } from '../src/lib/drawn';

const LEN = 1000;
const on = (d: Drawn): Set<number> => new Set(Array.from({ length: LEN }, (_, i) => i).filter((i) => i >= d.from && !d.gaps.some(([a, b]) => i >= a && i < b)));
const sound = (d: Drawn): void => {
  let last = d.from - 1;
  for (const [a, b] of d.gaps) {
    assert.ok(a < b && a > last - 1 && b <= LEN, JSON.stringify(d));
    last = b;
  }
};

test('a jump far back draws what is around it and leaves the rest', () => {
  const d = around({ from: 920, gaps: [] }, 300);
  sound(d);
  assert.ok(on(d).has(300) && on(d).has(340) && on(d).has(290) && on(d).has(999));
  assert.ok(!on(d).has(100) && !on(d).has(600));
  assert.ok(on(d).size < 200);
});

test('a jump to what is drawn changes nothing', () => {
  const d: Drawn = { from: 200, gaps: [[300, 900]] };
  assert.equal(around(d, 250), d);
  assert.equal(around(d, 950), d);
});

test('a jump just above what is drawn leaves no gap', () => {
  assert.deepEqual(around({ from: 100, gaps: [] }, 80), { from: 68, gaps: [] });
  assert.deepEqual(around({ from: 100, gaps: [] }, 3), { from: 0, gaps: [[47, 100]] });
});

test('whatever is jumped to and drawn, nothing drawn goes and the target is there', () => {
  let seed = 3;
  const rnd = (n: number): number => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) % n;
  for (let run = 0; run < 300; run++) {
    let d: Drawn = { from: rnd(LEN), gaps: [] };
    for (let s = 0; s < 12; s++) {
      const was = on(d);
      const what = rnd(4);
      const i = rnd(LEN);
      if (what < 2) d = around(d, i);
      else if (what === 2 && d.gaps.length) d = { ...d, gaps: fill(d.gaps, rnd(d.gaps.length), 1 + rnd(200), rnd(2) === 0) };
      else if (what === 3 && rnd(4) === 0) d = all(d);
      sound(d);
      const now = on(d);
      for (const x of was) assert.ok(now.has(x));
      if (what < 2) assert.ok(now.has(i));
    }
  }
});

test('Find has every row drawn in the end, the first ones first', () => {
  let d = all({ from: 920, gaps: [] });
  assert.deepEqual(d, { from: 0, gaps: [[0, 920]] });
  d = { ...d, gaps: fill(d.gaps, 0, 100) };
  assert.ok(on(d).has(0) && on(d).has(99) && !on(d).has(100));
  for (let i = 0; d.gaps.length; i++) {
    assert.ok(i < 20);
    d = { ...d, gaps: fill(d.gaps, 0, 100, i % 2 === 1) };
  }
  assert.equal(on(d).size, LEN);
  assert.equal(all(d), d);
});

/** Draws `total` rows at `each` ms, each frame costing `own` ms and `per` ms for every thousand rows there: how many frames, and the longest. */
const run = (total: number, each: number, own: number, per = 0, paint = 12): { frames: number; longest: number; ms: number } => {
  let n = 12;
  let frames = 0;
  let longest = 0;
  let ms = 0;
  for (let done = 0; done < total; frames++) {
    const took = n * each * (0.6 + 0.8 * ((frames * 7) % 10) / 10) + own + (per * done) / 1000;
    longest = Math.max(longest, took);
    done += n;
    const rest = paint + (per * done) / 1000;
    ms += took + rest;
    n = pace(n, took, rest, total);
    assert.ok(n >= 4 && n <= 200 && Number.isInteger(n));
  }
  return { frames, longest, ms };
};

test('a slow computer draws fewer rows a frame', () => {
  assert.ok(run(1300, 0.45, 5).longest < 80);
  assert.ok(run(1300, 2.7, 30).longest < 200);
});

test('in a very long thread what a frame costs by itself does not stop the drawing', () => {
  // With fewer rows each time a frame took too long, it went down to four rows a frame and took minutes.
  const r = run(12_000, 0.45, 5, 4);
  assert.ok(r.frames < 400, String(r.frames));
  assert.ok(r.longest < 250, String(r.longest));
});

test('beside a game that takes the whole computer it is still done in seconds', () => {
  const r = run(1300, 2.2, 100, 0, 70);
  assert.ok(r.ms < 20_000, String(r.ms));
  assert.ok(r.longest < 300, String(r.longest));
});

test('a rewind takes the gaps past the new end with it', () => {
  const gaps: Drawn['gaps'] = [[10, 20], [40, 60], [70, 90]];
  assert.deepEqual(within(gaps, 50), [[10, 20], [40, 50]]);
  assert.deepEqual(within(gaps, 40), [[10, 20]]);
  assert.equal(within(gaps, 90), gaps);
});

test('a block of rows is drawn again only when what it shows changed', () => {
  const d: Drawn = { from: 70, gaps: [[200, 600], [700, 720]] };
  assert.equal(cut(d, 0, 64), '');
  assert.equal(cut(d, 256, 320), '');
  assert.equal(cut(d, 512, 576), '');
  assert.notEqual(cut(d, 64, 128), '');
  // The gap's mark stands where it starts; the block it ends in has rows.
  assert.notEqual(cut(d, 192, 256), '');
  assert.notEqual(cut(d, 576, 640), '');
  const next: Drawn = { from: 70, gaps: [[230, 600], [700, 720]] };
  assert.notEqual(cut(d, 192, 256), cut(next, 192, 256));
  assert.equal(cut(d, 640, 704), cut(next, 640, 704));
  assert.equal(cut(d, 64, 128), cut(next, 64, 128));
  assert.equal(cut({ from: 64, gaps: [] }, 0, 64), '');
  assert.notEqual(cut({ from: 63, gaps: [] }, 0, 64), '');
  // A gap that covers a block to its last row and starts in it still has its mark there.
  assert.notEqual(cut({ from: 0, gaps: [[64, 128]] }, 64, 128), '');
});

test('what cannot be is seen, what the app makes is not', () => {
  let d: Drawn = { from: 920, gaps: [] };
  for (const i of [300, 10, 600, 0, 919, 500]) assert.ok(canBe((d = around(d, i)), LEN), JSON.stringify(d));
  d = all(d);
  while (d.gaps.length) assert.ok(canBe((d = { from: d.from, gaps: fill(d.gaps, d.gaps.length - 1, 37, d.gaps.length > 1) }), LEN), JSON.stringify(d));
  const wrong: [number, [number, number][]][] = [[0, [[5, 5]]], [0, [[9, 5]]], [50, [[10, 60]]], [0, [[10, 60], [50, 70]]], [0, [[10, 2000]]], [NaN, []], [-1, []], [0, [[NaN, 5]]], [0, [[1.5, 5]]]];
  for (const [from, gaps] of wrong) assert.ok(!canBe({ from, gaps }, LEN), JSON.stringify([from, gaps]));
});
