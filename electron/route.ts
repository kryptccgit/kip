import { DEFAULT_CLAUDE, DEFAULT_ROUTING, KIP, TIERS, TIER_LABEL, type AgentState, type AgentGuess, type PricedModel, type RouteChoice, type RoutingSettings, type ThreadMeta, type Tier } from '../shared/types';
import { effortFor, guess, near, nothingToSort, onlyClaude, routable, serviceTiers, tiersFor, untouched } from '../shared/agentTiers';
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
  /** The highest share (0 to 1) of any Claude plan limit now, and whether a limit refused. */
  claudeUse(): { use: number; rejected: boolean };
  /** The text model, for judge: 'model'. */
  judge(tid: string, system: string, prompt: string): Promise<string>;
  log(level: 'info' | 'warn' | 'error', msg: string): void;
}

let deps: RouteDeps;
export function init(d: RouteDeps): void {
  deps = d;
  // A failover's rest lives only in memory, the thread's hold is saved (`failedOver`): after a restart, rest each
  // model a thread moved off for what is left of it, as failover() did.
  const now = Date.now();
  for (const t of store.threads()) {
    const f = t.failedOver;
    const end = f ? (f.until ?? f.at + 30 * 60_000) : 0;
    if (f && end > now && end > (resting.get(f.from) ?? 0)) resting.set(f.from, end);
  }
}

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

/** Models that ran out (failover moved off them): skipped until then. */
const resting = new Map<string, number>();
export function rest(key: string, ms = 30 * 60_000): void {
  resting.set(key, Date.now() + ms);
}

/** Marked out by the breaker (a quota or credit error with no backup): the whole account, or that one model. */
function out(pid: string, model: string): boolean {
  if (store.settings().breaker === false) return false;
  return breaker.list().some((b) => b.key === pid || b.key === `${pid}::${model}`);
}

/** Whether Auto has any model it could send to now (Claude Code and model-server tiers; not agents, which route inside their own models). */
export const anyUsable = (pid = 'claude'): boolean => TIERS.some((t) => tiersOn(pid)[t].some(usable));

