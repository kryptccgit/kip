// Ask for a secret (settings.envAsk; Settings, Env variables). An agent that needs a key or a password it does not
// have calls request_secret with a variable's name and why. A card in the thread asks the person; they type the value
// into the card, in the app's own window, and it is saved as an env variable (envvars.ts, encrypted). The agent is told
// only that it was saved, or that the person said no. The app puts the value in front of no model: not in the tool's
// answer, not in the transcript, not in a message. The agent uses it by name in a command, from the thread's next
// message on (a running program's environment can't be changed). Like any env variable, a command can still print
// it: Hide secrets blanks that in Claude Code threads, and the card says so in plain words.
//
// The agent picks the name and nothing else. No name is refused: a name that changes how the app or every program runs (warnName: the app's own keys and servers,
// proxies, PATH and the like) carries that warning on the card, and the person decides. The value comes only from the
// window, through its own channel (secret:answer), never from Kip, an agent, an automation, the phone or the CLI.
// Notes: .claude/rules/envvars.md.
import { z } from 'zod';
import { validName, warnName } from '../shared/envfile';
import { KIP, type Item } from '../shared/types';
import * as bus from './bus';
import * as envvars from './envvars';
import * as mcphost from './mcphost';
import * as store from './store';

export const SERVER = 'secrets';
/** It asks the person itself, with its own card: no approval card ahead of it. */
export const ALLOWED = [`mcp__${SERVER}__request_secret`];
export const mounted = (): boolean => !!store.settings().envAsk;

const INSTRUCTIONS =
  "When a task needs a key, token or password you do not have (an API key for a service, a database password), call request_secret with the environment variable's name and a short reason. The person types the value into a card in the app; you never see it. It is saved as an environment variable for the commands this app runs, from this thread's next message on. Never ask the person to paste a secret into the chat, and never print a secret's value.";

/** Set at start: why this thread cannot ask (nobody is at it), or null. */
let refuse: (tid: string) => string | null = () => null;
export function init(d: { refuse(tid: string): string | null }): void {
  refuse = d.refuse;
}

type Outcome = 'saved' | 'declined' | 'cancelled' | 'timeout';
interface Ask {
  tid: string;
  name: string;
  resolve(o: Outcome): void;
}
const asks = new Map<string, Ask>();
const WAIT_MS = 30 * 60_000;
const MAX_WAITING = 3;

type Result = { content: Array<{ type: 'text'; text: string }>; isError?: boolean };
const text = (t: string): Result => ({ content: [{ type: 'text', text: t }] });
const fail = (t: string): Result => ({ content: [{ type: 'text', text: t }], isError: true });
/** The agent's reason, as one plain line for the card. */
const plain = (v: unknown): string =>
  String(v ?? '')
    .replace(/[\p{Cc}\p{Zl}\p{Zp}]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 300);
const how = (name: string): string => `Use it by name in a command: $${name} in bash, $env:${name} in PowerShell, %${name}% in cmd. Never print its value.`;

function settle(itemId: string, status: Extract<Item, { kind: 'secret' }>['status']): void {
  const a = asks.get(itemId);
  if (!a) return;
  const it = store.findItem(a.tid, itemId);
  if (it?.kind === 'secret') bus.item(a.tid, { ...it, status });
}

type Reg = (name: string, cfg: { description: string; inputSchema?: z.ZodRawShape; annotations?: { readOnlyHint?: boolean } }, cb: (a: any) => Promise<Result>) => void; // eslint-disable-line @typescript-eslint/no-explicit-any

