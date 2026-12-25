// An agent's program, fetched and kept by the app, so the person installs nothing and puts nothing on PATH. Today:
// OpenCode and Kilo, from their own releases on GitHub (the files their installers fetch), and Node.js from nodejs.org, for the
// agents that start with npx (Codex, Gemini CLI, Copilot…) on a computer that has none: somebody with only the Codex app
// has no npx. The copies live in the app's own data folder. A Node on PATH is always used first.
//
// The rule this keeps: nothing is fetched by itself. Looking for a release and downloading it both start from a button
// in the window (its own channels: never Kip, an agent, an automation, the phone or the CLI), and the page shows the
// version, the size and where it comes from before the download starts. The release list is read from a fixed
// repository, the file must be on that repository's own release address, and it is kept only when its SHA-256 is the
// one the release states. That check proves the file arrived whole and is the one GitHub lists; it comes from the same
// place as the file, so it is no second opinion on who published it. The requests carry nothing about the person.
// KRYPT_GITHUB_API and KRYPT_NODE_DIST point them at a stand-in (development builds).
import { app, net } from 'electron';
import { execFile } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { AgentProgramState } from '../shared/types';
import { onPath } from './agentpaths';
import { testEnv } from './testenv';

interface Kind {
  /** The agent (provider id) and the command its preset runs. */
  pid: string;
  command: string;
  name: string;
  repo: string;
  /** The release file for this computer, or null when there is none. */
  asset(): string | null;
  /** The program's file name inside the archive. */
  exe(): string;
  /** Not on GitHub: the newest release, and the address its files must start with. */
  newest?(): Promise<Found>;
  home?(): string;
}

const NODE = 'node';
const nodeDist = (): string => (testEnv('KRYPT_NODE_DIST') || 'https://nodejs.org/dist').replace(/\/+$/, '');
const nodeArch = (): string | null => (process.arch === 'x64' || process.arch === 'arm64' ? process.arch : null);
/** nodejs.org's name for this computer's archive, and the key its release list uses for it. */
function nodeFile(): { key: string; end: string } | null {
  const a = nodeArch();
  if (!a) return null;
  if (process.platform === 'win32') return { key: `win-${a}-zip`, end: `win-${a}.zip` };
  if (process.platform === 'darwin') return { key: `osx-${a}-tar`, end: `darwin-${a}.tar.gz` };
  if (process.platform === 'linux') return { key: `linux-${a}`, end: `linux-${a}.tar.gz` };
  return null;
}
/** The newest long-term release: its list names it, its own SHASUMS256.txt gives the file's SHA-256. */
async function nodeNewest(): Promise<Found> {
  const want = nodeFile();
  if (!want) throw new Error('nodejs.org has no file for this computer.');
  const get = async (url: string, init?: RequestInit): Promise<Response> => {
    const r = await net.fetch(url, { cache: 'no-store', signal: AbortSignal.timeout(20_000), ...init });
    if (!r.ok) throw new Error(`nodejs.org answered ${r.status}`);
    return r;
  };
  const list = (await (await get(`${nodeDist()}/index.json`)).json()) as Array<{ version?: string; lts?: unknown; files?: string[] }>;
  const num = (v: string): number => v.split('.').reduce((n, x) => n * 10_000 + Number(x), 0);
  const version = list
    .filter((r) => r.lts && r.files?.includes(want.key))
    .map((r) => String(r.version ?? '').replace(/^v/, ''))
    .filter((v) => VERSION.test(v))
    .sort((a, b) => num(b) - num(a))[0];
  if (!version) throw new Error('nodejs.org lists no long-term release for this computer.');
  const name = `node-v${version}-${want.end}`;
  const sums = await (await get(`${nodeDist()}/v${version}/SHASUMS256.txt`)).text();
  const sha256 = sums.split(/\r?\n/).map((l) => /^([0-9a-f]{64})\s+(\S+)$/i.exec(l)).find((m) => m?.[2] === name)?.[1]?.toLowerCase();
  if (!sha256) throw new Error('The release states no SHA-256 for its file, so Kip Agent will not fetch it.');
  const url = `${nodeDist()}/v${version}/${name}`;
  const size = Number((await get(url, { method: 'HEAD' })).headers.get('content-length')) || 0;
  return { version, size, url, sha256 };
}

