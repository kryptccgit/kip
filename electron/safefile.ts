// JSON files that must survive a crash or a power cut: written to a temp file,
// flushed to disk, then renamed over the old one, which is kept as .bak. A file
// that won't read is never treated as empty: the .bak is used, and a broken file
// is set aside (.corrupt-<time>) before anything is written over it. A file
// another program holds is waited for, then reported as an error, never replaced.
import fs from 'node:fs';
import path from 'node:path';

const pause = (ms: number): void => {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
};

/** Windows holds the file (antivirus, indexer, a backup or sync tool): it is there, just not now. */
const held = (e: unknown): boolean => {
  const code = (e as NodeJS.ErrnoException).code;
  return code === 'EBUSY' || code === 'EPERM' || code === 'EACCES';
};

/** Run, retrying for up to about 2 s while the file is held. */
export function whileHeld<T>(run: () => T): T {
  for (let i = 0; ; i++) {
    try {
      return run();
    } catch (e) {
      if (i >= 19 || !held(e)) throw e;
      pause(100);
    }
  }
}

function tryParse<T>(file: string): { ok: true; value: T } | { ok: false; missing: boolean; locked: boolean } {
  try {
    return { ok: true, value: JSON.parse(whileHeld(() => fs.readFileSync(file, 'utf8'))) as T };
  } catch (e) {
    return { ok: false, missing: (e as NodeJS.ErrnoException).code === 'ENOENT', locked: held(e) };
  }
}

export function readJson<T>(file: string, fallback: T, log?: (msg: string) => void): T {
  const main = tryParse<T>(file);
  if (main.ok) return main.value;
  // A held file is not a broken one: never fall back over it (its .bak is older, a transcript has none).
  // Throw, so nothing is cached as empty and written over it; the next read tries again.
  if (main.locked) {
    const msg = `${path.basename(file)} is held by another program and could not be read. Nothing was changed; try again.`;
    log?.(msg);
    throw new Error(msg);
  }
  const bak = tryParse<T>(`${file}.bak`);
  if (!bak.ok && bak.locked) {
    const msg = `${path.basename(file)} could not be read and its backup is held by another program. Nothing was changed; try again.`;
    log?.(msg);
    throw new Error(msg);
  }
  if (!main.missing) {
    // Keep the broken file for whoever wants to look at it; the next write must not destroy it.
    const aside = `${file}.corrupt-${Date.now()}`;
    try {
      fs.copyFileSync(file, aside);
      log?.(`${path.basename(file)} could not be read; kept it as ${path.basename(aside)}${bak.ok ? ' and used the backup' : ''}.`);
    } catch {
      /* unreadable even to copy */
    }
  }
  // Put the good copy back, so the next write's backup is a good file and not the broken one.
  if (bak.ok) {
    try {
      fs.copyFileSync(`${file}.bak`, file);
    } catch {
      /* reading from the backup still works */
    }
  }
  return bak.ok ? bak.value : fallback;
}

export const writeJson = (file: string, data: unknown, opts?: { mode?: number; backup?: boolean }): void => writeText(file, JSON.stringify(data), opts);

export function writeText(file: string, text: string | Buffer, opts: { mode?: number; backup?: boolean } = {}): void {
  const { mode, backup = true } = opts;
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  const fd = fs.openSync(tmp, 'w', mode);
  try {
    fs.writeFileSync(fd, text);
    fs.fsyncSync(fd);
  } finally {
    fs.closeSync(fd);
  }
  if (backup && fs.existsSync(file)) {
    try {
      fs.copyFileSync(file, `${file}.bak`);
      if (mode !== undefined) fs.chmodSync(`${file}.bak`, mode);
    } catch {
      /* the write itself matters more than the backup */
    }
  }
  try {
    // Windows refuses to rename over a file another program has open: wait for it, as reads do.
    whileHeld(() => fs.renameSync(tmp, file));
  } catch (e) {
    try {
      fs.rmSync(tmp, { force: true });
    } catch {
      /* the next write overwrites it */
    }
    throw e;
  }
}
