// A long transcript's tail: whatever is done to a thread and wherever the app is killed, what opens again is what a
// whole write would have kept, up to the last save that was completed.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { app } from 'electron';
import * as store from '../electron/store';
import * as tail from '../electron/tail';
import type { Item } from '../shared/types';

// A folder of its own: store.test.ts runs beside this one.
const home = path.join(process.env.KRYPT_TEST_TMP ?? os.tmpdir(), 'tail-data');
app.getPath = () => home;
const data = path.join(home, 'data');
const dir = path.join(data, 'threads');
const file = (tid: string): string => path.join(dir, `${tid}.json`);
const said = (id: string, text: string): Item => ({ kind: 'text', id, text }) as unknown as Item;
const clone = <T>(x: T): T => JSON.parse(JSON.stringify(x)) as T;
const LONG = 'a long transcript, line after line. '.repeat(9000); // over 256 KB
const begin = (ids: string[]): void => {
  fs.rmSync(data, { recursive: true, force: true });
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(data, 'index.json'), JSON.stringify({ threads: ids.map((id) => ({ id, projectId: 'p', title: id, model: 'm', updatedAt: 1 })), settings: { presetRev: 8 } }));
  store.load();
};
/** What an older version reads: the file alone. */
const older = (tid: string): Item[] => JSON.parse(fs.readFileSync(file(tid), 'utf8')) as Item[];

/** Numbers that come out the same each run, so that a failure can be looked at. */
function dice(seed: number): (n: number) => number {
  let a = seed >>> 0;
  return (n) => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) % n;
  };
}

class Killed extends Error {}
const CALLS = ['openSync', 'writeFileSync', 'fsyncSync', 'closeSync', 'renameSync', 'rmSync', 'copyFileSync', 'readFileSync'] as const;
/** The app dies at the nth call that reaches the disk, a write halfway through; nothing after it reaches the disk. `fail`: the call fails instead, and the app lives on. */
function killAt(n: number, part: number, fail?: string): () => void {
  const real = Object.fromEntries(CALLS.map((k) => [k, fs[k]])) as Record<string, (...a: unknown[]) => unknown>;
  let left = n;
  let dead = false;
  const open = new Set<unknown>();
  for (const k of CALLS)
    (fs as unknown as Record<string, unknown>)[k] = (...a: unknown[]): unknown => {
      if (dead) {
        if (k === 'closeSync' && open.delete(a[0])) real.closeSync(a[0]);
        throw new Killed();
      }
      if (--left === 0 && !(fail && (k === 'closeSync' || k === 'readFileSync'))) {
        dead = !fail;
        // A write that was cut: some of it is there.
        if (k === 'writeFileSync' && a[1] !== undefined) {
          const b = Buffer.from(a[1] as string);
          real.writeFileSync(a[0], b.subarray(0, Math.floor((b.length * part) / 1000)));
        }
        if (k === 'closeSync') real.closeSync(a[0]);
        throw fail ? Object.assign(new Error(fail), { code: fail }) : new Killed();
      }
      const r = real[k](...a);
      if (k === 'openSync') open.add(r);
      if (k === 'closeSync') open.delete(a[0]);
      return r;
    };
  return () => {
    for (const fd of open) try { real.closeSync(fd); } catch { /* closed */ }
    Object.assign(fs, real);
  };
}

/** 60 changes, saves or kills each. KRYPT_TAIL_RUNS=200 for a long look after a change here. */
const RUNS = Number(process.env.KRYPT_TAIL_RUNS) || 8;

