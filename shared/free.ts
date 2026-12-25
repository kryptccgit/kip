// Free models: services that give away inference on the person's own free key.
// The router in electron/free.ts turns Claude Code's Anthropic requests into
// OpenAI chat requests for these, and moves to the next one when a service
// says its free allowance is used up. One key per service (or none, where the
// service asks for none): it rotates between services and models, never between
// accounts.

export interface FreeSource {
  id: string;
  name: string;
  /** OpenAI-compatible root: the router adds /chat/completions and /models. */
  baseUrl: string;
  /** Where to make a key. Absent when the service needs none. */
  keyUrl?: string;
  /** It answers its free models with no key and no account. */
  noKey?: boolean;
  /** Secret name for the key, if it shares one with a provider (OpenRouter). */
  keyId?: string;
  /** What is free, in a line. */
  terms: string;
  /** Said plainly where the free tier keeps or trains on prompts, or can cost money. */
  privacy?: string;
  /** Models listed by the service that are free, by id. */
  freeOnly?: string;
  /** A field of its model list that is true on a free model (isFree, is_free). */
  freeFlag?: string;
  /** Its model list carries prices: a model is free when input and output are both zero. */
  freePrice?: boolean;
  /** Added to /models, for a service that can filter its own list. Never the only test. */
  listQuery?: string;
  /** Its /models answers any key, so a good list says nothing about the key. */
  publicList?: boolean;
  /** Free models its /models may leave out. */
  known?: string[];
  /** Send the app's name with each request (HTTP-Referer, X-Title), where the service asks apps to. */
  named?: boolean;
  /** Models worth picking first when nothing is picked yet. */
  suggest?: string;
  /** The service wants 9-character tool call ids. */
  shortIds?: boolean;
  /** Largest reply it allows. */
  maxOut?: number;
  /** Its limits count for the account, not per model: one refusal rests every model there. */
  wholeLimit?: true;
  /** The time zone its day ends in, where that is not UTC. */
  dayZone?: string;
  /** A tag its model list puts on models that can call tools. */
  toolTag?: string;
  /** Something about its free use that its own pages leave open. Shown on its card. */
  unconfirmed?: string;
  /** A gateway the person added. Free models are worked out from its list (see `freeAuto`). */
  custom?: boolean;
  /** Free by any common sign: a free flag, an id ending in :free or -free, or a zero price. */
  freeAuto?: boolean;
  /** The person chose to pick any model here, knowing the service may bill it. Custom gateways only. */
  open?: boolean;
}

/**
 * A source that says which of its models are free. Only those may be picked: a typed id that is not
 * in its free list could be a paid model, billed while the app shows it as free.
 */
export const freeListed = (s: FreeSource): boolean => !s.open && !!(s.freeOnly || s.freeFlag || s.freePrice || s.freeAuto);

