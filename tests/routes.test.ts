import assert from 'node:assert/strict';
import { test } from 'node:test';
import { alike, failed, fitting, learn, lines, note, type Move, type Route, type Run } from '../shared/routes';

const press = (name: string): Move => ({ app: 'Calculator', do: 'click', name });
const run = (o: Partial<Run> = {}): Run => ({ task: 'Work out 48 times 19 in Calculator', moves: ['Four', 'Eight', 'Equals'].map(press), misses: [], mouse: false, took: { calls: 4, ms: 20_000 }, ...o });

test('numbers do not make two tasks of one, and another task is another', () => {
  assert.ok(alike('Work out 48 times 19 in Calculator', 'work out 7 times 6 in calculator and tell me'));
  assert.ok(!alike('Work out 48 times 19 in Calculator', 'Rename the photos in my folder'));
});

test('a quicker way takes the place of the old one, a slower one does not', () => {
  let l: Route[] = learn([], run(), 'r1', 1);
  l = learn(l, run({ moves: [press('Paste')], took: { calls: 6, ms: 9000 } }), 'r2', 2);
  assert.equal(l.length, 1);
  assert.equal(l[0].moves.length, 3);
  assert.deepEqual([l[0].best.calls, l[0].last.calls, l[0].runs], [4, 6, 2]);
  l = learn(l, run({ moves: [press('Paste')], took: { calls: 1, ms: 5000 } }), 'r3', 3);
  assert.deepEqual([l[0].moves[0].name, l[0].best.calls, l[0].first.calls, l[0].id], ['Paste', 1, 4, 'r1']);
});

test('when a step it knew stops working, what worked instead is the route, even if slower', () => {
  const l = learn(learn([], run(), 'r1', 1), run({ moves: [press('4'), press('=')], misses: [{ name: 'Four', said: 'press "Four": There is no "Four".' }], took: { calls: 7 } }), 'r2', 2);
  assert.equal(l[0].moves[0].name, '4');
  assert.equal(l[0].best.calls, 7);
  assert.deepEqual(l[0].avoid, ['press "Four": There is no "Four".']);
  // It works again: it is not warned about any more.
  assert.deepEqual(learn(l, run({ took: { calls: 1 } }), 'r3', 3)[0].avoid, []);
});

test('a route that fails twice in a row is forgotten, and one that works in between is not', () => {
  const l = learn([], run(), 'r1', 1);
  assert.equal(failed(l, ['r1']).length, 1);
  assert.equal(failed(failed(l, ['r1']), ['r1']).length, 0);
  assert.equal(failed(learn(failed(l, ['r1']), run(), 'x', 2), ['r1']).length, 1);
  assert.equal(failed(l, ['other'])[0].bad, 0);
});

test('nothing is kept of a turn that did nothing, or only opened the app', () => {
  assert.deepEqual(learn([], run({ moves: [] }), 'r1', 1), []);
  assert.deepEqual(learn([], run({ moves: [{ app: 'Calculator', do: 'open', name: 'Calculator' }] }), 'r1', 1), []);
});

test('the note names the steps, inside the fence only', () => {
  const l = learn([], run({ moves: [{ app: 'Calculator', do: 'open', name: 'Calculator' }, ...run().moves] }), 'r1', 1);
  assert.deepEqual(lines(l[0]), ['open the app "Calculator"', 'in Calculator: press "Four"', 'press "Eight"', 'press "Equals"']);
  const n = note(fitting(l, 'work out 7 times 6 in calculator'), (t) => `<<${t}>>`);
  assert.match(n, /<<[\s\S]*press "Four"[\s\S]*>>/);
  assert.ok(!n.replace(/<<[\s\S]*>>/, '').includes('Four'));
  assert.equal(note([], (t) => t), '');
});