test('hundreds of changes, saves and kills: nothing a completed save had is lost', () => {
  const quiet = console.warn;
  let wrong = 0;
  let kept = 0;
  console.warn = (m: string) => {
    if (m.includes('without a word')) wrong++;
    if (m.includes('kept as')) kept++;
  };
  let kills = 0;
  let onTail = 0;
  let folds = 0;
  let torn = 0;
  try {
    for (let seed = 1; seed <= RUNS; seed++) {
      const d = dice(seed);
      const ids = ['a', 'b'];
      begin(ids);
      let n = 0;
      // What a whole write at each save would have left on disk.
      const saved = new Map<string, Item[]>(ids.map((id) => [id, []]));
      for (const id of ids) store.setItems(id, [said(`${id}0`, id === 'a' ? LONG : 'short'), ...(id === 'b' && d(2) ? [said('b1', LONG)] : [])]);
      store.flush();
      for (const id of ids) saved.set(id, clone(store.items(id)));
      for (let step = 0; step < 60; step++) {
        const tid = ids[d(2)];
        const list = store.items(tid);
        for (let k = d(4); k >= 0; k--) {
          const what = d(20);
          const at = list.length ? list[d(3) ? list.length - 1 : d(list.length)] : undefined;
          if (what < 8 || !at) store.upsertItem(tid, said(`${tid}n${n++}`, 'é"\n\u2028'.repeat(d(40))));
          else if (what < 13) {
            store.addText(tid, at.id, ` more ${n++}`);
          } else if (what < 17) store.upsertItem(tid, said(at.id, at.id.endsWith('0') && tid === 'a' ? LONG + String(n++) : `new ${n++}`));
          else if (what === 17) {
            // A change and back: the file is then the same as before.
            const was = clone(at);
            store.upsertItem(tid, said(at.id, 'other'));
            if (d(2)) save();
            store.upsertItem(tid, was);
          } else if (what === 18 && !d(6)) store.setItems(tid, list.slice(0, 1 + d(list.length)));
          else if (what === 19 && !d(6)) store.setItems(tid, list.filter((_, i) => i !== list.length - 1));
        }
        const how = d(10);
        const now = new Map(ids.map((id) => [id, clone(store.items(id))]));
        const was = new Map(ids.map((id) => [id, fs.existsSync(tail.tailOf(file(id))) ? fs.statSync(tail.tailOf(file(id))).size : 0]));
        if (how < 6) {
          save();
          for (const id of ids) if (fs.existsSync(tail.tailOf(file(id)))) onTail++;
        } else if (how === 6) {
          // One call fails (a full disk, a file that is held) and the app lives on.
          const back = killAt(1 + d(14), d(1001), ['ENOSPC', 'EIO'][d(2)]);
          try {
            store.flush();
          } catch {
            /* said in the log */
          } finally {
            back();
          }
          if (d(2)) save();
          else {
            // Killed after that: each thread is at this save or at the one before.
            store.load();
            for (const id of ids) either(id, now, seed, step);
          }
        } else if (how === 7) {
          store.close();
          folds++;
          for (const id of ids) {
            assert.ok(!fs.existsSync(tail.tailOf(file(id))), `seed ${seed} step ${step} ${id}`);
            assert.deepEqual(older(id), now.get(id));
            saved.set(id, now.get(id)!);
          }
        } else {
          kills++;
          const back = killAt(1 + d(24), d(1001));
          try {
            if (d(3)) store.flush();
            else store.close();
          } catch (e) {
            if (!(e instanceof Killed)) throw e;
          } finally {
            back();
          }
          // And the tail once more cut anywhere in what this save had added.
          for (const id of ids) {
            const t = tail.tailOf(file(id));
            const size = fs.existsSync(t) ? fs.statSync(t).size : 0;
            if (size > was.get(id)! && was.get(id)! > 0 && d(2)) {
              fs.truncateSync(t, was.get(id)! + d(size - was.get(id)! + 1));
              torn++;
            }
          }
          store.load();
          for (const id of ids) either(id, now, seed, step);
        }
        for (const id of ids) assert.deepEqual(clone(store.items(id)), saved.get(id), `seed ${seed} step ${step}`);
      }
      function save(): void {
        store.flush();
        for (const id of ids) saved.set(id, clone(store.items(id)));
      }
      /** After a kill in a save: all of that save or none of it, for each thread. */
      function either(id: string, now: Map<string, Item[]>, seedNo: number, step: number): void {
        const got = clone(store.items(id));
        const same = (x: Item[] | undefined): boolean => JSON.stringify(got) === JSON.stringify(x);
        assert.ok(same(now.get(id)) || same(saved.get(id)), `seed ${seedNo} step ${step} thread ${id}: ${got.length} items, saved ${saved.get(id)?.length}, now ${now.get(id)?.length}`);
        saved.set(id, got);
      }
    }
  } finally {
    console.warn = quiet;
  }
  assert.ok(kills > RUNS * 6 && onTail > RUNS * 10 && folds > RUNS * 3 && torn > 0, `${kills} kills, ${onTail} saves to a tail, ${folds} folds, ${torn} cut`);
  // Every change here was made as it should be. One is kept aside only where the cut took the line that says it is over.
  assert.equal(wrong, 0);
  assert.ok(kept <= torn, `${kept} kept, ${torn} cut`);
});

