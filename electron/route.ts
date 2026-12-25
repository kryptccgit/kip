import { DEFAULT_CLAUDE, DEFAULT_ROUTING, KIP, TIERS, TIER_LABEL, type AgentState, type AgentGuess, type LimitInfo, type PricedModel, type RouteChoice, type RoutingSettings, type ThreadMeta, type Tier } from '../shared/types';
import { effortFor, guess, near, nothingToSort, onlyClaude, routable, serviceTiers, tiersFor, untouched } from '../shared/agentTiers';
import { headOf, modelFull, type Head } from '../shared/headroom';
import { plain } from '../shared/modelNames';
import * as agentmodels from './agentmodels';
import * as breaker from './breaker';
import * as journal from './journal';
import * as prices from './prices';
import * as store from './store';

// Auto model: before a message goes to Claude Code, sort it into a tier
// (Quick, Everyday, Hard) and send it to the first model of that tier that is
// on and not out. Only models and services the person linked, each within its
// own limits: nothing here rotates accounts or dodges a service's limits.
//
// Switching models throws the prompt cache away, so by default a warm
// conversation doesn't step down to a smaller model; it only steps up.

export interface RouteDeps {
  /** The newest readings of every AI's own limits. */
  rows(): LimitInfo[];
  /** The text model, for judge: 'model'. */
  judge(tid: string, system: string, prompt: string): Promise<string>;
  log(level: 'info' | 'warn' | 'error', msg: string): void;
}

let deps: RouteDeps;
export function init(d: RouteDeps): void {
  deps = d;
}

const rows = (): LimitInfo[] => deps?.rows() ?? [];
const head = (pid: string): Head => headOf(pid, rows(), Date.now());
/** A conversation under way holds its service until this share: moving it sends all of it to a cold cache, and leaving it to run out stops it in the middle of a task. */
const HOLD_AT = 95;

/** How long Claude's cache keeps a conversation, from the last turn's cache writes: an hour on a Claude plan, five minutes on most API keys. */
const cacheTtl = new Map<string, number>();
/** The same, per thread: a thread with a cache length of its own (Settings, Token use) differs from its service's usual. */
const threadTtl = new Map<string, number>();
export function sawCache(provider: string, ms: number, tid?: string, own = false): void {
  if (tid) threadTtl.set(tid, ms);
  // A length the app asked for says nothing about what the service does by itself.
  if (own) return;
  if (cacheTtl.get(provider) === ms) return;
  cacheTtl.set(provider, ms);
  deps?.log('info', `auto model: ${provider} keeps the prompt cache ${ms / 60_000} min`);
}
/** Before a turn has said: Claude Code caches an hour on a Claude plan login, five minutes with an API key. */
function guessTtl(provider: string): number {
  return provider === 'claude' && !process.env.ANTHROPIC_API_KEY && !process.env.ANTHROPIC_AUTH_TOKEN ? 60 * 60_000 : 5 * 60_000;
}
/** Inside this window after a turn the conversation is still cached (by the service it ran on), and a smaller model would start cold. */
function warmMs(c: RoutingSettings, meta: ThreadMeta): number {
  const provider = meta.provider ?? 'claude';
  return c.warmMinutes > 0 ? c.warmMinutes * 60_000 : (threadTtl.get(meta.id) ?? cacheTtl.get(provider) ?? guessTtl(provider));
}

/**
 * The model a thread's subagents run on (CLAUDE_CODE_SUBAGENT_MODEL), or null for the thread's own.
 * Only on Claude itself, and only downward: the cap tier's Claude model when the thread is on a bigger one.
 */
export function subagentModel(meta: ThreadMeta): string | null {
  const c = cfg();
  const cap = store.settingsFor(meta).routing.subagentTier ?? 'same';
  if (cap === 'same') return null;
  const pid = meta.provider ?? 'claude';
  if (store.provider(pid)?.kind !== 'claude') return null;
  const own = `${pid}::${meta.model}`;
  // A model in no tier (the person's own pick) counts as the biggest.
  const mine = TIERS.find((t) => c.tiers[t].includes(own)) ?? 'hard';
  if (rank(mine) <= rank(cap)) return null;
  const key = c.tiers[cap].find((k) => split(k).pid === pid && usable(k));
  return key && key !== own ? split(key).model : null;
}

/**
 * The model the web helper (Token use, Browse in a helper) runs on: the quick tier's model on Claude itself. On any
 * other service the helper stays on the thread's own model: what it saves there is the pages kept out of the thread.
 */
export function helperModel(meta: ThreadMeta): string | undefined {
  const pid = meta.provider ?? 'claude';
  if (store.provider(pid)?.kind !== 'claude') return undefined;
  const key = cfg().tiers.small.find((k) => split(k).pid === pid);
  return key ? split(key).model : undefined;
}

/**
 * Compacted since its last message was sorted. Staying put while warm saves a re-write of the whole conversation;
 * right after a compaction there is little to re-write, so that one message may step down. Without this a thread
 * that went up once never came back down.
 */
const justCompacted = (meta: ThreadMeta): boolean => !!meta.compactedAt && !!meta.route && meta.compactedAt > meta.route.at;

/** Settings with every field filled in (saved settings from an older version may lack some). */
export function cfg(): RoutingSettings {
  const r: Partial<RoutingSettings> = store.settings().routing ?? {};
  return {
    ...DEFAULT_ROUTING,
    ...r,
    tiers: { ...DEFAULT_ROUTING.tiers, ...(r.tiers ?? {}) },
    effort: { ...DEFAULT_ROUTING.effort, ...(r.effort ?? {}) },
    background: { ...DEFAULT_ROUTING.background, ...(r.background ?? {}) },
    limitGuard: { ...DEFAULT_ROUTING.limitGuard, ...(r.limitGuard ?? {}) },
  };
}

const rank = (t: Tier): number => TIERS.indexOf(t);

function split(k: string): { pid: string; model: string } {
  const i = k.indexOf('::');
  return i < 0 ? { pid: 'claude', model: k } : { pid: k.slice(0, i), model: k.slice(i + 2) };
}

/** Kip, his check-ins and briefs, teammates and side chats: work nobody watches message by message. */
export function isBackground(meta: ThreadMeta): boolean {
  return meta.projectId === KIP || !!meta.side || !!meta.crew;
}

