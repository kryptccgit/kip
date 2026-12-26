import type { LiveState } from '../shared/live';
import { stepsIn, tell } from '../shared/hands';
import path from 'node:path';
import { KIP, type BoardThread, type DockThread, type PhoneThread, type FloatState, type IslandAsk, type IslandState, type IslandThread, type Item, type Task, type ThreadMeta } from '../shared/types';
import { askWords, kipWaits, waitsFirst, WAITS_NOTE } from '../shared/plain';
import { readable } from '../shared/shell';
import { waits } from '../shared/turnend';
import { workflowName } from '../shared/ultra';
import { unmark } from '../shared/unmark';
import { freeWhy, whenText } from '../shared/when';
import * as store from './store';
import { HUBS } from './hubs';
import * as databases from './databases';

// What every thread is doing, in a line each: for the island and for Kip's tools.

/** Set while something is built for outside the computer (the phone page, Telegram): text is cleaned before it is cut, so a key can't leave as a cut-off piece. */
let cleaner: ((s: string) => string) | null = null;
export function cleaned<T>(clean: (s: string) => string, build: () => T): T {
  cleaner = clean;
  try {
    return build();
  } finally {
    cleaner = null;
  }
}
const cut = (s: string, n: number): string => {
  const one = (cleaner ? cleaner(s) : s).replace(/\s+/g, ' ').trim();
  return one.length > n ? `${one.slice(0, n - 1)}…` : one;
};
/** The same for an answer drawn with its lines and lists: line breaks stay. */
const cutText = (s: string, n: number): string => {
  const all = (cleaner ? cleaner(s) : s).trim();
  return all.length > n ? `${all.slice(0, n - 1)}…` : all;
};
const base = (p: unknown): string => (typeof p === 'string' && p ? path.basename(p) : '');

/** A tool call as a few words: "Running npm test", "Editing App.tsx". */
export function toolLine(it: Extract<Item, { kind: 'tool' }>): string {
  const i = it.input ?? {};
  const at = stepsIn(i);
  if (at) return cut(`On your computer: ${at.map(tell).join('; ')}`, 90);
  if (it.title) return cut(it.title, 90);
  const n = it.name;
  if (n === 'Bash' || n === 'PowerShell') return cut(`Running ${String(i.description || '') || readable(i.command)}`, 90);
  if (n === 'Read') return `Reading ${base(i.file_path)}`;
  if (n === 'Edit' || n === 'MultiEdit' || n === 'Write' || n === 'NotebookEdit') return `Editing ${base(i.file_path ?? i.notebook_path)}`;
  if (n === 'Grep' || n === 'Glob') return cut(`Searching for ${String(i.pattern ?? '')}`, 90);
  if (n === 'WebSearch') return cut(`Searching the web: ${String(i.query ?? '')}`, 90);
  if (n === 'WebFetch') return cut(`Reading ${String(i.url ?? 'a page')}`, 90);
  if (n === 'Task' || n === 'Agent') return cut(`Subagent: ${String(i.description ?? '')}`, 90);
  if (n === 'Workflow') return cut(`Workflow: ${workflowName(i) || 'many agents'}`, 90);
  if (n === 'TodoWrite') return 'Updating its todo list';
  if (n === 'mcp__kryptpay__change' || n === 'mcp__kryptpay__get') return cut(`Krypt Pay: ${n.endsWith('get') ? 'GET' : String(i.method ?? '')} ${String(i.path ?? '')}`, 90);
  if (n.startsWith('mcp__databases__')) return cut(databases.line(n, i) ?? n, 90);
  const hub = HUBS.map((h) => h.label(n)).find(Boolean);
  if (hub) {
    const about = [i.site, i.url, i.text, i.title, i.id, i.ref, i.clip_id, i.path].find((v) => typeof v === 'string' || typeof v === 'number');
    return cut(`${hub}${about !== undefined ? ` ${String(about)}` : ''}`, 90);
  }
  const m = /^mcp__(.+?)__(.+)$/.exec(n);
  if (m) return `${m[2].replace(/_/g, ' ')} (${m[1]})`;
  return n;
}

/** A reply's first words for a one-line preview: no Markdown, no list dashes. */
const bare = (s: string): string => unmark(s.slice(0, 600)).replace(/^\s*[-*+]\s+/gm, '');

