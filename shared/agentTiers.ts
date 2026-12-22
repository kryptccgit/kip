import { levelIn } from './modelNames';
import { DEFAULT_ROUTING, TIERS, type AgentGuess, type PricedModel, type RoutingSettings, type Tier } from './types';

/** Enough of a provider to recognise the agent behind it. */
export interface AgentLike {
  id: string;
  kind?: string;
  command?: string;
  args?: string[];
}
interface Choice {
  value: string;
  name: string;
}

/**
 * Codex's reasoning level per tier: the level Codex itself starts each family at (its model list's
 * `default_reasoning_level`: low for Astra and Sol, medium for Luna), not the efforts tuned for Claude. A trial on
 * 2026-12-18 (three harder tasks from bench/, one run each, plain `codex exec`) had Sol cost $0.05 to $0.08 a task at
 * low, $0.06 to $0.14 at medium and $0.13 to $0.27 at high, against $0.12 to $0.30 for Astra at low: at high, Sol
 * costs about what Astra does, so Claude's "high for everyday work" would undo the saving. Passes in that trial: Sol
 * at low 2 of 3, at medium 1 of 3, at high 2 of 2, Astra at low 1 of 2. Too few runs to rank them.
 */
const CODEX_EFFORT: Record<Tier, string> = { small: 'medium', normal: 'low', hard: 'low' };

export const isCodex = (p: AgentLike | undefined): boolean => !!p && p.kind === 'acp' && (p.id === 'codex' || /codex-acp/.test([p.command ?? '', ...(p.args ?? [])].join(' ')));

/**
 * Agents whose model families the app knows, so Auto can sort messages onto them with nothing set up. The tiers are
 * found in the agent's own model list by family name, never by version, and the first match wins: the list comes
 * newest first, so a new version is picked up by itself.
 *
 * Codex (read from its own model list and descriptions on 2026-12-18, codex 0.178.0): Astra is "our most capable"
 * model and its default, Sol the "fast, go-to model for coding and everyday work", Luna the "fast and affordable model
 * for easier tasks". Codex's rate card charges Sol a quarter of Astra's credits and Luna an eightieth.
 */
const FAMILIES: Array<{ is: (p: AgentLike | undefined) => boolean; tiers: Record<Tier, RegExp>; effort: Record<Tier, string> }> = [
  { is: isCodex, tiers: { small: /-luna$/i, normal: /-sol$/i, hard: /-astra$/i }, effort: CODEX_EFFORT },
];

const known = (p: AgentLike | undefined): (typeof FAMILIES)[number] | undefined => FAMILIES.find((f) => f.is(p));
const family = (p: AgentLike | undefined): Record<Tier, RegExp> | undefined => known(p)?.tiers;

/** The agent's own reasoning level for a tier: the person's pick, else the built-in one for an agent the app knows. */
export function effortFor(r: RoutingSettings | undefined, p: AgentLike | undefined, tier: Tier, guess?: AgentGuess): string | undefined {
  return r?.agentEffort?.[p?.id ?? '']?.[tier] || known(p)?.effort[tier] || guess?.effort?.[tier];
}
/** The built-in reasoning levels for an agent the app knows. */
export const builtinEffort = (p: AgentLike | undefined): Partial<Record<Tier, string>> => known(p)?.effort ?? {};

/** One figure to sort by: a coding turn reads about three tokens for each one it writes at these prices' ratio. */
const blend = (m: PricedModel): number => (m.input * 3 + m.output) / 4;

/**
 * An agent's tiers from what its models cost, for an agent the app knows nothing about: no names, so a new model or a
 * new agent is sorted by itself once the public price list (`electron/prices.ts`, read daily) carries it.
 *
 * Hard is the newest model in the top price band (at least half the dearest), so an older model that costs more than
 * its successor is passed over. Everyday is the newest at a half to an eighth of that price: the step Sonnet is under
 * Opus and Sol under Astra. With nothing in that band everyday stays on the hard model, because the only cheaper ones
 * are small models. Quick is the newest at no more than twice the cheapest price and under half of everyday's.
 * "Newest" is the price list's own date for the model, and the agent's order where it has none.
 * Nothing is returned when fewer than two models have a price or they all cost about the same.
 */
