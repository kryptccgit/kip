import { spawn, type ChildProcess, type SpawnOptions } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { Readable, Writable } from 'node:stream';
import { pathToFileURL } from 'node:url';
import { app } from 'electron';
import type {
  AgentCapabilities,
  AuthMethod,
  ClientConnection,
  ClientContext,
  ContentBlock,
  RequestPermissionRequest,
  RequestPermissionResponse,
  SessionConfigOption,
  SessionModeState,
  SessionNotification,
  ToolCall,
  ToolCallContent,
  ToolCallUpdate,
} from '@agentclientprotocol/sdk';
import { asksLine, commandOver, modeName, modeRank, pairMode, savedMode } from '../shared/agentmodes';
import { isCodex } from '../shared/agentTiers';
import { REPEATED, agentError, appToolOf, callSign, fileTitle } from '../shared/apptools';
import { KIP, MODES, type AgentState, type ApprovalRule, type Attachment, type Decision, type Item, type PermissionMode, type ProviderConfig, type ThreadMeta } from '../shared/types';
import { aboutPaying, isNotice, knownNotice, noticeKey } from '../shared/adreply';
import { QUOTA_RE } from '../shared/outage';
import { templateBlock } from '../shared/templates';
import * as attachments from './attachments';
import * as browser from './browser';
import * as pane from './pane';
import * as vphone from './vphone';
import * as android from './android';
import * as desktop from './desktop';
import * as imagegen from './imagegen';
import * as docker from './docker';
import * as secretask from './secretask';
import * as databases from './databases';
import * as codesearch from './codesearch';
import * as trim from './trim';
import * as findings from './findings';
import * as look from './look';
import * as agentlean from './agentlean';
import * as hubproxy from './hubproxy';
import * as kryptpay from './kryptpay';
import * as bus from './bus';
import * as safeguard from './safeguard';
import * as activity from './activity';
import * as wipeguard from './wipeguard';
import { testEnv } from './testenv';
import * as connectors from './connectors';
import * as freerotate from './freerotate';
import * as clash from './clash';
import * as guard from './guard';
import * as secretguard from './secretguard';
import * as memory from './memory';
import * as oauth from './oauth';
import * as overview from './overview';
import * as usage from './usage';
import * as providers from './providers';
import * as agentmodels from './agentmodels';
import * as agentpaths from './agentpaths';
import { onPath, tooOld } from './agentpaths';
import * as agentprogram from './agentprogram';
import type { AcpServer } from './mcphost';
import * as projectfile from './projectfile';
import * as projecttrust from './projecttrust';
import { unused } from './runnerlogic';
import * as store from './store';
import * as agentkit from './agentkit';
import * as automations from './automations';

// Other coding agents (Codex, Gemini CLI, OpenCode, anything in the ACP
// registry) over the Agent Client Protocol: newline-delimited JSON-RPC on the
// agent's stdin and stdout. One agent process per open thread. The agent runs
// its own tools on its own terms; we show what it reports and answer its
// permission requests.

type Acp = typeof import('@agentclientprotocol/sdk');
let acpPromise: Promise<Acp> | null = null;
// ESM-only, like the Claude Agent SDK: load it with a real dynamic import.
const loadAcp = (): Promise<Acp> => (acpPromise ??= import('@agentclientprotocol/sdk'));

const IDLE_CLOSE_MS = 15 * 60_000;
const STARTUP_MS = 120_000;
/**
 * The first answer of an agent run through npx or uvx waits for its download: Codex and Copilot are over 150 MB, and a
 * new release is fetched again. Cutting it short throws the download away, so it would never finish on slow internet.
 */
const DOWNLOAD_MS = 20 * 60_000;
const startMs = (argv: string[]): number => (/(^|[\\/])(npx|uvx)(\.cmd|\.exe)?$/i.test(argv[0] ?? '') ? DOWNLOAD_MS : STARTUP_MS);
const noAnswer = (name: string, ms: number): Error => new Error(`${name} did not answer in ${ms / 60_000} minutes.`);
/** A stopped turn that has not ended by now is not going to. Codex gives itself 10 s to stop; a steer waits 15 (runner.ts). */
const STOP_MS = 13_000;
const AUTH_REQUIRED = -32000;
const RESOURCE_NOT_FOUND = -32002;
/** A key was saved while the sign-in card was up: a process gets its key only when it starts, so a new one takes over. */
class Rekeyed extends Error {}
/** The project's own settings would start something nobody allowed, and this agent can't be told to leave them out. */
class NotAllowed extends Error {}

class AcpSession {
  child: ChildProcess | null = null;
  conn: ClientConnection | null = null;
  agent: ClientContext | null = null;
  sessionId: string | null = null;
  caps: AgentCapabilities = {};
  authMethods: AuthMethod[] = [];
  running = false;
  closed = false;
  interrupted = false;
  /** Starting: initialize and session/new (or resume) not done yet. */
  starting = false;
  /** Messages waiting for the start to finish: the thread counts as running. */
  waiting = 0;
  /** Opened while the person types, for a message that has not come (runner.ahead): how long it waits, and what its start had to say, held until then. */
  ahead: { ms: number; said: Array<() => void> } | null = null;
  /** Closed by the person or the app (Stop, a deleted thread, another agent), not by a crash. */
  byPerson = false;
  /** Interrupted to take a new message at once (a steer): the turn that follows is the one that reports. */
  steering = false;
  /** The agent's process ended on its own; the notice is already up. */
  died: string | null = null;
  /** The agent was retrying a rate limit and free rotation had somewhere to go: the turn was cut for it (freerotate.ts). */
  limitCut: string | null = null;
  queue: ContentBlock[][] = [];
  readonly pending = new Map<string, (d: Decision) => void>();
  curText: string | null = null;
  curThought: string | null = null;
  turnStart = 0;
  /** Output speed estimate for this turn: characters streamed and the time spent streaming them (gaps over 2 s, such as tools running, left out). */
  streamChars = 0;
  streamMs = 0;
  lastChunk?: number;
  /** When the agent last said or did anything in this turn; 0: nothing yet. */
  heard = 0;
  /**
   * Commands the agent runs itself and reports through the terminal fields of a tool call's _meta (terminal_info,
   * terminal_output_delta or terminal_output, terminal_exit: codex-acp, and Zed's convention): their output so far and
   * whether they ended. Codex sends a command's output only there, not in the tool call's content.
   * `terminal`: it came with terminal_info, so its end is terminal_exit (commandOver).
   */
  readonly cmds = new Map<string, { title: string; out: string; terminal: boolean; ended: boolean; at: number }>();
  /** The variables its process started with, to see that a key was saved since. In memory only, never logged. */
  env0 = '';
  /** A turn is being stopped, or was just now and its commands have a moment to report that they ended. */
  settling = false;
  /** This turn's plan card: one per turn, updated in place as the agent ticks items off. */
  planId: string | null = null;
  /** The session's running cost total as last reported (usage_update), and this turn's share of it. */
  lastCost: number | null = null;
  turnSpent = 0;
  /** A reopened session: its first cost report is where it stands, not new spend. */
  reopened = false;
  /** session/load replays history as updates: we already have it. */
  replaying = false;
  idleTimer: ReturnType<typeof setTimeout> | null = null;
  /** Close when this turn ends: what it was handed at the start is out of date. */
  reopen = false;
  stderr: string[] = [];
  ready: Promise<void> | null = null;
  /** A new session: what Kip remembers goes in front of the first message. */
  preamble: string | null = null;
  /** Rejects when the session closes, so a start in progress gives up. */
  stop: (e: Error) => void = () => {};
  readonly stopped: Promise<never>;
  constructor(readonly threadId: string) {
    this.stopped = new Promise<never>((_, reject) => (this.stop = reject));
    this.stopped.catch(() => undefined);
  }
}

const sessions = new Map<string, AcpSession>();
/** Sessions being closed the polite way (quit): the thread's next start waits for `done`. */
const leaving = new Map<string, { child: ChildProcess | null; done: Promise<void> }>();
/** Set by runner.ts: a token refreshed while an agent's session opened, so Claude Code sessions reopen too. */
let onRefreshed: ((tid: string) => void) | null = null;
export function useRefreshed(fn: (tid: string) => void): void {
  onRefreshed = fn;
}
/**
 * Threads whose session began but whose first message has not gone yet: a session closed meanwhile still owes the
 * preamble when it is resumed or loaded. Kept on the thread (`meta.preambleDue`), so a restart in between keeps it too.
 */
const preambleDue = {
  has: (tid: string): boolean => !!store.thread(tid)?.preambleDue,
  add: (tid: string): void => void store.updateThread(tid, { preambleDue: true }),
  delete: (tid: string): void => {
    if (store.thread(tid)?.preambleDue) store.updateThread(tid, { preambleDue: undefined });
  },
};
/** The facts are the ones the session began with (`memBlock`), so later changes go with the next message as a note, as on Claude Code. */
/**
 * Kip on an agent (kip.ts sets this; it imports this module, not the other way round): his instructions, which ride
 * with his first message because an agent takes no system prompt from the app, and his tools over http.
 */
interface KipHost {
  prompt: string;
  server(tid: string): AcpServer | null;
  ensureHome(dir: string): void;
  end(tid: string): void;
}
let kipHost: KipHost | null = null;
export function onKip(h: KipHost): void {
  kipHost = h;
}
const isKip = (meta: ThreadMeta | undefined): boolean => meta?.projectId === KIP;

const preambleOf = (tid: string): string | null => {
  const meta = store.thread(tid);
  const cwd = meta ? meta.worktree?.path ?? store.project(meta.projectId)?.path : null;
  return [isKip(meta) ? kipHost?.prompt : '', templateBlock(meta?.template), meta ? agentkit.rulesBlock(meta, cwd) : '', meta ? agentkit.skillBlock(meta, cwd) : '', meta?.memBlock ? memory.blockOf(meta.memBlock) : memory.promptBlock()].filter(Boolean).join('\n\n') || null;
};

export const isRunning = (tid: string): boolean => {
  const s = sessions.get(tid);
  return !!s && (s.running || s.waiting > 0);
};
/** Each live agent's process, by thread. */
export function pids(): Map<string, number> {
  const out = new Map<string, number>();
  for (const [tid, s] of sessions) if (s.child?.pid && s.child.exitCode == null) out.set(tid, s.child.pid);
  return out;
}
export const runningCount = (): number => [...sessions.values()].filter((s) => s.running || s.waiting > 0).length;

/** The person's setting for how long an idle agent stays open (Settings, Token use). */
const idleMs = (): number => {
  const m = store.settings().idleClose;
  return typeof m === 'number' && m >= 1 ? Math.min(m, 240) * 60_000 : IDLE_CLOSE_MS;
};

function armIdle(s: AcpSession): void {
  if (s.idleTimer) clearTimeout(s.idleTimer);
  s.idleTimer = setTimeout(() => closeSession(s), s.ahead?.ms ?? idleMs());
  s.idleTimer.unref?.();
}
/** A line in the thread about the start: kept back while no message has come for it. */
function say(s: AcpSession, level: 'info' | 'warn' | 'error', text: string): void {
  const go = (): void => void bus.notice(s.threadId, level, text);
  if (s.ahead) s.ahead.said.push(go);
  else go();
}
/** A message takes over what was opened ahead of it. */
function taken(s: AcpSession): void {
  const said = s.ahead?.said ?? [];
  s.ahead = null;
  for (const go of said) go();
}

/**
 * The servers an agent is handed (connectors, preview tools) changed: an agent gets them only when its session opens,
 * so idle ones close now and busy ones when their turn ends. The next message opens a session with the new list.
 */
export function reopenAll(skip?: string, only?: (tid: string) => boolean): void {
  for (const s of [...sessions.values()]) {
    if (s.threadId === skip || (only && !only(s.threadId))) continue;
    // An agent that can neither resume nor load a session would forget the conversation: it keeps its session, and gets the new list at its next one.
    if (!s.caps.sessionCapabilities?.resume && !s.caps.loadSession) continue;
    // A sign-in card that is up counts too: it may be the key it asked for that was just saved.
    if (s.running || s.waiting > 0 || (s.starting && s.pending.size)) s.reopen = true;
    else closeSession(s);
  }
}

/** Close every session that is not at work and not waiting on the person, where the agent can pick the conversation up again. */
/** One idle agent, by thread: the same test as closeIdle (an agent that can't resume would forget the conversation). */
export function closeOne(tid: string): boolean {
  const s = sessions.get(tid);
  if (!s || s.running || s.waiting > 0 || (!s.caps.sessionCapabilities?.resume && !s.caps.loadSession)) return false;
  closeSession(s);
  return true;
}

export function closeIdle(): number {
  let n = 0;
  for (const s of [...sessions.values()]) {
    if (s.running || s.waiting > 0 || (!s.caps.sessionCapabilities?.resume && !s.caps.loadSession)) continue;
    closeSession(s);
    n++;
  }
  return n;
}

function setRunning(s: AcpSession, on: boolean): void {
  if (s.running === on) return;
  s.running = on;
  bus.running(s.threadId, on);
  // A turn that ends with commands still going: the background panel lists them; a new turn takes the list down.
  listCmds(s);
  if (s.idleTimer) clearTimeout(s.idleTimer);
  s.idleTimer = null;
  if (!on && s.reopen && !s.closed && s.waiting === 0 && !s.queue.length) return closeSession(s);
  if (!on && !s.closed) armIdle(s);
}

// ── Mode caps ─────────────────────────────────────────────────────────────
// Kip, the command line and team leads cap a thread's permission mode
// (meta.mode, Claude Code's names). An ACP agent has its own modes: map them
// onto the same scale by their ids and names.
const RANK: PermissionMode[] = ['plan', 'default', 'acceptEdits', 'auto', 'bypassPermissions'];

