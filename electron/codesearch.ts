// Codebase search: an agent finds code by what it does ("where is the login token checked"), not only by the words in it.
// Each thread folder gets a local index: its text files cut into overlapping pieces of about sixty lines, each turned
// into a vector by an embedding model the person runs on this computer (Ollama's /api/embed, or an OpenAI-style
// /v1/embeddings such as LM Studio's), on 127.0.0.1 only, so no code leaves the computer. The model is pulled by the person's own Ollama, only on their press (`pull`).
//
// - What is indexed: `git ls-files` (tracked and untracked, ignored left out) in a repository, otherwise a walk that
//   skips dependency and build folders; text files up to 300 KB with a known extension; never env, key or credential
//   files. Vectors are stored as int8 under userData/codeindex/<hash of the folder>/, line ranges with them, no code.
// - Kept fresh by size and modified time: a search looks again if the last look is over two minutes old, and only
//   changed files are embedded again. A new model rebuilds.
// - A result is re-read from the file when it is shown, so it is never stale text, and the words of the question
//   that appear in it lift its rank a little.
// KRYPT tests point the port at a mock embedding server (127.0.0.1 is the only host there is).

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { app } from 'electron';
import { z } from 'zod';
import { KIP, type CodeIndexState } from '../shared/types';
import { git } from './git';
import * as mcphost from './mcphost';
import * as store from './store';

export const SERVER = 'codesearch';
export const READ_ONLY = [`mcp__${SERVER}__search`];
export const mounted = (): boolean => !!store.settings().codeSearch;

const model = (): string => {
  const m = String(store.settings().codeSearchModel ?? '').trim();
  return /^[\w.:/-]{1,80}$/.test(m) ? m : 'nomic-embed-text';
};
const port = (): number => {
  const p = Number(store.settings().codeSearchPort);
  return Number.isInteger(p) && p > 0 && p < 65536 ? p : 11434;
};
const base = (): string => `http://127.0.0.1:${port()}`;

const INSTRUCTIONS =
  'Search this thread\'s code by meaning: describe what you are looking for ("where the session token is checked", "retry logic for uploads") and get the places that match, with their lines. Paths are relative to the thread\'s folder. Use it to find where to start; use Grep for an exact name or string.';

const WINDOW = 60;
const STEP = 50;
const MAX_FILES = 8000;
const MAX_CHUNKS = 25_000;
const MAX_BYTES = 300_000;
const BATCH = 16;
const FRESH_MS = 2 * 60_000;
const TEXT_EXT = new Set(
  'ts tsx js jsx mjs cjs py pyi rb go rs java kt kts swift c h cc cpp hpp cs php sql md mdx txt rst json jsonc yaml yml toml ini cfg css scss sass less html htm vue svelte astro sh bash zsh ps1 psm1 bat lua dart scala ex exs erl hrl hs ml mli r jl clj cljs elm fs fsx gradle tf proto graphql gql prisma zig nim sol'.split(
    ' ',
  ),
);
const SKIP_DIRS = new Set(['node_modules', '.git', 'dist', 'dist-electron', 'build', 'out', '.next', '.nuxt', 'target', 'vendor', '__pycache__', '.venv', 'venv', 'coverage', 'release', '.turbo', '.cache', 'Pods', '.gradle', 'bin', 'obj']);
const SECRET =
  /(^|[\\/])(\.env(\..*|[-_][^\\/]*|rc)?|[^\\/]+\.env|\.dev\.vars(\.[^\\/]*)?|.*\.(pem|key|p12|pfx|keystore|jks|ppk|tfvars)|id_(rsa|dsa|ed25519|ecdsa)|secrets?\.(json|ya?ml|toml)|credentials|credentials.*\.json|[^\\/]*credentials[^\\/]*\.json|\.git-credentials|\.npmrc|\.netrc|\.pypirc|\.pgpass|\.htpasswd|service-?account[^\\/]*\.json|client_secret[^\\/]*\.json)$/i;
const LOCKFILE = /(^|[\\/])(package-lock\.json|yarn\.lock|pnpm-lock\.yaml|bun\.lockb|Cargo\.lock|poetry\.lock|Gemfile\.lock|composer\.lock|go\.sum)$|\.min\.(js|css)$|\.map$/i;

