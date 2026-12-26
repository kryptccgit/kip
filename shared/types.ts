import type { Look } from './look';
import type { Homes, OwnCss, Profile, Shell } from './profile';
import type { FloatSize } from './float';
// Types shared by the Electron main process and the renderer.

export type PermissionMode = 'default' | 'acceptEdits' | 'auto' | 'plan' | 'bypassPermissions';
export type Effort = 'low' | 'medium' | 'high' | 'xhigh' | 'max';

export interface ModelChoice {
  id: string;
  label: string;
  note: string;
}

/** The Claude model everything starts on unless the person picks another. The one place to change when a new Opus is out (store.ts moves saved defaults). */
export const DEFAULT_CLAUDE = 'claude-opus-5-6';

/** Claude models for the built-in Claude provider. More can be added by id in Settings. */
export const MODELS: ModelChoice[] = [
  { id: DEFAULT_CLAUDE, label: 'Opus 5.6', note: 'Default. Strong at long coding work.' },
  { id: 'claude-sonnet-5-6', label: 'Sonnet 5.6', note: 'Fast everyday coding.' },
  { id: 'claude-haiku-5-5', label: 'Haiku 5.5', note: 'Quick and cheap.' },
  { id: 'claude-fable-5-2', label: 'Fable 5.2', note: 'Most capable. Slower, costs more.' },
  { id: 'claude-opus-5-5', label: 'Opus 5.5', note: 'Previous Opus.' },
  { id: 'claude-sonnet-5-5', label: 'Sonnet 5.5', note: 'Previous Sonnet.' },
  { id: 'claude-fable-5-1', label: 'Fable 5.1', note: 'Previous Fable.' },
  { id: 'claude-opus-5', label: 'Opus 5', note: 'Older Opus.' },
  { id: 'claude-sonnet-5', label: 'Sonnet 5', note: 'Older Sonnet.' },
  { id: 'claude-opus-4-8', label: 'Opus 4.8', note: 'Older Opus.' },
  { id: 'claude-sonnet-4-6', label: 'Sonnet 4.6', note: 'Older Sonnet.' },
  { id: 'claude-haiku-4-5', label: 'Haiku 4.5', note: 'Older Haiku.' },
];

/** A Claude model's family and version: claude-opus-5-6 is opus [5, 6], claude-haiku-4-5-20251001 is haiku [4, 5]. Null for another shape. */
export function claudeVersion(id: string): { family: string; v: number[] } | null {
  const m = /^claude-([a-z]+)-(\d{1,2})(?:[-.](\d{1,2}))?(?:-\d{8})?$/.exec(id.trim().toLowerCase());
  return m ? { family: m[1], v: [Number(m[2]), Number(m[3] ?? 0)] } : null;
}

/** Above zero when Claude model a is a later version of b's family, below when earlier; 0 for the same, another family or another shape. */
export function claudeNewer(a: string, b: string): number {
  const x = claudeVersion(a);
  const y = claudeVersion(b);
  if (!x || !y || x.family !== y.family) return 0;
  return x.v[0] - y.v[0] || x.v[1] - y.v[1];
}

/**
 * A Claude model's name for menus: the app's own label, else read from its id (claude-opus-5-7 is Opus 5.7), so a
 * model the engine lists before this app's list has it (newmodels.ts) still reads as a name.
 */
export function claudeLabel(id: string): string {
  const own = MODELS.find((m) => m.id === id || m.id === id.replace(/-\d{8}$/, ''));
  if (own) return own.label;
  const m = /^claude-([a-z]+)-(\d{1,2})(?:-(\d{1,2}))?(?:-\d{8})?$/.exec(id);
  return m ? `${m[1][0].toUpperCase()}${m[1].slice(1)} ${m[2]}${m[3] ? `.${m[3]}` : ''}` : id;
}

/**
 * Any model's family and version, read from its name: gpt-5.5-codex is gpt-#-codex [5, 5], qwen3:4b is qwen#:4b [3],
 * mistral-large-2411 is mistral-large-# [2411], claude-opus-5-6 is claude-opus-# [5, 6]. The first run of numbers is
 * the version; a date or :latest at the end is not. A `maker/` prefix stays in the family. Null with no number.
 */
export function modelVersion(id: string): { family: string; v: number[] } | null {
  const s = id.trim().toLowerCase().replace(/:latest$/, '').replace(/[-_@]20\d{2}-?\d{2}-?\d{2}$/, '');
  const cut = s.lastIndexOf('/');
  const head = s.slice(0, cut + 1);
  const name = s.slice(cut + 1);
  const m = /\d+(?:[.-]\d+)*/.exec(name);
  if (!m) return null;
  return { family: `${head}${name.slice(0, m.index)}#${name.slice(m.index + m[0].length)}`, v: m[0].split(/[.-]/).map(Number) };
}

/** Above zero when model a is a later version of the same family as b, below when earlier; 0 otherwise. */
export function modelNewer(a: string, b: string): number {
  const x = modelVersion(a);
  const y = modelVersion(b);
  if (!x || !y || x.family !== y.family) return 0;
  for (let i = 0; i < Math.max(x.v.length, y.v.length); i++) {
    const d = (x.v[i] ?? 0) - (y.v[i] ?? 0);
    if (d) return d;
  }
  return 0;
}

/** A newer model than one the person runs, on any agent or server, to tell them about once (electron/newmodels.ts). */
export interface NewModel {
  /** The agent or server it is on (`claude`, `codex`, `ollama`...). */
  provider: string;
  providerName: string;
  id: string;
  label: string;
  /** The older models of its family on that provider in the default, Kip and Auto's tiers: Switch puts this one there. */
  replaces: string[];
  /** Claude only: on the public model list, but this copy's engine does not offer it yet. An app update brings it. */
  behind?: boolean;
  at: number;
}

// ── Auto model ────────────────────────────────────────────────────────────
// Each message goes to the cheapest tier that can do it. Tiers hold
// "provider::model" keys in order: the first one that is on and not out is used.

export type Tier = 'small' | 'normal' | 'hard';
export const TIERS: Tier[] = ['small', 'normal', 'hard'];
export const TIER_LABEL: Record<Tier, string> = { small: 'Quick', normal: 'Everyday', hard: 'Hard' };

/** One of an agent's models with its list price in dollars per million tokens, as the public price list had it. */
export interface AgentGuess {
  tiers: Partial<Record<Tier, string>>;
  /** Thinking levels per tier, when the model is the same for all of them. */
  effort?: Partial<Record<Tier, string>>;
}

export interface PricedModel {
  /** The value of the agent's model option. */
  value: string;
  input: number;
  output: number;
  /** When the price list says the model came out (seconds), for "newest". */
  created?: number;
}

export interface RoutingSettings {
  /** Offer Auto in the model menus (General). */
  enabled: boolean;
  /** New threads start on Auto. */
  newThreads: boolean;
  /** How a message is sorted: quick rules (free, instant) or the text model reads it (a cheap call per message). */
  judge: 'rules' | 'model';
  tiers: Record<Tier, string[]>;
  /**
   * Other agents (ACP): per agent id, the value of its own model option to use for each tier. An agent with none set
   * is never routed. Auto moves the agent's model (and its reasoning option, with autoEffort) inside its own session.
   */
  agents?: Record<string, Partial<Record<Tier, string>>>;
  /**
   * Other agents (ACP): per agent id, the value of its own reasoning option to use for each tier. Where nothing is set,
   * an agent the app knows uses its built-in levels (`shared/agentTiers.ts`), and any other agent the choice named
   * like `effort` for that tier.
   */
  agentEffort?: Record<string, Partial<Record<Tier, string>>>;
  /**
   * Other agents (ACP): where the person picked nothing, sort an agent's models into the tiers by what they cost
   * (`tiersByPrice`, from the public price list read daily). Missing means on.
   */
  byPrice?: boolean;
  /** Effort follows the tier (Claude models, and an agent's reasoning option when it has one). */
  autoEffort: boolean;
  effort: Record<Tier, Effort>;
  /**
   * Start on the everyday tier even when a message looks hard, and go up only when a check has failed twice, the
   * person says the last try did not work, or they ask for the top model. Their own hard words and Plan mode still
   * go straight to the top. Missing means on.
   */
  cheapFirst?: boolean;
  /**
   * With cheapFirst: in a project where at least half of the last tasks (4 at least, 20 at most, 30 days) that started
   * on the everyday tier for only looking hard had to go up later, start such tasks on the top tier there. Read from
   * the run journal (`journal.routeStats`). Missing means on.
   */
  learn?: boolean;
  /** Don't step down to a smaller model while the conversation is still in the prompt cache: switching models throws the cache away. */
  sticky: boolean;
  /** How long a conversation counts as warm, in minutes. 0: as long as Claude's cache says it keeps it (an hour on a Claude plan, five minutes on most API keys). */
  warmMinutes: number;
  /** The biggest model a thread's subagents (Claude Code's Agent tool) run on: the thread's own, or this tier's Claude model when the thread is on a bigger one. Works with Auto off too. */
  subagentTier: 'same' | Tier;
  /** Kip, his check-ins, teammates and side chats route too, never above this tier, unless someone picked their model. */
  background: { on: boolean; maxTier: Tier };
  /** Past this share of the first service's limit (a warm conversation: 95%), background work and Quick and Everyday messages go to another service in the tiers first. */
  limitGuard: { on: boolean; at: number };
  /** Words that always mean Hard (or Quick), on top of the built-in rules. One per line. */
  hardWords: string;
  quickWords: string;
}

export const DEFAULT_ROUTING: RoutingSettings = {
  enabled: true,
  newThreads: false,
  judge: 'rules',
  tiers: { small: ['claude::claude-haiku-5-5'], normal: ['claude::claude-sonnet-5-6'], hard: [`claude::${DEFAULT_CLAUDE}`] },
  autoEffort: true,
  effort: { small: 'low', normal: 'high', hard: 'high' },
  cheapFirst: true,
  sticky: true,
  warmMinutes: 0,
  subagentTier: 'same',
  background: { on: true, maxTier: 'normal' },
  limitGuard: { on: true, at: 80 },
  hardWords: '',
  quickWords: '',
};

export interface RouteChoice {
  tier: Tier;
  /** provider::model it went to. */
  key: string;
  effort?: Effort;
  /** An agent's own reasoning level for this tier (a value of its reasoning option), when one is set or built in. */
  agentEffort?: string;
  /** One line: why this tier, and anything that moved it (the plan limit, stickiness, a cap). */
  why: string;
  at: number;
  /** For the journal (`journal.routed`): it looked hard and started on the everyday tier, or it went up a tier for something real. */
  learn?: 'cheap' | 'up';
}

/** API list prices per million tokens, for what Auto saved. Estimates: Claude Code's own cost figures are what the usage page bills. */
export const PRICES: Record<string, { input: number; output: number; cacheRead: number; cacheWrite: number }> = {
  'claude-fable-5-2': { input: 8, output: 40, cacheRead: 0.2, cacheWrite: 10 },
  'claude-fable-5-1': { input: 10, output: 50, cacheRead: 0.25, cacheWrite: 12.5 },
  'claude-fable-5': { input: 10, output: 50, cacheRead: 1, cacheWrite: 12.5 },
  'claude-opus-5-6': { input: 4, output: 20, cacheRead: 0.2, cacheWrite: 5 },
  'claude-opus-5-5': { input: 4, output: 20, cacheRead: 0.2, cacheWrite: 5 },
  'claude-opus-5': { input: 5, output: 25, cacheRead: 0.5, cacheWrite: 6.25 },
  'claude-opus-4-8': { input: 5, output: 25, cacheRead: 0.5, cacheWrite: 6.25 },
  'claude-sonnet-5-6': { input: 2, output: 10, cacheRead: 0.1, cacheWrite: 2.5 },
  'claude-sonnet-5-5': { input: 2, output: 10, cacheRead: 0.1, cacheWrite: 2.5 },
  'claude-sonnet-5': { input: 2, output: 10, cacheRead: 0.2, cacheWrite: 2.5 },
  'claude-sonnet-4-6': { input: 3, output: 15, cacheRead: 0.3, cacheWrite: 3.75 },
  'claude-haiku-5-5': { input: 0.1, output: 0.5, cacheRead: 0.01, cacheWrite: 0.125 },
  'claude-haiku-4-5': { input: 1, output: 5, cacheRead: 0.1, cacheWrite: 1.25 },
};

// ── Providers ─────────────────────────────────────────────────────────────
// claude:   Claude Code with your Claude login or API key.
// endpoint: Claude Code pointed at another Anthropic-compatible server (Ollama,
//           LM Studio, llama.cpp, OpenRouter, DeepSeek...). Same tools and approvals.
// acp:      another coding agent (Codex, Gemini CLI, OpenCode...) over the Agent Client Protocol.
export type ProviderKind = 'claude' | 'endpoint' | 'acp';

export interface ProviderConfig {
  id: string;
  kind: ProviderKind;
  name: string;
  enabled: boolean;
  /** Runs on this machine. */
  local?: boolean;
  /** One line under the name in Settings. */
  blurb?: string;
  /** How to get it working: install, sign in, start the server. */
  setup?: string;
  docs?: string;
  /** endpoint: server root, without /v1 (Claude Code adds /v1/messages). */
  baseUrl?: string;
  /**
   * endpoint: what the server speaks. anthropic (the default): the Messages API, and Claude Code talks to it directly.
   * openai: chat completions (OpenAI, Groq, xAI, vLLM…); the app translates in between, and baseUrl is the root
   * that /chat/completions hangs off (usually ending in /v1).
   */
  api?: 'anthropic' | 'openai';
  /** endpoint: the models' context window in tokens, when it is smaller than Claude's. The conversation compacts before it. */
  contextWindow?: number;
  /** endpoint on this computer: the window each model really runs with, as the server said (localwindow.ts). */
  windows?: Record<string, number>;
  /** endpoint on this computer: models the server says cannot call tools, so they can only talk. */
  noTools?: string[];
  /** endpoint: where to list models. Absolute, or a path under baseUrl. */
  modelsUrl?: string;
  /** endpoint: format of the model list. */
  modelsFormat?: 'openai' | 'ollama';
  /** endpoint: token sent when no key is saved (local servers accept anything). */
  placeholderToken?: string;
  needsKey?: boolean;
  /** endpoint: the server refused the saved key when it was last checked. The app starts nothing on it by itself. */
  keyRefused?: boolean;
  /** endpoint and claude: model ids offered in the model menu. */
  models?: string[];
  /** endpoint: everything the server listed last time it was checked. */
  available?: string[];
  /** acp: command line. */
  command?: string;
  args?: string[];
  /** acp: extra environment (not secret). */
  env?: Record<string, string>;
  /** acp: environment variable that receives the saved key. */
  keyEnv?: string;
  /** Came from a preset (kept in sync), or added by the user. */
  preset?: boolean;
  /** acp: another account of this service ('codex'), in a folder of its own (electron/accounts.ts). Set by the app only. */
  accountOf?: string;
}

/** The model to start on when nobody picked one: the first that can call tools (a server lists by name, not by use). */
export const firstModel = (p: ProviderConfig): string => (p.models ?? []).find((m) => !p.noTools?.includes(m)) ?? p.models?.[0] ?? '';

/** What the renderer sees: never the key itself. */
export interface ProviderView extends ProviderConfig {
  hasKey: boolean;
  /** Claude only: nobody is signed in to it here (`Settings.claudeOut`), so menus list it last and nothing defaults to it. */
  signedOut?: boolean;
  /** An agent's own models as it last listed them (agentmodels.ts), for the model menu. */
  agentModels?: AgentModel[];
}

/** A thread telling Kip something (electron/kipwork.ts). */
export interface KipReport {
  id: string;
  tid: string;
  title: string;
  project: string;
  kind: 'done' | 'stuck' | 'needs_you' | 'note';
  text: string;
  at: number;
  /** Kip has been told. */
  read?: boolean;
}

/** How a turn ended. 'waiting': it hit a limit, and the thread carries on by itself later (ThreadMeta.wait). */
export type TurnEnd = 'done' | 'failed' | 'waiting';
/** An AI a waiting thread could carry on with instead. `key` is provider::model. */
export interface MoveChoice {
  key: string;
  name: string;
  kind: 'plan' | 'paid' | 'free' | 'local';
}

