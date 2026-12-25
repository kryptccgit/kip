// Files more than one thread changed (shared/edits.ts).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { overlaps } from '../shared/edits';

test('only files more than one changed, with who', () => {
  assert.deepEqual(
    overlaps([
      { who: 'task 1', files: ['src/App.tsx', 'a.ts'] },
      { who: 'task 2', files: ['b.ts', 'src/App.tsx'] },
      { who: 'task 3', files: ['src/App.tsx', 'src/App.tsx'] },
    ]),
    [{ file: 'src/App.tsx', who: ['task 1', 'task 2', 'task 3'] }],
  );
  assert.deepEqual(overlaps([{ who: 'one', files: ['a.ts', 'a.ts'] }]), [], 'twice by one is no overlap');
  assert.deepEqual(overlaps([]), []);
});

test('case counts only where the system says so', () => {
  const two = [{ who: 'a', files: ['App.tsx'] }, { who: 'b', files: ['app.tsx'] }];
  assert.deepEqual(overlaps(two), []);
  assert.deepEqual(overlaps(two, true), [{ file: 'App.tsx', who: ['a', 'b'] }]);
});
