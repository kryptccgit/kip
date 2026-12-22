import fs from 'node:fs';
import path from 'node:path';
import type { Automation, EventTrigger } from '../shared/types';
import * as automations from './automations';
import * as githubacct from './githubacct';
import * as secrets from './secrets';
import * as store from './store';
import { testEnv } from './testenv';

// Event triggers: automations that start when something happens. GitHub and
// Sentry are polled (no public address needed); file changes come from a
// watcher on the project folder. The first look only notes what is already
// there: only what is new after that starts a run.

const POLL_MS = 2 * 60_000;
const SEEN_KEEP = 300;
const FILE_SETTLE_MS = 4000;
const FILE_COOLDOWN_MS = 60_000;
/** How often a file trigger held back looks whether the hold has lifted. */
const FILE_HELD_MS = 5 * 60_000;
/** Changes that waited out a hold, with the folder busy when it lifted: how soon to look again. */
const FILE_OWED_MS = 60_000;
const IGNORE_DIRS = /(^|[\\/])(\.git|node_modules|dist|dist-electron|build|out|release|\.next|\.cache|\.turbo|coverage|__pycache__|\.venv|target)([\\/]|$)/;

const GITHUB = (): string => testEnv('KRYPT_GITHUB_API') || 'https://api.github.com';
const SENTRY = (host?: string): string => testEnv('KRYPT_SENTRY_API') || (host?.trim() ? host.trim().replace(/\/+$/, '') : 'https://sentry.io');

export interface Deps {
  /** Some thread working in this folder right now (its own edits are not events). */
  busyIn(folder: string): boolean;
  log(level: 'info' | 'warn' | 'error', msg: string): void;
}
let deps: Deps;
let timer: ReturnType<typeof setInterval> | null = null;
const watchers = new Map<string, { key: string; close(): void }>();

export function init(d: Deps): void {
  deps = d;
  timer = setInterval(() => void poll(), POLL_MS);
  timer.unref?.();
  sync();
  setTimeout(() => void poll(), 15_000).unref?.();
}

export function shutdown(): void {
  if (timer) clearInterval(timer);
  timer = null;
  for (const w of watchers.values()) w.close();
  watchers.clear();
}

const active = (): Automation[] => store.automations().filter((a) => a.enabled && a.event);

// ── Keys ──────────────────────────────────────────────────────────────────
export const keyName = (k: 'github' | 'sentry'): string => `key:events-${k}`;
export const hasKey = (k: 'github' | 'sentry'): boolean => !!secrets.get(keyName(k));
export function setKey(k: 'github' | 'sentry', v: string | null): void {
  secrets.set(keyName(k), v?.trim() || null);
}

/** The linked GitHub account's, a saved token, or the GitHub CLI's (githubacct.ts). */
export const githubToken = (): Promise<string | null> => githubacct.token();

export async function getJson(url: string, headers: Record<string, string>): Promise<unknown> {
  const r = await fetch(url, { headers, signal: AbortSignal.timeout(20_000) });
  if (r.status === 401 || r.status === 403) throw new Error(`${new URL(url).host} said ${r.status}: check the token.`);
  if (r.status === 404) throw new Error(`${new URL(url).host} said 404: check the name, and that the token can see it.`);
  if (!r.ok) throw new Error(`${new URL(url).host} said ${r.status}.`);
  return r.json();
}

// ── Polling ───────────────────────────────────────────────────────────────
interface Found {
  id: string;
  text: string;
}