/**
 * Whether the person put this agent in a mode of its own that is freer than `cap`, with a stricter working one to be in.
 * Such a thread takes messages from this computer only (the phone, a linked computer and Kip are refused).
 */
export function freerThan(meta: ThreadMeta, cap: PermissionMode): boolean {
  const st = meta.agent;
  const cur = st?.modes?.find((m) => m.id === st.mode);
  if (!st || !cur) return false;
  const c = RANK.indexOf(cap);
  return modeRank(cur) > c && st.modes.some((m) => modeRank(m) <= c && (c === 0 || modeRank(m) >= 1));
}

/** How free this thread may be, when something capped it below the person's default; null: no cap. */
function capOf(meta: ThreadMeta): number | null {
  const r = RANK.indexOf(meta.mode);
  if (r < 0 || r >= RANK.length - 1) return null;
  return meta.crew || meta.held || meta.side || meta.reviewOf || r < RANK.indexOf(store.settings().defaultMode) ? r : null;
}

/**
 * A new thread's first agent mode: the freest one that is not freer than the person's mode (meta.mode, from their
 * default), so "Ask first" in the guide means the agent asks too. Never a plan-only mode for someone who asked for
 * an agent that works: with nothing between, the agent keeps its own default and asks in its own way.
 */
function startMode(meta: ThreadMeta, state: AgentState | undefined): string | undefined {
  // Kip has no shell on Claude Code. An agent brings its own, so for him it starts in a mode that asks.
  const r = Math.min(RANK.indexOf(meta.mode), isKip(meta) ? 1 : RANK.length);
  if (r < 0 || !state?.modes.length) return undefined;
  const fits = state.modes.filter((m) => modeRank(m) <= r && (r === 0 || modeRank(m) >= 1)).sort((a, b) => modeRank(b) - modeRank(a));
  return fits[0]?.id;
}

/** The agent mode to use: the person's pick when the cap allows it, else the closest one that isn't freer. */
function cappedMode(meta: ThreadMeta, state: AgentState | undefined, want: string | undefined): { id?: string; over?: string } {
  const cap = capOf(meta);
  if (cap == null || !state?.modes.length) return { id: want };
  const pick = state.modes.find((m) => m.id === (want ?? state.mode));
  if (pick && modeRank(pick) <= cap) return { id: pick.id };
  const fits = state.modes.filter((m) => modeRank(m) <= cap).sort((a, b) => modeRank(b) - modeRank(a));
  if (fits[0]) return { id: fits[0].id };
  const strictest = [...state.modes].sort((a, b) => modeRank(a) - modeRank(b))[0];
  return { id: strictest.id, over: strictest.name };
}

// ── Rules ─────────────────────────────────────────────────────────────────
// Rules name Claude Code's tools. An ACP tool call carries the agent's own
// name and a kind: match either.
const CLAUDE_TOOLS: Record<string, string[]> = {
  execute: ['Bash', 'PowerShell'],
  edit: ['Edit', 'Write', 'MultiEdit'],
  delete: ['Bash'],
  move: ['Bash'],
  read: ['Read'],
  fetch: ['WebFetch'],
  search: ['Grep', 'Glob'],
};

function ruleFor(tool: Extract<Item, { kind: 'tool' }>, projectId?: string): ApprovalRule | undefined {
  const input = { ...tool.input, title: tool.title };
  const names = [...new Set([tool.name, ...(CLAUDE_TOOLS[tool.toolKind ?? ''] ?? [])])];
  // The command an Allow rule's words are held against. An agent that sends no input at all names the command in its title.
  const said = !Object.keys(tool.input).length && tool.title ? { command: tool.title } : {};
  const sh = shellOf(tool.input) ?? (tool.toolKind === 'execute' ? (shellOf(said) ?? { tool: 'Bash' as const, script: '' }) : undefined);
  const hits = names.map((n) => guard.rule(n, input, projectId, undefined, sh)).filter((r): r is ApprovalRule => !!r);
  return hits.find((r) => r.action === 'deny') ?? hits.find((r) => r.action === 'ask') ?? hits[0];
}

/**
 * Kilo on Windows waits, before each request to its model, for a git it starts, and that git waits for a line on the
 * pipe the two share with us (its issue 10768, fix 15374 still open on 2026-12-23; seen with 7.8.32 and 7.11.2: no
 * answer in 75 s, 2 s with this). An empty line twice a second while a turn runs lets it go. ACP readers skip those.
 */
function nudged<T>(child: ChildProcess | undefined | null, prov: ProviderConfig | undefined, p: Promise<T>): Promise<T> {
  const pipe = child?.stdin;
  if (process.platform !== 'win32' || !pipe || !prov || !agentpaths.isKilo(prov)) return p;
  const t = setInterval(() => pipe.writable && pipe.write('\n'), 500);
  return p.finally(() => clearInterval(t));
}

/** Windows runs npx and friends through cmd: quote what cmd would split. */
/**
 * The program to run for an agent.
 */
function programOf(prov: ProviderConfig): string {
  // The app's own copy of the agent's program (OpenCode, fetched from the Agents page), when there is one.
  const own = prov.command === 'npx' ? agentprogram.ownNode()?.npx : agentprogram.program(prov.id, prov.command);
  if (own) return own;
  // A program its installer keeps off PATH (agentpaths.ts), for the preset's own command only.
  if ((prov.id === 'kryptcode' && prov.command === 'krypt') || (prov.id === 'antigravity' && prov.command === 'agy') || ((prov.id === 'opencode' || prov.id === 'kilo') && prov.command === prov.id && !onPath(prov.id))) {
    const exe = agentpaths.installed(prov.id);
    if (exe) return exe;
  }
  return prov.command ?? '';
}

/**
 * Grok Build (which Cursor's agent became, 2026) ships its own `grok` program now; its docs start ACP as
 * `grok agent stdio` and no longer mention npm. When `grok` is on PATH, run it instead of fetching the npm package with
 * npx: no download on the first start, and the same version the person signs in with. Only for the preset's own command.
 */
const GROK_NPX = ['-y', '@xai-official/grok', 'agent', 'stdio'];
/**
 * Whether npx already holds the package an npx command line runs, so its start won't download it. Looks in npx's own
 * cache (`_npx/<hash>/node_modules/<package>` under npm's cache folder) and runs nothing. A copy there may still be
 * replaced by a newer release, which npx looks for on every start: that is why `startMs` does not ask this.
 */
function npxCached(argv: string[]): boolean {
  if (!/(^|[\\/])npx(\.cmd)?$/i.test(argv[0] ?? '')) return true;
  const spec = argv.slice(1).find((a) => !a.startsWith('-'));
  if (!spec) return true;
  const name = spec.replace(/^(@[^/]+\/[^@]+|[^@]+)@.*$/, '$1');
  for (const root of agentpaths.npmCaches()) {
    const dir = path.join(root, '_npx');
    let hashes: string[] = [];
    try {
      hashes = fs.readdirSync(dir);
    } catch {
      continue;
    }
    if (hashes.some((h) => fs.existsSync(path.join(dir, h, 'node_modules', ...name.split('/'), 'package.json')))) return true;
    return false;
  }
  // npx has never kept anything here: a new computer, and a first download.
  return false;
}

/**
 * What an agent's process gets: its variables and key, and, when it starts with npx and the app's own Node.js runs it,
 * that Node's folder first on PATH (what npx starts looks for `node` there).
 */
function envOf(prov: ProviderConfig): Record<string, string> {
  const env = providers.acpEnv(prov);
  const own = prov.command === 'npx' ? agentprogram.ownNode() : null;
  if (own) {
    // Windows spells it Path: a second spelling would leave it to chance which one the child reads.
    const key = Object.keys(env).find((k) => k.toUpperCase() === 'PATH') ?? 'PATH';
    env[key] = [own.dir, env[key]].filter(Boolean).join(path.delimiter);
  }
  return env;
}

/** The whole command line to start an agent: its program, then its arguments. */
function launchOf(prov: ProviderConfig): string[] {
  if (prov.id === 'grok' && prov.command === 'npx' && JSON.stringify(prov.args ?? []) === JSON.stringify(GROK_NPX) && onPath('grok')) return ['grok', 'agent', 'stdio'];
  return [programOf(prov), ...(prov.args ?? [])];
}

/** A program the app can fetch itself, with no copy of it here: say where the button is, not only that nothing answered. */
function missingHint(prov: ProviderConfig, where: string, said = ''): string {
  if (tooOld(prov.id, prov.command, said)) return `\nThis computer has an older Antigravity CLI. Kip Agent needs 1.5.0 or newer (November 2026). Google's installer skips a computer that already has one, so delete the old file first${agentpaths.installed(prov.id) ? ` (${agentpaths.installed(prov.id)})` : ''}, then install it again from antigravity.google/docs/install and send your message again.`;
  const own = agentprogram.state(agentprogram.needs(prov.id, prov.command));
  if (!own.offered && prov.command && !path.isAbsolute(prov.command) && !onPath(prov.command) && !agentpaths.installed(prov.id)) return `\n${prov.name}'s program (${prov.command}) is not on this computer.${prov.setup ? ` ${prov.setup}` : ''}`;
  if (!own.offered || own.installed) return '';
  if (prov.command === 'npx') return own.missing ? `\n${prov.name} needs Node.js, which is not on this computer. Press Get Node.js ${where}: Kip Agent keeps its own copy.` : '';
  return `\nIf ${own.name} is not on this computer, press Get ${own.name} ${where}.`;
}

/** The program could not be started at all. Only a Mac and Linux get here: Windows starts agents through cmd, which exits instead. */
const notStarted = (prov: ProviderConfig, e: Error): string => `Could not start ${prov.name}: ${(e as NodeJS.ErrnoException).code === 'ENOENT' ? `${prov.command} is not on this computer.` : e.message}`;
const spawnFailed = (prov: ProviderConfig, e: Error): Error => new Error(`${notStarted(prov, e)}${missingHint(prov, 'in Settings, Agent programs')}`);

function quoteWin(a: string): string {
  return /^[\w@./:=+,-]+$/.test(a) ? a : `"${a.replace(/"/g, '""')}"`;
}

