// The index on disk: a command list many threads share is written once, an index from before that still opens, and a
// thread with nothing waiting in it is known without its transcript.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { app } from 'electron';
import * as store from '../electron/store';
import type { Item } from '../shared/types';

const data = path.join(app.getPath('userData'), 'data');
const file = path.join(data, 'index.json');
const commands = (): unknown => [{ name: 'compact', description: 'Shorter' }, { name: 'review', description: 'Look' }];
const onDisk = (): { threads: Array<Record<string, unknown>>; commandLists: unknown[]; settled: string[] } => JSON.parse(fs.readFileSync(file, 'utf8'));

test('command lists are shared, and come back the same', () => {
  fs.mkdirSync(path.join(data, 'threads'), { recursive: true });
  const thread = (id: string, more = {}): unknown => ({ id, projectId: 'p', title: id, model: 'm', updatedAt: 1, ...more });
  fs.writeFileSync(file, JSON.stringify({ threads: [thread('a', { commands: commands() }), thread('b', { commands: commands() }), thread('c')], settings: { presetRev: 8 } }));
  store.load();
  assert.deepEqual(store.thread('a')?.commands, commands());
  assert.equal(store.thread('a')?.commands, store.thread('b')?.commands);
  store.updateThread('c', { commands: commands() as never });
  assert.equal(store.thread('c')?.commands, store.thread('a')?.commands);
  store.updateThread('b', { commands: [{ name: 'own', description: '' }] });
  store.flush();
  assert.equal(onDisk().commandLists.length, 2);
  assert.ok(onDisk().threads.every((t) => !('commands' in t)));
  store.load();
  assert.deepEqual(store.thread('c')?.commands, commands());
  assert.deepEqual(store.thread('b')?.commands, [{ name: 'own', description: '' }]);
  store.updateThread('b', { commands: undefined });
  store.flush();
  store.load();
  assert.equal(store.thread('b')?.commands, undefined);
  assert.ok(!('commandsAt' in store.thread('a')!));
});

test('a thread is known to wait for nothing only once its transcript was looked at', () => {
  fs.writeFileSync(path.join(data, 'threads', 'a.json'), JSON.stringify([{ kind: 'user', id: 'u', text: 'hi' }]));
  assert.equal(store.mayWait('a'), true);
  store.items('a');
  store.updateThread('a', { title: 'x' });
  store.load();
  assert.deepEqual(onDisk().settled, ['a']);
  store.upsertItem('a', { kind: 'checkpoint', id: 'k', text: 'Look', status: 'pending' } as unknown as Item);
  store.flush();
  assert.deepEqual(onDisk().settled, []);
  assert.equal(store.findItem('a', 'k')?.kind, 'checkpoint');
  assert.equal(store.findItem('a', 'u')?.kind, 'user');
});

const wait = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));
/** How often index.json was written since the last call: every write puts a new file in its place. */
let ino = 0n;
let writes = 0;
const watch = (): number => {
  const now = fs.statSync(file, { bigint: true }).ino;
  if (now !== ino) writes++;
  ino = now;
  return writes;
};
const said = (id: string, text: string): Item => ({ kind: 'text', id, text }) as unknown as Item;
/** As after a kill: what is in memory is gone, only the files are left. Nothing is saved first. */
const killed = (): void => store.load();

test('a streamed reply writes its transcript, and the index once', async () => {
  store.flush();
  watch();
  const before = writes;
  const from = Date.now();
  for (let i = 0; i < 30; i++) {
    store.upsertItem('a', said('t', 'word '.repeat(i + 1)));
    await wait(100);
    watch();
  }
  assert.equal(writes - before, 1);
  assert.deepEqual((onDisk() as { writing?: string[] }).writing, ['a']);
  const now = JSON.parse(fs.readFileSync(path.join(data, 'threads', 'a.json'), 'utf8')) as Item[];
  assert.ok((now.find((i) => i.id === 't') as { text: string }).text.length > 5 * 15);
  // The time in the index is the start's. After a kill it is the file's, as it was with an index written each time.
  const known = store.thread('a')!.updatedAt;
  assert.ok(onDisk().threads.find((t) => t.id === 'a')!.updatedAt as number < from + 1500);
  killed();
  assert.ok(Math.abs(store.thread('a')!.updatedAt - known) < 1500, `${store.thread('a')!.updatedAt - known}`);
  store.flush();
});

