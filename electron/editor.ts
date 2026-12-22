import { execFile, spawn, type ChildProcess } from 'node:child_process';
import os from 'node:os';
import * as envvars from './envvars';

// Open a folder in the code editor the person already has: whichever of these
// is on the PATH.

export interface Editor {
  id: string;
  name: string;
}

const KNOWN: Array<Editor & { cmd: string }> = [
  { id: 'code', name: 'VS Code', cmd: 'code' },
  { id: 'cursor', name: 'Cursor', cmd: 'cursor' },
  { id: 'windsurf', name: 'Windsurf', cmd: 'windsurf' },
  { id: 'zed', name: 'Zed', cmd: 'zed' },
  { id: 'subl', name: 'Sublime Text', cmd: 'subl' },
  { id: 'idea', name: 'IntelliJ IDEA', cmd: 'idea' },
];

let found: Editor[] | null = null;

function onPath(cmd: string): Promise<boolean> {
  return new Promise((resolve) => {
    execFile(process.platform === 'win32' ? 'where' : 'which', [cmd], { windowsHide: true }, (err) => resolve(!err));
  });
}

export async function list(): Promise<Editor[]> {
  if (found) return found;
  const hits = await Promise.all(KNOWN.map(async (e) => ((await onPath(e.cmd)) ? { id: e.id, name: e.name } : null)));
  found = hits.filter((x): x is Editor => !!x);
  return found;
}

/**
 * Start an editor on Windows. Its own tasks and terminal keep what it starts with, so "gradlew build" has to work there
 * (envvars.bareNames). Started from the home folder: the editor's name is never looked for in a project.
 */
const onWindows = (cmd: string, args: string[]): ChildProcess =>
  spawn(cmd, args, { shell: true, detached: true, stdio: 'ignore', windowsHide: true, cwd: os.homedir(), env: envvars.bareNames({ ...process.env }) });

/** Open one file at a line, in the folder's own editor window where the editor can. The same quoting rules as `open`. */
export function openFile(id: string, folder: string, file: string, line?: number): boolean {
  const e = KNOWN.find((k) => k.id === id);
  if (!e) return false;
  const win32 = process.platform === 'win32';
  if (win32 && /["%]/.test(folder + file)) return false;
  const n = line && Number.isInteger(line) && line > 0 ? line : 0;
  const at = n ? `${file}:${n}` : file;
  // VS Code and its forks: the folder's window, then go to the file. IDEA takes the line as its own flag.
  const args = e.id === 'code' || e.id === 'cursor' || e.id === 'windsurf' ? [folder, '-g', at] : e.id === 'idea' ? [...(n ? ['--line', String(n)] : []), file] : [at];
  const q = (a: string): string => (a.startsWith('-') || /^\d+$/.test(a) ? a : `"${a}"`);
  const child = win32
    ? onWindows(e.cmd, args.map(q))
    : spawn(e.cmd, args, { detached: true, stdio: 'ignore' });
  child.on('error', () => undefined);
  child.unref();
  return true;
}

export function open(id: string, folder: string): boolean {
  const e = KNOWN.find((k) => k.id === id);
  if (!e) return false;
  // Editors install a .cmd shim on Windows: it needs a shell, so the folder is quoted, and a name cmd would
  // still expand (" or %) is refused. Elsewhere no shell at all: a folder named $(...) stays a name.
  const win32 = process.platform === 'win32';
  if (win32 && /["%]/.test(folder)) return false;
  const child = win32
    ? onWindows(e.cmd, [`"${folder}"`])
    : spawn(e.cmd, [folder], { detached: true, stdio: 'ignore' });
  child.on('error', () => undefined);
  child.unref();
  return true;
}
