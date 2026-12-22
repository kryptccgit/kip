import { spawn } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import type { ThreadMeta } from '../shared/types';
import * as bus from './bus';
import * as store from './store';
import * as envvars from './envvars';

// krypt.json: what a project tells Kip Agent about itself, committed with
// the code so everyone working on it gets the same setup.
//
//   {
//     "newThreads": "worktree",            // Ctrl+N makes worktree threads here
//     "worktree": {
//       "copy": [".env", "config/*.local.json"],  // files git doesn't carry, copied into each new worktree
//       "setup": "npm install"             // runs in each new worktree before the agent starts
//     },
//     "preview": "http://localhost:{port}", // the preview panel's address; {port} is the thread's own port
//     "actions": [{ "name": "Dev server", "command": "npm run dev" }]  // buttons above the terminal
//   }
//
// "worktree.teardown" runs in a worktree just before the app removes it (stop
// a container, drop a database). A repository with a .worktreeinclude file and
// no "copy" list gets that file's lines as its copy list.
//
// Every worktree thread gets its own port (in PORT and KRYPT_PORT for the
// agent, the setup command and the preview), so parallel threads' dev
// servers don't collide. A setup, teardown or action command runs only after
// the person allows that exact command for that project: a cloned repository
// can't run anything on its own.

export interface ProjectFile {
  newThreads?: 'worktree' | 'local';
  worktree?: { copy?: string[]; setup?: string; teardown?: string };
  preview?: string;
  actions?: Array<{ name: string; command: string }>;
}

export interface ProjectAction {
  name: string;
  command: string;
}

/** The project's action buttons: at most eight, each a name and one command line. */
export function actions(dir: string): ProjectAction[] {
  const list = read(dir)?.actions;
  if (!Array.isArray(list)) return [];
  return list
    .filter((a) => a && typeof a.name === 'string' && typeof a.command === 'string' && a.name.trim() && a.command.trim() && !/[\r\n]/.test(a.command))
    .slice(0, 8)
    .map((a) => ({ name: a.name.trim().slice(0, 28), command: a.command.trim().slice(0, 400) }));
}

/** What to copy into a new worktree: krypt.json's list, else the lines of a .worktreeinclude file. */
export function copyList(dir: string, pf: ProjectFile | null): string[] {
  if (pf?.worktree?.copy?.length) return pf.worktree.copy;
  try {
    return fs
      .readFileSync(path.join(dir, '.worktreeinclude'), 'utf8')
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter((l) => l && !l.startsWith('#') && !l.startsWith('!'))
      .slice(0, 200);
  } catch {
    return [];
  }
}

const NAMES = ['krypt.json', '.krypt.json'];
const SETUP_TIMEOUT_MS = 15 * 60_000;

export function read(dir: string): ProjectFile | null {
  for (const n of NAMES) {
    const p = path.join(dir, n);
    try {
      if (!fs.existsSync(p)) continue;
      const v: unknown = JSON.parse(fs.readFileSync(p, 'utf8'));
      return v && typeof v === 'object' && !Array.isArray(v) ? shape(v as Record<string, unknown>, p) : null;
    } catch (e) {
      bus.log('warn', `${p}: ${(e as Error).message}`);
      return null;
    }
  }
  return null;
}

/** krypt.json comes from a repo: a field of the wrong type is dropped (and logged), never handed on to be thrown on later. */
function shape(v: Record<string, unknown>, p: string): ProjectFile {
  const bad: string[] = [];
  const take = <T>(name: string, x: unknown, ok: (x: unknown) => x is T): T | undefined => {
    if (x === undefined || x === null) return undefined;
    if (ok(x)) return x;
    bad.push(name);
    return undefined;
  };
  const isStr = (x: unknown): x is string => typeof x === 'string';
  const isObj = (x: unknown): x is Record<string, unknown> => !!x && typeof x === 'object' && !Array.isArray(x);
  const w = take('worktree', v.worktree, isObj);
  const copy = w ? take('worktree.copy', w.copy, (x: unknown): x is unknown[] => Array.isArray(x)) : undefined;
  const pf: ProjectFile = {
    newThreads: take('newThreads', v.newThreads, (x: unknown): x is 'worktree' | 'local' => x === 'worktree' || x === 'local'),
    worktree: w ? { copy: copy?.filter(isStr).slice(0, 200), setup: take('worktree.setup', w.setup, isStr), teardown: take('worktree.teardown', w.teardown, isStr) } : undefined,
    preview: take('preview', v.preview, isStr),
    // actions() checks each entry.
    actions: take('actions', v.actions, (x: unknown): x is NonNullable<ProjectFile['actions']> => Array.isArray(x)),
  };
  if (bad.length) bus.log('warn', `${p}: ignored, wrong type: ${bad.join(', ')}`);
  return pf;
}

