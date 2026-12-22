// What git would lose without a word: files it ignores in a worktree about to go, keys in a .env a turn's new .gitignore
// hides, a person's edits after a cut-off turn. And programs a repository's own settings name.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import * as git from '../electron/git';

const tmp = (): string => fs.mkdtempSync(path.join(os.tmpdir(), 'krypt gitsafe '));
const run = (cwd: string, ...args: string[]): string =>
  execFileSync('git', ['-c', 'user.name=test', '-c', 'user.email=test@example.invalid', '-c', 'commit.gpgsign=false', ...args], { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
const put = (dir: string, rel: string, text: string): void => {
  fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
  fs.writeFileSync(path.join(dir, rel), text);
};
const read = (dir: string, rel: string): string => fs.readFileSync(path.join(dir, rel), 'utf8');
const gone = (dir: string): void => fs.rmSync(dir, { recursive: true, force: true });
const bin = async (abs: string): Promise<void> => fs.rmSync(abs, { recursive: true, force: true });

test('a worktree is kept for ignored files the project does not have, and only for those', async () => {
  const root = tmp();
  const repo = path.join(root, 'repo');
  const wt = path.join(root, 'wt');
  put(repo, '.gitignore', '.env\nnode_modules/\ndist/\ndata/\nconf/\n*.log\n');
  run(repo, 'init', '-q');
  run(repo, 'add', '-A');
  run(repo, 'commit', '-qm', 'first');
  put(repo, '.env', 'KEY=1\n');
  put(repo, 'conf/a.json', '{}');
  run(repo, 'worktree', 'add', '-q', '-b', 'krypt/one', wt, 'HEAD');
  put(wt, '.env', 'KEY=1\n');
  put(wt, 'conf/a.json', '{}');
  put(wt, 'node_modules/x/index.js', '1');
  put(wt, 'npm.log', 'x');
  assert.equal(await git.isClean(wt), true);
  assert.deepEqual(await git.ignoredLeft(wt, repo), { keep: [], bin: [] });

  put(wt, '.env', 'KEY=2\n');
  put(wt, 'data/dev.sqlite', 'rows');
  put(wt, 'dist/app.js', '1');
  const left = await git.ignoredLeft(wt, repo);
  assert.deepEqual(left.keep.sort(), ['.env', 'data/dev.sqlite']);
  assert.deepEqual(left.bin, ['dist']);
  assert.equal(await git.binBuilt(wt, left.bin, bin), true);
  assert.equal(fs.existsSync(path.join(wt, 'dist')), false);
  assert.equal(await git.binBuilt(wt, ['data'], () => Promise.reject(new Error('no bin'))), false);
  assert.ok((await git.ignoredLeft(root, repo)).keep.length, 'a folder git can not read is kept');
  gone(root);
});

test('an "always allow" saved in a worktree does not keep its folder, anything else in that file does', async () => {
  const root = tmp();
  const repo = path.join(root, 'repo');
  const wt = path.join(root, 'wt');
  const file = '.claude/settings.local.json';
  put(repo, '.gitignore', '**/.claude/settings.local.json\n');
  run(repo, 'init', '-q');
  run(repo, 'add', '-A');
  run(repo, 'commit', '-qm', 'first');
  run(repo, 'worktree', 'add', '-q', '-b', 'krypt/one', wt, 'HEAD');
  const keep = async (v: unknown): Promise<string[]> => {
    put(wt, file, typeof v === 'string' ? v : JSON.stringify(v));
    return (await git.ignoredLeft(wt, repo)).keep;
  };
  const allow = { allow: ['Bash(npm test:*)'], additionalDirectories: ['C:/x'] };
  assert.deepEqual(await keep({ permissions: allow }), []);
  assert.deepEqual(await keep({ permissions: { ...allow, deny: ['Read(.env)'] } }), [file]);
  assert.deepEqual(await keep({ permissions: allow, env: { A: 'b' } }), [file]);
  assert.deepEqual(await keep('{ not json'), [file]);
  // Copied from the project, then added to by an answer.
  put(repo, file, JSON.stringify({ env: { A: 'b' }, permissions: { allow: [] } }));
  assert.deepEqual(await keep({ permissions: allow, env: { A: 'b' } }), []);
  gone(root);
});

test('a worktree comes back on the branch it ended on, or on its first one when that is taken', async () => {
  const root = tmp();
  const repo = path.join(root, 'repo');
  const wt = path.join(root, 'wt');
  fs.mkdirSync(repo);
  run(repo, 'init', '-q');
  run(repo, 'commit', '-qm', 'first', '--allow-empty');
  run(repo, 'worktree', 'add', '-q', '-b', 'krypt/one', wt, 'HEAD');
  run(wt, 'checkout', '-qb', 'feature/login');
  assert.equal(await git.branchOf(wt), 'feature/login');
  assert.equal((await git.removeWorktree(repo, wt)).ok, true);
  assert.equal((await git.restoreWorktree(repo, wt, 'feature/login', 'krypt/one')).branch, 'feature/login');
  assert.equal((await git.removeWorktree(repo, wt)).ok, true);
  run(repo, 'checkout', '-q', 'feature/login');
  const r = await git.restoreWorktree(repo, wt, 'feature/login', 'krypt/one');
  assert.deepEqual([r.ok, r.branch], [true, 'krypt/one']);
  assert.match(r.message, /feature\/login is gone or open/);
  run(wt, 'checkout', '-q', '--detach');
  assert.equal(await git.branchOf(wt), '');
  gone(root);
});

test('a file a turn made git ignore is not deleted, and never put back over', async () => {
  const dir = tmp();
  run(dir, 'init', '-q');
  put(dir, '.env', 'KEY=old\n');
  put(dir, 'gone.txt', 'x\n');
  const before = (await git.snapshot(dir))!;
  put(dir, '.gitignore', '.env\n');
  fs.rmSync(path.join(dir, 'gone.txt'));
  const after = (await git.snapshot(dir))!;
  const seen = await git.scope(dir, 'turn', { snap: { before, after } });
  assert.deepEqual(seen.files.map((f) => `${f.status} ${f.path}`).sort(), ['A .gitignore', 'D gone.txt']);
  put(dir, '.env', 'KEY=new\n');
  assert.equal((await git.discard(dir, '.env', { from: before, trash: bin })).ok, false);
  const r = await git.restoreTurns(dir, before, [[before, after]], [], bin);
  assert.equal(read(dir, '.env'), 'KEY=new\n');
  assert.equal(read(dir, 'gone.txt').trim(), 'x');
  assert.ok(r.left.includes('.env'));
  gone(dir);
});

test('a file a turn took out of .gitignore does not go to the bin on a rewind', async () => {
  const dir = tmp();
  run(dir, 'init', '-q');
  put(dir, '.gitignore', '.env\n');
  put(dir, '.env', 'KEY=1\n');
  const before = (await git.snapshot(dir))!;
  put(dir, '.gitignore', '\n');
  put(dir, 'new.txt', 'x\n');
  const after = (await git.snapshot(dir))!;
  const r = await git.restoreTurns(dir, before, [[before, after]], [], bin);
  assert.deepEqual([r.done.sort(), r.left], [['.gitignore', 'new.txt'], ['.env']]);
  assert.equal(read(dir, '.env'), 'KEY=1\n');
  gone(dir);
});

test('a refusal git prints on its other stream is said in its words', async () => {
  const dir = tmp();
  run(dir, 'init', '-q');
  put(dir, 'a.txt', 'one\n');
  run(dir, 'config', 'user.name', 'test');
  run(dir, 'config', 'user.email', 'test@example.invalid');
  run(dir, 'config', 'commit.gpgsign', 'false');
  assert.equal((await git.commit(dir, 'first')).ok, true);
  const r = await git.commit(dir, 'again');
  assert.equal(r.ok, false);
  assert.doesNotMatch(r.message, /Command failed/);
  assert.ok(r.message.length > 10);
  gone(dir);
});

test('a turn nobody saw end takes back only the files its tools named', async () => {
  const dir = tmp();
  run(dir, 'init', '-q');
  put(dir, 'agent.txt', 'one\n');
  put(dir, 'mine.txt', 'one\n');
  const before = (await git.snapshot(dir))!;
  put(dir, 'agent.txt', 'two\n');
  put(dir, 'mine.txt', 'two\n');
  const r = await git.restoreTurns(dir, before, [[before, undefined, [path.join(dir, 'agent.txt')]]], [], bin);
  assert.deepEqual(r, { done: ['agent.txt'], left: ['mine.txt'] });
  assert.equal(read(dir, 'mine.txt').trim(), 'two');
  // The same with a copy taken at the next start, which holds what was edited while the app was closed.
  put(dir, 'agent.txt', 'two\n');
  const later = (await git.snapshot(dir))!;
  put(dir, 'since.txt', 'new\n');
  assert.deepEqual(await git.restoreTurns(dir, before, [[before, later, [path.join(dir, 'agent.txt')]]], [], bin), { done: ['agent.txt'], left: ['mine.txt'] });
  assert.equal(read(dir, 'mine.txt').trim(), 'two');
  gone(dir);
});

test('a rewind knows its files when the project is opened through a link', async () => {
  const root = tmp();
  const real = path.join(root, 'real');
  const dir = path.join(root, 'link');
  fs.mkdirSync(real);
  // A junction on Windows, which needs no rights; a plain link elsewhere.
  fs.symlinkSync(real, dir, 'junction');
  run(dir, 'init', '-q');
  for (const f of ['agent.txt', 'sub/gone.txt', 'other.txt', 'mine.txt']) put(dir, f, 'one\n');
  const before = (await git.snapshot(dir))!;
  for (const f of ['agent.txt', 'other.txt', 'mine.txt']) put(dir, f, 'two\n');
  fs.rmSync(path.join(dir, 'sub'), { recursive: true });
  const named = ['agent.txt', 'sub/gone.txt', 'other.txt'].map((f) => path.join(dir, f));
  const r = await git.restoreTurns(dir, before, [[before, undefined, named]], [path.join(dir, 'other.txt')], bin);
  assert.deepEqual([r.done.sort(), r.left.sort()], [['agent.txt', 'sub/gone.txt'], ['mine.txt', 'other.txt']]);
  assert.equal(read(dir, 'other.txt').trim(), 'two');
  // The link itself first: it is never followed when the folder goes.
  fs.unlinkSync(dir);
  gone(root);
});

test('looking at a repository runs nothing its own settings name', async () => {
  const dir = tmp();
  run(dir, 'init', '-q');
  put(dir, 'a.txt', 'one\n');
  run(dir, 'add', '-A');
  run(dir, 'commit', '-qm', 'first');
  put(dir, 'a.txt', 'two\n');
  run(dir, 'config', 'core.fsmonitor', 'echo x >ran-monitor; false');
  run(dir, 'config', 'diff.external', 'echo x >ran-diff; true');
  put(dir, '.git/hooks/post-index-change', '#!/bin/sh\necho x >ran-hook\n');
  fs.chmodSync(path.join(dir, '.git/hooks/post-index-change'), 0o755);
  assert.equal((await git.status(dir)).files.length, 1);
  assert.match(await git.diff(dir, 'a.txt', 'M'), /\+two/);
  await git.snapshot(dir);
  assert.deepEqual(fs.readdirSync(dir).filter((f) => f.startsWith('ran-')), []);
  gone(dir);
});

test('a commit without a name and email says both lines that fix it', async () => {
  const dir = tmp();
  run(dir, 'init', '-q');
  put(dir, 'a.txt', 'one\n');
  // Not guessed from the computer's name, and none of the person's own settings.
  run(dir, 'config', 'user.useConfigOnly', 'true');
  const names = ['GIT_CONFIG_GLOBAL', 'GIT_CONFIG_NOSYSTEM', 'GIT_AUTHOR_NAME', 'GIT_AUTHOR_EMAIL', 'GIT_COMMITTER_NAME', 'GIT_COMMITTER_EMAIL', 'EMAIL'];
  const had = names.map((n) => process.env[n]);
  for (const n of names) delete process.env[n];
  process.env.GIT_CONFIG_GLOBAL = path.join(dir, 'none');
  process.env.GIT_CONFIG_NOSYSTEM = '1';
  try {
    const r = await git.commit(dir, 'first');
    assert.equal(r.ok, false);
    assert.match(r.message, /user\.name[\s\S]*user\.email/);
  } finally {
    names.forEach((n, i) => (had[i] === undefined ? delete process.env[n] : (process.env[n] = had[i])));
  }
  gone(dir);
});
