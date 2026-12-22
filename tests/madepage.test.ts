// The "See your page" button after a turn (src/lib/madePage.ts), and the chat Home offers to go on in (src/lib/newThread.ts).
import assert from 'node:assert/strict';
import test from 'node:test';
import type { Item } from '../shared/types';
import { madePage } from '../src/lib/madePage';
import { lastScratch } from '../src/lib/newThread';

const user = { kind: 'user', id: 'u', text: 'x', at: 0 } as Item;
const end = (ok = true): Item => ({ kind: 'result', id: 'r', ok, costUsd: 0, durationMs: 1, turns: 1 }) as Item;
const write = (file_path: string, status = 'done'): Item => ({ kind: 'tool', id: file_path, name: 'Write', input: { file_path }, status }) as Item;
const acp = (path: string): Item => ({ kind: 'tool', id: path, name: 'edit', input: {}, status: 'done', diffs: [{ path, oldText: null, newText: '' }] }) as Item;

test('the page a turn made, for Claude Code and for other agents', () => {
  assert.equal(madePage([user, write('C:\\a b\\index.html'), end()]), 'C:\\a b\\index.html');
  assert.equal(madePage([user, acp('/home/a/page.htm'), end()]), '/home/a/page.htm');
  assert.equal(madePage([user, write('/a/index.html'), write('/a/about.html'), end()]), '/a/index.html', 'the front page of several');
  assert.equal(madePage([user, write('/a/one.html'), write('/a/two.html'), end()]), '/a/two.html');
  assert.equal(madePage([user, write('/a/one.html'), user, write('/a/x.css'), end()]), '/a/one.html', 'a message sent during the turn');
});

test('no page: other files, an earlier turn, a failed turn, a turn that has not ended', () => {
  assert.equal(madePage([]), '');
  assert.equal(madePage([user, write('/a/app.ts'), end()]), '');
  assert.equal(madePage([user, write('/a/index.html', 'error'), end()]), '');
  assert.equal(madePage([user, write('/a/index.html'), end(), user, end()]), '');
  assert.equal(madePage([user, write('/a/index.html'), end(false)]), '');
  assert.equal(madePage([user, write('/a/index.html'), end(), user]), '');
});

test('Home offers the latest chat with no project, never a side chat or a settled one', () => {
  const projects = [{ id: 's1', scratch: true }, { id: 's2', scratch: true }, { id: 'p' }, { id: 'scan', scratch: true, scan: true }];
  const threads = [
    { id: 'a', projectId: 's1', updatedAt: 1 },
    { id: 'b', projectId: 's2', updatedAt: 2 },
    { id: 'c', projectId: 's2', updatedAt: 3, side: 'b' },
    { id: 'd', projectId: 's1', updatedAt: 4, settledAt: 4 },
    { id: 'e', projectId: 'p', updatedAt: 5 },
    { id: 'f', projectId: 'scan', updatedAt: 6 },
  ];
  assert.equal(lastScratch(threads, projects)?.id, 'b');
  assert.equal(lastScratch(threads.slice(4), projects), undefined);
});