// ── Embeddings ──────────────────────────────────────────────────────────────

class EmbedError extends Error {}

/** Unit vectors for some texts. Ollama first; an OpenAI-style server when that path is not there. */
async function embed(texts: string[], kind: 'doc' | 'query'): Promise<Float32Array[]> {
  const m = model();
  // nomic-embed-text is trained with these prefixes.
  const input = /nomic/i.test(m) ? texts.map((t) => (kind === 'doc' ? 'search_document: ' : 'search_query: ') + t) : texts;
  const post = async (p: string, body: unknown): Promise<Response> => {
    try {
      return await fetch(base() + p, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(120_000) });
    } catch {
      throw new EmbedError(`No embedding server answers on 127.0.0.1:${port()}. Start Ollama (or LM Studio's local server) and try again.`);
    }
  };
  let r = await post('/api/embed', { model: m, input, truncate: true });
  let vecs = r.ok ? ((await r.json().catch(() => null)) as { embeddings?: number[][] } | null)?.embeddings : undefined;
  // LM Studio answers a path it does not have with 200 and an error in the body, so the answer has to be looked at too.
  if (r.ok ? !Array.isArray(vecs) : r.status === 404 && !/model/i.test(await r.clone().text())) {
    r = await post('/v1/embeddings', { model: m, input });
    vecs = r.ok ? ((await r.json()) as { data?: Array<{ embedding: number[] }> }).data?.map((d) => d.embedding) : undefined;
  }
  if (!r.ok) {
    const t = (await r.text().catch(() => '')).slice(0, 300);
    if (/not found|pull/i.test(t)) throw new EmbedError(`The embedding model ${m} is not on this computer. Ask the person to run: ollama pull ${m}`);
    throw new EmbedError(`The embedding server said ${r.status}: ${t}`);
  }
  if (!vecs || vecs.length !== texts.length) throw new EmbedError('The embedding server gave back the wrong number of vectors.');
  return vecs.map((v) => {
    const f = Float32Array.from(v);
    let n = 0;
    for (const x of f) n += x * x;
    n = Math.sqrt(n) || 1;
    for (let i = 0; i < f.length; i++) f[i] /= n;
    return f;
  });
}

const toInt8 = (f: Float32Array): Int8Array => Int8Array.from(f, (x) => Math.max(-127, Math.min(127, Math.round(x * 127))));

// ── The index ───────────────────────────────────────────────────────────────

interface FileEntry {
  mtime: number;
  size: number;
  /** [first line, last line] per piece, 1-based. */
  ranges: Array<[number, number]>;
  vecs: Int8Array[];
}
interface Index {
  root: string;
  key: string;
  model: string;
  dim: number;
  files: Map<string, FileEntry>;
  builtAt: number;
  lookedAt: number;
  capped: boolean;
  building?: { done: number; total: number };
  error?: string;
  job?: Promise<void>;
}

const dirOf = (key: string): string => path.join(app.getPath('userData'), 'codeindex', key);
const keyOf = (root: string): string => crypto.createHash('sha1').update(process.platform === 'win32' ? root.toLowerCase() : root).digest('hex').slice(0, 16);
const loaded = new Map<string, Index>();
const sha1 = (b: Buffer): string => crypto.createHash('sha1').update(b).digest('hex');

