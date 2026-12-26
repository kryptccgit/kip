// Kip's jobs with the real queue, on a stand-in store (electron/kipwork.ts).
import { tidyLines } from '../shared/plain';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { beforeEach, test } from 'node:test';
import type { Item, KipJob, ThreadMeta } from '../shared/types';

// A data folder of its own, named before the modules read it.
const data = path.join(process.env.KRYPT_TEST_TMP ?? '.', 'kipwork');
process.env.KRYPT_TEST_DATA = data;
const crew = await import('../electron/crew');
const kip = await import('../electron/kip');
const kipwork = await import('../electron/kipwork');
const queue = await import('../electron/queue');

const threads = new Map<string, ThreadMeta>();
const items = new Map<string, Item[]>();
const running = new Set<string>();
const busy = new Set<string>();
const cancelled: string[] = [];
const interrupted: string[] = [];
const sent: Array<{ tid: string; text: string; context?: string }> = [];
let cap: string | null = null;
let prefs: { defaultMode?: string; kipMaxMode?: string } = {};
let n = 0;
const thread = (id: string, o: Partial<ThreadMeta> = {}): void => {
  threads.set(id, { id, title: id, projectId: 'p', provider: 'a', model: 'm', mode: 'default', createdAt: 0, updatedAt: 0, ...o } as ThreadMeta);
  items.set(id, []);
};
const say = (tid: string, text: string, machine = false): void => void items.get(tid)!.push({ kind: 'user', id: `i${n++}`, text, at: Date.now(), ...(machine ? { machine } : {}) });
const answer = (tid: string, text: string, ok = true, error?: string): void => {
  if (text) items.get(tid)!.push({ kind: 'text', id: `i${n++}`, text });
  items.get(tid)!.push({ kind: 'result', id: `i${n++}`, ok, costUsd: 0, durationMs: 0, turns: 1, error } as Item);
};
/** What Kip was sent, and what waits in his queue. */
const heard = (): string[] => items.get('kip')!.flatMap((i) => (i.kind === 'user' ? [i.text] : []));
const settled = (): Promise<void> => new Promise((r) => setTimeout(r, 5));
const start = (...tids: string[]): KipJob => {
  const j = kipwork.openJob('Ship it', undefined);
  for (const tid of tids) kipwork.addTask(j, { tid, title: tid, agent: 'A', status: 'working' });
  return j;
};

beforeEach(() => {
  for (const c of [threads, items, running, busy]) c.clear();
  cancelled.length = interrupted.length = sent.length = 0;
  cap = null;
  prefs = {};
  (globalThis as { __fake?: unknown }).__fake = {
    './store': {
      id: () => `id${String(++n).padStart(8, '0')}`,
      settings: () => ({ defaultMode: 'default', defaultProvider: 'a', routing: {}, ...prefs }),
      settingsFor: () => ({}),
      provider: (id: string) => ({ id, name: id, kind: 'acp', enabled: true }),
      providers: () => [{ id: 'a', name: 'a', kind: 'acp', enabled: true }],
      projects: () => [{ id: 'p', name: 'proj', path: 'C:/proj' }],
      project: () => ({ id: 'p', name: 'proj', path: 'C:/proj' }),
      thread: (t: string) => threads.get(t),
      threads: () => [...threads.values()],
      items: (t: string) => items.get(t) ?? [],
      updateThread: (t: string, p: Partial<ThreadMeta>) => Object.assign(threads.get(t)!, p),
    },
    './automations': { fence: (s: string) => `<<<${s}>>>` },
    './overview': { agentName: (t: ThreadMeta) => `${t.provider} ${t.model}` },
    './runner': {
      cancelWait: (t: string) => void cancelled.push(t),
      send: async (tid: string, text: string, _a: unknown, o: { context?: string }) => void sent.push({ tid, text, context: o.context }),
    },
  };
  fs.rmSync(data, { recursive: true, force: true });
  thread('kip', { projectId: 'kip' });
  queue.init({
    send: async (tid, text, _a, machine) => (running.add(tid), say(tid, text, machine)),
    steer: async () => undefined,
    isRunning: (t) => running.has(t),
    unsettle: async () => undefined,
    capped: () => cap,
  });
  kipwork.init({ capped: () => cap, kipThread: () => threads.get('kip')!, changed: () => undefined, busy: (t) => busy.has(t), log: () => undefined });
});

