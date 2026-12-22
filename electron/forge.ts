import type { GitlabState, PullRequestCheck, PullRequestNote, PullRequestWatch } from '../shared/types';
import * as secrets from './secrets';
import * as store from './store';
import { testEnv } from './testenv';
import { getJson, githubToken } from './triggers';

// Where a branch's pull request lives: GitHub, or GitLab (gitlab.com, or the person's own GitLab named in Plugins).
// prwatch.ts holds what PR Watch does; this file holds what each host is asked and how its answers are read into one
// shape. Everything a host says is other people's text: prwatch fences it before an agent reads it.
//
// GitLab's calls and field names were read on its own API pages on 2026-12-19 (merge_requests, discussions,
// merge_request_approvals, jobs, users, rest/authentication). Two things were not on those pages and are marked below:
// a diff note's `position` fields, and making a draft, which here is GitLab's "Draft:" title prefix.

type Json = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

/** A pull request (GitHub) or merge request (GitLab) as its host has it now. */
export interface Pull {
  number: number;
  url: string;
  title: string;
  state: PullRequestWatch['state'];
  draft: boolean;
  author: string;
  head: string;
  base: string;
  sha: string;
  conflicts: boolean;
  commits?: number;
  files?: number;
  additions?: number;
  deletions?: number;
  /** GitLab: the pipeline of the newest commit, where its jobs are read from. */
  pipeline?: number;
}

export interface Note {
  id: string;
  text: string;
  /** Who wrote it, and when: the agent's own comments (posted during its turn) are not news to it. */
  login: string;
  at: number;
  /** The parts `text` is made of, for the Pull request view and "Ask the agent". `body` is cut like `text` is. */
  kind: PullRequestNote['kind'];
  body: string;
  bot: boolean;
  verdict?: PullRequestNote['verdict'];
  path?: string;
  line?: number;
  outdated?: boolean;
  url?: string;
  /** A comment on a line: the end of the diff it was written on. */
  hunk?: string;
}

export interface Ci {
  state: NonNullable<PullRequestWatch['checks']>;
  failed: string[];
  list: PullRequestCheck[];
}

export interface Forge {
  /** "GitHub" or "GitLab", and what each calls the thing: "pull request #12", "merge request !12". */
  name: string;
  pull: string;
  ref(n: number): string;
  /** The newest pull request for a branch, an open one first. */
  find(repo: string, branch: string): Promise<Pull | null>;
  get(repo: string, number: number): Promise<Pull>;
  defaultBranch(repo: string): Promise<string>;
  open(repo: string, o: { title: string; body: string; head: string; base: string; draft: boolean }): Promise<void>;
  /** Reviews that say something. `all` adds approvals, which PR Watch has no reason to wake the agent for. */
  reviews(repo: string, pull: Pick<Pull, 'number' | 'url'>, all: boolean): Promise<Note[]>;
  comments(repo: string, pull: Pick<Pull, 'number' | 'url'>): Promise<Note[]>;
  ci(repo: string, pull: Pick<Pull, 'sha' | 'pipeline'>): Promise<Ci>;
  /** The login the token belongs to. null when the host won't say: then nothing is filtered. */
  me(): Promise<string | null>;
}

const BODY_MAX = 4000;
const BOT_BODY_MAX = 1200;
const cut = (text: unknown, bot: boolean, url?: string): string => {
  const s = String(text ?? '').trim();
  const max = bot ? BOT_BODY_MAX : BODY_MAX;
  return s.length > max ? `${s.slice(0, max)}… (cut: ${s.length - max} more characters${url ? ` at ${url}` : ''})` : s;
};
const link = (u: unknown): string | undefined => (typeof u === 'string' && u ? u : undefined);
const count = (n: unknown): number | undefined => (typeof n === 'number' ? n : undefined);
const words = (...parts: unknown[]): string | undefined => parts.filter((x) => typeof x === 'string' && x.trim()).join(': ').slice(0, 200) || undefined;

