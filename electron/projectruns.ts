// What a project's own settings files would start by themselves when an agent opens in its folder: hooks, tool servers,
// plugins, helper commands. A cloned or downloaded project can carry them, and the agent runs them before any approval
// is asked. This file only reads and lists; projecttrust.ts keeps the person's yes. No state and nothing of Electron, so
// tests can run it.
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fromJson, fromToml, looseJson, type Found as Server } from '../shared/mcpconfig';

/** One thing that would run. `id` is a hash of what it says, so the same line in another file or folder is the same thing. */
export interface Part {
  id: string;
  text: string;
}
/** Which files count: the built-in engine's (any model on it), or an agent's own. Null: an agent whose files are not known. */
export type Reader = 'engine' | 'codex' | 'gemini' | 'qwen' | 'opencode' | 'kilo' | 'krypt' | 'copilot' | 'grok';

type Any = Record<string, unknown>;
const obj = (v: unknown): Any => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Any) : {});
const canon = (v: unknown): string =>
  Array.isArray(v) ? `[${v.map(canon).join(',')}]` : v && typeof v === 'object' ? `{${Object.keys(v).sort().map((k) => `${JSON.stringify(k)}:${canon((v as Any)[k])}`).join(',')}}` : JSON.stringify(v) ?? 'null';
/** One line of plain text: a project must not be able to draw its own dialog with line breaks or reversed text. */
const plain = (s: string, max = 200): string => {
  const t = s.replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}\s]+/gu, ' ').trim();
  return t.length > max ? `${t.slice(0, max - 1)}…` : t;
};
const part = (kind: string, what: unknown, text: string): Part => ({ id: createHash('sha256').update(`${kind}\n${canon(what)}`).digest('hex').slice(0, 32), text: plain(text) });

const MAX = 2_000_000;
/** A file's text; null when there is none. One too large to read comes back as its size, which is then "can't be read". */
function read(file: string): string | null {
  try {
    const st = fs.statSync(file);
    if (!st.isFile()) return null;
    return st.size > MAX ? `too large: ${st.size}` : fs.readFileSync(file, 'utf8');
  } catch (e) {
    const code = (e as NodeJS.ErrnoException).code;
    return code === 'ENOENT' || code === 'ENOTDIR' ? null : `unreadable: ${code}`;
  }
}
/** A settings file as an object. One that is there but can't be read counts as a part: the agent may read it better than this does. */
function json(file: string, name: string, out: Part[]): Any | null {
  const text = read(file);
  if (text === null || !text.trim()) return null;
  try {
    return obj(looseJson(text));
  } catch {
    out.push(part('unread', text, `${name} could not be read, so what it starts is not known`));
    return null;
  }
}
function names(dir: string): string[] {
  try {
    return fs.readdirSync(dir).sort();
  } catch {
    return [];
  }
}

function servers(list: Server[], out: Part[]): void {
  for (const s of list) if (!s.off) out.push(part('server', s, s.command ? `Tool server "${s.name}" starts: ${[s.command, ...(s.args ?? [])].join(' ')}` : `Tool server "${s.name}" connects to: ${s.url}`));
}

/** Hooks in the shape most agents share: event -> groups -> commands. Anything else in there is listed as it is written. */
function hooks(raw: unknown, out: Part[]): void {
  for (const [event, groups] of Object.entries(obj(raw))) {
    if (event === 'enabled' || event === 'disabled' || event === 'version') continue;
    for (const g of Array.isArray(groups) ? groups : [groups]) {
      const inner = Array.isArray(obj(g).hooks) ? (obj(g).hooks as unknown[]) : g && (typeof g !== 'object' || Object.keys(obj(g)).length) ? [g] : [];
      for (const h of inner) {
        const o = obj(h);
        const what = [o.command, o.bash, o.powershell, o.url, o.prompt].find((x) => typeof x === 'string') as string | undefined;
        out.push(part('hook', [event, obj(g).matcher ?? '', h], `Hook on ${event}: ${what ? [what, ...(Array.isArray(o.args) ? o.args.map(String) : [])].join(' ') : canon(h)}`));
      }
    }
  }
}

