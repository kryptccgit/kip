// The execution journal (electron/journal.ts) on node's own SQLite: a turn recorded, a turn cut off by a close and
// found again on the next start, and the projection rebuilt from the events alone.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const data = fs.mkdtempSync(path.join(os.tmpdir(), 'krypt-journal-'));
process.env.KRYPT_TEST_DATA = data;
const journal = await import('../electron/journal');

const deps = {
  thread: () => ({ project: 'p1', provider: 'claude', model: 'claude-haiku-5-5' }),
  byApp: () => false,
  log: () => undefined,
};

test('a turn, then a cut-off one found on the next start', async () => {
  await journal.init(deps);
  assert.equal(journal.ready(), true);

  journal.running('t1', true);
  journal.tool('t1', 'Write', true, ['src/a.ts']);
  journal.used('t1', { model: 'claude-haiku-5-5', input: 10, output: 5, cacheRead: 100, cacheWrite: 50, cost: 0.002 });
  journal.ended('t1', 'done');
  journal.running('t1', false);

  const [t] = journal.turns({ tid: 't1' });
  assert.equal(t.status, 'done');
  assert.equal(t.by, 'person');
  assert.equal(t.tools, 1);
  assert.ok(Math.abs(t.cost - 0.002) < 1e-9);
  assert.deepEqual([...journal.edits(['t1'], 0).get('t1') ?? []], ['src/a.ts']);

  // A turn still running when the app closes. Auto moved it, and a helper on a third model does not change whose it is.
  journal.running('t2', true);
  journal.moved('t2', 'openai', 'gpt-x');
  journal.used('t2', { model: 'claude-haiku-5-5', input: 1, output: 1, cacheRead: 0, cacheWrite: 0, cost: 0.001 });
  assert.deepEqual(journal.turns({ tid: 't2' }).map((x) => [x.provider, x.model]), [['openai', 'gpt-x']]);
  journal.snap('t2', journal.turnOf('t2'), 'before', 'tree2');
  // Quitting stops a turn in the record first, and leaves no time for the copy of its end.
  journal.running('t3', true);
  journal.snap('t3', journal.turnOf('t3'), 'before', 'tree3');
  journal.running('t3', false);
  journal.close();
  await journal.init(deps);
  const cut = journal.interrupted();
  assert.equal(cut.length, 1);
  assert.equal(cut[0].tid, 't2');
  assert.deepEqual(journal.openEnds.map((x) => [x.tid, x.before]).sort(), [['t2', 'tree2'], ['t3', 'tree3']]);
  // The copy taken now holds what the person did meanwhile too: neither turn, crashed or quit, passes as one seen to its end.
  for (const c of journal.openEnds) journal.snap(c.tid, c.id, 'after', 'later', true);
  assert.deepEqual(['t1', 't2', 't3'].map((t) => journal.turns({ tid: t }).every((x) => journal.cutEnds(t).has(x.id))), [false, true, true]);

  const before = JSON.stringify(journal.turns({ limit: 10 }));
  assert.ok(journal.rebuild() >= 2);
  assert.equal(JSON.stringify(journal.turns({ limit: 10 })), before);
  journal.close();
  fs.rmSync(data, { recursive: true, force: true });
});
