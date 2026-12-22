import { MODELS, TIERS, claudeLabel, claudeVersion, modelNewer, modelVersion, type NewModel, type ProviderConfig, type Settings } from '../shared/types';
import * as acp from './acp';
import * as agentmodels from './agentmodels';
import * as prices from './prices';
import * as providers from './providers';
import * as runner from './runner';
import * as store from './store';

// New models on every agent and server, without waiting for a new build of this app. At start and once a day each
// source's own list is read again, the way it already gives it:
// - Claude: the engine is asked which models it offers (runner.engineModels: no model turn, nothing spent). One the
//   app's list (MODELS) lacks goes into the Claude menu, named from its id.
// - An agent (Codex, OpenCode, Antigravity...): its list is what it last handed over (agentmodels.ts). A list older
//   than a day is asked for again the way Test does (acp.test: an empty session, no message, nothing spent).
// - A model server (Ollama, LM Studio, a hosted one): its models address is read again (providers.probe).
// The menus take each list as it comes. The note is for a later version of a family the person runs on that same
// agent or server (gpt-5.6 after gpt-5.5 on Codex, qwen3.5 after qwen3 on Ollama), read from the names
// (modelVersion); or, where the person lets the agent pick its own model, a later version of a family the agent
// already had. It has Switch (put it where the older one is: the default, Kip, Auto's tiers; threads keep their
// model), Tune (the usage scan on it, since a tuned preset is per model) and Not now. Nothing switches by itself: a
// new model can need an account change first (Opus 5.6 needs 30-day retention, and Enterprise admins turn new models on).
// Claude only: when the public price list (prices.ts) has a later Claude than the engine offers, the note says an app
// update brings it, since the engine's list is built into the engine.
// The first look at a source only takes note of what is there: the note is for models that come out later.

const DAY = 86_400_000;
const MAX_NOTES = 6;
let at = 0;
let busy: Promise<boolean> | null = null;

/** The app's own Claude list has it (with or without a date behind). */
const own = (id: string): boolean => MODELS.some((m) => m.id === id || m.id === id.replace(/-\d{8}$/, ''));

/** The seen record, by provider. A record of Claude's alone (a list, from an earlier build) reads as Claude's. */
function seenAll(s: Settings): Record<string, string[]> {
  const v = s.modelsSeen as unknown;
  if (Array.isArray(v)) return { claude: v as string[] };
  return { ...((v as Record<string, string[]> | undefined) ?? {}) };
}

/** The models the person runs on one provider: the default, Kip's, Auto's tiers. '' where the agent picks its own. */
function inUse(s: Settings, pid: string): string[] {
  const out: string[] = [];
  if ((s.defaultProvider || 'claude') === pid) out.push(s.defaultModel ?? '');
  if (s.kipProvider === pid) out.push(s.kipModel ?? '');
  for (const t of TIERS) for (const k of s.routing?.tiers?.[t] ?? []) if (k.startsWith(`${pid}::`)) out.push(k.slice(pid.length + 2));
  return [...new Set(out)];
}

const labelOf = (p: ProviderConfig, id: string): string => (p.kind === 'claude' ? claudeLabel(id) : p.kind === 'acp' ? (agentmodels.known(p.id).find((m) => m.value === id)?.name ?? id) : id);

/** Each source's list now, read again where it is due. A source that gave nothing (off, signed out, not running) is left out. */
async function lists(force: boolean): Promise<Map<string, string[]>> {
  const out = new Map<string, string[]>();
  for (const p of store.providers()) {
    if (!p.enabled || p.id === 'free') continue;
    try {
      if (p.kind === 'claude') {
        if (store.settings().claudeOut) continue;
        const list = await runner.engineModels().catch(() => null);
        const ids = [...new Set((list ?? []).filter((m) => m.value !== 'default').map((m) => m.resolvedModel || m.value))].filter((id) => !!claudeVersion(id));
        if (ids.length) out.set(p.id, ids);
      } else if (p.kind === 'acp') {
        // Only an agent that has handed a list over before: the first one comes from the start-up look or a thread.
        const had = store.settings().agentModels?.[p.id];
        if (!p.command || !had?.models.length) continue;
        if (force || Date.now() - (had.at ?? 0) > DAY) await acp.test(p.id).catch(() => undefined);
        const ids = agentmodels.known(p.id).map((m) => m.value);
        if (ids.length) out.set(p.id, ids);
      } else if (p.kind === 'endpoint') {
        const r = await providers.probe(p);
        if (!r.ok || !r.models.length) continue;
        store.saveProvider(providers.withProbe(store.provider(p.id) ?? p, r.models));
        out.set(p.id, r.models);
      }
    } catch {
      /* this source is asked again tomorrow */
    }
  }
  return out;
}

/** What to tell for one source, if anything. */
function notesFor(s: Settings, p: ProviderConfig, ids: string[], seen: string[]): NewModel[] {
  const notes: NewModel[] = [];
  const use = inUse(s, p.id);
  for (const id of ids.filter((x) => !seen.includes(x))) {
    if (!modelVersion(id)) continue;
    // The newest of its family on this source, and later than one it had before: a new version, not just a new name.
    if (ids.some((x) => modelNewer(x, id) > 0)) continue;
    if (!seen.some((x) => modelNewer(id, x) > 0)) continue;
    const replaces = use.filter((u) => u && modelNewer(id, u) > 0);
    // Told when it replaces one the person runs, or when they run this source and let it pick its own model.
    if (replaces.length || use.includes('')) notes.push({ provider: p.id, providerName: p.name, id, label: labelOf(p, id), replaces, at: Date.now() });
  }
  return notes;
}

