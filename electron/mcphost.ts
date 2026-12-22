import http from 'node:http';
import { randomBytes } from 'node:crypto';

// Serving in-app tools to ACP agents over http: one stateless MCP server per
// request, built for the thread the request's token belongs to. Refuses
// anything a web page could send (an Origin header, a wrong Host, no token).

type Mcp = typeof import('@modelcontextprotocol/sdk/server/mcp.js');
type Server = InstanceType<Mcp['McpServer']>;

export async function serve(req: http.IncomingMessage, res: http.ServerResponse, host: string, threadOf: (auth: string | undefined) => string | undefined, make: (M: Mcp, tid: string, gone: AbortSignal) => Server | Promise<Server>): Promise<void> {
  const deny = (code: number, msg: string): void => {
    res.writeHead(code, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ jsonrpc: '2.0', error: { code: -32000, message: msg }, id: null }));
  };
  const tid = threadOf(req.headers.authorization);
  if (req.headers.origin || req.headers.host !== host || !tid) return deny(403, 'Not allowed.');
  if (req.method !== 'POST') return deny(405, 'Only POST.');
  let body = '';
  req.setEncoding('utf8');
  for await (const c of req) {
    body += c;
    if (body.length > 1_000_000) return deny(413, 'Too big.');
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(body);
  } catch {
    return deny(400, 'Bad JSON.');
  }
  const [M, T] = await Promise.all([import('@modelcontextprotocol/sdk/server/mcp.js'), import('@modelcontextprotocol/sdk/server/streamableHttp.js')]);
  // The agent hung up before the answer (its own time limit, Stop): whoever is waiting on the person stops waiting.
  const gone = new AbortController();
  const server = await make(M, tid, gone.signal);
  const transport = new T.StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
  res.on('close', () => {
    if (!res.writableFinished) gone.abort();
    void transport.close();
    void server.close();
  });
  await server.connect(transport);
  await transport.handleRequest(req, res, parsed);
}

type Reg = (name: string, cfg: any, cb: (a: any, gone: AbortSignal) => Promise<any>) => void; // eslint-disable-line @typescript-eslint/no-explicit-any

/** What an in-app tool's answer becomes before an ACP agent reads it (Trim sets this; undefined leaves it as it is). Set once at start, so this file imports nothing of Trim's. */
let answerHook: ((tid: string, name: string, out: unknown) => unknown) | null = null;
export function onAnswer(fn: (tid: string, name: string, out: unknown) => unknown): void {
  answerHook = fn;
}
/** The same hook for a server that answers by itself (`make`). */
export const answered = (tid: string, name: string, out: unknown): unknown => answerHook?.(tid, name, out);
export type AcpServer = { type: 'http'; name: string; url: string; headers: Array<{ name: string; value: string }> };

/**
 * One set of in-app tools on 127.0.0.1 for ACP agents, with a token per thread. `on` is asked on every request, so a
 * setting turned off makes an old token open nothing. An ACP agent gets its servers when its session opens.
 */
export function threadHost(o: { name: string; instructions: string; on: () => boolean; define: (tid: string, register: Reg) => void; /** A server made whole, in place of `define` (hubproxy.ts). */ make?: (M: Mcp, tid: string, gone: AbortSignal) => Promise<Server> }): {
  warm(): void;
  forAcp(tid: string, as: string): AcpServer | null;
  endRun(tid: string): void;
  stop(): void;
} {
  let server: http.Server | null = null;
  let port = 0;
  /** The name agents know these tools by (mcp__<as>__<tool>), for the answer hook. */
  let served = o.name;
  const tokens = new Map<string, string>();
  const tokenOf = (tid: string): string => {
    for (const [t, id] of tokens) if (id === tid) return t;
    const t = randomBytes(24).toString('hex');
    tokens.set(t, tid);
    return t;
  };
  const listen = (): void => {
    if (server) return;
    server = http.createServer((req, res) => {
      if ((req.url ?? '').split('?')[0] !== '/mcp') return void res.writeHead(404).end();
      serve(req, res, `127.0.0.1:${port}`, (auth) => (o.on() && auth?.startsWith('Bearer ') ? tokens.get(auth.slice(7)) : undefined), (M, tid, gone) => {
        if (o.make) return o.make(M, tid, gone);
        const s = new M.McpServer({ name: o.name, version: '1.0.0' }, { instructions: o.instructions });
        o.define(tid, (name, cfg, cb) =>
          void s.registerTool(name, cfg, async (a: unknown) => {
            const out = await cb(a, gone);
            const short = answerHook?.(tid, `mcp__${served}__${name}`, out);
            return short === undefined ? out : short;
          }),
        );
        return s;
      }).catch(() => {
        if (!res.headersSent) res.writeHead(500).end();
      });
    });
    // A tool call can take minutes (an install, a device starting).
    server.requestTimeout = 0;
    // A listen that failed is tried again when the next session asks.
    server.on('error', () => {
      server = null;
      port = 0;
    });
    server.listen(0, '127.0.0.1', () => {
      const a = server?.address();
      port = a && typeof a === 'object' ? a.port : 0;
    });
  };
  return {
    /** Listen now, so the first session opened after the setting came on finds the port ready. */
    warm: () => {
      if (o.on()) listen();
    },
    forAcp: (tid, as) => {
      if (!o.on()) return null;
      served = as;
      listen();
      if (!port) return null;
      return { type: 'http', name: as, url: `http://127.0.0.1:${port}/mcp`, headers: [{ name: 'Authorization', value: `Bearer ${tokenOf(tid)}` }] };
    },
    /** A session ended or its thread is gone: its token stops working (the next session gets a new one). */
    endRun: (tid) => {
      for (const [t, id] of tokens) if (id === tid) tokens.delete(t);
    },
    stop: () => {
      server?.close();
      server = null;
      port = 0;
      tokens.clear();
    },
  };
}