const KINDS: Kind[] = [
  {
    pid: NODE,
    command: 'npx',
    name: 'Node.js',
    repo: '',
    asset: () => nodeFile()?.end ?? null,
    exe: () => (process.platform === 'win32' ? 'node.exe' : 'node'),
    newest: nodeNewest,
    home: () => `${nodeDist()}/`,
  },
  {
    pid: 'opencode',
    command: 'opencode',
    name: 'OpenCode',
    repo: 'anomalyco/opencode',
    asset() {
      const arch = process.arch === 'arm64' ? 'arm64' : process.arch === 'x64' ? 'x64' : null;
      if (!arch) return null;
      if (process.platform === 'win32') return `opencode-windows-${arch}.zip`;
      if (process.platform === 'darwin') return `opencode-darwin-${arch}.zip`;
      if (process.platform === 'linux') return `opencode-linux-${arch}.tar.gz`;
      return null;
    },
    exe: () => (process.platform === 'win32' ? 'opencode.exe' : 'opencode'),
  },
  {
    pid: 'kilo',
    command: 'kilo',
    name: 'Kilo',
    repo: 'Kilo-Org/kilocode',
    asset() {
      const arch = process.arch === 'arm64' ? 'arm64' : process.arch === 'x64' ? 'x64' : null;
      if (!arch) return null;
      if (process.platform === 'win32') return `kilo-windows-${arch}.zip`;
      if (process.platform === 'darwin') return `kilo-darwin-${arch}.zip`;
      if (process.platform === 'linux') return `kilo-linux-${arch}.tar.gz`;
      return null;
    },
    exe: () => (process.platform === 'win32' ? 'kilo.exe' : 'kilo'),
  },
];

const kindOf = (pid: string): Kind | undefined => KINDS.find((k) => k.pid === pid);
const api = (): string => testEnv('KRYPT_GITHUB_API') || 'https://api.github.com';
const root = (k: Kind): string => path.join(app.getPath('userData'), 'agent-programs', k.pid);
const VERSION = /^\d{1,4}\.\d{1,4}\.\d{1,4}$/;
const brief = (e: unknown): string => ((e as Error)?.message || String(e)).split('\n')[0].slice(0, 200);

interface Kept {
  version: string;
  /** The program, relative to its version folder. */
  exe: string;
  size: number;
  at: number;
}
interface Found {
  version: string;
  size: number;
  url: string;
  sha256: string;
}
interface Live {
  status: AgentProgramState['status'];
  percent?: number;
  error?: string;
  latest?: Found;
  stop?: AbortController;
}

const live = new Map<string, Live>();
const kept = new Map<string, Kept | null>();
let push: (pid: string, s: AgentProgramState) => void = () => undefined;
let log: (level: 'info' | 'warn', text: string) => void = () => undefined;
let installed: (pid: string) => void = () => undefined;

export function init(o: { push: typeof push; log: typeof log; installed: typeof installed }): void {
  push = o.push;
  log = o.log;
  installed = o.installed;
  // A copy that was running when Remove or a download tried to delete it goes now.
  for (const k of KINDS) sweep(k);
}

/** Delete everything in this kind's folder but the copy current.json names. One still in use stays for the next time. */
function sweep(k: Kind): void {
  const have = readKept(k);
  // A current.json that is there but will not read is not taken as "nothing kept": leave the folder alone.
  if (!have && fs.existsSync(path.join(root(k), 'current.json'))) return;
  let list: string[];
  try {
    list = fs.readdirSync(root(k));
  } catch {
    return;
  }
  for (const f of list) {
    if (have && (f === have.version || f === 'current.json')) continue;
    try { fs.rmSync(path.join(root(k), f), { recursive: true, force: true }); } catch { /* in use */ }
  }
}

