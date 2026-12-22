// Free model rotation (asked for on 2026-12-21: "we need auto rotation, including with our free models we have in too.
// free model auto rotation is huge"). A thread on a free model that runs out moves to another free model by itself,
// and never to a paid one:
//   1. another free model of the same agent (OpenCode's free models), in the same session: the agent switches model;
//   2. the app's own free models (`free::auto`, the router in free.ts that rotates through the gateways itself);
//   3. another agent's free models (from free::auto, or from an agent whose free models are all resting).
// After that the person's own backups (settings.failover) as before. runner.ts nextBackup asks `next`.
//
// What real OpenCode 2.6.5 does (run on 2026-12-21 against a local stand-in for its free service, nothing sent out):
// - Zen's free allowance used up (429, FreeUsageLimitError): `session/prompt` fails at once with "Internal error: Free
//   usage limit reached. Connect a provider or subscribe to OpenCode Go to keep going, or switch models." Its
//   `data.errorName` is `provider.free-limit`.
// - Any other 429: OpenCode retries the same model by itself without end (10 tries in 65 s, retry-after honoured),
//   telling the client through `session_info_update` with `_meta["opencode/retry"]` ({attempt, nextRetryAt, error}).
//   acp.ts stops such a turn at the first of those when this module has somewhere to go, and treats it as a limit.
import type { ThreadMeta } from '../shared/types';
import * as agentmodels from './agentmodels';
import * as free from './free';
import * as store from './store';

/** `pid::model` → when it may be tried again. Kept in memory: a restart tries everything again. */
const rests = new Map<string, number>();
/** Free-limit refusals per agent, to tell one model's limit from the agent's whole free allowance. */
const strikes = new Map<string, number[]>();

/** A short wait between requests: OpenCode was retrying it. */
export const SHORT_MS = 2 * 60_000;
/** A limit that did not say when it resets. */
export const LONG_MS = 30 * 60_000;

export function rest(key: string, ms: number): void {
  rests.set(key, Date.now() + ms);
}

export function resting(key: string, now = Date.now()): boolean {
  return (rests.get(key) ?? 0) > now;
}

const agentFree = (pid: string): string[] => agentmodels.known(pid).filter((m) => m.free).map((m) => m.value);

/** The model an agent's thread is really on: its pick, else the session's current one (the agent's own pick). */
export function liveModel(meta: ThreadMeta): string {
  if (store.provider(meta.provider ?? 'claude')?.kind !== 'acp') return meta.model;
  const o = meta.agent?.options.find((x) => x.category === 'model') ?? meta.agent?.options.find((x) => x.id === 'model');
  return o?.value || meta.model || '';
}

/** Is this `pid`, `model` a free one: the app's free models, or an agent model marked free. */
export function isFree(pid: string, model: string): boolean {
  const p = store.provider(pid);
  if (!p?.enabled) return false;
  if (pid === 'free') return true;
  return p.kind === 'acp' && !!model && agentFree(pid).includes(model);
}

/**
 * Zen refused for its free allowance: the second refusal from the same agent within five minutes means the allowance
 * is the agent's, not one model's, so all of its free models rest. Whether Zen counts it per model is not documented.
 */
export function freeLimit(pid: string, ms: number): void {
  const now = Date.now();
  const recent = (strikes.get(pid) ?? []).filter((t) => now - t < 5 * 60_000);
  recent.push(now);
  strikes.set(pid, recent);
  if (recent.length >= 2) for (const m of agentFree(pid)) rest(`${pid}::${m}`, ms);
}

/**
 * The next free model for this thread, or null. `done` holds what this outage already tried. `agentsOk`: the thread
 * may move to an agent (not Kip, a side chat, a reviewer or an automation run: runner.ts nextBackup).
 */
export function next(meta: ThreadMeta, done: Set<string>, agentsOk: boolean): string | null {
  const pid = meta.provider ?? 'claude';
  const model = liveModel(meta);
  if (!isFree(pid, model)) return null;
  const now = Date.now();
  const open = (k: string): boolean => !done.has(k) && !resting(k, now);
  const out: string[] = [];
  const p = store.provider(pid);
  // 1. The same agent's other free models: the same session goes on.
  if (p?.kind === 'acp') for (const m of agentFree(pid)) if (m !== model) out.push(`${pid}::${m}`);
  // 2. The app's own free models, while any of them is awake. Their router rotates between them by itself.
  if (store.provider('free')?.enabled && free.awake(now) > 0 && !(pid === 'free' && model === 'auto')) out.push('free::auto');
  // 3. Other agents' free models (they take the conversation over as a transcript).
  if (agentsOk)
    for (const q of store.providers())
      if (q.kind === 'acp' && q.enabled && q.command && q.id !== pid) for (const m of agentFree(q.id)) out.push(`${q.id}::${m}`);
  return out.find(open) ?? null;
}
