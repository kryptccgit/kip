// What each message box holds unsent, kept over a restart.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DRAFTS_CAP, DRAFTS_CHARS, putDraft, type SentEntry } from '../src/lib/drafts';

const d = (tid: string, text: string, at = 0): SentEntry => ({ tid, text, at });

test('one entry a thread, newest first, and an emptied box leaves none', () => {
  let l = putDraft([], d('a', 'one'));
  l = putDraft(l, d('b', 'two'));
  l = putDraft(l, d('a', 'three'));
  assert.deepEqual(l.map((x) => [x.tid, x.text]), [['a', 'three'], ['b', 'two']]);
  assert.deepEqual(putDraft(l, d('a', ' ')).map((x) => x.tid), ['b']);
  // Nothing to change: the same list, so nothing is written.
  assert.equal(putDraft(l, d('c', '')), l);
});

test('the oldest go first when there are too many or they are too long', () => {
  let l: SentEntry[] = [];
  for (let i = 0; i < DRAFTS_CAP + 5; i++) l = putDraft(l, d(`t${i}`, 'x'));
  assert.equal(l.length, DRAFTS_CAP);
  assert.equal(l[0].tid, `t${DRAFTS_CAP + 4}`);
  l = putDraft([d('old', 'y'.repeat(10))], d('big', 'x'.repeat(DRAFTS_CHARS - 5)));
  assert.deepEqual(l.map((x) => x.tid), ['big']);
  // One that can never fit does not take the others with it.
  assert.deepEqual(putDraft([d('old', 'y')], d('huge', 'x'.repeat(DRAFTS_CHARS + 1))).map((x) => x.tid), ['old']);
});