function load(root: string): Index {
  const key = keyOf(root);
  const have = loaded.get(key);
  if (have) {
    loaded.delete(key);
    loaded.set(key, have);
    return have;
  }
  const ix: Index = { root, key, model: model(), dim: 0, files: new Map(), builtAt: 0, lookedAt: 0, capped: false };
  try {
    const meta = JSON.parse(fs.readFileSync(path.join(dirOf(key), 'meta.json'), 'utf8')) as { root: string; model: string; dim: number; builtAt: number; capped?: boolean; sum?: string; files: Array<[string, number, number, Array<[number, number]>]> };
    const bin = fs.readFileSync(path.join(dirOf(key), 'vectors.bin'));
    const all = new Int8Array(bin.buffer, bin.byteOffset, bin.byteLength);
    // The two files are renamed one after the other: a pair from different saves is built again, never mixed.
    const paired = meta.files.reduce((n, f) => n + f[3].length, 0) * meta.dim === bin.byteLength && (meta.sum === undefined || meta.sum === sha1(bin));
    if (meta.model === model() && meta.dim > 0 && paired) {
      let at = 0;
      for (const [rel, mtime, size, ranges] of meta.files) {
        const vecs = ranges.map(() => {
          const v = all.slice(at, at + meta.dim);
          at += meta.dim;
          return v;
        });
        ix.files.set(rel, { mtime, size, ranges, vecs });
      }
      Object.assign(ix, { dim: meta.dim, builtAt: meta.builtAt, capped: !!meta.capped });
    }
  } catch {
    // none yet, or unreadable: built again
  }
  loaded.set(key, ix);
  // Two in memory at most.
  while (loaded.size > 2) {
    const [k, old] = loaded.entries().next().value as [string, Index];
    if (old.job) break;
    loaded.delete(k);
  }
  return ix;
}

function persist(ix: Index): void {
  const dir = dirOf(ix.key);
  fs.mkdirSync(dir, { recursive: true });
  const files: Array<[string, number, number, Array<[number, number]>]> = [];
  const parts: Int8Array[] = [];
  for (const [rel, f] of ix.files) {
    files.push([rel, f.mtime, f.size, f.ranges]);
    parts.push(...f.vecs);
  }
  const buf = Buffer.alloc(parts.length * ix.dim);
  parts.forEach((v, i) => buf.set(v, i * ix.dim));
  fs.writeFileSync(path.join(dir, 'vectors.bin.tmp'), buf);
  fs.writeFileSync(path.join(dir, 'meta.json.tmp'), JSON.stringify({ root: ix.root, model: ix.model, dim: ix.dim, builtAt: ix.builtAt, capped: ix.capped, sum: sha1(buf), files }));
  fs.renameSync(path.join(dir, 'vectors.bin.tmp'), path.join(dir, 'vectors.bin'));
  fs.renameSync(path.join(dir, 'meta.json.tmp'), path.join(dir, 'meta.json'));
}

const wanted = (rel: string): boolean => {
  const ext = path.extname(rel).slice(1).toLowerCase();
  return TEXT_EXT.has(ext) && !SECRET.test(rel) && !LOCKFILE.test(rel);
};

async function gitFiles(root: string): Promise<string[] | null> {
  const r = await git(root, ['ls-files', '-co', '--exclude-standard', '-z'], { timeout: 30_000 });
  return r.code === 0 ? r.out.split('\0').filter(Boolean) : null;
}

function walk(root: string): string[] {
  const out: string[] = [];
  const go = (dir: string, rel: string): void => {
    if (out.length >= MAX_FILES * 2) return;
    let names: fs.Dirent[];
    try {
      names = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const d of names) {
      if (d.name.startsWith('.') && d.name !== '.github') continue;
      const r = rel ? `${rel}/${d.name}` : d.name;
      if (d.isDirectory()) {
        if (!SKIP_DIRS.has(d.name)) go(path.join(dir, d.name), r);
      } else if (d.isFile()) out.push(r);
    }
  };
  go(root, '');
  return out;
}

/** A folder's text files, as paths with forward slashes: git's own list in a repository, a walk otherwise. Files that may hold secrets and lock files are left out. Batch reads (look.ts) searches the same list. */
export async function textFiles(root: string): Promise<string[]> {
  return ((await gitFiles(root)) ?? walk(root)).map((f) => f.replace(/\\/g, '/')).filter(wanted);
}
/** A file name that may hold secrets (.env, keys, credentials): never read by a search. */
export const secretFile = (rel: string): boolean => SECRET.test(rel);

/** A listed file's path, only when it really lies in the folder (`root` is a real path): a link that leads out, or to a secrets file, is never read. */
function own(root: string, rel: string): string | null {
  const p = path.join(root, rel);
  try {
    const real = fs.realpathSync(p);
    const r = path.relative(root, real);
    return !r || r === '..' || r.startsWith(`..${path.sep}`) || path.isAbsolute(r) || SECRET.test(r) ? null : p;
  } catch {
    return null;
  }
}

