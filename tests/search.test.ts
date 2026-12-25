// Search over the messages of every thread (electron/searchworker.ts, search.ts): the same answers as reading every
// transcript, through every way its copy of the words can be behind, broken or missing.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { HIT, Index, MISS, TITLE, inItems, type Answer, type Found } from '../electron/searchworker';
import * as search from '../electron/search';

type It = { kind: string; text?: string };
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'krypt-search-'));
const threads = path.join(root, 'threads');
const db = path.join(root, 'search.db');
fs.mkdirSync(threads);
const file = (tid: string): string => path.join(threads, `${tid}.json`);
const write = (tid: string, items: It[]): void => {
  fs.writeFileSync(`${file(tid)}.tmp`, JSON.stringify(items));
  fs.renameSync(`${file(tid)}.tmp`, file(tid));
};
const bytes = (): Buffer => Buffer.concat(['', '-wal'].map((e) => (fs.existsSync(db + e) ? fs.readFileSync(db + e) : Buffer.alloc(0))));

const onDisk = (list: string[]): Map<string, It[]> => new Map(list.filter((t) => t && fs.existsSync(file(t))).map((t) => [t, JSON.parse(fs.readFileSync(file(t), 'utf8')) as It[]]));

/** The search as it was: every transcript, message by message, with its own way of counting to 40. */
function plain(needle: string, ids: string[], all = onDisk(ids), most = 40): Answer {
  const found: Found[] = [];
  let n = 0;
  for (const [last, tid] of ids.entries()) {
    if (tid === TITLE) {
      n++;
      continue;
    }
    if (tid === HIT) n++;
    for (const it of all.get(tid) ?? []) {
      const text = it.kind === 'user' || it.kind === 'text' ? it.text! : '';
      const i = text.toLowerCase().indexOf(needle);
      if (i >= 0) {
        found.push({ tid, snippet: text.slice(Math.max(0, i - 40), i + needle.length + 60).replace(/\s+/g, ' ') });
        n++;
        break;
      }
    }
    if (n >= most) return { found, last };
  }
  return { found, last: ids.length - 1 };
}

let seed = 7;
const rnd = (n: number): number => (seed = (seed * 48271) % 2147483647) % n;
const WORDS = ['parser', 'Straße', 'İstanbul', 'ΟΔΟΣ', 'ΣΟΦΟΣ', 'οδός', 'Привет', 'МИР', '漢字', '検索する', 'カタカナ', '😀', '👩‍👩‍👧', 'ﬁn', 'ǅ', 'a\u0301', '\u0000', '\u0001', '\ufeff', '\ud83d', '\ude00', '\n', '\r\n', '\t', ' ', 'the', 'Retry', '"quoted"', "it's", '100%', '_x_', 'zq', '\u2028', 'Ω', 'K', 'ı', 'I', '—', '\\', '<b>'];
const say = (n: number): string => Array.from({ length: 1 + rnd(n) }, () => WORDS[rnd(WORDS.length)]).join(rnd(3) ? ' ' : '');
const ids = Array.from({ length: 70 }, (_, i) => `t${i}`);
const talk = (n: number): It[] => Array.from({ length: rnd(n) }, () => ({ kind: ['user', 'text', 'tool', 'notice'][rnd(4)], text: say(12) }));
const needles = (): string[] => {
  const out = WORDS.map((w) => w.trim().toLowerCase());
  for (let i = 0; i < +(process.env.MANY || 60); i++) {
    const from = say(6);
    const at = rnd(from.length);
    out.push(from.slice(at, at + 2 + rnd(9)).trim().toLowerCase());
  }
  // Over the line break between two messages: no match, unless one message has it too.
  out.push('\nthe', 'the\nretry', 'parser\n', 'nowhere at all');
  return out.filter((n) => n.length >= 2);
};
const same = async (index: Index, list = ids, wrote: string[] = []): Promise<void> => {
  const all = onDisk(list);
  for (const needle of needles()) {
    assert.deepEqual(await index.search({ needle, ids: list, most: 40, wrote }), plain(needle, list, all), JSON.stringify(needle));
    wrote = [];
  }
};