// Left out on purpose (checked 2026-12-14, each on the service's own pages):
// - OpenCode's free models: "Free-tier chat models require OpenCode". They are reached by running OpenCode as an agent.
// - Mistral: free mode has no API use any more; every model request answers 402.
// - Cerebras: no standing free tier, only a 30-day credit behind a payment method, then it bills.
// - CommandCode: its :free models need an active paid plan (tried with a new account, 2026-12-14).
// - Groq, SambaNova: free limits too small for one Claude Code request (8,000 tokens a minute; 20 requests a day).
export const FREE_SOURCES: FreeSource[] = [
  {
    id: 'kilo',
    name: 'Kilo Gateway',
    baseUrl: 'https://ai-gateway.kilo.ai/api/v1',
    noKey: true,
    named: true,
    terms: 'About a dozen free coding models with no key and no account. 200 requests an hour, counted per network address: every thread here shares it, and so does anyone else on your network.',
    privacy: 'Every free model here may log your prompts and train on them. Keep private code out of it.',
    freeFlag: 'isFree',
    suggest: '/flint|glm-5|muse-ember|beam/',
  },
  {
    id: 'openrouter',
    name: 'OpenRouter',
    baseUrl: 'https://openrouter.ai/api/v1',
    keyUrl: 'https://openrouter.ai/keys',
    keyId: 'openrouter',
    named: true,
    terms: 'Models ending in :free. 50 requests a day, 1,000 a day once the account has ever bought $10 of credit (free requests do not spend it).',
    privacy: 'Some free models log prompts; OpenRouter marks which in its privacy settings.',
    wholeLimit: true,
    freeOnly: '/:free$/',
    suggest: '/flint|glm-5|muse-ember|nemotron-3\\.5-super|coder|qwen3|deepseek|kimi|gpt-oss|devstral/',
  },
  {
    id: 'zai',
    name: 'Z.ai (GLM)',
    baseUrl: 'https://api.z.ai/api/paas/v4',
    keyUrl: 'https://z.ai/manage-apikey/apikey-list',
    terms: 'GLM-4.7-Flash and GLM-4.5-Flash are free on a standard API key (not a Coding Plan key). Z.ai does not publish their rate limits.',
    freeOnly: '/^glm-4\\.[57]-flash$/i',
    known: ['glm-4.7-flash', 'glm-4.5-flash'],
    suggest: '/./',
  },
  {
    id: 'gemini',
    name: 'Google Gemini',
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai',
    keyUrl: 'https://aistudio.google.com/apikey',
    terms: 'Flash-Lite and Gemma models free on an AI Studio key, with daily request limits per model. The bigger Flash models allow only about 20 requests a day.',
    privacy: 'On the free tier Google uses your prompts to improve its products, and people may read them. If billing is on for the key\'s project, Google charges for every request, and the app still counts it as free.',
    // "RPD resets at midnight Pacific" (docs/free-model-sources.md).
    dayZone: 'America/Los_Angeles',
    // The free tier's text models on Google's price page (docs/free-model-sources.md). The bigger ones are paid only.
    freeOnly: '/^gemini-(2\\.5-flash-lite|3\\.[15]-flash-lite|3-flash|3\\.[68]-flash|4-hydrogen)(-preview)?(-[\\d-]+)?$|^gemma-4/',
    suggest: '/^gemini-[\\d.]+-flash-lite$|^gemma-4/',
  },
  {
    id: 'requesty',
    name: 'Requesty',
    baseUrl: 'https://router.requesty.ai/v1',
    keyUrl: 'https://app.requesty.ai',
    terms: 'The models it lists at no charge: 200 requests a day on an account that has not bought credit. No card.',
    privacy: 'Most of its free models are NVIDIA trial endpoints, which keep prompts 30 days and train on them. With credit on the account, a model that stops being free is billed until the list is next checked.',
    wholeLimit: true,
    freePrice: true,
    suggest: '/nemotron-3\\.5|nemotron-3-ultra|gemma-4/',
  },
  {
    id: 'nvidia',
    name: 'NVIDIA NIM',
    baseUrl: 'https://integrate.api.nvidia.com/v1',
    keyUrl: 'https://build.nvidia.com/settings/api-keys',
    terms: 'A no-cost trial for prototyping, not for production. Limits vary by model and by how busy it is.',
    privacy: 'NVIDIA collects prompts and answers to improve its products and models.',
    suggest: '/qwen3-coder|kimi-k2|deepseek-v|glm-|gpt-oss-120b|nemotron-3\\.5/',
  },
  {
    id: 'vercel',
    name: 'Vercel AI Gateway',
    baseUrl: 'https://ai-gateway.vercel.sh/v1',
    keyUrl: 'https://vercel.com/d?to=%2F%5Bteam%5D%2F%7E%2Fai-gateway%2Fapi-keys&title=AI+Gateway+API+Keys',
    terms: 'The models it prices at zero, on a Vercel account that has not bought credits. Free requests are rate limited per model; Vercel does not publish the numbers.',
    privacy: 'Some zero-priced models are not open to the free tier and will be refused. With bought credits on the account, a model that stops being free is billed until the list is next checked.',
    freePrice: true,
    toolTag: 'tool-use',
    suggest: '/flint|muse-ember|beam|glyph/',
  },
  {
    id: 'aihubmix',
    name: 'AIHubMix',
    baseUrl: 'https://aihubmix.com/v1',
    keyUrl: 'https://aihubmix.com',
    publicList: true,
    terms: 'Models ending in -free: about 5 requests a minute and 100 a day each (500 on some older ones), per account.',
    freeOnly: '/-free$/',
    suggest: '/^coding-glm-5\\.3|^flint-v1\\.1|^muse-ember|^glm-5\\.3-free|^kimi-for-coding/',
  },
  {
    id: 'tokenharbor',
    name: 'Token Harbor',
    baseUrl: 'https://tokenharbor.ai/v1',
    keyUrl: 'https://tokenharbor.ai/dashboard',
    terms: 'Models ending in :free on its free plan: 60 requests a minute, inside an allowance that renews every 7 days. It does not publish the size of the allowance.',
    privacy: 'Its staff may read requests to free models.',
    wholeLimit: true,
    freeOnly: '/:free$/',
    suggest: '/deepseek|mimo|glm|flint/',
  },
  {
    id: 'orcarouter',
    name: 'OrcaRouter',
    baseUrl: 'https://api.orcarouter.ai/v1',
    keyUrl: 'https://orcarouter.ai',
    terms: 'Models ending in -free: 10 requests a minute and 50 a day on an account that has never paid.',
    wholeLimit: true,
    freeOnly: '/-free$/',
    suggest: '/deepseek|glm|hy4/',
  },
  {
    id: 'zenmux',
    name: 'ZenMux',
    baseUrl: 'https://zenmux.ai/api/v1',
    keyUrl: 'https://zenmux.ai',
    publicList: true,
    terms: 'GLM Flash models ending in -free on a pay-as-you-go key. Its Free plan itself has no API.',
    unconfirmed: 'Its docs ask for a balance that is not negative, so a key with nothing on it should work. Not tried.',
    freeOnly: '/-free$/',
    suggest: '/./',
  },
  {
    id: 'cheaperinference',
    name: 'Cheaper Inference',
    baseUrl: 'https://api.cheaperinference.com/v1',
    keyUrl: 'https://www.cheaperinference.com/dashboard/keys',
    terms: 'Whichever models it lists at a zero rate today; the set changes. It is a prepaid wallet service with no free tier of its own, so a zero-rate model may still want a funded wallet.',
    privacy: 'With money in the wallet, a model that stops being free is billed until the list is next checked (every 6 hours, and when you press refresh).',
    listQuery: '?free=true',
    freeFlag: 'is_free',
    suggest: '/./',
  },
];