test('a task that ends while the next one starts is kept, and the job tells once', async () => {
  thread('a');
  thread('b');
  const j = start('a');
  answer('a', 'A is done.');
  kipwork.onTurn('a', 'done');
  assert.equal(j.status, 'working', 'more may still start');
  kipwork.addTask(j, { tid: 'b', title: 'b', agent: 'A', status: 'working' });
  kipwork.started(j, true);
  answer('b', '', false, 'Nothing answers at 127.0.0.1');
  kipwork.onTurn('b', 'failed');
  kipwork.onTurn('b', 'failed');
  await settled();
  assert.equal(j.status, 'done');
  assert.equal(heard().length, 1);
  assert.match(heard()[0], /^Your job \S+ "Ship it" is finished: 1 of 2 tasks done\./);
  assert.match(heard()[0], /A is done\./);
  assert.match(heard()[0], /failed: Nothing answers at 127\.0\.0\.1/);
});

test('three jobs whose tasks never start leave none open, and wake nobody', async () => {
  for (let i = 0; i < 3; i++) {
    const j = start();
    kipwork.addTask(j, { tid: '', title: 'x', agent: 'A', status: 'failed', why: 'out', at: 1 });
    kipwork.started(j, false);
  }
  // One whose thread opened and never got its first message.
  thread('a');
  const j = start('a');
  kipwork.onTurn('a', 'failed', 'Nothing answers');
  kipwork.started(j, false);
  await settled();
  assert.equal(kipwork.openJobs().length, 0);
  assert.equal(heard().length, 0);
});

test('a refused start and one that went well make one message', async () => {
  thread('a');
  const j = start('a');
  kipwork.addTask(j, { tid: '', title: 'x', agent: 'B', status: 'failed', answer: '(it did not start)', why: 'B is out', at: 1 });
  kipwork.started(j, true);
  answer('a', 'Fine.');
  kipwork.onTurn('a', 'done');
  await settled();
  assert.equal(heard().length, 1);
  assert.match(heard()[0], /Task 2 on B \(failed: B is out\)/);
});

test('a limit: Kip hears of the wait once, then the real answer', async () => {
  thread('a', { wait: { until: Date.now() + 3 * 3600_000, why: 'usage limit', n: 1 } });
  const j = start('a');
  kipwork.started(j, true);
  answer('a', 'I will look first.', false, 'limit');
  kipwork.onTurn('a', 'waiting', 'usage limit');
  await settled();
  assert.equal(j.tasks[0].status, 'working');
  assert.equal(heard().length, 1);
  assert.match(heard()[0], /goes on, but task 1 .*Do not do its task yourself/s);
  running.delete('kip');
  threads.get('a')!.wait = undefined;
  say('a', 'The usage limit that stopped you has reset.', true);
  answer('a', 'Login fixed.');
  kipwork.onTurn('a', 'done');
  await settled();
  assert.equal(heard().length, 2);
  assert.match(heard()[1], /1 of 1 tasks done[\s\S]*Login fixed\./);
});

test('nothing settles while more of the work comes by itself', async () => {
  thread('a');
  const j = start('a');
  kipwork.started(j, true);
  answer('a', 'Handed the tests to a teammate.');
  busy.add('a');
  kipwork.onTurn('a', 'done');
  assert.equal(j.status, 'working');
  busy.clear();
  threads.get('a')!.queue = [{ id: 'q', text: 'more', at: 0 }];
  kipwork.onTurn('a', 'done');
  assert.equal(j.status, 'working', 'a message still waits for its turn');
  threads.get('a')!.queue = undefined;
  say('a', 'Your teammate "x" finished');
  answer('a', 'All green.');
  kipwork.onTurn('a', 'done');
  await settled();
  assert.match(heard()[0], /All green\./);
});