test('the same hits, order and snippets as reading every transcript', async () => {
  for (const tid of ids) write(tid, talk(9));
  write('t3', []);
  fs.rmSync(file('t4'));
  const index = new Index(threads, db);
  await same(index);
  // Threads the app found itself count towards the limit.
  await same(index, ids.map((t, i) => [TITLE, t, HIT, t, MISS, t, t][i % 7]));
  await same(index, ids.map((t, i) => (i < 45 ? TITLE : t)));
  index.close();
  const again = new Index(threads, db);
  await same(again);
  again.close();
});

test('a written thread is read again, whether it was told or found out at the next start', async () => {
  const index = new Index(threads, db);
  await same(index);
  write('t5', [{ kind: 'text', text: 'quagga one' }]);
  assert.equal((await index.search({ needle: 'quagga', ids, most: 40, wrote: ['t5'] })).found.length, 1);
  index.close();
  write('t5', [{ kind: 'text', text: 'okapi two!' }]); // as many bytes as before
  const next = new Index(threads, db);
  assert.deepEqual((await next.search({ needle: 'quagga', ids, most: 40, wrote: [] })).found, []);
  assert.equal((await next.search({ needle: 'okapi', ids, most: 40, wrote: [] })).found.length, 1);
  await same(next);
  next.close();
});

test('a thread it knows is not read from its file again', async () => {
  const odd = ['plain', 'a \u0000 b', 'half \ud83d', '\ufeffmark', 'Привет 😀'];
  odd.forEach((text, i) => write(`o${i}`, [{ kind: 'user', text: `ocelot ${text}` }]));
  const list = odd.map((_, i) => `o${i}`);
  const ask = { needle: 'ocelot', ids: list, most: 40, wrote: [] };
  const index = new Index(threads, db);
  const first = await index.search(ask);
  assert.equal(first.found.length, odd.length);
  // The same size and time with other words in it: only somebody who reads the file would see them.
  for (const tid of list) {
    const was = fs.statSync(file(tid));
    fs.writeFileSync(file(tid), fs.readFileSync(file(tid), 'utf8').replace('ocelot', 'jaguar'));
    fs.utimesSync(file(tid), was.atime, was.mtimeMs / 1000);
  }
  assert.deepEqual(await index.search(ask), first);
  index.close();
  for (const tid of list) fs.rmSync(file(tid));
});

test('getting ready reads every thread, and a search does not wait for it', async () => {
  fs.rmSync(db, { force: true });
  for (let i = 0; i < 40; i++) write(`r${i}`, [{ kind: 'text', text: `numbat ${i} ${'Long '.repeat(20_000)}` }]);
  const list = [...ids, ...Array.from({ length: 40 }, (_, i) => `r${i}`)];
  const index = new Index(threads, db);
  let done = false;
  const ready = index.ready({ ready: list, wrote: [] }).then(() => (done = true));
  assert.deepEqual(await index.search({ needle: 'numbat', ids: list, most: 40, wrote: [] }), plain('numbat', list));
  assert.equal(done, false);
  // Removed while it still reads.
  fs.rmSync(file('r39'));
  index.drop(['r39']);
  await ready;
  assert.ok(!bytes().includes('numbat 39'));
  assert.ok(bytes().includes('numbat 38'));
  await same(index, list);
  index.close();
  for (const tid of list.slice(ids.length)) fs.rmSync(file(tid), { force: true });
});