/** An agent's model option: the one it marks as the model, else one with that id. */
export function modelOption(a: AgentState | undefined): AgentState['options'][number] | undefined {
  return a?.options.find((o) => o.category === 'model') ?? a?.options.find((o) => o.id === 'model');
}
/** An agent's reasoning option (ACP's thought_level category). */
export function thoughtOption(a: AgentState | undefined): AgentState['options'][number] | undefined {
  return a?.options.find((o) => o.category === 'thought_level');
}
/**
 * An agent's tiers (ACP), by its model option's values: the person's own picks, and for an agent the app knows (Codex)
 * the built-in ones from the models it offers (`shared/agentTiers.ts`). The built-in ones need the agent's list, so
 * pass its state once it has a session.
 */
export function agentTiers(pid: string, a?: AgentState): Partial<Record<Tier, string>> {
  const o = modelOption(a);
  const g = guessOf(pid);
  const free = new Set(agentmodels.known(pid).filter((m) => m.free).map((m) => m.value));
  const choices = o && near(o.choices.map((m) => ({ value: m.value, name: m.name, free: free.has(m.value) })), o.value);
  const tiers = tiersFor(cfg(), store.provider(pid), choices, store.settings().pricedModels?.[pid], g);
  // Sorted by thinking level: every tier is the model the thread is on.
  return !Object.keys(tiers).length && g?.effort && o ? { small: o.value, normal: o.value, hard: o.value } : tiers;
}
const guessOf = (pid: string): AgentGuess | undefined => store.settings().agentGuess?.[pid];

/** Keep what Auto can go by on this agent when its prices say nothing. True when it changed. */
function learnGuess(pid: string, a: AgentState): boolean {
  const o = modelOption(a)!;
  const had = guessOf(pid);
  const th = thoughtOption(a);
  const free = new Set(agentmodels.known(pid).filter((m) => m.free).map((m) => m.value));
  const next = guess(near(o.choices.map((m) => ({ ...m, free: free.has(m.value) })), o.value), o.value, th && { value: th.value, choices: th.choices });
  // Auto itself moves the model and the level, so the first reading stands while the agent still offers all of it.
  const offers = had && Object.values(had.tiers).every((v) => o.choices.some((c) => c.value === v)) && Object.values(had.effort ?? {}).every((v) => th?.choices.some((c) => c.value === v));
  if (offers && (!next || !!had.effort === !!next.effort)) return false;
  if (!had && !next) return false;
  const all = { ...(store.settings().agentGuess ?? {}) };
  if (next) all[pid] = next;
  else delete all[pid];
  store.saveSettings({ agentGuess: all });
  return true;
}

/**
 * An agent's model list was seen: look each model up in the public price list and keep what was found in settings
 * (`pricedModels`), which is what `tiersByPrice` sorts and what tells the window and new threads that this agent can
 * be put on Auto. Asks for the list when it is due and tries again once it is here. True when the settings changed.
 * A list that could not be read never wipes what an earlier one gave.
 */
export function learn(pid: string, a: AgentState | undefined, again?: () => void): boolean {
  const choices = modelOption(a)?.choices;
  if (!choices?.length || !isAgent(pid)) return false;
  const guessed = learnGuess(pid, a!);
  prices.warm(pid);
  if (again) void prices.ready().then(() => learn(pid, a) && again());
  if (!prices.listAt()) return guessed;
  const next: PricedModel[] = [];
  for (const c of choices) {
    const e = prices.forSorting(c.value) ?? prices.forSorting(c.name);
    if (e && e.input + e.output > 0) next.push({ value: c.value, input: e.input, output: e.output, ...(e.created ? { created: e.created } : {}) });
  }
  const s = store.settings();
  const had = s.pricedModels?.[pid] ?? [];
  if (JSON.stringify(had) === JSON.stringify(next) && (s.pricesAt ?? 0) >= prices.listAt()) return guessed;
  const all = { ...(s.pricedModels ?? {}) };
  if (next.length) all[pid] = next;
  else delete all[pid];
  store.saveSettings({ pricedModels: all, pricesAt: prices.listAt() });
  return true;
}
const isAgent = (pid: string): boolean => store.provider(pid)?.kind === 'acp';

/**
 * The same for the hosted model servers: what the models in their menus cost, the person's own prices first, so Auto
 * can sort a server's models with nothing set up. Only the public list is read; nothing of the person's is sent.
 * True when the settings changed; `again` is called when they changed later, once the list was in.
 */
export function learnServices(again?: () => void): boolean {
  const all = { ...(store.settings().pricedModels ?? {}) };
  let changed = false;
  for (const p of store.providers()) {
    if (p.kind !== 'endpoint' || p.local || p.id === 'free' || !p.enabled || (p.models?.length ?? 0) < 2) continue;
    prices.warm(p.id);
    const next: PricedModel[] = [];
    for (const m of p.models!) {
      const listed = prices.estimate(m);
      const e = prices.of(p.id, m) ?? listed;
      if (e && e.input + e.output > 0) next.push({ value: m, input: e.input, output: e.output, ...(listed?.created ? { created: listed.created } : {}) });
    }
    if (!next.length || JSON.stringify(all[p.id] ?? []) === JSON.stringify(next)) continue;
    all[p.id] = next;
    changed = true;
  }
  if (changed) store.saveSettings({ pricedModels: all });
  if (again) void prices.ready().then(() => learnServices() && again());
  return changed;
}

/** A model server's own tiers, as `provider::model` lists. Null when it has none. */
function own(pid: string): RoutingSettings['tiers'] | null {
  const { tiers } = serviceTiers(store.provider(pid), store.settings().pricedModels?.[pid], cfg());
  if (!tiers.normal) return null;
  return Object.fromEntries(TIERS.map((t) => [t, tiers[t] ? [`${pid}::${tiers[t]}`] : []])) as RoutingSettings['tiers'];
}

/**
 * The tiers in play for a thread on this provider. The person's own always win. While they have picked none, or none
 * of theirs can answer, a thread on a model server is sorted inside that server; the shipped tiers are all Claude,
 * and did nothing for somebody without it.
 */
