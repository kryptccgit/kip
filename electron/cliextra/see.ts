import fs from 'node:fs';
import path from 'node:path';
import { shell } from 'electron';
import { KIP, type DiffScope, type ScopeState, type ThreadMeta } from '../../shared/types';
import { wasteOf } from '../../shared/work';
import { app, mine, slim, str, usage as bad, type Body, type Verbs } from '../cliseat';
import * as exporter from '../exporter';
import * as git from '../git';
import { openExternal } from '../open';
import * as overview from '../overview';
import * as runner from '../runner';
import * as store from '../store';
import * as usage from '../usage';

// The terminal chat: every thread at once, diffs, search, receipts, a thread as a file, and commit, push, pull request.
// All of it is what the window's own buttons do; the questions before anything is changed are asked in the terminal.

const place = (t: ThreadMeta): string => (t.projectId === KIP ? 'Kip' : store.project(t.projectId)?.name ?? '');

/** The thread, or before there is one the folder the person is in. */
function where(b: Body): { t?: ThreadMeta; cwd: string } {
  const t = str(b.thread) ? mine(b) : undefined;
  const cwd = t ? runner.cwdOf(t) ?? '' : str(b.cwd);
  if (!path.isAbsolute(cwd) || !fs.statSync(cwd, { throwIfNoEntry: false })?.isDirectory()) throw bad('The folder is gone.');
  return { t, cwd };
}
const whichOf = (b: Body): DiffScope => (b.which === 'turn' || b.which === 'branch' ? b.which : 'uncommitted');

/** What the branch view of a folder without a thread compares, from its last listing. */
const branchFrom = new Map<string, string | undefined>();
async function scope(b: Body): Promise<ScopeState> {
  const { t, cwd } = where(b);
  const which = whichOf(b);
  if (t) return app().scope(t.id, which);
  if (which === 'turn') return { files: [], against: 'the start of the last turn', note: 'No turn has run here yet.' };
  if (which === 'uncommitted') {
    const st = await git.status(cwd);
    return { files: st.files, against: 'the last commit', note: st.isRepo ? undefined : st.error || 'Not a git repository.' };
  }
  const { from, to: _to, ...view } = await git.scope(cwd, 'branch', {});
  branchFrom.set(cwd, from);
  return view;
}

/** Everything a commit from here needs to know. */
async function shipState(b: Body): Promise<Record<string, unknown>> {
  const { t, cwd } = where(b);
  const st = await git.status(cwd);
  if (!st.isRepo) return { isRepo: false, why: st.error || 'This folder is not a git repository.' };
  const [stay, remotes, up] = await Promise.all([git.needsBranch(cwd), git.git(cwd, ['remote']), git.git(cwd, ['rev-list', '--count', '@{upstream}..HEAD'])]);
  return {
    isRepo: true, branch: st.branch, files: st.files, stay, running: !!t && runner.isRunning(t.id), last: await git.lastSubject(cwd),
    remote: remotes.out.split('\n').some((r) => r.trim() === 'origin'),
    // Null: the branch was never pushed, so there is no number to give.
    ahead: up.code === 0 ? Number(up.out.trim()) : null,
  };
}