/** A POSIX shell: single quotes, a quote inside written as '\''. */
function quoteSh(a: string): string {
  return /^[\w@./:=+,-]+$/.test(a) ? a : `'${a.replace(/'/g, `'\\''`)}'`;
}

/** An agent named its conversation. The runner sets this: it knows whether the thread still has its first-words name. */
let titled: ((tid: string, title: string) => void) | undefined;
export function onTitle(fn: typeof titled): void {
  titled = fn;
}

/** An agent's options were seen (its model list among them). Main sets this, to look its models' prices up for Auto. */
let optionsSeen: ((pid: string, a: AgentState) => void) | undefined;
export function onOptions(fn: typeof optionsSeen): void {
  optionsSeen = fn;
}

function updateAgent(tid: string, patch: Partial<AgentState>): ThreadMeta | undefined {
  const meta = store.thread(tid);
  if (!meta) return undefined;
  const next: AgentState = pairMode(meta.agent, { modes: [], options: [], ...meta.agent, ...patch }, patch.mode);
  const m = store.updateThread(tid, { agent: next, model: next.options.find((o) => o.category === 'model')?.value ?? meta.model });
  if (m) bus.meta(m);
  if (patch.options && meta.provider) optionsSeen?.(meta.provider, next);
  return m;
}

function flatOptions(opts: SessionConfigOption[] | null | undefined): AgentState['options'] {
  const out: AgentState['options'] = [];
  for (const o of opts ?? []) {
    if (o.type !== 'select') continue; // boolean options: none of the common agents use them for anything we show
    const raw = o.options as Array<{ value?: string; name: string; options?: Array<{ value: string; name: string }> }>;
    const choices = raw.flatMap((c) => (c.options ? c.options.map((x) => ({ value: x.value, name: x.name })) : c.value ? [{ value: c.value, name: c.name }] : []));
    out.push({ id: o.id, name: o.name, category: o.category ?? undefined, value: String(o.currentValue), choices });
  }
  return out;
}

function applySessionState(tid: string, modes: SessionModeState | null | undefined, opts: SessionConfigOption[] | null | undefined, agentName?: string): void {
  updateAgent(tid, {
    ...(agentName ? { agentName } : {}),
    modes: (modes?.availableModes ?? []).map((m) => ({ id: m.id, name: modeName(m), description: m.description ?? undefined })),
    mode: modes?.currentModeId,
    options: flatOptions(opts),
  });
}

// ── Updates from the agent ────────────────────────────────────────────────
const statusOf = (st: ToolCall['status'] | null | undefined, prev: 'running' | 'done' | 'error' = 'running'): 'running' | 'done' | 'error' =>
  st === 'completed' ? 'done' : st === 'failed' ? 'error' : st === 'pending' || st === 'in_progress' ? 'running' : prev;

function contentParts(content: ToolCallContent[] | null | undefined): { text: string; diffs: Array<{ path: string; oldText: string | null; newText: string }>; images: Array<{ mime: string; data: string }> } {
  const text: string[] = [];
  const diffs: Array<{ path: string; oldText: string | null; newText: string }> = [];
  const images: Array<{ mime: string; data: string }> = [];
  for (const c of content ?? []) {
    if (c.type === 'content' && c.content.type === 'text') text.push(c.content.text);
    else if (c.type === 'content' && c.content.type === 'image' && images.length < 6) images.push({ mime: c.content.mimeType, data: c.content.data });
    else if (c.type === 'diff') diffs.push({ path: c.path, oldText: c.oldText ?? null, newText: c.newText });
  }
  return { text: text.join('\n'), diffs, images };
}

function rawText(v: unknown): string {
  if (v == null) return '';
  if (typeof v === 'string') return v;
  const o = v as Record<string, unknown>;
  for (const k of ['output', 'stdout', 'formatted_output', 'aggregated_output', 'result', 'content']) if (typeof o[k] === 'string' && o[k]) return o[k] as string;
  try {
    return JSON.stringify(v, null, 2);
  } catch {
    return String(v);
  }
}

/** Tool calls the loop guard has counted (thread and call id), so an update never counts one twice. */
const guarded = new Set<string>();

function upsertTool(s: AcpSession, tc: ToolCall | ToolCallUpdate): Item {
  const tid = s.threadId;
  const id = `t:${tc.toolCallId}`;
  const prev = store.findItem(tid, id);
  const old = prev && prev.kind === 'tool' ? prev : null;
  const parts = contentParts(tc.content);
  const input = tc.rawInput && typeof tc.rawInput === 'object' ? (tc.rawInput as Record<string, unknown>) : old?.input ?? {};
  const term = termMeta(s, tc, old?.title);
  const result = parts.text || term || (tc.rawOutput !== undefined ? rawText(tc.rawOutput) : '') || old?.result;
  // Pictures the agent's tool handed back (screenshots and the like), kept for the media strip like Claude Code's.
  const kept = parts.images.map((im) => attachments.keepToolPicture(tid, im.mime, im.data)).filter((a): a is NonNullable<typeof a> => !!a);
  const pictures = [...(old?.pictures ?? []), ...kept.filter((a) => !old?.pictures?.some((p) => p.path === a.path))];
  // The loop guard can only stop the turn, the call has already run. Each call counts once, when it is over: only then is
  // everything an agent says about it here (callSign). One that never says anything is not counted.
  const sigKey = `${tid}\u0000${tc.toolCallId}`;
  if (!guarded.has(sigKey) && (tc.status === 'completed' || tc.status === 'failed')) {
    if (guarded.size > 4000) guarded.clear();
    guarded.add(sigKey);
    const title = tc.title || old?.title;
    const kind = tc.kind || old?.toolKind;
    const sign = callSign({ title, kind, input, diffs: parts.diffs.length ? parts.diffs : old?.diffs, where: (tc.locations ?? []).map((l) => `${l.path}:${l.line ?? ''}`) });
    const own = appToolOf({ name: tc.name || old?.name || '', title, input, diffs: parts.diffs }, REPEATED);
    if (sign) guard.onToolCall(tid, own ?? (title || kind || 'tool'), sign);
  }
  const it: Item = {
    kind: 'tool',
    id,
    name: tc.name || old?.name || tc.kind || 'tool',
    title: tc.title || old?.title,
    toolKind: tc.kind || old?.toolKind,
    input,
    status: statusOf(tc.status, old?.status),
    result: result ? bus.cap(result) : undefined,
    diffs: parts.diffs.length ? parts.diffs : old?.diffs,
    ...(pictures.length ? { pictures } : {}),
  };
  bus.item(tid, it);
  return it;
}

/** The most of a command's output kept while it runs (its end). */
const CMD_KEEP = 200_000;

/**
 * Reads the terminal fields an agent puts in a tool call's _meta for a command it runs itself. Returns the command's
 * output so far (for the tool card), or '' when the call carries none. Commands still running when a turn ends are
 * listed in the thread's background panel (meta.tasks) until they are over. `known`: the title an earlier update gave.
 */
function termMeta(s: AcpSession, tc: ToolCall | ToolCallUpdate, known?: string): string {
  const meta = (tc as { _meta?: Record<string, unknown> | null })._meta;
  const m: Record<string, unknown> = meta && typeof meta === 'object' ? meta : {};
  const id = tc.toolCallId;
  const fresh = (terminal: boolean) => ({ title: String(tc.title || known || '').slice(0, 300) || 'Command', out: '', terminal, ended: false, at: Date.now() });
  let c = s.cmds.get(id);
  if (m.terminal_info && !c) {
    c = fresh(true);
    s.cmds.set(id, c);
    if (s.cmds.size > 200) s.cmds.delete(s.cmds.keys().next().value!);
  } else if (m.terminal_info && c) c.terminal = true;
  const chunk = (m.terminal_output_delta ?? m.terminal_output) as { data?: unknown } | undefined;
  if (typeof chunk?.data === 'string' && chunk.data) {
    c ??= fresh(false);
    s.cmds.set(id, c);
    c.out = (c.out + chunk.data).slice(-CMD_KEEP);
  }
  if (c && !c.ended && commandOver(c.terminal, tc.status, m)) {
    c.ended = true;
    if (!s.running) listCmds(s);
  }
  if (c && tc.title) c.title = String(tc.title).slice(0, 300);
  return c?.out ?? '';
}

/** Commands still running when no turn is (the background panel's list for an ACP thread). */
function listCmds(s: AcpSession): void {
  const live = s.running || s.closed ? [] : [...s.cmds].filter(([, c]) => !c.ended).map(([id, c]) => ({ id, type: 'acp_command', description: c.title }));
  const meta = store.thread(s.threadId);
  if (!live.length && !meta?.tasks) return;
  const m = store.updateThread(s.threadId, { tasks: live.length ? live : undefined });
  if (m) bus.meta(m);
}

/** The end of a command's output, for the background panel. */
export function taskOutput(tid: string, id: string): { output: string; truncated: boolean } | null {
  const c = sessions.get(tid)?.cmds.get(id);
  if (!c) return null;
  const tail = c.out.slice(-8192);
  return { output: activity.redact(tail), truncated: c.out.length > tail.length };
}

/** A shell command and the shell it is meant for, from an ACP tool call's input (a string, or an argv array). */
function shellOf(input: Record<string, unknown>): { tool: 'Bash' | 'PowerShell'; script: string } | null {
  const cmd = input.command ?? input.cmd;
  if (typeof cmd === 'string') return { tool: process.platform === 'win32' && !/\b(bash|sh)\b/.test(cmd) ? 'PowerShell' : 'Bash', script: cmd };
  if (!Array.isArray(cmd) || !cmd.every((x) => typeof x === 'string')) return null;
  const argv = cmd as string[];
  const exe = path.basename(argv[0] ?? '').toLowerCase();
  // Only a shell runs what follows -c: `git -c x` and `rm -r src -c "npm test"` are judged whole.
  const flag = /^((ba|z|da|k|fi)?sh|powershell|pwsh)(\.exe)?$/.test(exe) ? argv.findIndex((a, i) => i > 0 && /^(-c|-lc|-command|-c(ommand)?)$/i.test(a)) : -1;
  const script = flag > 0 ? argv.slice(flag + 1).join(' ') : argv.join(' ');
  return { tool: /^(powershell|pwsh)(\.exe)?$/.test(exe) ? 'PowerShell' : 'Bash', script };
}

/** From this try on, an agent retrying the same model is moved to a backup, or waits (runner.ts). */
const TIRED_AT = 4;

/** This long with nothing at all from an agent, and the thread says so. */
const QUIET_MS = 60_000;
/** This long, and a free model that never began to answer is given up on, also when that only means waiting. */
const SILENT_MS = 5 * 60_000;
/**
 * An agent that says nothing. OpenCode 1.19.6 with its free use gone retries for good and tells its client nothing (the
 * reason is only in its own log, real run 2026-12-22): four minutes of an empty thread. A free model that never began to
 * answer is moved on when there is another free one (retryHandler); otherwise the person is told once, and it goes on.
 */
function watchQuiet(s: AcpSession): NodeJS.Timeout {
  let told = 0;
  let gaveUp = 0;
  return setInterval(() => {
    const tid = s.threadId;
    const last = s.heard || s.turnStart;
    if (!s.running || s.interrupted || s.limitCut || s.pending.size || Date.now() - last < QUIET_MS) return;
    // After a minute only another free model is a reason to cut a slow one off; a backup or a wait takes longer silence.
    const long = Date.now() - last >= SILENT_MS;
    if (told === last && (!long || gaveUp === last)) return;
    const first = told !== last;
    if (store.items(tid).some((i) => i.kind === 'tool' && i.status === 'running')) return;
    told = last;
    if (long) gaveUp = last;
    const meta = store.thread(tid);
    const free = !!meta && freerotate.isFree(meta.provider ?? '', freerotate.liveModel(meta));
    // Worded as a free limit, which it nearly always is: a second one soon after rests all of this agent's free models.
    const said = `rate limited: no answer for ${long ? 'five minutes' : 'a minute'} (free usage limit)`;
    if (free && !s.heard && retryHandler?.(tid, said, long)) {
      s.limitCut = said;
      void s.agent?.notify('session/cancel', { sessionId: s.sessionId! }).catch(() => undefined);
      void endOrClose(s);
      return;
    }
    if (!first) return;
    const name = store.provider(meta?.provider ?? '')?.name ?? 'The agent';
    bus.notice(tid, 'warn', `${name} has said nothing for a minute. ${free ? 'Its free use may be used up for now, or its service is busy.' : 'Its service may be busy, or your plan may be at its limit.'} You can wait, or press Stop and pick another AI in the model menu.`);
  }, 5000);
}

function onUpdate(s: AcpSession, n: SessionNotification): void {
  if (/^(agent_message_chunk|agent_thought_chunk|tool_call|tool_call_update|plan)$/.test(n.update.sessionUpdate)) s.heard = Date.now();
  if (s.replaying || n.sessionId !== s.sessionId) return;
  const tid = s.threadId;
  const u = n.update;
  bus.activity();
  switch (u.sessionUpdate) {
    case 'agent_message_chunk':
    case 'agent_thought_chunk': {
      if (u.content.type !== 'text' || !u.content.text) break;
      const thought = u.sessionUpdate === 'agent_thought_chunk';
      let id = thought ? s.curThought : s.curText;
      if (!id) {
        id = store.id();
        bus.item(tid, thought ? { kind: 'thinking', id, text: '' } : { kind: 'text', id, text: '' });
        if (thought) s.curThought = id;
        else s.curText = id;
      }
      if (thought) s.curText = null;
      else s.curThought = null;
      const now = Date.now();
      if (s.lastChunk !== undefined && now - s.lastChunk < 2000) {
        s.streamMs += now - s.lastChunk;
        s.streamChars += u.content.text.length;
      }
      s.lastChunk = now;
      bus.appendText(tid, id, u.content.text);
      break;
    }
    case 'tool_call':
    case 'tool_call_update':
      s.curText = s.curThought = null;
      s.lastChunk = undefined;
      upsertTool(s, u);
      break;
    case 'plan':
      bus.item(tid, {
        kind: 'tool',
        id: (s.planId ??= `plan:${store.id()}`),
        name: 'TodoWrite',
        title: 'Plan',
        input: { todos: u.entries.map((e) => ({ content: e.content, status: e.status, activeForm: e.content })) },
        status: 'done',
      });
      break;
    case 'current_mode_update':
      updateAgent(tid, { mode: u.currentModeId });
      break;
    case 'config_option_update':
      updateAgent(tid, { options: flatOptions(u.configOptions) });
      break;
    case 'usage_update':
      if (u.cost?.currency === 'USD') onCost(s, u.cost.amount);
      break;
    case 'session_info_update': {
      // The agent's own name for the conversation (Codex and others make one anyway): it costs nothing extra.
      if (typeof u.title === 'string' && u.title.trim()) titled?.(tid, u.title);
      // OpenCode retrying a rate limit, which it does without end: on a free model with another free one to go to,
      // the turn is cut here and moved on (freerotate.ts). Elsewhere OpenCode goes on retrying as before.
      const retry = (u as { _meta?: Record<string, unknown> })._meta?.['opencode/retry'] as { attempt?: number; error?: { type?: string; message?: string; status?: number } } | null | undefined;
      const err = retry?.error;
      const words = `${err?.type ?? ''} ${err?.message ?? ''}`;
      const limited = err?.status === 429 || /rate.?limit|quota|usage limit|too many/i.test(words);
      // A few tries in, a service that is down or overloaded is no better than a limit.
      const tired = (retry?.attempt ?? 0) >= TIRED_AT;
      const down = tired && ((err?.status ?? 0) >= 500 || /overloaded|unavailable|server.?error/i.test(words));
      if (retry && err && s.running && !s.limitCut && !s.interrupted && (limited || down)) {
        const said = `${limited ? 'rate limited' : 'overloaded'}: ${String(err.message ?? err.type ?? 'too many requests').slice(0, 200)}`;
        if (retryHandler?.(tid, said, tired)) {
          s.limitCut = said;
          for (const resolve of s.pending.values()) resolve({ kind: 'approval', allow: false, message: 'The service refused, so this turn was ended.' });
          void s.agent?.notify('session/cancel', { sessionId: s.sessionId! }).catch(() => undefined);
          void endOrClose(s);
        }
      }
      break;
    }
    case 'available_commands_update': {
      const m = store.updateThread(tid, { commands: u.availableCommands.map((c) => ({ name: c.name, description: c.description, hint: c.input?.hint })) });
      if (m) bus.meta(m);
      break;
    }
    case 'notice': {
      const level = u.severity === 'error' ? 'error' : u.severity === 'warning' ? 'warn' : 'info';
      bus.notice(tid, level, [u.title, u.description].filter(Boolean).join(': '));
      break;
    }
    default:
      break;
  }
}

/**
 * usage_update's cost is the session's running total. Keep the last total in
 * meta.seen, so a reopened session isn't counted again, and count only what is
 * new since then.
 */
function onCost(s: AcpSession, total: number): void {
  const tid = s.threadId;
  const meta = store.thread(tid);
  if (!meta || !Number.isFinite(total)) return;
  const before = s.lastCost;
  const first = s.reopened;
  s.reopened = false;
  s.lastCost = total;
  store.updateThread(tid, { seen: { cost: total, models: meta.seen?.models ?? {} } });
  // No total before (where a reopened session stands), or none higher (the agent counting from zero again).
  if (before == null || total <= before) return;
  // Right after a reopen, between turns: what the session had spent already.
  if (first && !s.running) return;
  if (s.running) s.turnSpent += total - before;
  else addSpend(tid, total - before);
}

interface TurnTokens {
  input: number;
  output: number;
  cacheRead: number;
  cacheWrite: number;
}

/**
 * The turn's tokens from the prompt response's `usage` (ACP's unstable field, "token usage information for a prompt
 * turn"; codex-acp sends it, with input already net of cached input). Output only: reasoning is part of an OpenAI
 * model's output count, so adding `thoughtTokens` would count it twice. Null when the agent sends none.
 */
function turnTokens(r: unknown): TurnTokens | null {
  const u = (r as { usage?: Record<string, unknown> } | null)?.usage;
  if (!u || typeof u !== 'object') return null;
  const n = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? Math.min(Math.round(v), 1e9) : 0);
  const t = { input: n(u.inputTokens), output: n(u.outputTokens), cacheRead: n(u.cachedReadTokens), cacheWrite: n(u.cachedWriteTokens) };
  return t.input + t.output + t.cacheRead + t.cacheWrite > 0 ? t : null;
}

function addSpend(tid: string, cost: number, tokens?: TurnTokens, rid?: string): void {
  const m = cost > 0 ? store.updateThread(tid, { costUsd: (store.thread(tid)?.costUsd ?? 0) + cost }) : store.thread(tid);
  if (m && cost > 0) bus.meta(m);
  usage.record({ tid, project: m?.projectId ?? '', provider: m?.provider ?? '', model: m?.model || m?.agent?.agentName || m?.provider || 'agent', input: 0, output: 0, cacheRead: 0, cacheWrite: 0, ...tokens, cost, ...(rid ? { rid } : {}) });
}

// ── Asking the person ─────────────────────────────────────────────────────
function ask(s: AcpSession, itemId: string, signal?: AbortSignal): Promise<Decision> {
  return new Promise((resolve) => {
    const done = (d: Decision): void => {
      s.pending.delete(itemId);
      resolve(d);
    };
    s.pending.set(itemId, done);
    signal?.addEventListener('abort', () => s.pending.has(itemId) && done({ kind: 'approval', allow: false, message: 'Cancelled.' }), { once: true });
  });
}

/** The app's own tools that never ask, for a thread (runner.quietTools). */
let quiet: (meta: ThreadMeta) => string[] = () => [];
export function onAppTools(fn: typeof quiet): void {
  quiet = fn;
}

/**
 * A call of one of Kip's tools, by how agents name one: Codex sends the server and the tool ("krypt: list_threads"),
 * others join them (krypt_list_threads, mcp__krypt__list_threads). Never a call that carries a command or edits files.
 */
function kipTool(t: Extract<Item, { kind: 'tool' }>): boolean {
  if (t.input.command !== undefined || t.diffs?.length) return false;
  if (t.input.server === 'krypt' || t.input.serverName === 'krypt') return true;
  return /^(mcp__krypt__|krypt(_|: |\/|\.))[a-z_]+$/.test(t.title || t.name);
}

/** Ask the person inside a tool of the app's own that an agent called. False: no, or the call was given up on. */
export async function confirm(tid: string, toolName: string, input: Record<string, unknown>, reason: string, signal?: AbortSignal): Promise<boolean> {
  const s = sessions.get(tid);
  if (!s || s.closed || signal?.aborted) return false;
  const itemId = `k:${store.id()}`;
  bus.item(tid, { kind: 'approval', id: itemId, toolName, input, reason, status: 'pending', canAlways: false });
  const d = await ask(s, itemId, signal);
  const yes = d.kind === 'approval' && d.allow;
  const it = store.findItem(tid, itemId);
  if (it?.kind === 'approval') bus.item(tid, { ...it, status: yes ? 'allowed' : 'denied' });
  return yes;
}

/** The files a call names: in its diffs, or in what it was called with. */
const filesOf = (tool: Extract<Item, { kind: 'tool' }>): string[] =>
  [...(tool.diffs ?? []).map((d) => d.path), ...['file_path', 'path', 'abs_path'].map((k) => tool.input[k])].filter((x): x is string => typeof x === 'string' && !!x);

let onClash: ((tid: string, why: string) => Promise<void> | void) | undefined;
/** An edit was held because another AI is in the file: hand the agent the reason. */
export function onHeld(fn: typeof onClash): void {
  onClash = fn;
}

let permSeq = 0;
/** What a held automation run may do, for a call an agent asks about: `automations.gate` by the names Claude Code's tools have. */
function runGate(tid: string, tool: Extract<Item, { kind: 'tool' }>, kip: boolean): { deny?: string; why?: 'test' | 'grants' } {
  const line = overview.toolLine(tool);
  const kind = tool.toolKind ?? '';
  if (['read', 'search', 'think'].includes(kind)) return {};
  if (kip) return { deny: line, why: 'grants' };
  const sh = shellOf(tool.input);
  const files = filesOf(tool);
  const calls: Array<[string, Record<string, unknown>]> = sh
    ? [[sh.tool, { command: sh.script }]]
    : kind === 'execute'
      ? [['Bash', { command: tool.title || tool.name }]]
      : ['edit', 'delete', 'move'].includes(kind)
        ? (files.length ? [...new Set(files)] : ['']).map((f): [string, Record<string, unknown>] => ['Edit', { file_path: f }])
        : kind === 'fetch'
          ? [['WebFetch', { url: String(tool.input.url ?? tool.title ?? '') }]]
          : [[tool.name || tool.title || 'tool', tool.input]];
  for (const [name, input] of calls) {
    const held = automations.gate(tid, name, input, line);
    if (held) return held;
  }
  return {};
}

/**
 * Before an automation's run on an agent that is to be held (a test run, grants, Kip's own): put it in a mode that
 * asks before it acts, so every call that changes something comes to onPermission. Why it can't be, or null.
 */
export async function hold(tid: string, to: 'plan' | 'default'): Promise<string | null> {
  store.updateThread(tid, { mode: to, held: true });
  await whenReady(tid);
  const meta = store.thread(tid);
  const s = sessions.get(tid);
  const name = store.provider(meta?.provider ?? '')?.name ?? 'This agent';
  if (!meta || !s?.sessionId || s.closed) return `${name} did not start.`;
  const none = `${name} has no mode that asks before it acts, so nothing can hold it back. Pick another agent for this automation, or turn that off.`;
  if (!meta.agent?.modes.length) return none;
  const want = cappedMode(meta, meta.agent, meta.agent.mode);
  if (want.id && want.id !== meta.agent.mode)
    try {
      await setMode(tid, want.id);
    } catch (e) {
      return `Could not put ${name} in a mode that asks: ${(e as Error).message}`;
    }
  const now = store.thread(tid)?.agent;
  const cur = now?.modes.find((m) => m.id === now.mode);
  return cur && modeRank(cur) <= 1 ? null : none;
}

async function onPermission(s: AcpSession, req: RequestPermissionRequest, signal: AbortSignal): Promise<RequestPermissionResponse> {
  bus.activity();
  const tid = s.threadId;
  const tool = upsertTool(s, req.toolCall);
  const itemId = `a:${req.toolCall.toolCallId}:${++permSeq}`;
  const options = req.options.map((o) => ({ id: o.optionId, name: o.name, kind: o.kind }));
  // A rule that never allows this: refuse for the person, without asking.
  const toolName = tool.kind === 'tool' ? tool.title || tool.name : 'tool';
  const meta = store.thread(tid);
  const r = tool.kind === 'tool' ? ruleFor(tool, meta?.projectId) : guard.rule('tool', {}, meta?.projectId);
  const reject = options.find((o) => o.kind === 'reject_once') || options.find((o) => o.kind.startsWith('reject'));
  // The empty-variable guard, on a command the agent asks about (one it runs without asking is its own business).
  const sh = tool.kind === 'tool' && store.settings().wipeGuard !== false ? shellOf(tool.input) : null;
  const wide = sh ? wipeguard.check(sh.tool, sh.script) : null;
  if (wide && reject) {
    activity.blocked(tid, toolName, sh!.script.slice(0, 300), 'empty-variable guard');
    bus.notice(tid, 'warn', wide);
    return { outcome: { outcome: 'selected', optionId: reject.id } };
  }
  if (r?.action === 'deny' && reject) {
    activity.blocked(tid, toolName, tool.kind === 'tool' ? overview.toolLine(tool) : toolName, `rule: ${r.name}`);
    bus.notice(tid, 'warn', `Refused by your rule "${r.name}": ${toolName}`);
    return { outcome: { outcome: 'selected', optionId: reject.id } };
  }
  // A side chat only answers, and a reviewer only reads. An agent with no read-only mode of its own is held to it here.
  if ((meta?.side || meta?.reviewOf) && reject && tool.kind === 'tool' && !['read', 'search', 'think', 'fetch'].includes(tool.toolKind ?? '')) {
    activity.blocked(tid, toolName, overview.toolLine(tool), meta.side ? 'a side chat only reads' : 'a reviewer only reads');
    return { outcome: { outcome: 'selected', optionId: reject.id } };
  }
  // An automation's test run, its grants, or Kip's own run with nobody there: answered here, never by a card (automations.gate).
  const run = automations.holds(tid) && tool.kind === 'tool' && !(isKip(meta) && kipTool(tool)) ? runGate(tid, tool as Extract<Item, { kind: 'tool' }>, isKip(meta)) : null;
  if (run?.deny && reject) {
    if (run.why === 'grants') activity.blocked(tid, toolName, tool.kind === 'tool' ? overview.toolLine(tool) : toolName, 'not granted to this automation');
    return { outcome: { outcome: 'selected', optionId: reject.id } };
  }
  // Another AI changed this file, or is changing it. A refusal over ACP carries no words, so they go as a message at once,
  // in place of an agent that takes the no for the person's. Not in an automation run, which counts its turns.
  if (reject && !run && tool.kind === 'tool' && ['edit', 'delete', 'move'].includes(tool.toolKind ?? '')) {
    const why = await clash.beforeDiffs(tid, filesOf(tool), tool.diffs ?? []);
    if (why) {
      setTimeout(() => void onClash?.(tid, why), 0);
      return { outcome: { outcome: 'selected', optionId: reject.id } };
    }
  }
  const go = options.find((o) => o.kind === 'allow_once');
  if (run && !run.deny && go) return { outcome: { outcome: 'selected', optionId: go.id } };
  // Kip's own tools: the app asks the person itself for the ones that need it (kip.ts), so the agent's question would be a second one.
  const first = options.find((o) => o.kind === 'allow_once');
  if (isKip(meta) && first && tool.kind === 'tool' && kipTool(tool)) return { outcome: { outcome: 'selected', optionId: first.id } };
  // The app's own look-ups never ask on Claude, so they don't here. An "ask" rule of the person's still does.
  if (first && meta && !isKip(meta) && r?.action !== 'ask' && tool.kind === 'tool' && appToolOf(tool, quiet(meta))) return { outcome: { outcome: 'selected', optionId: first.id } };
  // Marketo and the Editor: the app asks inside the call itself, so the agent's question would be a second one (hubproxy.ts).
  if (first && meta && !isKip(meta) && tool.kind === 'tool' && appToolOf(tool, hubproxy.asks(tid))) return { outcome: { outcome: 'selected', optionId: first.id } };
  const desk = meta && !isKip(meta) && tool.kind === 'tool' ? appToolOf(tool, desktop.TOOLS) : null;
  if (first && desk === `mcp__${desktop.SERVER}__do` && r?.action !== 'ask' && desktop.askedInside(tool.kind === 'tool' ? tool.input : {})) return { outcome: { outcome: 'selected', optionId: first.id } };
  // An allow rule answers the agent's own request, once, for this call only. Not while the thread is in its plan mode.
  const once = options.find((o) => o.kind === 'allow_once');
  if (r?.action === 'allow' && once && meta?.agent?.mode !== 'plan') {
    activity.allowed(tid, toolName, tool.kind === 'tool' ? overview.toolLine(tool) : toolName, `rule: ${r.name}`);
    return { outcome: { outcome: 'selected', optionId: once.id } };
  }
  const said = req.toolCall.title ?? undefined;
  const cwd = meta ? meta.worktree?.path ?? store.project(meta.projectId)?.path : undefined;
  bus.item(tid, {
    kind: 'approval',
    id: itemId,
    // The app's own computer tools read as what they do, not as "desktop: do".
    toolName: desk ?? (tool.kind === 'tool' ? tool.title || tool.name : 'tool'),
    input: tool.kind === 'tool' ? ((desk && (tool.input.arguments as Record<string, unknown> | undefined)) || tool.input) : {},
    title: desk ? undefined : tool.kind === 'tool' ? fileTitle(said ?? tool.title, tool.toolKind, filesOf(tool), cwd) : said,
    reason: r ? `Always asked first: ${r.name}` : undefined,
    status: 'pending',
    canAlways: options.some((o) => o.kind === 'allow_always'),
    options,
    toolKind: tool.kind === 'tool' && !desk ? tool.toolKind : undefined,
  });
  const d = await ask(s, itemId, signal);
  let chosen: (typeof options)[number] | undefined;
  if (d.kind === 'approval') {
    chosen =
      options.find((o) => o.id === d.optionId) ??
      (d.allow
        ? (d.always && options.find((o) => o.kind === 'allow_always')) || options.find((o) => o.kind === 'allow_once') || options.find((o) => o.kind.startsWith('allow'))
        : options.find((o) => o.kind === 'reject_once') || options.find((o) => o.kind.startsWith('reject')));
  }
  const it = store.findItem(tid, itemId);
  const allowed = !!chosen && chosen.kind.startsWith('allow');
  if (it && it.kind === 'approval') bus.item(tid, { ...it, status: allowed ? 'allowed' : 'denied', ...(!allowed && s.interrupted ? { stopped: true } : {}) });
  if (!chosen || s.interrupted) return { outcome: { outcome: 'cancelled' } };
  return { outcome: { outcome: 'selected', optionId: chosen.id } };
}

/** Sign-in: the agent said it needs auth. Returns true once it should be tried again. `again`: it was, and still needs it. */
async function signIn(s: AcpSession, agentName: string, again = false): Promise<boolean> {
  const tid = s.threadId;
  const meta = store.thread(tid);
  const prov = meta ? store.provider(meta.provider ?? '') : undefined;
  const itemId = `signin:${store.id()}`;
  const methods = s.authMethods.map((m) => ({ id: m.id, name: m.name, description: m.description ?? undefined, terminal: (m as { type?: string }).type === 'terminal' }));
  bus.item(tid, { kind: 'signin', id: itemId, agent: agentName, methods, keyEnv: prov?.keyEnv, status: 'pending' });
  // The sign-in under way in the browser. The card keeps answering meanwhile: a page that never opened or was closed
  // leaves this waiting for good, and the same button again starts a new one.
  let going: Promise<{ error?: string }> | null = null;
  const authenticate = (methodId: string): Promise<{ error?: string }> => {
    // Codex takes the key with the request: one in its environment alone does not sign it in, and one saved since it started is not there.
    const key = prov && isCodex(prov) && methodId === 'api-key' ? providers.keyOf(prov.id) : undefined;
    return s.agent!.request('authenticate', { methodId, ...(key ? { _meta: { 'api-key': { apiKey: key } } } : {}) }).then(
      () => {
        // It holds the new key now: no need for a new process.
        if (key && prov) s.env0 = JSON.stringify(envOf(prov));
        return {};
      },
      (e: unknown) => ({ error: secretguard.scrubText(agentError(e)).text }),
    );
  };
  for (;;) {
    const press = ask(s, itemId);
    const d = await (going ? Promise.race([press, going]) : press);
    const it = store.findItem(tid, itemId);
    const finish = (status: 'done' | 'skipped'): void => {
      if (it && it.kind === 'signin') bus.item(tid, { ...it, status });
    };
    if (!('kind' in d)) {
      s.pending.delete(itemId);
      going = null;
      if (s.closed) return false;
      if (!d.error) {
        finish('done');
        return true;
      }
      bus.notice(tid, 'error', `Sign-in failed: ${d.error}`);
      continue;
    }
    if (d.kind !== 'signin' || !d.methodId) {
      finish('skipped');
      return false;
    }
    if (d.methodId === '__retry') {
      // Only a key saved just now, or when signing in some other way did not help: the key replaces a plan's sign-in
      // in Codex itself, and one saved long ago must not do that to somebody who just signed in to their plan.
      if (prov && isCodex(prov) && providers.keyOf(prov.id) && s.authMethods.some((m) => m.id === 'api-key') && (again || rekeyed(s))) {
        going = authenticate('api-key');
        continue;
      }
      finish('done');
      return true;
    }
    const method = s.authMethods.find((m) => m.id === d.methodId);
    if (!method) continue;
    if ((method as { type?: string }).type === 'terminal' && prov) {
      // The agent signs in inside a terminal: open one running it with the method's arguments.
      const t = method as { args?: string[]; env?: Record<string, string> };
      const argv = [...launchOf(prov), ...(t.args ?? [])].filter(Boolean);
      if (await openTerminal(argv, { ...envOf(prov), ...(t.env ?? {}) }, { ...(prov.command === 'npx' && agentprogram.ownNode() ? { PATH: envOf(prov).PATH } : {}), ...providers.ownEnv(prov), ...(t.env ?? {}) }, store.project(meta!.projectId)?.path)) {
        bus.notice(tid, 'info', 'Finish signing in in the terminal window, then press "I signed in".');
      } else {
        bus.notice(tid, 'error', `Could not open a terminal window. Run this in a terminal in the project folder, then press "I signed in":\n${argv.map(process.platform === 'win32' ? quoteWin : quoteSh).join(' ')}`);
      }
      continue;
    }
    going = authenticate(method.id);
  }
}

/**
 * "Sign in in a terminal" on Copilot's card: its own login command, run with the npx Kip runs it with. Typed by hand it
 * needs Node.js on PATH, which Kip's own copy is not. Null when a window opened, else what to do instead.
 */
export async function terminalLogin(pid: string): Promise<string | null> {
  const prov = store.provider(pid);
  if (prov?.id !== 'copilot' || prov.command !== 'npx') return 'This agent has no sign-in of this kind.';
  // A window with "npx is not recognized" in it would help nobody.
  if (!agentprogram.ownNode() && !onPath('npx')) return missingHint(prov, 'above').trim() || 'This needs Node.js, which is not on this computer.';
  const env = envOf(prov);
  const argv = [programOf(prov), '-y', '@github/copilot', 'login'];
  if (await openTerminal(argv, env, { ...(agentprogram.ownNode() ? { PATH: env.PATH } : {}), ...(prov.env ?? {}) })) return null;
  return `Could not open a terminal window. Run this in one yourself: ${argv.map(process.platform === 'win32' ? quoteWin : quoteSh).join(' ')}`;
}

/** The agent's key or variables were changed since its process started. */
function rekeyed(s: AcpSession): boolean {
  const prov = store.provider(store.thread(s.threadId)?.provider ?? '');
  return !!prov && !!s.env0 && JSON.stringify(envOf(prov)) !== s.env0;
}

/**
 * A terminal window running the agent's sign-in. False when none could be started. `own` is the agent's own variables
 * and the method's (not secret): on a Mac they are all the window gets, see below.
 */
async function openTerminal(argv: string[], env: Record<string, string>, own: Record<string, string>, cwd?: string): Promise<boolean> {
  if (cwd && !fs.existsSync(cwd)) cwd = undefined;
  const opts: SpawnOptions = { env, cwd, detached: true, stdio: 'ignore' };
  /** `toEnd`: started is not enough, the program must also end well (osascript fails when Terminal may not be scripted). */
  const run = (cmd: string, args: string[], o: SpawnOptions = opts, toEnd = false): Promise<boolean> =>
    new Promise((resolve) => {
      let child: ChildProcess;
      try {
        child = spawn(cmd, args, o);
      } catch {
        return resolve(false);
      }
      child.once('error', () => resolve(false)); // not there (ENOENT): try the next one
      if (toEnd) {
        child.once('exit', (code) => resolve(code === 0));
        return;
      }
      child.once('spawn', () => {
        child.unref();
        resolve(true);
      });
    });
  if (process.platform === 'win32') return run('cmd.exe', ['/d', '/c', 'start', '"Sign in"', 'cmd.exe', '/k', argv.map(quoteWin).join(' ')], { ...opts, windowsVerbatimArguments: true });
  const line = argv.map(quoteSh).join(' ');
  if (process.platform === 'darwin') {
    // Terminal's window runs a fresh shell with Terminal's own environment and folder, not ours. A script that removes
    // itself sets the folder and the agent's own variables first. Not the saved key or the person's project variables:
    // nothing secret is written to disk.
    let dir: string;
    try {
      dir = fs.mkdtempSync(path.join(app.getPath('temp'), 'krypt-signin-'));
      const vars = Object.entries(own).filter(([k]) => /^[A-Za-z_]\w*$/.test(k)).map(([k, v]) => `export ${k}=${quoteSh(v)}`);
      fs.writeFileSync(path.join(dir, 'signin.sh'), [`rm -rf ${quoteSh(dir)}`, ...(cwd ? [`cd ${quoteSh(cwd)}`] : []), ...vars, line, ''].join('\n'), { mode: 0o700 });
    } catch {
      return false;
    }
    const cmd = `/bin/sh ${quoteSh(path.join(dir, 'signin.sh'))}`.replace(/[\\"]/g, '\\$&');
    const ok = await run('osascript', ['-e', `tell app "Terminal" to do script "${cmd}"`], opts, true);
    if (!ok) fs.rmSync(dir, { recursive: true, force: true });
    return ok;
  }
  // Debian's x-terminal-emulator first, then the common desktops' own terminals; each takes the program and its arguments after the flag.
  const script = cwd ? `cd ${quoteSh(cwd)} && ${line}` : line;
  for (const [cmd, flag] of [['x-terminal-emulator', '-e'], ['gnome-terminal', '--'], ['konsole', '-e'], ['xfce4-terminal', '-x'], ['xterm', '-e']]) {
    if (await run(cmd, [flag, 'sh', '-c', script])) return true;
  }
  return false;
}

// ── Lifecycle ─────────────────────────────────────────────────────────────
function errCode(e: unknown): number | undefined {
  return (e as { code?: number })?.code;
}

/**
 * A request to an agent whose process ends: its pipe closes a moment before the exit is told, so the request failed
 * first, with "ACP connection closed" and no word of why (a missing program on Windows). It lets the exit speak first.
 */
function heardOut<T>(child: ChildProcess | null, p: Promise<T>): Promise<T> {
  return p.catch(async (e: unknown) => {
    // An answer from the agent carries a number: that is the reason itself.
    if (typeof errCode(e) !== 'number' && child && child.exitCode == null && child.signalCode == null)
      await new Promise<void>((r) => {
        const t = setTimeout(r, 2000);
        child.once('exit', () => (clearTimeout(t), r()));
      });
    throw e;
  });
}

async function start(s: AcpSession): Promise<void> {
  const tid = s.threadId;
  const meta = store.thread(tid);
  if (!meta) throw new Error('Thread not found.');
  const prov = store.provider(meta.provider ?? '');
  if (!prov || prov.kind !== 'acp' || !prov.command) throw new Error('This thread’s agent is no longer set up. Pick another in the model menu or add it back in Settings.');
  const proj = store.project(meta.projectId);
  if (!proj) throw new Error('Project not found.');
  // A worktree thread works in its own folder, like a Claude Code thread does.
  const cwd = meta.worktree?.path ?? proj.path;
  if (!fs.existsSync(cwd)) throw new Error(`The ${meta.worktree ? 'worktree' : 'project'} folder is gone: ${cwd}`);

  if (isKip(meta)) kipHost?.ensureHome(cwd);

  const acp = await loadAcp();
  // The session before this one is still being closed: resuming it now could land in the middle of that.
  await leaving.get(tid)?.done;
  if (s.closed) throw new Error('Stopped.');
  const argv = launchOf(prov);
  const win = process.platform === 'win32';
  const own = envOf(prov);
  s.env0 = JSON.stringify(own);
  // What the project's own files would start by themselves, before the agent asks anything: left out until the person
  // allowed it (projecttrust.ts), or the agent does not start here when it has no way to leave it out.
  const unasked = projecttrust.pending(meta);
  const safe = unasked.length ? projecttrust.safeEnv(prov, own, [cwd, proj.path]) : {};
  if (!safe) throw new NotAllowed(projecttrust.cannot(prov.name));
  if (!!unasked.length !== !!meta.projectOff) {
    const m = store.updateThread(tid, { projectOff: unasked.length ? true : undefined });
    if (m) bus.meta(m);
    if (unasked.length) bus.item(tid, { kind: 'notice', id: store.id(), level: 'warn', text: projecttrust.leftOut(unasked.length), projectRuns: true });
    // A conversation from before read the project's instructions by itself until now: they go with its next message.
    if (unasked.length && meta.sessionId && projecttrust.skipsRules(meta)) preambleDue.add(tid);
  }
  const child = spawn(win ? argv.map(quoteWin).join(' ') : argv[0], win ? [] : argv.slice(1), {
    cwd,
    env: ((base) => { const lean = { ...base, ...agentlean.env(prov, base, cwd) }; const e = unasked.length ? { ...lean, ...projecttrust.safeEnv(prov, lean, [cwd, proj.path]) } : lean; return isKip(meta) ? { ...e, ...agentlean.asks(prov, e) } : e; })({ ...own, ...projectfile.env(meta) }),
    shell: win,
    windowsHide: true,
    stdio: ['pipe', 'pipe', 'pipe'],
  });
  s.child = child;
  child.stderr?.setEncoding('utf8');
  child.stderr?.on('data', (chunk: string) => {
    for (const line of chunk.split(/\r?\n/)) {
      if (!line.trim()) continue;
      s.stderr.push(line);
      if (s.stderr.length > 30) s.stderr.shift();
      bus.log('warn', `[${prov.id}] ${line}`);
    }
  });
  const spawnError = new Promise<never>((_, reject) => child.once('error', (e) => reject(spawnFailed(prov, e))));
  spawnError.catch(() => undefined);
  child.once('exit', (code) => {
    if (s.closed) return;
    const tail = s.stderr.slice(-6).join('\n');
    s.died = `${prov.name} exited${code != null ? ` (code ${code})` : ''}.`;
    say(s, 'error', `${s.died}${tail ? `\n${tail}` : ''}${missingHint(prov, 'in Settings, Agent programs', tail)}`);
    closeSession(s);
  });
  /** A step of the start: gives up after two minutes (`ms`), when the process fails, or when the session is closed (Stop). */
  const step = <T>(p: Promise<T>, ms = STARTUP_MS): Promise<T> => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const late = new Promise<never>((_, reject) => (timer = setTimeout(() => reject(noAnswer(prov.name, ms)), ms)));
    return Promise.race([heardOut(child, p), late, spawnError, s.stopped]).finally(() => clearTimeout(timer));
  };

  const stream = acp.ndJsonStream(Writable.toWeb(child.stdin!) as WritableStream<Uint8Array>, Readable.toWeb(child.stdout!) as unknown as ReadableStream<Uint8Array>);
  const conn = acp
    .client({ name: 'krypt-agent' })
    .onRequest('session/request_permission', ({ params, signal }) => onPermission(s, params, signal))
    .onNotification('session/update', ({ params }) => onUpdate(s, params))
    .connect(stream);
  s.conn = conn;
  s.agent = conn.agent;

  const init = await step(
    conn.agent.request('initialize', {
      protocolVersion: acp.PROTOCOL_VERSION,
      clientCapabilities: { fs: { readTextFile: false, writeTextFile: false }, terminal: false },
      clientInfo: { name: 'krypt-agent', title: 'Kip Agent', version: app.getVersion() },
    }),
    startMs(argv),
  );
  s.caps = init.agentCapabilities ?? {};
  s.authMethods = init.authMethods ?? [];
  const agentName = init.agentInfo?.title || init.agentInfo?.name || prov.name;

  // A sign-in token refreshed here: every other session reopens to carry it, as on Claude Code (this one reads it below).
  if (await step(oauth.refreshDue())) {
    onRefreshed?.(tid);
    reopenAll(tid);
  }
  const { servers, skipped } = connectors.forAcp(s.caps.mcpCapabilities, tid);
  if (skipped.length) say(s, 'warn', `${prov.name} can't use these connectors: ${skipped.join(', ')}.`);

  // Kip is his tools: without them he could only talk about threads.
  if (isKip(meta)) {
    let own: AcpServer | null = null;
    if (s.caps.mcpCapabilities?.http) for (let i = 0; i < 20 && !(own = kipHost?.server(tid) ?? null); i++) await new Promise((r) => setTimeout(r, 100));
    if (!own) throw new Error(`Kip can't run on ${agentName}: it does not take the app's tools. Pick another in Settings, Kip.`);
    servers.unshift(own);
  }

  // What the person picked last, to put back. Read at the moment the session answers (applySessionState then writes the
  // agent's own state over it): a stricter mode picked while it was still opening counts.
  let want = meta.agent;
  // Its first message is still to go: it may take a line about the mode along.
  let opens = false;
  // A model picked in the model menu before this session (a new thread's start, an automation's, a template's).
  const wantModel = meta.model;
  for (let attempt = 0; ; attempt++) {
    try {
      if (meta.sessionId && s.caps.sessionCapabilities?.resume) {
        const r = await step(conn.agent.request('session/resume', { sessionId: meta.sessionId, cwd, mcpServers: servers }));
        s.sessionId = meta.sessionId;
        reopened(s, meta);
        if (preambleDue.has(tid)) s.preamble = preambleOf(tid);
        want = store.thread(tid)?.agent;
        applySessionState(tid, r.modes, r.configOptions, agentName);
      } else if (meta.sessionId && s.caps.loadSession) {
        s.sessionId = meta.sessionId;
        s.replaying = true;
        try {
          const r = await step(conn.agent.request('session/load', { sessionId: meta.sessionId, cwd, mcpServers: servers }));
          reopened(s, meta);
          if (preambleDue.has(tid)) s.preamble = preambleOf(tid);
          want = store.thread(tid)?.agent;
          applySessionState(tid, r.modes, r.configOptions, agentName);
        } finally {
          s.replaying = false;
        }
      } else {
        // A session started ahead of the first message held nothing: no word about it. What it was still to be told stays.
        if (meta.sessionId && !unused(store.items(tid))) {
          if (s.ahead) throw new Error('It can not take its old session up again.');
          say(s, 'info', `${prov.name} can't reopen its old sessions, so this is a new one. It gets the conversation so far as text.`);
          store.updateThread(tid, { carry: store.thread(tid)?.carry ?? { how: 'lost', from: prov.name } });
        }
        const r = await step(conn.agent.request('session/new', { cwd, mcpServers: servers }));
        s.sessionId = r.sessionId;
        // The remembered facts this conversation starts with: what changes later is told with the next message (memoryNote).
        store.updateThread(tid, { memBlock: memory.promptFacts(), memTold: undefined });
        s.preamble = preambleOf(tid);
        if (s.preamble) preambleDue.add(tid);
        opens = true;
        // A new session counts its cost from zero.
        s.lastCost = 0;
        const m = store.updateThread(tid, { sessionId: r.sessionId, seen: { cost: 0, models: store.thread(tid)?.seen?.models ?? {} } });
        if (m) bus.meta(m);
        want = store.thread(tid)?.agent;
        applySessionState(tid, r.modes, r.configOptions, agentName);
      }
      break;
    } catch (e) {
      // A sign-in card, or a conversation it no longer has: the message opens it again and deals with that.
      if (s.ahead) throw e;
      if (errCode(e) === AUTH_REQUIRED && attempt < 4 && !s.closed && (await signIn(s, agentName, attempt > 0))) {
        if (rekeyed(s)) throw new Rekeyed();
        continue;
      }
      if (errCode(e) === AUTH_REQUIRED) throw new Error(`${agentName} needs you to sign in.`);
      // A saved session the agent no longer has: start fresh rather than fail. Any other error stands, and the session stays saved.
      if (meta.sessionId && !s.closed && sessionGone(e)) {
        bus.log('warn', `resume failed, starting fresh: ${(e as Error).message}`);
        // As above: one that was only started ahead held nothing.
        const lost = !unused(store.items(tid));
        if (lost) say(s, 'warn', `${agentName} no longer has this thread's session. Starting a new one, which gets the conversation so far as text.`);
        store.updateThread(tid, { sessionId: undefined, ...(lost ? { carry: store.thread(tid)?.carry ?? { how: 'lost' as const, from: agentName } } : {}) });
        meta.sessionId = undefined;
        continue;
      }
      throw e;
    }
  }

  // Put back the mode and options the person chose before, within any cap on this thread.
  const now = store.thread(tid);
  // The first session has no pick to put back: start from the person's own mode.
  const mode = now ? cappedMode(now, now.agent, savedMode(want) ?? startMode(now, now.agent)) : { id: want?.mode };
  // A side chat and a reviewer: a mode that asks first is as good as read-only, since what it asks to change is refused (onPermission).
  const set = now?.agent?.modes.find((m) => m.id === mode.id);
  if (now?.side || now?.reviewOf) {
    if (!set || modeRank(set) > 1) say(s, 'warn', `${agentName} has no read-only mode. It was told to change nothing, and what it asks to change is refused.`);
  } else if (mode.over) say(s, 'warn', `${agentName} has no mode as strict as ${MODES.find((m) => m.id === now?.mode)?.label ?? now?.mode}, which this thread is held to. Using its strictest: ${mode.over}.`);
  // Sent also when the agent says it is in it already: Codex names a new session read-only, yet lets a reviewer of its own
  // say yes in the person's place until the mode is set.
  if (mode.id) {
    const other = mode.id !== now?.agent?.mode;
    await step(setMode(tid, mode.id)).catch((e) => {
      if (other && now && capOf(now) != null) say(s, 'warn', `Could not switch ${agentName} to a stricter mode: ${(e as Error).message}`);
    });
  }
  const asks = now && !isKip(now) && !now.side && !now.reviewOf && (opens || preambleDue.has(tid)) ? asksLine(set) : null;
  if (asks) {
    s.preamble = [s.preamble, asks].filter(Boolean).join('\n\n');
    preambleDue.add(tid);
  }
  for (const o of want?.options ?? []) {
    // The mode again, under another name (pairMode): put back above, within the cap. The saved copy here could be a looser one.
    if (o.category === 'mode' && now?.agent?.modes.some((m) => m.id === o.value)) continue;
    const cur = store.thread(tid)?.agent?.options.find((x) => x.id === o.id);
    if (cur && cur.value !== o.value && cur.choices.some((c) => c.value === o.value)) await step(setOption(tid, o.id, o.value)).catch(() => undefined);
  }
  // The menu's pick wins over the agent's own default and over what the session had before.
  const cur = modelOption(store.thread(tid)?.agent);
  const first = wantModel || (want?.options?.length ? '' : agentmodels.startOn(prov, cur?.value, cur?.choices.map((c) => c.value) ?? []));
  if (first && cur && cur.value !== first && cur.choices.some((c) => c.value === first)) await step(setOption(tid, cur.id, first)).catch(() => undefined);
}