export function tiersByPrice(list: PricedModel[] | undefined, choices?: Choice[]): Partial<Record<Tier, string>> {
  const offered = (list ?? []).filter((m) => blend(m) > 0 && (!choices?.length || choices.some((c) => c.value === m.value)));
  if (offered.length < 2) return {};
  const at = offered.map((m, i) => ({ v: m.value, p: blend(m), born: m.created ?? 0, i }));
  const max = Math.max(...at.map((m) => m.p));
  const min = Math.min(...at.map((m) => m.p));
  if (max < min * 2) return {};
  // Newest first; the agent's own order settles a tie and stands in where the list has no dates.
  // One model listed once per thinking level ("sol-low", "sol-high"): the level that suits the tier.
  const fit = (v: string, order: string[]): number => (order.indexOf(levelIn(v)) + order.length + 1) % (order.length + 1);
  const newest = (xs: typeof at, order: string[]): (typeof at)[number] | undefined => [...xs].sort((a, b) => b.born - a.born || fit(a.v, order) - fit(b.v, order) || a.i - b.i)[0];
  const hard = newest(at.filter((m) => m.p >= max / 2), ['high', '', 'medium', 'xhigh', 'max'])!;
  const normal = newest(at.filter((m) => m.p <= hard.p / 2 && m.p >= hard.p / 8), ['', 'medium', 'high', 'low']) ?? hard;
  const small = newest(at.filter((m) => m.p <= min * 2 && m.p < normal.p / 2), ['low', '', 'minimal', 'medium']) ?? normal;
  return { small: small.v, normal: normal.v, hard: hard.v };
}

/** The tiers the family names give for this agent. Empty for an agent the app doesn't know, or before its list is known. */
function familyTiers(p: AgentLike | undefined, choices: Choice[] | undefined): Partial<Record<Tier, string>> {
  const f = family(p);
  const out: Partial<Record<Tier, string>> = {};
  if (!f || !choices?.length) return out;
  for (const t of Object.keys(f) as Tier[]) {
    const hit = choices.find((c) => f[t].test(c.value));
    if (hit) out[t] = hit.value;
  }
  return out;
}

/** Sorting by price is on unless the person turned it off. */
const byPrice = (r: RoutingSettings | undefined): boolean => r?.byPrice !== false;

/**
 * The tiers the app works out by itself for this agent: by what its models cost when their prices are known
 * (`priced`, kept in settings by `route.learn`), else by family name for an agent the app knows. Where both exist the
 * family names fill a tier the prices left empty.
 */
export function builtinTiers(p: AgentLike | undefined, choices: Choice[] | undefined, priced?: PricedModel[], r?: RoutingSettings, guess?: AgentGuess): Partial<Record<Tier, string>> {
  const sure = { ...familyTiers(p, choices), ...(byPrice(r) ? tiersByPrice(priced, choices) : {}) };
  if (Object.keys(sure).length || !guess || !byPrice(r)) return sure;
  // Only as a whole: half a guess would leave a tier to its neighbour.
  return Object.values(guess.tiers).every((v) => !choices?.length || choices.some((c) => c.value === v)) ? guess.tiers : {};
}
/** Where a built-in tier came from, for the Auto page's label. */
export const builtinSource = (p: AgentLike | undefined, choices: Choice[] | undefined, priced: PricedModel[] | undefined, r: RoutingSettings | undefined, tier: Tier): 'price' | 'name' | 'guess' =>
  byPrice(r) && tiersByPrice(priced, choices)[tier] ? 'price' : familyTiers(p, choices)[tier] ? 'name' : 'guess';