/** Claude only: a later Claude on the public list than the engine offers, for a family the person runs. */
function behindNote(s: Settings, ids: string[], seen: string[]): NewModel | null {
  const use = inUse(s, 'claude');
  for (const name of prices.claudeListed()) {
    const id = name.replace(/\./g, '-');
    const fam = claudeVersion(id) && modelVersion(id)?.family;
    if (!fam || seen.includes(`list:${id}`) || ids.includes(id)) continue;
    const mine = ids.filter((x) => modelVersion(x)?.family === fam);
    if (!mine.length || mine.some((x) => modelNewer(x, id) >= 0)) continue;
    const replaces = use.filter((u) => u && modelNewer(id, u) > 0);
    if (replaces.length) return { provider: 'claude', providerName: 'Claude', id, label: claudeLabel(id), replaces, behind: true, at: Date.now() };
  }
  return null;
}

/**
 * Read every source again, at most once a day unless forced (the person pressed Look now, or Claude's engine changed).
 * True when a menu or a note changed, for the caller to send settings and providers to the window.
 */
export function check(force = false): Promise<boolean> {
  if (busy) return busy;
  if (!force && at && Date.now() - at < DAY) return Promise.resolve(false);
  busy = (async () => {
    at = Date.now();
    const got = await lists(force);
    if (got.has('claude')) await prices.fetchList().catch(() => undefined);
    const s = store.settings();
    const seen = seenAll(s);
    let notes = [...(s.newModels ?? [])];
    let changed = false;
    for (const [pid, ids] of got) {
      const p = store.provider(pid);
      if (!p) continue;
      const had = seen[pid];
      // Claude: into the menu, when the app's list lacks it and the person has not taken it out before.
      if (p.kind === 'claude') {
        const add = ids.filter((id) => !own(id) && !(p.models ?? []).includes(id) && !had?.includes(id));
        if (add.length) {
          store.saveProvider({ ...p, models: [...(p.models ?? []), ...add] });
          changed = true;
        }
      }
      const fresh: NewModel[] = had ? notesFor(s, p, ids, had) : [];
      const late = had && p.kind === 'claude' ? behindNote(s, ids, had) : null;
      if (late) fresh.push(late);
      // A Claude note that was "behind" and the engine now offers: it can be switched to.
      notes = notes.map((n) => (n.provider === pid && n.behind && ids.includes(n.id) ? { ...n, behind: undefined } : n));
      // A later note for the same family on the same source takes the earlier one's place.
      for (const n of fresh) notes = [n, ...notes.filter((x) => !(x.provider === pid && (x.id === n.id || modelNewer(n.id, x.id) > 0)))];
      const next = [...new Set([...(had ?? []), ...ids, ...fresh.filter((n) => n.behind).map((n) => `list:${n.id}`)])];
      if (!had || next.length !== had.length) {
        seen[pid] = next;
        changed = true;
      }
    }
    notes = notes.slice(0, MAX_NOTES);
    if (changed || JSON.stringify(notes) !== JSON.stringify(s.newModels ?? [])) {
      store.saveSettings({ modelsSeen: seen, newModels: notes });
      changed = true;
    }
    return changed;
  })().finally(() => (busy = null));
  return busy;
}

/** Switch: the new model in place of the older ones of its family on that source, in the default, Kip and Auto. Threads keep theirs. */
export function switchTo(pid: string, id: string): Settings {
  const s = store.settings();
  const n = (s.newModels ?? []).find((x) => x.provider === pid && x.id === id);
  if (!n || n.behind) return s;
  const older = (m: string | undefined): boolean => !!m && modelNewer(id, m) > 0;
  const patch: Partial<Settings> = { newModels: (s.newModels ?? []).filter((x) => x !== n) };
  if ((s.defaultProvider || 'claude') === pid && older(s.defaultModel)) patch.defaultModel = id;
  if (s.kipProvider === pid && older(s.kipModel)) patch.kipModel = id;
  if (s.routing?.tiers) {
    const tiers = { ...s.routing.tiers };
    const mine = (k: string): boolean => k.startsWith(`${pid}::`) && older(k.slice(pid.length + 2));
    for (const t of TIERS) if (tiers[t]?.some(mine)) tiers[t] = [...new Set(tiers[t].map((k) => (mine(k) ? `${pid}::${id}` : k)))];
    patch.routing = { ...s.routing, tiers };
  }
  // A server whose menu is a pick of its models: the new one joins it.
  const p = store.provider(pid);
  if (p?.kind === 'endpoint' && !(p.models ?? []).includes(id)) store.saveProvider({ ...p, models: [...(p.models ?? []), id] });
  return store.saveSettings(patch);
}

/** Not now: that note goes, and its model is not told again. */
export function dismiss(pid: string, id: string): Settings {
  const s = store.settings();
  return store.saveSettings({ newModels: (s.newModels ?? []).filter((x) => !(x.provider === pid && x.id === id)) });
}
