import { execFile } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { GitFile, GitState, ScopeState } from '../shared/types';
import { testEnv } from './testenv';

// Git for the Changes panel: what the agent touched, as a diff, and the
// actions that ship it (commit, push, pull request), plus worktrees so a
// thread can work on its own branch in its own folder.

const DIFF_CAP = 400_000;

/** What to do about a computer without git. */
export const NO_GIT =
  process.platform === 'darwin'
    ? 'Git is not installed. Open Terminal, run xcode-select --install, then try again.'
    : process.platform === 'win32'
      ? 'Git is not installed. Get it at git-scm.com, then close Kip fully and open it again.'
      : 'Git is not installed. Install it with your package manager, then try again.';

let haveGit = false;
let noGitAt = 0;
let probing: Promise<boolean> | null = null;
/**
 * Is git there to run? Asked only on a Mac: /usr/bin/git is there on every one, and without Apple's developer tools
 * each call opens their install dialog. Elsewhere a missing git just fails to start. A yes is kept, a no asked again after 30 s.
 */
export async function usable(): Promise<boolean> {
  if (process.platform !== 'darwin' || haveGit) return true;
  if (Date.now() - noGitAt < 30_000) return false;
  probing ??= new Promise<boolean>((resolve) => {
    const at = (process.env.PATH ?? '').split(':').filter(Boolean).map((d) => path.join(d, 'git')).find((f) => fs.existsSync(f));
    if (at !== '/usr/bin/git') return resolve(!!at);
    execFile('/usr/bin/xcode-select', ['-p'], { timeout: 10_000 }, (e) => resolve(!e));
  }).then((ok) => {
    probing = null;
    haveGit = ok;
    noGitAt = ok ? 0 : Date.now();
    return ok;
  });
  return probing;
}

/**
 * fsmonitor off: a repository's own .git/config may name a program there, and a project that arrives as a zip brings
 * that file along. (Clean filters stay: Git LFS and git-crypt need them.)
 * showSignature off: with it, reading the log runs the program the repository names as gpg.
 * quotepath off: a name with an accent or in another script comes back as itself, not as "caf\303\251.txt".
 */
const FIXED = ['-c', 'core.quotepath=false', '-c', 'core.fsmonitor=false', '-c', 'log.showSignature=false'];
/** Never a diff through a program the repository names. */
const plainDiff = (args: string[]): string[] => {
  const at = args[0] === LIT ? 1 : 0;
  return args[at] === 'diff' ? [...args.slice(0, at + 1), '--no-ext-diff', '--no-textconv', ...args.slice(at + 1)] : args;
};

export async function git(cwd: string, args: string[], o: { env?: Record<string, string | undefined>; timeout?: number; input?: string } = {}): Promise<{ out: string; code: number; err: string }> {
  if (!(await usable())) return { out: '', code: 127, err: NO_GIT };
  return new Promise((resolve) => {
    // Optional locks off: looking (status, diff) writes nothing, so no hook of the repository's runs on it either.
    const env = { ...(o.env ?? process.env), GIT_OPTIONAL_LOCKS: '0' };
    const p = execFile('git', [...FIXED, ...plainDiff(args)], { cwd, windowsHide: true, maxBuffer: 64 * 1024 * 1024, env, timeout: o.timeout }, (error, stdout, stderr) => {
      const why = (error as { code?: unknown } | null)?.code;
      // A folder that is gone gives the same ENOENT as a missing git.
      if (why === 'ENOENT') return resolve({ out: '', code: 127, err: fs.existsSync(cwd) ? NO_GIT : 'The folder is gone.' });
      // Node's own words only when git did not end by itself (its answer was too long). For a plain refusal they are just
      // the command line, and would hide what git printed on the other stream ("nothing to commit").
      resolve({ out: stdout?.toString() ?? '', code: error ? (typeof why === 'number' ? why : 1) : 0, err: stderr?.toString() || (typeof why === 'string' ? error!.message : '') });
    });
    if (o.input === undefined) return;
    p.stdin?.on('error', () => undefined);
    p.stdin?.end(o.input);
  });
}

