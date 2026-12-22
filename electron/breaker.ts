import * as store from './store';

// Out-of-credit breaker. A model server that answered "no credit" or "usage
// limit reached", with no backup to move to, stays marked until it resets (or
// for a while, when it didn't say). Unattended work (automations, threads Kip
// or a teammate would start) is not started on it meanwhile: each start would
// fail the same way, and five failures turn an automation off. A message the
// person sends themselves always goes through.

interface Open {
  until: number;
  why: string;
}
/** Keyed by provider id (the account is out) and by provider::model (that model's own limit). */
const open = new Map<string, Open>();
let onChange: (() => void) | null = null;
export function init(changed: () => void): void {
  onChange = changed;
}

const DEFAULT_MS = 30 * 60_000;

/** A turn ended on a quota or credit error with nowhere to go. until: when the service said it resets, if it did. */
export function trip(pid: string, model: string | null, why: string, until?: number): void {
  if (store.settings().breaker === false) return;
  const key = model ? `${pid}::${model}` : pid;
  open.set(key, { until: until && until > Date.now() ? until : Date.now() + DEFAULT_MS, why });
  onChange?.();
}

/**
 * A turn on a model ended well: the account works, and so does that model (another
 * model's own limit stays). With no model (the key changed): everything of that provider.
 */
export function clear(pid: string, model?: string): void {
  let any = false;
  for (const k of [...open.keys()])
    if (k === pid || (model ? k === `${pid}::${model}` : k.startsWith(`${pid}::`))) {
      open.delete(k);
      any = true;
    }
  if (any) onChange?.();
}

function own(pid: string, model: string): Open | null {
  for (const k of [pid, `${pid}::${model}`]) {
    const o = open.get(k);
    if (!o) continue;
    if (o.until <= Date.now()) open.delete(k);
    else return o;
  }
  return null;
}

/**
 * Whether unattended work on this model would only fail: it is out, and so is every backup
 * in Settings (a Claude Code thread moves to the first backup that works).
 */
export function blocked(pid: string, model: string): Open | null {
  if (store.settings().breaker === false) return null;
  const o = own(pid, model);
  if (!o) return null;
  if (store.provider(pid)?.kind === 'acp') return o;
  for (const k of store.settings().failover ?? []) {
    const i = k.indexOf('::');
    const bp = i < 0 ? 'claude' : k.slice(0, i);
    const bm = i < 0 ? k : k.slice(i + 2);
    const p = store.provider(bp);
    if (p && p.enabled && p.kind !== 'acp' && bm && !own(bp, bm)) return null;
  }
  return o;
}

/** What was out when the app closed (main keeps it on disk): still out until each resets. */
export function restore(list: Array<{ key: string; until: number; why: string }>): void {
  const now = Date.now();
  for (const b of list) if (b && typeof b.key === 'string' && b.until > now) open.set(b.key, { until: b.until, why: String(b.why ?? '') });
}

/** For the window: what is out right now. */
export function list(): Array<{ key: string; until: number; why: string }> {
  const now = Date.now();
  return [...open.entries()].filter(([, o]) => o.until > now).map(([key, o]) => ({ key, ...o }));
}

export const until = (o: { until: number }): string => new Date(o.until).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
