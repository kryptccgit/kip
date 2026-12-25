import { markFor, markKey, whyOf, type Mark, type OutWhy } from '../shared/out';
import * as store from './store';

// Out-of-credit breaker: the one memory of what is out. A model server or an
// agent that answered "no credit" or "usage limit reached" stays marked until it
// resets (or for a while, when it didn't say). Unattended work (automations,
// threads Kip or a teammate would start) is not started on it meanwhile: each
// start would fail the same way, and five failures turn an automation off. Auto,
// failover and free rotation read the same marks. A message the person sends
// themselves always goes through.

/** Keyed by provider id (the account is out) and by provider::model (that model's own limit). */
const open = new Map<string, Mark>();
let onChange: (() => void) | null = null;
export function init(changed: () => void): void {
  onChange = changed;
}

/**
 * Something answered that it is out. until: when it resets, if the service said. `free`: a resting free model, for free
 * rotation only (freerotate.ts). `guess`: `until` is this app's own. Kept whatever the setting says: that one only
 * decides whether unattended work is held (blocked).
 */
export function mark(key: string, why: OutWhy, until?: number | null, o?: { free?: true; text?: string; guess?: true }): void {
  const k = markKey(key);
  const m = markFor(open.get(k), k, why, until ?? null, Date.now(), o);
  open.set(k, m);
  if (!m.free) onChange?.();
}

/**
 * A turn on a model ended well: the account works, and so does that model (another
 * model's own limit stays). With no model (the key changed): everything of that provider.
 */
export function clear(pid: string, model?: string): void {
  let any = false;
  for (const [k, m] of [...open])
    if (k === pid || (model ? k === `${pid}::${model}` : k.startsWith(`${pid}::`))) {
      open.delete(k);
      if (!m.free) any = true;
    }
  if (any) onChange?.();
}

/** The mark at exactly this key: one model's, without its account's. */
export function markAt(key: string): Mark | null {
  const k = markKey(key);
  const m = open.get(k);
  if (m && m.until <= Date.now()) open.delete(k);
  return m && m.until > Date.now() ? m : null;
}

const later = (list: Array<Mark | null>): Mark | null => list.reduce((a, b) => (b && (!a || b.until > a.until) ? b : a), null);

/** What keeps this model out, whatever the backups and the setting say: its account's mark or its own, the one that ends last. */
export const outOf = (pid: string, model: string): Mark | null => later([markAt(pid), model ? markAt(`${pid}::${model}`) : null]);

/**
 * Whether unattended work on this model would only fail: it is out, and so is every backup
 * in Settings (a thread moves to the first backup that works).
 * agents: a backup that is another agent counts too. Not for Kip and automation runs, which never move to one.
 */
export function blocked(pid: string, model: string, o: { agents?: boolean } = {}): Mark | null {
  if (store.settings().breaker === false) return null;
  // A free model that only rests does not hold work back: free rotation moves on from it.
  const held = later([markAt(pid), model ? markAt(`${pid}::${model}`) : null].filter((m) => !m?.free));
  if (!held) return null;
  for (const k of store.settings().failover ?? []) {
    const i = k.indexOf('::');
    const bp = i < 0 ? 'claude' : k.slice(0, i);
    const bm = i < 0 ? k : k.slice(i + 2);
    const p = store.provider(bp);
    if (!p?.enabled || outOf(bp, bm)) continue;
    // An agent that ran out is out whatever its model (runner.ts nextBackup).
    if (p.kind === 'acp' ? o.agents && bp !== pid : bm) return null;
  }
  return held;
}

/** What was out when the app closed (main keeps it on disk): still out until each resets. */
export function restore(list: Array<{ key: string; until: number; why: string; guess?: true; text?: string }>): void {
  const now = Date.now();
  // A file from before 2026-12-24 has the words in `why` and no `text`.
  for (const b of list) {
    if (!b || typeof b.key !== 'string' || !(b.until > now)) continue;
    const said = String(b.why ?? '');
    const why = whyOf(said);
    const text = b.text ?? (said === why ? '' : said);
    const key = markKey(b.key);
    open.set(key, { key, until: b.until, why, ...(b.guess ? { guess: true } : {}), ...(text ? { text } : {}) });
  }
}

/**
 * For the window and the disk: what is out right now, and whether unattended work on it is held for that (blocked).
 * Resting free models are neither shown nor saved: a restart tries them all again.
 */
export function list(): Array<Mark & { held: boolean }> {
  const now = Date.now();
  return [...open.values()]
    .filter((o) => !o.free && o.until > now)
    .map((o) => {
      const [pid, ...model] = o.key.split('::');
      return { ...o, held: !!blocked(pid, model.join('::')) };
    });
}

export const until = (o: { until: number }): string => new Date(o.until).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
