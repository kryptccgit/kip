import assert from 'node:assert/strict';
import test from 'node:test';
import { pieces } from '../shared/kipsay';

test('a short answer is one message', () => assert.deepEqual(pieces(' hi there ', 1900), ['hi there']));
test('nothing to say sends nothing', () => assert.deepEqual(pieces('  \n', 1900), []));
test('a long answer keeps every word, in order, inside the limit', () => {
  const words = Array.from({ length: 900 }, (_, i) => `word${i}`);
  const p = pieces(words.join(' '), 2000);
  assert.ok(p.length > 1 && p.every((x) => x.length <= 2000));
  assert.deepEqual(p.join(' ').split(/\s+/), words);
});
test('indented lines keep their spaces after a cut', () => {
  const p = pieces(Array.from({ length: 300 }, (_, i) => `    line ${i}`).join('\n'), 1000, 50);
  assert.ok(p.slice(1).every((x) => x.startsWith('    line')));
});
test('a code block cut in two is closed and opened again', () => {
  const p = pieces('```ts\n' + 'const a = 1;\n'.repeat(300) + '```', 2000);
  assert.ok(p.length > 1 && p.every((x) => (x.match(/```/g) ?? []).length % 2 === 0 && x.length <= 2000));
});
test('past the most messages it says where the rest is', () => {
  const p = pieces('x '.repeat(20000), 1000, 3);
  assert.equal(p.length, 3);
  assert.match(p[2], /rest is in Kip Agent/);
  assert.ok(p[2].length <= 1000);
});