function readKept(k: Kind): Kept | null {
  if (kept.has(k.pid)) return kept.get(k.pid) ?? null;
  let v: Kept | null = null;
  try {
    const j = JSON.parse(fs.readFileSync(path.join(root(k), 'current.json'), 'utf8')) as Kept;
    if (VERSION.test(j.version) && typeof j.exe === 'string' && !j.exe.includes('..') && !path.isAbsolute(j.exe)) v = j;
  } catch {
    // Nothing kept.
  }
  kept.set(k.pid, v);
  return v;
}

const from = (k: Kind): string => (k.pid === NODE ? 'nodejs.org' : `github.com/${k.repo}`);

/**
 * The app's own Node.js, when it has one and the computer has no npx of its own: npx's path, and the folder that must be
 * on PATH for what npx starts (its packages run `node` by name).
 */
export function ownNode(): { npx: string; dir: string } | null {
  if (onPath('npx')) return null;
  const node = program(NODE, 'npx');
  if (!node) return null;
  const dir = path.dirname(node);
  return { npx: path.join(dir, process.platform === 'win32' ? 'npx.cmd' : 'npx'), dir };
}

/** What an agent's card is about: its own program, or Node.js for one that starts with npx. */
export const needs = (pid: string, command: string | undefined): string => (command === 'npx' ? NODE : pid);

/** Where the app can fetch this agent's program from, in words; null when it can't. */
export function source(pid: string, command: string | undefined): string | null {
  const k = kindOf(pid);
  return k && command === k.command && k.asset() ? from(k) : null;
}

/** The app's own copy of this agent's program, when it is there and is the file that was unpacked. */
export function program(pid: string, command: string | undefined): string | null {
  const k = kindOf(pid);
  // Only for the preset's own command: a person who typed another command gets that command.
  if (!k || command !== k.command) return null;
  const have = readKept(k);
  if (!have) return null;
  const exe = path.join(root(k), have.version, have.exe);
  try {
    return fs.statSync(exe).size === have.size ? exe : null;
  } catch {
    return null;
  }
}

export function state(pid: string): AgentProgramState {
  const k = kindOf(pid);
  if (!k) return { offered: false, status: 'idle', source: '', name: '' };
  const l = live.get(pid) ?? { status: 'idle' as const };
  const have = readKept(k);
  const running = !!program(pid, k.command);
  return {
    offered: !!k.asset(),
    name: k.name,
    source: from(k),
    ...(k.pid === NODE && !onPath('npx') ? { missing: true } : {}),
    status: l.status,
    ...(l.percent !== undefined ? { percent: l.percent } : {}),
    ...(l.error ? { error: l.error } : {}),
    ...(have && running ? { installed: { version: have.version, at: have.at } } : {}),
    ...(l.latest ? { latest: { version: l.latest.version, size: l.latest.size } } : {}),
  };
}

function set(pid: string, patch: Partial<Live>): AgentProgramState {
  live.set(pid, { ...(live.get(pid) ?? { status: 'idle' }), ...patch });
  const s = state(pid);
  push(pid, s);
  return s;
}

/** Is this the release file's own address? A stand-in's files are taken only from the stand-in. */
function trusted(url: string, k: Kind): boolean {
  if (k.home) return url.startsWith(k.home());
  const test = testEnv('KRYPT_GITHUB_API');
  if (test) return url.startsWith(`${test.replace(/\/+$/, '')}/`);
  return url.startsWith(`https://github.com/${k.repo}/releases/download/`);
}