export async function status(cwd: string): Promise<GitState> {
  // In English: two of git's sentences are read below, and it says them in the computer's language.
  const r = await git(cwd, ['status', '--porcelain=v1', '-b', '-uall'], { env: { ...process.env, LANGUAGE: 'en' } });
  if (r.code !== 0) {
    const notRepo = /not a git repository/i.test(r.err);
    return { isRepo: false, branch: '', files: [], error: notRepo ? undefined : r.err.trim() || 'Git stopped without saying why.' };
  }
  const lines = r.out.split('\n').filter(Boolean);
  const unborn = !!lines[0]?.startsWith('## No commits yet on ');
  let branch = '';
  const files: GitFile[] = [];
  for (const line of lines) {
    if (line.startsWith('## ')) {
      branch = line.slice(3).split('...')[0].replace(/^No commits yet on /, '');
      continue;
    }
    const st = line.slice(0, 2);
    let p = line.slice(3);
    if (p.includes(' -> ')) p = p.split(' -> ')[1];
    files.push({ path: p.replace(/^"|"$/g, ''), status: st.trim() || st });
  }
  return { isRepo: true, branch, files, ...(unborn ? { unborn } : {}) };
}

export async function diff(at: string, file: string, fileStatus: string): Promise<string> {
  // The names git lists are relative to the repository's top, which is not always the folder a thread works in.
  const cwd = await topOf(at);
  let r;
  if (fileStatus === '??') {
    r = await git(cwd, ['diff', '--no-index', '--', process.platform === 'win32' ? 'NUL' : '/dev/null', file]);
  } else {
    r = await git(cwd, ['diff', 'HEAD', '--', file]);
    if (!r.out && r.code !== 0) r = await git(cwd, ['diff', '--cached', '--', file]);
  }
  const out = r.out || r.err;
  return out.length > DIFF_CAP ? `${out.slice(0, DIFF_CAP)}\n… diff cut off` : out;
}

export type GitResult = { ok: boolean; message: string; url?: string };
const fail = (r: { err: string; out: string }): GitResult => ({ ok: false, message: (r.err || r.out).trim().split('\n').slice(-6).join('\n') || 'git failed.' });

export async function branches(cwd: string): Promise<{ current: string; list: string[] }> {
  const r = await git(cwd, ['branch', '--format=%(refname:short)']);
  const cur = await git(cwd, ['rev-parse', '--abbrev-ref', 'HEAD']);
  return { current: cur.out.trim(), list: r.out.split('\n').map((x) => x.trim()).filter(Boolean) };
}

export async function checkout(cwd: string, branch: string, create: boolean): Promise<GitResult> {
  const r = await git(cwd, create ? ['checkout', '-b', branch] : ['checkout', branch]);
  return r.code === 0 ? { ok: true, message: `On ${branch}.` } : fail(r);
}

/** The repository's top folder: the paths git lists are relative to it, not to the folder a thread works in. */
async function topOf(cwd: string): Promise<string> {
  return (await git(cwd, ['rev-parse', '--show-toplevel'])).out.trim() || cwd;
}

/** A listed file's full path, or null when the name leads out of the repository. */
function within(top: string, file: string): string | null {
  if (!file || file.includes('\0')) return null;
  const abs = path.resolve(top, file);
  const rel = path.relative(top, abs);
  return rel && !rel.startsWith('..') && !path.isAbsolute(rel) ? abs : null;
}

/** Picked files as git arguments: names taken as they are (a name starting with ":" is not pathspec magic). Null when one leads outside or the list is too long for one command. */
async function picked(cwd: string, files: string[]): Promise<{ top: string; files: string[] } | null> {
  const top = await topOf(cwd);
  if (files.some((f) => !within(top, f)) || files.join(' ').length > 24_000) return null;
  return { top, files };
}
const LIT = '--literal-pathspecs';

/** What the commit would hold: everything, staged and not (or only the picked files), for the message writer. */
export async function pendingDiff(cwd: string, max = 40_000, files?: string[]): Promise<string> {
  const p = files?.length ? await picked(cwd, files) : null;
  const at = p ? p.top : cwd;
  const only = p ? ['--', ...p.files] : [];
  const stat = await git(at, [LIT, 'status', '--porcelain=v1', '-uall', ...only]);
  const d = await git(at, [LIT, 'diff', 'HEAD', ...only]);
  const text = `${stat.out}\n${d.out}`;
  return text.length > max ? `${text.slice(0, max)}\n… cut off` : text;
}