/** Cut a file into overlapping pieces of lines. */
function pieces(text: string, rel: string): Array<{ range: [number, number]; text: string }> {
  const lines = text.split(/\r?\n/);
  const out: Array<{ range: [number, number]; text: string }> = [];
  for (let s = 0; s < lines.length; s += STEP) {
    const e = Math.min(lines.length, s + WINDOW);
    const body = lines.slice(s, e).join('\n');
    if (body.trim()) out.push({ range: [s + 1, e], text: `${rel}\n${body}`.slice(0, 2400) });
    if (e >= lines.length) break;
  }
  return out;
}

/** Look at the folder again and embed what changed. One at a time per folder. */
function refresh(ix: Index): Promise<void> {
  if (ix.job) return ix.job;
  ix.job = (async () => {
    ix.error = undefined;
    if (ix.model !== model()) {
      ix.files.clear();
      ix.model = model();
      ix.dim = 0;
    }
    const listed = ((await gitFiles(ix.root)) ?? walk(ix.root)).map((f) => f.replace(/\\/g, '/')).filter(wanted);
    ix.capped = listed.length > MAX_FILES;
    const names = listed.slice(0, MAX_FILES);
    const keep = new Set(names);
    for (const rel of [...ix.files.keys()]) if (!keep.has(rel)) ix.files.delete(rel);
    const todo: Array<{ rel: string; mtime: number; size: number }> = [];
    for (const rel of names) {
      try {
        const p = own(ix.root, rel);
        const st = p ? fs.statSync(p) : null;
        if (!st || !st.isFile() || st.size > MAX_BYTES || st.size === 0) {
          ix.files.delete(rel);
          continue;
        }
        const f = ix.files.get(rel);
        if (!f || f.mtime !== st.mtimeMs || f.size !== st.size) todo.push({ rel, mtime: st.mtimeMs, size: st.size });
      } catch {
        ix.files.delete(rel);
      }
    }
    ix.building = { done: 0, total: todo.length };
    let chunks = [...ix.files.values()].reduce((n, f) => n + f.ranges.length, 0);
    let since = 0;
    try {
      for (const t of todo) {
        let text: string;
        const p = own(ix.root, t.rel);
        if (!p) continue;
        try {
          text = fs.readFileSync(p, 'utf8');
        } catch {
          continue;
        }
        if (text.includes('\0')) continue; // not text after all
        const ps = pieces(text, t.rel);
        const old = ix.files.get(t.rel);
        if (chunks - (old?.ranges.length ?? 0) + ps.length > MAX_CHUNKS) {
          ix.capped = true;
          break;
        }
        const vecs: Int8Array[] = [];
        for (let i = 0; i < ps.length; i += BATCH) {
          const got = await embed(
            ps.slice(i, i + BATCH).map((p) => p.text),
            'doc',
          );
          if (!ix.dim) ix.dim = got[0]?.length ?? 0;
          vecs.push(...got.map(toInt8));
        }
        chunks += ps.length - (old?.ranges.length ?? 0);
        ix.files.set(t.rel, { mtime: t.mtime, size: t.size, ranges: ps.map((p) => p.range), vecs });
        ix.building.done++;
        // Save as it goes, so a long first build is not lost to a quit.
        if (++since >= 200) {
          since = 0;
          persist(ix);
        }
      }
      ix.builtAt = Date.now();
      ix.lookedAt = Date.now();
      if (ix.dim) persist(ix);
    } catch (e) {
      ix.error = (e as Error).message;
      if (ix.dim) persist(ix);
    } finally {
      ix.building = undefined;
      ix.job = undefined;
    }
  })();
  return ix.job;
}

// ── Searching ───────────────────────────────────────────────────────────────

const words = (q: string): string[] =>
  [
    ...new Set(
      q
        .replace(/([a-z])([A-Z])/g, '$1 $2')
        .toLowerCase()
        .split(/[^a-z0-9]+/)
        .filter((w) => w.length >= 3),
    ),
  ];

