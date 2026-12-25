// Two AIs in one folder (electron/clash.ts), on real files.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { beforeEach, test } from 'node:test';
import type { Item } from '../shared/types';
import * as clash from '../electron/clash';
import { look } from '../electron/livefiles';

const root = path.join(process.env.KRYPT_TEST_TMP ?? '.', 'clash');
const at = (f: string): string => path.join(root, f);
const wait = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));
const said: string[] = [];
const told: Array<[string, string]> = [];
const recorded: Array<[string, string[]]> = [];
const folders: Record<string, string | null> = {};
let on = true;
let n = 0;

type Tool = Extract<Item, { kind: 'tool' }>;
/** A whole call, as the threads report it. */
const call = async (tid: string, it: Partial<Tool>, acp = false, during?: () => void | Promise<void>): Promise<void> => {
  const t = { kind: 'tool', id: `c${n++}`, name: 'x', input: {}, ...it } as Tool;
  clash.onTool(tid, { ...t, status: 'running' }, undefined, acp);
  await during?.();
  clash.onTool(tid, { ...t, status: 'done' }, 'running', acp);
  await wait(15);
};
const write = (tid: string, file: string, content: string, acp = false): Promise<void> => {
  const was = fs.existsSync(at(file)) ? fs.readFileSync(at(file), 'utf8') : null;
  return call(tid, acp ? { toolKind: 'edit', diffs: [{ path: at(file), oldText: was, newText: content }] } : { name: 'Write', input: { file_path: at(file), content } }, acp, () => fs.writeFileSync(at(file), content));
};
const reads = (tid: string, file: string): Promise<void> => call(tid, { name: 'Read', input: { file_path: at(file) } });

beforeEach(async () => {
  for (const t of ['a', 'b', 'c']) clash.running(t, false);
  fs.rmSync(root, { recursive: true, force: true });
  fs.mkdirSync(root, { recursive: true });
  said.length = told.length = recorded.length = 0;
  on = true;
  Object.assign(folders, { a: root, b: root, c: path.join(root, '..', 'clash-other'), kip: null });
  clash.init({
    on: () => on,
    folder: (t) => folders[t] ?? null,
    title: (t) => `Thread ${t}`,
    notice: (t, level, text) => void said.push(`${t} ${level}: ${text}`),
    held: (t, text) => void said.push(`${t} held: ${text}`),
    tell: (t, text) => void told.push([t, text]),
    look,
    record: (t, files) => void recorded.push([t, files.map((f) => path.basename(f))]),
  });
  clash.running('a', true);
  clash.running('b', true);
  await wait(3);
});

test('an edit of a file another AI just changed is held once, then goes through', async () => {
  await write('a', 'x.ts', 'one\ntwo\n');
  const why = clash.before('b', [at('x.ts')]);
  assert.match(why ?? '', /x\.ts: the thread "Thread a" changed it/);
  assert.match(why ?? '', /not the user/);
  assert.equal(clash.before('b', [at('x.ts')]), null, 'the second try');
  assert.equal(clash.before('a', [at('x.ts')])?.includes('is changing it right now'), true, 'b is in it now');
  assert.equal(said.filter((s) => s.includes('held')).length, 2);
});

test('no hold for one that read the new version, for its own file, for another folder, or when it is off', async () => {
  await write('a', 'x.ts', 'one\n');
  assert.equal(clash.before('a', [at('x.ts')]), null, 'its own');
  clash.dropped('a', [at('x.ts')]);
  await wait(3);
  await reads('b', 'x.ts');
  assert.equal(clash.before('b', ['x.ts']), null, 'read since, named from the folder');
  await write('a', 'y.ts', 'one\n');
  clash.running('c', true);
  assert.equal(clash.before('c', ['y.ts']), null, 'the same name in its own copy');
  on = false;
  assert.equal(clash.before('b', [at('y.ts')]), null, 'off');
});

test('a read that began before the change does not count', async () => {
  await call('b', { name: 'Read', input: { file_path: at('x.ts') } }, false, async () => {
    await wait(5);
    await write('a', 'x.ts', 'one\n');
  });
  assert.match(clash.before('b', [at('x.ts')]) ?? '', /changed it/);
});

test('work that was over before this turn began is no clash, and two that keep at it are not held for ever', async () => {
  await write('a', 'x.ts', 'one\n');
  clash.running('a', false);
  clash.running('b', false);
  clash.running('b', true);
  assert.equal(clash.before('b', [at('x.ts')]), null);
  clash.running('a', true);
  let holds = 0;
  for (let i = 0; i < 8; i++) {
    await wait(3);
    await write('a', 'y.ts', `${i}\n`);
    await wait(3);
    if (clash.before('b', [at('y.ts')])) holds++;
  }
  assert.equal(holds, 3);
});