export interface ThreadState {
  status: 'working' | 'needs' | 'done' | 'failed' | 'idle';
  line: string;
}

/** What a thread that hit a limit says while it waits to carry on by itself. Null: it does not wait. */
function waitLine(t: ThreadMeta | undefined): string | null {
  const w = t?.wait;
  if (!t || !w || !waits(t)) return null;
  const i = w.key?.indexOf('::') ?? -1;
  const on = i < 0 ? t : { ...t, provider: w.key!.slice(0, i), model: w.key!.slice(i + 2), agent: undefined };
  const none = w.free && freeWhy(w.why);
  if (none) return `${none}, tries again ${whenText(w.until)}`;
  return `Waiting for ${w.free ? 'a free model' : agentName(on).trim() || 'its limit'}, carries on ${whenText(w.until)}`;
}

const pending = (it: Item): boolean => (it.kind === 'approval' || it.kind === 'question' || it.kind === 'plan' || it.kind === 'signin' || it.kind === 'checkpoint' || it.kind === 'handover' || it.kind === 'secret') && it.status === 'pending';

/** Whether a thread may be working or waiting for the person. False without reading its transcript from disk. */
export const mayWork = (t: ThreadMeta, running: boolean): boolean => running || waits(t) || store.mayWait(t.id);

export function stateOf(tid: string, running: boolean): ThreadState {
  const items = store.items(tid);
  if (items.some(pending)) return { status: 'needs', line: 'Waiting for you' };
  if (running) {
    for (let i = items.length - 1; i >= 0; i--) {
      const it = items[i];
      if (it.kind === 'user') break;
      if (it.kind === 'tool' && it.status === 'running') return { status: 'working', line: toolLine(it) };
      if (it.kind === 'text' && it.text.trim() && !it.parentToolId) return { status: 'working', line: cut(bare(it.text), 90) };
    }
    return { status: 'working', line: 'Thinking…' };
  }
  const waits = waitLine(store.thread(tid));
  if (waits) return { status: 'working', line: waits };
  const last = [...items].reverse().find((i) => i.kind === 'result' || i.kind === 'user');
  if (last?.kind === 'result') {
    if (!last.ok) return { status: 'failed', line: cut(last.error || 'Stopped with an error', 90) };
    const text = [...items].reverse().find((i) => i.kind === 'text' && !i.parentToolId);
    return { status: 'done', line: text?.kind === 'text' ? cut(bare(text.text), 90) || 'Done' : 'Done' };
  }
  return { status: 'idle', line: '' };
}

/** The agent or model a thread runs on, for people. */
export function agentName(t: ThreadMeta): string {
  const p = store.provider(t.provider ?? 'claude');
  if (!p) return t.model || 'Claude';
  if (p.kind === 'acp') {
    // The model it runs now: Auto moves an agent between its own.
    const o = t.agent?.options.find((x) => x.category === 'model') ?? t.agent?.options.find((x) => x.id === 'model');
    const v = o?.value || t.model;
    return v && v !== 'default' ? `${p.name} ${o?.choices.find((c) => c.value === v)?.name ?? v}` : p.name;
  }
  if (p.kind === 'claude') return t.model.replace(/^claude-/, '').replace(/-(\d)-(\d)$/, ' $1.$2').replace(/-(\d)$/, ' $1').replace(/^./, (c) => c.toUpperCase());
  return `${p.name} ${t.model}`;
}

/** The folder a thread works in. */
export const folderOf = (t: ThreadMeta): string | undefined => t.worktree?.path ?? store.project(t.projectId)?.path;
const projectName = (t: ThreadMeta): string => store.project(t.projectId)?.name ?? '';