test('past the ceiling the answers wait in Kip\'s queue', async () => {
  thread('a');
  const j = start('a');
  kipwork.started(j, true);
  answer('a', 'Paid for and done.');
  cap = 'The daily ceiling is reached.';
  kipwork.onTurn('a', 'done');
  await settled();
  assert.equal(heard().length, 0);
  const kip = threads.get('kip')!;
  assert.equal(kip.queuePaused, true);
  assert.match(kip.queue![0].text, /Paid for and done\./);
  // The person writes: still past the ceiling, so it stays where it is.
  queue.release('kip');
  assert.equal(kip.queuePaused, true);
  cap = null;
  queue.release('kip');
  assert.equal(kip.queuePaused, false);
});

test('Kip sends a finished task on and hears only what is new', async () => {
  thread('a');
  thread('b');
  const j = start('a', 'b');
  kipwork.started(j, true);
  answer('a', 'Old news.');
  kipwork.onTurn('a', 'done');
  answer('b', 'Should I continue?');
  kipwork.onTurn('b', 'done');
  await settled();
  running.delete('kip');
  await settled();
  for (let i = 0; i < 3; i++) {
    assert.equal(kipwork.reopen('b'), 'back');
    say('b', 'Yes.');
    answer('b', `Done now ${i}.`);
    kipwork.onTurn('b', 'done');
    await settled();
    running.delete('kip');
  }
  assert.equal(heard().length, 4);
  assert.match(heard()[1], /Done now 0\./);
  assert.doesNotMatch(heard()[1], /Old news/);
  assert.equal(kipwork.reopen('b'), 'full');
  kipwork.noteForKip();
  assert.equal(kipwork.reopen('b'), 'back', 'the person had a word');
  assert.equal(kipwork.reopen('nobody'), 'none');
});

test('stopping a job calls off the waits of its unfinished tasks; a deleted thread is a failed task', async () => {
  thread('a');
  thread('b');
  const j = start('a', 'b');
  kipwork.started(j, true);
  answer('a', 'ok');
  kipwork.onTurn('a', 'done');
  kipwork.stopJob(j.id);
  assert.deepEqual(cancelled, ['b']);
  kipwork.onTurn('b', 'done');
  await settled();
  assert.equal(heard().length, 0);
  thread('c');
  const k = start('c');
  kipwork.started(k, true);
  kipwork.forget('c');
  await settled();
  assert.match(heard()[0], /failed: the thread was deleted/);
});

test('jobs in a row are counted from Kip\'s own messages', () => {
  say('kip', 'Do it');
  say('kip', 'Your job a "x" is finished: 1 of 1', true);
  say('kip', 'Your job b "y" goes on, but task 1', true);
  say('kip', 'Your job b "y" is finished: 1 of 1', true);
  assert.equal(kipwork.inARow('kip'), 2);
  say('kip', 'A thread reported to you (done).', true);
  assert.equal(kipwork.inARow('kip'), 2, 'a report is not a word from the person');
  say('kip', 'Thanks, go on');
  assert.equal(kipwork.inARow('kip'), 0);
});

test('a paused queue does not hold a job open: nothing goes by itself behind it', async () => {
  thread('a', { wait: { until: Date.now() + 1000, why: 'usage limit', n: 1 } });
  const j = start('a');
  kipwork.started(j, true);
  // The person's own words wait there, so what Kip sent is not let in either.
  threads.get('a')!.queue = [{ id: 'q', text: 'and the docs', at: 0 }];
  queue.hold('a', 'Also the tests.', { held: true });
  assert.equal(threads.get('a')!.queuePaused, true);
  threads.get('a')!.wait = undefined;
  say('a', 'Go on now.');
  queue.release('a');
  answer('a', 'Did it.');
  kipwork.onTurn('a', 'done');
  await settled();
  assert.equal(j.status, 'done');
  assert.match(heard()[0], /Did it\./);
});