/** Work Kip split into tasks, each a thread; he hears once, when the last one is in (electron/kipwork.ts). */
export interface KipJob {
  id: string;
  title: string;
  at: number;
  status: 'working' | 'done' | 'stopped';
  tasks: Array<{
    tid: string;
    title: string;
    agent: string;
    status: 'working' | 'done' | 'failed';
    answer?: string;
    at?: number;
    /** Still working, but it hit a limit and carries on by itself then. */
    waitsUntil?: number;
    /** Why it failed or waits. */
    why?: string;
    branch?: string;
    /** Times Kip reopened it without a word from the person. */
    asks?: number;
  }>;
  /** The chat that asked for it: what came of it goes back there. Unset: asked in the app. */
  from?: JobFrom;
}
export interface JobFrom {
  telegram?: string;
  discord?: { channel: string; user: string; guild?: boolean };
}

/** One thing the first-run scan found, or looked for (electron/aiscan.ts). */
export interface AiFound {
  id: string;
  name: string;
  kind: 'claude' | 'agent' | 'local' | 'free';
  /** Seen on this computer. */
  found: boolean;
  /** Can answer now: signed in, a server with a model, free models on, an agent whose program can start. */
  ready: boolean;
  /** Already turned on in the app. */
  on: boolean;
  /** Only a folder it left in the home folder: it ran here once (perhaps from this app's own test), with no program
   * installed and no sign-in seen. Listed, never ticked for the person. */
  trace?: boolean;
  /** Its program is missing and the app can download it from here once the person ticks it. */
  get?: string;
  note: string;
  /** A product with a command-line tool and a desktop app: which of the two is here. Kip Agent runs the command-line side. */
  parts?: Array<{ name: string; found: boolean }>;
  models?: string[];
}

export interface ProbeResult {
  ok: boolean;
  models: string[];
  message: string;
  /** The server answered, and said no to the key. */
  refused?: boolean;
}

export interface RegistryAgent {
  id: string;
  name: string;
  description: string;
  version: string;
  website?: string;
  repository?: string;
  /** null when the registry ships only a binary download for it. */
  command: string | null;
  args: string[];
  env: Record<string, string>;
  install?: string;
}

// ── Connectors (MCP servers) ──────────────────────────────────────────────
export interface Connector {
  id: string;
  name: string;
  enabled: boolean;
  type: 'stdio' | 'http' | 'sse';
  command?: string;
  args?: string[];
  env?: Record<string, string>;
  url?: string;
  headers?: Record<string, string>;
  /** Catalog id it came from. */
  preset?: string;
  /** Signs in through the browser (OAuth). The token is kept apart, encrypted, and never comes to the window. */
  auth?: 'oauth';
  /** A web search connector: local and hosted models search with it instead of Claude's built-in search. */
  search?: boolean;
  /** Your own OAuth app, for services that don't let new apps register themselves. */
  oauthClient?: { id: string; secret?: string };
  /** Only threads in these projects get it. Missing or empty: every project (and Kip). */
  projects?: string[];
}

/** An MCP server another AI app on this computer has in its own settings (electron/mcpfiles.ts). Read only there. */
export interface ExternalConnector {
  id: string;
  app: string;
  /** One by this name is here already. */
  here: boolean;
  /** Switched off in that app. */
  off?: boolean;
  /** Variables it needs that have no value here. */
  missing?: string[];
  name: string;
  type: string;
  detail: string;
  scope: 'user' | 'project' | 'local';
}

export interface ConnectorStatus {
  name: string;
  status: string;
  error?: string;
  source?: string;
  tools?: number;
}

/** Live state of an ACP agent's session, as the agent reports it. */
export interface AgentState {
  agentName?: string;
  modes: Array<{ id: string; name: string; description?: string }>;
  mode?: string;
  options: Array<{ id: string; name: string; category?: string; value: string; choices: Array<{ value: string; name: string }> }>;
}

export const MODES: Array<{ id: PermissionMode; label: string; note: string }> = [
  { id: 'default', label: 'Ask first', note: 'Asks before edits and commands.' },
  { id: 'acceptEdits', label: 'Edit freely', note: 'Edits files freely. Asks before commands.' },
  { id: 'auto', label: 'Auto', note: 'A classifier approves safe calls. Asks when unsure.' },
  { id: 'plan', label: 'Plan first', note: 'Reads and plans. Changes nothing until you approve.' },
  { id: 'bypassPermissions', label: 'Full access', note: 'Runs everything without asking.' },
];

export const EFFORTS: Effort[] = ['low', 'medium', 'high', 'xhigh', 'max'];

/** A file sent with a message, as kept in the transcript. Images are copied into the app's data folder. */
/** One piece of background work in a Claude Code session. */
export interface BackgroundTask {
  id: string;
  /** Claude Code's raw type: local_bash, local_agent, monitor, local_workflow, mcp_task… */
  type: string;
  description: string;
  /** The agent type of a subagent. */
  agent?: string;
}

export interface Attachment {
  kind: 'image' | 'file';
  name: string;
  path: string;
  mime?: string;
  /** Where the window can show it (copies in the app's folder only). */
  url?: string;
}

/** A file on its way out of the composer: a path on disk, or pasted bytes (base64). */
export interface OutgoingAttachment {
  name: string;
  mime: string;
  path?: string;
  data?: string;
}

/** A slash command or skill the agent offers. */
export interface CommandInfo {
  name: string;
  description: string;
  hint?: string;
}

/** Plan usage windows, from Claude's rate limit events. */
export interface LimitInfo {
  status: 'allowed' | 'allowed_warning' | 'rejected';
  /** A Claude plan window (five_hour, seven_day…), out:<provider>[::<model>] for a service that answered "out of credit" or "limit reached", free:<source> for a free service whose models are resting, agent:<id>:<window> for an agent's or service's own reading (electron/agentlimits.ts; <window> `refused`: its service would not say, `own`: its own token count; agent:free:<source>: how a free service stands), or cap:<day|month> for the spending ceiling. */
  type?: string;
  /** For an out: row, the service or model as people know it, and what it said. */
  name?: string;
  why?: string;
  utilization?: number;
  /** For a reading that is not a share of anything (a balance): what to show in place of a percentage, "$4.12 left". */
  value?: string;
  /** For a used:<provider> row: tokens that went through Kip in the last 30 days, 7 days and 5 hours, and no limit of anybody's. */
  used?: { month: number; week: number; hours: number; /** Set in a program's own count (agent:<id>:own): since midnight, in place of the 5 hours. */ today?: number };
  resetsAt?: number;
  /** `resetsAt` is this app's guess: the service did not say. */
  guess?: true;
  /** An out:<key> row that work nobody watches really waits for: no backup works and the setting is on. */
  held?: true;
  /** An out:<key> row that is only a short rest (too many requests, overloaded). The model menu says it, the sidebar does not. */
  brief?: true;
  at: number;
}

/** A source of usage limits the person can turn on (electron/agentlimits.ts): what it reads, in a sentence. */
export interface LimitSourceView {
  id: string;
  name: string;
  what: string;
  on: boolean;
}

/** Kip's own project: his home folder in the app's data. His threads live here, not in a project of the user's. */
export const KIP = 'kip';

export interface Project {
  id: string;
  name: string;
  path: string;
  createdAt: number;
  /** A scratch chat's home: an empty folder of its own in the Kip Agent folder (`store.homeDir`), listed under Scratch, not with the projects, until the person keeps it. Or a folder of theirs the kip command was used in without making it a project. */
  scratch?: boolean;
  /** The usage scan's own folder (`electron/scan.ts`): never listed, gone when the scan ends. */
  scan?: boolean;
}

/** One file of a plate: where it goes inside the folder, and its text. Both may hold {{blanks}}. */
export interface PlateFile {
  path: string;
  text: string;
}
/** Boilerplate (shared/plates.ts): what a job starts with. Text for a new thread's message box, and files for the folder. */
export interface Plate {
  id: string;
  name: string;
  about?: string;
  /** The opening message. */
  body: string;
  files?: PlateFile[];
  /** One of the person's agents (a template id) a thread from this plate starts as. */
  agent?: string;
  /** Where an imported one came from. */
  from?: string;
}
/** A plate without its text, for lists and pickers. */
export interface PlateBrief {
  id: string;
  name: string;
  about?: string;
  from?: string;
  agent?: string;
  /** Rough size of the opening message: characters over four. */
  tokens: number;
  files: number;
  blanks: string[];
}
/** What using a plate in a folder would do to one of its files. */
export interface PlateFilePreview {
  path: string;
  state: 'new' | 'same' | 'differs' | 'refused';
  bytes: number;
  why?: string;
}
export interface PlateWritten {
  written: string[];
  replaced: string[];
  kept: string[];
  refused: Array<{ path: string; why: string }>;
}
/** Where a plate is used: a new thread in a project, or the empty thread that is open. */
export type PlateWhere = { pid: string; thread: boolean } | { tid: string };
export interface PlateUsed {
  error?: string;
  /** The new thread, when one was made. */
  meta?: ThreadMeta;
  /** The opening message, blanks filled, for the message box. */
  body?: string;
  files?: PlateWritten;
}

/** A named starting point for threads: standing instructions, a model, a mode and skills. Holds no key, address or command. */
export interface AgentTemplate {
  id: string;
  name: string;
  /** One line on what it is for. */
  about?: string;
  /** Standing instructions: they join the system prompt of a thread started from it. */
  instructions: string;
  /** "provider::model", or "auto". Unset: the default. */
  model?: string;
  effort?: Effort;
  mode?: PermissionMode;
  /** The skills its threads see. Unset: what Settings, Token use says. */
  skills?: string[];
  /** A first message, put in the message box for the person to send. */
  starter?: string;
  /** Connectors it expects, by name: a reader is told which they lack. */
  needs?: string[];
  /** Imported: when, in words. */
  from?: string;
}

export interface ThreadMeta {
  /** Krypt products this thread's agent was told about: once each (shared/kryptfits.ts). */
  kryptTold?: string[];
  id: string;
  projectId: string;
  title: string;
  /**
   * One run of the usage scan (`electron/scan.ts`): listed nowhere, its events never reach the window, and its session
   * carries this Token use preset's knobs whatever the settings say, so a scan never changes what other threads get.
   */
  scan?: { preset?: 'full' | 'balanced' | 'lean' | 'saver' };
  /**
   * The preset a scan found for the model this conversation began on (`Settings.tuned`), settled when its first session
   * starts and kept: null means it began with none. `preset` below, the person's own pick, goes before it.
   */
  tuned?: 'full' | 'balanced' | 'lean' | 'saver' | null;
  /**
   * A Token use preset for this thread alone, picked in the window before its first message and fixed from then on
   * (`thread:preset`): its session carries that preset's knobs whatever the settings say (`store.settingsFor`). So a
   * hard thread can carry everything while the rest stay lean, and no warm thread's tool list changes.
   */
  preset?: 'full' | 'balanced' | 'lean' | 'saver';
  /** Started from a template: a copy of what it said then, so the conversation's prompt never changes under it. */
  template?: { id: string; name: string; instructions: string; skills?: string[] };
  /** Agent session id, for resume. */
  sessionId?: string;
  goal?: ThreadGoal;
  /** A review of this thread's changes: the thread it reviews. Read-only, in Plan mode. */
  reviewOf?: string;
  /** The sandbox was asked for but couldn't start here, and the setting lets the thread run without it. */
  sandboxOff?: boolean;
  /** Its commands run in the sandbox (Settings, Rules). Once on for a thread it stays on while the setting isn't Off, so its tool list doesn't change under it. */
  sandboxed?: boolean;
  /** Its session began inside an automation run without the person's own MCP servers: it keeps that tool list until the session is forgotten. */
  strictMcp?: boolean;
  /** Its agent opened without the project's own settings, which would start things nobody allowed (electron/projecttrust.ts). */
  projectOff?: true;
  /** Started or woken with nobody there (Kip, a teammate, the kip command, a linked computer, PR Watch): the unattended limits apply, after a restart too. Cleared by the person's own message. */
  unattended?: true;
  /** Agent threads (ACP): the session began and the first message, which carries the agent's instructions and the remembered facts, has not gone yet. */
  preambleDue?: true;
  /** Provider id. Missing on threads from before providers: Claude. */
  provider?: string;
  model: string;
  effort: Effort;
  mode: PermissionMode;
  /** Ultracode, switched on for this thread by the person in the window (shared/ultra.ts). */
  ultra?: true;
  /** It is on and Claude Code said it can't run it here (the model, the plan or a setting). */
  ultraOut?: true;
  createdAt: number;
  updatedAt: number;
  /** Total spend reported by the agent across this thread's turns. */
  costUsd: number;
  /** ACP threads: modes and options the agent offers. */
  agent?: AgentState;
  /** Slash commands and skills the agent reported for this thread. */
  commands?: CommandInfo[];
  /** Claude Code's live background work (shells, monitors, subagents), as its last background_tasks_changed said; ambient ones left out. Cleared when the session closes and when the app starts. */
  tasks?: BackgroundTask[];
  /** Context window use after the last turn (Claude Code threads). */
  /** How full the model's window is after the last turn, and what fills it (the biggest parts, from Claude Code's own count). */
  context?: { used: number; max: number; parts?: Array<{ name: string; tokens: number }> };
  /** How long the service keeps this conversation in its prompt cache, as the last turn reported it. */
  cacheMs?: number;
  /** Out of quota with a reset time: the thread carries on by itself then. n: how many times in a row it has. */
  /** `free`: a thread on free models, all of them resting; `until` is when the first may be tried again. */
  /** `key`: the provider::model that is waited for. `moved`: the person picked another model meanwhile, so no timer runs. */
  wait?: { until: number; why: string; n: number; free?: true; key?: string; moved?: true };
  /** Pinned to the top of its project. */
  pinned?: boolean;
  /** Its own git worktree: the agent works here instead of the project folder. */
  /** `first`: the krypt/ branch it was made on, once its folder went while another branch was checked out in it (`branch`). */
  worktree?: { path: string; branch: string; base?: string; first?: string };
  /**
   * Claude Code reports cost and tokens as running totals for the session: the
   * last totals seen, so each turn can be counted on its own. ACP threads use only `cost`.
   */
  seen?: { cost: number; models: Record<string, Tally> };
  /** The address the preview panel shows: the app this thread is building. */
  preview?: string;
  /** The browser profile this thread's preview uses (its sign-ins). Picked by the person in the window; a copy of the thread does not keep it. */
  browserProfile?: string;
  /** Brought in from Claude Code's own session history. */
  imported?: boolean;
  /** Messages waiting for the current turn to end, sent one by one. */
  queue?: QueuedMessage[];
  /** The person stopped the turn (or it failed): the queue waits for them. */
  queuePaused?: boolean;
  /** A side chat: a copy of this thread's conversation to ask about without stopping it. */
  side?: string;
  /** This thread's newest side chat. */
  sideId?: string;
  /**
   * The remembered facts in this conversation's system prompt, fixed when its session began: a prompt that
   * changed with every saved fact would throw the cached conversation away. Later changes go with the next
   * message instead, and memTold is what the conversation has been told since (unset: only memBlock).
   */
  memBlock?: string[];
  memTold?: string[];
  /** Its first message looked for notes in the Brain (brain.noteFor). Once per conversation's life: what matches is named one time. */
  brainTold?: boolean;
  /** Whether this conversation's system prompt has the Smallest change block, fixed when its session began (`electron/smallcode.ts`), like memBlock. */
  smallCode?: boolean;
  /** When Claude Code last compacted this conversation: the next message may move to a smaller model (route.choose). */
  compactedAt?: number;
  /** A check failed for the second time in a row on this thread's model: Auto sends the next message one tier up (route.failed). Set too when the person asks for a bigger model (route.bigger). */
  stepUp?: number;
  /** Why it goes up, when it was not a failed check. */
  stepUpWhy?: string;
  /** Done with: out of the way in the sidebar, its worktree cleaned up. A new message brings it back. */
  settledAt?: number;
  /** The project's checks on the newest turn (electron/verify.ts): found and offered, or running now. The verdict goes on the turn's result line. */
  check?: { status: 'offer' | 'running'; commands: string[]; step?: number };
  /** The cache length Cache fit last told this thread about. */
  fitTold?: '5m' | '1h';
  /** Git snapshots around the newest turn, for the "Last turn" diff. */
  turnSnap?: { before: string; after?: string; at: number };
  /** Started by Kip: an approved plan can't take it past kip.capMode. */
  startedBy?: 'kip' | 'link';
  /** The linked computer that started this thread (its id in `settings.linkPeers`). */
  linkFrom?: string;
  /** Its own port for dev servers (worktree threads), so parallel threads don't clash. */
  port?: number;
  /** krypt.json setup in a new worktree. */
  setup?: { status: 'running' | 'done' | 'failed'; command: string };
  /** The pull request for this thread's branch, and whether the agent is woken up for it. */
  pr?: PullRequestWatch;
  /** The issue this thread was started from (the Issue threads plugin). */
  issue?: IssueLink;
  /** A teammate: another thread handed it a task, and gets its answer back when it finishes. */
  crew?: CrewTask;
  /**
   * Its agent holds no session with this conversation (moved to another agent, a copy, cut back, brought in, lost): the
   * next message carries what was said as text. `tid`: a side chat, whose conversation is that thread's, up to `upTo`.
   */
  /** The session of another agent this thread was brought in from (sessions.bring). */
  broughtFrom?: string;
  /** An agent's thread in a held automation run: `mode` is a cap on its own modes, whatever the person's default is. */
  held?: boolean;
  carry?: { how: 'switch' | 'copy' | 'cut' | 'import' | 'side' | 'lost'; from: string; tid?: string; upTo?: string };
  /** Moved to a backup model when its own ran out (the model it was on before). */
  failedOver?: { from: string; at: number; until?: number };
  /** Auto model: each message picks its model. false: the person picked one, so background routing leaves it alone too. */
  auto?: boolean;
  /** What Auto picked for the latest message, and why. */
  route?: RouteChoice;
  /** The sidebar folder it sits in, inside its project. */
  folder?: string;
  /** Out of the sidebar's list until this time. Main clears it early when the thread needs the person or its turn fails. */
  snoozeUntil?: number;
  /** Its turn ended, failed or started waiting on the person while it was not the thread on screen. Cleared when it is opened. */
  unread?: boolean;
  /** One of several threads sent the same prompt on different models: which set, its place in it, and how its last turn went. */
  compare?: CompareTag;
  /** A seat in a reping run (reping.ts): the driver, or a worker by number. Fixed when the thread is made: a driver has no tools. */
  reping?: RepingTag;
}