/** Commit everything, or with `files` only those: what is staged for other files stays out of the commit and stays staged. */
export async function commit(cwd: string, message: string, files?: string[]): Promise<GitResult> {
  let r;
  if (files) {
    if (!files.length) return { ok: false, message: 'Pick at least one file to commit.' };
    const p = await picked(cwd, files);
    if (!p) return { ok: false, message: 'Those files can not go in one commit from here: pick fewer, or commit everything.' };
    const add = await git(p.top, [LIT, 'add', '-A', '--', ...p.files]);
    if (add.code !== 0) return fail(add);
    r = await git(p.top, [LIT, 'commit', '-m', message, '--only', '--', ...p.files]);
  } else {
    const add = await git(cwd, ['add', '-A']);
    if (add.code !== 0) return fail(add);
    r = await git(cwd, ['commit', '-m', message]);
  }
  if (r.code !== 0) {
    // Asked of git itself: its own message comes in the system's language, and its tail leaves out half the answer.
    if ((await git(cwd, ['var', 'GIT_AUTHOR_IDENT'])).code !== 0)
      return { ok: false, message: 'Git needs your name and email before it can commit. Open the terminal here and run these two lines, then commit again:\ngit config --global user.name "Your Name"\ngit config --global user.email "you@example.com"' };
    return fail(r);
  }
  const sha = await git(cwd, ['rev-parse', '--short', 'HEAD']);
  return { ok: true, message: `Committed ${sha.out.trim()}${files ? ` (${files.length} ${files.length === 1 ? 'file' : 'files'})` : ''}.` };
}

/**
 * Of these names (from the repository's top), the ones on disk that git ignores by now. A turn that adds a .gitignore
 * makes them look deleted between its two snapshots, though nobody touched them. Tracked files are never in it.
 */
async function ignoredNow(top: string, files: string[]): Promise<Set<string>> {
  const there = files.filter((f) => fs.existsSync(path.join(top, f)));
  if (!there.length) return new Set();
  return new Set((await git(top, ['check-ignore', '--stdin', '-z'], { input: `${there.join('\0')}\0` })).out.split('\0').filter(Boolean));
}

/**
 * Put one file back: to the last commit, or with `from` to that tree (the
 * start of the last turn). A file the tree does not hold is new since then,
 * so it goes to the recycle bin through `trash`, never straight to nothing.
 * A tracked file's discarded edits are gone for good: the window asks first.
 */
export async function discard(cwd: string, file: string, o: { from?: string; trash: (abs: string) => Promise<void> }): Promise<GitResult> {
  const top = await topOf(cwd);
  const abs = within(top, file);
  if (!abs) return { ok: false, message: 'That file is outside this repository.' };
  let isDir = false;
  try { isDir = fs.statSync(abs).isDirectory(); } catch { /* deleted in the working folder: it can still come back */ }
  if (isDir) return { ok: false, message: 'That is a folder, not a file.' };
  const ref = o.from ?? 'HEAD';
  const held = (await git(top, ['cat-file', '-e', `${ref}:${file}`])).code === 0;
  if (held) {
    if (o.from && (await ignoredNow(top, [file])).size) return { ok: false, message: `${file} is ignored by git now, so it was left alone.` };
    // To the last commit: the index too, so nothing of the edit stays staged. To a turn's start: the working file only.
    const r = await git(top, [LIT, 'restore', `--source=${ref}`, ...(o.from ? ['--worktree'] : ['--staged', '--worktree']), '--', file]);
    return r.code === 0 ? { ok: true, message: `Put ${file} back to ${o.from ? 'the start of the last turn' : 'the last commit'}.` } : fail(r);
  }
  // New since then. Staged as new: out of the index first (quietly: an untracked file is not in it).
  if (!o.from) await git(top, [LIT, 'rm', '--cached', '--quiet', '--ignore-unmatch', '--', file]);
  if (!fs.existsSync(abs)) return { ok: true, message: `${file} is already gone.` };
  try {
    await o.trash(abs);
  } catch (e) {
    return { ok: false, message: `Could not move ${file} to the recycle bin: ${(e as Error).message}` };
  }
  return { ok: true, message: `Moved ${file} to the recycle bin.` };
}

/** A path with links and short names (RUNNER~1) resolved as far as it exists: the file itself may be gone. */
function realOf(p: string): string {
  let rest = '';
  for (let cur = p; ; cur = path.dirname(cur)) {
    try {
      return path.join(fs.realpathSync.native(cur), rest);
    } catch {
      if (path.dirname(cur) === cur) return p;
      rest = path.join(path.basename(cur), rest);
    }
  }
}