// Only an answer is kept: a lookup that failed (offline, a timeout, a 5xx) is asked again next time, or one bad moment
// would turn the own-comment filter off until the app restarts.
const logins = new Map<string, string | null>();
async function login(key: string, ask: () => Promise<unknown>): Promise<string | null> {
  if (logins.has(key)) return logins.get(key)!;
  let v: string | null = null;
  try {
    v = String((await ask()) ?? '') || null;
  } catch {
    return null; // no filter this time
  }
  logins.set(key, v);
  return v;
}

/**
 * Every page of a list, oldest first, up to PAGES of them: both hosts list comments oldest first, so one page of 100
 * would never show what came after. The next page comes from `Link: rel="next"` (both hosts) or GitLab's `X-Next-Page`,
 * and only from the first page's own origin, so the token goes nowhere else. Errors read like getJson's.
 */
const PAGES = 10;
async function getAll(url: string, headers: Record<string, string>): Promise<Json[]> {
  const origin = new URL(url).origin;
  const out: Json[] = [];
  let next: string | undefined = url;
  for (let i = 0; next && i < PAGES; i++) {
    const at: string = next;
    const r = await fetch(at, { headers, signal: AbortSignal.timeout(20_000) });
    const host = new URL(at).host;
    if (r.status === 401 || r.status === 403) throw new Error(`${host} said ${r.status}: check the token.`);
    if (r.status === 404) throw new Error(`${host} said 404: check the name, and that the token can see it.`);
    if (!r.ok) throw new Error(`${host} said ${r.status}.`);
    const page = (await r.json()) as unknown;
    if (!Array.isArray(page)) throw new Error(`${host} did not send a list.`);
    out.push(...(page as Json[]));
    next = undefined;
    // A GitLab behind a proxy can name another origin in Link: then X-Next-Page, on this page's own address, is used.
    const linked = /<([^>]+)>\s*;\s*rel="next"/.exec(r.headers.get('link') ?? '')?.[1];
    const gl = r.headers.get('x-next-page')?.trim();
    try {
      const u = linked ? new URL(linked, at) : null;
      if (u && u.origin === origin) next = u.toString();
      else if (gl) {
        const p = new URL(at);
        p.searchParams.set('page', gl);
        next = p.toString();
      }
    } catch {
      next = undefined;
    }
  }
  return out;
}

// ── GitHub ───────────────────────────────────────────────────────────────────

const GH = (): string => testEnv('KRYPT_GITHUB_API') || 'https://api.github.com';