test('a tail cut at any byte gives the state of the last whole line in it', () => {
  begin(['a']);
  store.setItems('a', [said('0', LONG)]);
  store.flush();
  const states: Array<{ size: number; list: Item[] }> = [{ size: 0, list: clone(store.items('a')) }];
  const t = tail.tailOf(file('a'));
  for (let i = 1; i < 12; i++) {
    store.upsertItem('a', said(`i${i % 4}`, `é ${'x'.repeat(i * 7)}`));
    if (i % 3 === 0) store.upsertItem('a', said('0', `${LONG}${i}`.slice(-50 - i)));
    store.flush();
    states.push({ size: fs.statSync(t).size, list: clone(store.items('a')) });
  }
  const whole = fs.readFileSync(t);
  for (let cut = 0; cut <= whole.length; cut++) {
    fs.writeFileSync(t, whole.subarray(0, cut));
    assert.deepEqual(tail.read(file('a')), states.findLast((s) => s.size <= cut)!.list, `cut at ${cut}`);
  }
  // Zeroes where the last line was (a power cut), and what follows a broken line.
  fs.writeFileSync(t, Buffer.concat([whole.subarray(0, states[5].size), Buffer.alloc(40), Buffer.from('\n'), whole.subarray(states[5].size)]));
  assert.deepEqual(tail.read(file('a')), states[5].list);
});

test('a short thread is written whole, and leaves no tail', () => {
  begin(['a']);
  for (let i = 0; i < 5; i++) {
    store.upsertItem('a', said(`i${i}`, 'short'));
    store.flush();
    assert.equal(older('a').length, i + 1);
    assert.ok(!fs.existsSync(tail.tailOf(file('a'))));
  }
});

test('a tail of another file does not count, and goes with the thread', () => {
  begin(['a', 'b']);
  store.setItems('a', [said('0', LONG)]);
  store.flush();
  store.upsertItem('a', said('1', 'in the tail'));
  store.flush();
  assert.ok(fs.existsSync(tail.tailOf(file('a'))));
  assert.equal(older('a').length, 1);
  // An older version opened the folder after a kill, and wrote on: its words stand.
  fs.writeFileSync(file('a'), JSON.stringify([said('0', LONG), said('2', 'by the older one')]));
  store.load();
  assert.deepEqual(store.items('a').map((i) => i.id), ['0', '2']);
  store.removeThread('a');
  assert.deepEqual(fs.readdirSync(dir), []);
  // The tail of a thread that is gone, left because it was held when the thread was removed.
  fs.writeFileSync(tail.tailOf(file('gone')), '{"of":"x"}\n');
  store.load();
  assert.deepEqual(fs.readdirSync(dir), []);
});

test('a tail that is held is never read as if it said less, and one that another program changed is not added to', () => {
  begin(['a']);
  store.setItems('a', [said('0', LONG)]);
  store.flush();
  store.upsertItem('a', said('1', 'one'));
  store.flush();
  const t = tail.tailOf(file('a'));
  store.load();
  const real = fs.readFileSync;
  fs.readFileSync = ((f: string, ...a: []) => {
    if (f === t) throw Object.assign(new Error('busy'), { code: 'EBUSY' });
    return real(f, ...a);
  }) as typeof fs.readFileSync;
  try {
    assert.throws(() => store.items('a'), /held by another program/);
  } finally {
    fs.readFileSync = real;
  }
  assert.equal(store.items('a').length, 2);
  store.upsertItem('a', said('2', 'two'));
  store.flush(); // whole, the first save after a start
  assert.equal(older('a').length, 3);
  assert.ok(!fs.existsSync(t));
  store.upsertItem('a', said('3', 'three'));
  store.flush();
  fs.appendFileSync(t, 'x');
  store.upsertItem('a', said('4', 'four'));
  store.flush();
  assert.equal(older('a').length, 5);
  store.load();
  assert.equal(store.items('a').length, 5);
});

/** A long thread `a` with two lines in its tail, as a kill leaves it, and what the log says from here on. */
function killed(): { t: string; kept: () => string[]; said: string[]; done: () => void } {
  begin(['a']);
  store.setItems('a', [said('0', LONG)]);
  store.flush();
  store.upsertItem('a', said('1', 'one'));
  store.flush();
  store.upsertItem('a', said('2', 'two'));
  store.flush();
  const lines: string[] = [];
  const real = console.warn;
  console.warn = (m: string) => void lines.push(m);
  return { t: tail.tailOf(file('a')), kept: () => fs.readdirSync(dir).filter((f) => f.includes('.kept-')).map((f) => fs.readFileSync(path.join(dir, f), 'utf8')), said: lines, done: () => void (console.warn = real) };
}
const ids = (): string => store.items('a').map((i) => i.id).join();