export function askOf(t: ThreadMeta, it: Item, clean: (s: string) => string = cleaner ?? ((s) => s)): IslandAsk | null {
  // Asked for every item of a thread, many times a second: the rest is only for the few that wait.
  if ((it as { status?: string }).status !== 'pending') return null;
  // Kip's conversation is titled after its first message, which says nothing about who asks.
  const head = { tid: t.id, itemId: it.id, ...(t.projectId === KIP ? { thread: 'Kip', project: '' } : { thread: t.title, project: projectName(t) }) };
  if (it.kind === 'approval' && it.status === 'pending') {
    const input = it.input ?? {};
    const line = toolLine({ kind: 'tool', id: it.id, name: it.toolName, input, status: 'running' });
    const ask = askWords({ tool: it.toolName, kind: it.toolKind, title: it.title, input, cwd: folderOf(t) }, line, store.automations(), clean, it.toolName === 'mcp__krypt__organize_threads' ? store.threads() : []);
    const s = store.settings();
    if (it.toolName === 'mcp__krypt__create_automation' && (input.mode ? waitsFirst(String(input.mode)) : kipWaits(s))) ask.detail = `${WAITS_NOTE}\n\n${ask.detail ?? ''}`.trim();
    // What a yes loosens, where only the title and the details are shown.
    if (it.toolName.startsWith('mcp__krypt__') && /freer than|more room/.test(it.reason ?? '')) ask.detail = `${it.reason}\n\n${ask.detail ?? ''}`.trim();
    return { ...head, kind: 'approval', ...ask, canAlways: it.canAlways, ...(it.always ? { always: clean(it.always.note) } : {}) };
  }
  if (it.kind === 'question' && it.status === 'pending') return { ...head, kind: 'question', title: cut(it.questions[0]?.question ?? 'It has a question', 140) };
  if (it.kind === 'plan' && it.status === 'pending') return { ...head, kind: 'plan', title: 'Wants you to look at its plan' };
  if (it.kind === 'signin' && it.status === 'pending') return { ...head, kind: 'signin', title: `${it.agent} needs you to sign in` };
  if (it.kind === 'checkpoint' && it.status === 'pending') return { ...head, kind: 'checkpoint', title: it.text };
  if (it.kind === 'handover' && it.status === 'pending') return { ...head, kind: 'handover', title: it.byPerson ? 'You have the browser' : `Needs you in Chrome: ${cut(it.reason, 120)}` };
  // Answered only in the app's own window: everywhere else this is a line to read.
  if (it.kind === 'secret' && it.status === 'pending') return { ...head, kind: 'secret', title: `Asks for a secret (${it.name}). Type it in the app, on this computer.` };
  return null;
}

/** What waits on the person in one thread. */
export const asksOf = (t: ThreadMeta, clean?: (s: string) => string): IslandAsk[] =>
  store.mayWait(t.id) ? store.items(t.id).map((it) => askOf(t, it, clean)).filter((a): a is IslandAsk => !!a) : [];

/** Everything waiting on the person, across threads (the phone page and Telegram). */
export function allAsks(isRunning: (tid: string) => boolean, clean?: (s: string) => string): IslandAsk[] {
  const out: IslandAsk[] = [];
  const now = Date.now();
  for (const t of store.threads()) {
    if (!isRunning(t.id) && now - t.updatedAt > 24 * 3600_000) continue;
    // clean: the command is cleaned before it is cut, so a key can't survive as a cut-off piece.
    out.push(...asksOf(t, clean));
  }
  return out;
}

/** A thread for the phone page: its last messages, each cut short, through `clean` (secrets hidden). */
export function phoneThread(tid: string, running: boolean, clean: (s: string) => string): PhoneThread | null {
  const t = store.thread(tid);
  if (!t || t.side) return null;
  const st = stateOf(tid, running);
  const items: PhoneThread['items'] = [];
  const long = (s: string, n: number): string => (s.length > n ? `${s.slice(0, n)}…` : s);
  for (const it of store.items(tid).slice(-80)) {
    if (it.kind === 'user') items.push({ who: 'you', text: long(clean(it.text), 2000) });
    else if (it.kind === 'text' && !it.parentToolId && it.text.trim()) items.push({ who: 'agent', text: long(clean(it.text), 3000) });
    else if (it.kind === 'tool' && !it.parentToolId) items.push({ who: 'tool', text: clean(`${toolLine(it)}${it.status === 'error' ? ' (failed)' : ''}`) });
    else if (it.kind === 'notice') items.push({ who: 'note', text: long(clean(it.text), 400) });
    else if (it.kind === 'result' && !it.ok) items.push({ who: 'note', text: long(clean(it.error || 'Stopped with an error.'), 400) });
  }
  return { id: t.id, title: clean(t.title), project: t.projectId === KIP ? 'Kip' : projectName(t), agent: agentName(t), status: st.status, line: clean(st.line), items: items.slice(-40) };
}

