// Two linked computers keeping one Brain (electron/brainsync.ts moves the notes): what to do with each note, given what
// is here, what is there, and what both last agreed on. Each computer works this out for itself and only changes its
// own files, so the two must reach the same answer from the same facts. Pure: tests/brainsync.test.ts runs it.

export interface Stamp {
  /** A hash of the whole note. */
  h: string;
  /** When it was last changed, in whole milliseconds. */
  at: number;
}
/** By note id, in lower case: Windows and a Mac take "Trap" and "trap" for one file. */
export type Stamps = Record<string, Stamp>;

export interface Plan {
  /** Notes to bring here. */
  take: string[];
  /** Notes to put in the trash here: removed there, and not changed here since both agreed. */
  drop: string[];
  /** What both agree on now. */
  base: Record<string, string>;
}

/** Removed there, of what both had. More than this at once is taken for a lost folder, not for a person tidying up. */
const MANY = 10;

/** What this computer removed since both agreed. Nothing at all when it has no notes left: a folder that is not there. */
export function goneSince(mine: Stamps, base: Record<string, string>): string[] {
  if (!Object.keys(mine).length) return [];
  const gone = Object.keys(base).filter((k) => !mine[k]);
  return gone.length > MANY && gone.length > Object.keys(base).length / 2 ? [] : gone;
}

const newer = (a: Stamp, b: Stamp): boolean => a.at > b.at || (a.at === b.at && a.h > b.h);

export function plan(mine: Stamps, theirs: Stamps, gone: string[], was: Record<string, string>): Plan {
  const out: Plan = { take: [], drop: [], base: {} };
  const left = new Set(gone);
  for (const [k, there] of Object.entries(theirs)) {
    const here = mine[k];
    const b = was[k];
    if (here?.h === there.h) {
      out.base[k] = there.h;
      continue;
    }
    if (b !== undefined) out.base[k] = b;
    // Removed here: it stays removed, unless it was changed there since.
    if (!here) {
      if (b !== there.h) out.take.push(k);
      continue;
    }
    if (b === there.h) continue; // changed here only: they take it
    // Changed there only, or in both places: the later one, and the other stays in the note's history.
    if (b === here.h || newer(there, here)) out.take.push(k);
  }
  for (const [k, b] of Object.entries(was)) {
    if (theirs[k] || !mine[k]) continue;
    if (left.has(k)) {
      if (mine[k].h === b) out.drop.push(k);
    } else out.base[k] = b;
  }
  if (out.drop.length > MANY && out.drop.length > Object.keys(was).length / 2) {
    for (const k of out.drop) out.base[k] = was[k];
    out.drop = [];
  }
  return out;
}

/** Another computer's list of notes: outside data, so each one is checked. */
export function stamps(v: unknown, max: number): Record<string, Stamp & { id: string }> {
  const out: Record<string, Stamp & { id: string }> = {};
  for (const x of (Array.isArray(v) ? v : []).slice(0, max)) {
    const n = (x ?? {}) as Record<string, unknown>;
    const at = Math.round(Number(n.at));
    if (typeof n.id !== 'string' || !n.id || n.id.length > 400 || typeof n.h !== 'string' || !/^[0-9a-f]{64}$/.test(n.h) || !(at > 0)) continue;
    out[n.id.toLowerCase()] = { id: n.id, h: n.h, at: Math.min(at, Date.now()) };
  }
  return out;
}