export interface RepingTag {
  id: string;
  role: 'driver' | 'worker';
  /** A worker's number, from 1. */
  n?: number;
}
/** briefing: the driver writes the first briefs. working: workers are on them. checking: the check command runs. judging: the driver reads the reports. asked: the driver asked the person. */
export type RepingStatus = 'briefing' | 'working' | 'checking' | 'judging' | 'asked' | 'paused' | 'done';
export interface RepingSeat {
  tid: string;
  /** provider::model, as the model lists give it. */
  pick: string;
  label: string;
  /** Its thread was deleted: the seat stays, so the other workers keep their numbers. */
  gone?: boolean;
}
/** A run: a driver model briefs and judges, worker models do the work, a round at a time. */
export interface Reping {
  id: string;
  name: string;
  task: string;
  pid: string;
  driver: RepingSeat;
  workers: RepingSeat[];
  /** The workers' permission mode. */
  mode: PermissionMode;
  /** A command run in the project folder after each round; the driver gets its result. */
  check?: string;
  /** How many rounds it may take. */
  rounds: number;
  /** How many it was given at the start: Continue gives it that many again. */
  step?: number;
  /** The round the workers are on, or were last on. */
  round: number;
  status: RepingStatus;
  note?: string;
  /** Workers still on this round's brief. */
  waiting?: string[];
  /** This round's reports, by worker thread. */
  reports?: Record<string, string>;
  /** The folder as it stood when the run's first round began and when this round began (git tree ids), to show the driver what changed. */
  base?: string;
  snap?: string;
  /** The driver was asked once already for a reply the app can read. */
  nudged?: boolean;
  /** When this round's briefs went out: the workers' edits and shared findings since then are this round's. */
  roundAt?: number;
  /** Stalled rounds (electron/stall.ts): the folder after the last round and how its check failed. */
  stall?: { tree?: string; out?: string; stalls?: number };
  /** What the driver said at the end. */
  summary?: string;
  at: number;
}
export interface RepingUse {
  tokens: number;
  /** Null when a model has no price. */
  cost: number | null;
}
export interface RepingView extends Reping {
  use: { driver: RepingUse; workers: RepingUse };
}
export interface RepingStart {
  pid: string;
  task: string;
  driver: string;
  workers: string[];
  mode: PermissionMode;
  rounds?: number;
  check?: string;
}

/** A thread's place in a compare set (the same prompt sent to several models). */
export interface CompareTag {
  /** Shared by the set's threads. */
  id: string;
  /** Its place in the set, from 1. */
  n: number;
  /** How its newest turn stands, as main last heard: finished, failed, or waiting on the person. */
  state?: 'done' | 'failed' | 'needs';
}

/** The organising fields the window may set on a thread (thread:organise). null clears one. */
export interface ThreadOrganise {
  folder?: string | null;
  snoozeUntil?: number | null;
  unread?: boolean;
}

/** What Check before send found (promptcheck.ts). */
export interface PromptCheck {
  clear: boolean;
  /** What the agent would have to guess, one short line each. */
  gaps: string[];
  /** A tighter version, only when unclear: placeholders in angle brackets where something is missing. */
  rewrite?: string;
}

/** A command run in one copy of a compare set (compareset.ts). */
export interface CompareCheck {
  ok: boolean;
  /** The end of what it printed. */
  output: string;
  ms: number;
  stopped?: boolean;
}

/** Every file any copy of a compare set changed since it started, and how each copy changed it. */
export interface CompareFiles {
  copies: Array<{ tid: string; ok: boolean; running?: boolean }>;
  files: Array<{ path: string; by: Record<string, { status: string; added: number; removed: number }> }>;
  /** Why there is nothing to pick between. */
  note?: string;
  /** The last gather, which can be put back. */
  undo?: { into: string; count: number };
}

/** What threads:compare answers: the threads it started, and what went wrong for the picks it couldn't start. */
export interface CompareResult {
  metas: ThreadMeta[];
  errors: string[];
}

/** A task one thread handed another (the teammate's side of it). */
export interface CrewTask {
  /** The thread that handed it over, and gets the answer. */
  lead: string;
  task: string;
  status: 'working' | 'done' | 'failed' | 'stopped' | 'reassigned';
  at: number;
  /** The teammate's last answer, as reported to the lead. */
  result?: string;
}

export interface QueuedMessage {
  id: string;
  text: string;
  /** Already copied into the app's folder where needed: paths only. */
  attachments?: OutgoingAttachment[];
  at: number;
  /** Written by the app, not typed (a teammate's answer, PR Watch): Auto model doesn't re-sort the thread on it. */
  machine?: boolean;
  /** What the app passes on from another thread, or keeps during a wait (electron/queue.ts): the person's next message lets it go, with no press of Send next. */
  app?: true;
}

/** The issue a thread was started from. Its text is not kept here: it goes to the agent once, with the first message. */
export interface IssueLink {
  kind: 'github' | 'gitlab' | 'linear';
  /** "owner/name#12", or Linear's "ENG-123". */
  ref: string;
  url: string;
  title: string;
  /** GitHub and GitLab: the repository and the number. */
  repo?: string;
  number?: number;
  /** GitLab: the site it is on. */
  site?: string;
  /** Linear: the identifier. */
  id?: string;
  /** Its text went to the agent with a message. */
  told?: boolean;
  /** Whether a pull request from this thread closes the issue when it merges: the person's answer (ChangesPanel), unset until asked. */
  close?: boolean;
}

/** An issue as read from its host, for the person to look at before a thread is started from it. */
export interface IssuePreview {
  kind: IssueLink['kind'];
  ref: string;
  url: string;
  title: string;
  state: string;
  author: string;
  labels: string[];
  comments: number;
}

export interface PullRequestWatch {
  /** Where it lives. Unset: GitHub. `site` is the GitLab it is on (https://gitlab.com or the person's own). */
  host?: 'gitlab';
  site?: string;
  repo: string;
  number: number;
  url: string;
  title: string;
  state: 'open' | 'closed' | 'merged';
  watch: boolean;
  /** The newest CI state seen for the head commit. */
  checks?: 'pending' | 'passing' | 'failing' | 'none';
  conflicts?: boolean;
  checkedAt?: number;
  error?: string;
  /** What the agent was already told about. */
  seen: { failedSha?: string; reviews: string[]; comments: string[]; conflictSha?: string };
  /** The newest review or comment there was when watching began (the host's clock): anything older counts as seen, on whatever page it is. */
  watchedAt?: number;
  /** PR Watch woke the agent settings.prWatchWakes times in a row with no word from the person: it holds what is new until they write. */
  held?: boolean;
  /** It holds what is new because the spending ceiling is reached (said once). */
  capHeld?: boolean;
}

/** One CI check on the pull request's newest commit (a check run or an old-style status). */
export interface PullRequestCheck {
  name: string;
  state: 'passing' | 'failing' | 'pending' | 'skipped';
  /** GitHub's own word for it (failure, timed_out, in_progress...), and its one-line summary when it gave one. */
  detail?: string;
  url?: string;
}

/** A review or a comment on the pull request, for the Pull request view. Its text was written on GitHub, by anyone. */
export interface PullRequestNote {
  /** r… a review, c… a comment on a line, i… a comment on the pull request itself. */
  id: string;
  kind: 'review' | 'line' | 'comment';
  author: string;
  bot?: boolean;
  /** review: what it decided. */
  verdict?: 'approved' | 'changes' | 'commented';
  /** line: where it is. `line` is missing when GitHub no longer has one. */
  path?: string;
  line?: number;
  /** line: the code has changed since, so the line is where it was. */
  outdated?: boolean;
  /** Its text (long ones are cut, like in PR Watch). May be empty for a review that only approved. */
  body: string;
  at: number;
  url?: string;
  /** The agent has not been told about it yet. */
  fresh: boolean;
}

/** The pull request as GitHub has it now (Changes panel, Pull request). */
export interface PullRequestDetails {
  /** Unset: GitHub. */
  host?: 'gitlab';
  repo: string;
  number: number;
  url: string;
  title: string;
  state: 'open' | 'closed' | 'merged';
  draft: boolean;
  author: string;
  /** The branch it comes from, and the one it goes into. */
  head: string;
  base: string;
  conflicts: boolean;
  commits?: number;
  files?: number;
  additions?: number;
  deletions?: number;
  /** The newest commit, short. */
  sha: string;
  checks: PullRequestCheck[];
  /** Why there are no checks to show (the token may not read them). The rest still loaded. */
  checksError?: string;
  notes: PullRequestNote[];
}

/** A dev server (or anything listening) that a thread or its terminal started. */
export interface ServerInfo {
  port: number;
  address: string;
  pid: number;
  name: string;
  /** The thread whose agent or terminal owns it. */
  tid?: string;
  thread?: string;
}

/** An agent process the app holds open for a thread, and the memory it and everything it started use. */
export interface OpenAgent {
  tid: string;
  thread: string;
  running: boolean;
  /** Background shells, subagents or monitors still alive in it: it is not closed early. */
  background?: number;
  /** Megabytes of the whole process tree (its MCP servers included). Null when the system would not say. */
  mb: number | null;
  /** How many processes that is. */
  procs: number;
}

/** Tokens and spend for one model. */
export interface Tally {
  input: number;
  output: number;
  cacheRead: number;
  cacheWrite: number;
  cost: number;
}

export type QuestionSpec = {
  question: string;
  header: string;
  multiSelect: boolean;
  options: Array<{ label: string; description: string }>;
};

export type Item =
  | {
      kind: 'user';
      id: string;
      text: string;
      at: number;
      /** The app wrote it (a goal's retry, a hook's output, a teammate's answer), not the person. */
      machine?: boolean;
      attachments?: Attachment[];
      /** Claude Code threads: sent with file checkpointing on, so the files can go back to this point. */
      checkpoint?: boolean;
      /** Other agents' threads: the folder as a git tree when this message's turn began, so the files can go back to it. */
      tree?: string;
      /** Auto model: what it picked for this message, and why. */
      routed?: { label: string; why: string };
    }
  | { kind: 'text'; id: string; text: string; parentToolId?: string | null }
  | { kind: 'thinking'; id: string; text: string }
  | {
      kind: 'tool';
      id: string;
      name: string;
      input: Record<string, unknown>;
      status: 'running' | 'done' | 'error';
      result?: string;
      parentToolId?: string | null;
      /** ACP agents describe a call with a title and a kind instead of a known tool name. */
      title?: string;
      toolKind?: string;
      diffs?: Array<{ path: string; oldText: string | null; newText: string }>;
      /** Pictures the tool handed the model (screenshots, captures), kept for the media strip. */
      pictures?: Attachment[];
    }
  | {
      kind: 'approval';
      id: string;
      toolName: string;
      input: Record<string, unknown>;
      title?: string;
      reason?: string;
      status: 'pending' | 'allowed' | 'denied';
      /** Nobody said no: the turn was stopped while it waited. */
      stopped?: boolean;
      /** True when "always allow" has rule suggestions to save. */
      canAlways: boolean;
      /** What "always" covers here, in words. `edits`: it lets every file change in this thread through. */
      always?: { note: string; edits?: true };
      /** ACP agents offer their own choices. */
      options?: Array<{ id: string; name: string; kind: string }>;
      toolKind?: string;
    }
  | {
      kind: 'signin';
      id: string;
      agent: string;
      methods: Array<{ id: string; name: string; description?: string; terminal: boolean }>;
      keyEnv?: string;
      status: 'pending' | 'done' | 'skipped';
    }
  | {
      kind: 'question';
      id: string;
      questions: QuestionSpec[];
      status: 'pending' | 'answered' | 'skipped';
      answers?: Record<string, string>;
    }
  | {
      kind: 'plan';
      id: string;
      plan: string;
      status: 'pending' | 'approved' | 'rejected';
      /** The person changed the plan before approving it: `plan` is their version. */
      edited?: boolean;
    }
  | {
      kind: 'result';
      id: string;
      ok: boolean;
      costUsd: number;
      /** What the turn ran on (a provider id): the thread may have moved since. Turns from before this was kept have none. */
      provider?: string;
      durationMs: number;
      /** Steps the model took. An agent that is not run by Claude Code does not say: 1. */
      turns: number;
      error?: string;
      /** Output tokens a second over the turn's own calls (Claude Code threads; not subagents). */
      tps?: number;
      /** tps is estimated from streamed characters (ACP agents report no per-call token counts). */
      tpsRough?: boolean;
      /** Claude Code threads: the last message of this turn, where a fork can branch off. */
      forkPoint?: string;
      /** What the project's own checks said about this turn's work. */
      verify?: Verified;
      /** What the app itself saved on this turn (Auto, a cheaper service, Trim), not what the prompt cache does anyway. Estimates, as the receipt has them. */
      saved?: { usd: number; pct: number; by: string[] };
    }
  | { kind: 'notice'; id: string; level: 'info' | 'warn' | 'error'; text: string; /** Set when the notice is a model declining on its provider's safety check: the thread shows it as its own card. */ refusal?: Refusal; /** Something the app did for the person just now (bus.did): one quiet line with this icon. */ did?: Did; /** The project's own settings were left out, or kept its agent from starting: a button shows what they would run and asks. */ projectRuns?: true; /** Asked for something in the person's apps with Desktop control off: a button turns it on. */ desktopOff?: true }
  /** An unattended run reached one of its limits and stopped: carry on, or leave it there. */
  | { kind: 'checkpoint'; id: string; text: string; status: 'pending' | 'continued' | 'stopped' }
  /** The person has the browser: the agent asked for them (a login, a code), or they took the wheel. */
  | { kind: 'handover'; id: string; reason: string; url?: string; byPerson: boolean; status: 'pending' | 'done' | 'declined' }
  /** An agent asked for a secret (electron/secretask.ts). The value is typed into this card and never kept in it. `why` is the agent's own sentence. */
  | { kind: 'secret'; id: string; name: string; why: string; /** What this name changes for the programs the app starts (shared/envfile.ts warnName), when it is one worth a word. */ warn?: string; status: 'pending' | 'saved' | 'declined' | 'cancelled' }
  /** Something the agent would like remembered: saved only once the person says so. */
  | { kind: 'memory'; id: string; factId: string; text: string; /** A note for the Brain (electron/brain.ts) rather than a fact. */ note?: { title: string; folder: string; body: string; replaces?: boolean; /** A lesson, and what it was learned from. */ learned?: string; /** The version it replaced, to put back. */ was?: number }; status: 'pending' | 'saved' | 'dismissed' };

export interface ThreadView {
  meta: ThreadMeta;
  items: Item[];
  running: boolean;
}

import type { FreeFound, FreeProposal, FreeSource, FreeSourceSetting } from './free';