test('Kip\'s message kept during a wait goes in after the person\'s, and its answer ends the task', async () => {
  thread('a');
  const j = start('a');
  kipwork.started(j, true);
  queue.hold('a', 'Also the tests.', { held: true });
  running.add('a');
  say('a', 'Go on now.');
  queue.release('a');
  answer('a', 'Did it.');
  kipwork.onTurn('a', 'done');
  assert.equal(j.status, 'working', 'his message is on its way');
  running.delete('a');
  queue.onIdle('a');
  await new Promise((r) => setTimeout(r, 300));
  assert.equal(items.get('a')!.filter((i) => i.kind === 'user').length, 2);
  answer('a', 'Tests too.');
  kipwork.onTurn('a', 'done');
  await settled();
  assert.match(heard()[0], /Tests too\./);
});

test('a message kept during a wait does not go past the spending ceiling', async () => {
  thread('a');
  queue.hold('a', 'Also the tests.', { held: true });
  threads.get('a')!.queuePaused = undefined;
  say('a', 'The usage limit that stopped you has reset.', true);
  answer('a', 'Did it.');
  cap = 'The daily ceiling is reached.';
  queue.onIdle('a');
  await new Promise((r) => setTimeout(r, 300));
  assert.equal(running.has('a'), false);
  assert.equal(threads.get('a')!.queuePaused, true);
  assert.equal(threads.get('a')!.queue!.length, 1);
});

test('a job that ends at start waits in Kip\'s queue until the person writes to him', async () => {
  thread('a');
  const j = start('a');
  kipwork.started(j, true);
  answer('a', 'Handed it out.');
  kipwork.onTurn('a', 'failed', kipwork.CLOSED);
  await settled();
  assert.equal(j.status, 'done');
  assert.equal(heard().length, 0, 'he is not woken');
  assert.match(threads.get('kip')!.queue![0].text, /failed: the app closed while its teammates worked/);
  say('kip', 'What came of it?');
  answer('kip', 'Let me look.');
  queue.release('kip');
  await new Promise((r) => setTimeout(r, 300));
  assert.match(heard()[1], /^Your job /);
});

/** Kip's own tools, on the same stand-ins. */
const kipTool = async (name: string, args: Record<string, unknown>): Promise<string> => {
  const interrupt = async (t: string): Promise<void> => {
    interrupted.push(t);
    running.delete(t);
  };
  const isRunning = (t: string): boolean => running.has(t);
  crew.init({ newThread: async () => threads.get('a')!, tell: async () => undefined, interrupt, isRunning, setMode: async () => undefined, log: () => undefined });
  kip.init({
    interrupt,
    isRunning,
    send: async (tid: string, text: string) => void sent.push({ tid, text }),
    newThread: async () => (thread('started0'), threads.get('started0')!),
    capped: () => cap,
    rows: () => [],
    archive: async (t: string) => (Object.assign(threads.get(t)!, { settledAt: 1 }), 'Archived. Its worktree goes in a few seconds; the branch stays.'),
    unarchive: async (t: string) => (Object.assign(threads.get(t)!, { settledAt: undefined }), 'Back.'),
    pin: (t: string, on: boolean) => void Object.assign(threads.get(t)!, { pinned: on }),
  } as never);
  const list: Array<{ name: string; cb: (a: unknown) => Promise<{ content: Array<{ text: string }> }> }> = [];
  kip.server({ tool: (n: string, _d: string, _s: unknown, cb: never) => list.push({ name: n, cb }), createSdkMcpServer: () => ({}) } as never, 'kip');
  const out = (await list.find((t) => t.name === name)!.cb(args)).content[0].text;
  crew.shutdown();
  return out;
};

