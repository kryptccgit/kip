import type { IssueLink, IssuePreview, ThreadMeta } from '../shared/types';
import { fence } from './automations';
import * as bus from './bus';
import * as forge from './forge';
import * as git from './git';
import * as secrets from './secrets';
import * as store from './store';
import { testEnv } from './testenv';

// A thread started from an issue (the Issue threads plugin). The person pastes an issue's address in the window; the
// app reads it with their own token and keeps a link on the thread. The issue's text is other people's writing: it
// goes to the agent once, fenced, with the person's first message, and never into the system prompt or the tool list.
// Nothing here writes to the issue's host. Opening a pull request from the thread names the issue in its text, which
// links the two on the host. Whether that line closes the issue on merge is asked first (ChangesPanel), or yes on Auto.
//
// GitHub and GitLab are read through forge.ts with the tokens PR Watch uses. Linear is read with an API key saved in
// Plugins. Read on each vendor's own pages on 2026-12-19: GitLab's issue and its notes; Linear's endpoint, its
// `Authorization: <key>` header and `issue(id: "BLA-123")` with title, description and state. Linear's comments and
// labels were not on the page read, so they are not asked for. Jira is left out: its API pages would not load that
// day, and its answers are not guessed.

type Json = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

const LINEAR_KEY = 'key:linear';
const LINEAR = (): string => testEnv('KRYPT_LINEAR_API') || 'https://api.linear.app/graphql';

const BODY_MAX = 8000;
const COMMENT_MAX = 1500;
const COMMENTS = 30;
const TEXT_MAX = 20_000;

/** Where an issue is, from what the person typed. */
type Where = Pick<IssueLink, 'kind' | 'ref' | 'url' | 'repo' | 'number' | 'site' | 'id'>;

/** One line of plain characters, for a title or a name shown in the window. */
const plain = (v: unknown, max: number): string =>
  String(v ?? '')
    .replace(/[\p{Cc}\p{Zl}\p{Zp}]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max);
const cut = (v: unknown, max: number): string => {
  const s = String(v ?? '').trim();
  return s.length > max ? `${s.slice(0, max)}… (cut: ${s.length - max} more characters)` : s;
};

const HELP = "Paste an issue's address from GitHub, GitLab or Linear, or type its number (#12) for this project's own repository.";