export interface Settings {
  /** Commands run after tool calls and turns (Settings, Rules). */
  hooks?: Hook[];
  /** Offer rules read from the person's own answers to approval cards (Settings, Rules). Unset: on. */
  ruleIdeas?: boolean;
  /** Ideas they said no to. */
  ruleIdeasOff?: string[];
  /** Agent templates (Settings, Templates). Saved only from the window. */
  templates?: AgentTemplate[];
  defaultModel: string;
  defaultEffort: Effort;
  defaultMode: PermissionMode;
  /** Empty: the Claude Code build bundled with the app. */
  claudePath: string;
  /** The code editor a clicked file name opens in: the one last picked under Open in (an id from the fixed list in `electron/editor.ts`). Set by main only. */
  editorId?: string;
  discordPresence: boolean;
  flatVisuals: boolean;
  /** How the app looks: accent, backdrop, glass, corners, size, fonts, code colours, width, motion (Settings, Appearance; `shared/look.ts`). Missing: Krypt's own. */
  look?: Look;
  /** The home screens, the layout and the person's own CSS (`shared/profile.ts`). Missing: the app as it ships. Live values of the profile in use, as `look` and `railPins` are. */
  homes?: Homes;
  shell?: Shell;
  css?: OwnCss;
  /** Every profile and the one in use. Written by main alone (`myprofiles:do`): `settings:save` drops both. */
  profiles?: Profile[];
  profileId?: string;
  defaultProvider: string;
  /** Desktop notification when a thread finishes or needs you while the window is in the background. */
  notifications: boolean;
  /** ElevenLabs speech to text model for voice input. */
  voiceModel: string;
  /** ISO-639 language of speech, or empty to detect it. */
  voiceLanguage: string;
  /** What happens when the person stops talking (shared/silence.ts): the words go in the box, or are sent, or it listens until the button is pressed. Missing: box. */
  voiceEnd?: 'box' | 'send' | 'press';
  /** Usage, savings and the share card in dollars or in tokens. Missing: dollars, unless there are only tokens to show. */
  usageUnit?: 'cost' | 'tokens';
  /** A Read aloud button on replies, spoken by the computer's own voices. Missing: on. */
  readAloud?: boolean;
  /** After a turn, the text model offers a likely next message as grey text in the empty message box (Tab takes it). Missing: off. */
  suggestNext?: boolean;
  /** Local voices (electron/piper.ts): replies are read by Piper instead of the system's voices. Missing: off. */
  piper?: boolean;
  /** Piper's program and its voice (.onnx, with the .onnx.json beside it). Picked in a dialog only (piper:pick). */
  piperProgram?: string;
  piperModel?: string;
  /** The voice (its voiceURI), or empty for the system's default. */
  readVoice?: string;
  /** Speaking speed, 1 is normal. */
  readRate?: number;
  /** Closing the window leaves the app in the tray, so automations keep running. */
  keepInTray: boolean;
  /** Start with the computer (hidden, in the tray). */
  openAtLogin: boolean;
  /** The start entry was written once: gone or switched off since, the person did that in their system's own settings. */
  loginSet?: boolean;
  /** Said once, at the first close: Kip is still in the tray. */
  trayTold?: boolean;
  /** Port for automation URL triggers on 127.0.0.1. 0 turns them off. */
  hookPort: number;
  /** Kip's island along the top of the screen. */
  island: boolean;
  /** The island stays out of sight until the mouse touches the top center of the screen (or something needs you). */
  islandAutoHide: boolean;
  /** The thread dock along the edge of the screen (electron/dock.ts). Missing: off. */
  dock?: boolean;
  /** The dock and Kip's bar tucked away by their eye buttons (a click on the small arrow brings them back). */
  dockTucked?: boolean;
  islandTucked?: boolean;
  /** Floating Kip: his head on the desktop, a click texts him (electron/float.ts). Missing: off. */
  float?: boolean;
  /** Missing: medium. */
  floatSize?: FloatSize;
  /** The middle of his head on the screen, where the person last dropped him. */
  floatAt?: { x: number; y: number };
  /** Which edge. Missing: right. */
  dockSide?: 'right' | 'left';
  /** Only a sliver at the edge until the mouse touches it, unless something waits on the person. Missing: off. */
  dockAutoHide?: boolean;
  /** The command center (electron/center.ts): one shortcut for the whole computer brings it up. Off only when false. */
  center?: boolean;
  /** Its shortcut: one of CENTER_KEYS (shared/center.ts). */
  centerKey?: string;
  /** Agents may use Chrome through the Kip Agent extension, while it is connected. */
  browser: boolean;
  /** Carry on, by themselves, threads whose turn was cut off when the app last closed (off: they are only listed on the home screen). */
  pickUpCutOff?: boolean;
  /** Shared findings: the find_findings and share_finding tools, and matching notes in briefs and teammates' tasks. */
  findings?: boolean;
  /** Thread messages: threads_here and write_to_thread, for the threads of one project to write to each other. */
  threadMail?: boolean;
  /** When the Chrome extension was last connected. Threads carry the chrome tools while this is recent, connected or not, so a dropped connection doesn't change their tool list. */
  browserSeen?: number;
  /** Look for a new version by itself and download it (on Linux only say so). Installing always waits for a press. Off: only when asked. */
  autoUpdate: boolean;
  /** The first-run guide was finished or skipped. */
  onboarded: boolean;
  /** Claude had no sign-in the last time it was looked at (runner.account). Unset: not looked at yet. */
  claudeOut?: boolean;
  /** Whose plan the usage page compares with (a provider id). Unset: Claude, or without a Claude sign-in the agent used most. */
  planProvider?: string;
  /** Where Kip and threads without a project keep their files. Missing: `Kip Agent` in the home folder. */
  homeDir?: string;
  /** Kip's folder, once he has one: a session can only be picked up in the folder it began in, so it moves only while he has none. */
  kipDir?: string;
  /** The quick tour after the setup guide was finished or skipped. */
  tourDone?: boolean;
  /** Checks per project id (electron/verify.ts). Commands: saved only through checks:set, from the window. */
  checks?: Record<string, ProjectChecks>;
  /** Say in the thread when the app steps in: moves up a model, blocks a repeat, changes the cache length. On unless false. */
  showDid?: boolean;
  /** Guess what a message will cost, from past tasks like it. On unless false. */
  costGuess?: boolean;
  /** Tips the person has closed for good (src/components/Loops.tsx). */
  tipsSeen?: string[];
  /** The guide was shown on the first start of an installed copy (it shows once there even when the data came from a development build). */
  installGuided?: boolean;
  /** What Kip runs on, when not what new threads start on: Claude, a model server or another agent that takes the app's tools over http. */
  kipProvider?: string;
  kipModel?: string;
  /** Kip asks the person before he starts, messages or stops a thread, runs an automation or starts a job. Off (unset): he acts and says so. */
  kipAsk?: boolean;
  /** What threads Kip starts or messages may do without asking. bypassPermissions: they start in Full access, whatever the person's default. Any other: a limit below that default. Unset: the default. */
  kipMaxMode?: PermissionMode;
  /** Threads get tell_kip, to report done, stuck or needs you. Unset: on. */
  kipReports?: boolean;
  /** A report wakes Kip at once (a turn of his). Off (unset): it waits for the person's next message to him. */
  kipWake?: boolean;
  /** Which one-time moves of old defaults this install has had (3: Auto's everyday tier runs at high effort). */
  presetRev?: number;
  /** Every model each agent or server has listed here, by provider id (newmodels.ts), so each new one is told once. Written by the app, never by a settings save. */
  modelsSeen?: Record<string, string[]>;
  /** Newer models to tell the person about, until they switch to one or close its note (newmodels.ts). Written by the app. */
  newModels?: NewModel[];
  /**
   * Other agents' models with their list prices, per agent id, in the agent's own order: written by the app when an
   * agent's model list is seen (`route.learn`), never by a settings save. Auto sorts an agent by these.
   */
  pricedModels?: Record<string, PricedModel[]>;
  /**
   * What Auto goes by on an agent whose prices say nothing: a small model by its name, or thinking levels on the one
   * model it is on (`shared/agentTiers.ts`, guess). Written by the app when an agent's lists are seen.
   */
  agentGuess?: Record<string, AgentGuess>;
  /** When the public price list those came from was read. */
  pricesAt?: number;
  /** Simple or Advanced (src/lib/simple.ts). Missing: Advanced; a new install picks in the first-run guide. */
  experience?: 'simple' | 'advanced';
  /** The icons on the left bar, in order (src/lib/rail.ts). Missing: the app's own pick. */
  railPins?: string[];
  /** Icons the bar had when the pins were last changed: one added to the app later shows until it is unpinned. */
  railSeen?: string[];
  /** Kip Brain: the notes, the two tools and the names with a first message. Missing: on. */
  brain?: boolean;
  /** Write lessons from work that was put right or took long, and give them to threads that ask for the same kind (electron/learn.ts). Missing: on. */
  learn?: boolean;
  /** A thread that hit a usage limit with a known reset time carries on by itself when it resets. */
  resumeAtReset: boolean;
  /** The run limits above also apply to threads nobody typed into: ones Kip, a teammate or the CLI started, and turns PR Watch woke. */
  unattendedLimits: boolean;
  /** Don't start unattended work on a model that just answered "out of credit" or "limit reached" until it resets. */
  breaker: boolean;
  review?: ReviewPrefs;
  /** Tools that let a Claude Code thread drive its own copy of the preview: off, pages on this computer and project files, or any web page. Missing: off. */
  previewTools?: 'off' | 'local' | 'web';
  /** How many days back the board looks (threads at work always show). */
  boardDays?: number;
  /** Turns a thread's goal may take unless the person says otherwise (1 to 20). */
  goalTurns?: number;
  /** Claude Code's command sandbox: shell commands limited to the thread's folder, with the network held to a list. */
  sandbox?: SandboxPrefs;
  /** What a model costs per million tokens, where Claude Code's own figures don't apply: provider::model. The person's own entries. */
  prices: Record<string, { input: number; output: number }>;
  /** How many times in a row PR Watch may wake a thread's agent with no message from the person between. 0: no limit. */
  prWatchWakes: number;
  /** Leave out Claude Code tools this app has no use for (UNUSED_TOOLS), so every request is smaller. */
  leanTools: boolean;
  /** Windows: when Git Bash is installed, agents get Bash only, not PowerShell as well (about 5,000 tokens a request). */
  bashOnly: boolean;
  /** Which skills Claude Code threads see: all, or only these (names from the skills list). Kip sees none. */
  threadSkills: 'all' | string[];
  /**
   * How long Claude keeps a conversation cached, for threads you talk to on Claude itself. auto: Claude Code's own choice
   * (an hour on a Claude plan, five minutes on an API key). An hour costs more to write and saves re-sending after a break.
   */
  cacheTtl: 'auto' | '5m' | '1h';
  /** Compact a conversation once it is this many tokens long. 0: Claude Code's own default, which its docs put at about 400k on current models with a million-token window, and near the whole window on smaller ones. */
  compactAt: number;
  /** Load your own MCP servers (user settings, plugins, a project's .mcp.json) in Kip and in automation runs. The app's connectors always load. */
  ownMcp: { kip: boolean; automations: boolean };
  /** The same MCP servers in ordinary threads. Missing: on (as Claude Code itself does). Off: threads get the app's connectors only, and start no copy of those servers. */
  ownMcpThreads?: boolean;
  /** Names of the person's own MCP servers that no thread, Kip or run loads (Claude Code's deniedMcpServers). */
  ownMcpOff?: string[];
  /** Names of their own MCP servers that sessions have reported, for the list in Settings. The main process adds to it. */
  ownMcpSeen?: string[];
  /** Every thread is told what Kip remembers about the user. */
  shareMemory: boolean;
  /** Standing approval rules, checked before every tool call. */
  rules: ApprovalRule[];
  /** Stop a thread that keeps making the same call. */
  loopGuard: boolean;
  /** A turn that ends with nothing at all is tried once more. */
  emptyRetry: boolean;
  /** Limits for unattended automation runs, unless an automation sets its own. */
  runLimits: RunLimits;
  /** Minutes a thread's agent process stays open after its last turn. Missing: 15. */
  idleClose?: number;
  /** How many idle Claude Code processes stay open at once; the ones idle longest close first. 0: no limit. Missing: 4. */
  idleKeep?: number;
  /** An idle agent with a background command, subagent or monitor still alive stays open (four hours at most) instead of closing on the idle timer. */
  idleKeepBusy?: boolean;
  /** Open a closed thread's agent when the person starts to type in it. Missing: no, it starts at Send. */
  openAhead?: boolean;
  /** Close idle agents when the computer has less free memory than this many megabytes. 0: never. Missing: 1024. Windows and Linux. */
  idleLowMem?: number;
  /** A ceiling on what the app spends a day and a month (USD, 0: none). Past it nothing starts by itself; the person's own messages still go. */
  spendCap?: SpendCap;
  /** A page on this network where a phone can see threads and answer approvals. */
  phone: boolean;
  phonePort: number;
  /** What the phone page may do with threads: nothing (a line each), read them, or read, message and stop them. Missing: all of it. */
  phoneThreads?: 'off' | 'read' | 'full';
  /** Approvals and Kip through the user's own Telegram bot. */
  telegram: boolean;
  /** Also tell Telegram when a thread finishes. */
  telegramDone: boolean;
  /** Desktop tools: off, pictures of the screen only, or the mouse and keyboard too. Missing: on (act) on Windows, off elsewhere (shared/desk.ts). A thread uses them only after the person hands it the desktop, or put it in Full access. */
  desktopTools?: 'off' | 'look' | 'act';
  /** Turned on while on Saver, which leaves the desktop tools out to save tokens. Picking Saver again clears it. */
  desktopSaver?: boolean;
  /** How long a handed-over desktop stays with a thread without a call, in minutes (1 to 60). Missing: 10. */
  desktopMinutes?: number;
  /** Handing over the desktop first asks which window: the agent then sees and uses only that one (a remote desktop window, say). Missing: the whole screen. */
  desktopOneWindow?: boolean;
  /** The Live window (electron/live.ts): kept on top, and where it was. */
  livePinned?: boolean;
  liveBounds?: { x: number; y: number; width: number; height: number };
  /** A press that sends, deletes, pays or the like asks the person first, in any mode. Missing: on. */
  desktopAsk?: boolean;
  /** How many of the latest pictures from tool results (screenshots) go to free models and OpenAI-style servers, which take them only in a message of their own. Missing: 2. 0: none, the word "[image]" as before. */
  toolPictures?: number;
  /** The picture reader: a Claude Code model (`provider::model`, Claude or an Anthropic-style server) that describes pictures for a free model or OpenAI-style server that refused them. Missing or empty: off, and such a model gets a note in each picture's place. */
  visionModel?: string;
  /** Linked computers: this computer listens on its Tailscale address for the person's other copies of Kip Agent, and Kip can start and follow threads on them. Missing: off. */
  link?: boolean;
  /** The port it listens on. Missing: 47951. */
  linkPort?: number;
  /** This computer's name on the others. Missing: its host name. */
  linkName?: string;
  /** What a linked computer may reach here: the threads it started, or also the ones the phone page lists. Missing: own. */
  linkReach?: 'own' | 'all';
  /** The linked computers. Changed only by linking and unlinking from the window, never through a settings save. */
  linkPeers?: LinkPeer[];
  /** Recording: the preview and Android tools get a `record` tool that saves an .mp4 in the thread's folder. Missing: off. */
  recording?: boolean;
  /** The longest a recording runs, in seconds (5 to 180). Missing: 30. */
  recordSeconds?: number;
  /** Krypt Pay: a thread's agent works with the person's own shop on krypt.cc through its API. Missing: off. */
  kryptPay?: boolean;
  /** With a live key: none refuses every change, ask asks before each one whatever the thread's mode, mode asks only before what cannot be undone or reaches a buyer, full adds no question of its own. Missing: ask. */
  kryptPayChanges?: 'none' | 'ask' | 'mode' | 'full';
  /** The models each agent said it has, as last seen (agentmodels.ts): the model menu offers them before a thread starts. Written by main only. */
  agentModels?: Record<string, { /** The id of the agent's own model option. */ option: string; models: AgentModel[]; at: number }>;
  /** Agents that were asked for their models once by the app itself (main.ts): not asked again unless the person presses Test. */
  agentModelsAsked?: string[];
  /** Krypt Bio (kryptbio.ts): report token counts to the person's own page on krypt.cc. Missing: off. */
  kryptBio?: boolean;
  /** With Krypt Bio on: also say when an agent is working, for the page's light. Missing: on. */
  kryptBioWorking?: boolean;
  /** Trim: long tool output is shortened before the model reads it, and kept on this computer to read back. Missing: off. */
  trim?: boolean;
  /** Keys, tokens and private keys in what a tool hands back are replaced before the model reads them (secretguard.ts). Missing: on. */
  hideSecrets?: boolean;
  /** After a model declines a request, a line above the message box points at Krypt Code (KryptCodeTip.tsx). Missing: on. */
  kryptCodeTip?: boolean;
  /** An agent is told about Krypt Pay, Bio or Code when a message is about what they do (shared/kryptfits.ts). Missing: on. */
  kryptFits?: boolean;
  /** Streamer mode: names, mail, addresses, keys and money are hidden in every window of the app, its terminal included, and notifications name no thread (electron/sharing.ts, src/lib/mask.ts). */
  screenShare?: boolean;
  /** Streamer mode leaves dollar figures readable. Missing: they are hidden. */
  shareMoney?: boolean;
  /** Words of the person's own that streamer mode hides as well, with commas between. */
  shareWords?: string;
  /** A recursive delete whose path is the root, home or everything here when a variable is empty is refused (wipeguard.ts). Missing: on. */
  wipeGuard?: boolean;
  /** An edit of a file another AI is changing is held once, and the AI reads the file again (clash.ts). Missing: on. */
  fileGuard?: boolean;
  /** Output longer than this many characters is shortened. Missing: 6000. */
  trimOver?: number;
  /** About how many characters of it stay. Missing: 2000. */
  trimKeep?: number;
  /** Which output: shell commands only, or the text answers of tool servers too. Missing: shell. */
  trimTools?: 'shell' | 'all';
  /**
   * Outline first (`electron/outline.ts`): a whole read of a file with at least this many lines is answered with its
   * start and an outline by line number, and the agent reads the parts it needs. 0: off. A Token use knob the presets own.
   */
  readOutline: number;
  /**
   * Lean page reads (`electron/pagelean.ts`): how much one read of a web page hands back, in the Chrome tools and the
   * preview tools. `full`: the page text and up to 200 links and buttons; `lean`: 4,000 characters and 60, the ones on
   * screen first; `tight`: 2,500 and 30. A Token use knob the presets own.
   */
  pageRead: 'full' | 'lean' | 'tight';
  /**
   * Browse in a helper (`runner.ts`, `WEB_HELPER`): Claude Code threads get a `web` subagent that reads pages and works
   * the browser on the quick model and hands back only the answer, so pages never enter the thread's own conversation.
   * A Token use knob the presets own.
   */
  webHelper: boolean;
  /**
   * Checks in a helper (`runner.ts`, `helpers`): Claude Code threads get a `checks` subagent that runs tests, builds and
   * log searches on the quick model and hands back only what failed. A Token use knob the presets own, switched on the
   * Plugins page.
   */
  checksHelper: boolean;
  /** Batch reads (`electron/look.ts`): one tool for several reads, searches and listings in a single call. A knob the presets own. */
  lookTool: boolean;
  /** Fresh thread offer (`FreshTip.tsx`): a line above the message box of a long thread, to carry on in a new one with a short note. A knob the presets own. */
  freshOffer: boolean;
  /** Cache fit (`electron/cachefit.ts`): the cache length of a thread on Claude itself follows how the person pauses in it. A knob the presets own. */
  cacheFit: boolean;
  /** Instruction check (`electron/instrfiles.ts`): say once per project when its instruction files are large. On unless false. */
  instrCheck?: boolean;
  /** Smallest change (`electron/smallcode.ts`): new Claude Code conversations are asked for the least code that fully does the job. No preset owns it. Missing: off. */
  smallCode?: boolean;
  /**
   * What the usage scan found for each model, by `provider::model` (`electron/scan.ts`, `shared/tune.ts`): new
   * conversations on that model carry this preset in place of the app-wide one. Changed by a scan the person started,
   * or cleared in Settings, Token use.
   */
  tuned?: Record<string, TunedSet>;
  /** The size last told, by project and agent kind, so the line comes back only when the files grew. */
  instrTold?: Record<string, number>;
  /** Krypt Marketo: a thread's agent gets the hub's own tools (reels, and the person's Instagram, X, TikTok and YouTube accounts). Missing: off. */
  marketo?: boolean;
  /** What an agent may do in Marketo: look refuses everything that is not a read, ask shows an approval card before each change whatever the thread's mode, mode follows the thread's mode. Missing: mode. */
  marketoUse?: 'look' | 'ask' | 'mode';
  /** Whether a tool call may open Marketo when it is closed (its own bridge does that). Missing: on. */
  marketoLaunch?: boolean;
  /** Krypt Editor: a thread's agent gets the editor's own tools (cut, caption, reframe and export the open project). Missing: off. */
  kryptEditor?: boolean;
  /** As marketoUse. Tools that spend credits, record the screen or reach Marketo ask at every level but look. Missing: mode. */
  kryptEditorUse?: 'look' | 'ask' | 'mode';
  /** Whether a tool call may open the editor when it is closed (its own bridge does that). Missing: on. */
  kryptEditorLaunch?: boolean;
  /** The Issue threads plugin: a thread started from a GitHub, GitLab or Linear issue. */
  issueThreads?: boolean;
  /** The GitLab plugin: PR Watch and opening a merge request for a branch whose origin is GitLab. The token is in secrets. */
  gitlab?: boolean;
  /** The person's own GitLab, a host name ("gitlab.example.com"). Saved only through gitlab:set: the token is sent there. */
  gitlabHost?: string;
  /** Codebase search (electron/codesearch.ts): a local index of each thread folder, searched by meaning. Missing: off. */
  codeSearch?: boolean;
  /** The embedding model's name in Ollama or LM Studio. Missing: nomic-embed-text. */
  codeSearchModel?: string;
  /** The embedding server's port on 127.0.0.1 (the only host). Missing: 11434, Ollama's. */
  codeSearchPort?: number;
  /** Databases (electron/databases.ts): a thread's agent reads tables and runs SQL on the databases below. Missing: off. */
  dbTools?: boolean;
  /** Rows a query hands back at most. Missing: 200. */
  dbRows?: number;
  /** The databases, without their connection strings (those are in secrets). Saved only through db:save from the window. */
  dbConnections?: DbConnection[];
  /** Docker tools: a thread's agent lists containers, reads logs, and starts, stops or restarts one. Missing: off. */
  dockerTools?: boolean;
  /** Agents may ask for a secret with a card (electron/secretask.ts). The value is typed in the window and saved as an env variable. */
  envAsk?: boolean;
  /** Env variables saved as one op:// reference are read with the person's own `op` program (electron/opref.ts). Saved from the window only (env:refs). */
  opRefs?: boolean;
  /** Agents and services whose own usage limits are not read for the sidebar (electron/agentlimits.ts). Missing: every one that is on is read. */
  agentLimitsOff?: string[];
  /** The account new threads ran on was removed: its service. The app does not put them on another account of it by itself. Gone once a default is picked. */
  defaultLeft?: string;
  /** Which containers those tools reach: all, or only ones Docker Compose started from the thread's folder. Missing: all. */
  dockerScope?: 'all' | 'project';
  /** Offline dictation: the microphone button transcribes on this computer with whisper.cpp instead of ElevenLabs. Missing: off. */
  dictationLocal?: boolean;
  /**
   * Which engine offline dictation uses: Parakeet (its model fetched by the app, electron/speechmodel.ts) or whisper.cpp
   * (the person's own program and model). Unset: whisper.cpp when a whisper model was picked before, else Parakeet.
   */
  dictationEngine?: 'parakeet' | 'whisper';
  /** The whisper-cli program, picked in a file dialog. Missing: `whisper-cli` on the PATH. Never set through a settings save. */
  dictationProgram?: string;
  /** The ggml speech model file, picked in a file dialog. Never set through a settings save. */
  dictationModel?: string;
  /** Share a preview: the preview panel can make a temporary public link to a local site with cloudflared. Missing: off. */
  previewShare?: boolean;
  /** Minutes a shared link lives before it is stopped. Missing: 30. */
  shareMinutes?: number;
  /** Email addresses (or *@domain) that may open a shared link, comma-separated; they get a one-time code. Missing: anyone with the link. */
  shareMail?: string;
  /** Image generation: a thread's agent makes pictures with the person's own ComfyUI server. Missing: off. */
  imageGen?: boolean;
  /** The ComfyUI server's address. Missing: ports 8188 and 8000 on this computer. */
  imageGenUrl?: string;
  /** The image model (checkpoint) to use. Missing: the first one the server lists. */
  imageGenModel?: string;
  /** Sampling steps: more is slower and often better. Missing: 20. */
  imageGenSteps?: number;
  /** The side of a picture when the agent names none: 512, 768 or 1024. Missing: 512. */
  imageGenSize?: number;
  /** Screen reading: the picture tools (iPhone, Android, Desktop) get a `text` tool that reads the words in a screenshot on this computer. Missing: off. */
  ocr?: boolean;
  /** With screen reading on: add the words to every screenshot those tools take. Missing: only when asked. */
  ocrWith?: boolean;
  /** Android tools: a thread's agent works with an Android emulator through the SDK's adb. Missing: off. */
  androidTools?: boolean;
  /** The device to start (a name from Android Studio's Device Manager). Missing: the only one. */
  androidAvd?: string;
  /** Show the emulator's own window. Missing: shown. */
  androidWindow?: boolean;
  /** Memory for the emulator in megabytes. Missing or 0: what the device itself says. */
  androidMemory?: number;
  /** Also use a phone plugged in by USB (it holds its owner's own data). Missing: emulators only. */
  androidReal?: boolean;
  /** iPhone tools: a thread's agent works with a virtual iPhone the person runs in vphone-windows. Missing: off. */
  iphoneTools?: boolean;
  /** The emulator's control port on this computer. Missing: 4456. */
  iphonePort?: number;
  /** Linux: the emulator's control socket file. Missing: /tmp/vphone-vsock/3.sock. */
  iphoneSocket?: string;
  /** Browser profiles for the preview. Made and filled only from the window. */
  browserProfiles?: BrowserProfile[];
  /** Approvals and Kip through the user's own Discord bot. */
  discordBot?: boolean;
  /** Discord usernames the bot answers. Saved only through phone:setDiscordNames. */
  discordNames?: string[];
  /** The bot also answers a message that mentions it in a server. Off: direct messages only. */
  discordServers?: boolean;
  /** Also tell Discord when a thread finishes. */
  discordDone?: boolean;
  /** Free model services: on or off, and which models, per service. */
  freeSources: Record<string, FreeSourceSetting>;
  /** Which free service to try first. */
  freeOrder: string[];
  /** Free gateways the person added themselves. */
  freeCustom: FreeSource[];
  /** Look through a public price list once a week for free gateways the app does not know. */
  freeFinder: boolean;
  /** What that look found last. */
  freeFound?: FreeFound;
  /** Gateways Kip proposed, waiting for the person to add or dismiss. */
  freeProposed: FreeProposal[];
  /** A message sent while the agent works: wait for the turn to end, or go in now and steer it. */
  followUp: 'queue' | 'steer';
  /** Model for thread titles, commit messages and pull request text ("provider::model"). Empty: a cheap default. */
  textModel: string;
  /** Name new threads with a model call instead of their first words. */
  aiTitles: boolean;
  /** Settle threads nobody touched for this many days. 0: never. */
  autoSettleDays: number;
  /** Projects whose krypt.json setup command the person allowed: project id -> the command. */
  trustedSetup: Record<string, string>;
  /** Other krypt.json commands (teardown, actions) the person allowed, by project: exact command lines. Granted only in the app's own dialog. */
  trustedCommands?: Record<string, string[]>;
  /** What a project's own agent settings start by themselves that the person allowed, by project: hashes of each part (electron/projecttrust.ts). Granted only in the app's own dialog. */
  trustedRuns?: Record<string, string[]>;
  /** Backups ("provider::model", in order) a Claude Code thread moves to when its model runs out of quota. */
  failover: string[];
  /** At a limit, a thread moves to the person's other account of the same service by itself. Off unless they turn it on, on the account's card. */
  accountSwitch?: boolean;
  /** Share new work (electron/spread.ts): a new thread starts on whichever of these AIs (provider ids) has room. Missing or off: on the default. */
  share?: { on: boolean; ais: string[] };
  /** What an agent wants remembered waits for the person's yes. */
  confirmMemories: boolean;
  /** Agents' Brain notes wait for the person's yes. Missing: they go in at once, with a way to take each out. */
  brainAsk?: boolean;
  /** What the person pays a month for their Claude plan, to set against API prices. 0: they pay per token. */
  planPrice: number;
  /** Auto model: each message goes to the cheapest model that can do it (electron/route.ts). */
  routing: RoutingSettings;
  /** The kip command line tool may start and read threads. */
  cli: boolean;
  /** It was put on the PATH once; taken off by hand since, it stays off. */
  cliPathSet?: boolean;
  /** Keyboard shortcuts the person changed: action id -> combination ("Ctrl+Shift+K"). The rest are the defaults in src/lib/keys.ts. */
  keys: Record<string, string>;
}