test('the words of a removed thread leave the file', async () => {
  const secret = 'xylophone-4711-'.repeat(900);
  write('gone', [{ kind: 'user', text: secret }]);
  write('late', [{ kind: 'user', text: `${secret} walrus` }]);
  const index = new Index(threads, db);
  assert.equal((await index.search({ needle: 'xylophone', ids: ['gone', 'late', ...ids], most: 40, wrote: [] })).found.length, 2);
  index.commit();
  assert.ok(bytes().includes('xylophone'));
  fs.rmSync(file('gone'));
  index.drop(['gone', 'never there']);
  assert.ok(bytes().includes('walrus'));
  index.close();
  // Removed with nobody told: gone at the next start.
  fs.rmSync(file('late'));
  const next = new Index(threads, db);
  assert.ok(!bytes().includes('xylophone'));
  assert.ok(!bytes().includes('walrus'));
  await same(next);
  next.close();
});

test('a broken or missing database, a broken transcript', async () => {
  const whole = fs.readFileSync(db);
  const breaks: Array<() => void> = [
    () => fs.rmSync(db),
    () => fs.writeFileSync(db, 'not a database at all'.repeat(400)),
    () => fs.writeFileSync(db, whole.subarray(0, whole.length >> 1)),
    () => fs.writeFileSync(db, ''),
    () => {
      // Pages in the middle overwritten.
      const b = Buffer.from(whole);
      b.fill(0x5a, 8192, Math.min(b.length, 8192 + 4096 * 6));
      fs.writeFileSync(db, b);
    },
  ];
  for (const broken of breaks) {
    broken();
    const index = new Index(threads, db);
    await same(index);
    index.close();
    const again = new Index(threads, db);
    await same(again);
    again.close();
  }
  fs.writeFileSync(file('t6'), '[{"kind":"text","te');
  const index = new Index(threads, db);
  assert.deepEqual((await index.search({ needle: 'nowhere at all', ids, most: 40, wrote: ['t6'] })).found, []);
  index.close();
  write('t6', talk(9));
});

test('no room left on the disk: the files are read', async () => {
  fs.rmSync(db, { force: true });
  const index = new Index(threads, db);
  (index as unknown as { db: { exec(sql: string): void } }).db.exec('pragma max_page_count = 3');
  write('big', [{ kind: 'text', text: 'wombat '.repeat(90_000) }]);
  await same(index, ['big', ...ids]);
  index.close();
  fs.rmSync(file('big'));
});

test('no database to be had: the files are read', async () => {
  const index = new Index(threads, path.join(root, 'no', 'such', 'folder', 'search.db'));
  await same(index);
  index.close();
});

test('the app: titles, words not on disk yet, and no helper to ask', async () => {
  // The helper's file is not beside a test, so every search here takes the way without it.
  const said: string[] = [];
  const on: Record<string, It[]> = { a: [{ kind: 'user', text: 'On disk: Zebra' }], b: [{ kind: 'text', text: 'old words' }], c: [], d: [{ kind: 'tool', text: 'zebra' }] };
  const list = ['a', 'b', 'c', 'd'].map((id) => ({ id, title: id === 'c' ? 'ZEBRA plans' : 'Thread' }));
  (globalThis as { __fake?: unknown }).__fake = {
    './store': {
      onTranscript: () => undefined,
      threads: () => list,
      thread: (id: string) => list.find((t) => t.id === id),
      unsaved: (id: string) => (id === 'b' ? [{ kind: 'text', text: 'a zebra, streaming' }] : undefined),
      items: (id: string) => on[id],
      evict: () => undefined,
    },
  };
  search.init((m) => said.push(m));
  assert.deepEqual(await search.search(' zebra '), [{ tid: 'a', snippet: 'On disk: Zebra' }, { tid: 'b', snippet: 'a zebra, streaming' }, { tid: 'c', snippet: '' }]);
  assert.equal(said.length, 1);
  // What is in memory is newer than the file: its old words are not found.
  assert.deepEqual(await search.search('old words'), []);
  assert.deepEqual(await search.search('z'), []);
  assert.equal(inItems(on.d, 'zebra'), null);
  delete (globalThis as { __fake?: unknown }).__fake;
});