export function tiersOn(pid: string): RoutingSettings['tiers'] {
  const c = cfg();
  if (!untouched(c) && TIERS.some((t) => c.tiers[t].some(usable))) return c.tiers;
  const mine = own(pid);
  // What was there stays behind, as with any pick.
  return mine ? (Object.fromEntries(TIERS.map((t) => [t, [...mine[t], ...c.tiers[t]]])) as RoutingSettings['tiers']) : c.tiers;
}

/**
 * A thread on a model server or the free models that Auto may sort only inside that server: nobody put it on Auto, and
 * every tier is a Claude model, so the only place to move it would be another account, often off this computer.
 */
const keptHome = (meta: ThreadMeta, c: RoutingSettings): boolean => meta.auto !== true && store.provider(meta.provider ?? 'claude')?.kind === 'endpoint' && onlyClaude(c);

/** Does this thread's next message get routed? */
export function wants(meta: ThreadMeta): boolean {
  const c = cfg();
  // The usage scan tries Auto also when it is not offered yet: that is how it finds out whether to turn it on.
  if (!c.enabled && !(meta.scan && meta.auto)) return false;
  // Another agent (Codex, Gemini CLI...): only within its own models, and only when there are tiers for it: the person's picks, its models' prices, or family names the app knows.
  const pid = meta.provider ?? 'claude';
  if (isAgent(pid) && !routable(c, store.provider(pid), store.settings().pricedModels?.[pid], guessOf(pid))) return false;
  if (meta.auto === true) return true;
  if (meta.auto === false) return false;
  if (nothingToSort(store.provider(pid), store.settings().pricedModels?.[pid], c)) return false;
  return c.background.on && isBackground(meta);
}

/**
 * Would Auto keep a small task on this AI? An agent: when it has tiers (the only case the usage scan asks about now). Anything else: when the quick and the everyday
 * tier both start with a model of this provider. The usage scan tries Auto only then, so it never spends on another
 * service than the one it was pointed at.
 */
export function staysOn(pid: string): boolean {
  const c = cfg();
  const p = store.provider(pid);
  if (!p?.enabled) return false;
  if (p.kind === 'acp') return routable(c, p, store.settings().pricedModels?.[pid], guessOf(pid));
  return (['small', 'normal'] as const).every((t) => {
    const k = c.tiers[t].find(usable);
    return !!k && split(k).pid === pid;
  });
}

/** What an Auto turn is measured against on the usage page: the model the person would have used without it. */
export function baseline(): string {
  const s = store.settings();
  if ((s.defaultProvider ?? 'claude') === 'claude' && s.defaultModel) return s.defaultModel;
  const hard = cfg().tiers.hard.map(split).find((k) => k.pid === 'claude');
  return hard?.model ?? DEFAULT_CLAUDE;
}

/** Whether Auto has any model it could send to now (Claude Code and model-server tiers; not agents, which route inside their own models). */
export const anyUsable = (pid = 'claude'): boolean => TIERS.some((t) => tiersOn(pid)[t].some(usable));

export function usable(key: string): boolean {
  const { pid, model } = split(key);
  const p = store.provider(pid);
  // Nobody signed in to Claude here: its models would only answer "Not logged in", so the thread keeps its own.
  if (p?.kind === 'claude' && store.settings().claudeOut) return false;
  if (!p || !p.enabled || p.kind === 'acp' || !model || breaker.outOf(pid, model)) return false;
  return p.kind !== 'claude' || !modelFull(model, rows(), Date.now());
}

const isClaude = (key: string): boolean => store.provider(split(key).pid)?.kind === 'claude';

/** Words, one per line, matched anywhere in the message. */
function matchWord(list: string, text: string): string | null {
  const t = text.toLowerCase();
  for (const w of list.split('\n').map((x) => x.trim().toLowerCase())) if (w && t.includes(w)) return w;
  return null;
}

const HARD =
  /\b(refactor\w*|re-?architect\w*|architecture|redesign\w*|migrat\w+|rewrite|race conditions?|deadlocks?|memory leaks?|concurren\w+|security|vulnerab\w+|performance|optimi[sz]\w+|profil\w+|debug\w*|root cause|investigat\w+|implement\w*|from scratch|end[- ]to[- ]end|across the (?:codebase|code|repo|project)|whole (?:codebase|repo|project)|every file|all the files|design (?:a|an|the)|build (?:a|an|the)|plan (?:out|for|how))\b/i;
/** Words in front of what the message is about. */
const LEAD = /^(?:(?:ok(?:ay)?|yes|yep|yeah|sure|no|nope|thanks?|thank you|ty|so much|a lot|great|cool|nice|perfect|sounds good|looks good|lgtm|hi|hey|hello|there|pls|please|now|and|also|then|so)\b[\s,.!:;-]*)+/i;
/** A question that is looked up, not worked out. */
const ASKS = /^(?:what(?:'?s)?(?! (?:i|we) (?:want|need))|where(?:'?s)?|which|who|how (?:do|to|many|much|does)|explain|show me|list (?:the|all|every|my|our))\b/i;
/** These open a statement as often ("when I run it, it stops"): only with the question mark. */
const MAYBE = /^(?:when|is|are|does|did|do (?:i|we|you)|has|have)\b/i;
/** A hard word in one of these is only what is asked about: "where is the architecture doc", not "how do I migrate this". */
const WHAT_IS = /^(?:what (?:does|is)|where|(?:is|are) there|explain what|show me|how do i run)\b/i;
/** ? and its full-width and Arabic forms. */
const ASKING = /[?\uFF1F\u061F]\s*$/;
/** Asking for a cause: that has to be found first. */
const DIG = /\b(?:why|how come|caus\w+|fail\w*|crash\w*|slow\w*|leak\w*|wrong|broken|flaky)\b/i;
const TINY =
  /^(?:commit|(?:push|pull)(?! the (?!branch|changes|commits?))|git \w+|lint|undo|revert|bump|rename|add a comment|fix (?:the |a |this )?typo|run (?:it|that|them|again|the (?:tests?|linter|build|app|server|dev server)|npm|npx|yarn|pnpm)|(?:start|stop|restart) (?:it|(?:the )?(?:dev )?(?:server|app))|format (?:it|this|(?:the |this )?(?:file|code)))\b|^that(?:'?s all| works)[\s.!]*$/i;
const VERB =
  '(?:fix|add|make|change|update|write|create|remove|delete|replace|convert|handle|stop|swap|apply|try|implement|clean|move|wire|build|do|sort|rename|refactor|install|deploy|migrate|improve|finish)';
/** A second clause that asks for work, or a question with more to take in behind it. */
const WORK = new RegExp(`(?:\\b(?:and|then|but)|[,;.?!])\\s+(?:\\w+\\s+){0,4}?${VERB}\\b|\\?\\s+(?:\\S+\\s+){3}`, 'i');
const TASK = /\b(fix|add|make|change|update|write|create|remove|delete|move|replace|convert|handle|support|test|wire|hook up|set up|connect)\b/i;

/** Phones and many keyboards write a curly apostrophe. */
const straight = (text: string): string => text.replace(/[\u2018\u2019]/g, "'");
/** Without what the message only quotes. One quoted word stays: a model's name is often put that way. */
const unquoted = (text: string): string =>
  straight(text)
    .replace(/```[\s\S]*?(?:```|$)/g, ' ')
    .replace(/["\u201C\u201D`]([^"\u201C\u201D`\s]*)["\u201C\u201D`]/g, '$1')
    .replace(/["\u201C\u201D`][^"\u201C\u201D`]*["\u201C\u201D`]/g, ' ')
    .trim();