/**
 * Services that look free in a price list and are left out on purpose. The finder hides them and a
 * person can't add them by hand. Each was read on the service's own pages (docs/free-model-sources.md).
 */
export const FREE_RULED_OUT: { host: string; name: string; why: string }[] = [
  { host: 'opencode.ai', name: 'OpenCode', why: 'its free models are for OpenCode itself. Run OpenCode as an agent instead.' },
  { host: 'mistral.ai', name: 'Mistral', why: 'its free mode has no API use any more.' },
  { host: 'cerebras.ai', name: 'Cerebras', why: 'it is a 30-day credit behind a payment method, then it bills.' },
  { host: 'commandcode.ai', name: 'CommandCode', why: 'its free models need an active paid plan.' },
  { host: 'groq.com', name: 'Groq', why: 'its free limit is smaller than one request here.' },
  { host: 'sambanova.ai', name: 'SambaNova', why: 'its free limit is 20 requests a day.' },
  { host: 'pollinations.ai', name: 'Pollinations', why: 'its free models are relays on someone else’s allowance.' },
  { host: 'unorouter.com', name: 'UnoRouter', why: 'it lists Claude as free, which no reseller can honestly offer.' },
  { host: 'chatgpt.com', name: 'ChatGPT', why: 'the app does not drive chat websites.' },
  { host: 'claude.ai', name: 'Claude', why: 'the app does not drive chat websites.' },
];

/** The host of an address, lower case and without a trailing dot (`opencode.ai.` is `opencode.ai`). */
export const freeHost = (url: string): string => {
  try {
    return new URL(url).hostname.toLowerCase().replace(/\.+$/, '');
  } catch {
    return '';
  }
};
export const hostIs = (host: string, domain: string): boolean => host === domain || host.endsWith(`.${domain}`);
export const ruledOut = (url: string): { host: string; name: string; why: string } | undefined => FREE_RULED_OUT.find((r) => hostIs(freeHost(url), r.host));