test('a tail that does not fit is kept beside the transcript and the log says so', () => {
  const cases: Array<[string, (t: string) => void, string, RegExp]> = [
    ['an older version wrote since', () => fs.writeFileSync(file('a'), JSON.stringify([said('0', LONG), said('9', 'by the older one')])), '0,9', /belongs to another a\.json/],
    ['the transcript is gone', () => fs.rmSync(file('a')), '', /belongs to another a\.json/],
    ['the transcript is broken', () => fs.writeFileSync(file('a'), '[{"kind":"te'), '', /belongs to another a\.json/],
    ['no first line', (t) => fs.writeFileSync(t, fs.readFileSync(t, 'utf8').split('\n').slice(1).join('\n')), '0', /belongs to another a\.json/],
    ['a broken line, and good ones after it', (t) => fs.writeFileSync(t, fs.readFileSync(t, 'utf8').replace('[[1,', '[[1;')), '0', /can't be read from line 2 on/],
    ['a broken last line', (t) => fs.appendFileSync(t, '\0\0\0\n'), '0,1,2', /can't be read from line 4 on/],
    ['a place past the end', (t) => fs.appendFileSync(t, `${JSON.stringify([[9, said('9', 'far off')]])}\n`), '0,1,2', /can't be read from line 4 on/],
    ['something else than an item', (t) => fs.appendFileSync(t, '[[3,null]]\n'), '0,1,2', /can't be read from line 4 on/],
  ];
  for (const [what, spoil, left, why] of cases) {
    const k = killed();
    try {
      spoil(k.t);
      const was = fs.readFileSync(k.t, 'utf8');
      store.load();
      assert.equal(ids(), left, what);
      assert.deepEqual(k.kept(), [was], what);
      assert.match(k.said.join('\n'), why, what);
      // And it stays when the thread goes on, until the thread itself is removed.
      store.upsertItem('a', said('n', 'on it goes'));
      store.close();
      assert.deepEqual(k.kept(), [was], what);
      store.load();
      store.removeThread('a');
      assert.deepEqual(fs.readdirSync(dir).filter((f) => !f.includes('.corrupt-')), [], what);
    } finally {
      k.done();
    }
  }
});

test('a tail that is over, or only cut short, leaves nothing beside the transcript', () => {
  // Killed between writing the whole and removing the tail.
  let k = killed();
  try {
    store.upsertItem('a', said('3', 'three'));
    const rm = fs.rmSync;
    fs.rmSync = () => {
      throw new Error('killed');
    };
    try {
      store.close();
    } finally {
      fs.rmSync = rm;
    }
    assert.ok(fs.existsSync(k.t));
    assert.equal(older('a').length, 4);
    store.load();
    assert.equal(ids(), '0,1,2,3');
    assert.deepEqual([k.kept(), k.said], [[], []]);
  } finally {
    k.done();
  }
  k = killed();
  try {
    fs.appendFileSync(k.t, '[[3,{"kind":"text","id":"3","te');
    store.load();
    assert.equal(ids(), '0,1,2');
    assert.deepEqual(k.kept(), []);
    assert.match(k.said.join(), /ends within a line/);
  } finally {
    k.done();
  }
});

test('one far longer than any the app writes is read, and one that can\'t be read does not lock the thread', () => {
  let k = killed();
  try {
    fs.appendFileSync(k.t, `${JSON.stringify([[3, said('3', 'x'.repeat(20 * 1024 * 1024))]])}\n`);
    store.load();
    assert.equal(ids(), '0,1,2,3');
  } finally {
    k.done();
  }
  k = killed();
  const real = fs.readFileSync;
  try {
    store.load();
    fs.readFileSync = ((f: string, ...a: []) => {
      if (f === k.t) throw Object.assign(new Error('a bad sector'), { code: 'EIO' });
      return real(f, ...a);
    }) as typeof fs.readFileSync;
    assert.equal(ids(), '0');
    fs.readFileSync = real;
    assert.equal(k.kept().length, 1);
    assert.match(k.said.join(), /could not be read \(a bad sector\): kept as/);
  } finally {
    fs.readFileSync = real;
    k.done();
  }
});

test('the transcript held at the second look throws too: its tail is not taken for another\'s', () => {
  const k = killed();
  const real = fs.readFileSync;
  try {
    store.load();
    let n = 0;
    fs.readFileSync = ((f: string, ...a: []) => {
      if (f === file('a') && n++) throw Object.assign(new Error('busy'), { code: 'EBUSY' });
      return real(f, ...a);
    }) as typeof fs.readFileSync;
    assert.throws(() => store.items('a'), /held by another program/);
    fs.readFileSync = real;
    assert.equal(ids(), '0,1,2');
    assert.deepEqual(k.kept(), []);
  } finally {
    fs.readFileSync = real;
    k.done();
  }
});

test('an item changed behind the store\'s back is found when the whole is written, saved, and named in the log', () => {
  const k = killed();
  try {
    store.close();
    store.upsertItem('a', said('3', 'three'));
    store.flush();
    // The types refuse this one (`text` is read-only): the cast is what makes it wrong.
    (store.items('a')[1] as { text: string }).text = 'changed in place';
    store.addText('a', '3', ' and more');
    store.flush();
    assert.deepEqual(k.said, []);
    const killedNow = tail.read(file('a'));
    assert.equal((killedNow[1] as { text: string }).text, 'one'); // what a kill before the whole would leave
    store.close();
    assert.deepEqual(older('a'), clone(store.items('a')));
    assert.equal((older('a')[1] as { text: string }).text, 'changed in place');
    assert.deepEqual(k.said, ['thread a: 1 items changed without a word to the store, saved only now: 1 (text)']);
    // One added or taken away in place, and then nothing wrong.
    k.said.length = 0;
    (store.items('a') as Item[]).push(said('4', 'pushed'));
    store.addText('a', '3', '.');
    store.close();
    (store.items('a') as Item[]).pop();
    store.addText('a', '3', '.');
    store.close();
    store.addText('a', '3', '.');
    store.flush();
    store.setItems('a', store.items('a').slice(0, 2));
    store.close();
    assert.deepEqual(k.said, ['thread a: 1 items changed without a word to the store, saved only now: 4 (text)', 'thread a: some items changed without a word to the store, saved only now: 1 taken away']);
  } finally {
    k.done();
  }
});

test('a tail goes into its transcript soon after the turn ends, after a wait begins, once quiet, and after a start', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: Date.now() });
  begin(['a']);
  const has = (): boolean => fs.existsSync(tail.tailOf(file('a')));
  const pass = (s: number): void => { for (let i = 0; i < s * 10; i++) t.mock.timers.tick(100); };
  store.setItems('a', [said('0', LONG)]);
  store.turn('a', true);
  pass(1);
  assert.ok(!has());
  // It works on and on: never older than a minute.
  store.upsertItem('a', said('1', ''));
  let most = 0;
  let since = 0;
  for (let i = 0; i < 100; i++) {
    store.addText('a', '1', 'word ');
    pass(1);
    since = has() ? since + 1 : 0;
    most = Math.max(most, since);
  }
  assert.ok(most > 55 && most <= 62, `${most} s`);
  store.turn('a', false);
  store.upsertItem('a', said('2', 'the end'));
  pass(2);
  assert.ok(has());
  pass(2);
  assert.ok(!has());
  assert.equal(older('a').length, 3);
  // A question.
  store.turn('a', true);
  store.upsertItem('a', { kind: 'question', id: 'q', status: 'pending', questions: [] } as unknown as Item);
  pass(1);
  assert.ok(has());
  pass(4);
  assert.ok(!has());
  // A line in a thread where nothing runs.
  store.upsertItem('a', said('3', 'a note'));
  pass(8);
  assert.ok(has());
  pass(4);
  assert.ok(!has());
  store.upsertItem('a', said('4', 'left by a kill'));
  store.flush();
  store.load();
  pass(4);
  assert.ok(has());
  pass(2);
  assert.ok(!has());
  assert.equal(older('a').length, 6);
  fs.rmSync(data, { recursive: true, force: true });
});

test('search is told what a tail holds, and when it went into the file', () => {
  begin(['s']);
  const wrote: string[] = [];
  store.onTranscript({ wrote: (tid) => wrote.push(tid), gone: () => undefined });
  store.upsertItem('s', said('long', LONG));
  store.flush();
  assert.equal(store.unsaved('s'), undefined, 'the file has it all');
  store.upsertItem('s', said('new', 'a zebra'));
  store.flush();
  assert.equal(older('s').length, 1, 'the new words are in the tail only');
  assert.deepEqual(store.unsaved('s')?.map((i) => i.id), ['long', 'new'], 'so search looks at them in memory');
  // After a kill nothing of it is in memory.
  store.load();
  assert.deepEqual(store.unsaved('s')?.map((i) => i.id), ['long', 'new'], 'also right after a start');
  wrote.length = 0;
  store.close();
  assert.equal(store.unsaved('s'), undefined);
  assert.equal(older('s').length, 2);
  assert.deepEqual(wrote, ['s'], 'its file is read again by the helper');
  store.onTranscript(undefined);
});