/** A rule that runs before a tool call: ask first, or never allow it. */
export interface ApprovalRule {
  id: string;
  name: string;
  enabled: boolean;
  /** Tool names, comma separated; * matches anything (mcp__chrome__*). */
  tools: string;
  /** Words in the call (its command, path or input), or /a regex/. Empty: every call to those tools. */
  match: string;
  /** allow: answer the approval for the person. It needs tools or words to match, and never applies in Plan mode. */
  action: 'ask' | 'deny' | 'allow';
  /** Only threads of this project. Empty: every project. */
  projectId?: string;
}

export interface SandboxPrefs {
  /** off; unattended: threads nobody typed into (automations, Kip's, teammates, the kip command); all: every Claude Code thread. */
  mode: 'off' | 'unattended' | 'all';
  /** Domains sandboxed commands may reach (wildcards like *.npmjs.org). */
  domains: string[];
  /** Refuse any other domain outright instead of asking. */
  strictNetwork: boolean;
  /** The agent may not ask to run a command outside the sandbox. */
  noEscape: boolean;
  /** When the sandbox can't start on this computer: stop the thread (true) or run without it and say so (false). */
  required: boolean;
}

export const DEFAULT_SANDBOX: SandboxPrefs = {
  mode: 'off',
  domains: ['registry.npmjs.org', '*.npmjs.org', 'github.com', '*.github.com', '*.githubusercontent.com', 'pypi.org', 'files.pythonhosted.org', 'crates.io', 'static.crates.io'],
  strictNetwork: false,
  noEscape: false,
  required: true,
};

export interface SpendCap {
  day: number;
  month: number;
  /** Count Claude turns at API prices. Off for a plan login, where a turn costs nothing extra. Missing: counted. */
  claude?: boolean;
}

export interface RunLimits {
  /** Pause and ask after this many minutes of work. 0: no limit. */
  minutes: number;
  /** Pause and ask after this many tool calls. 0: no limit. */
  tools: number;
  /** Stop the run past this spend (Claude only). 0: no limit. */
  usd: number;
}

export const DEFAULT_RULES: ApprovalRule[] = [
  // git push, with the options that can stand between the two words (git -C "/a b" push, git --no-pager push).
  { id: 'push', name: 'Pushing with git', enabled: true, tools: 'Bash, PowerShell', match: '/\\bgit(?:\\.exe)?["\']?(?:\\s+(?:(?:-c|--git-dir|--work-tree|--namespace)\\s+(?:"[^"]*"|\'[^\']*\'|[^\\s"\'])+|--?[\\w-]+(?:=(?:"[^"]*"|\'[^\']*\'|[^\\s"\'])+)?))*\\s+push\\b/', action: 'ask' },
  { id: 'publish', name: 'Publishing a package', enabled: true, tools: 'Bash, PowerShell', match: '/\\b(npm|pnpm|yarn|cargo)\\s([^\\n;|&]*\\s)?publish(?=[\\s;|&)"\'`]|$)/', action: 'ask' },
  // A delete with a recursive option, however it is spelled: -rf, -fr, -r -f, --recursive, PowerShell's -Recurse and its short forms, cmd's /s.
  { id: 'wipe', name: 'Deleting folders (rm -rf and the like)', enabled: true, tools: 'Bash, PowerShell', match: '/(^|[\\s;|&({"\'`\\/\\\\])(rm|ri|rd|rmdir|del|erase|Remove-Item)\\s(([^\\n;|&]|[\\\\`]\\r?\\n)*\\s)?(-[dfiprvwx]*r[dfiprvwx]*|--recursive|-re?c?u?r?s?e?|(\\/[a-z])*\\/s(\\/[a-z])*)(?=[\\s:;|&)}"\'`]|$)|Remove-Item[^\\n]*-Recurse/', action: 'ask' },
  { id: 'web', name: 'Clicking and typing in Chrome', enabled: false, tools: 'mcp__chrome__click, mcp__chrome__type, mcp__chrome__press_key', match: '', action: 'ask' },
];

