// Files and git as each system does them: safe JSON writes (rename over, .bak, a broken file set aside) and the
// git snapshots a turn's checkpoint is made of, in a folder whose name has a space.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { readJson, writeJson } from '../electron/safefile';
import * as git from '../electron/git';

const tmp = (): string => fs.mkdtempSync(path.join(os.tmpdir(), 'krypt files '));

test('writeJson keeps the last copy and readJson falls back to it', () => {
  const dir = tmp();
  const file = path.join(dir, 'index.json');
  assert.deepEqual(readJson(file, { none: true }), { none: true });
  writeJson(file, { v: 1 });
  writeJson(file, { v: 2 });
  assert.deepEqual(readJson(file, null), { v: 2 });
  assert.deepEqual(JSON.parse(fs.readFileSync(`${file}.bak`, 'utf8')), { v: 1 });
  // A broken file is never read as empty: the .bak is used and the broken one kept aside.
  fs.writeFileSync(file, '{"v": 3, oops');
  const logs: string[] = [];
  assert.deepEqual(readJson(file, null, (m) => logs.push(m)), { v: 1 });
  assert.ok(fs.readdirSync(dir).some((f) => f.startsWith('index.json.corrupt-')), fs.readdirSync(dir).join(', '));
  assert.ok(!fs.readdirSync(dir).some((f) => f.endsWith('.tmp')));
  fs.rmSync(dir, { recursive: true, force: true });
});

const run = (cwd: string, ...args: string[]): string =>
  execFileSync('git', ['-c', 'user.name=test', '-c', 'user.email=test@example.invalid', '-c', 'commit.gpgsign=false', ...args], { cwd, encoding: 'utf8' });

test('a snapshot takes the whole tree and leaves the real index alone', async () => {
  const dir = tmp();
  run(dir, 'init', '-q');
  fs.writeFileSync(path.join(dir, 'a.txt'), 'one\n');
  run(dir, 'add', '-A');
  run(dir, 'commit', '-qm', 'first');
  const before = await git.snapshot(dir);
  assert.match(before ?? '', /^[0-9a-f]{40,64}$/);

  fs.writeFileSync(path.join(dir, 'a.txt'), 'two\n');
  fs.mkdirSync(path.join(dir, 'sub dir'));
  fs.writeFileSync(path.join(dir, 'sub dir', 'new file.txt'), 'new\n');
  const after = await git.snapshot(dir);
  assert.ok(after && after !== before);
  // Nothing was staged by it.
  assert.equal(run(dir, 'diff', '--cached', '--name-only').trim(), '');
  const names = run(dir, 'diff-tree', '-r', '--name-only', before!, after!).trim().split('\n').sort();
  assert.deepEqual(names, ['a.txt', 'sub dir/new file.txt']);

  const st = await git.status(dir);
  assert.equal(st.isRepo, true);
  assert.deepEqual(st.files.map((f) => f.path.replace(/\\/g, '/').replace(/"/g, '')).sort(), ['a.txt', 'sub dir/new file.txt']);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('a folder outside git is said so, not an error', async () => {
  const dir = tmp();
  const st = await git.status(dir);
  assert.equal(st.isRepo, false);
  assert.equal(await git.snapshot(dir), null);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('a repository with no commit says so, and stops once there is one', async () => {
  const dir = tmp();
  run(dir, 'init', '-q');
  run(dir, 'symbolic-ref', 'HEAD', 'refs/heads/main');
  const st = await git.status(dir);
  assert.deepEqual([st.isRepo, st.unborn, st.branch], [true, true, 'main']);
  // Already on main: a pull request can't come from here, commit or not.
  assert.match((await git.needsBranch(dir)) ?? '', /^You are on main\./);
  run(dir, 'commit', '-qm', 'first', '--allow-empty');
  assert.equal((await git.status(dir)).unborn, undefined);
  fs.rmSync(dir, { recursive: true, force: true });
});

test("a pull request needs a branch of its own, unless it comes from a fork's main", async () => {
  const dir = tmp();
  run(dir, 'init', '-q');
  run(dir, 'symbolic-ref', 'HEAD', 'refs/heads/main');
  run(dir, 'commit', '-qm', 'first', '--allow-empty');
  assert.ok(await git.needsBranch(dir));
  // The host's own main branch goes by its name, whatever it is.
  run(dir, 'update-ref', 'refs/remotes/origin/develop', 'HEAD');
  run(dir, 'symbolic-ref', 'refs/remotes/origin/HEAD', 'refs/remotes/origin/develop');
  assert.equal(await git.needsBranch(dir), null);
  run(dir, 'checkout', '-qb', 'develop');
  assert.match((await git.needsBranch(dir)) ?? '', /^You are on develop\./);
  run(dir, 'remote', 'add', 'upstream', 'https://example.invalid/a/b.git');
  assert.equal(await git.needsBranch(dir), null);
  run(dir, 'remote', 'remove', 'upstream');
  run(dir, 'checkout', '-qb', 'work');
  assert.equal(await git.needsBranch(dir), null);
  run(dir, 'checkout', '-q', '--detach');
  assert.equal(await git.needsBranch(dir), null);
  fs.rmSync(dir, { recursive: true, force: true });
});