async function githubEvents(ev: Extract<EventTrigger, { kind: 'github' }>, since: number): Promise<Found[]> {
  const repo = ev.repo.trim().replace(/^https?:\/\/github\.com\//, '').replace(/\.git$/, '').replace(/\/+$/, '');
  if (!/^[\w.-]+\/[\w.-]+$/.test(repo)) throw new Error('The repository should look like owner/name.');
  const token = await githubToken();
  if (!token) throw new Error('GitHub is not linked: link it under Settings, Connectors, or add a token here.');
  const h = { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json', 'User-Agent': 'krypt-agent', 'X-GitHub-Api-Version': '2022-11-28' };
  const out: Found[] = [];
  const cut = (s: unknown, n: number): string => {
    const t = String(s ?? '').trim();
    return t.length > n ? `${t.slice(0, n)}…` : t;
  };
  if (ev.on.includes('pr')) {
    const list = (await getJson(`${GITHUB()}/repos/${repo}/pulls?state=open&sort=created&direction=desc&per_page=20`, h)) as Array<Record<string, any>>;
    for (const p of list) {
      if (Date.parse(p.created_at) < since) continue;
      out.push({ id: `pr:${p.number}`, text: `New pull request #${p.number} in ${repo}: ${p.title}\nBy ${p.user?.login ?? 'someone'}, ${p.head?.ref ?? '?'} into ${p.base?.ref ?? '?'}\n${p.html_url}\n\n${cut(p.body, 2000)}` });
    }
  }
  if (ev.on.includes('issue')) {
    const list = (await getJson(`${GITHUB()}/repos/${repo}/issues?state=open&sort=created&direction=desc&per_page=20`, h)) as Array<Record<string, any>>;
    for (const i of list) {
      if (i.pull_request || Date.parse(i.created_at) < since) continue;
      out.push({ id: `issue:${i.number}`, text: `New issue #${i.number} in ${repo}: ${i.title}\nBy ${i.user?.login ?? 'someone'}${i.labels?.length ? `, labels: ${i.labels.map((l: { name: string }) => l.name).join(', ')}` : ''}\n${i.html_url}\n\n${cut(i.body, 2000)}` });
    }
  }
  if (ev.on.includes('ci')) {
    const r = (await getJson(`${GITHUB()}/repos/${repo}/actions/runs?status=failure&per_page=10`, h)) as { workflow_runs?: Array<Record<string, any>> };
    for (const w of r.workflow_runs ?? []) {
      if (Date.parse(w.updated_at) < since) continue;
      out.push({ id: `ci:${w.id}:${w.run_attempt ?? 1}`, text: `A GitHub Actions run failed in ${repo}: ${w.name} (#${w.run_number})\nBranch ${w.head_branch}, commit ${String(w.head_sha ?? '').slice(0, 7)}: ${cut(w.display_title ?? w.head_commit?.message, 200)}\n${w.html_url}\nRead the failed steps' logs with: gh run view ${w.id} --repo ${repo} --log-failed` });
    }
  }
  return out;
}

async function sentryEvents(ev: Extract<EventTrigger, { kind: 'sentry' }>, since: number): Promise<Found[]> {
  const token = secrets.get(keyName('sentry'));
  if (!token) throw new Error('No Sentry token: add an auth token with read access here.');
  if (!ev.org.trim() || !ev.project.trim()) throw new Error('Give the Sentry organization and project slugs.');
  const url = `${SENTRY(ev.host)}/api/0/projects/${encodeURIComponent(ev.org.trim())}/${encodeURIComponent(ev.project.trim())}/issues/?query=is%3Aunresolved&sort=new&limit=25`;
  const list = (await getJson(url, { Authorization: `Bearer ${token}` })) as Array<Record<string, any>>;
  const out: Found[] = [];
  for (const i of list) {
    if (Date.parse(i.firstSeen) < since) continue;
    out.push({ id: `sentry:${i.id}`, text: `New Sentry issue ${i.shortId ?? i.id} in ${ev.project}: ${i.title}\n${i.culprit ? `In ${i.culprit}\n` : ''}${i.count ?? '?'} events, ${i.userCount ?? '?'} users, level ${i.level ?? '?'}\n${i.permalink ?? ''}` });
  }
  return out;
}

let polling = false;
async function poll(): Promise<void> {
  // A file trigger whose folder was missing, or whose watcher stopped, is tried again.
  sync();
  if (polling) return;
  polling = true;
  try {
    for (const a of active()) {
      if (a.event!.kind === 'files') continue;
      await check(a);
    }
  } finally {
    polling = false;
  }
}

/** Look once. Exported for "Check now". */
export async function check(a: Automation): Promise<string | null> {
  const ev = a.event;
  if (!ev || ev.kind === 'files') return null;
  const first = !a.eventState;
  const since = a.eventState?.since ?? Date.now();
  try {
    const found = ev.kind === 'github' ? await githubEvents(ev, first ? 0 : since) : await sentryEvents(ev, first ? 0 : since);
    const seen = new Set(a.eventState?.seen ?? []);
    const fresh = first ? [] : found.filter((f) => !seen.has(f.id));
    // A run still going or about to start, its kept thread in use, its model out, or the spending ceiling reached: leave the new ones unseen, so the next look picks them up.
    const hold = automations.holding(a.id);
    const busy = automations.cannotStart(a.id) || !!hold;
    const handled = busy ? found.filter((f) => !fresh.includes(f)) : found;
    // The first look only learns what is already there.
    const nextSeen = [...handled.map((f) => f.id), ...(a.eventState?.seen ?? [])].filter((v, i, l) => l.indexOf(v) === i).slice(0, SEEN_KEEP);
    const waiting = hold && fresh.length ? `${fresh.length} new, waiting. ${hold}` : '';
    automations.setEventState(a.id, { since: first ? Date.now() : since, seen: nextSeen, error: '', waiting, checked: Date.now() });
    if (fresh.length && !busy) await automations.run(a.id, 'event', fresh.map((f) => f.text).join('\n\n---\n\n'));
    return null;
  } catch (e) {
    const msg = (e as Error).message;
    automations.setEventState(a.id, { error: msg, checked: Date.now() });
    deps.log('warn', `event trigger ${a.name}: ${msg}`);
    return msg;
  }
}

// ── Files ─────────────────────────────────────────────────────────────────
function globRe(pattern: string): RegExp | null {
  const p = pattern.trim();
  if (!p) return null;
  // Windows separators first: names from the watcher are compared with forward slashes.
  const parts = p.split(',').map((x) => x.trim().replace(/\\/g, '/')).filter(Boolean);
  // One pass, so the regex text put out for one token is never rewritten by the next: **/ is zero or more folders, * and ? stay inside one.
  const one = (g: string): string => g.replace(/\*\*\/|\*\*|\*|\?|[.+^${}()|[\]]/g, (m) => (m === '**/' ? '(?:.*/)?' : m === '**' ? '.*' : m === '*' ? '[^/]*' : m === '?' ? '[^/]' : `\\${m}`));
  // A pattern without a slash matches the file name anywhere.
  return new RegExp(`^(?:${parts.map((g) => (g.includes('/') ? one(g) : `(?:.*/)?${one(g)}`)).join('|')})$`, 'i');
}

function folderOf(a: Automation, ev: Extract<EventTrigger, { kind: 'files' }>): string | null {
  const proj = store.project(a.projectId);
  if (!proj) return null;
  const f = ev.folder.trim();
  return f ? (path.isAbsolute(f) ? f : path.join(proj.path, f)) : proj.path;
}

/** Most folders a Linux file trigger watches, one watch each. */
const LINUX_MAX_DIRS = 4000;

/**
 * Linux has no native recursive watch: Node's own walks the whole tree, node_modules and .git included, one watch per entry.
 * So each folder is watched on its own and IGNORE_DIRS (and linked folders) are never walked. Names come back relative to root.
 */
function watchTree(root: string, onName: (rel: string) => void, onError: (e: Error) => void): { close(): void } {
  const subs = new Map<string, fs.FSWatcher>();
  let closed = false;
  const close = (): void => {
    closed = true;
    for (const x of subs.values()) x.close();
    subs.clear();
  };
  const fail = (e: Error): void => {
    if (closed) return;
    close();
    onError(e);
  };
  const add = (sub: string): void => {
    if (closed || subs.has(sub)) return;
    const rel = path.relative(root, sub);
    if (rel && IGNORE_DIRS.test(rel)) return;
    if (subs.size >= LINUX_MAX_DIRS) throw new Error(`Over ${LINUX_MAX_DIRS} folders to watch: pick a smaller folder for this trigger.`);
    let w: fs.FSWatcher;
    try {
      w = fs.watch(sub, (type, name) => {
        if (closed || !name) return;
        if (type === 'rename' && !fs.existsSync(root)) return fail(new Error('The folder was removed.'));
        const full = path.join(sub, String(name));
        onName(path.relative(root, full));
        if (type !== 'rename') return;
        // Made, removed or moved: let go of what was watched there and under it (a folder removed and made again
        // before this runs still holds the old, dead watch), then watch it again if it is a folder now.
        for (const [p, x] of subs) {
          if (p === full || p.startsWith(full + path.sep)) {
            x.close();
            subs.delete(p);
          }
        }
        let isDir = false;
        try {
          isDir = fs.lstatSync(full).isDirectory();
        } catch {
          // Gone.
        }
        if (!isDir) return;
        try {
          add(full);
        } catch (e) {
          fail(e as Error);
        }
      });
    } catch (e) {
      // A subfolder that cannot be read or is already gone is skipped; anything else (out of watches, out of files) stops the trigger.
      if (sub !== root && ['EACCES', 'EPERM', 'ENOENT'].includes((e as NodeJS.ErrnoException).code ?? '')) return;
      throw e;
    }
    w.on('error', (e) => {
      if (sub !== root && !fs.existsSync(sub)) {
        w.close();
        if (subs.get(sub) === w) subs.delete(sub);
        return;
      }
      fail(e);
    });
    subs.set(sub, w);
    let dirs: string[] = [];
    try {
      dirs = fs.readdirSync(sub, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name);
    } catch {
      return;
    }
    for (const d of dirs) add(path.join(sub, d));
  };
  try {
    add(root);
  } catch (e) {
    close();
    throw e;
  }
  return { close };
}

function watchFiles(a: Automation, ev: Extract<EventTrigger, { kind: 'files' }>): { close(): void } | null {
  const dir = folderOf(a, ev);
  if (!dir || !fs.existsSync(dir)) {
    // The poll tries again every 2 minutes: write the line only when it is new.
    const error = `The folder is not there: ${dir ?? '?'}`;
    if (a.eventState?.error !== error) automations.setEventState(a.id, { error });
    return null;
  }
  const re = globRe(ev.pattern ?? '');
  const changed = new Set<string>();
  let settle: ReturnType<typeof setTimeout> | null = null;
  let lastRun = 0;
  // These changes waited out a hold: they are owed a run, so a busy folder delays them instead of dropping them.
  let owed = false;
  const waitingNow = (): boolean => !!store.automations().find((x) => x.id === a.id)?.eventState?.waiting;
  const count = (): string => `${changed.size} changed ${changed.size === 1 ? 'file' : 'files'}`;
  const fire = (): void => {
    settle = null;
    // Its model is out, or the spending ceiling is reached: the changes wait (up to a point) and it looks again later.
    const hold = changed.size ? automations.holding(a.id) : null;
    if (hold) {
      if (changed.size > 2000) {
        // Too many names to keep: the hold is said without a count, and whatever changes next starts the list again.
        changed.clear();
        owed = false;
        if (waitingNow()) automations.setEventState(a.id, { waiting: '' });
        return;
      }
      owed = true;
      automations.setEventState(a.id, { waiting: `${count()}, waiting. ${hold}` });
      settle = setTimeout(fire, FILE_HELD_MS);
      settle.unref?.();
      return;
    }
    const blocked = deps.busyIn(dir) || automations.isLive(a.id) || Date.now() - lastRun < FILE_COOLDOWN_MS;
    if (owed && changed.size && blocked) {
      automations.setEventState(a.id, { waiting: `${count()}, waiting for work in this folder to end.` });
      settle = setTimeout(fire, FILE_OWED_MS);
      settle.unref?.();
      return;
    }
    owed = false;
    if (waitingNow()) automations.setEventState(a.id, { waiting: '' });
    const files = [...changed];
    changed.clear();
    // The agents' own edits are not events; nor is a change during this automation's own run.
    if (!files.length || blocked) return;
    lastRun = Date.now();
    const list = files.slice(0, 40).map((f) => `- ${f}`).join('\n');
    void automations.run(a.id, 'event', `Files changed in ${dir}:\n${list}${files.length > 40 ? `\n…and ${files.length - 40} more` : ''}`);
  };
  const onName = (name: string): void => {
    const rel = name.replace(/\\/g, '/');
    if (IGNORE_DIRS.test(rel) || (re && !re.test(rel))) return;
    // Its own check command writes files too (a report, a build): counted, each run would start the next one.
    if (deps.busyIn(dir) || automations.ownChange(a.id)) return;
    changed.add(rel);
    if (settle) clearTimeout(settle);
    settle = setTimeout(fire, FILE_SETTLE_MS);
  };
  let w: { close(): void };
  const handle = {
    close: (): void => {
      if (settle) clearTimeout(settle);
      w.close();
    },
  };
  // A dead watcher leaves the list, so the next sync (the push below, or the poll) starts a new one when the folder is back.
  const stop = (e: Error): void => {
    handle.close();
    if (watchers.get(a.id)?.close === handle.close) watchers.delete(a.id);
    automations.setEventState(a.id, { error: `Stopped watching ${dir}: ${e.message}` });
  };
  try {
    if (process.platform === 'linux') w = watchTree(dir, onName, stop);
    else {
      const one = fs.watch(dir, { recursive: true }, (_type, name) => {
        if (name) onName(String(name));
      });
      one.on('error', stop);
      w = one;
    }
  } catch (e) {
    const error = `Could not watch ${dir}: ${(e as Error).message}`;
    if (a.eventState?.error !== error) automations.setEventState(a.id, { error });
    return null;
  }
  if (a.eventState?.error || a.eventState?.waiting) automations.setEventState(a.id, { error: '', waiting: '' });
  return handle;
}

/** Start and stop file watchers to match the automations. Call after any change to them. */
export function sync(): void {
  // Setting an automation's event state tells the window, which syncs again: that second call waits for this one,
  // or a missing folder would call itself without end and a cleared error would start a second watcher.
  if (syncing) {
    again = true;
    return;
  }
  syncing = true;
  try {
    for (let i = 0; i < 3; i++) {
      again = false;
      syncOnce();
      if (!again) break;
    }
  } finally {
    syncing = false;
  }
}
let syncing = false;
let again = false;

function syncOnce(): void {
  const want = new Map<string, Automation>();
  for (const a of active()) if (a.event?.kind === 'files') want.set(a.id, a);
  for (const [id, w] of watchers) {
    const a = want.get(id);
    if (!a || w.key !== JSON.stringify([a.event, a.projectId])) {
      w.close();
      watchers.delete(id);
    }
  }
  for (const [id, a] of want) {
    if (watchers.has(id)) continue;
    const w = watchFiles(a, a.event as Extract<EventTrigger, { kind: 'files' }>);
    if (w) watchers.set(id, { key: JSON.stringify([a.event, a.projectId]), close: w.close });
  }
}