/** A service a public price list shows with zero-priced models, which the app does not know yet. */
export interface FreeFoundItem {
  id: string;
  name: string;
  baseUrl: string;
  docs?: string;
  /** Some of the models the list prices at zero. */
  models: string[];
  count: number;
}
/** A gateway Kip proposed. A lead for the person to add or dismiss: nothing is called until they add it. */
export interface FreeProposal {
  id: string;
  name: string;
  baseUrl: string;
  docs?: string;
  /** What Kip says is free there, in his words. */
  why: string;
  at: number;
}
export interface FreeFound {
  at: number;
  items: FreeFoundItem[];
  error?: string;
}

export const freeSource = (id: string): FreeSource | undefined => FREE_SOURCES.find((s) => s.id === id);

/** A source's key: shared with a provider, or its own. */
export const freeKeyId = (s: FreeSource): string => s.keyId ?? `free-${s.id}`;

/** What the person picked per source. Kept in settings. */
export interface FreeSourceSetting {
  enabled: boolean;
  /** Model ids, in the order to try them. */
  models: string[];
  /** The app keeps `models` itself: every free one that can do the work (freepick.ts autoPicks). Gone once the person changes the list. */
  auto?: boolean;
  /** Free models the service listed last time it was checked. */
  available?: string[];
  /** Context window per model, when the service says. */
  contexts?: Record<string, number>;
  /** When its list was last read. */
  checkedAt?: number;
  /** Picks the app took out because they are not on the free list, until the person has seen it. */
  dropped?: string[];
}

/** The picks to tell the person about: those told before, and those that are not kept now. */
export function droppedPicks(told: string[] | undefined, before: string[], kept: string[]): string[] | undefined {
  const all = [...new Set([...(told ?? []), ...before.filter((m) => !kept.includes(m))])];
  return all.length ? all : undefined;
}
export const droppedLine = (name: string, models: string[]): string =>
  `${models.join(', ')} ${models.length === 1 ? 'is' : 'are'} not on the list of free models for ${name}, so ${models.length === 1 ? 'it was' : 'they were'} taken out of your picks.`;

/** The free provider's model menu: "auto" rotates; a route id tries that one first. */
export const FREE_AUTO = 'auto';
export const routeId = (source: string, model: string): string => `${source}/${model}`;
export function splitRoute(id: string): { source: string; model: string } | null {
  const i = id.indexOf('/');
  return i > 0 ? { source: id.slice(0, i), model: id.slice(i + 1) } : null;
}

export type FreeRouteState = 'ready' | 'resting' | 'refused' | 'gone';

export interface FreeRouteView {
  id: string;
  source: string;
  model: string;
  state: FreeRouteState;
  /** When a resting route is tried again. */
  until?: number;
  /** Why it rests, in the service's words where it gave some. */
  note?: string;
  /** Turns it answered since the app started. */
  served: number;
  failed: number;
  lastAt?: number;
  /** Broken tool calls it wrote in the last half hour. */
  badCalls?: number;
}

export interface FreeSourceView extends FreeSourceSetting {
  id: string;
  hasKey: boolean;
}

export interface FreeState {
  sources: FreeSourceView[];
  routes: FreeRouteView[];
  /** The route that answered last. */
  last?: string;
  /** Gateways the person added. */
  custom: FreeSource[];
  /** What the finder saw last. */
  found?: FreeFound;
  /** Gateways Kip proposed, waiting for the person. */
  proposed: FreeProposal[];
}

/** Gemini models that refuse a tool call sent back without its thought signature: 3 and later. Older ones and Gemma take it either way. */
export const wantsSignature = (model: string): boolean => !/gemma|gemini-[12](\.|-|$)/i.test(model);

export const regex = (s?: string): RegExp | null => {
  const m = s?.match(/^\/(.*)\/([a-z]*)$/);
  return m ? new RegExp(m[1], m[2]) : null;
};