test('a call that failed leaves no claim', async () => {
  assert.equal(clash.before('a', [at('x.ts')]), null);
  clash.onTool('a', { kind: 'tool', id: 'f', name: 'Edit', input: { file_path: at('x.ts') }, status: 'error' }, 'running', false);
  assert.equal(clash.before('b', [at('x.ts')]), null);
});

test('an agent that did not ask hears after its turn what it wrote over, and both threads say so', async () => {
  await write('a', 'x.ts', 'alpha\nbeta\n');
  await wait(3);
  await write('b', 'x.ts', 'mine\n', true);
  assert.equal(said.length, 2);
  assert.match(said[0], /^b warn: x\.ts: the thread "Thread a" changed this too\. Most of what it wrote there is gone/);
  assert.match(said[1], /^a warn: x\.ts: the thread "Thread b" changed this too\. Most of what this thread wrote there is gone/);
  assert.equal(told.length, 0, 'not in the middle of its turn');
  clash.flush('b');
  assert.equal(told[0][0], 'b');
  assert.match(told[0][1], /x\.ts: changed before by the thread "Thread a"/);
  clash.flush('b');
  assert.equal(told.length, 1);
});

test('both changes still there: a quiet line once, and nothing for the agent', async () => {
  await write('a', 'x.ts', 'alpha\nbeta\n');
  await wait(3);
  await write('b', 'x.ts', 'alpha\nbeta\ngamma\n', true);
  await write('b', 'x.ts', 'alpha\nbeta\ngamma\ndelta\n', true);
  clash.flush('b');
  assert.equal(said.length, 2);
  assert.ok(said.every((s) => s.includes(' info: ') && s.includes('still there')));
  assert.equal(told.length, 0);
});

test('an agent whose small edit fits the file as it is now is not held', async () => {
  await write('a', 'x.ts', 'alpha\nbeta\ngamma\ndelta\n');
  await wait(3);
  assert.equal(await clash.beforeDiffs('b', [at('x.ts')], [{ path: at('x.ts'), oldText: 'gamma' }]), null);
  await write('a', 'y.ts', 'alpha\nbeta\ngamma\ndelta\n');
  await wait(3);
  assert.match((await clash.beforeDiffs('b', [at('y.ts')], [{ path: at('y.ts'), oldText: 'old gamma' }])) ?? '', /y\.ts/);
});

test('what a command changed counts too, for the journal and for the AI that ran it', async () => {
  await write('a', 'x.ts', 'alpha\nbeta\n');
  await wait(60);
  clash.command('b', 'cmd');
  await wait(60);
  fs.writeFileSync(at('x.ts'), 'formatted away\n');
  fs.writeFileSync(at('new.ts'), 'made\n');
  await wait(60);
  const why = await clash.commandDone('cmd', true);
  if (process.platform === 'linux' && !why) return; // No git in this folder, and Linux asks git.
  assert.match(why ?? '', /x\.ts: changed before by the thread "Thread a"/);
  assert.deepEqual(recorded.map(([t, f]) => [t, f.sort()]), [['b', ['new.ts', 'x.ts']]]);
  assert.match(said.find((s) => s.startsWith('a ')) ?? '', /changed while a command of the thread "Thread b" ran/);
  assert.match(clash.before('a', [at('new.ts')]) ?? '', /new\.ts: the thread "Thread b"/);
});

test('an edit made while the command ran is not put on the command, and two commands at once say nothing', async () => {
  clash.command('b', 'one');
  await wait(60);
  await write('a', 'x.ts', 'alpha\n');
  await wait(60);
  assert.equal(await clash.commandDone('one', true), null);
  assert.equal(recorded.length, 0);
  clash.command('a', 'two');
  clash.command('b', 'three');
  await wait(60);
  fs.writeFileSync(at('z.ts'), 'whose\n');
  await wait(60);
  await clash.commandDone('two', true);
  await clash.commandDone('three', true);
  assert.equal(recorded.length, 0);
});

test('lost: more than half of the lines somebody put in are gone', () => {
  assert.equal(clash.lost(['a\nb\nc'], 'a\r\n  b\r\nx'), false);
  assert.equal(clash.lost(['a\nb\nc'], 'a\nx\ny'), true);
  assert.equal(clash.lost(['a'], null), true);
  assert.equal(clash.lost([], 'x'), false);
});