/**
 * Put back what a run of turns changed, to how it was in `tree`. `turns`: each turn's start and end tree (no end: as it
 * is now; `only`: nobody knows how it ended, so just these full paths count as the turn's). `keep`: full paths to leave
 * alone (another thread edited them). New files go to the bin. The files put back, and the ones left.
 */
export async function restoreTurns(cwd: string, tree: string, turns: Array<[string, string | undefined, string[]?]>, keep: string[], trash: (abs: string) => Promise<void>): Promise<{ done: string[]; left: string[] }> {
  if ((await git(cwd, ['cat-file', '-e', tree])).code !== 0) throw new Error('Git has cleaned up the copy from that time, so the files cannot go back to it.');
  const now = await snapshot(cwd);
  if (!now) throw new Error('Could not read the folder.');
  const names = async (a: string, b: string): Promise<string[]> => {
    const r = await git(cwd, ['diff', '--name-only', '-z', '--no-renames', a, b]);
    if (r.code !== 0) throw new Error('Git has cleaned up a copy from that time, so the files cannot go back to it.');
    return r.out.split('\0').filter(Boolean);
  };
  const top = await topOf(cwd);
  // Git gives the real path of its top folder, a tool or a thread may name a file through a link or a short name: real
  // paths on both sides. A file that is itself a link counts under its own name and as what it points at.
  const root = realOf(path.resolve(top));
  const norm = (p: string): string => (process.platform === 'win32' ? path.resolve(p).toLowerCase() : path.resolve(p));
  const named = (list: string[]): Set<string> =>
    new Set(list.map((p) => path.resolve(p)).flatMap((p) => [p, realOf(p), path.join(realOf(path.dirname(p)), path.basename(p))]).map(norm));
  const touched = new Set<string>();
  const unsure = new Set<string>();
  for (const [a, b, only] of turns) {
    const mine = only && named(only);
    for (const f of await names(a, b ?? now)) (!mine || mine.has(norm(path.join(root, f))) ? touched : unsure).add(f);
  }
  // Only what differs from then today: a file a later turn already put back is left alone.
  const differs = (await names(tree, now)).filter((f) => touched.has(f) || unsure.has(f));
  const others = named(keep);
  const ignored = await ignoredNow(top, differs);
  const done: string[] = [];
  const left: string[] = [];
  // The .gitignore files first, then asked again: a turn that took .env out of one made it look new, and it would go to the bin.
  const isRules = (f: string): boolean => path.posix.basename(f) === '.gitignore';
  const rules = differs.filter(isRules);
  let asked = !rules.length;
  for (const f of [...rules, ...differs.filter((x) => !isRules(x))]) {
    if (!asked && !isRules(f)) {
      asked = true;
      for (const x of await ignoredNow(top, differs)) ignored.add(x);
    }
    if (!touched.has(f) || ignored.has(f) || others.has(norm(path.join(root, f)))) left.push(f);
    else if ((await discard(cwd, f, { from: tree, trash })).ok) done.push(f);
    else left.push(f);
  }
  return { done, left };
}

/** Start a repository in a folder that is not inside one. Nothing is added or committed. */
export async function init(cwd: string): Promise<GitResult> {
  if ((await git(cwd, ['rev-parse', '--is-inside-work-tree'])).code === 0) return { ok: false, message: 'This folder is already inside a git repository.' };
  const r = await git(cwd, ['init']);
  return r.code === 0 ? { ok: true, message: 'Started a git repository here. Nothing is committed yet.' } : fail(r);
}

export async function push(cwd: string): Promise<GitResult> {
  const remotes = await git(cwd, ['remote']);
  if (!remotes.out.trim()) return { ok: false, message: 'This repository has no remote to push to. Add one with git remote add origin <url>.' };
  const r = await git(cwd, ['push', '-u', 'origin', 'HEAD']);
  return r.code === 0 ? { ok: true, message: 'Pushed.' } : fail(r);
}

/**
 * Why no pull request can come from here: the folder is on the repository's own main branch. Null when one can.
 * A fork (a remote named upstream) may send one from its main, so it is let through.
 */