test('Kip renames, pins, archives and brings back threads, many in one call', async () => {
  thread('aaaa0000');
  thread('bbbb0000', { settledAt: 5 });
  const said = await kipTool('organize_threads', { threads: [{ thread: 'aaaa00', title: '  Fix the\n login ', pinned: true, archived: true }, { thread: 'bbbb0000', archived: false }, { thread: 'nope0000', title: 'x' }] });
  assert.deepEqual([threads.get('aaaa0000')!.title, threads.get('aaaa0000')!.pinned, !!threads.get('aaaa0000')!.settledAt, !!threads.get('bbbb0000')!.settledAt], ['Fix the login', true, true, false]);
  assert.match(said, /renamed to "Fix the login", pinned, archived \(Its worktree goes in a few seconds; the branch stays\)\./);
  assert.match(said, /"bbbb0000": back in the list\.\n- nope0000: no such thread\./);
  assert.match(await kipTool('organize_threads', { threads: [{ thread: 'aaaa0000', title: 'Fix the login', archived: true }] }), /already so/);
});

test('Kip archives nothing that works or waits, and never touches his own thread or a side chat', async () => {
  thread('runs0000');
  running.add('runs0000');
  thread('waits000', { wait: { until: Date.now() + 1000, why: 'usage limit', n: 1 } });
  thread('queue000', { queue: [{ id: 'q', text: 'next' }] as never });
  thread('side0000', { side: { of: 'runs0000' } as never });
  thread('watch000', { pr: { watch: true } as never });
  const ids = ['runs0000', 'waits000', 'queue000', 'watch000', 'side0000', 'kip'];
  const said = await kipTool('organize_threads', { threads: ids.map((thread) => ({ thread, title: 'New', archived: true })) });
  for (const id of ids) assert.equal(threads.get(id)!.settledAt, undefined, id);
  assert.equal(said.match(/not archived, it still has work going or waiting/g)?.length, 4);
  assert.equal(said.match(/no such thread/g)?.length, 2);
  // The name still changed where only the archiving was refused, and the answer says so.
  assert.match(said, /"runs0000": renamed to "New", not archived/);
  assert.equal(threads.get('kip')!.title, 'kip');
});

test('a thread Kip starts takes the name he gives it, before its first message', async () => {
  await kipTool('start_thread', { project: 'proj', prompt: 'Say what the README says.', title: 'Read the README' });
  assert.equal(threads.get('started0')!.title, 'Read the README');
  assert.equal(sent.length, 1);
});

test('Kip stops a thread that waits for a limit', async () => {
  thread('waiting0', { wait: { until: Date.now() + 1000, why: 'usage limit', n: 1 } });
  thread('idle0000');
  assert.match(await kipTool('stop_thread', { thread: 'waiting0' }), /^Stopped waiting: /);
  assert.deepEqual(interrupted, ['waiting0']);
  assert.match(await kipTool('stop_thread', { thread: 'idle0000' }), /was not working/);
});

test('stopping a job stops the team of a lead that only waits for it', async () => {
  thread('leader00');
  thread('mate0000', { crew: { lead: 'leader00', task: 't', status: 'working', at: 1 } });
  running.add('mate0000');
  const j = start('leader00');
  kipwork.started(j, true);
  assert.match(await kipTool('stop_job', { job: j.id }), /^Stopped job/);
  assert.equal(threads.get('mate0000')!.crew!.status, 'stopped');
  assert.deepEqual(interrupted, ['mate0000']);
});

test('a job task goes out as the task alone, with the note beside it', async () => {
  await kipTool('start_job', { title: 'Look', tasks: [{ project: 'proj', prompt: 'What does the README say about ports?' }] });
  assert.equal(sent.length, 1);
  assert.equal(sent[0].text, 'What does the README say about ports?');
  assert.match(sent[0].context!, /nobody reads this thread until you finish/);
});

