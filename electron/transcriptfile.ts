import fs from 'node:fs';
import path from 'node:path';
import type { Item } from '../shared/types';

// What is on disk for a thread. Apart from store.ts, which electron's own module ties to the main process: the search
// helper (searchworker.ts) reads transcripts on a thread of its own. When a transcript is saved some other way, it
// changes here: `stamp` must differ whenever what `read` gives does.
// A thread with a tail (tail.ts) is not read here: `store.unsaved` has it, so search looks at it in the main process.

export const fileOf = (dir: string, tid: string): string => path.join(dir, `${tid}.json`);

/** Changes with every save. Null when nothing is saved. */
export function stamp(dir: string, tid: string): string | null {
  const s = fs.statSync(fileOf(dir, tid), { throwIfNoEntry: false });
  return s ? `${s.size} ${s.mtimeMs}` : null;
}

/** The transcript as saved. Throws when the file is held by another program or broken. */
export const read = (dir: string, tid: string): Item[] => JSON.parse(fs.readFileSync(fileOf(dir, tid), 'utf8')) as Item[];