/** A reopened session: the cost it reports first is where it stood, unless we saw it before. */
function reopened(s: AcpSession, meta: ThreadMeta): void {
  s.reopened = true;
  s.lastCost = meta.seen?.cost ?? null;
}

/** The agent doesn't have that session any more (rather than failing for some other reason). */
function sessionGone(e: unknown): boolean {
  const msg = (e as Error)?.message ?? String(e);
  return errCode(e) === RESOURCE_NOT_FOUND || /session.{0,40}(not found|does ?n[o']t exist|no longer exists|expired)|(no such|unknown|invalid) session|not find (the )?session/i.test(msg);
}

/** The thread's session, starting it if there is none. */
function opening(tid: string, aheadMs = 0): AcpSession {
  const cur = sessions.get(tid);
  if (cur && !cur.closed) {
    if (!aheadMs) taken(cur);
    return cur;
  }
  const s = new AcpSession(tid);
  if (aheadMs) s.ahead = { ms: aheadMs, said: [] };
  sessions.set(tid, s);
  s.starting = true;
  s.ready = start(s).then(
    () => {
      s.starting = false;
      if (s.closed) throw new Error('Stopped.');
      if (!s.running) armIdle(s); // warmed ahead of a message: close it if none comes
    },
    (e: unknown) => {
      s.starting = false;
      if (e instanceof Rekeyed && !s.closed) {
        closeSession(s);
        opening(tid); // the message waiting here moves over to it (send, whenReady)
        throw e;
      }
      // A crash already said so; Stop and a closed thread need nothing.
      if (s.ahead) bus.log('info', `ahead ${tid}: ${(e as Error)?.message || String(e)}`);
      else if (!s.closed && !s.interrupted) bus.item(tid, { kind: 'notice', id: store.id(), level: 'error', text: (e as Error)?.message || String(e), ...(e instanceof NotAllowed ? { projectRuns: true as const } : {}) });
      closeSession(s);
      throw e;
    },
  );
  s.ready.catch(() => undefined);
  return s;
}

/** Closed by the person or the app: a deleted thread, another agent, shutdown. */
export function close(tid: string): void {
  const s = sessions.get(tid);
  if (!s) return;
  s.byPerson = true;
  closeSession(s);
}

const canReopen = (s: AcpSession): boolean => !!s.caps.sessionCapabilities?.resume || !!s.caps.loadSession;

/**
 * Close a session together with the commands it has running. Asked for with session/close first (3 s at most), on which
 * Codex ends its commands on every system: on a Mac and Linux, killing the agent alone would leave them running.
 */
function quit(s: AcpSession): void {
  const tid = s.threadId;
  const { agent, sessionId } = s;
  if (!s.caps.sessionCapabilities?.close || !agent || !sessionId) return closeSession(s);
  let timer: ReturnType<typeof setTimeout> | undefined;
  const done = Promise.race([
    agent.request('session/close', { sessionId }).then(() => undefined, () => undefined),
    new Promise<void>((r) => (timer = setTimeout(r, 3000))),
  ]).then(() => {
    clearTimeout(timer);
    letGo(s);
    if (leaving.get(tid)?.child === s.child) leaving.delete(tid);
  });
  leaving.set(tid, { child: s.child, done });
  closeSession(s, true);
}

/** Commands an agent left running, stopped from the background panel. ACP can't stop one of them: the agent closes, and the next message resumes it. */
export function stopCommands(tid: string): boolean {
  const s = sessions.get(tid);
  if (!s || s.closed || s.running || s.waiting > 0) return false;
  if (!canReopen(s)) {
    bus.notice(tid, 'warn', 'This agent has no way to stop one command, and it would forget the conversation if it was closed. The command was left running.');
    return false;
  }
  quit(s);
  return true;
}

/** A turn that was told to stop: wait for it to end, and close the agent when it does not. True once it ended by itself. */
async function endOrClose(s: AcpSession): Promise<boolean> {
  const turn = s.turnStart;
  const until = Date.now() + STOP_MS;
  while (s.running && !s.closed && s.turnStart === turn && Date.now() < until) await new Promise((r) => setTimeout(r, 100));
  if (s.closed || s.turnStart !== turn) return false;
  if (!s.running) return true;
  bus.log('warn', `the agent did not stop when asked, closing it: ${s.threadId}`);
  closeSession(s);
  return false;
}

/** A command of the turn that was just stopped is still going, and the agent can be closed for it without losing the conversation. */
const leftRunning = (s: AcpSession): boolean => canReopen(s) && [...s.cmds.values()].some((c) => !c.ended && c.at >= s.turnStart);

function quitLeft(s: AcpSession): void {
  s.settling = false;
  bus.notice(s.threadId, 'info', 'A command was still running after the stop, so the agent was closed with everything it had running. Your conversation is kept.');
  quit(s);
}

/**
 * After Stop. Codex can end its turn and leave the command running (seen on 2026-12-22: a file written 45 s after the
 * stop). Only a command of that turn counts: a dev server from an earlier one is left alone.
 */
async function afterStop(s: AcpSession): Promise<void> {
  const turn = s.turnStart;
  // From the press on: a message waiting for the turn to end goes out the moment it does.
  s.settling = true;
  if ((await endOrClose(s)) && leftRunning(s)) {
    await new Promise((r) => setTimeout(r, 1500));
    if (s.settling && !s.closed && !s.running && s.waiting === 0 && s.turnStart === turn && leftRunning(s)) quitLeft(s);
  }
  s.settling = false;
}

/** The connection and the process. */
function letGo(s: AcpSession): void {
  try { s.conn?.close(); } catch { /* gone */ }
  try { if (s.child && s.child.exitCode == null) killTree(s.child); } catch { /* gone */ }
}

/** `later`: its process is let go by the caller. */
function closeSession(s: AcpSession, later = false): void {
  const tid = s.threadId;
  s.closed = true;
  s.stop(new Error('Stopped.'));
  if (s.idleTimer) clearTimeout(s.idleTimer);
  for (const resolve of s.pending.values()) resolve({ kind: 'approval', allow: false, message: 'Session ended.' });
  s.pending.clear();
  if (!later) letGo(s);
  if (sessions.get(tid) === s) {
    sessions.delete(tid);
    // The run is over: its Chrome token stops working (the next session gets a new one).
    browser.endRun(tid);
    pane.endRun(tid);
    vphone.endRun(tid);
    android.endRun(tid);
    desktop.endRun(tid);
    imagegen.endRun(tid);
    docker.endRun(tid);
    secretask.endRun(tid);
    databases.endRun(tid);
    hubproxy.endRun(tid);
    codesearch.endRun(tid);
    trim.endRun(tid);
    look.endRun(tid);
    findings.endRun(tid);
    kryptpay.endRun(tid);
    kipHost?.end(tid);
  }
  if (s.running) {
    s.running = false;
    bus.running(tid, false);
  }
  listCmds(s);
}

function killTree(child: ChildProcess): void {
  // Through cmd on Windows: kill the whole tree, or npx's node child lives on.
  if (process.platform === 'win32' && child.pid) spawn('taskkill', ['/pid', String(child.pid), '/t', '/f'], { windowsHide: true, stdio: 'ignore' });
  else child.kill();
}

/** The prompt: the text, then each file inline (images, when the agent takes them) or as a link to its path. */
function promptOf(s: AcpSession, text: string, files: Attachment[]): ContentBlock[] {
  const blocks: ContentBlock[] = [{ type: 'text', text: text || 'Look at the attached files.' }];
  for (const a of files) {
    const img = s.caps.promptCapabilities?.image ? attachments.inlineImage(a) : null;
    if (img) blocks.push({ type: 'image', data: img.data, mimeType: img.mime });
    else blocks.push({ type: 'resource_link', uri: pathToFileURL(a.path).href, name: a.name, mimeType: a.mime ?? null });
  }
  return blocks;
}

/**
 * Out of quota: the runner moves the thread to a backup (failover) and answers true, so no failed result is shown;
 * false leaves the failed result as it is. Set by runner.ts (it imports this module, not the other way round).
 * It may take a moment (the agent's own limits are read for the reset time); `stopped`: the person pressed Stop
 * meanwhile, so it does nothing.
 */
type QuotaHandler = (tid: string, error: string, stopped: () => boolean) => Promise<boolean> | boolean;
let quotaHandler: QuotaHandler | null = null;
/** May a turn the agent is retrying on a rate limit be cut and moved on? (runner.ts: free rotation has somewhere to go.) */
let retryHandler: ((tid: string, error: string, tired: boolean) => boolean) | null = null;
/** `tired`: it has tried a few times, so a backup or waiting is better than going on. */
export function onRetry(fn: (tid: string, error: string, tired: boolean) => boolean): void {
  retryHandler = fn;
}
export function onQuota(fn: QuotaHandler): void {
  quotaHandler = fn;
}

/** Let through once because the conversation is about such things itself: the same words again from that agent are canned. */
const doubted = new Set<string>();

/** A free model's whole turn was its service's "used up, top up" and no answer (shared/adreply.ts): that text. */
function cannedReply(tid: string): string | null {
  const meta = store.thread(tid);
  if (!meta || !freerotate.isFree(meta.provider ?? '', freerotate.liveModel(meta))) return null;
  const all = store.items(tid);
  const from = all.map((i) => i.kind).lastIndexOf('user');
  const turn = all.slice(from + 1);
  if (from < 0 || turn.some((i) => i.kind === 'tool')) return null;
  const said = turn.flatMap((i) => (i.kind === 'text' ? [i.text] : [])).join('\n').trim();
  if (!isNotice(said)) return null;
  const asked = all.slice(-40).flatMap((i) => (i.kind === 'user' ? [i.text] : i.kind === 'tool' ? [String(i.result ?? '')] : [])).join('\n');
  const key = `${meta.provider} ${noticeKey(said)}`;
  if (!knownNotice(said) && aboutPaying(asked) && !doubted.has(key)) {
    if (doubted.size > 200) doubted.clear();
    doubted.add(key);
    return null;
  }
  return said.replace(/\s+/g, ' ').slice(0, 300);
}

async function runTurn(s: AcpSession, prompt: ContentBlock[]): Promise<void> {
  const tid = s.threadId;
  setRunning(s, true);
  s.interrupted = false;
  s.steering = false;
  s.curText = s.curThought = null;
  s.planId = null;
  s.turnStart = Date.now();
  s.streamChars = 0;
  s.streamMs = 0;
  s.lastChunk = undefined;
  s.turnSpent = 0;
  s.limitCut = null;
  s.heard = 0;
  const quiet = watchQuiet(s);
  let failed = false;
  let refused = false;
  // Spend reported during the turn, and the turn's tokens when the agent gives them, counted once it ends.
  const spend = (tokens?: TurnTokens | null, rid?: string): number => {
    const spent = s.turnSpent;
    s.turnSpent = 0;
    if (spent > 0 || tokens) addSpend(tid, spent, tokens ?? undefined, rid);
    return spent;
  };
  try {
    // KRYPT_QUOTA_AGENT (development builds): this agent answers as if its plan ran out, without being asked anything.
    const fake = testEnv('KRYPT_QUOTA_AGENT');
    if (fake && fake === store.thread(tid)?.provider) throw new Error("You've hit your usage limit (KRYPT_QUOTA_AGENT test).");
    const say = () => {
      const p = nudged(s.child, store.provider(store.thread(tid)?.provider ?? ''), s.agent!.request('session/prompt', { sessionId: s.sessionId!, prompt }));
      // Closed by the app: nothing more to hear.
      return p.catch((e: unknown) => (s.closed ? Promise.reject(e) : heardOut(s.child, p)));
    };
    const r = await say().catch(async (e: unknown) => {
      // Signed out since the session opened: the same card as at a start, then the same message once more.
      const over = (): boolean => s.interrupted || s.byPerson || s.closed || !!s.limitCut;
      const now = store.thread(tid);
      const name = now?.agent?.agentName || store.provider(now?.provider ?? '')?.name || 'The agent';
      // The code is JSON-RPC's first free one, so an agent may use it for a used-up plan too: that is failover's.
      if (errCode(e) !== AUTH_REQUIRED || QUOTA_RE.test(agentError(e)) || over() || !(await signIn(s, name)) || over()) throw e;
      if (rekeyed(s)) {
        s.reopen = true;
        throw new Error(`${name} has to start again to use the new key. Send your message again and it will.`);
      }
      return say();
    });
    // Cut for free rotation: the turn ends as the limit it was.
    if (s.limitCut) throw new Error(s.limitCut);
    const canned = r.stopReason === 'end_turn' && !s.interrupted ? cannedReply(tid) : null;
    if (canned) throw new Error(`usage limit: ${canned}`);
    // The result line's id, kept on the turn's usage row: its receipt finds it by it.
    const rid = store.id();
    const spent = spend(turnTokens(r), rid);
    if (r.stopReason !== 'cancelled' && !s.interrupted) {
      // The agent's model declined on its provider's safety check: a card in the thread and a line in the activity log.
      if (r.stopReason === 'refusal') {
        const now = store.thread(tid);
        const seen = { by: (now?.provider && store.provider(now.provider)?.name) || 'The agent', model: now?.model, after: 'stopped' as const };
        safeguard.show(tid, store.id(), seen);
        safeguard.log(tid, seen);
      }
      const error = r.stopReason === 'end_turn' ? undefined : r.stopReason === 'refusal' ? 'The model declined this request.' : r.stopReason === 'max_tokens' ? 'Hit the output limit.' : 'Hit the turn limit.';
      // Speed: ACP reports no per-call token counts, so this is the streamed text at four characters a token.
      const tps = !error && s.streamMs >= 500 ? Math.round(s.streamChars / 4 / (s.streamMs / 1000)) : 0;
      bus.item(tid, { kind: 'result', id: rid, ok: !error, costUsd: spent, provider: store.thread(tid)?.provider, durationMs: Date.now() - s.turnStart, turns: 1, error, ...(tps ? { tps, tpsRough: true } : {}) });
    } else if (!s.interrupted && !s.byPerson && !s.closed) {
      // The agent ended it, not a Stop. Codex has no plain "no" to a file change: refusing one cancels its whole turn.
      // Whoever waits on this turn (an automation's run, a team lead) hears of it through this row.
      refused = true;
      bus.item(tid, { kind: 'result', id: rid, ok: false, costUsd: spent, provider: store.thread(tid)?.provider, durationMs: Date.now() - s.turnStart, turns: 1, error: 'The agent ended its turn early. Some agents do that when something they ask for is refused.' });
    }
  } catch (e) {
    const spent = spend();
    // Stop, or the person closed the thread: no failure. A crash or a refused prompt is one, for automations and team leads too.
    if (!s.interrupted && !s.byPerson) {
      const error = s.died ?? s.limitCut ?? secretguard.scrubText(agentError(e)).text;
      const stopped = (): boolean => s.interrupted || s.byPerson;
      // Out of quota with a backup to go to: failover's notice says what happened.
      const moved = !s.died && !!(await quotaHandler?.(tid, error, stopped));
      failed = !stopped();
      if (moved) {
        s.queue = [];
      } else if (failed) {
        if (!s.died) bus.notice(tid, 'error', error);
        bus.item(tid, { kind: 'result', id: store.id(), ok: false, costUsd: spent, provider: store.thread(tid)?.provider, durationMs: Date.now() - s.turnStart, turns: 1, error });
      }
    }
  } finally {
    clearInterval(quiet);
    const cut = s.interrupted || failed || refused;
    for (const it of store.items(tid)) if (it.kind === 'tool' && it.status === 'running' && it.id.startsWith('t:')) bus.item(tid, { ...it, status: cut ? 'error' : 'done', result: it.result ?? (s.interrupted ? 'Stopped.' : failed ? 'The turn failed.' : refused ? 'The turn ended before this finished.' : undefined) });
    setRunning(s, false);
    // A stopped turn has no result row, but it is over: a lead waiting on this teammate and an automation run are told, as for Claude Code.
    if (s.interrupted && !s.steering && !s.byPerson && !guard.atLimit(tid)) bus.ended(tid, 'stopped');
    const next = s.queue.shift();
    if (next && !s.closed) void runTurn(s, next);
  }
}

/** `carry`: asked once the session is open, for the conversation so far when it does not hold it (runner.ts). */
export async function send(tid: string, text: string, files: Attachment[] = [], carry?: () => string): Promise<void> {
  // A message right after Stop, before a command left running was dealt with: it goes to a fresh process.
  const was = sessions.get(tid);
  if (was?.settling && !was.running && was.waiting === 0 && leftRunning(was)) quitLeft(was);
  const s = opening(tid);
  if (s.starting) {
    // Starting an agent can take a while (npx downloads it the first time): the thread is busy meanwhile, and says why.
    // Codex's first start took 141 s on 2026-12-20 with nothing on screen but "working".
    const t0 = Date.now();
    if (!s.waiting++) bus.running(tid, true);
    const prov = store.provider(store.thread(tid)?.provider ?? '');
    let told = false;
    const tell = (first: boolean): void => {
      if (told || !s.starting || s.closed || !prov) return;
      told = true;
      bus.notice(tid, 'info', first ? `First start of ${prov.name}: it is being downloaded. Some agents are about 170 MB, which can take several minutes on slow internet; your message goes as soon as it is ready.` : `Still starting ${prov.name}…${startMs(launchOf(prov)) > STARTUP_MS ? ' It may be downloading an update.' : ''}`);
    };
    if (prov?.kind === 'acp' && !npxCached(launchOf(prov))) tell(true);
    const slow = setTimeout(() => tell(false), 8000);
    s.ready?.then(() => clearTimeout(slow), () => clearTimeout(slow));
    try {
      await s.ready;
    } catch (e) {
      if (e instanceof Rekeyed && !s.interrupted && !s.byPerson && sessions.has(tid)) return send(tid, text, files, carry);
      bus.running(tid, false);
      // The notice is up already. Stop and a closed thread end quietly; anything else is a failed turn.
      if (!s.interrupted && !s.byPerson) bus.item(tid, { kind: 'result', id: store.id(), ok: false, costUsd: 0, durationMs: Date.now() - t0, turns: 0, error: s.died ?? ((e as Error)?.message || String(e)) });
      return;
    } finally {
      s.waiting--;
    }
  } else await s.ready;
  if (s.closed) return;
  const prompt = promptOf(s, text, files);
  const before = carry?.();
  if (before) prompt.unshift({ type: 'text', text: before });
  if (s.preamble) {
    prompt.unshift({ type: 'text', text: s.preamble });
    s.preamble = null;
  }
  preambleDue.delete(tid);
  if (s.running) {
    s.queue.push(prompt);
    return;
  }
  void runTurn(s, prompt);
}

/** Start the agent if it isn't, and wait until it has a session (its models and options known). Never throws: send reports a failed start. */
export async function whenReady(tid: string): Promise<void> {
  const s = opening(tid);
  try {
    await s.ready;
  } catch (e) {
    if (e instanceof Rekeyed && sessions.has(tid)) return whenReady(tid);
  }
}

/** Start the agent ahead of the first message, to learn its models and modes. */
export function warm(tid: string): void {
  if (sessions.has(tid)) return;
  // Not ahead of the person's answer about what the project's own settings start: the first message asks (main.ts).
  const meta = store.thread(tid);
  if (meta && projecttrust.pending(meta).length) return;
  opening(tid); // a failed start posts its own notice
}

/** Start it while the person types, when its session is closed (runner.ahead decides whether). It waits `ms` for the message. */
export function ahead(tid: string, ms: number): void {
  const s = sessions.get(tid);
  if (!s) {
    const prov = store.provider(store.thread(tid)?.provider ?? '');
    // Nothing is downloaded for a message that may not come.
    if (prov?.kind === 'acp' && npxCached(launchOf(prov))) opening(tid, ms);
  } else if (s.ahead && !s.starting) armIdle(s);
}
/** Closed again unless a message has taken it over. */
export function dropAhead(tid: string): boolean {
  const s = sessions.get(tid);
  if (!s?.ahead || s.running || s.waiting > 0) return false;
  closeSession(s);
  return true;
}

export async function interrupt(tid: string, steer = false): Promise<void> {
  const s = sessions.get(tid);
  if (!s) return;
  if (s.starting) {
    // Still starting: there is no turn to cancel. Close it, so Stop works and the thread stops showing busy.
    s.interrupted = true;
    s.byPerson = true;
    s.queue = [];
    closeSession(s);
    bus.running(tid, false);
    bus.notice(tid, 'info', 'Stopped.');
    if (!steer) bus.ended(tid, 'stopped');
    return;
  }
  if (!s.running || !s.agent || !s.sessionId) return;
  s.interrupted = true;
  s.steering = steer;
  s.queue = [];
  for (const resolve of s.pending.values()) resolve({ kind: 'approval', allow: false, message: 'Interrupted by the user.' });
  try {
    await s.agent.notify('session/cancel', { sessionId: s.sessionId });
  } catch (e) {
    bus.log('warn', `cancel failed, closing: ${(e as Error).message}`);
    close(tid);
  }
  // A new message takes the turn's place at once: nothing was stopped as far as the person sees.
  if (!steer) bus.notice(tid, 'info', 'Stopped.');
  // Not awaited: whoever pressed Stop has their answer. A steer goes on with a new message, so its commands are left be.
  void (steer ? endOrClose(s) : afterStop(s));
}

export function decide(tid: string, itemId: string, d: Decision): boolean {
  const fn = sessions.get(tid)?.pending.get(itemId);
  fn?.(d);
  return !!fn;
}

/** The mode a thread really works in, for whoever may be no freer than it. */
export function modeNow(meta: ThreadMeta): PermissionMode {
  const st = meta.agent;
  const cur = st?.modes.find((m) => m.id === savedMode(st));
  // Only ever stricter: the thread does not say who picked a freer one.
  return cur ? RANK[Math.min(Math.max(0, RANK.indexOf(meta.mode)), modeRank(cur))] : meta.mode;
}

// With a session open, the change is kept only once the agent took it: a refused one must not leave a stricter mode
// (what freerThan reads) or another model on record than the agent runs. With none open, the pick is kept for start().
export async function setMode(tid: string, modeId: string): Promise<void> {
  const s = sessions.get(tid);
  if (s?.agent && s.sessionId && !s.closed) await s.agent.request('session/set_mode', { sessionId: s.sessionId, modeId });
  updateAgent(tid, { mode: modeId });
}

export async function setOption(tid: string, configId: string, value: string): Promise<void> {
  const s = sessions.get(tid);
  if (s?.agent && s.sessionId && !s.closed) {
    const r = await s.agent.request('session/set_config_option', { sessionId: s.sessionId, configId, value });
    updateAgent(tid, { options: flatOptions(r.configOptions) });
    return;
  }
  const meta = store.thread(tid);
  if (meta?.agent) updateAgent(tid, { options: meta.agent.options.map((o) => (o.id === configId ? { ...o, value } : o)) });
}

const modelOption = (a: AgentState | undefined): AgentState['options'][number] | undefined => a?.options.find((o) => o.category === 'model') ?? a?.options.find((o) => o.id === 'model');

/** Switch an open session to another of the agent's own models, without reopening it. False when it has no such model (or no session). */
export function setModel(tid: string, model: string): boolean {
  const s = sessions.get(tid);
  const o = modelOption(store.thread(tid)?.agent);
  if (!s?.agent || !s.sessionId || s.closed || !o || !o.choices.some((c) => c.value === model)) return false;
  if (o.value !== model) void setOption(tid, o.id, model).catch((e) => bus.notice(tid, 'error', `Could not change the model: ${(e as Error).message}`));
  return true;
}

/** Test saw an agent's options: main keeps its model list for the menu. */
let listed: ((pid: string, a: AgentState) => void) | undefined;
export function onListed(fn: typeof listed): void {
  listed = fn;
}

export function shutdown(): void {
  for (const tid of [...sessions.keys()]) close(tid);
  for (const l of leaving.values()) if (l.child && l.child.exitCode == null) killTree(l.child);
}

/** Settings' "Test": start the agent, initialize, report who answered and how it signs in. */
export async function test(pid: string): Promise<{ ok: boolean; message: string }> {
  const prov = store.provider(pid);
  if (!prov?.command) return { ok: false, message: 'No command set.' };
  const acp = await loadAcp();
  const argv = launchOf(prov);
  const win = process.platform === 'win32';
  const child = spawn(win ? argv.map(quoteWin).join(' ') : argv[0], win ? [] : argv.slice(1), { env: envOf(prov), shell: win, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] });
  const errLines: string[] = [];
  child.stderr?.setEncoding('utf8');
  child.stderr?.on('data', (c: string) => errLines.push(...c.split(/\r?\n/).filter(Boolean)));
  const conn = acp.client({ name: 'krypt-agent' }).connect(acp.ndJsonStream(Writable.toWeb(child.stdin!) as WritableStream<Uint8Array>, Readable.toWeb(child.stdout!) as unknown as ReadableStream<Uint8Array>));
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const r = await Promise.race([
      heardOut(child, conn.agent.request('initialize', { protocolVersion: acp.PROTOCOL_VERSION, clientCapabilities: { fs: { readTextFile: false, writeTextFile: false }, terminal: false }, clientInfo: { name: 'krypt-agent', version: app.getVersion() } })),
      new Promise<never>((_, rej) => child.once('error', (e) => rej(new Error(notStarted(prov, e))))),
      new Promise<never>((_, rej) => child.once('exit', (code) => rej(new Error(`Exited with code ${code}. ${errLines.slice(-3).join(' ')}`)))),
      new Promise<never>((_, rej) => (timer = setTimeout(() => rej(noAnswer(prov.name, startMs(argv))), startMs(argv)))),
    ]).finally(() => clearTimeout(timer));
    const who = [r.agentInfo?.title || r.agentInfo?.name, r.agentInfo?.version].filter(Boolean).join(' ');
    const auth = (r.authMethods ?? []).map((m) => m.name).join(', ');
    // Its models, for the model menu: an empty session in an empty folder says what it has, and is deleted again
    // when the agent can delete one. An agent that wants a sign-in first lists nothing here; a thread signs in.
    let models = '';
    try {
      const cwd = path.join(app.getPath('userData'), 'agent-check');
      fs.mkdirSync(cwd, { recursive: true });
      const sn = await Promise.race([conn.agent.request('session/new', { cwd, mcpServers: [] }), new Promise<never>((_, rej) => setTimeout(() => rej(new Error('slow')), 60_000))]);
      const options = flatOptions(sn.configOptions);
      const n = modelOption({ modes: [], options })?.choices.length ?? 0;
      if (n) {
        listed?.(pid, { modes: [], options });
        models = ` It lists ${n} model${n === 1 ? '' : 's'}: pick one in the model menu.`;
      }
      if (r.agentCapabilities?.sessionCapabilities?.delete) await Promise.race([conn.agent.request('session/delete', { sessionId: sn.sessionId }), new Promise((res) => setTimeout(res, 5000))]).catch(() => undefined);
    } catch {
      /* no list: the first thread on it brings one */
    }
    return { ok: true, message: `${who || 'Agent'} answered.${auth ? ` Sign-in: ${auth}.` : ''}${models}` };
  } catch (e) {
    // A program the app can fetch itself, and no copy of it here: say where the button is, not only that nothing answered.
    return { ok: false, message: `${(e as Error).message}.${missingHint(prov, 'above').replace(/^\n/, ' ')}`.replace(/\.\./, '.') };
  } finally {
    try { conn.close(); } catch { /* gone */ }
    killTree(child);
  }
}