/** A port nothing on this machine listens on, and no other thread holds. The thread's own earlier port comes first while it is still free. */
export async function freePort(own?: number): Promise<number> {
  if (own && (await isFree(own))) return own;
  const taken = new Set(store.threads().map((t) => t.port).filter(Boolean));
  for (let p = 4100; p < 5000; p++) {
    if (taken.has(p)) continue;
    if (await isFree(p)) return p;
  }
  return 0;
}

function isFree(port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const srv = net.createServer();
    srv.once('error', () => resolve(false));
    srv.listen(port, '127.0.0.1', () => srv.close(() => resolve(true)));
  });
}

/** The thread's own environment: its port, for dev servers. */
export function env(meta: ThreadMeta): Record<string, string> {
  if (!meta.port) return {};
  return { PORT: String(meta.port), KRYPT_PORT: String(meta.port), ...(meta.worktree ? { KRYPT_WORKTREE: meta.worktree.path } : {}) };
}

/** A line for the agent's instructions about its port. */
export function promptLine(meta: ThreadMeta): string {
  if (!meta.port) return '';
  return `This thread works in its own git worktree, next to other threads working on the same project. Its own port is ${meta.port} (also in $PORT): start dev servers on that port so they don't clash with the other threads.`;
}

const glob = (pattern: string): RegExp => new RegExp(`^${pattern.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '[^/\\\\]*').replace(/\?/g, '.')}$`, 'i');

