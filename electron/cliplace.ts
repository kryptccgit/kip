import path from 'node:path';
import { projectAt } from './clifiles';

/** Where the kip command works in a folder: the project it is in, else the scratch place made for that very folder (never for one above it). */
export function placeOf<T extends { path: string; scratch?: boolean; scan?: boolean }>(projects: T[], dir: string, plat: NodeJS.Platform = process.platform): T | undefined {
  const lib = plat === 'win32' ? path.win32 : path.posix;
  const flat = (s: string): string => (plat === 'linux' ? lib.resolve(s) : lib.resolve(s).toLowerCase());
  return projectAt(projects.filter((p) => !p.scratch && !p.scan), dir, plat) ?? projects.find((p) => p.scratch && !!p.path && flat(p.path) === flat(dir));
}

export interface Proc {
  pid: number;
  ppid: number;
  /** When it started, where the system says (Windows): a "parent" that started later only has a dead parent's number. */
  t?: number;
}

/** Whether the program `pid` runs for the person: going up from it, a shell of theirs comes before any agent or the app itself. */
export function forPerson(pid: number, all: Proc[], shells: Set<number>, agents: Set<number>, app: number): boolean {
  const by = new Map(all.map((p) => [p.pid, p]));
  if (!by.has(pid)) return false;
  let cur: number | undefined = pid;
  for (let i = 0; cur && i < 64; i++) {
    if (shells.has(cur)) return true;
    if (agents.has(cur) || cur === app) return false;
    const p = by.get(cur);
    const par = p && by.get(p.ppid);
    if (!p || !par || par.pid === cur || (p.t && par.t && par.t > p.t)) return true;
    cur = par.pid;
  }
  return false;
}
