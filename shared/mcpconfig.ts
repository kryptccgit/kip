// The connector (MCP server) lists other AI apps keep in their own settings, read into one shape. Pure: the files are
// opened in electron/mcpfiles.ts. Every app writes nearly the same thing under another name.

export interface Found {
  name: string;
  type: 'stdio' | 'http' | 'sse';
  command?: string;
  args?: string[];
  env?: Record<string, string>;
  url?: string;
  headers?: Record<string, string>;
  /** Switched off in that app. */
  off?: boolean;
}
type Any = Record<string, unknown>;
const obj = (v: unknown): Any => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Any) : {});
const strs = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x) => typeof x === 'string' || typeof x === 'number').map(String) : []);
const map = (v: unknown): Record<string, string> => Object.fromEntries(Object.entries(obj(v)).filter(([, x]) => ['string', 'number', 'boolean'].includes(typeof x)).map(([k, x]) => [k, String(x)]));

function one(name: string, raw: unknown, sse: boolean): Found | null {
  const s = obj(raw);
  // OpenCode puts the program and its arguments in one list.
  const line = strs(s.command);
  const command = typeof s.command === 'string' ? s.command : line[0];
  const http = typeof s.httpUrl === 'string' ? s.httpUrl : typeof s.serverUrl === 'string' ? s.serverUrl : undefined;
  const url = http ?? (typeof s.url === 'string' ? s.url : undefined);
  const off = s.enabled === false || s.disabled === true;
  if (url) {
    const headers = { ...map(s.headers), ...map(s.http_headers) };
    // Codex names the variable a token is in.
    if (typeof s.bearer_token_env_var === 'string') headers.Authorization = `Bearer \${env:${s.bearer_token_env_var}}`;
    for (const [h, v] of Object.entries(map(s.env_http_headers))) headers[h] = `\${env:${v}}`;
    const type = s.type === 'sse' || s.transport === 'sse' || (!http && sse && !s.type) ? 'sse' : 'http';
    return { name, type, url, ...(Object.keys(headers).length ? { headers } : {}), ...(off ? { off } : {}) };
  }
  if (!command) return null;
  const env = { ...map(s.env), ...map(s.environment) };
  return { name, type: 'stdio', command, args: [...line.slice(1), ...strs(s.args)], ...(Object.keys(env).length ? { env } : {}), ...(off ? { off } : {}) };
}

/** From a settings file's JSON. `urlIsSse`: in that app a plain `url` means the older SSE kind (Gemini CLI, Qwen Code). */
export function fromJson(j: unknown, urlIsSse = false): Found[] {
  const o = obj(j);
  const list = obj(o.mcpServers ?? o.servers ?? o.mcp ?? o.mcp_servers);
  // VS Code's settings nest them once more.
  return Object.entries(list.servers && !obj(list.servers).command ? obj(list.servers) : list).flatMap(([n, s]) => one(n, s, urlIsSse) ?? []);
}

/** JSON with comments and trailing commas, as OpenCode's and VS Code's files may have. */
export function looseJson(text: string): unknown {
  let out = '';
  let str = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (str) {
      out += c;
      if (c === '\\') out += text[++i] ?? '';
      else if (c === '"') str = false;
    } else if (c === '"') (str = true), (out += c);
    else if (c === '/' && text[i + 1] === '/') {
      while (i + 1 < text.length && text[i + 1] !== '\n') i++;
    } else if (c === '/' && text[i + 1] === '*') {
      i = text.indexOf('*/', i + 2);
      if (i < 0) break;
      i++;
    } else if (c === ',' && /^(?:\s|\/\/[^\n]*\n|\/\*[\s\S]*?\*\/)*[}\]]/.test(text.slice(i + 1, i + 2000))) continue;
    else out += c;
  }
  return JSON.parse(out.replace(/^\uFEFF/, ''));
}

