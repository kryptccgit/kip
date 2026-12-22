import type { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { modeRank } from '../shared/agentmodes';
import { KIP } from '../shared/types';
import * as activity from './activity';
import * as automations from './automations';
import * as guard from './guard';
import { HUBS } from './hubs';
import type { Hub } from './krypthub';
import * as mcphost from './mcphost';
import * as overview from './overview';
import * as store from './store';

// Krypt Marketo and Krypt Editor for agents over ACP (Codex, Gemini CLI, OpenCode...). Such an agent runs its servers
// itself, so no hook of ours would stand in front of a call: it gets the app instead, over http like the app's own tools,
// and the app runs the Krypt program's server and passes each call on once it may go. The rules are the ones runner.ts
// applies on Claude Code: an automation's grants, the person's rules, the plugin's level, `always` tools, fenced answers.

interface Deps {
  /** The approval card in an agent's thread (acp.confirm). */
  confirm(tid: string, toolName: string, input: Record<string, unknown>, reason: string, signal?: AbortSignal): Promise<boolean>;
}
let deps: Deps | null = null;

/** Tool names each app listed, for the agent's own permission request (`asks`). */
const listed = new Map<string, string[]>();
const full = (h: Hub, tool: string): string => `mcp__${h.SERVER}__${tool}`;

/** The thread's agent works on its own now (its freer modes). Unknown counts as no. */
function onItsOwn(tid: string): boolean {
  const st = store.thread(tid)?.agent;
  const cur = st?.modes?.find((m) => m.id === st.mode);
  return !!cur && modeRank(cur) >= 3;
}

type Verdict = { deny: string; why?: string } | { ask: string } | null;
function verdict(h: Hub, tid: string, name: string, args: Record<string, unknown>): Verdict {
  const t = store.thread(tid);
  const line = overview.toolLine({ kind: 'tool', id: '', name, input: args, status: 'running' });
  const held = automations.gate(tid, name, args, line);
  if (held) return { deny: held.deny, why: held.why === 'grants' ? 'not granted to this automation' : undefined };
  const g = h.gate(name, args, true);
  if (g && 'deny' in g) return { deny: g.deny, why: `${h.def.product} is set to look only` };
  const r = guard.rule(name, args, t?.projectId);
  if (r?.action === 'deny') return { deny: `The user's rule "${r.name}" does not allow this. Don't try to get around it: tell the user what you wanted to do and why.`, why: `rule: ${r.name}` };
  const change = h.isChange(name);
  if (change && (t?.side || t?.reviewOf)) return { deny: `This is a ${t.side ? 'side chat' : 'review'}, which only reads: change nothing.`, why: 'it only reads' };
  if (g) return g;
  if (r?.action === 'ask') return { ask: `Always asked first: ${r.name}` };
  if (r?.action === 'allow' || !change || onItsOwn(tid)) return null;
  return { ask: `${h.def.product}: ${h.def.touches}` };
}

/** Tools of these apps the app itself will ask about in this thread: the agent's own question first would be a second one. */
export function asks(tid: string): string[] {
  return HUBS.filter((h) => h.mounted()).flatMap((h) => (listed.get(h.SERVER) ?? []).map((t) => full(h, t)).filter((n) => { const v = verdict(h, tid, n, {}); return !!v && 'ask' in v; }));
}

const fail = (text: string): { content: Array<{ type: 'text'; text: string }>; isError: true } => ({ content: [{ type: 'text', text }], isError: true });
/** Exports and renders take minutes. */
const CALL_MS = 30 * 60_000;

function hostFor(h: Hub) {
  /** One running server for each thread, started at its first request. */
  const clients = new Map<string, Promise<Client>>();
  const drop = (tid: string): void => {
    const c = clients.get(tid);
    clients.delete(tid);
    void c?.then((x) => x.close()).catch(() => undefined);
  };
  const client = (tid: string): Promise<Client> => {
    const had = clients.get(tid);
    if (had) return had;
    const made = (async () => {
      const e = h.forClaude();
      if (!e) throw new Error(`${h.def.product} is off or not installed.`);
      const [C, T] = await Promise.all([import('@modelcontextprotocol/sdk/client/index.js'), import('@modelcontextprotocol/sdk/client/stdio.js')]);
      const c = new C.Client({ name: 'krypt-agent', version: '1.0.0' });
      await c.connect(new T.StdioClientTransport({ command: e.command, args: e.args, env: { ...T.getDefaultEnvironment(), ...e.env }, stderr: 'ignore' }));
      c.onclose = () => clients.get(tid) === made && clients.delete(tid);
      return c;
    })();
    clients.set(tid, made);
    made.catch(() => clients.get(tid) === made && clients.delete(tid));
    return made;
  };
  const host = mcphost.threadHost({
    name: h.SERVER,
    instructions: '',
    on: h.mounted,
    define: () => undefined,
    make: async (M, tid, gone) => {
      const [c, S] = await Promise.all([client(tid), import('@modelcontextprotocol/sdk/types.js')]);
      const s = new M.McpServer({ name: h.SERVER, version: '1.0.0' }, { instructions: c.getInstructions(), capabilities: { tools: {} } });
      s.server.setRequestHandler(S.ListToolsRequestSchema, async () => {
        const tools: Awaited<ReturnType<Client['listTools']>>['tools'] = [];
        for (let cursor: string | undefined, n = 0; n < 20; n++) {
          const r = await c.listTools(cursor ? { cursor } : undefined);
          tools.push(...r.tools);
          cursor = r.nextCursor;
          if (!cursor) break;
        }
        listed.set(h.SERVER, tools.map((t) => t.name));
        return { tools };
      });
      s.server.setRequestHandler(S.CallToolRequestSchema, async (req) => {
        const name = full(h, req.params.name);
        const args = req.params.arguments ?? {};
        const v = verdict(h, tid, name, args);
        if (v && 'deny' in v) {
          if (v.why) activity.blocked(tid, name, overview.toolLine({ kind: 'tool', id: '', name, input: args, status: 'running' }), v.why);
          return fail(v.deny);
        }
        if (v && !(await deps?.confirm(tid, name, args, v.ask, gone))) return fail(gone.aborted ? 'Not done: the user had not answered yet.' : 'The user said no.');
        // Switched off while the card waited.
        if (!h.mounted()) return fail(`The person switched ${h.def.product} off, so nothing was done.`);
        try {
          const out = await c.callTool({ name: req.params.name, arguments: args }, undefined, { signal: gone, timeout: CALL_MS, maxTotalTimeout: CALL_MS });
          const safe = (h.wrap(name, out, true) ?? out) as typeof out;
          return (mcphost.answered(tid, name, safe) ?? safe) as typeof out;
        } catch (e) {
          const said = fail((e as Error).message);
          return (h.wrap(name, said, true) ?? said) as typeof said;
        }
      });
      return s;
    },
  });
  return {
    warm: host.warm,
    forAcp: (tid: string) => host.forAcp(tid, h.SERVER),
    endRun: (tid: string) => {
      host.endRun(tid);
      drop(tid);
    },
    stop: () => {
      host.stop();
      for (const tid of [...clients.keys()]) drop(tid);
    },
  };
}
const hosts = HUBS.map((h) => ({ h, host: hostFor(h) }));

export function init(d: Deps): void {
  deps = d;
}
export const warm = (): void => hosts.forEach((x) => x.host.warm());
export const endRun = (tid: string): void => hosts.forEach((x) => x.host.endRun(tid));
export const stop = (): void => hosts.forEach((x) => x.host.stop());
/** The servers for an agent's session, with the product each belongs to. */
export function forAcp(tid: string): Array<{ product: string; server: mcphost.AcpServer }> {
  const t = store.thread(tid);
  if (!t || t.projectId === KIP) return [];
  return hosts.flatMap(({ h, host }) => {
    const server = host.forAcp(tid);
    return server ? [{ product: h.def.product, server }] : [];
  });
}
