import { execFile, spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { desktopAccounts, filled, GITHUB_CLIENT_ID, loginOk, repoName, type GitHubCode, type GitHubRepo, type GitHubVia, type GitHubView } from '../shared/github';
import type { Connector, Project } from '../shared/types';
import { NO_GIT, usable } from './git';
import * as secrets from './secrets';
import * as store from './store';
import { testEnv } from './testenv';

// The person's GitHub, linked once and used by everything that needs it: pull requests, issues, automations, opening a
// repository, publishing a plugin, and agents when the person says so. The window only: no agent, Kip, phone or
// automation can link, open a repository or publish. A sign-in another program keeps (GitHub Desktop, git, the GitHub
// CLI) is read when it is needed, only after the person picked it, and never written down here: signing out there ends
// it here. A token never goes to the window, a log or a command line.

const api = (): string => testEnv('KRYPT_GITHUB_API') || 'https://api.github.com';
const web = (): string => testEnv('KRYPT_GITHUB_WEB') || 'https://github.com';
const clientId = (): string => testEnv('KRYPT_GITHUB_CLIENT') || GITHUB_CLIENT_ID;
const TOKEN = 'key:events-github';
const LINK = 'github-link';
const CONNECTOR = 'github-linked';

interface Link {
  via: GitHubVia;
  login: string;
}
function link(): Link | null {
  try {
    const l = JSON.parse(secrets.get(LINK) ?? 'null') as Link | null;
    return l && loginOk(l.login) ? l : null;
  } catch {
    return null;
  }
}

/** Accounts signed in on this computer that `view` found, linked or not. */
const found = new Set<string>();
let onFound: () => void = () => undefined;
export const whenFound = (f: () => void): void => void (onFound = f);
/** The person's GitHub names (streamer mode hides them). */
export const logins = (): string[] => [link()?.login ?? '', ...found];

// ── Reading a sign-in ─────────────────────────────────────────────────────
/** One program's answer, with what it is told on stdin. Never throws: no answer is null. */
const ask = async (exe: string, args: string[], o: { input?: string; env?: Record<string, string> } = {}): Promise<string | null> =>
  exe === 'git' && !(await usable()) ? null : new Promise<string | null>((resolve) => {
    const p = execFile(exe, args, { windowsHide: true, timeout: 20_000, env: { ...process.env, ...o.env } }, (err, out) => resolve(err ? null : String(out)));
    p.stdin?.on('error', () => undefined);
    p.stdin?.end(o.input ?? '');
  });

async function inDesktop(): Promise<string[]> {
  const stand = testEnv('KRYPT_GITHUB_DESKTOP_TEST');
  if (stand !== undefined) return desktopAccounts(stand);
  return process.platform === 'win32' ? desktopAccounts((await ask('cmdkey.exe', ['/list'])) ?? '') : [];
}

// Windows' own call for one named entry of its credential store. The name comes in by the environment.
const READ = `$ErrorActionPreference='Stop'
Add-Type -Namespace Kip -Name Cred -MemberDefinition @'
[StructLayout(LayoutKind.Sequential, CharSet=CharSet.Unicode)] public struct C { public int Flags; public int Type; public string TargetName; public string Comment; public long LastWritten; public int Size; public IntPtr Blob; public int Persist; public int Count; public IntPtr Attributes; public string Alias; public string UserName; }
[DllImport("advapi32.dll", CharSet=CharSet.Unicode, SetLastError=true)] public static extern bool CredReadW(string target, int type, int flags, out IntPtr c);
[DllImport("advapi32.dll")] public static extern void CredFree(IntPtr c);
'@
$p=[IntPtr]::Zero
if(-not [Kip.Cred]::CredReadW($env:KIP_ENTRY,1,0,[ref]$p)){exit 3}
$c=[Runtime.InteropServices.Marshal]::PtrToStructure($p,[type][Kip.Cred+C])
$b=New-Object byte[] $c.Size
[Runtime.InteropServices.Marshal]::Copy($c.Blob,$b,0,$c.Size)
[Kip.Cred]::CredFree($p)
[Console]::Out.Write([Text.Encoding]::UTF8.GetString($b))`;

async function read(via: GitHubVia, login: string): Promise<string | null> {
  if (via === 'token') return secrets.get(TOKEN) ?? null;
  if (via === 'cli') return (await ask('gh', ['auth', 'token']))?.trim() || null;
  // git asks whichever helper the person set up. Told not to open anything: it answers from what is saved, or not at all.
  if (via === 'git') return filled((await ask('git', ['credential', 'fill'], { input: 'protocol=https\nhost=github.com\n\n', env: { GIT_TERMINAL_PROMPT: '0', GCM_INTERACTIVE: 'never', GIT_ASKPASS: '', SSH_ASKPASS: '' } })) ?? '');
  if (testEnv('KRYPT_GITHUB_DESKTOP_TEST') !== undefined) return 'desktop-stand-in';
  if (process.platform !== 'win32' || !loginOk(login)) return null;
  const t = (await ask('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', READ], { env: { KIP_ENTRY: `GitHub - https://api.github.com/${login}` } }))?.trim() ?? '';
  return /^[\x21-\x7e]{10,400}$/.test(t) ? t : null;
}