/** firm: the person's own doing (their hard words, Plan mode, asking for the top model), not a guess from the wording. */
interface Judged {
  tier: Tier;
  why: string;
  firm?: boolean;
  /** The person asked for this model or this size: a warm conversation moves too. */
  asked?: boolean;
  /** The model they named, provider::model. */
  key?: string;
  /** What the thread is on did not do: look at bigger models before smaller ones. */
  rising?: boolean;
  /** Worth learning from (RouteChoice.learn). */
  learn?: 'cheap' | 'up';
}

/** Tasks that started cheap in a project, and how many of them had to go up: the least before Auto acts on it. */
const LEARN_MIN = 4;

/** Learned from only when it landed where it meant to: a cheap start on the everyday tier, a step up above the thread's last tier. */
function lessonOf(learn: Judged['learn'], landed: Tier, meta: ThreadMeta): { learn?: 'cheap' | 'up' } {
  if (learn === 'cheap') return landed === 'normal' ? { learn } : {};
  if (learn === 'up' && meta.route && rank(landed) > rank(meta.route.tier)) return { learn };
  return {};
}

const NOT = "(?<!\\b(?:don'?t|do not|not|never|no need to) )";
/** The person asking for the top model or for more thought, in so many words. A model by its name: `byName`. */
const ASKED = new RegExp(`${NOT}\\b(?:use (?:the|your) (?:best|biggest|strongest|top|smartest|most capable) model|think (?:very |really )?(?:hard|harder|deeply|carefully)|ultrathink)\\b`, 'i');
const ASKED_LESS = new RegExp(`${NOT}\\buse (?:the|your) (?:cheapest|smallest|fastest) model\\b`, 'i');
/**
 * A follow-up saying the last try did not work: common phrases only. What a job is about ("the search does not work in
 * Firefox") is not one, so most need "it" or "that", or stand at the start. A longer list was tried and does not reach
 * new wordings; the Bigger model button does, in any language.
 */