interface Hit {
  rel: string;
  range: [number, number];
  score: number;
}

async function search(root: string, query: string, limit: number, under?: string): Promise<{ hits: Array<Hit & { text: string }>; note?: string }> {
  const ix = load(root);
  if (!ix.job && Date.now() - ix.lookedAt > FRESH_MS) void refresh(ix);
  // A first build may take a while: wait a little, then search what there is.
  if (ix.job) await Promise.race([ix.job, new Promise((r) => setTimeout(r, ix.files.size ? 8000 : 45_000))]);
  if (!ix.files.size || !ix.dim) {
    if (ix.error) throw new EmbedError(ix.error);
    const b = ix.building;
    return { hits: [], note: b ? `The index of this folder is still being built (${b.done} of ${b.total} files). Search again in a minute; use Grep meanwhile.` : 'Nothing in this folder could be indexed.' };
  }
  const q = toInt8((await embed([query], 'query'))[0]);
  const prefix = under ? under.replace(/\\/g, '/').replace(/^\.?\/+|\/+$/g, '') + '/' : '';
  const cand: Hit[] = [];
  for (const [rel, f] of ix.files) {
    if (prefix && !rel.startsWith(prefix)) continue;
    f.vecs.forEach((v, i) => {
      let dot = 0;
      for (let k = 0; k < v.length; k++) dot += v[k] * q[k];
      cand.push({ rel, range: f.ranges[i], score: dot / (127 * 127) });
    });
  }
  cand.sort((a, b) => b.score - a.score);
  const ws = words(query);
  const cache = new Map<string, string[]>();
  const out: Array<Hit & { text: string }> = [];
  for (const c of cand.slice(0, 60)) {
    let lines = cache.get(c.rel);
    if (!lines) {
      try {
        const p = own(root, c.rel);
        lines = p ? fs.readFileSync(p, 'utf8').split(/\r?\n/) : [];
      } catch {
        lines = [];
      }
      cache.set(c.rel, lines);
    }
    const text = lines.slice(c.range[0] - 1, c.range[1]).join('\n');
    if (!text.trim()) continue;
    const low = text.toLowerCase();
    const found = ws.length ? ws.filter((w) => low.includes(w)).length / ws.length : 0;
    out.push({ ...c, score: c.score + 0.12 * found, text });
  }
  out.sort((a, b) => b.score - a.score);
  // One piece per stretch of a file: overlapping pieces say the same thing.
  const picked: Array<Hit & { text: string }> = [];
  for (const h of out) {
    if (picked.some((p) => p.rel === h.rel && p.range[0] < h.range[1] && h.range[0] < p.range[1])) continue;
    picked.push(h);
    if (picked.length >= limit) break;
  }
  const b = ix.building;
  const notes = [b ? `The index is being updated (${b.done} of ${b.total} changed files done): very new code may be missing.` : '', ix.capped ? 'This folder is larger than the index holds: some files are left out.' : ''].filter(Boolean);
  return { hits: picked, note: notes.join(' ') || undefined };
}

/**
 * The lines of a hit most worth showing: around the first question word, else its start. The best three get 24 lines,
 * the rest four: an agent that searched eight times at once had half the answers cut off by its own limit.
 */
function excerpt(h: Hit & { text: string }, ws: string[], top: boolean): { from: number; body: string } {
  const lines = h.text.split('\n');
  let at = lines.findIndex((l) => ws.some((w) => l.toLowerCase().includes(w)));
  at = at < 0 ? 0 : Math.max(0, at - (top ? 6 : 1));
  const part = lines.slice(at, at + (top ? 24 : 4));
  let body = part.map((l) => (l.length > 220 ? `${l.slice(0, 220)}…` : l)).join('\n');
  const most = top ? 1200 : 300;
  if (body.length > most) body = `${body.slice(0, most)}…`;
  return { from: h.range[0] + at, body };
}

// ── Tools ───────────────────────────────────────────────────────────────────

let cwdOf: (tid: string) => string | null = () => null;
export function init(d: { cwdOf(tid: string): string | null }): void {
  cwdOf = d.cwdOf;
}