function defineTools(tid: string, register: Reg): void {
  register(
    'request_secret',
    {
      description:
        "Ask the person for a secret you need and do not have (an API key, a token, a password). They type it into a card in the app; you are told only whether it was saved. It becomes an environment variable for this app's commands from this thread's next message on. Call it once per name, and only when a task really needs the value.",
      inputSchema: {
        name: z.string().min(1).max(80).describe('The environment variable to save it as, the name the program reads: STRIPE_API_KEY, DATABASE_URL'),
        why: z.string().min(1).max(300).describe('One sentence the person reads on the card: what needs it'),
      },
    },
    async (a: { name: string; why: string }) => {
      if (!mounted()) return fail('Asking for a secret is off.');
      const no = refuse(tid);
      if (no) return fail(no);
      const name = String(a.name ?? '').trim();
      if (!validName(name)) return fail('A name is letters, digits and underscores, and does not start with a digit.');
      if (envvars.has(name)) return text(`${name} is already saved. ${how(name)}`);
      if ([...asks.values()].filter((x) => x.tid === tid).length >= MAX_WAITING) return fail('Three requests are waiting for the person already. Wait for those.');
      const id = `sec:${store.id()}`;
      const outcome = await new Promise<Outcome>((resolve) => {
        const timer = setTimeout(() => resolve('timeout'), WAIT_MS);
        timer.unref?.();
        asks.set(id, { tid, name, resolve: (o) => (clearTimeout(timer), resolve(o)) });
        const warn = warnName(name);
        bus.item(tid, { kind: 'secret', id, name, why: plain(a.why), ...(warn ? { warn } : {}), status: 'pending' });
      });
      if (outcome === 'timeout') settle(id, 'cancelled');
      asks.delete(id);
      if (outcome === 'saved') return text(`Saved as ${name}. The value was not shown to you. Commands have it from this thread's next message on: nothing you run in this turn has it yet. Finish what does not need it, then tell the person to send a message to carry on. ${how(name)}`);
      if (outcome === 'declined') return text(`The person chose not to give ${name}. Do not ask for it again in this turn: say what you could not do without it.`);
      if (outcome === 'timeout') return fail('Nobody answered in 30 minutes. Say what you need and stop there.');
      return fail('The thread was stopped.');
    },
  );
}

/**
 * The person's answer, from the window: a value to save, or null for no. Resolves to why it could not be saved (the
 * card stays open), or null when the answer was taken.
 */
export function answer(itemId: string, value: string | null): { error: string | null; tid?: string; name?: string; saved?: boolean } {
  const a = asks.get(itemId);
  if (!a) return { error: 'This request is over. The agent can ask again.' };
  if (value === null) {
    settle(itemId, 'declined');
    a.resolve('declined');
    return { error: null, tid: a.tid, name: a.name, saved: false };
  }
  const why = envvars.put(a.name, value);
  if (why) return { error: why };
  settle(itemId, 'saved');
  a.resolve('saved');
  return { error: null, tid: a.tid, name: a.name, saved: true };
}

/** The thread stopped or went away: its cards close, and the waiting calls end. */
export function cancel(tid: string): void {
  for (const [id, a] of asks) {
    if (a.tid !== tid) continue;
    settle(id, 'cancelled');
    a.resolve('cancelled');
  }
}

type Sdk = typeof import('@anthropic-ai/claude-agent-sdk');
/** In process, for Claude Code threads. */
export function sdkServer(sdk: Sdk, tid: string) {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const tools: any[] = [];
  defineTools(tid, (name, cfg, cb) => void tools.push(sdk.tool(name, cfg.description, cfg.inputSchema ?? {}, cb)));
  return sdk.createSdkMcpServer({ name: SERVER, version: '1.0.0', instructions: INSTRUCTIONS, alwaysLoad: true, tools });
}

// Over http, for ACP agents.
const host = mcphost.threadHost({ name: 'krypt-secrets', instructions: INSTRUCTIONS, on: mounted, define: defineTools });
export const warm = host.warm;
export const endRun = host.endRun;
export const stop = host.stop;
/** Never for Kip. */
export function forAcp(tid: string): mcphost.AcpServer | null {
  const t = store.thread(tid);
  if (!t || t.projectId === KIP) return null;
  return host.forAcp(tid, SERVER);
}
