// Two computers sharing a Brain: what each does with each note (shared/brainsync.ts).
import assert from 'node:assert/strict';
import test from 'node:test';
import { goneSince, plan, stamps, type Stamps } from '../shared/brainsync';

/** A computer: its notes, and what it last agreed on with the other. `look` is one sync by one side. */
class Pc {
  notes: Stamps = {};
  base: Record<string, string> = {};
  write(k: string, h: string, at: number): this {
    this.notes[k] = { h, at };
    return this;
  }
  look(o: Pc): void {
    const p = plan(this.notes, o.notes, goneSince(o.notes, o.base), this.base);
    for (const k of p.take) {
      this.notes[k] = { ...o.notes[k] };
      p.base[k] = o.notes[k].h;
    }
    for (const k of p.drop) delete this.notes[k];
    this.base = p.base;
  }
}
const settle = (a: Pc, b: Pc): void => {
  for (let i = 0; i < 3; i++) {
    a.look(b);
    b.look(a);
  }
  assert.deepEqual(a.notes, b.notes);
};
const pair = (): [Pc, Pc] => {
  const a = new Pc().write('one', 'a1', 1).write('two', 'a2', 1);
  const b = new Pc().write('three', 'b3', 1);
  settle(a, b);
  return [a, b];
};

test('both end with every note', () => assert.deepEqual(Object.keys(pair()[0].notes).sort(), ['one', 'three', 'two']));
test('a change goes over, whichever side made it', () => {
  const [a, b] = pair();
  a.write('three', 'new', 2);
  b.write('one', 'new', 2);
  settle(a, b);
  assert.equal(a.notes.one.h + b.notes.three.h, 'newnew');
});
test('an older clock does not undo a change nobody else made', () => {
  const [a, b] = pair();
  a.write('one', 'new', 0);
  settle(a, b);
  assert.equal(b.notes.one.h, 'new');
});
test('changed on both: the later one, on both', () => {
  const [a, b] = pair();
  a.write('one', 'fromA', 5);
  b.write('one', 'fromB', 9);
  settle(a, b);
  assert.equal(a.notes.one.h, 'fromB');
});
test('a note removed goes on both and does not come back', () => {
  const [a, b] = pair();
  delete a.notes.one;
  settle(a, b);
  assert.equal(b.notes.one, undefined);
});
test('removed on one, changed on the other: the change is kept', () => {
  const [a, b] = pair();
  delete a.notes.one;
  b.write('one', 'edited', 4);
  settle(a, b);
  assert.equal(a.notes.one.h, 'edited');
});
test('a Brain folder that is missing empties nothing', () => {
  const [a, b] = pair();
  a.notes = {};
  b.look(a);
  assert.equal(Object.keys(b.notes).length, 3);
});
test('most notes gone at once is not believed', () => {
  const a = new Pc();
  for (let i = 0; i < 30; i++) a.write(`n${i}`, `h${i}`, 1);
  const b = new Pc();
  settle(a, b);
  for (let i = 0; i < 25; i++) delete a.notes[`n${i}`];
  b.look(a);
  assert.equal(Object.keys(b.notes).length, 30);
  // A newer or changed other side that says so anyway is not believed either.
  assert.equal(plan(b.notes, a.notes, Object.keys(b.notes).filter((k) => !a.notes[k]), b.base).drop.length, 0);
});
test('random edits on both sides always end the same on both', () => {
  let seed = 7;
  const r = (n: number): number => (seed = (seed * 1103515245 + 12345) % 2147483648) % n;
  for (let round = 0; round < 400; round++) {
    const [a, b] = pair();
    for (let i = 0; i < 12; i++) {
      const p = r(2) ? a : b;
      const k = ['one', 'two', 'three', 'four'][r(4)];
      if (r(4) === 0 && Object.keys(p.notes).length > 1) delete p.notes[k];
      else p.write(k, `h${round}-${i}`, 2 + r(5));
      if (r(3) === 0) a.look(b);
      if (r(3) === 0) b.look(a);
    }
    settle(a, b);
  }
});
test('a list from another computer is checked', () => {
  const h = 'a'.repeat(64);
  assert.deepEqual(Object.keys(stamps([{ id: 'You/X', h, at: 5 }, { id: 'bad', h: 'x', at: 5 }, null, { id: '', h, at: 1 }, { id: 'y', h, at: 'no' }], 10)), ['you/x']);
});
test('another Kip Agent folder on one side brings the notes back, and throws none away', () => {
  const [a, b] = [new Pc(), new Pc()];
  for (let i = 0; i < 6; i++) a.write(`you/n${i}`, `h${i}`, 100 + i);
  settle(a, b);
  // brainsync.ts forgets what was agreed on when the folder is another one.
  a.notes = {};
  a.base = {};
  a.write('you/first', 'f', 500);
  b.look(a);
  assert.equal(Object.keys(b.notes).length, 7);
  settle(a, b);
  assert.equal(Object.keys(a.notes).length, 7);
});