/** The tiers Auto uses for an agent: the person's own pick per tier, and the built-in one where they picked nothing. */
export function tiersFor(r: RoutingSettings | undefined, p: AgentLike | undefined, choices: Choice[] | undefined, priced?: PricedModel[], guess?: AgentGuess): Partial<Record<Tier, string>> {
  const mine = Object.fromEntries(Object.entries(r?.agents?.[p?.id ?? ''] ?? {}).filter(([, v]) => !!v));
  return { ...builtinTiers(p, choices, priced, r, guess), ...mine };
}

/** Can Auto sort this agent's messages at all: the person picked a model for some tier, the app knows its families, or its models' prices are known and differ. */
export const routable = (r: RoutingSettings | undefined, p: AgentLike | undefined, priced?: PricedModel[], guess?: AgentGuess): boolean =>
  !!p && (Object.values(r?.agents?.[p.id] ?? {}).some(Boolean) || !!family(p) || (byPrice(r) && (!!guess || Object.keys(tiersByPrice(priced)).length > 0)));

/** What makers call their small models. A word of its own in the name: "gemini" is not "mini". */
const SMALL = /(?:^|[^a-z])(?:mini|nano|flash|lite|haiku|luna|small|tiny)(?![a-z])/i;
const AUTO = /^auto\b/i;

/**
 * The models Auto may move a thread between by itself: from a free model only to free ones, and inside an agent that
 * is signed in to several services (OpenCode names them `service/model`) only on the service the thread is on.
 */
export function near<T extends { value: string; free?: boolean }>(models: T[], current: string | undefined): T[] {
  const at = models.find((m) => m.value === current);
  if (!at) return models;
  const service = /^([^/]+)\//.exec(at.value)?.[1];
  return models.filter((m) => (!at.free || m.free) && (!service || m.value.startsWith(`${service}/`)));
}

/**
 * For an agent whose prices say nothing (not on the list, or all the same). Quick messages go to a model that calls
 * itself small, and the rest stays on the model the agent is on, which may be its own auto. With no such model the
 * thinking level is sorted instead: low for quick, high for hard, and everyday work where the agent had it. Null when
 * there is nothing to sort by.
 */
export function guess(models: Choice[], current: string, levels?: { value: string; choices: Choice[] }): AgentGuess | null {
  const real = models.filter((m) => !AUTO.test(m.value) && !AUTO.test(m.name));
  const isSmall = (m: Choice): boolean => SMALL.test(m.value) || SMALL.test(m.name);
  const small = real.find(isSmall);
  const at = models.find((m) => m.value === current);
  const big = at && !isSmall(at) ? at : real.find((m) => !isSmall(m));
  if (small && big) return { tiers: { small: small.value, normal: at && isSmall(at) ? at.value : big.value, hard: big.value } };
  const level = (name: string): string | undefined => levels?.choices.find((c) => c.value.toLowerCase() === name || c.name.toLowerCase() === name)?.value;
  const low = level('low');
  const high = level('high');
  if (!at || !levels || !low || !high) return null;
  const rank = (v: string): number => levels.choices.findIndex((c) => c.value === v);
  const over = /^(xhigh|extra|extra high|max)$/i.test(levels.value) && rank(levels.value) >= 0;
  return { tiers: {}, effort: { small: low, normal: levels.value || level('medium') || high, hard: over ? levels.value : high } };
}
// ── A model server's own tiers ────────────────────────────────────────────

export interface ServiceLike extends AgentLike {
  local?: boolean;
  enabled?: boolean;
  models?: string[];
  /** Models the server said cannot call tools (ProviderConfig). */
  noTools?: string[];
}
/** Billions of parameters, when the name says ("qwen3-coder:30b", "Llama-3.3-70B-Instruct"). The first figure: "30b-a3b" is a 30b model. */
export function sizeOfModel(name: string): number | null {
  const m = /(?:^|[^a-z0-9.])(\d+(?:\.\d+)?)b(?![a-z0-9])/i.exec(name);
  return m ? Number(m[1]) : null;
}
const NOT_CHAT = /embed|rerank|whisper|tts|moderation|dall-e|transcri|image/i;

