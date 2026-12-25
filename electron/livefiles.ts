import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { git } from './git';
import { listed, noise, type LiveFile } from '../shared/live';

// Which files changed in a thread's folder while a command ran, for the person who watches Live. Told by the system's own
// watch on the folder, so it works without git; on Linux, where that would mean a watch per folder, git is asked instead.
// Another thread or the person can write there at the same moment: the view says "while it ran", never "by it".

const MOST = 2000;
/** A clock and a disk can differ by a little. */
const SLACK = 30;

export interface Look {
  /** What changed so far. */
  now(): Promise<{ files: LiveFile[]; more: number; ignored: number }>;
  stop(): void;
}

/** Null where nothing can be said: a whole drive or the home folder is no project. */
export function look(cwd: string): Look | null {
  const at = path.resolve(cwd);
  if (at === path.parse(at).root || at === path.resolve(os.homedir())) return null;
  const from = Date.now() - SLACK;
  /** Each path the system named, and whether it came, went or got another name. */
  const seen = new Map<string, boolean>();
  let w: fs.FSWatcher | null = null;
  if (process.platform !== 'linux') {
    try {
      w = fs.watch(at, { recursive: true, persistent: false }, (ev, name) => {
        if (!name || (seen.size >= MOST && !seen.has(name)) || noise(name)) return;
        seen.set(name, !!seen.get(name) || ev === 'rename');
      });
      w.on('error', () => undefined);
    } catch {
      return null;
    }
  }
  return {
    async now() {
      if (!w)
        for (const f of (await git(at, ['status', '--porcelain', '-z', '-uall', '--no-renames', '--', '.'], { timeout: 5000 })).out.split('\0'))
          if (f.length > 3 && !f.slice(0, 2).includes('D') && !noise(f.slice(3)) && seen.size < MOST) seen.set(f.slice(3), false);
      const names = [...seen.keys()].map((n) => n.replace(/\\/g, '/'));
      if (!names.length) return { files: [], more: 0, ignored: 0 };
      const input = names.join('\0');
      const [kept, skip] = await Promise.all([
        git(at, ['ls-files', '-z'], { timeout: 5000 }).then((r) => new Set(r.code === 0 ? r.out.split('\0') : [])),
        git(at, ['check-ignore', '-z', '--stdin'], { timeout: 5000, input }).then((r) => new Set(r.code === 0 ? r.out.split('\0') : [])),
      ]);
      const files: LiveFile[] = [];
      let ignored = 0;
      for (const [raw, moved] of seen) {
        const name = raw.replace(/\\/g, '/');
        const st = await fs.promises.stat(path.join(at, raw)).catch(() => null);
        if (st && !st.isFile()) continue;
        // Gone, and never known: something the command made for itself and cleared away.
        if (!st && !kept.has(name)) continue;
        // Reading a file can be told as a change too.
        if (st && !moved && st.mtimeMs < from) continue;
        if (skip.has(name)) ignored++;
        else files.push({ path: name, what: !st ? 'gone' : !kept.has(name) && st.birthtimeMs >= from ? 'new' : 'changed' });
      }
      return { ...listed(files), ignored };
    },
    stop: () => w?.close(),
  };
}