/** Copy the listed files (a * matches within one folder) from the project into the new worktree. */
export function copyFiles(from: string, to: string, patterns: string[]): string[] {
  const done: string[] = [];
  // A link in the repo can point anywhere (~/.ssh): copy only what really lives inside the project.
  let root: string;
  try {
    root = fs.realpathSync(from);
  } catch {
    return done;
  }
  const inside = (p: string): boolean => {
    try {
      const r = fs.realpathSync(p);
      return r === root || r.startsWith(root + path.sep);
    } catch {
      return false;
    }
  };
  // The worktree is a checkout of the repo, so it can hold a committed link too: the copy must land inside it.
  let dest0: string;
  try {
    dest0 = fs.realpathSync(to);
  } catch {
    return done;
  }
  const lands = (p: string): boolean => {
    // The nearest part of the path that exists decides where a write would really go.
    let q = p;
    while (!fs.existsSync(q) && path.dirname(q) !== q) q = path.dirname(q);
    try {
      const r = fs.realpathSync(q);
      return r === dest0 || r.startsWith(dest0 + path.sep);
    } catch {
      return false;
    }
  };
  for (const raw of patterns) {
    const rel = String(raw).replace(/\\/g, '/').replace(/^\.\//, '');
    if (!rel || rel.includes('..') || path.isAbsolute(rel)) continue;
    const dir = path.posix.dirname(rel);
    const base = path.posix.basename(rel);
    const names = /[*?]/.test(base) ? safeList(path.join(from, dir)).filter((n) => glob(base).test(n)) : [base];
    for (const n of names) {
      const src = path.join(from, dir, n);
      const dest = path.join(to, dir, n);
      try {
        if (!fs.existsSync(src) || fs.existsSync(dest) || !inside(src) || !lands(dest)) continue;
        fs.mkdirSync(path.dirname(dest), { recursive: true });
        fs.cpSync(src, dest, { recursive: true, filter: (s) => inside(s) });
        done.push(path.posix.join(dir === '.' ? '' : dir, n));
      } catch (e) {
        bus.log('warn', `copy ${src}: ${(e as Error).message}`);
      }
    }
  }
  return done;
}

function safeList(dir: string): string[] {
  try {
    return fs.readdirSync(dir);
  } catch {
    return [];
  }
}

/** Run the teardown command in a worktree that is about to be removed. Waits for it, two minutes at the most; never throws. */
export function runTeardown(meta: ThreadMeta, command: string): Promise<void> {
  const cwd = meta.worktree?.path;
  const proj = store.project(meta.projectId);
  if (!cwd || !proj || !fs.existsSync(cwd)) return Promise.resolve();
  return new Promise<void>((resolve) => {
    // Its own process group off Windows, so the timeout ends what the shell started too, as runSetup does.
    const child = spawn(command, { cwd, shell: true, windowsHide: true, stdio: 'ignore', detached: process.platform !== 'win32', env: { ...envvars.ownCommand({ ...process.env }), ...env(meta), KRYPT_PROJECT: proj.path } });
    const timer = setTimeout(() => {
      if (child.pid && process.platform === 'win32') spawn('taskkill', ['/pid', String(child.pid), '/T', '/F'], { windowsHide: true }).on('error', () => undefined);
      else if (child.pid) {
        try {
          process.kill(-child.pid, 'SIGKILL');
        } catch {
          child.kill('SIGKILL');
        }
      }
    }, 120_000);
    const done = (why: string): void => {
      clearTimeout(timer);
      if (why) bus.log('warn', `worktree teardown (${command}): ${why}`);
      resolve();
    };
    child.once('error', (e) => done(e.message));
    child.once('exit', (code) => done(code === 0 ? '' : `exit ${code}`));
  });
}

/** Setups still running, by thread: the first message waits for them. */
const pending = new Map<string, Promise<void>>();

/** The thread's setup, if one is running: quietly, for the Last turn snapshot. */
export const setupDone = (tid: string): Promise<void> => pending.get(tid) ?? Promise.resolve();

/** Wait for the thread's setup, saying so once. */
export async function ready(tid: string): Promise<void> {
  const p = pending.get(tid);
  if (!p) return;
  const cmd = store.thread(tid)?.setup?.command ?? 'setup';
  bus.notice(tid, 'info', `Waiting for this worktree's setup to finish (${cmd}).`);
  await p;
}

/** At start: a setup the last close cut off is over. It is not run again by itself, because the old command can outlive the app. */
export function settleSetups(): void {
  for (const t of store.threads()) {
    if (t.setup?.status !== 'running' || pending.has(t.id)) continue;
    store.updateThread(t.id, { setup: { ...t.setup, status: 'failed' } });
    bus.notice(t.id, 'warn', `The app closed before this worktree's setup finished (${t.setup.command}). The folder may be incomplete: run the command again in it.`);
  }
}

/** Run the setup command in the worktree, with the thread's port in its environment. */
export function runSetup(meta: ThreadMeta, command: string): void {
  const tid = meta.id;
  const cwd = meta.worktree?.path;
  const proj = store.project(meta.projectId);
  if (!cwd || !proj) return;
  const set = (status: 'running' | 'done' | 'failed'): void => {
    const m = store.updateThread(tid, { setup: { status, command } });
    if (m) bus.meta(m);
  };
  set('running');
  const job = new Promise<void>((resolve) => {
    let out = '';
    const child = spawn(command, { cwd, shell: true, windowsHide: true, detached: process.platform !== 'win32', env: { ...envvars.ownCommand({ ...process.env }), ...env(meta), KRYPT_PROJECT: proj.path } });
    const keep = (d: Buffer): void => {
      out = (out + d.toString()).slice(-4000);
    };
    child.stdout?.on('data', keep);
    child.stderr?.on('data', keep);
    // The shell's children too (npm install keeps going when only cmd.exe dies).
    const timer = setTimeout(() => {
      if (!child.pid) return;
      if (process.platform === 'win32') spawn('taskkill', ['/pid', String(child.pid), '/T', '/F'], { windowsHide: true }).on('error', () => undefined);
      else {
        try {
          process.kill(-child.pid, 'SIGKILL');
        } catch {
          child.kill('SIGKILL');
        }
      }
    }, SETUP_TIMEOUT_MS);
    const finish = (code: number | null, err?: Error): void => {
      clearTimeout(timer);
      const ok = code === 0 && !err;
      set(ok ? 'done' : 'failed');
      const tail = out.trim().split('\n').slice(-12).join('\n');
      bus.notice(tid, ok ? 'info' : 'warn', ok ? `Worktree setup done: ${command}` : `Worktree setup failed (${err ? err.message : `exit ${code}`}): ${command}${tail ? `\n${tail}` : ''}`);
      pending.delete(tid);
      resolve();
    };
    child.once('error', (e) => finish(null, e));
    child.once('exit', (code) => finish(code));
  });
  pending.set(tid, job);
}