export const DEFAULT_SETTINGS: Settings = {
  defaultProvider: 'claude',
  defaultModel: DEFAULT_CLAUDE,
  defaultEffort: 'high',
  defaultMode: 'default',
  claudePath: '',
  discordPresence: true,
  flatVisuals: false,
  notifications: true,
  voiceModel: 'scribe_v3',
  voiceLanguage: '',
  keepInTray: true,
  openAtLogin: true,
  hookPort: 47940,
  island: true,
  islandAutoHide: true,
  browser: true,
  autoUpdate: true,
  onboarded: false,
  resumeAtReset: true,
  unattendedLimits: true,
  breaker: true,
  prices: {},
  prWatchWakes: 4,
  leanTools: true,
  bashOnly: true,
  threadSkills: 'all',
  cacheTtl: 'auto',
  compactAt: 0,
  readOutline: 1500,
  pageRead: 'lean',
  webHelper: false,
  checksHelper: false,
  lookTool: false,
  freshOffer: true,
  cacheFit: false,
  instrCheck: true,
  ownMcp: { kip: false, automations: false },
  shareMemory: true,
  rules: DEFAULT_RULES,
  loopGuard: true,
  emptyRetry: true,
  runLimits: { minutes: 30, tools: 200, usd: 5 },
  phone: false,
  phonePort: 47950,
  telegram: false,
  telegramDone: false,
  freeSources: {},
  freeOrder: [],
  freeCustom: [],
  freeFinder: true,
  freeProposed: [],
  followUp: 'queue',
  textModel: '',
  aiTitles: true,
  autoSettleDays: 7,
  trustedSetup: {},
  failover: [],
  confirmMemories: true,
  planPrice: 0,
  cli: true,
  keys: {},
  routing: DEFAULT_ROUTING,
};

/** Something Kip remembers about the user, for every thread. */
export interface MemoryFact {
  id: string;
  text: string;
  at: number;
  /** Waiting for the person's yes: not told to any thread yet. */
  proposed?: boolean;
  /** The thread that asked for it. */
  tid?: string;
}

/** Kip's list: what needs the person, what is being handled, what is done. */
export interface Task {
  id: string;
  title: string;
  status: 'needs' | 'handling' | 'done';
  note?: string;
  /** The thread doing it, if one is. */
  tid?: string;
  at: number;
  doneAt?: number;
}

/** One tool call or decision, for the activity log. */
export interface ActivityEntry {
  at: number;
  tid: string;
  thread: string;
  project: string;
  /** Tool name, or "approval". */
  tool: string;
  line: string;
  status: 'done' | 'error' | 'allowed' | 'denied' | 'blocked';
  /** Who decided an approval: the app, the island, a phone, a rule. */
  by?: string;
}

/** Spend and tokens over a span of days, for the usage page. */
/** What the app's own parts saved against running the same work on a Claude model at API prices. */
export interface Savings {
  /** Read from the prompt cache instead of sent fresh, less what writing the cache cost over plain input. */
  cache: number;
  /** Auto model: what the routed turns would have cost on the model they were routed away from, less what they cost. */
  routing: number;
  /** Turns on free, local and cheaper models (not routed): the reference Claude model's price for the same tokens, less theirs. */
  models: number;
  /** Trim: tool output cut before the model read it, counted once at the input price. */
  trim: number;
  total: number;
  /** Tokens Trim kept out (about four characters a token). */
  trimTokens: number;
  /** The same sources counted in tokens (shared/savedtokens.ts): tokens not paid for at the full price, each counted once. `total` has Trim's in it. */
  tokens: { cache: number; routing: number; models: number; trim: number; total: number };
}

export interface CacheBreak {
  at: number;
  tid: string;
  title: string;
  model: string;
  /** Tokens written again that a warm cache would have read. */
  tokens: number;
  /** What that cost over reading them. */
  lost: number;
  why: 'expired' | 'changed';
  /** Minutes since the thread's previous turn on that model. */
  gapMin: number;
}

/**
 * What one turn, or a whole thread, used and saved: read from the usage records the app already keeps, so making it
 * calls no model. Every dollar figure is an estimate at the prices the app knows; the savings are counted the way the
 * usage page counts them.
 */
export interface Receipt {
  /** Turns it covers: 1 for a turn's receipt. */
  turns: number;
  /** Each model the work called (a subagent on a smaller model is its own line). `cost` null: no price known for it. */
  models: Array<{ model: string; input: number; output: number; cacheRead: number; cacheWrite: number; cost: number | null }>;
  input: number;
  output: number;
  cacheRead: number;
  cacheWrite: number;
  /** As counted: a bill on a key, the same work at API prices on a plan. Null when no price is known for any of it. */
  cost: number | null;
  /** Some of the work has no known price and is not in `cost`. */
  noPrice?: true;
  /** The part of `cost` that ran on Claude itself, which a Claude plan covers. */
  onClaude: number;
  /** Every provider the work ran on. */
  providers: string[];
  /** Share of the prompt read from the cache, 0 to 1. Null when no prompt tokens were reported. */
  cacheShare: number | null;
  /** By source, as the usage page defines each. `cache` can be below zero on a turn that wrote the cache; `total` counts such a source as nothing. */
  saved: { cache: number; routing: number; models: number; trim: number; total: number };
  /** `cost` plus `saved.total`: the same work with none of it. Null when `cost` is, or is only part of it. */
  without: number | null;
  /** Auto model: the model the routed turns are measured against. */
  against?: string;
  /** A cheaper server: the Claude model its turns are measured against. */
  reference?: string;
  /** Tokens Trim kept out (about four characters a token). */
  trimTokens: number;
  /** Times the conversation was written to the cache again instead of read. `last` is the newest one. */
  breaks: { count: number; lost: number; last?: { why: 'expired' | 'changed'; tokens: number; gapMin: number; ttlMin: number } };
  /** A turn's receipt only: what it paid for and did not need, biggest first. */
  waste?: Waste[];
}

export interface CacheBreaks {
  count: number;
  lost: number;
  expired: { count: number; lost: number };
  changed: { count: number; lost: number };
  byModel: Array<{ model: string; count: number; lost: number }>;
  /** The costliest, newest first among equals. */
  worst: CacheBreak[];
  /** Cache length most of those threads had, in minutes (5 or 60). */
  ttlMin: number;
}

export interface UsageReport {
  /** `savedTokens` has Trim's in it; `fullTokens` is the part of `tokens` that was paid for at the full price. */
  days: Array<{ date: string; cost: number; tokens: number; turns: number; saved: number; savedTokens: number; fullTokens: number; cached: number; prompts: number }>;
  savings: Savings;
  /** The Claude model other work is measured against: the default model when it is Claude, else Sonnet 5.6. */
  reference: string;
  /** Tokens that ran on something other than Claude (free, local and other servers through Claude Code), and their price on the reference model. */
  offClaude: { tokens: number; value: number };
  /** The four figures the page and the share card lead with, for the span. Prompts: messages the person sent (prompts.ts), not turns. */
  top: { used: number; saved: number; cached: number; prompts: number };
  /** Everything counted, whatever the span. */
  lifetime: { saved: number; savedTokens: number; tokens: number; turns: number };
  /** Turns that wrote the conversation to the prompt cache again instead of reading it (usage.ts, `cacheBreaks`). Estimates. */
  cacheBreaks: CacheBreaks;
  byModel: Array<{ name: string; cost: number; input: number; output: number; cacheRead: number; cacheWrite: number; turns: number; provider: string; /** No price known for it: tokens only, until the person gives one. */ unpriced?: boolean; /** Some of its turns have tokens and no known cost, so `cost` leaves them out. An agent's too, which `unpriced` never marks. */ noPrice?: boolean }>;
  /** The prompt cache: the share of input read from it, and what that saved against sending it fresh (where the price is known). */
  cache: { hitRate: number; saved: number };
  byProject: Array<{ name: string; cost: number; tokens: number; turns: number; noPrice?: boolean }>;
  /** The 15 threads that cost the most in the period. */
  byThread: Array<{ tid: string; name: string; project: string; cost: number; tokens: number; turns: number; noPrice?: boolean }>;
  /** By agent or model service (Claude, a local server, Codex over ACP…). */
  byAgent: Array<{ name: string; cost: number; tokens: number; turns: number; noPrice?: boolean }>;
  total: { cost: number; input: number; output: number; cacheRead: number; cacheWrite: number; turns: number; noPrice?: boolean };
  /** Since when anything was counted. */
  since: number | null;
  /** Turns Auto routed: what they cost, and what the same tokens would have cost on the model it saved you from. */
  routed: { turns: number; cost: number; baseline: number };
}

/** A Claude Code session on this machine, for importing. */
export interface PastSession {
  id: string;
  /** The agent it was with. */
  agent: string;
  title: string;
  cwd: string;
  at: number;
  size: number;
  branch?: string;
  /** A thread here already continues it. */
  imported: boolean;
}

/** Approving from a phone: a page on this network, and a Telegram bot. */
/** The Android SDK and its devices as the window sees them. */
export interface AndroidState {
  /** Where the SDK was found. Null: not installed. */
  sdk: string | null;
  /** Devices made in Android Studio's Device Manager. */
  avds: string[];
  devices: Array<{ serial: string; emulator: boolean; ours: boolean }>;
  /** The emulator this app started, once Android is up. */
  running: string | null;
  starting: boolean;
  lowMemory: boolean;
  note: string;
}
/** Another of the person's computers that runs Kip Agent, reached over Tailscale. */
/** What the windows hide while the person shows their screen (electron/sharing.ts). The names never leave the app. */
export interface Sharing {
  on: boolean;
  /** Dollar figures too. */
  money: boolean;
  /** The person's names, this computer's and those of the ones linked to it. */
  names: string[];
  /** Words the person added. */
  own: string[];
}

export interface LinkPeer {
  id: string;
  name: string;
  /** Its Tailscale address and port. Empty when only it may ask this computer. */
  address: string;
  /** This computer may ask it. */
  out: boolean;
  /** It may ask this computer. */
  in: boolean;
  addedAt: number;
  /** The person shares Kip's Brain with it from this side. It runs only when both sides do. */
  brain?: boolean;
}
/** Sharing Kip's Brain with one linked computer, as this side sees it. */
export interface BrainShare {
  on: boolean;
  /** When this computer last fetched, and how many notes and facts came here in all. */
  at?: number;
  took: number;
  /** Notes kept back because they hold a key or a token. */
  held: number;
  error?: string;
  busy: boolean;
}
export interface LinkState {
  on: boolean;
  name: string;
  /** This computer's Tailscale address and port, or nothing when Tailscale is not connected. */
  address: string | null;
  listening: boolean;
  error: string | null;
  reach: 'own' | 'all';
  peers: LinkPeer[];
}
/** A thread's local site shared through a temporary public link. */
export interface ShareState {
  link: string;
  /** The site on this computer the link leads to. */
  local: string;
  until: number;
  /** Cloudflare gave the link but its address does not exist yet ('waiting'), or still did not after some minutes ('dead'). */
  net?: 'waiting' | 'dead';
}
/** Desktop tools as the window sees them. */
export interface DesktopState {
  reach: 'off' | 'look' | 'act';
  /** The thread that holds the desktop, if any. */
  armed: string | null;
  until: number;
  /** Mouse and keyboard work on this system. */
  canAct: boolean;
  stopKey: string;
  /** One window can be handed over instead of the whole screen. */
  canPick: boolean;
  /** The one window the thread was given, if it was given one. */
  window: string | null;
}

/** A named place for the preview browser to keep its sign-ins. */
export interface BrowserProfile {
  id: string;
  name: string;
  createdAt: number;
}

/** What the window is told about the Krypt Pay plugin. Never the key. */
/** One instruction file an agent loads by itself (electron/instrfiles.ts). Sizes are rough: characters over four. */
export interface InstrFile {
  file: string;
  bytes: number;
  tokens: number;
  /** Its largest parts by heading, for a long file. */
  sections: Array<{ title: string; tokens: number }>;
}
export interface InstrReport {
  total: number;
  files: InstrFile[];
  /** Large enough to say so. */
  warn: boolean;
}

export interface TrimState {
  on: boolean;
  over: number;
  keep: number;
  tools: 'shell' | 'all';
  /** Outputs shortened since the app started. */
  folded: number;
  /** Characters kept out of conversations since the app started. */
  savedChars: number;
  /** The originals kept on disk, in plain text. */
  storedBytes: number;
  storedFiles: number;
}

export interface MarketoState {
  on: boolean;
  /** The hub and its bridge are on this computer. */
  found: boolean;
  /** Open now; missing when that can't be told. */
  running?: boolean;
  version?: string;
  use: 'look' | 'ask' | 'mode';
  launch: boolean;
}

/** One of an agent's own models. `free`: its id says so, or the public price list prices it at nothing. */
export interface AgentModel {
  value: string;
  name: string;
  free?: boolean;
}

/** What the window is told about Krypt Bio: never the key. */
/** The GitLab plugin as the window sees it: which tokens are saved, never the tokens. */
export interface GitlabState {
  /** A token for gitlab.com. */
  com: boolean;
  /** A token for the person's own GitLab. */
  own: boolean;
  /** The person's own GitLab, a host name, or ''. */
  host: string;
  error?: string;
}

export interface KryptBioState {
  on: boolean;
  hasKey: boolean;
  /** The working light is reported too. */
  working: boolean;
  /** Today's tokens used (UTC), as the next report would send them. */
  today: { tokens: number };
  last?: { at: number; ok: boolean; note: string };
  error?: string;
}

export interface KryptPayState {
  on: boolean;
  hasKey: boolean;
  mode: 'test' | 'live' | null;
  changes: 'none' | 'ask' | 'mode' | 'full';
  /** What GET /v1/account said at the last check. */
  account?: { shop: string; url: string; canSell: boolean; status: string; keyName: string; redacted: string; scopes: string[]; expiresAt: number | null };
  error?: string;
}

export interface PhoneState {
  lan: { on: boolean; listening: boolean; urls: string[]; qr?: string; error?: string };
  /** refused: Telegram does not take the token, so there is no bot to send a code to. */
  telegram: { on: boolean; hasToken: boolean; linked: boolean; bot?: string; code?: string; error?: string; refused?: boolean };
  /** people: who the bot answers (a name is linked once its account has written). home: where approvals and notices go. note: someone not on the list wrote. */
  discord?: { on: boolean; hasToken: boolean; linked: boolean; people: Array<{ name: string; linked: boolean }>; servers: boolean; home?: 'dm' | 'server'; bot?: string; error?: string; note?: string };
}

// ── The island: Kip's bar along the top of the screen ─────────────────────
export interface IslandThread {
  id: string;
  title: string;
  project: string;
  /** The agent or model doing the work. */
  agent: string;
  status: 'working' | 'needs' | 'done' | 'failed';
  /** What it is doing now, or how it ended. */
  line: string;
  at: number;
}

/** A thread on the board (every project, by state). */
export interface BoardThread extends IslandThread {
  cost: number;
  unread?: boolean;
  /** The first thing it waits on the person for, and how many there are. */
  ask?: IslandAsk;
  asks: number;
  /** Its goal's progress: "2/5", "met", "paused". */
  goal?: string;
  /** It hit a limit and carries on by itself then. */
  wait?: { until: number; why: string };
  /** Who started it, when the person did not. */
  from?: string;
}

/** A thread as the phone page shows it: the last messages, cut and with secrets hidden. */
export interface PhoneThread {
  id: string;
  title: string;
  project: string;
  agent: string;
  status: 'working' | 'needs' | 'done' | 'failed' | 'idle';
  line: string;
  /** Why the phone may not message this thread, or nothing. */
  locked?: string;
  items: Array<{ who: 'you' | 'agent' | 'tool' | 'note'; text: string }>;
}

/** Something a thread waits on the person for. Approvals can be answered in the island; the rest open the thread. */
export interface IslandAsk {
  tid: string;
  itemId: string;
  kind: 'approval' | 'question' | 'plan' | 'signin' | 'checkpoint' | 'handover' | 'secret';
  thread: string;
  project: string;
  title: string;
  detail?: string;
  /** The detail was cut: whoever answers is told there is more. */
  more?: boolean;
  canAlways?: boolean;
  /** What "always" covers here, in words. */
  always?: string;
}

/** A tile on the thread dock (electron/dock.ts): a pinned thread, or one that works, waits or just finished. */
export interface DockThread {
  id: string;
  title: string;
  project: string;
  agent: string;
  status: IslandThread['status'] | 'idle';
  line: string;
  at: number;
  pinned?: boolean;
  unread?: boolean;
}

