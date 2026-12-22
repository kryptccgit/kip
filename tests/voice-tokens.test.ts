import assert from 'node:assert/strict';
import test from 'node:test';
import { NOTHING_MS, QUIET_MS, silenceWatch, type Heard } from '../shared/silence';
import { savedTokens } from '../shared/savedtokens';

/** Play [level, ms] pieces in 50 ms steps; the answer and when it came. */
function play(pieces: Array<[number, number]>): { end: Heard; at: number } {
  const step = silenceWatch();
  let at = 0;
  let end: Heard = 'waiting';
  for (const [level, ms] of pieces)
    for (let t = 0; t < ms; t += 50) {
      at += 50;
      end = step(level, 50);
      if (end === 'done' || end === 'nothing') return { end, at };
    }
  return { end, at };
}
/** Words with short gaps between them. */
const talk = (level: number, room: number, ms: number): Array<[number, number]> => Array.from({ length: Math.ceil(ms / 500) }, (_, i) => [i % 4 === 3 ? room : level, 500 / 1] as [number, number]);

test('the microphone ends a moment after the talking does', () => {
  const r = play([[0.002, 600], [0.1, 1500], [0.002, 5000]]);
  assert.equal(r.end, 'done');
  assert.equal(r.at, 2100 + QUIET_MS);
});
test('a pause to think does not end it, and neither does a long sentence', () => {
  assert.equal(play([[0.002, 300], [0.1, 1000], [0.002, 1200], [0.1, 1000]]).end, 'talking');
  assert.equal(play(talk(0.06, 0.004, 60_000)).end, 'talking');
});
test('talking already when it opens, and a quiet voice, are heard', () => {
  assert.equal(play([[0.08, 1000], [0.003, 3000]]).end, 'done');
  assert.equal(play([[0.001, 500], [0.02, 1000], [0.001, 3000]]).end, 'done');
});
test('nobody says anything: it closes by itself, and a click is not talking', () => {
  assert.deepEqual(play([[0.002, 20_000]]), { end: 'nothing', at: NOTHING_MS });
  assert.equal(play([[0.002, 500], [0.3, 100], [0.002, 20_000]]).end, 'nothing');
});
test('a steady fan does not hold it open for ever', () => {
  assert.equal(play([[0.03, 60_000]]).end, 'done');
});

test('a token is saved once, and never more than were used', () => {
  const r = { input: 100, output: 50, cacheRead: 800, cacheWrite: 50 };
  assert.deepEqual(savedTokens(r, { routing: 0, models: 0 }), { cache: 800, models: 0, routing: 0 });
  assert.deepEqual(savedTokens(r, { routing: 0, models: 2 }), { cache: 800, models: 200, routing: 0 });
  assert.deepEqual(savedTokens(r, { routing: 1, models: 0 }), { cache: 800, models: 0, routing: 200 });
  assert.deepEqual(savedTokens(r, { routing: -1, models: 0 }), { cache: 800, models: 0, routing: 0 });
  const both = savedTokens(r, { routing: 1, models: 1 });
  assert.equal(both.cache + both.models + both.routing, 1000);
});