async function ghHeaders(): Promise<Record<string, string>> {
  const token = await githubToken();
  if (!token) throw new Error('GitHub is not linked. Link it under Settings, Connectors.');
  return { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json', 'User-Agent': 'krypt-agent', 'X-GitHub-Api-Version': '2022-11-28' };
}

const ghBot = (x: Json): boolean => x.user?.type === 'Bot' || /\[bot\]$/.test(String(x.user?.login ?? ''));
const ghBody = (x: Json): string => cut(x.body, ghBot(x), link(x.html_url));
const ghWho = (x: Json): Pick<Note, 'login' | 'at'> => ({ login: String(x.user?.login ?? ''), at: Date.parse(x.submitted_at ?? x.created_at ?? '') || 0 });
/** The last lines of the diff a line comment sits on: what the reviewer was looking at. */
const ghHunk = (x: Json): string | undefined =>
  String(x.diff_hunk ?? '')
    .split('\n')
    .slice(-6)
    .map((l) => l.slice(0, 300))
    .join('\n')
    .trim() || undefined;

const ghPull = (p: Json): Pull => ({
  number: Number(p.number),
  url: String(p.html_url ?? ''),
  title: String(p.title ?? ''),
  state: p.merged || p.merged_at ? 'merged' : p.state === 'closed' ? 'closed' : 'open',
  draft: !!p.draft,
  author: String(p.user?.login ?? ''),
  head: String(p.head?.ref ?? ''),
  base: String(p.base?.ref ?? ''),
  sha: String(p.head?.sha ?? ''),
  conflicts: p.mergeable === false,
  commits: count(p.commits),
  files: count(p.changed_files),
  additions: count(p.additions),
  deletions: count(p.deletions),
});

const github: Forge = {
  name: 'GitHub',
  pull: 'pull request',
  ref: (n) => `#${n}`,
  async find(repo, branch) {
    const owner = repo.split('/')[0];
    const list = (await getJson(`${GH()}/repos/${repo}/pulls?head=${encodeURIComponent(`${owner}:${branch}`)}&state=all&per_page=5`, await ghHeaders())) as Json[];
    return list[0] ? ghPull(list[0]) : null;
  },
  async get(repo, number) {
    return ghPull((await getJson(`${GH()}/repos/${repo}/pulls/${number}`, await ghHeaders())) as Json);
  },
  async defaultBranch(repo) {
    return String(((await getJson(`${GH()}/repos/${repo}`, await ghHeaders())) as Json).default_branch || 'main');
  },
  async open(repo, o) {
    const r = await fetch(`${GH()}/repos/${repo}/pulls`, {
      method: 'POST',
      headers: { ...(await ghHeaders()), 'Content-Type': 'application/json' },
      body: JSON.stringify({ title: o.title, body: o.body, head: o.head, base: o.base, draft: o.draft }),
      signal: AbortSignal.timeout(20_000),
    });
    if (r.ok) return;
    const j = (await r.json().catch(() => ({}))) as Json;
    const why = [j.message, ...((j.errors as Json[] | undefined) ?? []).map((e) => e.message)].filter(Boolean).join(' ');
    throw new Error(r.status === 403 || r.status === 404 ? `GitHub refused (${r.status}): the token needs permission to write pull requests on ${repo}.` : `GitHub said ${r.status}: ${why || 'no reason given'}`);
  },
  async reviews(repo, pull, all) {
    const list = await getAll(`${GH()}/repos/${repo}/pulls/${pull.number}/reviews?per_page=100`, await ghHeaders());
    return list
      .filter((r) => r.state === 'CHANGES_REQUESTED' || (r.state === 'COMMENTED' && String(r.body ?? '').trim()) || (all && r.state === 'APPROVED'))
      .map((r) => {
        const said = ghBody(r);
        const view = { kind: 'review' as const, body: said, bot: ghBot(r), url: link(r.html_url) };
        if (r.state === 'APPROVED') return { id: `r${r.id}`, text: `${r.user?.login ?? 'Someone'} approved${said ? `: ${said}` : '.'}`, ...ghWho(r), ...view, verdict: 'approved' as const };
        return { id: `r${r.id}`, text: `${r.user?.login ?? 'Someone'} ${r.state === 'CHANGES_REQUESTED' ? 'asked for changes' : 'reviewed'}: ${said || '(no summary)'}`, ...ghWho(r), ...view, verdict: r.state === 'CHANGES_REQUESTED' ? ('changes' as const) : ('commented' as const) };
      });
  },
  async comments(repo, pull) {
    const h = await ghHeaders();
    const [inline, talk] = await Promise.all([
      getAll(`${GH()}/repos/${repo}/pulls/${pull.number}/comments?per_page=100`, h),
      getAll(`${GH()}/repos/${repo}/issues/${pull.number}/comments?per_page=100`, h),
    ]);
    return [
      ...inline.map((c) => ({
        id: `c${c.id}`,
        text: `${c.user?.login ?? 'Someone'} on ${c.path}${c.line ? `:${c.line}` : ''}: ${ghBody(c)}`,
        ...ghWho(c),
        kind: 'line' as const,
        body: ghBody(c),
        bot: ghBot(c),
        path: c.path ? String(c.path) : undefined,
        // GitHub drops `line` once the code under a comment has changed: then it is where the comment was.
        line: Number(c.line ?? c.original_line) || undefined,
        outdated: !c.line,
        url: link(c.html_url),
        hunk: ghHunk(c),
      })),
      ...talk.map((c) => ({ id: `i${c.id}`, text: `${c.user?.login ?? 'Someone'}: ${ghBody(c)}`, ...ghWho(c), kind: 'comment' as const, body: ghBody(c), bot: ghBot(c), url: link(c.html_url) })),
    ];
  },
  /** CI for the head commit: check runs and old-style statuses. */
  async ci(repo, pull) {
    if (!pull.sha) return { state: 'none', failed: [], list: [] };
    const h = await ghHeaders();
    const [runs, status] = await Promise.all([
      getJson(`${GH()}/repos/${repo}/commits/${pull.sha}/check-runs?per_page=100`, h) as Promise<{ check_runs?: Json[] }>,
      getJson(`${GH()}/repos/${repo}/commits/${pull.sha}/status`, h).catch(() => ({ statuses: [] })) as Promise<{ statuses?: Json[] }>,
    ]);
    const checks = runs.check_runs ?? [];
    const statuses = status.statuses ?? [];
    const bad = ['failure', 'timed_out', 'action_required', 'startup_failure'];
    const failed = [
      ...checks.filter((c) => bad.includes(c.conclusion)).map((c) => `${c.name}: ${c.conclusion}${c.output?.title ? ` (${c.output.title})` : ''}${c.output?.summary ? `\n${String(c.output.summary).slice(0, 800)}` : ''}${c.html_url ? `\n${c.html_url}` : ''}`),
      ...statuses.filter((s) => s.state === 'failure' || s.state === 'error').map((s) => `${s.context}: ${s.state}${s.description ? ` (${s.description})` : ''}${s.target_url ? `\n${s.target_url}` : ''}`),
    ];
    // Each one by name, for the Pull request view.
    const list: PullRequestCheck[] = [
      ...checks.map((c) => ({
        name: String(c.name ?? 'check'),
        state: bad.includes(c.conclusion) ? ('failing' as const) : c.status !== 'completed' ? ('pending' as const) : c.conclusion === 'success' ? ('passing' as const) : ('skipped' as const),
        detail: words(c.status === 'completed' ? c.conclusion : c.status, c.output?.title),
        url: link(c.html_url) ?? link(c.details_url),
      })),
      ...statuses.map((s) => ({
        name: String(s.context ?? 'status'),
        state: s.state === 'failure' || s.state === 'error' ? ('failing' as const) : s.state === 'pending' ? ('pending' as const) : ('passing' as const),
        detail: words(s.state, s.description),
        url: link(s.target_url),
      })),
    ];
    if (!checks.length && !statuses.length) return { state: 'none', failed, list };
    if (failed.length) return { state: 'failing', failed, list };
    const waiting = checks.some((c) => c.status !== 'completed') || statuses.some((s) => s.state === 'pending');
    return { state: waiting ? 'pending' : 'passing', failed, list };
  },
  async me() {
    const h = await ghHeaders();
    return login(`gh:${h.Authorization}`, async () => ((await getJson(`${GH()}/user`, h)) as Json).login);
  },
};

// ── GitLab ───────────────────────────────────────────────────────────────────

const COM = 'https://gitlab.com';
/** A token is kept for the site it was typed for, and goes nowhere else. */
const tokenKey = (site: string): string => (site === COM ? 'key:gitlab' : 'key:gitlab-own');
/** A host name and nothing else: "gitlab.example.com", with a port if it has one. */
export const cleanHost = (v: unknown): string => {
  const s = typeof v === 'string' ? v.trim().toLowerCase().replace(/^https?:\/\//, '').replace(/\/.*$/, '') : '';
  return /^[a-z0-9]([a-z0-9.-]{0,251}[a-z0-9])?(:\d{2,5})?$/.test(s) && s.includes('.') && s !== 'gitlab.com' ? s : '';
};
const ownSite = (): string | null => {
  const own = cleanHost(store.settings().gitlabHost);
  return own ? `https://${own}` : null;
};
/** The GitLab sites a token may be sent to: gitlab.com, and the person's own from Plugins, GitLab. Always https. */
function gitlabSites(): string[] {
  const own = ownSite();
  return [COM, ...(own ? [own] : [])];
}
const gitlabApi = (site: string): string => testEnv('KRYPT_GITLAB_API') || `${site}/api/v4`;

/** What the Plugins page shows: which tokens are saved (never the tokens), and the person's own GitLab. */
export function gitlabState(): GitlabState {
  return { com: !!secrets.get(tokenKey(COM)), own: !!secrets.get(tokenKey('own')), host: cleanHost(store.settings().gitlabHost) };
}

/**
 * Save from the window, and only from there: a token for gitlab.com, the person's own GitLab, a token for it. A new
 * host forgets the token of the old one, which was never meant for it.
 */
export function gitlabSet(v: { token?: string | null; host?: string | null; ownToken?: string | null }): GitlabState & { error?: string } {
  let error: string | undefined;
  const word = (t: unknown): string | null => (typeof t === 'string' && t.trim() ? t.trim().slice(0, 400) : null);
  if ('token' in v) secrets.set(tokenKey(COM), word(v.token));
  if ('host' in v) {
    const host = cleanHost(v.host);
    if (v.host && !host) error = v.host.trim().toLowerCase().replace(/^https?:\/\//, '').replace(/\/.*$/, '') === 'gitlab.com' ? 'gitlab.com is always there: use the first box for its token.' : 'That is not a host name. It should look like gitlab.example.com.';
    else if (host !== cleanHost(store.settings().gitlabHost)) {
      store.saveSettings({ gitlabHost: host || undefined });
      secrets.set(tokenKey('own'), null);
    }
  }
  if ('ownToken' in v && !error) {
    if (word(v.ownToken) && !ownSite()) error = 'Name your GitLab first, then add its token.';
    else secrets.set(tokenKey('own'), word(v.ownToken));
  }
  logins.clear();
  return { ...gitlabState(), error };
}

/** For the Plugins page: whether each saved token is accepted, and by whom. */
export async function gitlabCheck(): Promise<Array<{ label: string; ok: boolean; note?: string }>> {
  const sites = gitlabSites().filter((s) => secrets.get(tokenKey(s)));
  if (!sites.length) return [{ label: 'A token', ok: false, note: 'Add a GitLab token under Settings below.' }];
  return Promise.all(
    sites.map(async (site) => {
      const label = site.replace(/^https:\/\//, '');
      try {
        const me = (await getJson(`${gitlabApi(site)}/user`, { 'PRIVATE-TOKEN': secrets.get(tokenKey(site))!, 'User-Agent': 'krypt-agent' })) as Json;
        return { label, ok: true, note: `The token is accepted${me.username ? `: it belongs to ${String(me.username).slice(0, 60)}` : ''}.` };
      } catch (e) {
        return { label, ok: false, note: (e as Error).message.slice(0, 200) };
      }
    }),
  );
}

function glApi(site: string): string {
  if (!gitlabSites().includes(site)) throw new Error(`${site.replace(/^https:\/\//, '')} is not gitlab.com or the GitLab named in Plugins, GitLab.`);
  return gitlabApi(site);
}
function glHeaders(site: string): Record<string, string> {
  if (!store.settings().gitlab) throw new Error('This is on GitLab. Turn on GitLab in Plugins and add a token.');
  const token = secrets.get(tokenKey(site));
  if (!token) throw new Error(`No token for ${site.replace(/^https:\/\//, '')}. Add one in Plugins, GitLab.`);
  return { 'PRIVATE-TOKEN': token, 'User-Agent': 'krypt-agent' };
}

/** The GitLab site a host name belongs to (gitlab.com, or the person's own), or null. */
export function gitlabSite(host: string): string | null {
  const name = (h: string): string => h.toLowerCase().replace(/^https:\/\//, '').replace(/:\d+$/, '');
  return gitlabSites().find((s) => name(s) === name(host)) ?? null;
}
/** One read from a GitLab site's API with the token saved for it: for issues.ts. */
export function gitlabGet(site: string, path: string): Promise<unknown> {
  return getJson(`${glApi(site)}${path}`, glHeaders(site));
}
/** One read from GitHub's API with the person's token: for issues.ts. */
export async function githubGet(path: string): Promise<unknown> {
  return getJson(`${GH()}${path}`, await ghHeaders());
}
export { githubToken };

function gitlab(site: string): Forge {
  // The site comes from the branch's origin, or from a thread's record: either way it is checked against the list
  // again here, so the token never goes to an address the person did not name.
  const api = (): string => glApi(site);
  const headers = (): Record<string, string> => glHeaders(site);
  const project = (repo: string): string => `${api()}/projects/${encodeURIComponent(repo)}`;
  const bot = (u: Json | undefined): boolean => u?.bot === true || /^(project|group)_\d+_bot/.test(String(u?.username ?? ''));
  const pullOf = (m: Json): Pull => {
    const pipe = (m.head_pipeline ?? m.pipeline) as Json | undefined;
    const files = parseInt(String(m.changes_count ?? ''), 10);
    return {
      number: Number(m.iid),
      url: String(m.web_url ?? ''),
      title: String(m.title ?? ''),
      // "opened" and "locked" (a merge in progress) are both still open.
      state: m.state === 'merged' ? 'merged' : m.state === 'closed' ? 'closed' : 'open',
      draft: !!m.draft,
      author: String(m.author?.username ?? ''),
      head: String(m.source_branch ?? ''),
      base: String(m.target_branch ?? ''),
      sha: String(m.sha ?? m.diff_refs?.head_sha ?? ''),
      conflicts: m.has_conflicts === true,
      files: Number.isFinite(files) ? files : undefined,
      pipeline: typeof pipe?.id === 'number' ? pipe.id : undefined,
    };
  };
  return {
    name: 'GitLab',
    pull: 'merge request',
    ref: (n) => `!${n}`,
    async find(repo, branch) {
      const list = (await getJson(`${project(repo)}/merge_requests?source_branch=${encodeURIComponent(branch)}&state=all&per_page=5`, headers())) as Json[];
      const m = list.find((x) => x.state === 'opened') ?? list[0];
      return m ? pullOf(m) : null;
    },
    async get(repo, number) {
      return pullOf((await getJson(`${project(repo)}/merge_requests/${number}`, headers())) as Json);
    },
    async defaultBranch(repo) {
      return String(((await getJson(project(repo), headers())) as Json).default_branch || 'main');
    },
    async open(repo, o) {
      const r = await fetch(`${project(repo)}/merge_requests`, {
        method: 'POST',
        headers: { ...headers(), 'Content-Type': 'application/json' },
        // No draft field on the create call: a title that starts with "Draft:" is how GitLab marks one.
        body: JSON.stringify({ source_branch: o.head, target_branch: o.base, title: o.draft && !/^\s*(\[draft\]|draft:|\(draft\))/i.test(o.title) ? `Draft: ${o.title}` : o.title, description: o.body }),
        signal: AbortSignal.timeout(20_000),
      });
      if (r.ok) return;
      const j = (await r.json().catch(() => ({}))) as Json;
      const said = j.message ?? j.error_description ?? j.error;
      const why = typeof said === 'string' ? said : said ? JSON.stringify(said).slice(0, 300) : '';
      throw new Error(r.status === 401 || r.status === 403 || r.status === 404 ? `GitLab refused (${r.status}): the token needs the api scope and Developer access to ${repo}.` : `GitLab said ${r.status}: ${why || 'no reason given'}`);
    },
    /** GitLab has approvals, not reviews with a verdict and a summary: nothing here wakes an agent. */
    async reviews(repo, pull, all) {
      if (!all) return [];
      const a = (await getJson(`${project(repo)}/merge_requests/${pull.number}/approvals`, headers())) as Json;
      return ((a.approved_by as Json[] | undefined) ?? [])
        .filter((x) => x?.user)
        .map((x) => ({ id: `a${x.user.id}`, text: `${x.user.username ?? 'Someone'} approved.`, login: String(x.user.username ?? ''), at: Date.parse(x.approved_at ?? '') || 0, kind: 'review' as const, body: '', bot: bot(x.user), verdict: 'approved' as const, url: link(pull.url) }));
    },
    async comments(repo, pull) {
      const list = await getAll(`${project(repo)}/merge_requests/${pull.number}/discussions?per_page=100`, headers());
      const out: Note[] = [];
      for (const d of list) {
        for (const n of (d.notes as Json[] | undefined) ?? []) {
          // "changed the description", "added 2 commits": GitLab's own lines, not anyone's comment.
          if (n.system) continue;
          const who = String(n.author?.username ?? '') || 'Someone';
          const url = pull.url ? `${pull.url}#note_${n.id}` : undefined;
          const said = cut(n.body, bot(n.author), url);
          const base = { id: `n${n.id}`, login: String(n.author?.username ?? ''), at: Date.parse(n.created_at ?? '') || 0, body: said, bot: bot(n.author), url };
          // `position` is on a diff note; its field names are from GitLab's examples, not its field table.
          const pos = n.type === 'DiffNote' ? (n.position as Json | undefined) : undefined;
          const path = pos ? String(pos.new_path ?? pos.old_path ?? '') : '';
          const line = pos ? Number(pos.new_line ?? pos.old_line) || undefined : undefined;
          if (path) out.push({ ...base, kind: 'line', text: `${who} on ${path}${line ? `:${line}` : ''}: ${said}`, path, line });
          else out.push({ ...base, kind: 'comment', text: `${who}: ${said}` });
        }
      }
      return out;
    },
    /** The jobs of the newest commit's pipeline. A job that is allowed to fail does not fail the pipeline. */
    async ci(repo, pull) {
      if (!pull.pipeline) return { state: 'none', failed: [], list: [] };
      const jobs = await getAll(`${project(repo)}/pipelines/${pull.pipeline}/jobs?per_page=100`, headers());
      const waiting = ['created', 'pending', 'preparing', 'running', 'scheduled', 'waiting_for_callback', 'waiting_for_resource', 'canceling'];
      const bad = (j: Json): boolean => j.status === 'failed' && !j.allow_failure;
      const failed = jobs.filter(bad).map((j) => `${j.name}${j.stage ? ` (${j.stage})` : ''}: failed${j.failure_reason ? ` (${j.failure_reason})` : ''}${j.web_url ? `\n${j.web_url}` : ''}`);
      const list: PullRequestCheck[] = jobs.map((j) => ({
        name: String(j.name ?? 'job'),
        state: bad(j) ? ('failing' as const) : waiting.includes(j.status) ? ('pending' as const) : j.status === 'success' ? ('passing' as const) : ('skipped' as const),
        detail: words(j.status, j.status === 'failed' ? j.failure_reason : j.stage, j.status === 'failed' && j.allow_failure ? 'allowed to fail' : ''),
        url: link(j.web_url),
      }));
      if (!jobs.length) return { state: 'none', failed, list };
      if (failed.length) return { state: 'failing', failed, list };
      return { state: jobs.some((j) => waiting.includes(j.status)) ? 'pending' : 'passing', failed, list };
    },
    async me() {
      const h = headers();
      return login(`gl:${site}:${h['PRIVATE-TOKEN']}`, async () => ((await getJson(`${api()}/user`, h)) as Json).username);
    },
  };
}

/** The host a watched pull request is on. A record from before GitLab has no host: it is GitHub. */
export function forgeOf(pr: Pick<PullRequestWatch, 'host' | 'site'>): Forge {
  return pr.host === 'gitlab' ? gitlab(pr.site ?? COM) : github;
}