export interface DockState {
  threads: DockThread[];
  asks: IslandAsk[];
  /** Out of sight at the screen's edge until the mouse touches it. */
  autoHide: boolean;
  /** Tucked away by its eye button: only a small arrow, shown under the mouse, that a click turns back. */
  tucked: boolean;
  side: 'right' | 'left';
}

/** What the command center shows (electron/center.ts): the dock's threads, what waits on the person, and Kip. */
export interface CenterState {
  threads: DockThread[];
  asks: IslandAsk[];
  kip: IslandState['kip'];
  /** Its shortcut, as Electron names it; empty while another program holds it. */
  key: string;
}

/** The command center as the Overlays page shows it. */
export interface CenterStatus {
  on: boolean;
  key: string;
  /** Another program holds the chosen shortcut. */
  taken: boolean;
  up: boolean;
}

/** One folder's code index (Plugins, Codebase search). */
export interface CodeIndexState {
  key: string;
  root: string;
  model: string;
  files: number;
  bytes: number;
  builtAt: number;
  capped: boolean;
  building?: { done: number; total: number };
  error?: string;
}

export type DbKind = 'postgres' | 'mysql' | 'sqlite';
/** A database added in Plugins, Databases. The connection string or file stays in main's secrets. */
export interface DbConnection {
  id: string;
  /** What the agent calls it. */
  name: string;
  kind: DbKind;
  /** Where it is, without a password: "app on db.example.com:5432/shop", or a file's name. */
  label: string;
  /** Changes: never, ask the person first whatever the thread's mode, or follow the thread's mode. */
  writes: 'never' | 'ask' | 'mode';
  /** Only threads of this project see it. */
  projectId?: string;
}

export interface IslandState {
  threads: IslandThread[];
  asks: IslandAsk[];
  /** A thread just finished: the island opens for a moment. `kip`: his own conversation, whose title is only its first message. */
  flash?: { tid: string; title: string; ok: boolean; stopped?: boolean; kip?: boolean; at: number };
  kip: { tid?: string; running: boolean; line: string; reply?: string; asked?: string };
  automations: { on: number; next?: { name: string; at: number } };
  voiceKey: boolean;
  /** Dictation listens until the button is pressed (settings.voiceEnd 'press'). */
  voicePress?: boolean;
  /** Kip's list, newest first: open ones and what finished today. */
  tasks: Task[];
  /** Desktop control is set to act: his box offers to work on this computer. */
  desk?: boolean;
  /** Out of sight until the mouse touches the top center (Settings, General). */
  autoHide: boolean;
  /** Tucked away by its eye button: only a small arrow at the top edge, shown under the mouse, that a click turns back. */
  tucked: boolean;
}

/** What floating Kip shows (electron/float.ts). */
export interface FloatState {
  tid?: string;
  running: boolean;
  line: string;
  /** The end of the conversation with Kip, oldest first. */
  chat: Array<{ id: string; me: boolean; text: string }>;
  asks: IslandAsk[];
  voiceKey: boolean;
  voicePress?: boolean;
  size: FloatSize;
  /** Desktop control is set to act: his chat offers to work on this computer. */
  desk?: boolean;
  /** The corner of the window the head sits in, and how tall the chat may be. */
  at: { right: boolean; bottom: boolean; room: number };
}

/** One change to a thread, pushed from main to the renderer. */
export type ThreadEvent =
  | { type: 'upsert'; threadId: string; item: Item }
  | { type: 'delta'; threadId: string; itemId: string; text: string }
  | { type: 'running'; threadId: string; running: boolean }
  | { type: 'meta'; threadId: string; meta: ThreadMeta }
  | { type: 'reset'; threadId: string; items: Item[] }
  /** Output speed of the call that just ended: its output tokens over the time from its first block to its end. */
  /** Work that shows nothing in the transcript yet: a free model's thinking, a tool call (often a whole file) being written. */
  | { type: 'doing'; threadId: string; what: 'thinking' | 'writing'; chars: number; model?: string }
  | { type: 'speed'; threadId: string; tps: number };

export type Decision =
  | { kind: 'approval'; allow: boolean; always?: boolean; message?: string; optionId?: string }
  | { kind: 'signin'; methodId: string | null }
  | { kind: 'question'; answers: Record<string, string> | null }
  | { kind: 'plan'; approve: boolean; feedback?: string; /** Their own version of the plan, approved in its place. From the window only. */ plan?: string }
  | { kind: 'checkpoint'; go: boolean }
  | { kind: 'handover'; done: boolean }
  | { kind: 'memory'; save: boolean; text?: string };

export interface GitFile {
  path: string;
  status: string;
}

export interface GitState {
  isRepo: boolean;
  branch: string;
  files: GitFile[];
  /** A repository with no commit yet: no worktree can be made from it. */
  unborn?: boolean;
  /** Nothing in the folder yet, so there is nothing to explain, fix or test. */
  empty?: boolean;
  error?: string;
}

/** Which changes the Changes panel shows. */
export type DiffScope = 'turn' | 'uncommitted' | 'branch';

/** One thing a review found, as a comment on a line of the diff. */
export interface ReviewFinding {
  path: string;
  line: number;
  severity: 'high' | 'medium' | 'low';
  text: string;
  /** The line as it reads now, so the comment finds it again in a redrawn diff. */
  code: string;
}

/** One stop of a review's tour: a changed file and what changed there, in reading order. */
export interface ReviewTourStep {
  path: string;
  text: string;
}

/** Review changes (Changes panel): who reviews, what else to look for, and how many findings at most. */
export interface ReviewPrefs {
  /** provider::model, or empty for the thread's own model. */
  model?: string;
  focus?: string;
  max?: number;
  /** Look for ways the change made checks pass without fixing anything (on unless false). */
  shortcuts?: boolean;
  /** The security lens: such findings start with "Security:" and name what triggers them, so they can be proven (on unless false). */
  security?: boolean;
}

/** What the working thread answered for one security finding it was asked to prove with a failing test. */
export interface ProofResult {
  n: number;
  proven: boolean;
  why: string;
}

/** The first words of the message that asks a thread to prove security findings: main finds the answer by them. */
export const PROVE_HEAD = 'Prove these security findings before anything is fixed.';

/** Changed files for a scope, and what it compared. */
export interface ScopeState {
  files: GitFile[];
  /** What the files are compared against, in words. */
  against: string;
  /** Why there is nothing to show (no snapshot yet, on the base branch...). */
  note?: string;
  /** Branch scope: the commits on this branch. */
  commits?: Array<{ sha: string; subject: string }>;
}

/** Where the person was when the window was unloaded in the tray (src/lib/rest.ts). */
export interface LeftOff {
  state: { activeThreadId: string | null; besideTid: string | null; recent: string[]; showChanges: boolean; showSide: boolean; showTerminal: boolean };
  /** The message at the top of the view and where its top was, or how far down the page was. */
  at?: { id?: string; y: number };
}

export interface Bootstrap {
  /** This window was open before: it goes on where it was. */
  left?: LeftOff;
  /** Its threads, read together with the rest: asked for one by one, what happened in between was missed. */
  leftViews?: ThreadView[];
  /** The person's home folder, for writing it as ~ in streamer mode. */
  home: string;
  projects: Project[];
  threads: ThreadMeta[];
  settings: Settings;
  providers: ProviderView[];
  connectors: Connector[];
  limits: LimitInfo[];
  version: string;
  claudeFound: boolean;
  /** An installed copy starting for the first time: the guide opens once whatever the data holds. */
  guideNow: boolean;
  /** An ElevenLabs key is saved for voice input. */
  voiceKey: boolean;
  /** Ids of connectors that are signed in. */
  signedIn: string[];
  automations: Automation[];
  /** Where automations with a URL trigger listen, when that's on. */
  hookBase: string | null;
  browser: BrowserState;
  memory: MemoryFact[];
  tasks: Task[];
  phone: PhoneState;
  /** Threads with a turn under way: the window can load again while they work. */
  running: string[];
  /** Linux with no keyring: saved keys are not encrypted. */
  keysPlain: boolean;
}

// ── Automations ───────────────────────────────────────────────────────────
export type Schedule =
  | { kind: 'interval'; minutes: number }
  /** At a time of day on the chosen weekdays (0 is Sunday). */
  | { kind: 'daily'; time: string; days: number[] }
  /** Once, at a date and time. The automation turns itself off after it fires. */
  | { kind: 'once'; at: number }
  /** A five-field cron expression in the computer's own time (shared/cron.ts). */
  | { kind: 'cron'; expr: string }
  /** Only when run by hand or by its URL. */
  | { kind: 'manual' };

export interface AutomationRun {
  id: string;
  at: number;
  threadId?: string;
  /** test: a run where nothing that changes anything is run; what it wanted to do is kept for the person to grant. */
  trigger: 'schedule' | 'manual' | 'url' | 'missed' | 'event' | 'test';
  /** stopped: by the person. Not a failure, and not counted as one. */
  status: 'running' | 'done' | 'failed' | 'stopped' | 'waiting' | 'skipped';
  note?: string;
  costUsd?: number;
  /** Runs with a goal: which try this is. */
  attempt?: number;
  /** Runs with steps: the step it is on (1 is the first step after the prompt), and how many there are. */
  step?: number;
  steps?: number;
  /** Runs of a drawn workflow: the node it is at. */
  node?: string;
}

/** One thing an automation's runs may do beyond reading: a tool (globs like mcp__github__*), and words its call must hold (empty: any call to it). */
export interface Grant {
  tool: string;
  match: string;
}

/** Something happening that starts a run. */
export type EventTrigger =
  /** New pull requests, new issues or failed CI runs on a GitHub repository. */
  | { kind: 'github'; repo: string; on: Array<'pr' | 'issue' | 'ci'> }
  /** New unresolved Sentry issues in a project. */
  | { kind: 'sentry'; org: string; project: string; host?: string }
  /** Files changing in a folder of the project. */
  | { kind: 'files'; folder: string; pattern?: string };

/** A goal on an ordinary thread (electron/goal.ts): the agent takes turns until it is met or the turns run out. */
export interface ThreadGoal {
  text: string;
  /** A command that exits 0 once it's done. Set only from the window. Empty: the agent says. */
  check?: string;
  /** Turns it may take. */
  attempts: number;
  /** The turn it is on. */
  tries: number;
  status: 'on' | 'paused' | 'met' | 'gaveUp';
  note?: string;
  /** When it was set or resumed: a check that finishes after a change is dropped. */
  at: number;
  /** Stalled tries (electron/stall.ts): the folder after the last try and how it failed. */
  stall?: { tree?: string; out?: string; stalls?: number };
  /** On hold until a limit resets. */
  out?: true;
  /** On hold until the thread's teammates are in. */
  team?: true;
}

/** How a project's work is checked when a turn that changed files ends. */
export interface ProjectChecks {
  on: boolean;
  /** Run in order in the thread's folder, stopping at the first that fails. */
  commands: string[];
  /** How many times a failure goes back to the agent. 0: only report it. */
  tries?: number;
}
export interface Verified {
  ok: boolean;
  steps: Array<{ command: string; ok: boolean; ms: number }>;
  /** Fixes asked for before this turn. */
  tries: number;
  /** The end of what the failed command printed. */
  output?: string;
  /** Why it was not sent back. */
  note?: string;
  /** Sent back to the agent. */
  sent?: boolean;
  /** The check itself could not start (a program it needs is not here): it says nothing about the work. */
  unrun?: boolean;
  /** The whole task so far, when it took more than one turn. */
  task?: { turns: number; cost: number };
}
export type Did = 'up' | 'loop' | 'cache' | 'clash';
export type WorkKind = 'fix' | 'build' | 'tests' | 'tidy' | 'other';
/** One turn of a task, from the journal. */
export interface TaskRow {
  /** The turn the task began with. */
  task: string;
  kind: WorkKind;
  project: string;
  at: number;
  /** provider::model. */
  key: string;
  cost: number | null;
  /** What the checks said, when they ran. */
  ok?: boolean;
}
export interface ModelScore {
  key: string;
  tasks: number;
  /** Passed the checks on the first turn. */
  first: number;
  /** Passed in the end. */
  passed: number;
  /** Average cost of a task, fixes included. Null when a price is not known. */
  cost: number | null;
}
export interface CostGuess {
  low: number;
  high: number;
  from: number;
  kind: WorkKind | null;
}
/** Something a turn paid for and did not need. */
export interface Waste {
  /** again: the same file read whole more than once. big: one very long tool answer. */
  kind: 'again' | 'big';
  what: string;
  tokens: number;
  n?: number;
}

/** Work toward an outcome over several tries. */
export interface Goal {
  /** What done looks like, in words. */
  text: string;
  /** A command that exits 0 once it's done (npm test). Empty: the agent says. */
  check?: string;
  /** Tries before giving up. */
  attempts: number;
}

/**
 * A step of a workflow: what a run does after its first prompt, in order, in the same thread.
 * prompt: the next thing the agent is told. check: a command that must exit 0 to go on. approve: the run waits
 * until the person says to go on. Saved only from the window, because a check is a command.
 */
export interface WorkflowStep {
  id: string;
  kind: 'prompt' | 'check' | 'approve';
  /** prompt: what to tell the agent. approve: what the person is asked. */
  text?: string;
  /** check: the command. */
  command?: string;
  /** check: when it fails, end the run, or send its output to the agent and check again. */
  onFail?: 'stop' | 'fix';
  /** check with fix: how many times the agent may try (1 to 10). */
  tries?: number;
}

export interface Automation {
  id: string;
  name: string;
  enabled: boolean;
  projectId: string;
  /** What to tell the agent. {{date}}, {{time}} and {{event}} (a URL trigger's body) are filled in. */
  prompt: string;
  provider: string;
  model: string;
  /** Run on Auto: the model above is only where it falls back to. */
  auto?: boolean;
  mode: PermissionMode;
  schedule: Schedule;
  /** A new thread for every run, or one thread that keeps the history. */
  threadPer: 'run' | 'automation';
  threadId?: string;
  /**
   * With one kept thread: each run starts a new session there, so earlier runs stay on screen but are not sent
   * again. Runs are usually further apart than the prompt cache lasts, so a resumed conversation is re-sent whole,
   * and grows with every run. Unset: on for Kip's check-ins, off otherwise.
   */
  fresh?: boolean;
  /**
   * With one kept thread that is busy when a run is due: 'wait' holds the run and starts it when the thread is free,
   * as a run of its own with its limits. Unset: the run is skipped.
   */
  whenBusy?: 'wait';
  /** What needed the person when a check-in last really ran (chief.needsSig): the same again means no run. */
  digestSig?: string;
  /** Run in a fresh git worktree, so the project folder is never touched. */
  worktree?: boolean;
  /** Run as one of the person's own agents (Agents page): its instructions and skills, with this automation's model and mode. */
  templateId?: string;
  /** Can also be started with a POST to a local URL. */
  hook?: boolean;
  /** Secret part of that URL. */
  hookKey?: string;
  /** A daily run that was missed while the app was closed runs once when it opens. */
  catchUp: boolean;
  createdAt: number;
  lastRun?: number;
  nextRun?: number;
  /** When a daily or cron run that was held back starts after all: the same day, once. */
  owedAt?: number;
  /** Failures in a row; five turn it off. */
  failures: number;
  runs: AutomationRun[];
  /** Also start when this happens. */
  event?: EventTrigger;
  /** What the event watcher has seen, and any trouble it had. The main process owns it. */
  /** waiting: new events are held back (its model is out, or the spending ceiling is reached), in words. */
  eventState?: { since: number; seen: string[]; error?: string; checked?: number; waiting?: string };
  /** The time a one-time run had before a hold (its model out, the spending ceiling) moved it. The main process owns it. */
  heldFrom?: number;
  goal?: Goal;
  /** A workflow: steps that follow the prompt (the older, straight form). Set only from the window. */
  steps?: WorkflowStep[];
  /** A workflow drawn on the canvas: nodes and paths after the prompt. Replaces steps. Set only from the window. */
  flow?: import('./flow').Flow;
  /** With `on`, its runs may read freely but change things only as listed. Set only from the window. Claude Code runs. */
  grants?: { on: boolean; list: Grant[] };
  /** What the last test run wanted to do, for the person to grant. The main process owns it. */
  wanted?: Array<{ tool: string; line: string; match: string; n: number }>;
  /** Its own limits; else the ones in Settings. */
  limits?: RunLimits;
  /** A check-in: skip the run when nothing happened since the last one. */
  quietSkip?: boolean;
  /** A command run first: the run is skipped when it fails, or (changed) when its output is the same as last time. */
  precheck?: { command: string; changed: boolean };
  /** A fingerprint of the precheck's last output. The main process owns it. */
  precheckSig?: string;
  /** Why the last scheduled run was skipped by its check. The main process owns it. */
  precheckNote?: string;
}