let held: { key: string; v: string | null; at: number } | null = null;
/** The token to use now: the linked account's, else one saved for automations, else the GitHub CLI's. */
export async function token(): Promise<string | null> {
  const l = link();
  const saved = secrets.get(TOKEN);
  if (!l && saved) return saved;
  const via = l?.via ?? 'cli';
  if (via === 'token') return saved ?? null;
  const key = `${via}:${l?.login ?? ''}`;
  if (held?.key === key && Date.now() - held.at < (held.v ? 10 : 1) * 60_000) return held.v;
  const v = await read(via, l?.login ?? '');
  held = { key, v, at: Date.now() };
  return v;
}

// ── Asking GitHub ─────────────────────────────────────────────────────────
const headers = (t: string): Record<string, string> => ({ Authorization: `Bearer ${t}`, Accept: 'application/vnd.github+json', 'User-Agent': 'krypt-agent', 'X-GitHub-Api-Version': '2022-11-28' });
type Json = Record<string, any>;
class Refused extends Error {
  constructor(
    public status: number,
    text: string,
  ) {
    super(text);
  }
}
async function call(t: string, method: string, at: string, body?: unknown): Promise<any> {
  const r = await fetch(`${api()}${at}`, { method, headers: { ...headers(t), ...(body ? { 'content-type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(30_000), redirect: 'error' });
  const j = (await r.json().catch(() => ({}))) as Json;
  if (r.ok) return j;
  if (r.status === 401) throw new Refused(401, 'GitHub did not accept that sign-in. Sign in again there, then link it again.');
  const why = String(j.message ?? '').replace(/\s+/g, ' ').slice(0, 200);
  throw new Refused(r.status, r.status === 403 || r.status === 404 ? `GitHub said no (${r.status})${why ? `: ${why}` : ''}. This sign-in may not be allowed to do that.` : `GitHub answered ${r.status}${why ? `: ${why}` : ''}.`);
}
async function mine(): Promise<{ t: string; login: string }> {
  const l = link();
  const t = l ? await token() : null;
  if (!l || !t) throw new Error(l ? 'That GitHub sign-in is gone. Link GitHub again.' : 'Link GitHub first.');
  return { t, login: l.login };
}

// ── Linking ───────────────────────────────────────────────────────────────
export async function view(): Promise<GitHubView> {
  const l = link();
  const desktop = await inDesktop();
  desktop.forEach((d) => found.add(d));
  // Before the answer: the window must know the name is one to hide when it draws it.
  onFound();
  return { login: l?.login, via: l?.via, desktop, canSignIn: !!clientId(), agents: store.connectors().some((c) => c.id === CONNECTOR && c.enabled) };
}

async function keep(via: GitHubVia, t: string, want?: string): Promise<void> {
  const me = (await call(t, 'GET', '/user')) as { login?: unknown };
  if (!loginOk(me.login)) throw new Error('GitHub did not say whose sign-in that is.');
  if (want && want.toLowerCase() !== me.login.toLowerCase()) throw new Error(`That sign-in is ${me.login}, not ${want}.`);
  if (via === 'token') secrets.set(TOKEN, t);
  secrets.set(LINK, JSON.stringify({ via, login: me.login } satisfies Link));
  held = null;
  if (store.connectors().some((c) => c.id === CONNECTOR)) giveAgents(true, t);
}

export async function connect(via: GitHubVia, arg?: string): Promise<GitHubView> {
  if (via === 'token') {
    const t = String(arg ?? '').trim();
    if (!/^[\x21-\x7e]{10,400}$/.test(t)) throw new Error('That does not look like a GitHub token.');
    await keep('token', t);
    return view();
  }
  if (via !== 'desktop' && via !== 'git' && via !== 'cli') throw new Error('Pick how to link it.');
  const login = via === 'desktop' ? (await inDesktop()).find((x) => x === arg) : undefined;
  if (via === 'desktop' && !login) throw new Error('GitHub Desktop is not signed in to that account here.');
  const t = await read(via, login ?? '');
  if (!t) throw new Error(via === 'git' ? 'git has no GitHub sign-in saved on this computer.' : via === 'cli' ? 'The GitHub CLI is not signed in here, or not installed.' : "GitHub Desktop's sign-in could not be read. Open GitHub Desktop and check that it is signed in.");
  await keep(via, t, login);
  return view();
}

export function unlink(): void {
  secrets.set(LINK, null);
  secrets.set(TOKEN, null);
  held = null;
  waiting = 0;
  giveAgents(false);
}

/** The GitHub connector for agents, with this sign-in. Off until the person turns it on. True when something changed. */
function giveAgents(on: boolean, t?: string): boolean {
  const rest = store.connectors().filter((c) => c.id !== CONNECTOR);
  if (!on && rest.length === store.connectors().length) return false;
  const c: Connector = { id: CONNECTOR, name: 'github', type: 'http', url: 'https://api.githubcopilot.com/mcp/', headers: { Authorization: `Bearer ${t}` }, enabled: true, preset: 'github' };
  store.saveConnectors(on && t ? [...rest, c] : rest);
  return true;
}
/** Agents have the linked account. */
export const on = (): boolean => store.connectors().some((c) => c.id === CONNECTOR && c.enabled);
/** For the Plugins page: a look at what is linked, nothing asked of GitHub. */
export const check = (): Array<{ label: string; ok: boolean; note?: string }> => {
  const l = link();
  return [{ label: 'GitHub linked', ok: !!l, note: l ? l.login : 'Pick a sign-in, or paste a token.' }];
};
export async function agents(on: boolean): Promise<GitHubView> {
  if (on && store.connectors().some((c) => c.id !== CONNECTOR && c.name.toLowerCase() === 'github')) throw new Error('There is a GitHub connector already, under Connectors. Agents use that one.');
  giveAgents(on, on ? (await mine()).t : undefined);
  return view();
}

// ── Signing in on github.com (the device flow) ────────────────────────────
/** Which sign-in is being waited for. A newer one, a cancel or an unlink ends the older wait. */
let waiting = 0;
export const cancel = (): void => void (waiting = 0);
async function form(at: string, body: Record<string, string>): Promise<Json> {
  const r = await fetch(`${web()}${at}`, { method: 'POST', headers: { Accept: 'application/json', 'content-type': 'application/x-www-form-urlencoded', 'User-Agent': 'krypt-agent' }, body: new URLSearchParams(body).toString(), signal: AbortSignal.timeout(20_000), redirect: 'error' });
  if (!r.ok) throw new Error(`GitHub answered ${r.status}.`);
  return (await r.json()) as Json;
}
export async function signIn(done: (r: { ok: boolean; error?: string }) => void): Promise<GitHubCode> {
  if (!clientId()) throw new Error('This build cannot open the GitHub sign-in.');
  const j = await form('/login/device/code', { client_id: clientId(), scope: 'repo workflow read:org' });
  if (!j.device_code || !/^[A-Z0-9-]{4,20}$/.test(String(j.user_code))) throw new Error('GitHub did not give a code. Try again.');
  const mineNow = (waiting = Date.now());
  const until = Date.now() + Math.min(Number(j.expires_in) || 900, 900) * 1000;
  let every = Math.max(Number(j.interval) || 5, testEnv('KRYPT_GITHUB_WEB') ? 0.3 : 5) * 1000;
  void (async () => {
    while (waiting === mineNow && Date.now() < until) {
      await new Promise((r) => setTimeout(r, every));
      if (waiting !== mineNow) return;
      const a = await form('/login/oauth/access_token', { client_id: clientId(), device_code: String(j.device_code), grant_type: 'urn:ietf:params:oauth:grant-type:device_code' }).catch(() => ({ error: 'authorization_pending' }) as Json);
      if (waiting !== mineNow) return;
      if (a.access_token) return keep('token', String(a.access_token)).then(() => done({ ok: true }), (e: Error) => done({ ok: false, error: e.message }));
      if (a.error === 'slow_down') every += 5000;
      else if (a.error !== 'authorization_pending') return done({ ok: false, error: a.error === 'access_denied' ? 'You pressed Cancel on GitHub.' : a.error === 'expired_token' ? 'That code ran out. Try again.' : 'GitHub turned the sign-in down. Try again.' });
    }
    if (waiting === mineNow) done({ ok: false, error: 'That code ran out. Try again.' });
  })();
  return { code: String(j.user_code), url: 'https://github.com/login/device' };
}

// ── Opening a repository ──────────────────────────────────────────────────
export async function repos(): Promise<GitHubRepo[]> {
  const { t } = await mine();
  const out: GitHubRepo[] = [];
  for (let page = 1; page <= 5; page++) {
    const l = (await call(t, 'GET', `/user/repos?sort=pushed&per_page=100&page=${page}`)) as Json[];
    if (!Array.isArray(l)) break;
    out.push(...l.filter((r) => repoName(r.full_name)).map((r) => ({ name: String(r.full_name), about: String(r.description ?? '').replace(/\s+/g, ' ').slice(0, 200), private: !!r.private, pushed: String(r.pushed_at ?? '') })));
    if (l.length < 100) break;
  }
  return out;
}

/** A copy of one repository in the app's Projects folder, opened as a project. One that is there already is opened as it is. */
export async function open(name: string): Promise<Project> {
  if (!repoName(name)) throw new Error('That is not a repository.');
  const { t } = await mine();
  const from = testEnv('KRYPT_GITHUB_CLONE') ? `${testEnv('KRYPT_GITHUB_CLONE')}/${name}` : `https://github.com/${name}.git`;
  const root = store.newFolderRoot();
  const [owner, short] = name.split('/');
  let dir = path.join(root, short);
  if (fs.existsSync(dir)) {
    const at = (await ask('git', ['-C', dir, 'remote', 'get-url', 'origin']))?.trim().replace(/\.git$/, '').toLowerCase() ?? '';
    if (at.endsWith(`/${name.toLowerCase()}`) || at.endsWith(`:${name.toLowerCase()}`)) return store.addProject(dir);
    dir = path.join(root, `${short}-${owner}`);
    if (fs.existsSync(dir)) throw new Error(`There is already a folder called ${short}-${owner}. Open that one, or move it first.`);
  }
  fs.mkdirSync(root, { recursive: true });
  // The sign-in goes by the environment, for github.com only, and is not kept in the copy.
  const env = { ...process.env, GIT_TERMINAL_PROMPT: '0', GCM_INTERACTIVE: 'never', GIT_CONFIG_COUNT: '1', GIT_CONFIG_KEY_0: 'http.https://github.com/.extraheader', GIT_CONFIG_VALUE_0: `AUTHORIZATION: basic ${Buffer.from(`x-access-token:${t}`).toString('base64')}` };
  const failed = !(await usable()) ? NO_GIT : await new Promise<string | null>((resolve) => {
    const p = spawn('git', ['clone', '--', from, dir], { windowsHide: true, env, stdio: ['ignore', 'ignore', 'pipe'] });
    let err = '';
    p.stderr.on('data', (d) => (err = (err + String(d)).slice(-2000)));
    p.on('error', () => resolve(NO_GIT));
    p.on('close', (c) => resolve(c === 0 ? null : (err.split('\n').map((l) => l.trim()).filter((l) => /^(fatal|error|remote):/i.test(l)).pop() ?? 'git stopped.').slice(0, 200)));
  });
  if (failed) throw new Error(`Could not get ${name}: ${failed}`);
  return store.addProject(dir);
}

// ── Publishing ────────────────────────────────────────────────────────────
/**
 * Put files in a public repository of the person's, and give it a topic. A new repository, or one of theirs that has
 * the topic already (an update). Any other repository by that name is left alone.
 */
export async function publish(o: { name: string; about: string; topic: string; message: string; files: Array<{ name: string; data: Buffer }> }): Promise<{ url: string; updated: boolean }> {
  const { t, login } = await mine();
  const full = `${login}/${o.name}`;
  if (!repoName(full)) throw new Error('That name cannot be a repository.');
  const at = `/repos/${full}`;
  let repo = (await call(t, 'GET', at).catch((e: Refused) => {
    if (e.status === 404) return null;
    throw e;
  })) as Json | null;
  const updated = !!repo;
  if (repo && !(repo.topics as string[] | undefined)?.includes(o.topic)) throw new Error(`You already have a repository called ${o.name}, and it is not a plugin. Give the plugin another name.`);
  if (!repo) {
    repo = (await call(t, 'POST', '/user/repos', { name: o.name, description: o.about, private: false, auto_init: true })) as Json;
    // The topic at once: if a later step stops, pressing Publish again finds a repository it knows is the plugin's. Set again below.
    await call(t, 'PUT', `${at}/topics`, { names: [o.topic] }).catch(() => undefined);
  }
  const branch = String(repo.default_branch || 'main');
  // A new repository's first commit can take a moment to be there.
  let head: Json | null = null;
  for (let i = 0; i < 6 && !head; i++) {
    head = (await call(t, 'GET', `${at}/git/ref/heads/${encodeURIComponent(branch)}`).catch(() => null)) as Json | null;
    if (!head) await new Promise((r) => setTimeout(r, 700));
  }
  if (!head) throw new Error(`${full} was made, but GitHub has not got it ready yet. Press Publish again in a minute.`);
  // An update replaces the plugin's own folders and leaves everything else in the repository, and a README or licence
  // that is there, as the person has them.
  const base = (await call(t, 'GET', `${at}/git/commits/${head.object.sha}`)) as Json;
  const there = updated ? (((await call(t, 'GET', `${at}/git/trees/${base.tree.sha}?recursive=1`)) as Json).tree as Json[]).filter((x) => x.type === 'blob').map((x) => String(x.path)) : [];
  const own = (p: string): boolean => /^(skills|agents|\.claude-plugin)\/|^\.mcp\.json$/.test(p);
  // Made by a publish that stopped halfway: the README in it is the empty one GitHub wrote.
  const first = !there.some(own);
  const files = o.files.filter((f) => own(f.name) || !there.includes(f.name) || (first && f.name === 'README.md'));
  const tree: Json[] = there.filter((p) => own(p) && !files.some((f) => f.name === p)).map((p) => ({ path: p, mode: '100644', type: 'blob', sha: null }));
  for (const f of files) tree.push({ path: f.name, mode: '100644', type: 'blob', sha: ((await call(t, 'POST', `${at}/git/blobs`, { content: f.data.toString('base64'), encoding: 'base64' })) as Json).sha });
  await call(t, 'PUT', `${at}/topics`, { names: [...new Set([...((repo.topics as string[] | undefined) ?? []), o.topic])] });
  const made = (await call(t, 'POST', `${at}/git/trees`, { base_tree: base.tree.sha, tree })) as Json;
  const commit = (await call(t, 'POST', `${at}/git/commits`, { message: o.message, tree: made.sha, parents: [head.object.sha] })) as Json;
  await call(t, 'PATCH', `${at}/git/refs/heads/${encodeURIComponent(branch)}`, { sha: commit.sha });
  return { url: `https://github.com/${full}`, updated: updated && !first };
}