/** Read the newest release: its version, and this computer's file with its size and SHA-256. Fetches no file. */
export async function check(pid: string): Promise<AgentProgramState> {
  const k = kindOf(pid);
  const name = k?.asset();
  if (!k || !name) return state(pid);
  const now = live.get(pid)?.status;
  if (now === 'checking' || now === 'downloading' || now === 'unpacking') return state(pid);
  set(pid, { status: 'checking', error: undefined });
  try {
    if (k.newest) return set(pid, { status: 'idle', latest: await k.newest() });
    const res = await net.fetch(`${api()}/repos/${k.repo}/releases/latest`, { headers: { accept: 'application/vnd.github+json' }, signal: AbortSignal.timeout(20_000), cache: 'no-store' });
    if (!res.ok) throw new Error(res.status === 403 || res.status === 429 ? 'GitHub is limiting requests from this network. Try again in a while.' : `GitHub answered ${res.status}`);
    const j = (await res.json()) as { tag_name?: string; assets?: Array<{ name?: string; size?: number; digest?: string; browser_download_url?: string }> };
    const version = String(j.tag_name ?? '').replace(/^v/, '');
    const a = (j.assets ?? []).find((x) => x.name === name);
    if (!VERSION.test(version) || !a) throw new Error(`The newest ${k.name} release has no file for this computer (${name}).`);
    const sha = /^sha256:([0-9a-f]{64})$/i.exec(String(a.digest ?? ''))?.[1]?.toLowerCase();
    const url = String(a.browser_download_url ?? '');
    if (!sha) throw new Error('The release states no SHA-256 for its file, so Kip Agent will not fetch it.');
    if (!trusted(url, k)) throw new Error(`That file is not on ${k.name}'s own release page, so Kip Agent will not fetch it.`);
    return set(pid, { status: 'idle', latest: { version, size: Number(a.size) || 0, url, sha256: sha } });
  } catch (e) {
    return set(pid, { status: 'error', error: brief(e) });
  }
}

function unpack(archive: string, into: string): Promise<void> {
  // Windows ships bsdtar, which reads zip; a Mac's tar does too. Named by its full path on Windows, where another tar may be first on PATH.
  const tar = process.platform === 'win32' ? path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'tar.exe') : process.platform === 'darwin' ? '/usr/bin/tar' : 'tar';
  return new Promise((resolve, reject) => {
    execFile(tar, ['-xf', archive, '-C', into], { windowsHide: true, timeout: 300_000 }, (err, _out, stderr) => (err ? reject(new Error(`could not unpack it: ${brief(stderr || err)}`)) : resolve()));
  });
}

function findExe(dir: string, name: string, depth = 0): string | null {
  let list: fs.Dirent[];
  try {
    list = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return null;
  }
  const hit = list.find((e) => e.isFile() && e.name === name);
  if (hit) return path.join(dir, hit.name);
  if (depth >= 3) return null;
  for (const e of list) {
    if (!e.isDirectory()) continue;
    const deeper = findExe(path.join(dir, e.name), name, depth + 1);
    if (deeper) return deeper;
  }
  return null;
}

