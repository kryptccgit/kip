import fs from 'node:fs';
import path from 'node:path';
import { app } from 'electron';
import { PRICES, type Tally } from '../shared/types';
import * as store from './store';
import { testEnv } from './testenv';
import { bare, match } from '../shared/modelNames';

export { bare };

// What a model costs per million tokens, for the usage page and a thread's
// spend. Claude turns are priced by Claude Code itself; this is for the
// rest: prices the person typed in (Activity and usage), OpenRouter's own
// published prices, and nothing for a model that runs on this machine.
// The same published list, by model name, is how Auto sorts another agent's
// models into tiers (`estimate`): read once a day, kept on disk between runs.

export interface Price {
  input: number;
  output: number;
  cacheRead: number;
  cacheWrite: number;
}

const OPENROUTER = (): string => testEnv('KRYPT_OPENROUTER_API') || 'https://openrouter.ai/api/v1/models';
const DAY = 24 * 3600_000;

/** A model on the public list: its price, and when the list says it came out. */
export interface Listed extends Price {
  created?: number;
}
type Row = [id: string, input: number, output: number, cacheRead: number, cacheWrite: number, created: number];

let orPrices: Map<string, Listed> | null = null;
/** The same list by bare model name (no maker in front, no variant behind), for a model an agent names its own way. */
let byName: Map<string, Listed> | null = null;
let orAt = 0;
let tried = 0;
let orLoading: Promise<void> | null = null;
let read = false;

const file = (): string => path.join(app.getPath('userData'), 'price-list.json');

function take(rows: Row[], at: number): void {
  const ids = new Map<string, Listed>();
  const names = new Map<string, Listed>();
  for (const [id, input, output, cacheRead, cacheWrite, created] of rows) {
    if (typeof id !== 'string' || ![input, output, cacheRead, cacheWrite].every((n) => typeof n === 'number' && Number.isFinite(n) && n >= 0)) continue;
    const l: Listed = { input, output, cacheRead, cacheWrite, ...(created > 0 ? { created } : {}) };
    ids.set(id, l);
    // A variant (:free, :batch, :extended) is another price for the same model: the plain entry is the list price.
    if (id.includes(':')) continue;
    const k = bare(id);
    // Two makers with one model name: the first the list gives, which is its newest.
    if (k && !names.has(k)) names.set(k, l);
  }
  if (!ids.size) return;
  orPrices = ids;
  byName = names;
  orAt = at;
}

/** The copy kept from the last good read, so a start without a network still has prices. */
function fromDisk(): void {
  if (read) return;
  read = true;
  try {
    const j = JSON.parse(fs.readFileSync(file(), 'utf8')) as { at?: number; rows?: Row[] };
    if (typeof j.at === 'number' && Array.isArray(j.rows)) take(j.rows, j.at);
  } catch {
    /* none kept yet */
  }
}

/** OpenRouter publishes every model's price: read the list at most once a day. Nothing of the person's is sent. */
async function loadOpenRouter(): Promise<void> {
  try {
    const res = await fetch(OPENROUTER(), { headers: { 'User-Agent': 'krypt-agent' }, signal: AbortSignal.timeout(15_000) });
    if (!res.ok) throw new Error(String(res.status));
    const body = (await res.json()) as { data?: Array<{ id?: string; created?: number; pricing?: Record<string, string | undefined> }> };
    const rows: Row[] = [];
    for (const m of body.data ?? []) {
      const p = m.pricing;
      if (!m.id || !p) continue;
      const per = (v: string | undefined): number | null => (v == null || v === '' || !Number.isFinite(Number(v)) || Number(v) < 0 ? null : Math.round(Number(v) * 1e10) / 1e4);
      const input = per(p.prompt);
      const output = per(p.completion);
      if (input == null || output == null) continue;
      rows.push([m.id, input, output, per(p.input_cache_read) ?? input, per(p.input_cache_write) ?? input, typeof m.created === 'number' && Number.isFinite(m.created) ? m.created : 0]);
    }
    if (rows.length) {
      take(rows, Date.now());
      try {
        fs.writeFileSync(file(), JSON.stringify({ at: orAt, rows }));
      } catch {
        /* kept in memory for this run */
      }
    }
  } catch {
    /* tried: again tomorrow, or with the next app start. The last good list stays. */
  }
  tried = Date.now();
  orLoading = null;
}

/**
 * Read the public list if it is due: for OpenRouter's own models, and for an agent (ACP) whose models Auto sorts by
 * price, and for a hosted model server, for the same. Callers don't wait: the first turn after a start may go unpriced, and the usage page prices it later.
 */
export function warm(pid: string): void {
  const p = store.provider(pid);
  if (pid !== 'openrouter' && p?.kind !== 'acp' && !(p?.kind === 'endpoint' && !p.local && pid !== 'free')) return;
  fromDisk();
  if (orLoading || Date.now() - Math.max(orAt, tried) < DAY) return;
  orLoading = loadOpenRouter();
}
export const ready = (): Promise<void> => orLoading ?? Promise.resolve();
/** Read the public list if it is due, whoever asks (newmodels.ts: is a newer Claude out than the engine knows?), and wait for it. */
export function fetchList(): Promise<void> {
  fromDisk();
  if (!orLoading && Date.now() - Math.max(orAt, tried) >= DAY) orLoading = loadOpenRouter();
  return ready();
}
/** Claude models on the public list, by bare name (claude-opus-5.7). */
export function claudeListed(): string[] {
  fromDisk();
  return [...(byName?.keys() ?? [])].filter((k) => k.startsWith('claude-'));
}
/** When the list in use was read, or 0 with none. */
export const listAt = (): number => orAt;

/**
 * The list price of a model by its name alone, whoever serves it: what an agent's model would cost at its maker's
 * API. An estimate for sorting an agent's models, never a bill. Null when the list has no model of that name.
 */
export function estimate(name: string): Listed | null {
  fromDisk();
  const k = bare(name);
  return (k && byName?.get(k)) || null;
}

/** The same for sorting only: an agent's own way of writing a name, with a level behind it or no version in it. */
export function forSorting(name: string): Listed | null {
  fromDisk();
  return byName ? match(name, byName) : null;
}

/** The price of a model on a provider, or null when nobody knows it. */
export function of(pid: string, model: string): Price | null {
  const p = store.provider(pid);
  // Claude Code may name a model with a date or a window tag (claude-opus-5-5[1m]).
  // A Claude model newer than the app's own table: the public list's price for it, by name.
  if (pid === 'claude' || p?.kind === 'claude') return PRICES[model] ?? PRICES[model.replace(/\[[^\]]*\]$/, '').replace(/-\d{8}$/, '')] ?? estimate(model);
  const mine = store.settings().prices?.[`${pid}::${model}`];
  // A person's entry has no cache prices: count cached tokens at the input price, the most it can be.
  if (mine && (mine.input > 0 || mine.output > 0)) return { input: mine.input, output: mine.output, cacheRead: mine.input, cacheWrite: mine.input };
  // A server or agent that was removed: what it cost is not known any more, and may well have been nothing.
  if (!p) return null;
  if (p.local || pid === 'free') return { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 };
  if (pid === 'openrouter') fromDisk();
  if (pid === 'openrouter') return orPrices?.get(model) ?? orPrices?.get(model.replace(/:[\w-]+$/, '')) ?? null;
  return null;
}

export const cost = (p: Price, t: Pick<Tally, 'input' | 'output' | 'cacheRead' | 'cacheWrite'>): number => (t.input * p.input + t.output * p.output + t.cacheRead * p.cacheRead + t.cacheWrite * p.cacheWrite) / 1e6;
