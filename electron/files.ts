import fs from 'node:fs';
import path from 'node:path';
import { git } from './git';

// The project's files, for @ mentions in the composer. Git's own list when the
// folder is a repository (it skips ignored files); else a bounded walk.

const MAX = 30_000;
const TTL_MS = 15_000;
const SKIP = new Set(['node_modules', '.git', 'dist', 'build', 'out', '.next', '.venv', 'venv', '__pycache__', 'target', '.cache', 'release', 'dist-electron', 'coverage']);

const cache = new Map<string, { at: number; files: string[] }>();

async function gitList(cwd: string): Promise<string[] | null> {
  const r = await git(cwd, ['ls-files', '-co', '--exclude-standard']);
  return r.code === 0 ? r.out.split('\n').filter(Boolean).slice(0, MAX) : null;
}

function walk(cwd: string): string[] {
  const out: string[] = [];
  const stack = [''];
  while (stack.length && out.length < MAX) {
    const rel = stack.pop()!;
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(path.join(cwd, rel), { withFileTypes: true });
    } catch {
      continue;
    }
    for (const e of entries) {
      const r = rel ? `${rel}/${e.name}` : e.name;
      if (e.isDirectory()) {
        if (!SKIP.has(e.name) && !e.name.startsWith('.')) stack.push(r);
      } else if (e.isFile()) out.push(r);
      if (out.length >= MAX) break;
    }
  }
  return out;
}

export async function list(cwd: string): Promise<string[]> {
  const hit = cache.get(cwd);
  if (hit && Date.now() - hit.at < TTL_MS) return hit.files;
  const files = (await gitList(cwd)) ?? walk(cwd);
  cache.set(cwd, { at: Date.now(), files });
  return files;
}