/**
 * What Auto uses on a model server (OpenAI, OpenRouter, Ollama...) when the person set nothing up: only that server's
 * own models, the ones in its menu, so Auto never spends on another account by itself. Sorted by list price when the
 * prices are known. Else by the size in the names, a first guess until it is tuned: hard and everyday work on the
 * largest, quick messages on the largest that is at most half of it. Free models are left to their own rotation.
 */
export function serviceTiers(p: ServiceLike | undefined, priced?: PricedModel[], r?: RoutingSettings): { tiers: Partial<Record<Tier, string>>; by?: 'price' | 'size' } {
  if (!p || p.kind !== 'endpoint' || p.id === 'free' || p.enabled === false) return { tiers: {} };
  const models = (p.models ?? []).filter((m) => m !== 'auto' && !NOT_CHAT.test(m));
  if (!p.local && byPrice(r)) {
    const tiers = tiersByPrice(priced, models.map((m) => ({ value: m, name: m })));
    if (Object.keys(tiers).length) return { tiers, by: 'price' };
  }
  const sized = models.map((m) => ({ m, b: sizeOfModel(m) })).filter((x): x is { m: string; b: number } => !!x.b).sort((a, b) => b.b - a.b);
  const small = sized.find((x) => x.b <= sized[0].b / 2);
  return small ? { tiers: { small: small.m, normal: sized[0].m, hard: sized[0].m }, by: 'size' } : { tiers: {} };
}

/** Every tier names Claude's models only: as shipped, or with a newer Claude switched in. */
export const onlyClaude = (r: Pick<RoutingSettings, 'tiers'>): boolean => TIERS.every((t) => (r.tiers?.[t] ?? []).every((k) => k.startsWith('claude::') || !k.includes('::')));

/**
 * A model server (or the free models) Auto has nothing to sort on: it has no tiers of its own and every tier is a Claude
 * model. Moving such a thread by itself would send it to another account, often off this computer.
 */
export const nothingToSort = (p: ServiceLike | undefined, priced: PricedModel[] | undefined, r: RoutingSettings): boolean => p?.kind === 'endpoint' && onlyClaude(r) && !serviceTiers(p, priced, r).tiers.normal;

/** Auto's own sorting of this server would use a model that cannot call tools. The default picked there can (firstModel). */
const mutePick = (p: ServiceLike | undefined, priced: PricedModel[] | undefined, r: RoutingSettings): boolean => !!p?.noTools?.length && onlyClaude(r) && Object.values(serviceTiers(p, priced, r).tiers).some((m) => p.noTools!.includes(m));

/**
 * Does a new thread on this one start on Auto: it is on for new threads, and Auto has models to choose between there.
 * An agent needs tiers of its own; free models and a server with nothing to sort would only be moved to Claude.
 * So picking any of them as the default leaves `newThreads` alone: back on Claude or an agent, Auto is as it was.
 */
export const startsOnAuto = (s: { routing: RoutingSettings; pricedModels?: Record<string, PricedModel[]>; agentGuess?: Record<string, AgentGuess> }, p: ServiceLike | undefined): boolean =>
  !!s.routing?.enabled && !!s.routing.newThreads && (p?.kind === 'acp' ? routable(s.routing, p, s.pricedModels?.[p.id], s.agentGuess?.[p.id]) : !nothingToSort(p, s.pricedModels?.[p?.id ?? ''], s.routing) && !mutePick(p, s.pricedModels?.[p?.id ?? ''], s.routing));

/** The models of a server that can hold a conversation. LM Studio lists an embedding model of its own beside them. */
export const canChat = (model: string): boolean => !/embed|rerank|(^|\/)bge-|all-minilm/i.test(model);

/** Auto's tiers as the app ships them: nobody has picked any. */
export const untouched = (r: Pick<RoutingSettings, 'tiers'>): boolean => TIERS.every((t) => JSON.stringify(r.tiers[t]) === JSON.stringify(DEFAULT_ROUTING.tiers[t]));
