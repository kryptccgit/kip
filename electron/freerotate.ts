// Free model rotation (asked for on 2026-12-21: "we need auto rotation, including with our free models we have in too.
// free model auto rotation is huge"). A thread on a free model that runs out moves to another free model by itself,
// and never to a paid one:
//   1. another free model of the same agent (OpenCode's free models), in the same session: the agent switches model;
//   2. the app's own free models (`free::auto`, the router in free.ts that rotates through the gateways itself);
//   3. another agent's free models (from free::auto, or from an agent whose free models are all resting).
// After that the person's own backups (settings.failover) as before. runner.ts nextBackup asks `next`.
// Then a model on the person's own computer, which has no limit (`local`). With none of those the thread waits and
// looks again by itself when the first free model wakes (`wake`, runner.ts outOfQuota).
//
// What real OpenCode 2.6.5 does (run on 2026-12-21 against a local stand-in for its free service, nothing sent out):
// - Zen's free allowance used up (429, FreeUsageLimitError): `session/prompt` fails at once with "Internal error: Free
//   usage limit reached. Connect a provider or subscribe to OpenCode Go to keep going, or switch models." Its
//   `data.errorName` is `provider.free-limit`.
// - Any other 429: OpenCode retries the same model by itself without end (10 tries in 65 s, retry-after honoured),
//   telling the client through `session_info_update` with `_meta["opencode/retry"]` ({attempt, nextRetryAt, error}).
//   acp.ts stops such a turn at the first of those when this module has somewhere to go, and treats it as a limit.
import type { OutWhy } from '../shared/out';
import type { ThreadMeta } from '../shared/types';
import { bigFirst, nextStop, onThisComputer, wakeAt, type FreeStop } from '../shared/freepick';
import * as agentmodels from './agentmodels';
import { isKilo } from './agentpaths';
import * as breaker from './breaker';
import * as free from './free';
import * as store from './store';

/** Free-limit refusals per agent and which model gave each, to tell one model's limit from the agent's whole free allowance. */
const strikes = new Map<string, Array<{ model: string; at: number }>>();

/** A free model ran out: it rests until then, or for a while when it did not say. A mark in the breaker that only rotation reads; a restart tries everything again. */
export function rest(key: string, why: OutWhy, until?: number | null): void {
  breaker.mark(key, why, until, { free: true });
}

/** The app's own free models are the router's to say: it rotates between them, so they rest only when all of them do. */
const routerRests = (now: number): boolean => (free.nextAwake(now) ?? Infinity) > now;

export function resting(key: string, now = Date.now()): boolean {
  return key.startsWith('free::') ? routerRests(now) : (breaker.markAt(key)?.until ?? 0) > now;
}

const agentFree = (pid: string): string[] => bigFirst(agentmodels.known(pid).filter((m) => m.free).map((m) => m.value));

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
 * Zen refused for its free allowance: two different models of one agent refused within five minutes mean the allowance is
 * the agent's, not one model's, so all of its free models rest (`whole`: it said so itself, as Kilo does). The same model
 * refusing two threads says nothing about the others. Whether Zen counts it per model is not documented.
 */
export function freeLimit(pid: string, model: string, whole = false): void {
  const now = Date.now();
  const recent = (strikes.get(pid) ?? []).filter((s) => now - s.at < 5 * 60_000);
  recent.push({ model, at: now });
  strikes.set(pid, recent);
  if (whole || new Set(recent.map((s) => s.model)).size >= 2) for (const m of agentFree(pid)) rest(`${pid}::${m}`, 'limit');
}

/** Everywhere this thread could go for free, in order, with when each may be tried again. */
function stops(meta: ThreadMeta, agentsOk: boolean, here: boolean): FreeStop[] {
  const pid = meta.provider ?? 'claude';
  const model = liveModel(meta);
  const out: FreeStop[] = [];
  // The router's own word for the app's free models; an account mark on them only holds unattended work.
  const add = (key: string, until?: number): void => void out.push({ key, until: until ?? breaker.markAt(key)?.until ?? 0 });
  const p = store.provider(pid);
  // The one it is on: only counted when asking when to look again.
  if (here && !(pid === 'free' && free.nextAwake() == null)) add(`${pid}::${model}`, pid === 'free' ? (free.nextAwake() ?? 0) : undefined);
  // 1. The same agent's other free models: the same session goes on.
  if (p?.kind === 'acp') for (const m of agentFree(pid)) if (m !== model) add(`${pid}::${m}`);
  // 2. The app's own free models, while any of them is awake. Their router rotates between them by itself.
  const router = store.provider('free')?.enabled ? free.nextAwake() : null;
  if (router != null && !(pid === 'free' && model === 'auto')) add('free::auto', router);
  // 3. Other agents' free models (they take the conversation over as a transcript). Kilo's last: Kilo Gateway, one of
  // the app's own services, draws on the same allowance.
  if (agentsOk)
    for (const q of [...store.providers()].sort((a, b) => Number(isKilo(a)) - Number(isKilo(b))))
      // Another account of the same service only where the person let work move between them.
      if (q.kind === 'acp' && q.enabled && q.command && q.id !== pid && !(p && breaker.apart(q.id, p.id)) && !breaker.accountHeld(q.id)) for (const m of agentFree(q.id)) add(`${q.id}::${m}`);
  return out;
}

/**
 * The next free model for this thread, or null. `done` holds what this outage already tried. `agentsOk`: the thread
 * may move to an agent (not Kip, a side chat, a reviewer or an automation run: runner.ts nextBackup).
 */
export function next(meta: ThreadMeta, done: Set<string>, agentsOk: boolean): string | null {
  if (!isFree(meta.provider ?? 'claude', liveModel(meta))) return null;
  return nextStop(stops(meta, agentsOk, false), done, Date.now());
}

/** Every free model is out: a model on this computer, which nobody limits. Null with none turned on. */
export const local = (done: Set<string>): string | null => onThisComputer(store.providers(), done);

/** Nowhere to go: the model it is on rests, and this is when the first of them all may be tried again. */
export function wake(meta: ThreadMeta, agentsOk: boolean): number | null {
  const pid = meta.provider ?? 'claude';
  const model = liveModel(meta);
  if (!isFree(pid, model)) return null;
  const key = `${pid}::${model}`;
  if (pid !== 'free' && !resting(key)) rest(key, 'limit');
  return wakeAt(stops(meta, agentsOk, true), Date.now());
}