/** The board: every thread by state, across projects. Threads at work always show; the rest within the span. */
export function board(isRunning: (tid: string) => boolean, days: number): BoardThread[] {
  const since = Date.now() - Math.min(90, Math.max(1, days || 3)) * 86_400_000;
  const out: BoardThread[] = [];
  for (const t of store.threads()) {
    if (t.projectId === KIP || t.side || t.settledAt) continue;
    const running = isRunning(t.id);
    const wait = !running && waits(t) ? t.wait : undefined;
    if (!running && !wait && t.updatedAt < since) continue;
    const st = stateOf(t.id, running);
    if (st.status === 'idle') continue;
    const asks = st.status === 'needs' ? store.items(t.id).map((it) => askOf(t, it)).filter((a): a is IslandAsk => !!a) : [];
    const g = t.goal;
    const from = t.crew ? store.thread(t.crew.lead)?.title : t.startedBy === 'kip' ? 'Kip' : t.startedBy === 'link' ? 'A linked computer' : undefined;
    out.push({
      id: t.id,
      title: t.title,
      project: projectName(t),
      agent: agentName(t),
      status: st.status,
      line: st.line,
      at: t.updatedAt,
      cost: t.costUsd ?? 0,
      unread: t.unread || undefined,
      ask: asks[0],
      asks: asks.length,
      goal: g ? (g.status === 'on' ? `${g.tries}/${g.attempts}` : g.status === 'gaveUp' ? 'not met' : g.status) : undefined,
      ...(wait ? { wait: { until: wait.until, why: wait.why } } : {}),
      ...(from ? { from } : {}),
    });
  }
  return out.sort((a, b) => b.at - a.at).slice(0, 300);
}

const RECENT_MS = 15 * 60_000;
/** A finished thread stays on the dock this long (pinned ones always). */
const DOCK_DONE_MS = 30 * 60_000;
const LIVE_DONE_MS = 5 * 60_000;

/**
 * The dock's tiles: what waits on the person first, then what works, then pinned threads, then what just finished.
 * Pinned ones are always there (ten at most: each is read from disk on every update).
 */
export function dock(isRunning: (tid: string) => boolean): { threads: DockThread[]; asks: IslandAsk[] } {
  const now = Date.now();
  const out: DockThread[] = [];
  const asks: IslandAsk[] = [];
  let pins = 0;
  for (const t of store.threads()) {
    if (t.projectId === KIP || t.side || t.settledAt) continue;
    const running = isRunning(t.id);
    const pinned = !!t.pinned && pins < 10;
    const recent = now - t.updatedAt < DOCK_DONE_MS;
    if (!running && !pinned && !recent) continue;
    if (pinned) pins++;
    const st = stateOf(t.id, running);
    if (st.status === 'idle' && !pinned) continue;
    if (st.status === 'needs') for (const it of store.items(t.id)) {
      const a = askOf(t, it);
      if (a) asks.push(a);
    }
    out.push({ id: t.id, title: t.title, project: projectName(t), agent: agentName(t), status: st.status, line: st.line, at: t.updatedAt, ...(t.pinned ? { pinned: true } : {}), ...(t.unread ? { unread: true } : {}) });
  }
  const rank = (d: DockThread): number => (d.status === 'needs' ? 0 : d.status === 'working' ? 1 : d.pinned ? 2 : 3);
  out.sort((a, b) => rank(a) - rank(b) || b.at - a.at);
  return { threads: out.slice(0, 14), asks: asks.slice(0, 6) };
}
/** What the Live window shows: every thread at work or waiting, Kip and side chats too, and those that ended a moment ago. */
export function live(isRunning: (tid: string) => boolean): LiveState['threads'] {
  const now = Date.now();
  const out: LiveState['threads'] = [];
  for (const t of store.threads()) {
    const running = isRunning(t.id);
    if (!running && (now - t.updatedAt > LIVE_DONE_MS || t.settledAt)) continue;
    const { status } = stateOf(t.id, running);
    if (status === 'idle') continue;
    const kip = t.projectId === KIP;
    out.push({ id: t.id, title: kip ? 'Kip' : t.title, project: kip ? '' : projectName(t), agent: agentName(t), status, at: t.updatedAt, cwd: folderOf(t) });
  }
  const busy = (s: string): number => (s === 'working' || s === 'needs' ? 0 : 1);
  // By name within the busy ones, so a tile keeps its place while they all work.
  return out.sort((a, b) => busy(a.status) - busy(b.status) || (busy(a.status) ? b.at - a.at : a.id.localeCompare(b.id))).slice(0, 12);
}
/** The command center's search: threads by name or project, newest first. Names only, nothing is read from disk. */
export function find(q: string): DockThread[] {
  const want = String(q ?? '').trim().toLowerCase().slice(0, 80);
  if (!want) return [];
  const out: DockThread[] = [];
  for (const t of [...store.threads()].sort((a, b) => b.updatedAt - a.updatedAt)) {
    if (t.projectId === KIP || t.side) continue;
    const project = projectName(t);
    if (!`${t.title} ${project}`.toLowerCase().includes(want)) continue;
    out.push({ id: t.id, title: t.title, project, agent: agentName(t), status: 'idle', line: '', at: t.updatedAt, ...(t.pinned ? { pinned: true } : {}) });
    if (out.length >= 8) break;
  }
  return out;
}
const startOfDay = (): number => {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  return d.getTime();
};