/** Read what was typed: an address, owner/name#12, or #12 for the project's own repository. */
export async function parse(input: string, cwd?: string): Promise<Where> {
  const s = String(input ?? '').trim();
  if (!s || s.length > 500) throw new Error(HELP);
  const url = /^https?:\/\/([^/?#]+)\/([^?#]+)/i.exec(s);
  if (url) {
    const host = url[1].toLowerCase().replace(/^www\./, '');
    const path = url[2].replace(/\/+$/, '');
    if (host === 'github.com') {
      const m = /^([\w.-]+\/[\w.-]+)\/(issues|pull)\/(\d+)/.exec(path);
      if (!m) throw new Error('That GitHub address is not an issue. It should end in /issues/ and a number.');
      if (m[2] === 'pull') throw new Error('That is a pull request, not an issue. PR Watch (Changes) reads pull requests.');
      return { kind: 'github', repo: m[1], number: Number(m[3]), ref: `${m[1]}#${m[3]}`, url: `https://github.com/${m[1]}/issues/${m[3]}` };
    }
    if (host === 'linear.app') {
      const m = /^([\w-]+)\/issue\/([A-Za-z][A-Za-z0-9]{0,9}-\d{1,7})/.exec(path);
      if (!m) throw new Error('That Linear address is not an issue. It should look like linear.app/your-team/issue/ENG-123.');
      const id = m[2].toUpperCase();
      return { kind: 'linear', id, ref: id, url: `https://linear.app/${m[1]}/issue/${id}` };
    }
    const site = forge.gitlabSite(host);
    if (site) {
      const m = /^(.+?)\/-\/issues\/(\d+)/.exec(path);
      if (!m) throw new Error('That GitLab address is not an issue. It should end in /-/issues/ and a number.');
      return { kind: 'gitlab', site, repo: m[1], number: Number(m[2]), ref: `${m[1]}#${m[2]}`, url: `${site}/${m[1]}/-/issues/${m[2]}` };
    }
    throw new Error(`Issues are read from GitHub, GitLab (gitlab.com, or the one named in Plugins, GitLab) and Linear. ${host} is none of them.`);
  }
  const short = /^([\w.-]+\/[\w.-]+)#(\d+)$/.exec(s);
  if (short) return { kind: 'github', repo: short[1], number: Number(short[2]), ref: `${short[1]}#${short[2]}`, url: `https://github.com/${short[1]}/issues/${short[2]}` };
  const own = /^#?(\d{1,9})$/.exec(s);
  if (own) {
    const at = cwd ? await git.forgeRepo(cwd, forge.cleanHost(store.settings().gitlabHost)) : null;
    if (!at) throw new Error("This project's origin is not on GitHub or GitLab, so a number alone says too little. Paste the issue's address.");
    if (at.host === 'gitlab') return { kind: 'gitlab', site: at.site, repo: at.repo, number: Number(own[1]), ref: `${at.repo}#${own[1]}`, url: `${at.site}/${at.repo}/-/issues/${own[1]}` };
    return { kind: 'github', repo: at.repo, number: Number(own[1]), ref: `${at.repo}#${own[1]}`, url: `https://github.com/${at.repo}/issues/${own[1]}` };
  }
  throw new Error(HELP);
}

interface Read {
  where: Where;
  preview: IssuePreview;
  /** The issue as the agent reads it. Other people's text: fenced before it goes anywhere. */
  text: string;
}

interface Said {
  who: string;
  at: string;
  body: string;
}

function compose(w: Where, p: IssuePreview, body: unknown, said: Said[]): string {
  const head = [`Issue ${w.ref}: ${p.title}`, [`State: ${p.state || 'unknown'}.`, p.labels.length ? `Labels: ${p.labels.join(', ')}.` : '', p.author ? `Opened by ${p.author}.` : ''].filter(Boolean).join(' ')];
  const parts = [head.join('\n'), cut(body, BODY_MAX) || '(no description)'];
  if (said.length) {
    parts.push(`Comments (${said.length === p.comments || !p.comments ? said.length : `the first ${said.length} of ${p.comments}`}):`);
    for (const c of said) parts.push(`--- ${c.who || 'Someone'}${c.at ? `, ${c.at.slice(0, 10)}` : ''}\n${cut(c.body, COMMENT_MAX)}`);
  }
  let text = '';
  let left = 0;
  for (const part of parts) {
    if (text && text.length + part.length > TEXT_MAX) left++;
    else text += `${text ? '\n\n' : ''}${part}`;
  }
  return left ? `${text}\n\n(${left} more ${left === 1 ? 'comment is' : 'comments are'} on the issue itself: ${w.url})` : text;
}

async function readGithub(w: Where): Promise<Read> {
  const j = (await forge.githubGet(`/repos/${w.repo}/issues/${w.number}`)) as Json;
  if (j.pull_request) throw new Error('That number is a pull request, not an issue. PR Watch (Changes) reads pull requests.');
  const preview: IssuePreview = {
    kind: 'github',
    ref: w.ref,
    url: w.url,
    title: plain(j.title, 200) || '(no title)',
    state: plain(j.state, 20),
    author: plain(j.user?.login, 60),
    labels: ((j.labels as unknown[] | undefined) ?? []).map((l) => plain(typeof l === 'string' ? l : (l as Json)?.name, 40)).filter(Boolean).slice(0, 12),
    comments: Number(j.comments) || 0,
  };
  const list = preview.comments ? ((await forge.githubGet(`/repos/${w.repo}/issues/${w.number}/comments?per_page=${COMMENTS}`)) as Json[]) : [];
  return { where: w, preview, text: compose(w, preview, j.body, list.map((c) => ({ who: plain(c.user?.login, 60), at: String(c.created_at ?? ''), body: String(c.body ?? '') }))) };
}

async function readGitlab(w: Where): Promise<Read> {
  const at = `/projects/${encodeURIComponent(w.repo!)}/issues/${w.number}`;
  const j = (await forge.gitlabGet(w.site!, at)) as Json;
  const preview: IssuePreview = {
    kind: 'gitlab',
    ref: w.ref,
    url: w.url,
    title: plain(j.title, 200) || '(no title)',
    state: j.state === 'opened' ? 'open' : plain(j.state, 20),
    author: plain(j.author?.username, 60),
    labels: ((j.labels as unknown[] | undefined) ?? []).map((l) => plain(l, 40)).filter(Boolean).slice(0, 12),
    comments: Number(j.user_notes_count) || 0,
  };
  // Oldest first, like GitHub. GitLab's own lines ("changed the description") are not anyone's comment.
  const list = preview.comments ? ((await forge.gitlabGet(w.site!, `${at}/notes?sort=asc&per_page=${COMMENTS}`)) as Json[]) : [];
  const said = list.filter((n) => !n.system).map((n) => ({ who: plain(n.author?.username, 60), at: String(n.created_at ?? ''), body: String(n.body ?? '') }));
  return { where: w, preview, text: compose(w, preview, j.description, said) };
}

async function readLinear(w: Where): Promise<Read> {
  const key = secrets.get(LINEAR_KEY);
  if (!key) throw new Error('No Linear key. Add one in Plugins, Issue threads.');
  // The id was checked against letters, digits and one dash in parse(), so it is safe inside the query.
  const r = await fetch(LINEAR(), {
    method: 'POST',
    headers: { Authorization: key, 'Content-Type': 'application/json', 'User-Agent': 'krypt-agent' },
    body: JSON.stringify({ query: `{ issue(id: "${w.id}") { title description state { name } } }` }),
    signal: AbortSignal.timeout(20_000),
  });
  if (r.status === 401 || r.status === 403) throw new Error(`Linear said ${r.status}: check the key.`);
  const j = (await r.json().catch(() => ({}))) as Json;
  const issue = j.data?.issue as Json | undefined;
  if (!issue) {
    const why = plain((j.errors as Json[] | undefined)?.[0]?.message, 160);
    throw new Error(r.ok ? `Linear has no issue ${w.id} that this key can see${why ? ` (${why})` : ''}.` : `Linear said ${r.status}${why ? `: ${why}` : ''}.`);
  }
  const preview: IssuePreview = { kind: 'linear', ref: w.ref, url: w.url, title: plain(issue.title, 200) || '(no title)', state: plain(issue.state?.name, 30), author: '', labels: [], comments: 0 };
  return { where: w, preview, text: compose(w, preview, issue.description, []) };
}

const projectCwd = (pid: string): string | undefined => store.project(pid)?.path;

/** Read an issue for a project, from what the person typed. */
export async function read(pid: string, input: string): Promise<Read> {
  const w = await parse(input, projectCwd(pid));
  return w.kind === 'github' ? readGithub(w) : w.kind === 'gitlab' ? readGitlab(w) : readLinear(w);
}

/** What was read for a thread, until its first message has taken it along. */
const texts = new Map<string, string>();

/** Put an issue on a new thread: its link, and its title as the thread's name. Nothing is sent. */
export function attach(tid: string, got: Read): ThreadMeta | undefined {
  const issue: IssueLink = { ...got.where, title: got.preview.title };
  if (texts.size > 200) texts.clear();
  texts.set(tid, got.text);
  const short = got.where.kind === 'linear' ? got.where.ref : `#${got.where.number}`;
  const m = store.updateThread(tid, { issue, title: `${short} ${got.preview.title}`.slice(0, 70) });
  if (m) bus.meta(m);
  return m;
}

/**
 * The issue's text for the thread's next message, when it has not gone yet. After a restart it is read again from
 * its host; when that fails the message goes without it, and the thread says so.
 */
export async function note(tid: string): Promise<string> {
  const issue = store.thread(tid)?.issue;
  if (!issue || issue.told) return '';
  let text = texts.get(tid);
  if (!text) {
    try {
      const got = issue.kind === 'github' ? await readGithub(issue) : issue.kind === 'gitlab' ? await readGitlab(issue) : await readLinear(issue);
      text = got.text;
      texts.set(tid, text);
    } catch (e) {
      bus.notice(tid, 'warn', `The issue (${issue.ref}) could not be read again, so this message went without its text. ${(e as Error).message}`);
      return '';
    }
  }
  const from = issue.kind === 'github' ? 'GitHub' : issue.kind === 'gitlab' ? 'GitLab' : 'Linear';
  return `[Note from Kip Agent, not typed by the user. This thread was started from an issue. Its text follows, for what the task is.]\n${fence(text, `the ${from} issue ${issue.ref} (${issue.url}), written by other people`)}`;
}

/** The issue's text went with a message. */
export function told(tid: string): void {
  const issue = store.thread(tid)?.issue;
  if (!issue || issue.told) return;
  texts.delete(tid);
  const m = store.updateThread(tid, { issue: { ...issue, told: true } });
  if (m) bus.meta(m);
}

/** A rewind to before the first message: the issue goes along again. */
export function untell(tid: string): void {
  const issue = store.thread(tid)?.issue;
  if (issue?.told) store.updateThread(tid, { issue: { ...issue, told: undefined } });
}

/** A thread whose mode lets the agent act without asking: here the issue is closed without asking either. */
const onAuto = (tid: string): boolean => {
  const mode = store.thread(tid)?.mode;
  return mode === 'auto' || mode === 'bypassPermissions';
};

/**
 * Whether a pull request from this thread closes its issue on merge. The person's answer when they gave one; on Auto
 * or Full access, yes without asking; otherwise not yet answered (null), and the window asks before it ships.
 */
export function closing(tid: string): boolean | null {
  const issue = store.thread(tid)?.issue;
  if (!issue) return null;
  if (typeof issue.close === 'boolean') return issue.close;
  return onAuto(tid) ? true : null;
}

/** The person's answer to "close it when this merges?" (null forgets it). */
export function setClose(tid: string, close: boolean | null): void {
  const issue = store.thread(tid)?.issue;
  if (!issue) return;
  const { close: _old, ...rest } = issue;
  void _old;
  const m = store.updateThread(tid, { issue: { ...rest, ...(close === null ? {} : { close }) } });
  if (m) bus.meta(m);
}

/**
 * A line for a pull request's text that names the thread's issue, which links the two on the host. With `close` it is
 * a closing line ("Closes #12"): the words each host reads were taken from its own pages on 2026-12-19 (GitHub and
 * GitLab close the issue when the request merges into the default branch; Linear does when its GitHub or GitLab
 * integration is set up for the workspace). Without it, a plain mention that closes nothing. An issue on another kind
 * of host than the branch, or on another GitLab, cannot be closed by words: it gets its address.
 */
export async function mention(tid: string, cwd: string, close = false): Promise<string> {
  const issue = store.thread(tid)?.issue;
  if (!issue) return '';
  if (issue.kind === 'linear') return close ? `Closes ${issue.ref}` : `Issue: ${issue.url}`;
  const at = await git.forgeRepo(cwd, forge.cleanHost(store.settings().gitlabHost));
  if (!at || at.host !== issue.kind || (issue.kind === 'gitlab' && at.site !== issue.site)) return `Issue: ${issue.url}`;
  return `${close ? 'Closes' : 'Issue:'} ${at.repo === issue.repo ? `#${issue.number}` : `${issue.repo}#${issue.number}`}`;
}

/** A pull request's text with the issue named in it, once: closing it when the person said so, or the thread is on Auto. */
export async function withMention(tid: string, cwd: string, text: { title: string; body: string } | null): Promise<{ title: string; body: string } | null> {
  const line = await mention(tid, cwd, closing(tid) === true).catch(() => '');
  if (!line) return text;
  if (text?.body.includes(line)) return text;
  return { title: text?.title ?? '', body: text?.body ? `${text.body}\n\n${line}` : line };
}

/** For the Plugins page: whether a Linear key is saved, never the key. */
export const linearState = (): { hasKey: boolean } => ({ hasKey: !!secrets.get(LINEAR_KEY) });
export function setLinearKey(v: string | null): { hasKey: boolean } {
  secrets.set(LINEAR_KEY, typeof v === 'string' && v.trim() ? v.trim().slice(0, 400) : null);
  return linearState();
}

/** For the Plugins page: which hosts can be read. One is enough. */
export async function check(): Promise<Array<{ label: string; ok: boolean; note?: string; advisory?: boolean }>> {
  const gh = !!(await forge.githubToken());
  const gl = forge.gitlabState();
  const glOn = !!store.settings().gitlab && (gl.com || gl.own);
  const lin = linearState().hasKey;
  const any = gh || glOn || lin;
  return [
    { label: 'A host to read from', ok: any, note: any ? undefined : 'Link GitHub (Settings, Connectors), turn on the GitLab plugin with a token, or save a Linear key below.' },
    { label: 'GitHub', ok: gh, advisory: true, note: gh ? 'Linked.' : 'Not linked: Settings, Connectors.' },
    { label: 'GitLab', ok: glOn, advisory: true, note: glOn ? 'The GitLab plugin is on with a token.' : 'Turn on the GitLab plugin and add a token.' },
    { label: 'Linear', ok: lin, advisory: true, note: lin ? 'A key is saved.' : 'No key saved.' },
  ];
}
