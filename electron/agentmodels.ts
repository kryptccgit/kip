// The models an agent says it has (Codex, OpenCode, Gemini CLI...): remembered the moment an agent hands its list
// over, so the model menu can offer them before a thread starts, with the free ones marked. Nothing here calls a
// model, and nothing here reaches an agent's free models any way but through the agent itself: OpenCode's free models
// are "free only inside OpenCode", so they run by running OpenCode.
//
// Free is the agent's own word or the public price list's, never a guess: an id that ends in "free" (the way
// OpenRouter, Kilo and OpenCode name them), or a `provider/model` id that models.dev prices at zero for input and
// output on a service that charges for its other models (a service where every model is priced at zero is a plan or
// a program on the person's own machine, and its models are not marked). The list is read at most once a day, and only when an agent has ids of that form. It sends nothing of the
// person's. KRYPT_MODELSDEV_URL points it at a stand-in (development builds).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { zeroNotFree } from '../shared/freepick';
import type { AgentModel, AgentState, ProviderConfig } from '../shared/types';
import { isKilo } from './agentpaths';
import * as store from './store';
import { testEnv } from './testenv';

const LIST = 'https://models.dev/api.json';
const DAY = 86_400_000;
/** What a menu can hold. An agent signed in to many providers lists hundreds: the free ones are kept first. */
const MAX = 300;
/** Zero in a price list because a subscription pays for it. */
const NOT_FREE = /\b(plan|subscription|duo)\b/i;
const SAYS_FREE = /(^|[/:_ -])free$/i;
/**
 * Free without saying so in its id and not priced in the public list: OpenCode Zen's Big Pickle. Confirmed
 * on 2026-12-21, and a new user's OpenCode (no account, no keys) starts on it and lists it among its free models only.
 */
const KNOWN_FREE = new Set(['opencode/big-pickle']);

const clean = (s: unknown, n: number): string =>
  String(s ?? '')
    .replace(/[\x00-\x1f\x7f]/g, ' ')
    .trim()
    .slice(0, n);

let zero: Set<string> | null = null;
let zeroAt = 0;
let loading: Promise<void> | null = null;

/** Every `provider/model` the public price list prices at nothing. A list that cannot be read changes nothing. */
function loadZero(): Promise<void> {
  if (zero && Date.now() - zeroAt < DAY) return Promise.resolve();
  loading ??= (async () => {
    try {
      const res = await fetch(testEnv('KRYPT_MODELSDEV_URL') ?? LIST, { headers: { accept: 'application/json' }, signal: AbortSignal.timeout(30_000) });
      if (!res.ok) return;
      const all = (await res.json()) as Record<string, { name?: string; models?: Record<string, { id?: string; cost?: { input?: number; output?: number } }> }>;
      const next = new Set<string>();
      for (const [pid, p] of Object.entries(all)) {
        if (NOT_FREE.test(`${pid} ${p?.name ?? ''}`.replace(/-/g, ' '))) continue;
        const models = Object.entries(p?.models ?? {});
        // Every model at zero: a plan pays for them, or they run on the person's machine. Not "free".
        if (!models.some(([, m]) => (m?.cost?.input ?? 0) + (m?.cost?.output ?? 0) > 0)) continue;
        for (const [key, m] of models) if (m?.cost?.input === 0 && m?.cost?.output === 0) next.add(`${pid}/${m.id ?? key}`.toLowerCase());
      }
      zero = next;
      zeroAt = Date.now();
    } catch {
      /* the next agent seen asks again */
    }
  })().finally(() => (loading = null));
  return loading;
}

const isFree = (value: string): boolean => SAYS_FREE.test(value) || KNOWN_FREE.has(value.toLowerCase()) || !!zero?.has(value.toLowerCase());

function build(a: AgentState): { option: string; models: AgentModel[] } | null {
  const o = a.options.find((x) => x.category === 'model') ?? a.options.find((x) => x.id === 'model');
  if (!o?.choices.length) return null;
  const all = o.choices.map((c) => ({ value: clean(c.value, 200), name: clean(c.name, 80) || clean(c.value, 80) })).filter((c) => c.value);
  const ids = new Set(all.map((c) => c.value));
  const models: AgentModel[] = all.map((c) => (isFree(c.value) && !zeroNotFree(c.value, ids) ? { ...c, free: true } : c));
  // Over the cap: the free ones stay, then the rest in the agent's own order.
  const kept = models.length > MAX ? [...models.filter((m) => m.free), ...models.filter((m) => !m.free)].slice(0, MAX) : models;
  return { option: o.id, models: kept };
}

function save(pid: string, next: { option: string; models: AgentModel[] }): boolean {
  const s = store.settings();
  const had = s.agentModels?.[pid];
  if (had && had.option === next.option && JSON.stringify(had.models) === JSON.stringify(next.models)) return false;
  store.saveSettings({ agentModels: { ...(s.agentModels ?? {}), [pid]: { ...next, at: Date.now() } } });
  return true;
}

/**
 * An agent's options were seen (a session started, or the person pressed Test). `tell` is called when what the
 * window shows changed: at once for the list, and again if the price list marks more of it free.
 */
export function seen(pid: string, a: AgentState | undefined, tell: () => void): void {
  if (!a || store.provider(pid)?.kind !== 'acp') return;
  const now = build(a);
  if (!now) return;
  if (save(pid, now)) tell();
  // Only ids the price list could know: `provider/model`.
  if (!now.models.some((m) => m.value.includes('/'))) return;
  void loadZero().then(() => {
    const again = build(a);
    if (again && save(pid, again)) tell();
  });
}

// A list saved before an id joined KNOWN_FREE, or before zeroNotFree, is marked right as it is read.
export const known = (pid: string): AgentModel[] => {
  const list = store.settings().agentModels?.[pid]?.models ?? [];
  const ids = new Set(list.map((m) => m.value));
  return list.map((m) => (m.free && zeroNotFree(m.value, ids) ? { ...m, free: undefined } : !m.free && KNOWN_FREE.has(m.value.toLowerCase()) ? { ...m, free: true } : m));
};

/** The model a thread on this agent starts with: the one asked for when the agent has listed it, else '' (the agent's own pick). */
export const pick = (pid: string, model: string | undefined): string => (model && known(pid).some((m) => m.value === model) ? model : '');

/** An agent was removed: its list goes with it. */
export function forget(pid: string): void {
  const all = { ...(store.settings().agentModels ?? {}) };
  if (!(pid in all)) return;
  delete all[pid];
  store.saveSettings({ agentModels: all });
}

/**
 * What a new conversation starts on when nobody picked: '' leaves it to the agent. Kilo starts on whatever paid model
 * sorts first (a picture model, 7.8.32 and 7.11.2: its issue 16840), which fails without an account and costs money
 * with one. So it starts on its own free Auto, unless the person set a `model` in Kilo's config.
 */
export function startOn(p: ProviderConfig, now: string | undefined, choices: string[]): string {
  if (!isKilo(p) || !now || isFree(now)) return '';
  const dir = path.join(process.env.XDG_CONFIG_HOME || path.join(os.homedir(), '.config'), 'kilo');
  const theirs = ['kilo.jsonc', 'kilo.json'].map((f) => {
    try {
      return fs.readFileSync(path.join(dir, f), 'utf8');
    } catch {
      return '';
    }
  });
  if ([...theirs, p.env?.KILO_CONFIG_CONTENT ?? '', process.env.KILO_CONFIG_CONTENT ?? ''].some((t) => /"model"\s*:\s*"/.test(t))) return '';
  return choices.find((c) => /auto\/free$/i.test(c)) ?? choices.find(isFree) ?? '';
}
