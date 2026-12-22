// Text the app reads from agents and terminals: file names (Windows and POSIX), web addresses, .env files with
// either line ending, cron times in the computer's own clock, and the stall fingerprint.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fileRef } from '../shared/filelink';
import { linksIn, localUrl } from '../shared/termlink';
import { parseEnv } from '../shared/envfile';
import { cronNext, cronOk } from '../shared/cron';
import { STALL_LIMIT, fingerprint, next } from '../electron/stall';

test('file names in agent text', () => {
  assert.deepEqual(fileRef('src/App.tsx'), { path: 'src/App.tsx', line: undefined });
  assert.deepEqual(fileRef('electron/main.ts:120'), { path: 'electron/main.ts', line: 120 });
  assert.deepEqual(fileRef('C:\\work\\app\\a.ts:12:5'), { path: 'C:\\work\\app\\a.ts', line: 12 });
  assert.deepEqual(fileRef('docs/notes.md#L40'), { path: 'docs/notes.md', line: 40 });
  assert.deepEqual(fileRef('/home/me/My Project/a.ts'), { path: '/home/me/My Project/a.ts', line: undefined });
  assert.deepEqual(fileRef("C:\\Users\\José O'Neil\\app\\größe.ts:3"), { path: "C:\\Users\\José O'Neil\\app\\größe.ts", line: 3 });
  assert.deepEqual(fileRef('src/日本.ts'), { path: 'src/日本.ts', line: undefined });
  for (const no of ['v2.0', '1.5', 'foo', 'https://x.test/a.ts', 'my notes/a.ts', '--flag/a.ts']) assert.equal(fileRef(no), null, no);
});

test('web addresses in terminal output', () => {
  const [l] = linksIn('Local:   http://localhost:5173/, ready.');
  assert.equal(l.url, 'http://localhost:5173/');
  assert.equal(localUrl('http://0.0.0.0:3000/x'), 'http://localhost:3000/x');
  assert.equal(localUrl('http://127.0.0.1:8080'), 'http://127.0.0.1:8080/');
  assert.equal(localUrl('https://example.com'), null);
  assert.equal(localUrl('http://user:pw@localhost/'), null);
});

test('.env files from either system', () => {
  const r = parseEnv('\uFEFF# c\r\nA=1\r\nexport B="two\\nlines"\r\nC=\'x y\'\r\nbad line\r\nA=3\n');
  // A name given twice keeps its last value, in its last place.
  assert.deepEqual(r.vars, [
    { name: 'B', value: 'two\nlines' },
    { name: 'C', value: 'x y' },
    { name: 'A', value: '3' },
  ]);
  assert.equal(r.bad.length, 1);
  assert.equal(r.bad[0].line, 5);
});

test('cron times in the local clock', () => {
  assert.equal(cronOk('*/15 9-17 * * 1-5'), true);
  assert.equal(cronOk('61 * * * *'), false);
  const from = new Date(2026, 5, 6, 10, 7).getTime(); // a Saturday
  const at = new Date(cronNext('0 9 * * 1-5', from)!);
  assert.deepEqual([at.getDay(), at.getHours(), at.getMinutes()], [1, 9, 0]);
  assert.equal(cronNext('0 0 31 2 *', from), undefined);
});

test('a try is stalled when tree and failure match the last; the count is what pauses', () => {
  assert.equal(fingerprint('FAIL at 2026-12-20T10:00:00Z after 120ms'), fingerprint('FAIL at 2026-12-21T11:30:00Z after 87ms'));
  assert.notEqual(fingerprint('3 failed'), fingerprint('2 failed'));
  let s = next(undefined, 'tree1', 'FAIL a');
  assert.equal(s.stalled, false);
  s = next(s, 'tree1', 'FAIL a');
  assert.deepEqual([s.stalled, s.stalls], [true, 1]);
  s = next(s, 'tree1', 'FAIL a');
  assert.deepEqual([s.stalled, s.stalls], [true, STALL_LIMIT]);
  assert.deepEqual([next(s, 'tree2', 'FAIL a').stalled, next(s, 'tree2', 'FAIL a').stalls], [false, 0]);
  assert.equal(next(s, null, 'FAIL a').stalled, false);
});