test('tasks that would share a git project get a copy each, unless told, or a copy would miss something', async () => {
  const t = (o: Record<string, unknown> = {}) => ({ project: 'proj', prompt: 'x', ...o }) as Parameters<typeof kip.apart>[0][number];
  const copies = async (list: ReturnType<typeof t>[], no: string | null = null) => {
    const r = await kip.apart(list, async () => no);
    return [r.tasks.map((x) => x.worktree), r.shared];
  };
  assert.deepEqual(await copies([t(), t()]), [[true, true], []]);
  assert.deepEqual(await copies([t()]), [[undefined], []], 'one task works where the person looks');
  assert.deepEqual(await copies([t(), t({ worktree: false }), t()]), [[true, false, true], []], 'what Kip said stays');
  assert.deepEqual(await copies([t(), t({ mode: 'plan' })]), [[undefined, undefined], []], 'one that only plans changes nothing');
  assert.deepEqual(await copies([t(), t()], 'proj has changes'), [[undefined, undefined], ['proj has changes']]);
  assert.deepEqual(await copies([t({ project: 'nowhere' }), t({ project: 'nowhere' })]), [[undefined, undefined], []]);
});

test('what Kip writes to a waiting thread is checked against the ceiling when it goes', async () => {
  thread('waiting0', { wait: { until: Date.now() + 1000, why: 'usage limit', n: 1 } });
  assert.match(await kipTool('message_thread', { thread: 'waiting0', message: 'Also the tests.' }), /your message goes in then/);
  const q = threads.get('waiting0')!.queue![0] as { app?: true; held?: boolean };
  assert.deepEqual([q.app, q.held], [true, true]);
});

test('the mode Kip starts a thread in: the default, a stricter limit, or Full access once the person gave it', () => {
  const m = (p: typeof prefs, asked?: 'plan' | 'auto' | 'bypassPermissions'): string => ((prefs = p), kip.kipMode(asked));
  assert.equal(m({}), 'default');
  assert.equal(m({}, 'bypassPermissions'), 'default');
  // Their own default, Full access included.
  assert.equal(m({ defaultMode: 'bypassPermissions' }), 'bypassPermissions');
  assert.equal(m({ defaultMode: 'bypassPermissions', kipMaxMode: 'auto' }), 'auto');
  // Given to Kip's threads alone (Kip, Permissions).
  assert.equal(m({ kipMaxMode: 'bypassPermissions' }), 'bypassPermissions');
  assert.equal(m({ kipMaxMode: 'bypassPermissions' }, 'plan'), 'plan');
  // Any other limit only ever holds back: one left from a freer default does not loosen anything.
  assert.equal(m({ kipMaxMode: 'auto' }), 'default');
  threads.get('kip')!.mode = 'bypassPermissions';
  assert.equal(m({}), 'bypassPermissions');
});

test('Kip leaves a workflow that waits at a step, and a thread that asks something, where they are', async () => {
  thread('flow0000');
  thread('asks0000');
  const was = (globalThis as { __fake?: Record<string, object> }).__fake;
  (globalThis as { __fake?: Record<string, object> }).__fake = { ...was, './automations': { ...was?.['./automations'], inRun: (t: string) => t === 'flow0000' }, './overview': { ...was?.['./overview'], asksOf: (t: { id: string }) => (t.id === 'asks0000' ? [{}] : []) } };
  await kipTool('organize_threads', { threads: ['flow0000', 'asks0000'].map((thread) => ({ thread, archived: true })) });
  (globalThis as { __fake?: Record<string, object> }).__fake = was;
  assert.deepEqual(['flow0000', 'asks0000'].map((id) => threads.get(id)!.settledAt), [undefined, undefined]);
});

test('the card for it names the threads', () => {
  const list = [{ id: 'aaaa0000-1', title: 'Fix the login' }];
  assert.deepEqual(tidyLines({ threads: [{ thread: 'aaaa0000', archived: true }, { thread: 'aaaa0000', title: 'Login', pinned: true }, { thread: 'zzzz', archived: false }, null] }, list), ['Archive "Fix the login"', 'Pin, Rename "Fix the login" to "Login"', 'Bring back "zzzz"']);
});