export async function needsBranch(cwd: string): Promise<string | null> {
  const on = (await git(cwd, ['symbolic-ref', '--quiet', '--short', 'HEAD'])).out.trim();
  if (!on) return null;
  const main = (await git(cwd, ['symbolic-ref', '--quiet', '--short', 'refs/remotes/origin/HEAD'])).out.trim().replace(/^origin\//, '');
  if (main ? on !== main : on !== 'main' && on !== 'master') return null;
  if ((await git(cwd, ['remote'])).out.split('\n').some((r) => r.trim() === 'upstream')) return null;
  return `You are on ${on}. A pull request needs its own branch: make one in the branch menu at the top of Changes, then press this again. To put the work straight on ${on}, use Commit and then Push.`;
}

/** The first line of the last commit's message. */
export async function lastSubject(cwd: string): Promise<string> {
  return (await git(cwd, ['log', '-1', '--format=%s'])).out.trim();
}

/** The web page for a new pull request from this branch: GitHub, GitLab or Bitbucket, from the origin address. */
export async function pullRequestUrl(cwd: string, text?: { title: string; body: string }): Promise<GitResult> {
  const origin = (await git(cwd, ['remote', 'get-url', 'origin'])).out.trim();
  const branch = (await git(cwd, ['rev-parse', '--abbrev-ref', 'HEAD'])).out.trim();
  if (!origin) return { ok: false, message: 'No origin remote.' };
  const at = originParts(origin);
  if (!at) return { ok: false, message: `Can't tell where ${origin} is hosted.` };
  const { repo } = at;
  // An SSH port is not the web's; an http(s) origin's port and scheme are, since the same server answers both.
  const web = /^(https?):\/\/(?:[^@/]+@)?[^:/]+(:\d+)\//.exec(origin);
  const host = at.host + (web?.[2] ?? '');
  const site = `${web?.[1] ?? 'https'}://${host}`;
  const b = encodeURIComponent(branch);
  const t = text ? encodeURIComponent(text.title) : '';
  const d = text ? encodeURIComponent(text.body) : '';
  const url = host.includes('gitlab')
    ? `${site}/${repo}/-/merge_requests/new?merge_request[source_branch]=${b}${text ? `&merge_request[title]=${t}&merge_request[description]=${d}` : ''}`
    : host.includes('bitbucket')
      ? `${site}/${repo}/pull-requests/new?source=${b}`
      : `${site}/${repo}/compare/${b}?expand=1${text ? `&title=${t}&body=${d}` : ''}`;
  return { ok: true, message: text ? 'Opening the pull request page, filled in.' : 'Opening the pull request page.', url };
}

/** A new branch checked out in its own folder, from the project's current HEAD. */
export async function addWorktree(repo: string, dest: string, branch: string): Promise<GitResult> {
  const r = await git(repo, ['worktree', 'add', '-b', branch, dest, 'HEAD']);
  return r.code === 0 ? { ok: true, message: `Working on ${branch}.` } : fail(r);
}

/** Remove a worktree folder when it holds nothing unsaved. With a branch (deleting the thread), that branch goes too if it holds nothing of its own. */
export async function removeWorktree(repo: string, dest: string, branch?: string): Promise<GitResult> {
  const r = await git(repo, ['worktree', 'remove', dest]);
  if (r.code !== 0) return fail(r);
  // The branch goes too, unless it holds commits nothing else has (-d refuses those).
  if (branch) await git(repo, ['branch', '-d', branch]);
  return { ok: true, message: 'Removed the worktree.' };
}

/**
 * Put a settled thread's worktree back from its branch. `first`: the branch it was made on, for when the one it ended
 * on is gone (merged and deleted) or checked out in another folder. Says which branch it is on now.
 */
export async function restoreWorktree(repo: string, dest: string, branch: string, first?: string): Promise<GitResult & { branch?: string }> {
  const add = async (b: string): Promise<GitResult> => {
    const has = await git(repo, ['rev-parse', '--verify', '--quiet', `refs/heads/${b}`]);
    if (has.code !== 0) return { ok: false, message: `Its branch ${b} is gone, so its folder can't come back.` };
    const r = await git(repo, ['worktree', 'add', dest, b]);
    return r.code === 0 ? { ok: true, message: `Brought back ${b} in its own folder.` } : fail(r);
  };
  await git(repo, ['worktree', 'prune']);
  const r = await add(branch);
  if (r.ok) return { ...r, branch };
  if (!first || first === branch) return r;
  const back = await add(first);
  return back.ok ? { ok: true, message: `Brought its folder back on ${first}, the branch it started on. ${branch} is gone or open in another folder, so work done there is not in it.`, branch: first } : r;
}

/** The branch checked out in a folder. '' when it is on none (a detached HEAD, a rebase half done) or git can't say. */
export async function branchOf(cwd: string): Promise<string> {
  return (await git(cwd, ['symbolic-ref', '--quiet', '--short', 'HEAD'])).out.trim();
}

// ── What git ignores in a worktree about to go ────────────────────────────

/** Folders a program makes again by itself. */
const REMADE = new Set(['node_modules', 'bower_components', '.venv', 'venv', '__pycache__', '.pytest_cache', '.mypy_cache', '.ruff_cache', '.next', '.nuxt', '.svelte-kit', '.turbo', '.cache', '.parcel-cache', '.vite', '.gradle', 'target', 'coverage']);
const REMADE_FILE = /^(\.DS_Store|Thumbs\.db|.*\.(log|tsbuildinfo|pyc))$/i;
/** Build output: made again too, but an agent may have been asked for exactly that. It goes to the recycle bin. */
const BUILT = new Set(['dist', 'build', 'out']);
const SAME_MAX = 64 * 1024 * 1024;
/** Where Claude Code keeps an "always allow" for the folder it works in; it has git ignore the file itself. */
const ALLOWED_FILE = /(^|\/)\.claude\/settings\.local\.json$/;
/** What that file holds besides those answers, which go with the folder they were given for. Null: it can't be read. */
function besideAllowed(text: string): string | null {
  try {
    const j = JSON.parse(text) as Record<string, unknown>;
    if (!j || typeof j !== 'object' || Array.isArray(j)) return null;
    const { permissions, ...rest } = j;
    const { allow: _a, additionalDirectories: _d, ...others } = (permissions ?? {}) as Record<string, unknown>;
    return JSON.stringify(Object.keys(others).length ? { ...rest, permissions: others } : rest);
  } catch {
    return null;
  }
}

/**
 * What `git worktree remove` would delete without a word: files git ignores that are neither made again by a program
 * nor the same as the project's own copy (`repo`). `keep`: names to keep the folder for. `bin`: build output.
 * What can't be read counts as something to keep.
 */
export async function ignoredLeft(cwd: string, repo: string): Promise<{ keep: string[]; bin: string[] }> {
  const r = await git(cwd, ['status', '--porcelain=v1', '--ignored', '--untracked-files=normal', '-z']);
  if (r.code !== 0) return { keep: ['files git could not list'], bin: [] };
  // The copy list is read from the project's folder, which can be a subfolder of its repository.
  const from = [...new Set([repo, await topOf(repo)])];
  const keep: string[] = [];
  const bin: string[] = [];
  const look = async (rel: string): Promise<void> => {
    const base = path.posix.basename(rel);
    if (REMADE.has(base) || REMADE_FILE.test(base)) return;
    const abs = path.join(cwd, rel);
    const st = await fs.promises.lstat(abs);
    // Only the link goes, never what it points at.
    if (st.isSymbolicLink()) return;
    if (st.isDirectory()) {
      for (const n of await fs.promises.readdir(abs)) {
        await look(`${rel}/${n}`);
        // One name says it: a folder of thousands is not read to its end.
        if (keep.length > 20) return;
      }
      return;
    }
    if (ALLOWED_FILE.test(rel) && st.size < 1024 * 1024) {
      const left = besideAllowed(await fs.promises.readFile(abs, 'utf8'));
      if (left === '{}') return;
      if (left !== null) for (const root of from) if (besideAllowed(await fs.promises.readFile(path.join(root, rel), 'utf8').catch(() => '')) === left) return;
    }
    for (const root of from) {
      const own = await fs.promises.stat(path.join(root, rel)).catch(() => null);
      if (!own?.isFile() || own.size !== st.size || st.size > SAME_MAX) continue;
      if ((await fs.promises.readFile(abs)).equals(await fs.promises.readFile(path.join(root, rel)))) return;
    }
    keep.push(rel);
  };
  for (const e of r.out.split('\0')) {
    if (!e.startsWith('!! ')) continue;
    const rel = e.slice(3).replace(/\/+$/, '');
    const parts = rel.split('/');
    if (parts.some((p) => REMADE.has(p))) continue;
    if (parts.some((p) => BUILT.has(p))) bin.push(rel);
    else
      try {
        await look(rel);
      } catch {
        keep.push(rel);
      }
  }
  return { keep, bin };
}

/** Send a worktree's build output to the recycle bin. False when a piece would not go: then the folder stays. */
export async function binBuilt(cwd: string, bin: string[], trash: (abs: string) => Promise<void>): Promise<boolean> {
  try {
    for (const rel of bin) if (fs.existsSync(path.join(cwd, rel))) await trash(path.join(cwd, rel));
    return true;
  } catch {
    return false;
  }
}

/** A few of these file names, for a sentence. */
export const someOf = (names: string[]): string => (names.length > 3 ? `${names.slice(0, 3).join(', ')} and more` : names.join(', '));

export async function isClean(cwd: string): Promise<boolean> {
  const st = await status(cwd);
  return st.isRepo && st.files.length === 0;
}

// ── Snapshots and diff scopes ─────────────────────────────────────────────

/**
 * The whole working tree (untracked files too, ignored ones not) as a git
 * tree object, without touching the real index or any ref: a copy of the
 * index takes the changes, so only changed files get hashed. Unreferenced,
 * so git's own garbage collection clears old ones.
 */
export async function snapshot(cwd: string): Promise<string | null> {
  const idx = (await git(cwd, ['rev-parse', '--git-path', 'index'])).out.trim();
  if (!idx) return null;
  const real = path.resolve(cwd, idx);
  const tmp = path.join(os.tmpdir(), `krypt-index-${crypto.randomUUID().slice(0, 8)}`);
  try {
    if (fs.existsSync(real)) fs.copyFileSync(real, tmp);
    const env = { ...process.env, GIT_INDEX_FILE: tmp };
    // No hooks: this index is a copy nobody else sees (a repository's post-index-change would run on it).
    const add = await git(cwd, ['-c', 'core.hooksPath=/dev/null', 'add', '-A', '--', '.'], { env, timeout: 20_000 });
    if (add.code !== 0) return null;
    const tree = await git(cwd, ['-c', 'core.hooksPath=/dev/null', 'write-tree'], { env, timeout: 20_000 });
    return tree.code === 0 ? tree.out.trim() || null : null;
  } finally {
    try { fs.rmSync(tmp, { force: true }); } catch { /* gone */ }
  }
}

function nameStatus(out: string): GitFile[] {
  return out
    .split('\n')
    .filter(Boolean)
    .map((l) => {
      const [st, ...rest] = l.split('\t');
      return { status: st.trim().slice(0, 1), path: rest[rest.length - 1] ?? '' };
    })
    .filter((f) => f.path);
}

const cut = (out: string): string => (out.length > DIFF_CAP ? `${out.slice(0, DIFF_CAP)}\n… diff cut off` : out);

/** The branch a thread's work goes back into: its worktree's base, else origin's default, else main or master. */
export async function baseRef(cwd: string, hint?: string): Promise<string | null> {
  const tries = [hint, (await git(cwd, ['symbolic-ref', '--quiet', '--short', 'refs/remotes/origin/HEAD'])).out.trim(), 'main', 'master', 'origin/main', 'origin/master'];
  for (const t of tries) {
    if (!t) continue;
    if ((await git(cwd, ['rev-parse', '--verify', '--quiet', `${t}^{commit}`])).code === 0) return t;
  }
  return null;
}

/** What changed, by scope: the last turn (snapshots), uncommitted work, or the whole branch against its base. */
export async function scope(cwd: string, which: 'turn' | 'branch', o: { snap?: { before: string; after?: string }; base?: string }): Promise<ScopeState & { from?: string; to?: string }> {
  if (which === 'turn') {
    if (!o.snap?.before) return { files: [], against: 'the start of the last turn', note: 'No turn has run here since this was added. Send a message and the next turn shows up here.' };
    const to = o.snap.after ?? (await snapshot(cwd));
    if (!to) return { files: [], against: 'the start of the last turn', note: 'Could not read the folder.' };
    const r = await git(cwd, ['diff', '--name-status', '--no-renames', o.snap.before, to]);
    const all = nameStatus(r.out);
    const ignored = await ignoredNow(await topOf(cwd), all.filter((f) => f.status === 'D').map((f) => f.path));
    return { files: all.filter((f) => !ignored.has(f.path)), against: 'the start of the last turn', from: o.snap.before, to, note: o.snap.after ? undefined : 'The turn is still going: this is so far.' };
  }
  const base = await baseRef(cwd, o.base);
  if (!base) return { files: [], against: 'its base branch', note: 'No main or master branch to compare with.' };
  const head = (await git(cwd, ['rev-parse', '--abbrev-ref', 'HEAD'])).out.trim();
  if (head === base || `origin/${head}` === base) return { files: [], against: base, note: `This is ${base} itself. Uncommitted shows what changed here.` };
  const mb = (await git(cwd, ['merge-base', base, 'HEAD'])).out.trim();
  if (!mb) return { files: [], against: base, note: `This branch shares no history with ${base}.` };
  const tracked = nameStatus((await git(cwd, ['diff', '--name-status', '--no-renames', mb])).out);
  const untracked = (await git(cwd, ['ls-files', '--others', '--exclude-standard', '--full-name'])).out
    .split('\n')
    .filter(Boolean)
    .map((p) => ({ path: p, status: '??' }));
  const log = (await git(cwd, ['log', '--format=%h%x09%s', '-n', '50', `${mb}..HEAD`])).out
    .split('\n')
    .filter(Boolean)
    .map((l) => ({ sha: l.split('\t')[0], subject: l.split('\t').slice(1).join('\t') }));
  return { files: [...tracked, ...untracked.filter((u) => !tracked.some((t) => t.path === u.path))], against: base, from: mb, commits: log };
}

/** One file's diff between two trees, or a tree and the working folder. */
export async function scopeDiff(at: string, from: string, to: string | undefined, file: string, fileStatus: string): Promise<string> {
  const cwd = await topOf(at);
  if (!to && fileStatus === '??') return diff(cwd, file, '??');
  const r = await git(cwd, to ? ['diff', from, to, '--', file] : ['diff', from, '--', file]);
  return cut(r.out || r.err);
}

/** The branch's story for a pull request: its commits, the files, and the diff (cut short). */
export async function branchSummary(cwd: string, hint?: string, max = 30_000): Promise<string | null> {
  const base = await baseRef(cwd, hint);
  if (!base) return null;
  const mb = (await git(cwd, ['merge-base', base, 'HEAD'])).out.trim();
  if (!mb) return null;
  const log = (await git(cwd, ['log', '--format=- %s%n%b', `${mb}..HEAD`])).out.trim();
  const stat = (await git(cwd, ['diff', '--stat', mb])).out.trim();
  const d = (await git(cwd, ['diff', mb])).out;
  if (!log && !d.trim()) return null;
  const text = `Commits:\n${log || '(none yet: uncommitted work only)'}\n\nFiles:\n${stat}\n\nDiff:\n${d}`;
  return text.length > max ? `${text.slice(0, max)}\n… cut off` : text;
}

/** owner/repo of a github.com origin (or any host while a test points the API elsewhere). */
/** An origin's host and path: "https://host[:port]/a/b.git", "ssh://git@host[:port]/a/b.git" or "git@host:a/b.git". */
export function originParts(origin: string): { host: string; repo: string } | null {
  const tidy = (p: string): string => p.replace(/\/+$/, '').replace(/\.git$/, '').replace(/^\/+/, '');
  const url = /^(?:ssh|https?):\/\/(?:[^@/]+@)?([^:/]+)(?::\d+)?\/(.+)$/.exec(origin) ?? /^git@([^:/]+):(.+)$/.exec(origin);
  const repo = url ? tidy(url[2]) : '';
  return url && repo ? { host: url[1].toLowerCase(), repo } : null;
}

/**
 * The host, repository and branch a folder's origin points at: github.com, gitlab.com, or the person's own GitLab
 * (`ownGitlab`, a host name from Plugins, GitLab). null for anything else, and for a detached HEAD.
 */
export async function forgeRepo(cwd: string, ownGitlab?: string): Promise<{ host: 'github' | 'gitlab'; site: string; repo: string; branch: string } | null> {
  const origin = (await git(cwd, ['remote', 'get-url', 'origin'])).out.trim();
  const branch = (await git(cwd, ['rev-parse', '--abbrev-ref', 'HEAD'])).out.trim();
  const at = originParts(origin);
  if (!at || !branch || branch === 'HEAD') return null;
  // The person's GitLab may answer the web on a port of its own: the origin is matched on the name.
  if (at.host === 'gitlab.com') return { host: 'gitlab', site: 'https://gitlab.com', repo: at.repo, branch };
  if (ownGitlab && at.host === ownGitlab.replace(/:\d+$/, '')) return { host: 'gitlab', site: `https://${ownGitlab}`, repo: at.repo, branch };
  if (at.host !== 'github.com' && !testEnv('KRYPT_GITHUB_API')) return null;
  return { host: 'github', site: 'https://github.com', repo: at.repo, branch };
}
