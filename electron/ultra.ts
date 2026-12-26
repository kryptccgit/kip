// Ultracode on a Claude thread (shared/ultra.ts): what goes in Claude Code's settings layer, and its own word on whether it took it.
import fs from 'node:fs';
import path from 'node:path';

const OFF = /"enableWorkflows"\s*:\s*false/;
const saysOff = (file: string): boolean => {
  try {
    return OFF.test(fs.readFileSync(file, 'utf8'));
  } catch {
    return false;
  }
};

/**
 * Ultracode needs Claude Code's workflows, which are off by default on some plans. Ours is above the person's own
 * settings files, so it is left out where one of them says no. Their disableWorkflows and a company's win by themselves.
 */
export function layer(home: string, cwd: string): { ultracode: true; enableWorkflows?: true } {
  const files = [path.join(home, 'settings.json'), path.join(cwd, '.claude', 'settings.json'), path.join(cwd, '.claude', 'settings.local.json')];
  return files.some(saysOff) ? { ultracode: true } : { ultracode: true, enableWorkflows: true };
}

/** A turn whose reply has ended while the workflow it started goes on: what its one result line will say. */
export interface Held {
  /** The result line's id, also on the turn's usage rows. */
  rid: string;
  ok: boolean;
  error?: string;
  cost: number;
  ms: number;
  turns: number;
  /** When the last of its results came. */
  at: number;
}

/** Another result of the same turn: the last word stands, money and turns add up, and the wait between them is part of its time. */
export const tally = (h: Held | null, r: Omit<Held, 'at'>, now = Date.now()): Held => (h ? { ...r, rid: h.rid, cost: h.cost + r.cost, ms: h.ms + (now - h.at), turns: h.turns + r.turns, at: now } : { ...r, at: now });

/**
 * Whether Claude Code can run it here: its own answer (model, plan, settings), never a list of ours. Null: it did not
 * say. `getSettings` is in the SDK and missing from its types, like getTaskOutput.
 */
export async function available(q: unknown): Promise<boolean | null> {
  const ask = q as { getSettings?: () => Promise<{ applied?: { ultracodeAvailable?: unknown } } | null> } | null;
  if (typeof ask?.getSettings !== 'function') return null;
  try {
    const v = (await ask.getSettings())?.applied?.ultracodeAvailable;
    return typeof v === 'boolean' ? v : null;
  } catch {
    return null;
  }
}