/**
 * One answer from an agent, for a person who has nothing else that can write (only Codex, OpenCode, Antigravity…): a
 * session of its own in an empty folder, in the agent's strictest mode, with none of the person's connectors and every
 * permission refused, deleted again when the agent can delete one. It costs the agent's whole system prompt, so it is
 * only for what the person asked for (a commit message, pull request text), never for thread names or suggestions.
 */
export async function once(prov: ProviderConfig, model: string | undefined, system: string, prompt: string, tid?: string): Promise<string> {
  if (!prov.command) throw new Error(`${prov.name} has no command set.`);
  const acp = await loadAcp();
  const argv = launchOf(prov);
  const win = process.platform === 'win32';
  const cwd = path.join(app.getPath('userData'), 'agent-check');
  fs.mkdirSync(cwd, { recursive: true });
  const base = envOf(prov);
  const child = spawn(win ? argv.map(quoteWin).join(' ') : argv[0], win ? [] : argv.slice(1), { cwd, env: { ...base, ...agentlean.asks(prov, base) }, shell: win, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] });
  const errLines: string[] = [];
  child.stderr?.setEncoding('utf8');
  child.stderr?.on('data', (c: string) => errLines.push(...c.split(/\r?\n/).filter(Boolean)));
  let out = '';
  let cost = 0;
  const conn = acp
    .client({ name: 'krypt-agent' })
    .onRequest('session/request_permission', async ({ params }) => {
      const no = params.options.find((o) => o.kind === 'reject_once') ?? params.options.find((o) => o.kind.startsWith('reject'));
      return no ? { outcome: { outcome: 'selected' as const, optionId: no.optionId } } : { outcome: { outcome: 'cancelled' as const } };
    })
    .onNotification('session/update', ({ params }) => {
      const u = params.update;
      if (u.sessionUpdate === 'agent_message_chunk' && u.content.type === 'text') out += u.content.text;
      // What it says before a tool call is not the answer.
      else if (u.sessionUpdate === 'tool_call') out = '';
      else if (u.sessionUpdate === 'usage_update' && u.cost?.currency === 'USD') cost = Math.max(cost, u.cost.amount);
    })
    .connect(acp.ndJsonStream(Writable.toWeb(child.stdin!) as WritableStream<Uint8Array>, Readable.toWeb(child.stdout!) as unknown as ReadableStream<Uint8Array>));
  let timer: ReturnType<typeof setTimeout> | undefined;
  let giveUp: (e: Error) => void = () => {};
  const limit = (ms: number): void => {
    clearTimeout(timer);
    timer = setTimeout(() => giveUp(noAnswer(prov.name, ms)), ms);
  };
  const fail = Promise.race([
    new Promise<never>((_, rej) => child.once('error', (e) => rej(spawnFailed(prov, e)))),
    new Promise<never>((_, rej) => child.once('exit', (code) => rej(new Error(`${prov.name} exited (code ${code}). ${errLines.slice(-3).join(' ')}${missingHint(prov, 'in Settings, Agent programs', errLines.join('\n'))}`)))),
    new Promise<never>((_, rej) => (giveUp = rej)),
  ]);
  fail.catch(() => undefined);
  // Its start may be a download; everything after it gets two minutes.
  limit(startMs(argv));
  const step = <T>(p: Promise<T>): Promise<T> => Promise.race([heardOut(child, p), fail]);
  try {
    const init = await step(
      conn.agent.request('initialize', { protocolVersion: acp.PROTOCOL_VERSION, clientCapabilities: { fs: { readTextFile: false, writeTextFile: false }, terminal: false }, clientInfo: { name: 'krypt-agent', title: 'Kip Agent', version: app.getVersion() } }),
    );
    limit(STARTUP_MS);
    const sn = await step(conn.agent.request('session/new', { cwd, mcpServers: [] })).catch((e) => {
      throw errCode(e) === AUTH_REQUIRED ? new Error(`${prov.name} needs you to sign in. Start a thread on it once.`) : e;
    });
    const sessionId = sn.sessionId;
    const strict = [...(sn.modes?.availableModes ?? [])].sort((a, b) => modeRank({ id: a.id, name: a.name, description: a.description ?? undefined }) - modeRank({ id: b.id, name: b.name, description: b.description ?? undefined }))[0];
    // Also when it says it is in it already, as in start().
    if (strict) await step(conn.agent.request('session/set_mode', { sessionId, modeId: strict.id })).catch(() => undefined);
    const mo = modelOption({ modes: [], options: flatOptions(sn.configOptions) });
    const pick = model || agentmodels.startOn(prov, mo?.value, mo?.choices.map((c) => c.value) ?? []);
    if (pick && mo && mo.value !== pick && mo.choices.some((c) => c.value === pick)) await step(conn.agent.request('session/set_config_option', { sessionId, configId: mo.id, value: pick })).catch(() => undefined);
    const r = await step(nudged(child, prov, conn.agent.request('session/prompt', { sessionId, prompt: [{ type: 'text', text: `${system}\n\nEverything you need is below. Answer at once: use no tools, run no commands, read no files.\n\n${prompt}` }] })));
    const t = turnTokens(r);
    const meta = tid ? store.thread(tid) : undefined;
    if (meta && (t || cost)) usage.record({ tid: meta.id, project: meta.projectId, provider: prov.id, model: pick || mo?.value || prov.name, input: 0, output: 0, cacheRead: 0, cacheWrite: 0, ...t, cost, aside: true });
    if (init.agentCapabilities?.sessionCapabilities?.delete) await Promise.race([conn.agent.request('session/delete', { sessionId }), new Promise((res) => setTimeout(res, 3000))]).catch(() => undefined);
    const text = out.trim().replace(/^```\w*\n?|\n?```$/g, '').trim();
    if (!text) throw new Error(`${prov.name} sent no answer.`);
    return text;
  } finally {
    clearTimeout(timer);
    try { conn.close(); } catch { /* gone */ }
    killTree(child);
  }
}