export const verbs: Verbs = {
  /** Threads that need the person, then those at work, then what ended in the last day. */
  board() {
    const on = (tid: string): boolean => runner.isRunning(tid);
    const list = overview.board(on, 1).map((x) => ({ id: x.id, title: x.title, folder: x.project, ai: x.agent, state: x.status as string, line: x.line, at: x.at, asks: x.asks, goal: x.goal }));
    // Kip's own talk is not on the app's board. Here it is when it works or waits.
    for (const t of store.threads()) {
      if (t.projectId !== KIP || t.side) continue;
      const s = overview.stateOf(t.id, on(t.id));
      if (s.status === 'needs' || s.status === 'working') list.push({ id: t.id, title: 'Kip', folder: '', ai: overview.agentName(t), state: s.status, line: s.line, at: t.updatedAt, asks: 0, goal: undefined });
    }
    const rank = (s: string): number => (s === 'needs' ? 0 : s === 'working' ? 1 : 2);
    return { threads: list.sort((a, b) => rank(a.state) - rank(b.state) || b.at - a.at).slice(0, 100) };
  },
  /** The end of a thread, and what it waits for with the whole command or edit. */
  peek(b) {
    const t = mine(b);
    const items = store.items(t.id);
    return {
      id: t.id, running: runner.isRunning(t.id), title: t.projectId === KIP ? 'Kip' : t.title,
      items: items.slice(-14).map((it) => slim(t, it)),
      asks: items.filter((it) => 'status' in it && it.status === 'pending' && ['approval', 'question', 'plan', 'checkpoint', 'handover', 'signin', 'secret'].includes(it.kind)).map((it) => slim(t, it)),
    };
  },
  scope,
  async scopediff(b) {
    const { t, cwd } = where(b);
    const which = whichOf(b);
    const file = String(b.file ?? '');
    const status = String(b.status ?? '');
    if (t) return { text: await app().scopeDiff(t.id, which, file, status) };
    if (which === 'uncommitted') return { text: await git.diff(cwd, file, status) };
    const from = branchFrom.get(cwd);
    return { text: from ? await git.scopeDiff(cwd, from, undefined, file, status) : '' };
  },
  async putback(b) {
    const { t, cwd } = where(b);
    if (t) return app().putBack(t.id, whichOf(b), String(b.file ?? ''));
    if (whichOf(b) !== 'uncommitted') return { ok: false, message: 'Only uncommitted work can be put back from here.' };
    return git.discard(cwd, String(b.file ?? ''), { trash: (abs) => shell.trashItem(abs) });
  },
  async findall(b) {
    const hits = await app().search(str(b.q).slice(0, 200));
    return {
      hits: hits.flatMap(({ tid, snippet }) => {
        const t = store.thread(tid);
        return !t || t.side ? [] : [{ id: t.id, title: t.projectId === KIP ? 'Kip' : t.title, folder: place(t), ai: overview.agentName(t), at: t.updatedAt, snippet }];
      }),
    };
  },
  /** The last finished turn and the whole thread, from the usage records. Null where nothing was recorded. */
  async receipt(b) {
    const t = mine(b);
    const items = store.items(t.id);
    let end = items.length - 1;
    while (end >= 0 && items[end].kind !== 'result') end--;
    let from = end - 1;
    while (from >= 0 && items[from].kind !== 'result') from--;
    const last = items[end];
    const part = items.slice(from + 1, Math.max(0, end));
    const r = last ? usage.receipt(t.id, last.id) : null;
    const plan = (await runner.account().catch(() => null))?.via === 'plan';
    return {
      plan, thread: usage.receipt(t.id), turn: r && { ...r, waste: wasteOf(part) },
      result: last?.kind === 'result' ? { ok: last.ok, ms: last.durationMs, tps: last.tps, rough: !!last.tpsRough } : null,
      did: { tools: part.filter((i) => i.kind === 'tool').length, failed: part.filter((i) => i.kind === 'tool' && i.status === 'error').length },
    };
  },
  /** The thread as Markdown, keys and tokens hidden. The terminal writes the file. */
  export(b) {
    const t = mine(b);
    return { title: t.projectId === KIP ? 'Kip' : t.title, text: exporter.markdown(t, store.items(t.id), place(t), { tools: !!b.full }) };
  },
  shipstate: shipState,
  async shipwords(b) {
    const { t } = where(b);
    if (!t) return { text: '', why: 'A draft needs a thread: there is none yet.' };
    return runner.commitMessage(t.id).then((text) => ({ text }), (e: Error) => ({ text: '', why: e.message }));
  },
  async shipbranch(b) {
    const { t, cwd } = where(b);
    if (t && runner.isRunning(t.id)) return { ok: false, message: 'Stop the agent before switching branches.' };
    const name = str(b.name);
    if (!/^[\w][\w./-]*$/.test(name)) return { ok: false, message: 'A branch name has letters, numbers, dashes and slashes.' };
    return git.checkout(cwd, name, true);
  },
  /** Commit all of it, if it is still what the person was shown. */
  async shipcommit(b) {
    const { cwd } = where(b);
    const message = str(b.message);
    if (!message) return { ok: false, message: 'Write a commit message first.' };
    const key = (l: unknown): string => (Array.isArray(l) ? (l as Body[]).map((f) => `${String(f.status)} ${String(f.path)}`).sort().join('\n') : '');
    if (key((await git.status(cwd)).files) !== key(b.files)) return { ok: false, moved: true, message: 'The files changed since they were listed. Look at the list again.' };
    return git.commit(cwd, message);
  },
  shippush: (b) => git.push(where(b).cwd),
  async shippull(b) {
    const { t, cwd } = where(b);
    const stay = await git.needsBranch(cwd);
    if (stay) return { ok: false, message: stay };
    if (t) return app().pull(t.id, cwd, !!b.draft);
    const page = await git.pullRequestUrl(cwd);
    if (page.ok && page.url) await openExternal(page.url);
    return { ok: page.ok, message: page.message };
  },
};
