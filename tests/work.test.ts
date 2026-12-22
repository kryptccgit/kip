// Checked work: the kind of a task by its words, tasks and scores and cost guesses from the journal's rows, what a turn
// wasted, and which commands a folder offers (shared/work.ts, electron/verify.ts).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { bestValue, couldNotRun, guessOf, kindOf, scoresOf, tasksOf, wasteOf } from '../shared/work';
import type { Item, TaskRow } from '../shared/types';
import { clean, detect, pythonOf } from '../electron/verify';

const row = (task: string, over: Partial<TaskRow> = {}): TaskRow => ({ task, kind: 'fix', project: 'p', at: 1, key: 'claude::a', cost: 0.1, ...over });

test('the kind of work', () => {
  assert.equal(kindOf('fix the login bug'), 'fix');
  assert.equal(kindOf('add tests for the parser'), 'tests');
  assert.equal(kindOf('rename the helper'), 'tidy');
  assert.equal(kindOf('add a dark mode'), 'build');
  assert.equal(kindOf('what does this do'), 'other');
});

test('fixes belong to the task and to the model it started on', () => {
  const rows = [row('1', { ok: false }), row('1', { ok: true, key: 'claude::big', cost: 0.3 }), row('2', { ok: true }), row('3')];
  const [t] = tasksOf(rows);
  assert.deepEqual([t.first, t.last, t.turns, t.key], [false, true, 2, 'claude::a']);
  const [s, ...rest] = scoresOf(rows);
  assert.equal(rest.length, 0);
  assert.deepEqual([s.tasks, s.first, s.passed], [2, 1, 2]);
  assert.ok(Math.abs(s.cost! - 0.25) < 1e-9);
});

test('an unknown price is not zero', () => {
  assert.equal(scoresOf([row('1', { ok: true, cost: null }), row('2', { ok: true })])[0].cost, null);
});

test('best value needs two known models and four in five', () => {
  const many = (key: string, n: number, bad: number, cost: number): TaskRow[] => Array.from({ length: n }, (_, i) => row(`${key}${i}`, { key, ok: i >= bad, cost }));
  assert.equal(bestValue(scoresOf(many('a', 9, 0, 1))), null);
  assert.equal(bestValue(scoresOf([...many('a', 5, 0, 1), ...many('b', 5, 1, 0.2)])), 'b');
  assert.equal(bestValue(scoresOf([...many('a', 5, 0, 1), ...many('b', 5, 2, 0.2)])), 'a');
});

test('a guess needs enough tasks like it', () => {
  const o = { project: 'p', key: 'claude::a', kind: 'fix' as const };
  const n = (k: number, over: Partial<TaskRow> = {}): TaskRow[] => Array.from({ length: k }, (_, i) => row(`${over.kind ?? 'fix'}${i}`, { cost: (i + 1) / 10, ...over }));
  assert.equal(guessOf(n(4), o), null);
  const g = guessOf(n(5), o)!;
  assert.deepEqual([g.low, g.high, g.from, g.kind], [0.2, 0.4, 5, 'fix']);
  assert.equal(guessOf(n(8, { kind: 'build' }), o)!.kind, null);
  assert.equal(guessOf(n(9, { project: 'other' }), o), null);
  assert.equal(guessOf(n(9, { key: 'claude::b' }), o), null);
  assert.ok(guessOf(n(9, { key: 'claude::b' }), { ...o, key: undefined }));
});

const tool = (name: string, input: Record<string, unknown>, chars: number): Item => ({ kind: 'tool', id: String(Math.random()), name, input, status: 'done', result: 'x'.repeat(chars) });
test('waste: the same file again, but not after an edit or for a part of it', () => {
  const f = { file_path: '/p/a.ts' };
  assert.deepEqual(wasteOf([tool('Read', f, 4000), tool('Read', f, 4000)]).map((w) => [w.kind, w.n, w.tokens]), [['again', 2, 1000]]);
  assert.equal(wasteOf([tool('Read', f, 4000), tool('Edit', f, 10), tool('Read', f, 4000)]).length, 0);
  assert.equal(wasteOf([tool('Read', f, 4000), tool('Read', { ...f, offset: 5 }, 4000)]).length, 0);
  assert.equal(wasteOf([tool('Bash', { command: 'npm test' }, 40_000)])[0].what, 'npm test');
});

test('what a folder can be checked with', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'krypt-checks-'));
  const pkg = (scripts: Record<string, string>): void => fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ scripts }));
  assert.deepEqual(detect(dir), []);
  pkg({ test: 'echo "Error: no test specified" && exit 1', build: 'vite build' });
  assert.deepEqual(detect(dir), ['npm run build']);
  pkg({ test: 'jest --watch', typecheck: 'tsc --noEmit', build: 'x' });
  assert.deepEqual(detect(dir), ['npm run typecheck']);
  pkg({ test: 'jest --watch=false' });
  fs.writeFileSync(path.join(dir, 'pnpm-lock.yaml'), '');
  assert.deepEqual(detect(dir), ['pnpm run test']);
  fs.rmSync(dir, { recursive: true });
});

test('what the window may save', () => {
  assert.deepEqual(clean({ on: true, commands: ['  npm test\nrm x ', 5, ''], tries: 99 }), { on: true, commands: ['npm test rm x'], tries: 5 });
  assert.deepEqual(clean({ on: true, commands: [] }), { on: false, commands: [], tries: 2 });
});

test('Python is the project\'s own, else the one this computer has', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'krypt-py-'));
  const only = (...n: string[]) => (x: string): string | null => (n.includes(x) ? x : null);
  assert.equal(pythonOf(dir, 'darwin', only('python3')), 'python3');
  assert.equal(pythonOf(dir, 'linux', only('python', 'python3')), 'python');
  assert.equal(pythonOf(dir, 'win32', only('py')), 'py');
  fs.mkdirSync(path.join(dir, '.venv', 'bin'), { recursive: true });
  fs.writeFileSync(path.join(dir, '.venv', 'bin', 'python'), '');
  assert.equal(pythonOf(dir, 'linux', only('python')), '.venv/bin/python');
  fs.rmSync(dir, { recursive: true });
});

test('a check that never started is not a failed one', () => {
  assert.equal(couldNotRun(127, 'sh: python: command not found'), true);
  assert.equal(couldNotRun(1, "'pytest' is not recognized as an internal or external command,\r\noperable program or batch file."), true);
  assert.equal(couldNotRun(1, "'vitest' is not recognized as an internal or external command,\r\noperable program or batch file.\r\nnpm ERR! Test failed.  See above for more details."), true);
  assert.equal(couldNotRun(1, '1 failed\nnpm ERR! Test failed.  See above for more details.'), false);
  assert.equal(couldNotRun(1, '/usr/bin/python3: No module named pytest'), true);
  assert.equal(couldNotRun(1, '2 failed, 3 passed'), false);
  assert.equal(couldNotRun(1, 'No module named pytest\n...\n1 failed'), false);
  assert.equal(couldNotRun(undefined, 'Stopped after 10 min: it took too long.'), false);
});