export function usable(key: string): boolean {
  const until = resting.get(key);
  if (until && until > Date.now()) return false;
  const { pid, model } = split(key);
  const p = store.provider(pid);
  // Nobody signed in to Claude here: its models would only answer "Not logged in", so the thread keeps its own.
  if (p?.kind === 'claude' && store.settings().claudeOut) return false;
  return !!p && p.enabled && p.kind !== 'acp' && !!model && !out(pid, model);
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
const QUICK =
  /^(?:what|where|which|who|when|how do i|how to|show me|list|explain|rename|fix (?:the |a |this )?typo|format|lint|run the|run it|commit|push|undo|revert|add a comment|bump|thanks|thank you|ok|okay|yes|no|yep|nope|continue|go on|go ahead|sounds good|looks good|lgtm|do it)\b/i;

const TASK = /\b(fix|add|make|change|update|write|create|remove|delete|move|replace|convert|handle|support|test|wire|hook up|set up|connect)\b/i;

/** firm: the person's own doing (their hard words, Plan mode, asking for the top model), not a guess from the wording. */
interface Judged {
  tier: Tier;
  why: string;
  firm?: boolean;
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

/** The person asking for the top model or for more thought, in so many words. */
const ASKED = /\b(use (?:opus|fable|the (?:best|biggest|strongest|top|smartest) model)|with (?:opus|fable)|on (?:opus|fable)|think (?:very |really )?(?:hard|harder|deeply|carefully)|ultrathink)\b/i;
/** A follow-up saying the last try did not work. */
const FAILED =
  /\b(still (?:fail\w*|broken|wrong|not working|not fixed|happen\w*|crash\w*|doesn'?t work|does not work|the same)|did(?:n'?t| not) (?:work|fix|help)|does(?:n'?t| not) work|not fixed|same (?:error|bug|problem|issue|failure)|that'?s (?:wrong|not right|incorrect)|try again|you broke|broke it|worse now)\b/i;
const up = (t: Tier): Tier => TIERS[Math.min(TIERS.length - 1, rank(t) + 1)];

/** A check has failed twice in a row on this thread's model, and the thread has not been sorted since. */
export const stepUpDue = (meta: ThreadMeta): boolean => !!meta.stepUp && !!meta.route && meta.stepUp > meta.route.at;

/**
 * A check failed again after a retry on the same model (a goal's check, a workflow's check, an automation's goal):
 * the thread's next message goes one tier up. The first failure is not a reason: the check's output is new to the
 * model, and most of what a second try gains comes from that, not from a bigger model. Only threads on Auto, and
 * only below the top tier.
 */
export function failed(tid: string, inARow: number): void {
  const meta = store.thread(tid);
  if (!meta || inARow < 2 || !wants(meta) || !meta.route || rank(meta.route.tier) >= rank('hard')) return;
  store.updateThread(tid, { stepUp: Date.now() });
}

/**
 * Cheap first. How hard a task is can't be read off its wording: on the benchmark of 2026-12-18 the two tasks that
 * went to the top tier for saying "implement" cost four times what the everyday model needed to pass them, and were
 * 30% of that arm's bill. So a guess of hard starts on the everyday tier, and a thread goes up when something real
 * says so: a check failed twice, the person says the last try did not work, or they ask.
 */
function settle(meta: ThreadMeta, text: string, j: Judged, c: RoutingSettings, machine: boolean): Judged {
  if (stepUpDue(meta)) return { tier: up(meta.route!.tier), why: `its check failed twice on ${TIER_LABEL[meta.route!.tier]}`, firm: true, learn: 'up' };
  // Text the app wrote says nothing about the work: the thread keeps its tier (the step up above is the one exception).
  if (machine && meta.route) return { tier: meta.route.tier, why: meta.route.why, firm: true };
  const asked = ASKED.exec(text);
  if (asked) return { tier: 'hard', why: `you asked ("${asked[0].toLowerCase()}")`, firm: true, ...(meta.route && rank(meta.route.tier) < rank('hard') ? { learn: 'up' as const } : {}) };
  if (c.cheapFirst === false || j.firm) return j;
  if (meta.route && text.length < 600 && FAILED.test(text)) {
    const t = rank(up(meta.route.tier)) > rank(j.tier) ? up(meta.route.tier) : j.tier;
    return { tier: t, why: 'the last try did not work', firm: true, ...(rank(t) > rank(meta.route.tier) ? { learn: 'up' as const } : {}) };
  }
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
  const h = HARD.exec(text);
  if (h) return { tier: 'hard', why: `asks to ${h[1].toLowerCase()}` };
  if (!files && !fenced && text.length < 160 && QUICK.test(text.trim())) return { tier: 'small', why: 'a short question or reply' };
  // Short but asking for a change ("fix the bug in calc.py") is still a task.
  if (!files && text.length < 40 && !TASK.test(text)) return { tier: 'small', why: 'a short message' };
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
  if (isAgent(meta.provider ?? 'claude')) return chooseAgent(meta, text, files, idleSince, c, machine);
  const bg = isBackground(meta);
  // A side chat begins as a copy of its thread's conversation. On the same model and effort it reads that
  // conversation from the cache; on any other it pays for all of it again. Unless the Claude plan is nearly out.
  if (meta.side) {
    const parent = store.thread(meta.side);
    const own = `${meta.provider ?? 'claude'}::${meta.model}`;
    const u = deps.claudeUse();
    const guarded = isClaude(own) && (u.rejected || (c.limitGuard.on && u.use * 100 >= c.limitGuard.at));
    if (parent && !guarded && usable(own) && Date.now() - Math.max(idleSince, parent.updatedAt) < warmMs(c, parent))
      return { tier: meta.route?.tier ?? 'normal', key: own, effort: meta.effort, why: "kept its thread's model, so the conversation comes from the cache", at: Date.now() };
  }
  let { tier, why, learn } = settle(meta, text, await judged(meta.id, text, files, meta, c), c, machine);
  const notes: string[] = [];

  if (bg && rank(tier) > rank(c.background.maxTier)) {
    tier = c.background.maxTier;
    notes.push('background work stays at or below this tier');
  }
  if (c.sticky && meta.route && !justCompacted(meta) && Date.now() - idleSince < warmMs(c, meta) && rank(tier) < rank(meta.route.tier)) {
    why = `kept the model while the conversation is cached (on its own: ${TIER_LABEL[tier]}, ${why})`;
    tier = meta.route.tier;
  }

  // Background work on a model server while the tiers name only Claude: that server's own tiers, also when a newer Claude was switched in.
  const home = keptHome(meta, c);
  const tiers = (home && own(meta.provider ?? 'claude')) || tiersOn(meta.provider ?? 'claude');
  const { use, rejected } = deps.claudeUse();
  // A run of the usage scan measures one service: Auto picks among that service's models only, and the plan guard stays out of it.
  const scanned = meta.scan || home ? meta.provider ?? 'claude' : null;
  const ok = (k: string): boolean => usable(k) && (!scanned || split(k).pid === scanned);
  const guard = !scanned && TIERS.some((t) => tiers[t].some(isClaude)) && !(tiers[tier][0] && !isClaude(tiers[tier][0]) && usable(tiers[tier][0])) && (rejected || (c.limitGuard.on && use * 100 >= c.limitGuard.at && (bg || tier !== 'hard')));

  let key: string | undefined;
  let landed: Tier = tier;
  if (guard) {
    for (const t of order(tier, true)) {
      key = tiers[t].find((k) => usable(k) && !isClaude(k));
      if (key) {
        landed = t;
        break;
      }
    }
    if (key) notes.push(`${rejected ? 'your Claude plan limit is reached' : `your Claude plan is at ${Math.round(use * 100)}%`}${landed !== tier ? `, so ${TIER_LABEL[landed]}'s model outside Claude` : ''}`);
  }
  if (!key) {
    for (const t of order(tier)) {
      key = tiers[t].find(ok);
      if (key) {
        landed = t;
        break;
      }
    }
  }
  if (!key) return null;
  if (landed !== tier && !guard) notes.push(`nothing usable in ${TIER_LABEL[tier]}`);

  const effort = c.autoEffort && isClaude(key) ? c.effort[landed] : undefined;
  return { tier: landed, key, effort, why: [why, ...notes].join('; '), at: Date.now(), ...lessonOf(learn, landed, meta) };
}

/**
 * Auto on another agent (ACP): the same sorting, then the model the person set for that tier in the agent's own
 * list (nearest tier first, smaller before bigger). The agent keeps its session; only its model option moves.
 * No Claude plan guard: the agent's limits are its own. A reasoning level goes with it only when the person picked
 * one for the tier or the app knows the agent (`effortFor`); the runner sets it on the agent's reasoning option.
 */
async function chooseAgent(meta: ThreadMeta, text: string, files: number, idleSince: number, c: RoutingSettings, machine = false): Promise<RouteChoice | null> {
  const pid = meta.provider!;
  const map = agentTiers(pid, meta.agent);
  const opt = modelOption(meta.agent);
  let { tier, why, learn } = settle(meta, text, await judged(meta.id, text, files, meta, c), c, machine);
  const notes: string[] = [];
  if (isBackground(meta) && rank(tier) > rank(c.background.maxTier)) {
    tier = c.background.maxTier;
    notes.push('background work stays at or below this tier');
  }
  if (c.sticky && meta.route && !justCompacted(meta) && Date.now() - idleSince < warmMs(c, meta) && rank(tier) < rank(meta.route.tier)) {
    why = `kept the model while the conversation is cached (on its own: ${TIER_LABEL[tier]}, ${why})`;
    tier = meta.route.tier;
  }
  const ok = (v: string | undefined): v is string => {
    if (!v) return false;
    const until = resting.get(`${pid}::${v}`);
    if (until && until > Date.now()) return false;
    if (out(pid, v)) return false;
    // Before the agent has started there is no list to check against: its start puts the value back only when it is offered.
    return !opt || opt.choices.some((x) => x.value === v);
  };
  let landed: Tier | undefined;
  for (const t of order(tier)) {
    if (ok(map[t])) {
      landed = t;
      break;
    }
  }
  if (!landed) return null;
  if (landed !== tier) notes.push(`nothing set for ${TIER_LABEL[tier]}`);
  // Levels guessed for one model say nothing about others.
  const g = guessOf(pid);
  const same = g?.effort && TIERS.every((t) => map[t] === map[landed]) ? g : undefined;
  // An agent's reasoning levels are its own: the person's pick or the built-in one for this tier. With neither, the level is left where the
  // agent has it: the efforts in `c.effort` were tuned for Claude, and on Codex they undid the saving (Sol at high costs what Astra does at low).
  const own = c.autoEffort ? effortFor(c, store.provider(pid), landed, same) : undefined;
  return { tier: landed, key: `${pid}::${map[landed]}`, ...(own ? { agentEffort: own } : {}), why: [why, ...notes].join('; '), at: Date.now(), ...lessonOf(learn, landed, meta) };
}