test('a clean end leaves nothing to catch up on', () => {
  store.upsertItem('a', said('t', 'last'));
  store.flush();
  assert.equal((onDisk() as { writing?: string[] }).writing, undefined);
  const at = store.thread('a')!.updatedAt;
  fs.utimesSync(path.join(data, 'threads', 'a.json'), new Date(), new Date(Date.now() + 5000));
  killed();
  assert.equal(store.thread('a')!.updatedAt, at);
});

test('what must not be lost is on disk at once, what may wait follows soon', async () => {
  const a = (): Record<string, unknown> => onDisk().threads.find((t) => t.id === 'a')!;
  store.updateThread('a', { costUsd: 2, unread: true, memBlock: ['x'] });
  assert.equal(a().costUsd, undefined);
  // The session's id takes along what was settled for it.
  store.updateThread('a', { sessionId: 's1' });
  assert.equal(a().sessionId, 's1');
  assert.deepEqual(a().memBlock, ['x']);
  assert.equal(a().costUsd, 2);
  for (const patch of [{ queue: [{ id: 'q', text: 'next', at: 1 }] }, { queuePaused: true }, { wait: { until: 9, why: 'limit', n: 1 } }, { goal: { text: 'g', status: 'on' } }, { seen: { cost: 1, models: {} } }, { crew: { lead: 'b', task: 't', status: 'working', at: 1 } }, { mode: 'plan' }, { carry: { how: 'lost', from: 'x' } }, { unattended: true }, { sandboxed: true }, { sessionId: undefined }] as unknown[]) {
    store.updateThread('a', patch as never);
    const [k, v] = Object.entries(patch as object)[0];
    assert.deepEqual(a()[k], v, k);
  }
  store.updateThread('a', { unread: undefined, context: { used: 5, max: 10 } });
  assert.equal(a().unread, true);
  await wait(1500);
  assert.equal(a().unread, undefined);
  assert.deepEqual(a().context, { used: 5, max: 10 });
  // One change of both kinds goes at once, and the same value again writes nothing.
  store.updateThread('a', { unread: true, title: 'named' });
  assert.equal(a().unread, true);
  watch();
  const before = writes;
  store.updateThread('a', { title: 'named', queuePaused: true, unread: true });
  assert.equal(watch(), before);
  // A list changed in place still counts as a change.
  store.thread('a')!.queue!.push({ id: 'q2', text: 'more', at: 2 } as never);
  store.updateThread('a', { queue: store.thread('a')!.queue });
  assert.equal((a().queue as unknown[]).length, 2);
});

test('an index that could not be written is tried again, with what waited', async () => {
  store.updateThread('a', { costUsd: 7 });
  const real = fs.renameSync;
  let refused = 0;
  fs.renameSync = ((from: string, to: string) => {
    if (to !== file) return real(from, to);
    refused++;
    throw Object.assign(new Error('no space left'), { code: 'ENOSPC' });
  }) as typeof fs.renameSync;
  try {
    assert.throws(() => store.updateThread('a', { title: 'full' }), /no space/);
    await wait(1000);
    assert.ok(refused >= 2);
  } finally {
    fs.renameSync = real;
  }
  await wait(5200);
  const a = onDisk().threads.find((t) => t.id === 'a')!;
  assert.equal(a.title, 'full');
  assert.equal(a.costUsd, 7);
  fs.rmSync(data, { recursive: true, force: true });
});