type Result = { content: Array<{ type: 'text'; text: string }>; isError?: boolean };
type Reg = (name: string, cfg: { description: string; inputSchema?: z.ZodRawShape; annotations?: { readOnlyHint?: boolean } }, cb: (a: any) => Promise<Result>) => void; // eslint-disable-line @typescript-eslint/no-explicit-any

function defineTools(tid: string, register: Reg): void {
  register(
    'search',
    {
      description: "Find code in this thread's folder by meaning. Describe the behaviour or the idea; get the files and lines that match best, with an excerpt of each.",
      inputSchema: {
        query: z.string().min(3).max(400).describe('What you are looking for, in words'),
        limit: z.number().int().min(1).max(20).optional().describe('How many places, 8 unless set'),
        path: z.string().max(300).optional().describe('Only under this folder, relative to the thread\'s folder'),
      },
      annotations: { readOnlyHint: true },
    },
    async (a: { query: string; limit?: number; path?: string }) => {
      const fail = (t: string): Result => ({ content: [{ type: 'text', text: t }], isError: true });
      if (!mounted()) return fail('Codebase search is off.');
      const t = store.thread(tid);
      if (!t || t.projectId === KIP) return fail('Codebase search is not available here.');
      const cwd = cwdOf(tid);
      if (!cwd) return fail('This thread has no folder.');
      let root: string;
      try {
        root = fs.realpathSync(cwd);
      } catch {
        return fail('This thread\'s folder is gone.');
      }
      try {
        const r = await search(root, a.query, a.limit ?? 8, a.path);
        if (!r.hits.length) return { content: [{ type: 'text', text: r.note ?? 'Nothing matched.' }] };
        const ws = words(a.query);
        const parts = r.hits.map((h, i) => {
          const ex = excerpt(h, ws, i < 3);
          return `${i + 1}. ${h.rel}:${h.range[0]}-${h.range[1]} (match ${h.score.toFixed(2)})\n${ex.body
            .split('\n')
            .map((l, k) => `${ex.from + k}\t${l}`)
            .join('\n')}`;
        });
        return { content: [{ type: 'text', text: `${r.note ? `${r.note}\n\n` : ''}${parts.join('\n\n')}` }] };
      } catch (e) {
        return fail((e as Error).message);
      }
    },
  );
}

type Sdk = typeof import('@anthropic-ai/claude-agent-sdk');
export function sdkServer(sdk: Sdk, tid: string) {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const tools: any[] = [];
  defineTools(tid, (name, cfg, cb) => void tools.push(sdk.tool(name, cfg.description, cfg.inputSchema ?? {}, cb, cfg.annotations ? { annotations: cfg.annotations } : undefined)));
  return sdk.createSdkMcpServer({ name: SERVER, version: '1.0.0', instructions: INSTRUCTIONS, alwaysLoad: true, tools });
}

const host = mcphost.threadHost({ name: 'krypt-codesearch', instructions: INSTRUCTIONS, on: mounted, define: defineTools });
export const warm = host.warm;
export const endRun = host.endRun;
export const stop = host.stop;
export function forAcp(tid: string): mcphost.AcpServer | null {
  const t = store.thread(tid);
  if (!t || t.projectId === KIP) return null;
  return host.forAcp(tid, SERVER);
}

// ── For the Plugins page ────────────────────────────────────────────────────

/** Every index on disk, with what is being built now. */
export function state(): CodeIndexState[] {
  const dir = path.join(app.getPath('userData'), 'codeindex');
  const out: CodeIndexState[] = [];
  let keys: string[] = [];
  try {
    keys = fs.readdirSync(dir);
  } catch {
    // none
  }
  for (const key of keys) {
    const live = loaded.get(key);
    try {
      const st = fs.statSync(path.join(dir, key, 'vectors.bin'));
      const meta = JSON.parse(fs.readFileSync(path.join(dir, key, 'meta.json'), 'utf8')) as { root: string; model: string; builtAt: number; capped?: boolean; files: unknown[] };
      out.push({ key, root: meta.root, model: meta.model, files: meta.files.length, bytes: st.size, builtAt: meta.builtAt, capped: !!meta.capped, building: live?.building, error: live?.error });
    } catch {
      if (live) out.push({ key, root: live.root, model: live.model, files: live.files.size, bytes: 0, builtAt: 0, capped: live.capped, building: live.building, error: live.error });
    }
  }
  for (const [key, live] of loaded) if (!keys.includes(key) && (live.job || live.error)) out.push({ key, root: live.root, model: live.model, files: live.files.size, bytes: 0, builtAt: 0, capped: live.capped, building: live.building, error: live.error });
  return out.sort((a, b) => b.builtAt - a.builtAt);
}