/** The island's view: threads at work or just finished, what waits on the person, and Kip. */
/** The end of the talk with Kip, for his floating head's chat. */
export function kipChat(): FloatState['chat'] {
  const t = store.threads().find((x) => x.projectId === KIP);
  if (!t) return [];
  return store
    .items(t.id)
    .filter((i) => (i.kind === 'user' || (i.kind === 'text' && !i.parentToolId)) && !!i.text.trim())
    .slice(-20)
    .map((i) => ({ id: i.id, me: i.kind === 'user', text: cutText((i as { text: string }).text, i.kind === 'user' ? 600 : 4000) }));
}

export function island(isRunning: (tid: string) => boolean, flash: IslandState['flash'], voiceKey: boolean, tasks: Task[]): Omit<IslandState, 'autoHide' | 'tucked'> {
  const now = Date.now();
  const threads: IslandThread[] = [];
  const asks: IslandAsk[] = [];
  for (const t of store.threads()) {
    const running = isRunning(t.id);
    // Only threads that are open or recent are worth reading from disk.
    if (!running && now - t.updatedAt > RECENT_MS) continue;
    for (const it of store.items(t.id)) {
      const a = askOf(t, it);
      if (a) asks.push(a);
    }
    if (t.projectId === KIP) continue;
    const st = stateOf(t.id, running);
    if (st.status === 'idle') continue;
    threads.push({ id: t.id, title: t.title, project: projectName(t), agent: agentName(t), status: st.status, line: st.line, at: t.updatedAt });
  }
  threads.sort((a, b) => (a.status === 'working' || a.status === 'needs' ? 0 : 1) - (b.status === 'working' || b.status === 'needs' ? 0 : 1) || b.at - a.at);

  const kipThread = store.threads().find((t) => t.projectId === KIP);
  let kip: IslandState['kip'] = { running: false, line: '' };
  if (kipThread) {
    const running = isRunning(kipThread.id);
    const items = store.items(kipThread.id);
    const lastUser = [...items].reverse().find((i) => i.kind === 'user');
    const after = lastUser ? items.slice(items.indexOf(lastUser) + 1) : [];
    const reply = [...after].reverse().find((i) => i.kind === 'text' && !i.parentToolId);
    const st = stateOf(kipThread.id, running);
    kip = {
      tid: kipThread.id,
      running,
      line: running ? st.line : '',
      reply: reply?.kind === 'text' ? cutText(reply.text, 600) : undefined,
      asked: lastUser?.kind === 'user' && now - kipThread.updatedAt < 30 * 60_000 ? cut(lastUser.text, 160) : undefined,
    };
  }

  const autos = store.automations().filter((a) => a.enabled);
  const next = autos.filter((a) => a.nextRun).sort((a, b) => a.nextRun! - b.nextRun!)[0];
  return {
    threads: threads.slice(0, 8),
    asks: asks.slice(0, 6),
    ...(flash && now - flash.at < 8000 ? { flash } : {}),
    kip,
    automations: { on: autos.length, ...(next ? { next: { name: next.name, at: next.nextRun! } } : {}) },
    voiceKey,
    voicePress: store.settings().voiceEnd === 'press',
    // Open ones, and what got done today.
    tasks: tasks.filter((t) => t.status !== 'done' || (t.doneAt ?? 0) > startOfDay()).slice(0, 12),
  };
}
