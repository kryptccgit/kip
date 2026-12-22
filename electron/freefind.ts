import { freeHost, hostIs, ruledOut, type FreeFound, type FreeFoundItem } from '../shared/free';
import * as store from './store';
import * as free from './free';
import { testEnv } from './testenv';

// The finder: reads a public price list (models.dev) and names services that
// price a tool-calling model at zero and are not in the app yet. It sends
// nothing of the person's. What it finds is a lead, not a checked service: the
// person adds one as their own gateway, with their own key, after reading its
// terms. KRYPT_MODELSDEV_URL points it at a mock (development builds).

const LIST = 'https://models.dev/api.json';
const WEEK = 7 * 24 * 3_600_000;
const MIN_CONTEXT = 48_000;
/** Zero in a price list because a subscription pays for it. */
const NOT_FREE = /\b(plan|subscription|duo)\b/i;

interface Entry {
  id?: string;
  name?: string;
  api?: string;
  doc?: string;
  models?: Record<string, { id?: string; tool_call?: boolean; cost?: { input?: number; output?: number }; limit?: { context?: number }; modalities?: { output?: string[] } }>;
}

let busy: Promise<FreeFound> | null = null;

export function find(): Promise<FreeFound> {
  busy ??= look().finally(() => (busy = null));
  return busy;
}

async function look(): Promise<FreeFound> {
  const before = store.settings().freeFound;
  let found: FreeFound;
  try {
    const res = await fetch(testEnv('KRYPT_MODELSDEV_URL') ?? LIST, { headers: { accept: 'application/json' }, signal: AbortSignal.timeout(30_000) });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const all = (await res.json()) as Record<string, Entry>;
    const known = free.sources().map((s) => freeHost(s.baseUrl));
    const items: FreeFoundItem[] = [];
    for (const [pid, p] of Object.entries(all)) {
      const host = freeHost(p.api ?? '');
      // Only hosted services with an address the router can call.
      if (!host || !/^https:/.test(p.api ?? '') || NOT_FREE.test(`${pid} ${p.name ?? ''}`.replace(/-/g, ' '))) continue;
      if (ruledOut(p.api!) || known.some((k) => k === host || hostIs(host, k.split('.').slice(-2).join('.')))) continue;
      const models = Object.values(p.models ?? {})
        .filter((m) => m.cost?.input === 0 && m.cost?.output === 0 && m.tool_call && (m.limit?.context ?? 0) >= MIN_CONTEXT && (m.modalities?.output ?? ['text']).includes('text'))
        .map((m) => String(m.id ?? ''))
        .filter(Boolean);
      if (!models.length) continue;
      items.push({ id: pid, name: String(p.name ?? pid).slice(0, 40), baseUrl: p.api!.replace(/\/+$/, ''), docs: /^https:\/\//.test(p.doc ?? '') ? p.doc : undefined, models: models.slice(0, 5), count: models.length });
    }
    items.sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
    found = { at: Date.now(), items: items.slice(0, 60) };
  } catch (e) {
    found = { at: Date.now(), items: before?.items ?? [], error: (e as Error).name === 'TimeoutError' ? 'No answer from the price list.' : (e as Error).message };
  }
  store.saveSettings({ freeFound: found });
  return found;
}

/** The weekly look: only with the setting on, and only when free models are in use. */
export function maybe(): void {
  const s = store.settings();
  if (!s.freeFinder || Date.now() - (s.freeFound?.at ?? 0) < WEEK) return;
  if (!free.sources().some((src) => free.settingsOf(src.id).enabled)) return;
  void find().then(() => free.poke());
}