// ── TOML (Codex, Grok Build): only what a server's table holds, strings, lists of strings, booleans and inline tables. ──
function value(src: string, at: number): { v: unknown; end: number } {
  let i = at;
  const ws = (): void => {
    for (;;) {
      while (/\s/.test(src[i] ?? '')) i++;
      if (src[i] !== '#') return;
      while (i < src.length && src[i] !== '\n') i++;
    }
  };
  const read = (): unknown => {
    ws();
    const c = src[i];
    for (const q of ['"""', "'''"]) {
      if (!src.startsWith(q, i)) continue;
      const e = src.indexOf(q, i + 3);
      const s = src.slice(i + 3, e < 0 ? undefined : e).replace(/^\r?\n/, '');
      i = e < 0 ? src.length : e + 3;
      return s;
    }
    if (c === "'") {
      const e = src.indexOf("'", i + 1);
      const s = src.slice(i + 1, e < 0 ? undefined : e);
      i = e < 0 ? src.length : e + 1;
      return s;
    }
    if (c === '"') {
      const m = /^"(?:[^"\\\n]|\\.)*"/.exec(src.slice(i));
      if (!m) throw new Error('string');
      i += m[0].length;
      return JSON.parse(m[0].replace(/\\U([0-9a-fA-F]{8})/g, (_x, h: string) => String.fromCodePoint(parseInt(h, 16)))) as string;
    }
    if (c === '[') {
      i++;
      const out: unknown[] = [];
      for (ws(); src[i] !== ']'; ws()) {
        if (i >= src.length) throw new Error('list');
        out.push(read());
        ws();
        if (src[i] === ',') i++;
      }
      i++;
      return out;
    }
    if (c === '{') {
      i++;
      const out: Any = {};
      for (ws(); src[i] !== '}'; ws()) {
        const m = /^("[^"]*"|'[^']*'|[\w-]+)\s*=/.exec(src.slice(i));
        if (!m) throw new Error('table');
        i += m[0].length;
        out[m[1].replace(/^["']|["']$/g, '')] = read();
        ws();
        if (src[i] === ',') i++;
      }
      i++;
      return out;
    }
    const m = /^[^\s,\]}#]+/.exec(src.slice(i));
    if (!m) throw new Error('value');
    i += m[0].length;
    return m[0] === 'true' ? true : m[0] === 'false' ? false : Number.isFinite(Number(m[0])) ? Number(m[0]) : m[0];
  };
  const v = read();
  return { v, end: i };
}
const keys = (s: string): string[] => [...s.matchAll(/"([^"]*)"|'([^']*)'|([\w-]+)/g)].map((m) => m[1] ?? m[2] ?? m[3]);

export function fromToml(src: string): Found[] {
  const servers: Any = {};
  let table: string[] = [];
  let i = 0;
  const put = (at: string[], v: unknown): void => {
    if (at[0] !== 'mcp_servers' || at.length < 2 || at.some((k) => k === '__proto__')) return;
    let o = servers;
    for (const k of at.slice(1, -1)) o = (o[k] = obj(o[k]));
    o[at[at.length - 1]] = v;
  };
  while (i < src.length) {
    const rest = src.slice(i);
    const skip = /^(?:\s+|#[^\n]*)/.exec(rest);
    if (skip) {
      i += skip[0].length;
      continue;
    }
    const head = /^\[\[?([^\]\n]+)\]\]?/.exec(rest);
    if (head) {
      table = keys(head[1]);
      i += head[0].length;
      continue;
    }
    const kv = /^((?:"[^"\n]*"|'[^'\n]*'|[\w-]+)(?:\s*\.\s*(?:"[^"\n]*"|'[^'\n]*'|[\w-]+))*)\s*=/.exec(rest);
    try {
      if (!kv) throw new Error('line');
      const r = value(src, i + kv[0].length);
      put([...table, ...keys(kv[1])], r.v);
      i = r.end;
    } catch {
      // Not a line this reads: on to the next one.
      const nl = src.indexOf('\n', i);
      i = nl < 0 ? src.length : nl + 1;
    }
  }
  return fromJson({ mcpServers: servers });
}

/** ${VAR}, ${env:VAR}, {env:VAR} and $VAR (alone) filled in from the environment. The names that had no value. */
export function fill(s: Found, env: Record<string, string | undefined>): { s: Found; missing: string[] } {
  const missing = new Set<string>();
  const f = (t: string): string =>
    t.replace(/\$\{(?:env:)?([A-Za-z_]\w*)(?::-([^}]*))?\}|\{env:([A-Za-z_]\w*)\}|^\$([A-Za-z_]\w*)$|\$\{input:([^}]+)\}/g, (whole, a?: string, dflt?: string, b?: string, c?: string, input?: string) => {
      const k = a ?? b ?? c;
      const v = k ? env[k] ?? dflt : undefined;
      if (v !== undefined) return v;
      missing.add(k ?? input ?? whole);
      return whole;
    });
  const m = (r: Record<string, string> | undefined): Record<string, string> | undefined => r && Object.fromEntries(Object.entries(r).map(([k, v]) => [k, f(v)]));
  return { s: { ...s, ...(s.command ? { command: f(s.command) } : {}), ...(s.args ? { args: s.args.map(f) } : {}), ...(s.url ? { url: f(s.url) } : {}), ...(s.env ? { env: m(s.env) } : {}), ...(s.headers ? { headers: m(s.headers) } : {}) }, missing: [...missing] };
}
