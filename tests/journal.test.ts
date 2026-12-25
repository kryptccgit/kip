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
  journal.changed('t1', ['src/a.ts', 'src/made.ts']);
  assert.deepEqual(journal.edits(['t1'], 0).get('t1'), ['src/a.ts', 'src/made.ts'], 'what a command changed counts');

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
});

/** The book of tasks as it was read before it was kept in memory: every event, every time. */
function plain(since: number, only?: string): unknown[] {
  const rows = journal.handle()!.prepare(`select e.kind k, e.turn id, e.data d, t.started at, t.provider p, t.model m, t.cost c, t.unpriced u from events e join turns t on t.id = e.turn
    where e.kind in ('task', 'check') and e.at >= ? order by e.seq`).all(since) as Array<Record<string, unknown>>;
  const by = new Map<string, { ok?: boolean }>();
  for (const r of rows) {
    const d = JSON.parse(String(r.d || '{}'));
    const id = String(r.id);
    if (r.k === 'check') {
      const row = by.get(id);
      if (row) row.ok = !!d.ok;
    } else if (d.task && (!only || d.task === only))
      by.set(id, { task: d.task, kind: d.kind ?? 'other', project: d.project ?? '', at: Number(r.at), key: `${r.p ?? 'claude'}::${r.m ?? ''}`, cost: Number(r.u) ? null : Number(r.c ?? 0) } as never);
  }
  return [...by.values()];
}

test('the book of tasks kept in memory is the one on disk, whatever happens to it', async () => {
  await journal.init(deps);
  let seed = 7;
  const n = (k: number): number => (seed = (seed * 1103515245 + 12345) % 2147483648) % k;
  const first = new Map<string, string>();
  let gone = 0;
  let filled = 0;
  for (let i = 0; i < 700; i++) {
    const tid = `r${n(12)}-${gone}`;
    const what = n(100);
    const turn = journal.turnOf(tid);
    if (what < 25) journal.running(tid, true);
    else if (what < 40) journal.running(tid, false);
    else if (what < 60) journal.used(tid, { model: `m${n(3)}`, input: 1, output: 1, cacheRead: 0, cacheWrite: 0, cost: n(9) / 100, unpriced: n(20) === 0 });
    else if (what < 65) journal.moved(tid, 'openai', `gpt-${n(3)}`);
    else if (what < 80 && turn) {
      if (!first.has(tid) || n(3) === 0) first.set(tid, turn);
      journal.task(tid, turn, { task: first.get(tid)!, kind: 'fix', project: `p${n(2)}` });
    } else if (what < 90 && turn) journal.checked(tid, turn, n(2) === 0);
    else if (what < 91) journal.forget(tid);
    else if (what === 91 && n(8) === 0) {
      // A project removed: all in one go, then one by one, as the app does it. A turn of one goes on in between.
      const all = Array.from({ length: 12 }, (_, x) => `r${x}-${gone}`);
      journal.forgetAll(all);
      journal.running(all[3], true);
      for (const t of all) journal.forget(t);
      for (const table of ['turns', 'events']) assert.equal((journal.handle()!.prepare(`select count(*) c from ${table} where tid like 'r%-${gone}'`).get() as { c: number }).c, 0);
      gone++;
      first.clear();
    } else if (what === 92 && n(6) === 0) journal.rebuild();
    else if (what === 93 && n(6) === 0) {
      journal.close();
      await journal.init(deps);
    }
    if (n(4)) continue;
    const since = n(3) ? 0 : Date.now() - n(40);
    // The clock moves on between the two calls, `since` does not.
    const now = journal.tasks(since);
    assert.deepEqual(now, plain(since), `step ${i}`);
    filled = Math.max(filled, now.length);
    const t = first.get(tid);
    if (t) assert.deepEqual(journal.tasksIn(tid, t), plain(0, t), `step ${i}, one task`);
  }
  assert.ok(filled > 12, `only ${filled} rows at most`);
  journal.close();
  fs.rmSync(data, { recursive: true, force: true });
});