/** Fetch the release `check` found, verify it, unpack it and make it the copy the agent runs. */
export async function get(pid: string): Promise<AgentProgramState> {
  const k = kindOf(pid);
  const l = live.get(pid);
  const want = l?.latest;
  if (!k || !want || l?.status === 'downloading' || l?.status === 'unpacking' || l?.status === 'checking') return state(pid);
  if (!trusted(want.url, k)) return set(pid, { status: 'error', error: `That file is not on ${k.name}'s own release page, so Kip Agent will not fetch it.` });
  const base = root(k);
  const part = path.join(base, `${want.version}.part`);
  const tmp = path.join(base, `${want.version}.tmp`);
  const dest = path.join(base, want.version);
  const stop = new AbortController();
  set(pid, { status: 'downloading', percent: 0, error: undefined, stop });
  try {
    fs.mkdirSync(base, { recursive: true });
    const res = await net.fetch(want.url, { cache: 'no-store', signal: stop.signal });
    if (!res.ok || !res.body) throw new Error(`${from(k)} answered ${res.status}`);
    const total = Number(res.headers.get('content-length')) || want.size;
    const out = fs.createWriteStream(part);
    // A write that fails (a full disk, a locked file) ends the stream without a 'drain': keep its error and stop waiting.
    let werr: Error | undefined;
    out.on('error', (e) => {
      werr = e;
    });
    // Cancel ends the file too, or a wait on 'drain' would not see it.
    const halt = (): void => {
      out.destroy();
    };
    stop.signal.addEventListener('abort', halt, { once: true });
    const hash = crypto.createHash('sha256');
    const reader = res.body.getReader();
    let got = 0;
    let shown = 0;
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        got += value.byteLength;
        hash.update(value);
        if (!out.write(Buffer.from(value)) && !out.destroyed) {
          await new Promise<void>((r) => {
            const go = (): void => {
              out.off('drain', go);
              out.off('close', go);
              r();
            };
            out.once('drain', go);
            out.once('close', go);
          });
        }
        if (werr || out.destroyed) break;
        const pct = total ? Math.min(99, Math.floor((got / total) * 100)) : 0;
        if (pct !== shown) set(pid, { percent: (shown = pct) });
      }
    } finally {
      stop.signal.removeEventListener('abort', halt);
      if (werr || out.destroyed) void reader.cancel().catch(() => undefined);
      if (!out.destroyed) await new Promise<void>((r) => out.end(() => r()));
      // A destroyed file closes a moment later: wait, so the .part can be deleted below.
      else if (!out.closed) await new Promise<void>((r) => out.once('close', () => r()));
    }
    if (werr) throw werr;
    if (out.destroyed && !out.writableFinished) throw new Error(stop.signal.aborted ? 'cancelled' : 'the file could not be written');
    if (want.size && got !== want.size) throw new Error(`the download stopped early (${got} of ${want.size} bytes)`);
    if (hash.digest('hex') !== want.sha256) throw new Error('the file is not the one the release lists (its SHA-256 differs). Nothing was kept.');
    set(pid, { status: 'unpacking', percent: 100 });
    fs.rmSync(tmp, { recursive: true, force: true });
    fs.mkdirSync(tmp, { recursive: true });
    await unpack(part, tmp);
    const exe = findExe(tmp, k.exe());
    if (!exe) throw new Error(`the release has no ${k.exe()} in it`);
    if (process.platform !== 'win32') fs.chmodSync(exe, 0o755);
    const rel = path.relative(tmp, exe);
    const size = fs.statSync(exe).size;
    fs.rmSync(dest, { recursive: true, force: true });
    fs.renameSync(tmp, dest);
    const now: Kept = { version: want.version, exe: rel, size, at: Date.now() };
    fs.writeFileSync(path.join(base, 'current.json'), JSON.stringify(now));
    kept.set(pid, now);
    fs.rmSync(part, { force: true });
    // Older copies go. One that is running cannot be removed on Windows: it goes the next time.
    for (const f of fs.readdirSync(base)) {
      if (f === want.version || f === 'current.json') continue;
      try { fs.rmSync(path.join(base, f), { recursive: true, force: true }); } catch { /* in use */ }
    }
    log('info', `${k.name} ${want.version} fetched from ${from(k)} and kept in ${dest}`);
    const s = set(pid, { status: 'idle', percent: undefined, stop: undefined });
    installed(pid);
    return s;
  } catch (e) {
    // A file still locked (the antivirus, a full disk) must not leave the status on 'downloading': the next start sweeps it.
    try {
      fs.rmSync(part, { force: true });
      fs.rmSync(tmp, { recursive: true, force: true });
    } catch {
      /* in use */
    }
    if (stop.signal.aborted) return set(pid, { status: 'idle', percent: undefined, stop: undefined });
    log('warn', `${k.name} download failed: ${brief(e)}`);
    return set(pid, { status: 'error', percent: undefined, stop: undefined, error: `Download failed: ${brief(e)}` });
  }
}

export function cancel(pid: string): AgentProgramState {
  live.get(pid)?.stop?.abort();
  return state(pid);
}

/** Remove the app's copy. The agent goes back to the command on PATH. */
export function remove(pid: string): AgentProgramState {
  const k = kindOf(pid);
  if (!k) return state(pid);
  const l = live.get(pid)?.status;
  if (l === 'downloading' || l === 'unpacking') return state(pid);
  try {
    fs.rmSync(path.join(root(k), 'current.json'), { force: true });
    kept.set(pid, null);
    fs.rmSync(root(k), { recursive: true, force: true });
  } catch (e) {
    // A copy still running (its thread's process is being stopped) cannot go on Windows yet. It is no longer the one
    // used: try once more in a few seconds, then at the next start.
    log('warn', `${k.name}: ${brief(e)}`);
    setTimeout(() => {
      const now = live.get(pid)?.status;
      if (now !== 'downloading' && now !== 'unpacking') sweep(k);
    }, 5_000).unref();
  }
  return set(pid, { status: 'idle', error: undefined });
}