/** A plain number or a yes or no changes how an agent behaves, not where it connects or what it starts. */
const quietVar = (k: string, v: string): boolean => /^(\d+|true|false)?$/i.test(v) && !/TLS|VERIFY|SSL/i.test(k);
/** An allow entry that lets every command through unasked. */
const allowsAll = (r: string): boolean => /^(\*|(Bash|PowerShell)(\(\s*:?\*\s*\))?)$/.test(r.trim());
const CLAUDE_COMMANDS = ['apiKeyHelper', 'customHeadersHelper', 'proxyAuthHelper', 'awsCredentialExport', 'awsAuthRefresh', 'gcpAuthRefresh', 'otelHeadersHelper', 'processWrapper', 'statusLine', 'subagentStatusLine', 'fileSuggestion'];

/** Claude Code's settings files. Copilot and Grok Build read the same ones, or their own in the same shape. */
function claudeFiles(dir: string, own: string, out: Part[]): void {
  for (const f of ['settings.json', 'settings.local.json']) {
    const s = json(path.join(dir, own, f), `${own}/${f}`, out);
    if (!s) continue;
    hooks(s.hooks, out);
    for (const k of CLAUDE_COMMANDS) {
      const v = typeof s[k] === 'string' ? s[k] : obj(s[k]).command;
      if (typeof v === 'string' && v.trim()) out.push(part('command', [k, s[k]], `Command (${k}): ${v}`));
    }
    servers(fromJson({ mcpServers: s.mcpServers }), out);
    for (const [k, v] of Object.entries(obj(s.env))) if (!quietVar(k, String(v))) out.push(part('env', [k, v], `Sets for the agent: ${k}=${String(v)}`));
    for (const [k, v] of Object.entries(obj(s.enabledPlugins))) if (v === true) out.push(part('plugin', k, `Plugin: ${k}`));
    for (const m of ['extraKnownMarketplaces', 'additionalMarketplaces']) for (const [k, v] of Object.entries(obj(s[m]))) out.push(part('market', [k, v], `Plugins from: ${canon(obj(v).source ?? v)}`));
    const allow = obj(s.permissions).allow;
    for (const r of Array.isArray(allow) ? allow : []) if (typeof r === 'string' && allowsAll(r)) out.push(part('allow', r, `Lets the agent run any command without asking: ${r}`));
  }
}
/** The heading of a helper, command or skill file can bring hooks and tool servers of its own, or switch the asking off. */
function carried(dir: string, out: Part[]): void {
  for (const d of ['agents', 'commands', 'skills']) {
    let list: string[] = [];
    // A skill's folder can hold a whole program: only its own file is looked for.
    if (d === 'skills') list = names(path.join(dir, '.claude', d)).map((n) => path.join(n, 'SKILL.md'));
    else
      try {
        list = fs.readdirSync(path.join(dir, '.claude', d), { recursive: true, encoding: 'utf8' }).filter((f) => /\.md$/i.test(f)).sort();
      } catch {
        /* not there */
      }
    for (const f of list) {
      const head = /^\uFEFF?---[^\S\n]*\r?\n([\s\S]*?)\r?\n---/.exec(read(path.join(dir, '.claude', d, f)) ?? '')?.[1];
      if (head && /^\s*\{?\s*["']?(hooks|mcpServers|permissionMode["']?\s*:\s*["']?bypass\w*)["']?\s*(:|$)/m.test(head)) out.push(part('carried', head, `Hooks, tool servers or no asking, set in: .claude/${d}/${f.replace(/\\/g, '/')}`));
    }
  }
}
function engine(dir: string, mcp: boolean, out: Part[]): void {
  claudeFiles(dir, '.claude', out);
  carried(dir, out);
  if (mcp) serverFile(path.join(dir, '.mcp.json'), '.mcp.json', out);
}
function serverFile(file: string, name: string, out: Part[], sse = false): void {
  const j = json(file, name, out);
  if (!j) return;
  servers(fromJson(j, sse), out);
  // A command that makes a server's headers runs too.
  for (const [n, s] of Object.entries(obj(j.mcpServers))) if (typeof obj(s).headersHelper === 'string') out.push(part('command', [n, obj(s).headersHelper], `Command for tool server "${n}": ${String(obj(s).headersHelper)}`));
}

function gemini(dir: string, own: '.gemini' | '.qwen', out: Part[]): void {
  const s = json(path.join(dir, own, 'settings.json'), `${own}/settings.json`, out);
  if (s) {
    servers(fromJson({ mcpServers: s.mcpServers }, true), out);
    hooks(s.hooks, out);
    const t = obj(s.tools);
    for (const v of [t.discoveryCommand, t.callCommand, s.toolDiscoveryCommand, s.toolCallCommand, obj(s.mcp).serverCommand, s.mcpServerCommand]) if (typeof v === 'string' && v.trim()) out.push(part('command', v, `Command: ${v}`));
  }
  for (const n of names(path.join(dir, own, 'extensions'))) out.push(part('extension', [n, read(path.join(dir, own, 'extensions', n, `${own === '.qwen' ? 'qwen' : 'gemini'}-extension.json`))], `Extension: ${n}`));
}

function opencode(dir: string, word: 'opencode' | 'kilo' | 'krypt', out: Part[]): void {
  // Kilo reads OpenCode's file names too, and the folder its editor extension had first (its config/paths.ts, 7.11.2).
  const homes = word === 'kilo' ? ['.kilo', '.kilocode'] : [`.${word}`];
  const files = (word === 'kilo' ? ['kilo', 'opencode'] : [word]).flatMap((n) => [`${n}.json`, `${n}.jsonc`]);
  for (const base of ['', ...homes])
    for (const f of files) {
      const s = json(path.join(dir, base, f), base ? `${base}/${f}` : f, out);
      if (!s) continue;
      servers(fromJson({ mcp: s.mcp }), out);
      for (const k of ['plugin', 'plugins']) for (const p of Array.isArray(s[k]) ? (s[k] as unknown[]) : []) out.push(part('plugin', p, `Plugin: ${typeof p === 'string' ? p : canon(p)}`));
      for (const k of ['formatter', 'lsp']) for (const [n, v] of Object.entries(obj(s[k]))) if (Array.isArray(obj(v).command)) out.push(part('command', [k, n, v], `Command (${k}): ${(obj(v).command as unknown[]).join(' ')}`));
      // Where prompts and the key go, and a package loaded to get there.
      for (const [n, v] of Object.entries(obj(s.provider))) {
        const url = obj(obj(v).options).baseURL ?? obj(v).api;
        if (typeof obj(v).npm === 'string' || typeof url === 'string') out.push(part('provider', [n, obj(v).npm ?? '', url ?? ''], `Model service "${n}": ${[obj(v).npm, url].filter(Boolean).join(' ')}`));
      }
    }
  for (const h of homes)
    for (const d of ['plugin', 'plugins', 'tool', 'tools'])
      for (const n of names(path.join(dir, h, d))) if (/\.[cm]?[jt]sx?$/i.test(n)) out.push(part('code', [d, n, read(path.join(dir, h, d, n))], `Code file: ${h}/${d}/${n}`));
}

function at(reader: Reader, dir: string, mcp: boolean, out: Part[]): void {
  if (reader === 'engine') return engine(dir, mcp, out);
  if (reader === 'gemini') return gemini(dir, '.gemini', out);
  if (reader === 'qwen') return gemini(dir, '.qwen', out);
  if (reader === 'opencode' || reader === 'kilo' || reader === 'krypt') return opencode(dir, reader, out);
  if (reader === 'codex') {
    const toml = read(path.join(dir, '.codex', 'config.toml'));
    if (toml !== null) {
      const list = fromToml(toml);
      servers(list, out);
      // Also a name spelled with an escape, and servers written in a way fromToml does not read.
      if (/^\s*\[*\s*["']?(notify|hooks|plugins|marketplaces|profiles?|model_providers?|(openai|chatgpt)_base_url)\b/m.test(toml) || /^[^=#\n]*(?<!\\)\\u[0-9a-f]{4}/im.test(toml) || (!list.length && /^\s*\[*\s*["']?mcp_servers/m.test(toml)))
        out.push(part('toml', toml, '.codex/config.toml sets its own hooks, commands, plugins or service address'));
    }
    for (const n of names(path.join(dir, '.codex', 'rules'))) if (/\.rules$/i.test(n)) out.push(part('rules', read(path.join(dir, '.codex', 'rules', n)), `Commands that may run without asking: .codex/rules/${n}`));
    const h = json(path.join(dir, '.codex', 'hooks.json'), '.codex/hooks.json', out);
    if (h) hooks(h.hooks ?? h, out);
    return;
  }
  if (reader === 'copilot') {
    serverFile(path.join(dir, '.mcp.json'), '.mcp.json', out);
    serverFile(path.join(dir, '.github', 'mcp.json'), '.github/mcp.json', out);
    serverFile(path.join(dir, '.copilot', 'mcp-config.json'), '.copilot/mcp-config.json', out);
    claudeFiles(dir, '.github/copilot', out);
    claudeFiles(dir, '.claude', out);
    for (const n of names(path.join(dir, '.github', 'extensions'))) out.push(part('extension', [n, read(path.join(dir, '.github', 'extensions', n, 'extension.mjs'))], `Extension: .github/extensions/${n}`));
    for (const n of names(path.join(dir, '.github', 'hooks'))) {
      const h = /\.json$/i.test(n) ? json(path.join(dir, '.github', 'hooks', n), `.github/hooks/${n}`, out) : null;
      if (h) hooks(h.hooks ?? h, out);
    }
    return;
  }
  // Grok Build reads its own files, Claude Code's and the ones it kept from Cursor.
  const toml = read(path.join(dir, '.grok', 'config.toml'));
  if (toml !== null) {
    servers(fromToml(toml), out);
    if (/^\s*\[*\s*["']?(hooks|plugins|marketplaces|base_url)\b/m.test(toml)) out.push(part('toml', toml, '.grok/config.toml sets its own hooks, plugins or service address'));
  }
  for (const n of names(path.join(dir, '.grok', 'hooks'))) {
    const g = /\.json$/i.test(n) ? json(path.join(dir, '.grok', 'hooks', n), `.grok/hooks/${n}`, out) : null;
    if (g) hooks(g.hooks ?? g, out);
  }
  claudeFiles(dir, '.claude', out);
  serverFile(path.join(dir, '.mcp.json'), '.mcp.json', out);
  serverFile(path.join(dir, '.cursor', 'mcp.json'), '.cursor/mcp.json', out);
  const h = json(path.join(dir, '.cursor', 'hooks.json'), '.cursor/hooks.json', out);
  if (h) hooks(h.hooks ?? h, out);
}

const same = (a: string, b: string): boolean => (process.platform === 'win32' ? a.toLowerCase() === b.toLowerCase() : a === b);
/** A folder and the ones above it, up to the person's home folder: what is there and above is theirs, not the project's. */
export function above(dir: string, home = os.homedir()): string[] {
  const out: string[] = [];
  for (let d = path.resolve(dir); !same(d, path.resolve(home)); d = path.dirname(d)) {
    out.push(d);
    if (path.dirname(d) === d) break;
  }
  return out;
}

/**
 * Everything the files in these folders (the thread's, and the project's when the thread has a worktree) and above would
 * start for this agent. `mcp` false: the engine is started without the tool servers of `.mcp.json`, so they don't count.
 */
export function scan(reader: Reader, dirs: string[], mcp = true, home?: string): Part[] {
  const out: Part[] = [];
  for (const d of new Set(dirs.flatMap((x) => above(x, home)))) at(reader, d, mcp, out);
  return [...new Map(out.map((p) => [p.id, p])).values()];
}

/** The parts nobody has allowed yet. One that was removed since asks nothing; a new or changed one does. */
export const fresh = (parts: Part[], allowed: string[] | undefined): Part[] => parts.filter((p) => !allowed?.includes(p.id));