/** Build or update a project's index now (from the window). */
export function build(root: string): void {
  try {
    void refresh(load(fs.realpathSync(root)));
  } catch {
    // a folder that is gone
  }
}

export function drop(key: string): void {
  if (!/^[0-9a-f]{16}$/.test(key)) return;
  const live = loaded.get(key);
  if (live?.job) return;
  loaded.delete(key);
  fs.rmSync(dirOf(key), { recursive: true, force: true });
}

/** Have the person's Ollama pull the embedding model, on their press in Plugins. */
export async function pull(onPercent: (n: number) => void): Promise<void> {
  let r: Response;
  try {
    r = await fetch(`${base()}/api/pull`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ model: model(), stream: true }) });
  } catch {
    throw new Error('Ollama is not running. Open it, then press again.');
  }
  if (!r.ok || !r.body) throw new Error(`Ollama answered ${r.status}`);
  let rest = '';
  let ok = false;
  let shown = -1;
  const text = new TextDecoder();
  for await (const b of r.body as unknown as AsyncIterable<Uint8Array>) {
    const lines = (rest + text.decode(b, { stream: true })).split('\n');
    rest = lines.pop() ?? '';
    for (const l of lines) {
      if (!l.trim()) continue;
      const j = JSON.parse(l) as { status?: string; error?: string; total?: number; completed?: number };
      if (j.error) throw new Error(j.error);
      if (j.status === 'success') ok = true;
      const pct = j.total ? Math.floor(((j.completed ?? 0) / j.total) * 100) : -1;
      if (pct > shown) onPercent((shown = pct));
    }
  }
  if (!ok) throw new Error('Ollama stopped before the model was there. Press again: it carries on where it was.');
}

/** Whether the embedding server answers and has the model. Looks only. */
export async function check(): Promise<Array<{ label: string; ok: boolean; note?: string; advisory?: boolean }>> {
  const m = model();
  try {
    const r = await fetch(`${base()}/api/tags`, { signal: AbortSignal.timeout(4000) });
    // Only Ollama lists models here: LM Studio says 200 to any path.
    const pulled = r.ok ? ((await r.json().catch(() => null)) as { models?: Array<{ name: string }> } | null)?.models : undefined;
    if (Array.isArray(pulled)) {
      const names = pulled.map((x) => x.name);
      const has = names.some((n) => n === m || n.startsWith(`${m}:`));
      return [
        { label: 'Ollama', ok: true, note: `Answers on 127.0.0.1:${port()}.` },
        { label: `Model ${m}`, ok: has, note: has ? 'Pulled.' : `Not pulled yet. In a terminal: ollama pull ${m}` },
      ];
    }
    const o = await fetch(`${base()}/v1/models`, { signal: AbortSignal.timeout(4000) });
    if (o.ok) {
      const names = (((await o.json()) as { data?: Array<{ id: string }> }).data ?? []).map((x) => x.id);
      const has = names.some((n) => n === m || n.includes(m));
      return [
        { label: 'Embedding server', ok: true, note: `An OpenAI-style server answers on 127.0.0.1:${port()}.` },
        { label: `Model ${m}`, ok: has, note: has ? 'Loaded.' : 'Not listed. Load an embedding model in that server and put its name in the model box.' },
      ];
    }
  } catch {
    // nothing there
  }
  return [{ label: 'Embedding server', ok: false, note: `Nothing answers on 127.0.0.1:${port()}. Install and start Ollama, or start LM Studio's server and set its port.` }];
}
