import type { IPty } from '@lydell/node-pty';
import * as envvars from './envvars';

// Real terminals in the app: one shell per folder (a project, or a thread's
// worktree), kept while the app runs so its scrollback and running commands
// survive switching threads. The window shows them with xterm.js.

interface Term {
  pty: IPty;
  /** Recent output, replayed when the panel opens again. */
  backlog: string;
}

const BACKLOG = 400_000;
const terms = new Map<string, Term>();
let send: (channel: string, ...args: unknown[]) => void = () => undefined;

export function init(sender: typeof send): void {
  send = sender;
}

function shell(): { file: string; args: string[] } {
  if (process.platform === 'win32') return { file: process.env.KRYPT_SHELL || 'powershell.exe', args: ['-NoLogo'] };
  return { file: process.env.KRYPT_SHELL || process.env.SHELL || '/bin/bash', args: ['-l'] };
}

/** What was printed, without the questions in it (what are you, where is the cursor, which colours): the panel would answer them again, into the shell. */
// eslint-disable-next-line no-control-regex
export const answered = (s: string): string => s.replace(/\x1b\[[>=?]?[\d;]*(?:c|n|x)|\x1b\[>[\d;]*q|\x1b\[\??[\d;]*\$p|\x1b\][\d;]+;\?(?:\x07|\x1b\\)/g, '');

/**
 * Open the folder's terminal, or reattach to it. Returns what it printed so far.
 * With `program`, that one program runs in place of a shell (Claude Code's own
 * sign-in): no shell reads its arguments, and the terminal ends when it does.
 */
export function open(key: string, cwd: string, cols: number, rows: number, extra: Record<string, string> = {}, program?: { file: string; args: string[] }): string {
  const t = terms.get(key);
  if (t) {
    t.pty.resize(Math.max(cols, 10), Math.max(rows, 4));
    return answered(t.backlog);
  }
  // Loaded on first use: a native module, and most sessions never open a terminal.
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const pty = require('@lydell/node-pty') as typeof import('@lydell/node-pty');
  const sh = program ?? shell();
  const env = { ...process.env, TERM_PROGRAM: 'krypt-agent' } as Record<string, string>;
  delete env.ELECTRON_RUN_AS_NODE;
  // A shell gets the person's variables for every project; a program run in the shell's place (the sign-in) does not.
  if (!program) envvars.ownCommand(env);
  Object.assign(env, extra);
  const p = pty.spawn(sh.file, sh.args, { name: 'xterm-256color', cols: Math.max(cols, 10), rows: Math.max(rows, 4), cwd, env, useConpty: true, useConptyDll: true });
  const term: Term = { pty: p, backlog: '' };
  terms.set(key, term);
  p.onData((d) => {
    term.backlog = (term.backlog + d).slice(-BACKLOG);
    send('term:data', key, d);
  });
  p.onExit(({ exitCode }) => {
    // Only its own entry: a killed terminal's exit arrives late, and the key may hold a new one by then.
    if (terms.get(key) === term) terms.delete(key);
    send('term:exit', key, exitCode);
  });
  return '';
}

/** Each open terminal's shell process, by folder. */
export function pids(): Array<{ key: string; pid: number }> {
  return [...terms].map(([key, t]) => ({ key, pid: t.pty.pid }));
}

export function write(key: string, data: string): void {
  terms.get(key)?.pty.write(data);
}

export function resize(key: string, cols: number, rows: number): void {
  try { terms.get(key)?.pty.resize(Math.max(cols, 10), Math.max(rows, 4)); } catch { /* exited */ }
}

export function kill(key: string): void {
  const t = terms.get(key);
  if (!t) return;
  terms.delete(key);
  try { t.pty.kill(); } catch { /* gone */ }
}

export function shutdown(): void {
  for (const key of [...terms.keys()]) kill(key);
}
