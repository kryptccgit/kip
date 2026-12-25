// /diff, /last and /export of the terminal chat, without a terminal (resources/kip-x-see.mjs).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
// @ts-expect-error plain JavaScript, as it ships
import { fileName, fit, fold, parseDiff, quote, receiptLines, words, writeNew } from '../resources/kip-x-see.mjs';

const DIFF = `diff --git a/a.ts b/a.ts
index 1..2 100644
--- a/a.ts
+++ b/a.ts
@@ -1,3 +1,3 @@ top
 one
-const red = 1;
+const blue = 1;
 three
@@ -10,2 +10,1 @@
--- not a header
 last
\\ No newline at end of file
`;
type Row = { k: string; o?: number; n?: number; t: string; hunk: number; w?: Array<[string, boolean]> };

test('a diff as rows: numbers of both sides, parts, and a line that looks like a header stays a line', () => {
  const r = parseDiff(DIFF) as Row[];
  assert.deepEqual(r.map((x) => x.k).join(''), '@ -+ @- !');
  assert.deepEqual([r[2].o, r[3].n, r[4].n], [2, 2, 3]);
  assert.equal(r[6].t, '-- not a header');
  assert.equal(r[6].hunk, 1);
  assert.deepEqual(parseDiff('Binary files a/x.png and b/x.png differ').map((x: Row) => x.k), ['!']);
  assert.deepEqual(parseDiff(''), []);
});
test('terminal codes in a file never reach the terminal', () => {
  const r = parseDiff('@@ -0,0 +1,1 @@\n+a\x1b[2Jb\x1b]0;x\x07\rc') as Row[];
  assert.ok(r.every((x) => !/[\x00-\x1f]/.test(x.t)), JSON.stringify(r));
  assert.equal(r.length, 2);
});
test('changed words are marked, and lines with little in common are not', () => {
  const r = parseDiff(DIFF) as Row[];
  assert.deepEqual(r[2].w!.filter((x) => x[1]).map((x) => x[0]), ['red']);
  assert.deepEqual(r[3].w!.filter((x) => x[1]).map((x) => x[0]), ['blue']);
  assert.equal(words('import a from "b";', 'while (true) {}'), null);
  const [a, b] = words('f(x, y)', 'f(x, z, y)');
  assert.equal(a.map((x: [string]) => x[0]).join(''), 'f(x, y)');
  assert.equal(b.map((x: [string]) => x[0]).join(''), 'f(x, z, y)');
});
test('lines are cut or broken at the edge, wide letters too', () => {
  assert.equal(fit([['日本語', ''], ['abc', '']], 5).map((x: [string]) => x[0]).join(''), '日本…');
  assert.deepEqual(fold([['  ab', ''], ['cdef', 'r']], 5), [[['  ab', ''], ['c', 'r']], [['def', 'r']]]);
  assert.equal(fold([['', '']], 5).length, 1);
});
test('what is said about a line goes into the box with the file and line, and is no command', () => {
  const r = parseDiff(DIFF) as Row[];
  assert.equal(quote('/a.ts', [r[3]], 'why blue?'), 'In /a.ts line 2:\n> +const blue = 1;\n\nwhy blue?');
  assert.match(quote('a.ts', r.filter((x) => x.hunk === 0), 'x'), /^In a\.ts lines 1 to 3:\n> {2}one\n/);
  assert.match(quote('a.ts', [r[2]], 'x'), /line 2 \(removed\):/);
});
test('a file for a thread: a safe name, and never over one that is there', () => {
  assert.equal(fileName('Fix: ../../etc/passwd "now"'), 'fix-etc-passwd-now');
  assert.equal(fileName('...'), 'thread');
  assert.equal(fileName('CON'), 'thread-con');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'see-'));
  try {
    const f = path.join(dir, 'a.md');
    assert.equal(writeNew(f, 'one', false), f);
    assert.equal(writeNew(f, 'two', false), path.join(dir, 'a-2.md'));
    assert.throws(() => writeNew(f, 'three', true), /there already/);
    assert.equal(fs.readFileSync(f, 'utf8'), 'one');
  } finally {
    fs.rmSync(dir, { recursive: true });
  }
});
test('a receipt says when a price is not known, and never makes one up', () => {
  const r = { turns: 1, models: [{ model: 'm', input: 1200, output: 20, cacheRead: 0, cacheWrite: 0, cost: null }], input: 1200, output: 20, cacheRead: 0, cacheWrite: 0, cost: null, noPrice: true, onClaude: 0, providers: ['x'], cacheShare: 0, saved: { cache: 0, routing: 0, models: 0, trim: 0, total: 0 }, without: null, trimTokens: 0, breaks: { count: 0, lost: 0 } };
  const t = receiptLines(r, true).map((x: string[]) => x.join(': ')).join('\n');
  assert.match(t, /no price is known/);
  assert.match(t, /1,200 tokens/);
  assert.ok(!t.includes('$'));
  assert.match(receiptLines({ ...r, cost: 0.5, noPrice: undefined, providers: ['claude'] }, true)[0].join(': '), /At API prices: \$0\.5000\. Your Claude plan covers it/);
});