const FAILED =
  /\b(?:still (?:\w+ )?(?:fail\w*|broken|wrong|not|isn'?t|doesn'?t|happen\w*|crash\w*|the same)|(?:is|are) still there|did(?:n'?t| not) (?:work|fix|help)|(?:it|that|this) does(?:n'?t| not) work|(?:not|isn'?t|wasn'?t) fixed|same (?:error|bug|problem|issue|failure)|nothing (?:has )?changed|that'?s (?:wrong|not right|not it|incorrect)|you broke|broke it|made it worse|worse now|wrong again|now (?:it|the \w+(?: \w+)?) (?:crash|fail|break)\w*|immer noch nicht|sigue sin|toujours pas|ainda n\u00E3o)\b|^(?:(?:no|nope|nah|hmm),? )?(?:(?:i )?still (?:see|get)\w*|not working|(?:the )?same thing|nothing happen\w*)\b|(?:^|[,.!;] ?|\b(?:please|just|you|then) )try again\b|\u8FD8\u662F\u4E0D|\u8FD8\u4E0D\u884C/i;
/** Nothing but a yes to what the model proposed. Plain thanks is not one. */
const GO =
  /^(?:(?:ok(?:ay)?|yes|yep|yeah|sure|please|pls|lgtm|sounds good|looks good|go ahead|go on|go for it|(?:do|build|make|ship) (?:it|that|this|all of (?:it|them))|continue|keep going|carry on|approved?|proceed|(?:option |number )?\d|the (?:first|second|third|last) one|both|all of them|like that|then)\b[\s,.!]*)+$/i;
const up = (t: Tier): Tier => TIERS[Math.min(TIERS.length - 1, rank(t) + 1)];

/** A check has failed twice in a row on this thread's model, and the thread has not been sorted since. */
export const stepUpDue = (meta: ThreadMeta): boolean => !!meta.stepUp && !!meta.route && meta.stepUp > meta.route.at;

/**
 * A check failed again after a retry on the same model (a goal's check, a workflow's check, an automation's goal):
 * the thread's next message goes one tier up. The first failure is not a reason: the check's output is new to the
 * model, and most of what a second try gains comes from that, not from a bigger model. Only threads on Auto, and
 * only with a bigger model above them.
 */
export function failed(tid: string, inARow: number): void {
  const meta = store.thread(tid);
  if (!meta || inARow < 2 || !wants(meta) || !meta.route || !above(meta, cfg()).length) return;
  store.updateThread(tid, { stepUp: Date.now(), stepUpWhy: undefined });
}

/** The models of a thread's tiers, as `provider::model`: an agent's own, a server's own, or the person's. */
function tiersOf(meta: ThreadMeta, c: RoutingSettings): RoutingSettings['tiers'] {
  const pid = meta.provider ?? 'claude';
  if (isAgent(pid)) {
    const map = agentTiers(pid, meta.agent);
    return Object.fromEntries(TIERS.map((t) => [t, map[t] ? [`${pid}::${map[t]}`] : []])) as RoutingSettings['tiers'];
  }
  // Background work on a model server while the tiers name only Claude: that server's own tiers, also when a newer Claude was switched in.
  return (keptHome(meta, c) && own(pid)) || tiersOn(pid);
}
/** A run of the usage scan measures one service, and kept-home work has one: only that service's models. */
const onlyOn = (meta: ThreadMeta, c: RoutingSettings): string | null => (meta.scan || keptHome(meta, c) ? (meta.provider ?? 'claude') : null);

/** Can this thread be sent there now? */
function open(meta: ThreadMeta, c: RoutingSettings, key: string): boolean {
  const { pid, model } = split(key);
  if (!isAgent(meta.provider ?? 'claude')) return usable(key) && (onlyOn(meta, c) ?? pid) === pid;
  const opt = modelOption(meta.agent);
  // Before the agent has started there is no list to check against: its start puts the value back only when it is offered.
  return !breaker.outOf(pid, model) && (!opt || opt.choices.some((x) => x.value === model));
}

/**
 * An agent's own reasoning level for a tier: the person's pick or the built-in one. With neither, the level is left where the
 * agent has it: the efforts in `c.effort` were tuned for Claude, and on Codex they undid the saving (Sol at high costs what Astra does at low).
 */
function levelOf(meta: ThreadMeta, c: RoutingSettings, tier: Tier): string | undefined {
  if (!c.autoEffort) return undefined;
  const pid = meta.provider!;
  const map = agentTiers(pid, meta.agent);
  // Levels guessed for one model say nothing about others.
  const g = guessOf(pid);
  return effortFor(c, store.provider(pid), tier, g?.effort && TIERS.every((t) => map[t] === map[tier]) ? g : undefined);
}

/** Would this tier's model be the one the thread is on now, thinking as hard as it does now? */
function same(meta: ThreadMeta, c: RoutingSettings, key: string, tier: Tier): boolean {
  const pid = meta.provider ?? 'claude';
  if (isAgent(pid)) {
    const level = levelOf(meta, c, tier);
    return split(key).model === (modelOption(meta.agent)?.value ?? split(meta.route?.key ?? '').model) && (!level || level === thoughtOption(meta.agent)?.value);
  }
  return key === `${pid}::${meta.model}` && (!c.autoEffort || !isClaude(key) || c.effort[tier] === meta.effort);
}

/** Where a step up may go: the tiers above the thread's own, the next one first, and never the model that just failed. */
function above(meta: ThreadMeta, c: RoutingSettings): Tier[] {
  const tiers = tiersOf(meta, c);
  const top = isBackground(meta) ? rank(c.background.maxTier) : TIERS.length;
  return TIERS.filter((t) => rank(t) > rank(meta.route?.tier ?? 'hard') && rank(t) <= top && tiers[t].some((k) => !same(meta, c, k, t)));
}

/** The person asks for a bigger model on this thread. Null: its next message goes up, one the app writes too. Else why not. */
export function bigger(tid: string): string | null {
  const meta = store.thread(tid);
  if (!meta) return 'This thread is gone.';
  const c = cfg();
  if (!wants(meta)) return 'Auto is off in this thread. Pick a model in the model menu.';
  if (!meta.route) return 'Auto has not picked a model here yet.';
  // The runner sorts nothing while a thread is held on its backup (onBackup in runner.ts).
  const f = meta.failedOver;
  if (f && Date.now() < Math.max(f.at + 30 * 60_000, f.until ?? 0)) return 'This thread is on a backup model for now. Pick another one in the model menu.';
  if (rank(meta.route.tier) >= rank('hard')) return `This thread is on the ${TIER_LABEL.hard} tier already, the top one.`;
  if (isBackground(meta) && rank(meta.route.tier) >= rank(c.background.maxTier)) return `Background work stays at or below ${TIER_LABEL[c.background.maxTier]}. You can change that in Settings, Auto model.`;
  const ways = above(meta, c);
  if (!ways.length) return 'No bigger model is set for this thread.';
  const tiers = tiersOf(meta, c);
  if (!ways.some((t) => tiers[t].some((k) => open(meta, c, k) && !same(meta, c, k, t)))) return 'Every bigger model here is out right now.';
  store.updateThread(tid, { stepUp: Date.now(), stepUpWhy: 'you asked for a bigger model' });
  return null;
}

/** What may stand before "use …": the start of a sentence, or asking for it. "We use opus for this" is not asking. */
const START = "(?:^|[\\n.,:;!?(]\\s{0,4}|\\b(?:and|but|(?:can|could|would|will) you|(?<!n'?t |not |never )(?:want|like)(?: you)? to)\\s+)(?:[-*]\\s+)?(?:(?:please|pls|just|now|then|also|ok|okay|so|instead)[\\s,]+)*";
const BY_NAME = new RegExp(`${START}(?:use|switch (?:back )?to|run (?:(?:this|it|that|them) )?on)\\s+(?:the\\s+)?`, 'gi');
/** What may stand behind the name: "use neon colors" and "use opus for the chat endpoint" are about the work. */
const FOR_THIS = '\\s+(?:for|on) (?:this|that|it|these|those|everything|all of|the rest|now)\\b';
const BEHIND = new RegExp(`^(?:[ \\t]*(?:$|[\\n.:;!?)])|\\s+[-\\u2013\\u2014]\\s|\\s*,\\s*(?:${VERB}|please|this|that|it|the|i)\\b|${FOR_THIS}|\\s+(?:here|instead|now|again|please|pls|from now on)\\b|\\s+(?:and|to)\\s+(?:then\\s+)?${VERB}\\b)`, 'i');
/** Names that are also plain words need more than that. */
const PLAIN_WORD = /^(?:small|medium|large|big|mini|max|plus|pro|fast|free|auto|default|lite|code|coder|chat|preview|latest|instruct)$/;

interface Named {
  tier: Tier;
  key: string;
  /** The model's id, and the name its agent shows. */
  names: string[];
}
function namesIn(tiers: RoutingSettings['tiers'], a?: AgentState): Named[] {
  const shown = modelOption(a)?.choices;
  return TIERS.flatMap((tier) => tiers[tier].map((key) => ({ tier, key, names: [split(key).model, shown?.find((x) => x.value === split(key).model)?.name ?? ''].filter(Boolean) })));
}

const NUMBER = /^v?[\d.]+$/;
/** "qwen3" is also "qwen": the letters in front count as the name. */
const stem = (w: string): string => /^[a-z]{3,}(?=[\d.]*$)/.exec(w)?.[0] ?? w;

/** How much of a model's name a text begins with. `one`: only this word of it. */
function begins(text: string, names: string[]): { score: number; end: number; one?: string } | null {
  const low = text.toLowerCase();
  const full = names.find((n) => low.startsWith(n.toLowerCase()) && !/^[-.]?[a-z0-9]/.test(low.slice(n.length)));
  if (full) return { score: 1000 + full.length, end: full.length, ...(/^[a-z]+$/i.test(full) ? { one: full.toLowerCase() } : {}) };
  const parts = names.map((n) => plain(n).split(/[^a-z0-9.]+/).filter(Boolean));
  const words = new Set(parts.flat().filter((w) => !NUMBER.test(w)).map(stem));
  const next = /[\s/:_-]*([a-z0-9.]*[a-z0-9])/y;
  const hits = new Set<string>();
  const digits: string[] = [];
  let end = 0;
  for (let m = next.exec(low); m; m = next.exec(low)) {
    if (NUMBER.test(m[1]) ? !hits.size : !words.has(stem(m[1]))) break;
    if (NUMBER.test(m[1])) digits.push(m[1]);
    else hits.add(stem(m[1]));
    end = next.lastIndex;
  }
  if (!hits.size) return null;
  // Most words first, then the version said, then the name with the fewest words left over: "flash" before "flash-lite".
  const version = parts[0].find((w) => NUMBER.test(w));
  return { score: hits.size * 100 + (digits.length && digits.join('.') === version ? 50 : 0) - (words.size - hits.size), end, ...(hits.size === 1 ? { one: [...hits][0] } : {}) };
}

/**
 * The model of this thread's tiers that the person tells it to use, up or down, whoever makes it: "use astra for this",
 * "switch to haiku". The words are read off the tiers' own model names. Null when none is named, or the words fit two alike.
 */
function byName(said: string, models: Named[], near: Tier): { hit: Named; said: string } | null {
  // In a long message it stands at the start or the end.
  const text = said.length > 4000 ? `${said.slice(0, 2000)}\n${said.slice(-2000)}` : said;
  for (const m of text.matchAll(BY_NAME)) {
    const after = text.slice(m.index + m[0].length);
    const found = models.flatMap((x) => {
      const b = begins(after, x.names);
      return b ? [{ ...b, x, id: plain(x.names[0]) }] : [];
    });
    const top = Math.max(...found.map((f) => f.score));
    const best = found.filter((f) => f.score === top);
    if (!best.length || best.some((f) => f.id !== best[0].id)) continue;
    const { end, one } = best[0];
    const behind = after.slice(end).replace(/^[\s-]+(?:low|medium|high|xhigh|max)\b/i, '');
    const model = /^\s+model\b/i.exec(behind);
    if (!(one && PLAIN_WORD.test(one) && !model ? new RegExp(`^${FOR_THIS}`, 'i').test(behind) : BEHIND.test(model ? behind.slice(model[0].length) : behind))) continue;
    return { hit: (best.find((f) => f.x.tier === near) ?? best[0]).x, said: after.slice(0, end).trim().toLowerCase() };
  }
  return null;
}

/** The person asking for a model or for a size, for this message. */
function askedFor(text: string, meta: ThreadMeta, near: Tier, models: Named[]): Judged | null {
  const m = byName(text, models, near);
  const less = m ? null : ASKED_LESS.exec(text);
  const more = m || less ? null : ASKED.exec(text);
  const tier = m ? m.hit.tier : less ? 'small' : 'hard';
  const said = m?.said ?? (less ?? more)?.[0].toLowerCase();
  if (!said) return null;
  return { tier, why: m ? `you asked for ${said}` : `you asked ("${said}")`, firm: true, asked: true, ...(m ? { key: m.hit.key } : {}), ...(meta.route && rank(meta.route.tier) < rank(tier) ? { learn: 'up' as const } : {}) };
}

/**
 * Cheap first. How hard a task is can't be read off its wording: on the benchmark of 2026-12-18 the two tasks that
 * went to the top tier for saying "implement" cost four times what the everyday model needed to pass them, and were
 * 30% of that arm's bill. So a guess of hard starts on the everyday tier, and a thread goes up when something real
 * says so: a check failed twice, the person says the last try did not work, or they ask.
 */
function settle(meta: ThreadMeta, raw: string, j: Judged, c: RoutingSettings, machine: boolean, models: Named[]): Judged {
  const text = unquoted(raw);
  const asked = machine && meta.route ? null : askedFor(text, meta, j.tier, models);
  if (asked) return asked;
  if (stepUpDue(meta)) return { tier: up(meta.route!.tier), why: meta.stepUpWhy ?? `its check failed twice on ${TIER_LABEL[meta.route!.tier]}`, firm: true, learn: 'up' };
  // Text the app wrote says nothing about the work: the thread keeps its tier (the step up above is the one exception).
  if (machine && meta.route) return { tier: meta.route.tier, why: meta.route.why, firm: true };
  if (j.firm) return j;
  if (meta.route && raw.length < 600 && FAILED.test(text)) {
    const t = rank(up(meta.route.tier)) > rank(j.tier) ? up(meta.route.tier) : j.tier;
    return { tier: t, why: 'the last try did not work', firm: true, rising: true, ...(rank(t) > rank(meta.route.tier) ? { learn: 'up' as const } : {}) };
  }
  // The model that made the plan does the work: only Claude's cache keeps a thread warm long enough to read one.
  if (meta.route && rank(j.tier) < rank(meta.route.tier) && GO.test(text) && !matchWord(c.quickWords, raw)) return { tier: meta.route.tier, why: 'a go-ahead for the work this model planned', firm: true };
  if (c.cheapFirst === false) return j;
  if (j.tier === 'hard') {
    // Learned per project from the run journal: where starting cheap kept having to go up, it costs more than it saves.
    if (c.learn !== false && meta.projectId && !meta.scan) {
      const s = journal.routeStats(meta.projectId);
      if (s.starts >= LEARN_MIN && s.raised * 2 >= s.starts)
        return { tier: 'hard', why: `${j.why}; in this project ${s.raised} of the last ${s.starts} tasks that started on the everyday model had to go up` };
    }
    return { tier: 'normal', why: `starts on the everyday model (${j.why}); it goes up if a check keeps failing or you ask`, learn: 'cheap' };
  }
  return j;
}

/** The built-in sorting: free and instant. */
export function rules(text: string, files: number, meta: ThreadMeta, c: RoutingSettings): Judged {
  const hw = matchWord(c.hardWords, text);
  if (hw) return { tier: 'hard', why: `says "${hw}"`, firm: true };
  const qw = matchWord(c.quickWords, text);
  if (qw) return { tier: 'small', why: `says "${qw}"` };
  if (meta.mode === 'plan') return { tier: 'hard', why: 'Plan mode', firm: true };
  const blocks = text.match(/```[\s\S]*?```/g) ?? [];
  const fenced = blocks.reduce((n, b) => n + b.split('\n').length, 0);
  if (text.length > 2000) return { tier: 'hard', why: 'a long message' };
  if (fenced > 40) return { tier: 'hard', why: 'a lot of pasted code' };
  const paths = new Set(text.match(/(?:@|\b)[\w./-]+\.(?:ts|tsx|js|jsx|py|rs|go|java|kt|cs|cpp|c|h|rb|php|swift|vue|svelte|css|html|json|md|sql|yml|yaml|toml)\b/g) ?? []);
  if (paths.size >= 4) return { tier: 'hard', why: `names ${paths.size} files` };
  // Quick has to be earned: a question to look up, a thank you or a tiny job, and no more work behind it.
  const said = straight(text).trim();
  const rest = said.replace(LEAD, '');
  const alone = !files && !fenced && text.length < 160 && !WORK.test(rest);
  const asking = ASKING.test(said);
  const h = HARD.exec(text);
  const lookup = !DIG.test(rest) && (ASKS.test(rest) || (asking && MAYBE.test(rest))) && (!h || WHAT_IS.test(rest));
  if (alone && (lookup || !/[\p{L}\p{N}]/u.test(rest))) return { tier: 'small', why: 'a short question or reply' };
  if (h) return { tier: 'hard', why: `asks to ${h[1].toLowerCase()}` };
  if (alone && TINY.test(rest)) return { tier: 'small', why: 'a small job' };
  if (alone && asking && text.length < 40 && !TASK.test(text) && !DIG.test(rest) && !/^(?:can|could|would|will) (?:you|u)\b/i.test(rest)) return { tier: 'small', why: 'a short question' };
  return { tier: 'normal', why: 'an ordinary task' };
}

const JUDGE_SYSTEM =
  'You sort messages sent to a coding agent by how capable a model the work needs. Answer with one word, quick, everyday or hard, then " - " and at most eight words saying why. quick: a question, a tiny edit, a yes or no, running a command. everyday: a normal change or a bug in one place. hard: design, a large change across files, a tricky bug, security, performance.';

async function judged(tid: string, text: string, files: number, meta: ThreadMeta, c: RoutingSettings): Promise<Judged> {
  if (c.judge !== 'model') return rules(text, files, meta, c);
  // Custom words still win: they are the person's own rules.
  if (matchWord(c.hardWords, text) || matchWord(c.quickWords, text) || meta.mode === 'plan') return rules(text, files, meta, c);
  try {
    const out = await deps.judge(tid, JUDGE_SYSTEM, `${files ? `(${files} attached file${files > 1 ? 's' : ''})\n` : ''}${text.slice(0, 4000)}`);
    const m = /^\W*(quick|everyday|hard)\b\s*[-:–]?\s*(.*)$/is.exec(out.trim());
    if (m) {
      const tier: Tier = m[1].toLowerCase() === 'quick' ? 'small' : m[1].toLowerCase() === 'hard' ? 'hard' : 'normal';
      return { tier, why: m[2].trim().split('\n')[0].slice(0, 80) || 'the text model said so' };
    }
  } catch (e) {
    deps.log('warn', `route: the text model could not sort a message: ${(e as Error).message}`);
  }
  return rules(text, files, meta, c);
}

/**
 * Where to look when a tier has nothing usable: the nearest tier. Normally
 * smaller first (cheaper); to get off Claude, bigger first (a weaker model is
 * the wrong trade when the reason to move is a limit, not the task).
 */
function order(tier: Tier, up = false): Tier[] {
  const r = rank(tier);
  const below = TIERS.filter((t) => rank(t) < r).reverse();
  const above = TIERS.filter((t) => rank(t) > r);
  return up ? [tier, ...above, ...below] : [tier, ...below, ...above];
}

/** Settings, Auto model, "Try a message": where a new Auto thread would send it now. */
export function preview(text: string): Promise<RouteChoice | null> {
  const s = store.settings();
  const def = store.provider(s.defaultProvider);
  const at = def?.enabled && def.kind !== 'claude' ? def.id : undefined;
  // An agent's own models are what Auto picks from there: as its last thread had them, else as it last listed them.
  const known = at && def?.kind === 'acp' ? agentmodels.known(at) : [];
  const agent: AgentState | undefined = known.length
    ? store.threads().find((t) => t.provider === at && modelOption(t.agent)?.choices.length)?.agent ?? { modes: [], options: [{ id: 'model', name: 'Model', category: 'model', value: known.some((m) => m.value === s.defaultModel) ? s.defaultModel : '', choices: known.map((m) => ({ value: m.value, name: m.name })) }] }
    : undefined;
  const meta = { id: '', projectId: '', title: '', model: '', ...(at ? { provider: at } : {}), ...(agent ? { agent } : {}), effort: s.defaultEffort, mode: s.defaultMode, createdAt: 0, updatedAt: 0, costUsd: 0, auto: true } as ThreadMeta;
  return choose(meta, text, 0, 0);
}

/**
 * Where this message should go. idleSince: when the thread last did anything
 * before this message (for the prompt cache). Null: leave the thread as it is.
 */
export async function choose(meta: ThreadMeta, text: string, files: number, idleSince: number, machine = false): Promise<RouteChoice | null> {
  const c = cfg();
  const agent = isAgent(meta.provider ?? 'claude');
  // A side chat begins as a copy of its thread's conversation. On the same model and effort it reads that
  // conversation from the cache; on any other it pays for all of it again. Unless its plan is nearly out.
  if (meta.side && !agent) {
    const parent = store.thread(meta.side);
    const own = `${meta.provider ?? 'claude'}::${meta.model}`;
    const h = head(split(own).pid);
    const guarded = h.out || (c.limitGuard.on && (h.use ?? 0) * 100 >= c.limitGuard.at);
    if (parent && !guarded && usable(own) && Date.now() - Math.max(idleSince, parent.updatedAt) < warmMs(c, parent))
      return { tier: meta.route?.tier ?? 'normal', key: own, effort: meta.effort, why: "kept its thread's model, so the conversation comes from the cache", at: Date.now() };
  }
  const to = await place(meta, text, files, idleSince, c, machine);
  if (!to) return null;
  const level = agent ? levelOf(meta, c, to.tier) : undefined;
  const effort = c.autoEffort && isClaude(to.key) ? c.effort[to.tier] : undefined;
  return { tier: to.tier, key: to.key, effort, ...(level ? { agentEffort: level } : {}), why: to.why, at: Date.now(), ...lessonOf(to.learn, to.tier, meta) };
}

/** One account: Claude is one whatever its entries are called, and a server is its address. */
const oneAccount = (a: string, b: string): boolean => {
  const x = store.provider(a);
  const y = store.provider(b);
  return a === b || (x?.kind === 'claude' && y?.kind === 'claude') || (!!x?.baseUrl && x.baseUrl === y?.baseUrl);
};

/**
 * The tier and the model for a message: how hard it is, what the thread is on, then what can answer. An agent's tiers
 * hold its own models only: it keeps its session, and only its model option moves. Null: the thread stays as it is.
 */
async function place(meta: ThreadMeta, text: string, files: number, idleSince: number, c: RoutingSettings, machine: boolean): Promise<{ tier: Tier; key: string; why: string; learn?: Judged['learn'] } | null> {
  const bg = isBackground(meta);
  const mine = meta.provider ?? 'claude';
  const tiers = tiersOf(meta, c);
  const j = settle(meta, text, await judged(meta.id, text, files, meta, c), c, machine, namesIn(tiers, isAgent(mine) ? meta.agent : undefined));
  const step = stepUpDue(meta) && !j.asked;
  let { tier, why } = j;
  const notes: string[] = [];
  if (bg && rank(tier) > rank(c.background.maxTier)) {
    tier = c.background.maxTier;
    notes.push('background work stays at or below this tier');
  }
  const warm = !!(meta.sessionId || meta.route) && !justCompacted(meta) && Date.now() - idleSince < warmMs(c, meta);
  if (c.sticky && !j.asked && meta.route && warm && rank(tier) < rank(meta.route.tier)) {
    why = `kept the model while the conversation is cached (on its own: ${TIER_LABEL[tier]}, ${why})`;
    tier = meta.route.tier;
  }

  const find = (ways: Tier[], ok = (_k: string): boolean => true): { tier: Tier; key: string } | null => {
    for (const t of ways) {
      const key = tiers[t].find((k) => ok(k) && open(meta, c, k) && !(step && same(meta, c, k, t)));
      if (key) return { tier: t, key };
    }
    return null;
  };
  const ways = step ? above(meta, c) : order(tier, j.rising);
  // A model named outright, unless its service has refused or background work may not go that high.
  const named = j.key && j.tier === tier && !head(split(j.key).pid).out ? find([tier], (k) => k === j.key) : null;
  const to = named ?? find(ways);
  if (!to) return null;
  if (j.key && !named && j.tier === tier) notes.push('it cannot be used now');
  const done = (at: { tier: Tier; key: string }, note?: string): Awaited<ReturnType<typeof place>> => ({ ...at, why: [why, ...notes, note].filter(Boolean).join('; '), learn: j.learn });
  const landed = to.tier !== tier ? `nothing ${tiers[tier].length ? 'usable in' : 'set for'} ${TIER_LABEL[tier]}` : undefined;
  // The plan guard, for whichever service comes first. An agent has only its own models, and a scan measures one service.
  if (named || isAgent(mine) || onlyOn(meta, c)) return done(to, landed);

  const first = split(to.key).pid;
  const h = head(first);
  const from = (pid: string): number => (warm && pid === mine ? Math.max(c.limitGuard.at, HOLD_AT) : c.limitGuard.at);
  const past = (pid: string, at = from(pid)): boolean => {
    const x = head(pid);
    return x.out || (c.limitGuard.on && (x.use ?? 0) * 100 >= at);
  };
  const easy = bg || tier !== 'hard';
  if (!past(first, c.limitGuard.at) || !(h.out || easy || (warm && first !== mine))) return done(to, landed);
  const others = step ? ways : order(tier, true);
  const away = (k: string): boolean => !oneAccount(split(k).pid, first);
  const used = `${store.provider(first)?.name ?? first} is at ${Math.round((h.use ?? 0) * 100)}% of its limit`;
  if (!past(first)) return done(to, find(others, away) ? `${used}; this conversation stays until ${from(first)}%` : landed);
  // Moved here earlier and still cached here: it stays, for a hard message too when this service has a model for one.
  const stay = warm && first !== mine ? find([tier], (k) => away(k) && split(k).pid === mine && !past(mine)) : null;
  const other = stay ?? (h.out || easy ? find(others, (k) => away(k) && !past(split(k).pid)) : null) ?? (h.out ? find(others, (k) => away(k) && !head(split(k).pid).out) : null);
  if (!other) return done(to, landed);
  return done(other, `${h.out ? `${store.provider(first)?.name ?? first} has reached its limit` : used}${other.tier !== tier ? `, so ${TIER_LABEL[other.tier]}'s model on another service` : ''}`);
}