/** A skill folder on disk that the person can change: their own, or a project's. */
export interface SkillFile {
  name: string;
  description: string;
  /** '' for the person's own skills (every project), else a project id. */
  where: string;
  label: string;
  dir: string;
  bytes: number;
  /** In another agent's own folder: every agent gets it, and it is changed there, not here. */
  from?: string;
}

/** A command the app runs when something happens in a thread. Saved only from the window: it is a command. */
export interface Hook {
  id: string;
  name: string;
  enabled: boolean;
  /** afterTool: after a tool call ends. turnEnd: when a turn ends well. */
  on: 'afterTool' | 'turnEnd';
  /** afterTool: tool names, comma separated, * matches anything. Empty: every tool. */
  tools?: string;
  /** Run in the thread's folder. KRYPT_FILE holds the file an edit touched. */
  command: string;
  /** Tell the agent how it went: never, only when it fails, or always. */
  tell: 'never' | 'fail' | 'always';
  /** Only threads of this project. */
  projectId?: string;
  /** Seconds before it is stopped (60 unless set, 600 at most). */
  timeoutSec?: number;
}

/** A rule the person might want, read from their own answers to approval cards. Only their click adds it. */
export interface RuleIdea {
  key: string;
  rule: { name: string; tools: string; match: string; action: 'allow' | 'deny' };
  /** How often they gave that answer, in how many threads, and when last. */
  times: number;
  threads: number;
  last: number;
  examples: string[];
}

/** How a draft of the rules would have treated recent tool calls. */
export interface RuleTest {
  calls: number;
  threads: number;
  rules: Array<{ id: string; hits: number; examples: Array<{ thread: string; tool: string; line: string }> }>;
}

/** Claude use this month at API prices, against the plan. */
/** Offline dictation's speech model, which the app can fetch and keep itself (speechmodel.ts), as the Plugins page shows it. */
export interface SpeechModelState {
  name: string;
  /** Where it comes from, to show before a download: "huggingface.co/csukuangfj". */
  source: string;
  /** Bytes to download, and what it takes on disk. */
  size: number;
  status: 'idle' | 'downloading' | 'error';
  percent?: number;
  error?: string;
  installed?: { at: number; bytes: number };
  /** A short recording came with it, for Try it. */
  sample?: boolean;
}
/** What the speech engine made of a recording. */
export type SpeechTry = { ok: true; text: string; ms: number; loadMs: number; seconds: number } | { ok: false; message: string };

/** An agent's program the app can fetch and keep itself (agentprogram.ts), as the Agents page shows it. */
export interface AgentProgramState {
  /** Is there a release file for this computer? */
  offered: boolean;
  name: string;
  /** Node.js, which agents started with npx need: is there none on this computer? */
  missing?: boolean;
  /** Where it comes from, to show before a download: "github.com/anomalyco/opencode". */
  source: string;
  status: 'idle' | 'checking' | 'downloading' | 'unpacking' | 'error';
  percent?: number;
  error?: string;
  /** The app's own copy, which the agent runs. */
  installed?: { version: string; at: number };
  /** The newest release, once looked for. */
  latest?: { version: string; size: number };
}

/** App updates, as Settings shows them. */
export interface UpdateState {
  status: 'idle' | 'checking' | 'current' | 'available' | 'downloading' | 'ready' | 'error';
  /** The version running now. */
  current: string;
  /** The newer one, once found. */
  version?: string;
  percent?: number;
  error?: string;
  checkedAt?: number;
  /** This build knows where its updates come from (an installed app: the public repository's releases and krypt.cc/kip). Without that it checks nothing. */
  feed: boolean;
  /** The download page has an installer for this computer. */
  canInstall?: boolean;
  /** Where the newer version was found (the releases page or krypt.cc/kip), for a computer with no installer of its own there. */
  page?: string;
}

/** What the first-run guide shows about Claude Code: whether it is there and can answer. Never the email or the key. */
export interface ClaudeAccount {
  found: boolean;
  signedIn: boolean;
  /** The subscription, when it is a Claude sign-in (pro, max…). */
  plan: string | null;
  via: 'plan' | 'key' | null;
  error: string | null;
}

export interface PlanReport {
  /** Whose turns these are (a provider id), and who else could be picked. Null: nothing here is sold as a plan. */
  provider: string | null;
  choices: Array<{ id: string; name: string }>;
  /** API price of this month's turns on it so far. */
  month: number;
  /** Tokens it used this month. */
  tokens: number;
  /** Some of this month's turns have tokens and no known price: `month` leaves them out. */
  noPrice: boolean;
  /** At this pace, by the end of the month. */
  projected: number;
  lastMonth: number;
  /** What the app saved this month (every source, every model). */
  saved: number;
  /** Whether a Claude API key is saved (pay per token) rather than a plan sign-in. */
  apiKey: boolean;
}

/** The kip command line tool. */
export interface CliState {
  on: boolean;
  listening: boolean;
  /** The folder with the kip command. */
  folder: string;
  /** That folder is on the PATH. */
  onPath: boolean;
  error?: string;
}

/** The Kip Agent Chrome extension, as the window sees it. */
/** A note one thread shared about its project, for the others (electron/findings.ts). */
export interface Finding {
  id: number;
  project: string;
  at: number;
  tid?: string;
  /** Which seat or thread shared it, in words. */
  who?: string;
  title: string;
  body: string;
  files: string[];
  /** How many times it was handed to a thread. */
  uses: number;
}

/** One turn of one thread, from the execution journal (electron/journal.ts). */
export interface JournalTurn {
  id: string;
  tid: string;
  project?: string;
  started: number;
  ended?: number;
  /** interrupted: the app closed, crashed or was killed while it ran. */
  status: 'running' | 'done' | 'failed' | 'stopped' | 'interrupted';
  provider?: string;
  model?: string;
  /** Who started it: the person, or the app (an automation, a teammate, PR Watch, a reping seat, unattended work). */
  by: 'person' | 'app';
  /** The person's own agent (Agents page) the thread runs as, by name. */
  agent?: string;
  input: number;
  output: number;
  cacheRead: number;
  cacheWrite: number;
  cost: number;
  /** Tokens were used with no known price (an agent on its own plan, a model with no listed price): `cost` leaves them out, so it is not the whole. */
  unpriced?: boolean;
  tools: number;
  errors: number;
  /** Git trees of the folder at the turn's start and end (not refs: git may prune them after a couple of weeks). */
  snapBefore?: string;
  snapAfter?: string;
}

export interface JournalGroup {
  key: string;
  turns: number;
  tokens: number;
  cost: number;
  /** Turns among them with no known price (see `JournalTurn.unpriced`). */
  unpriced: number;
}

/** Totals from the journal since a time. */
export interface JournalSummary {
  since: number;
  turns: number;
  failed: number;
  interrupted: number;
  tools: number;
  input: number;
  output: number;
  cacheRead: number;
  cacheWrite: number;
  cost: number;
  /** Turns with no known price, left out of `cost`. */
  unpriced: number;
  /** Time spent working, summed over turns. */
  ms: number;
  byModel: JournalGroup[];
  byProject: JournalGroup[];
  byWho: JournalGroup[];
  /** By the person's own agent the thread ran as; threads without one are left out. */
  byAgent: JournalGroup[];
  byDay: JournalGroup[];
  /** The journal could not open: why. */
  off?: string;
}

/** A thread whose last turn was cut off when the app closed, for the home screen. */
export interface CutOff {
  tid: string;
  title: string;
  project?: string;
  at: number;
  model?: string;
}

export interface BrowserState {
  /** The app is waiting for the extension (its port was free). */
  listening: boolean;
  connected: boolean;
  version?: string;
  /** An extension came in the last ten minutes and was not let in: no pairing code, or not this computer's. */
  unpaired?: boolean;
  /** The folder to load unpacked in Chrome. */
  folder: string;
}

// ── The usage scan (electron/scan.ts, decided in shared/tune.ts) ──────────

/** One task of the scan run once under one usage set. */
export interface ScanRun {
  task: string;
  ok: boolean;
  /** Why it did not pass, in a few words. */
  why?: string;
  /** The model that answered (the last one, when Auto moved it). */
  model: string;
  /** An agent's own thinking level: Auto moves some agents only by that. */
  level?: string;
  /** The agent said nothing about what it used: the figures are not known, not zero. */
  unmeasured?: boolean;
  input: number;
  output: number;
  cacheRead: number;
  cacheWrite: number;
  /** Dollars at list prices, or null when no price is known for the model. */
  cost: number | null;
  ms: number;
}

/** A usage set the scan tried: a Token use preset (Claude Code threads), at another effort, or an agent with Auto model on or off. */
/** One entry of the app's own log (electron/applog.ts). */
/** A file the person put with a bug report (Settings, Logs and bug reports). */
export interface ReportFile {
  name: string;
  data: Uint8Array;
}
/** What one report may carry. Discord takes 10 MB without a subscription, so more is of no use there. */
export const REPORT_FILES = { most: 10, bytes: 25_000_000 };

export interface LogLine {
  at: string;
  level: 'info' | 'warn' | 'error';
  source: string;
  text: string;
}

export interface ScanArm {
  id: string;
  label: string;
  preset?: 'full' | 'balanced' | 'lean' | 'saver';
  /** The effort it ran at, when that is what was being tried (deep scan). */
  effort?: Effort;
  auto: boolean;
  /** In the order they ran. A close call is run again, so a task can be here up to three times. */
  runs: ScanRun[];
  /**
   * What warming the cache for this set used: one tiny turn before its tasks, so every measured run reads the start
   * of its request from the cache, as a thread in a project that is already in use does. Part of what the scan
   * spent, not of what is compared.
   */
  warm?: { tokens: number; cost: number | null };
}

/** What a scan found for one model, used by every new conversation on it (`Settings.tuned`, `ThreadMeta.tuned`). */
export interface TunedSet {
  preset: 'full' | 'balanced' | 'lean' | 'saver';
  /** A lower effort that passed everything too: what new threads on this model start at. */
  effort?: Effort;
  at: number;
  /** Whole percent less than everything on, on the scan's tasks. */
  saves: number;
}

/** What applying a result changed, so it can be put back. */
export interface ScanBefore {
  /** What was tuned for the model before (null: nothing). Missing on a result from before results were kept per model. */
  tuned?: TunedSet | null;
  /** Older results changed the preset for every thread. */
  knobs?: Partial<Settings>;
  subagentTier?: RoutingSettings['subagentTier'];
  autoNew?: { enabled: boolean; newThreads: boolean };
}

export type ScanSize = 'quick' | 'full' | 'deep';

export interface ScanTarget {
  provider: string;
  /** Empty for an agent (ACP): it is scanned as it is. */
  model: string;
}

export interface ScanResult {
  at: number;
  size: ScanSize;
  provider: string;
  providerName: string;
  model: string;
  /** How many different tasks each set did. */
  tasks: number;
  /** What the presets and tasks were then (`scan.REV`): a result from before a change is old. */
  rev: string;
  arms: ScanArm[];
  /** The arm everything is measured against: everything on, Auto off. */
  base: string;
  /** The usage set to use on this model, when one is clearly worth it. `saves` 0: everything on, because the others failed. */
  pick?: { arm: string; preset?: ScanArm['preset']; effort?: Effort; auto?: boolean; saves: number };
  /** Run three times and still inside the noise. */
  close?: boolean;
  /** In a line, what the result means. */
  verdict: string;
  /** The pick is in use, and what was there before. */
  applied?: ScanBefore;
  /** An earlier result is still in use: what was there before that one. */
  prior?: ScanBefore;
  /** It ended early: why. */
  stopped?: string;
  /** A later run ended early, so this result was kept: why that one ended, and when. */
  cut?: string;
  cutAt?: number;
}

/** One model in "Find my cheapest model that works". */
export interface FindModel {
  /** `provider::model`, as Auto's tiers name it. */
  key: string;
  label: string;
  runs: ScanRun[];
  warm?: { tokens: number; cost: number | null };
  /** It stopped answering partway (a limit, a refusal), so it is not ranked. */
  out?: string;
}

export interface FindResult {
  at: number;
  /** An agent's id when its own models were compared, else unset: Claude, model servers and free models share Auto's tiers. */
  agent?: string;
  rev: string;
  models: FindModel[];
  /** Models to put first in Auto's tiers. A tier that stays as it is has none. */
  tiers: Partial<Record<Tier, string>>;
  /** Every tier's model with the picks in: `tiers`, and what stays where nothing changes. */
  chose?: Partial<Record<Tier, string>>;
  /** The easy tasks: what a quick model is held to. */
  easy?: string[];
  verdict: string;
  stopped?: string;
  /** Applied, and the routing settings it replaced. */
  applied?: FindBefore;
  /** An earlier result is still in use: what was there before that one. */
  prior?: FindBefore;
  /** A later run ended early, so this result was kept: why that one ended, and when. */
  cut?: string;
  cutAt?: number;
}
export interface FindBefore {
  tiers: RoutingSettings['tiers'];
  agents?: RoutingSettings['agents'];
  enabled: boolean;
  newThreads: boolean;
}

/** What something is going to use: the usual, and the most when presets fail or calls are close. */
export interface ScanCost {
  runs: number;
  upTo: number;
  tokens: number;
  maxTokens: number;
  usd: number | null;
  maxUsd: number | null;
}

export interface ScanEstimate {
  models: Array<ScanTarget & { providerName: string; /** Presets apply (a Claude Code thread) or only Auto can be compared (another agent). */ presets: boolean; /** Why this one cannot be scanned. */ blocked?: string }>;
  quick: ScanCost;
  full: ScanCost;
  deep: ScanCost;
  /** The last scan of this one model, for a figure that was measured, not estimated. */
  last?: { tokens: number; usd: number | null; runs: number };
  /** On a subscription: the dollars are list prices, not a bill. */
  plan: boolean;
  /** Why no scan can start, when it cannot. */
  blocked?: string;
}

/** What Tune Auto offers to compare: from what is connected, nothing run or spent. */
export interface AutoSuggest {
  /** An agent's own models, when that is what the person runs. */
  agent?: string;
  models: Array<{ key: string; label: string; /** Ticked to begin with: the models Auto would use now. */ on: boolean }>;
  now: Partial<Record<Tier, string>>;
}

export interface FindEstimate extends ScanCost {
  /** Models with no known price: they cannot be ranked against priced ones. */
  unpriced: string[];
  plan: boolean;
  blocked?: string;
}

export interface ScanState {
  running: boolean;
  /** What is being run: a scan of usage sets, or the search for the cheapest model that works. */
  kind?: 'tune' | 'find';
  /** Runs done and planned (the plan can grow: a preset that fails hands over, a close call runs again). */
  done: number;
  total: number;
  /** What is running now, in a few words. */
  now?: string;
  /** Tokens used so far by this scan. */
  tokens: number;
  /** The last result of each model, newest first. */
  results: ScanResult[];
  find?: FindResult;
  /** Models or agents connected since the last scan. */
  fresh: string[];
  /** Results that no longer count: the presets or tasks changed since, or they are over 90 days old. */
  stale: string[];
}

/** A saved env variable as the window sees it: its name, never its value (electron/envvars.ts). */
export interface EnvVarView {
  name: string;
  /** What this name changes for the programs the app starts, when it is one worth a word (shared/envfile.ts warnName). */
  warn?: string;
  /** True when Hide secrets blanks its value wherever a tool prints it. */
  hidden: boolean;
  /** Its saved value is a 1Password reference (electron/opref.ts): read into memory, not read (`refWhy` says why), not asked yet, or the setting is off and the reference is passed on as text. */
  ref?: 'read' | 'failed' | 'waiting' | 'off';
  refWhy?: string;
}
export interface EnvSaveResult {
  vars: EnvVarView[];
  saved: string[];
  refused: Array<{ name: string; why: string }>;
  bad: Array<{ line: number; why: string }>;
}

/** A model's provider stopped a reply on its own safety check (electron/safeguard.ts). */
export interface Refusal {
  /** The provider as the app names it: Claude, Free models, Codex. */
  by: string;
  model: string;
  /** The provider's category when it gave one: cyber, bio, content_filter. */
  category?: string;
  /** The provider's own words, when it gave any. Outside text: shown to the person, never handed to an agent. */
  explanation?: string;
  /** The model the turn was retried on, when one was. */
  fallback?: string;
  /** Only one helper's answer was declined or retried: the thread's own model is unchanged. */
  local?: boolean;
  /** With no retry: the rest of the reply was withheld and the model carried on, or the turn ended there. Missing: not known yet. */
  after?: 'continued' | 'stopped';
}
