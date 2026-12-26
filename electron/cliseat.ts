import { execFile } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { lineDiff, type DiffLine } from '../shared/linediff';
import { modeRank } from '../shared/agentmodes';
import { accentOf } from '../shared/look';
import { readable } from '../shared/shell';
import { EFFORTS, KIP, MODELS, MODES, type Decision, type DiffScope, type Effort, type Item, type LimitInfo, type OutgoingAttachment, type PermissionMode, type Project, type ScopeState, type ThreadMeta } from '../shared/types';
import * as agentmodels from './agentmodels';
import * as attachments from './attachments';
import { forPerson, placeOf, type Proc } from './cliplace';
import * as kip from './kip';
import * as overview from './overview';
import * as runner from './runner';
import * as store from './store';

// The person at a terminal: what `kip` typed by hand may do and a script may not. That is everything they could press
// in the window for a thread (answer its approvals, any mode, any model, stop, rewind), so who is asking is looked up:
// the program on the other end of the connection and the ones that started it. One that an agent of this app started
// gets no seat, or an agent could approve itself. A shell the person opened in the app's own terminal panel does.
// The seat is a key in memory, never written down. What this can't see: a program that cut itself loose from the agent
// that started it. In a mode that asks, running such a program is itself a command the person was asked about.

export interface Deps {
  /** Start a thread as the person's own: no unattended limits, any mode. */
  start(pid: string, o: { provider: string; model: string; mode: PermissionMode; worktree: boolean; picked?: boolean; named?: boolean }): Promise<ThreadMeta>;
  send(tid: string, text: string, atts: OutgoingAttachment[], how?: 'queue' | 'steer'): Promise<void>;
  decide(tid: string, itemId: string, d: Decision): void;
  /** Stop, as the window's own button does: a goal waits, checks end. */
  halt(tid: string): Promise<void>;
  steerNow(tid: string, id: string): Promise<void>;
  unqueue(tid: string, id: string): void;
  resumeQueue(tid: string): void;
  rename(tid: string, title: string): void;
  kip(): ThreadMeta;
  limits(): Promise<LimitInfo[]>;
  /** The picture on the clipboard, as a PNG, or null. */
  picture(): Promise<Buffer | null>;
  copy(text: string): void;
  project(p: Project): void;
  /** The answer to a fact or a note an agent wants kept. */
  keep(id: string, save: boolean, text?: string): void;
  /** Files the thread changed and their diff, as text. */
  changes(tid: string): Promise<{ files: Array<{ path: string; status: string }>; against: string; note?: string }>;
  diff(tid: string, file: string, status: string): Promise<string>;
  /** The same for any of the three views, and what may be done from them. */
  scope(tid: string, which: DiffScope): Promise<ScopeState>;
  scopeDiff(tid: string, which: DiffScope, file: string, status: string): Promise<string>;
  putBack(tid: string, which: DiffScope, file: string): Promise<{ ok: boolean; message: string }>;
  pull(tid: string, cwd: string, draft: boolean): Promise<{ ok: boolean; message: string }>;
  search(q: string): Promise<Array<{ tid: string; snippet: string }>>;
  /** Processes of the app's agents. */
  agents(): Set<number>;
  /** Shells the person opened in the terminal panel. */
  shells(): Set<number>;
}
export let deps: Deps;
export const init = (d: Deps): void => void (deps = d);
/** What the app does for the chat, for the files in electron/cliextra. */
export const app = (): Deps => deps;

const run = (file: string, args: string[]): Promise<string> =>
  new Promise((resolve) => {
    execFile(file, args, { windowsHide: true, timeout: 20_000, maxBuffer: 16 * 1024 * 1024 }, (_e, out) => resolve(String(out ?? '')));
  });

/** The program on the other end of a loopback connection, by its port. */
async function peer(port: number, own: number): Promise<number | null> {
  if (process.platform === 'win32') {
    for (const l of (await run('netstat.exe', ['-ano', '-p', 'TCP'])).split('\n')) {
      const m = /^\s*TCP\s+127\.0\.0\.1:(\d+)\s+127\.0\.0\.1:(\d+)\s+\S+\s+(\d+)/.exec(l);
      if (m && Number(m[1]) === port && Number(m[2]) === own) return Number(m[3]) || null;
    }
    return null;
  }
  if (process.platform === 'linux') {
    const hex = (n: number): string => n.toString(16).toUpperCase().padStart(4, '0');
    const row = fs.readFileSync('/proc/net/tcp', 'utf8').split('\n').map((l) => l.trim().split(/\s+/)).find((c) => c[1]?.endsWith(`:${hex(port)}`) && c[2]?.endsWith(`:${hex(own)}`));
    if (!row) return null;
    for (const pid of fs.readdirSync('/proc').filter((d) => /^\d+$/.test(d))) {
      try {
        for (const fd of fs.readdirSync(`/proc/${pid}/fd`)) if (fs.readlinkSync(`/proc/${pid}/fd/${fd}`) === `socket:[${row[9]}]`) return Number(pid);
      } catch {
        /* another user's, or gone */
      }
    }
    return null;
  }
  const out = await run('lsof', ['-nP', `-iTCP:${port}`, '-sTCP:ESTABLISHED', '-Fp']);
  return out.split('\n').filter((l) => l.startsWith('p')).map((l) => Number(l.slice(1))).find((p) => p && p !== process.pid) ?? null;
}

async function procs(): Promise<Proc[]> {
  if (process.platform === 'win32') {
    const out = await run('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', "$ErrorActionPreference='SilentlyContinue'; Get-CimInstance Win32_Process -Property ProcessId,ParentProcessId,CreationDate | ForEach-Object { \"$($_.ProcessId) $($_.ParentProcessId) $($_.CreationDate.ToFileTimeUtc())\" }"]);
    return out.split('\n').map((l) => l.trim().split(' ').map(Number)).filter((c) => c[0]).map(([pid, ppid, t]) => ({ pid, ppid, t: t || 0 }));
  }
  return (await run('ps', ['-A', '-o', 'pid=,ppid='])).split('\n').map((l) => l.trim().split(/\s+/).map(Number)).filter((c) => c[0]).map(([pid, ppid]) => ({ pid, ppid }));
}

const seats = new Set<string>();
/** Only names, for the first screen: asked before the seat is there (looking up who asks takes Windows a second). */
const OPEN = new Set(['sit', 'menu', 'skills', 'list']);
export const seated = (key: unknown, verb: string): boolean => OPEN.has(verb) || typeof key === 'string' && seats.has(key);
export async function attach(port: number, own: number): Promise<{ seat: string } | { refused: string }> {
  const [pid, all] = await Promise.all([peer(port, own).catch(() => null), procs()]);
  if (!pid || !all.length) return { refused: 'Kip Agent could not tell which program is asking, so approvals stay in the app.' };
  if (!forPerson(pid, all, deps.shells(), deps.agents(), process.pid)) return { refused: 'An agent started this terminal, so approvals stay with you in the app.' };
  const seat = crypto.randomBytes(24).toString('base64url');
  seats.add(seat);
  return { seat };
}

export type Body = Record<string, unknown>;
/** What the files in electron/cliextra add: verbs the terminal chat may call, all of them behind the seat. */
export type Verbs = Record<string, (b: Body) => unknown>;
const extra: Verbs[] = [];
export function add(v: Verbs): void {
  // Two parts with one name: the later one would never be reached.
  const twice = Object.keys(v).find((k) => extra.some((x) => k in x));
  if (twice) throw new Error(`kip: two parts add "${twice}"`);
  extra.push(v);
}
export const str = (v: unknown): string => (typeof v === 'string' ? v.trim() : '');
export const usage = (msg: string): Error => Object.assign(new Error(msg), { status: 400 });

const RESULT_MAX = 6000;
/** Both ends of a long output: an error is usually at one of them. */
const ends = (s: string): string => (s.length > RESULT_MAX ? `${s.slice(0, RESULT_MAX / 2)}\n… ${s.length - RESULT_MAX} characters left out …\n${s.slice(-RESULT_MAX / 2)}` : s);

/** What an edit changes, from the call itself: known before it runs, so an approval can show it. */
export function editOf(name: string, i: Record<string, unknown>, diffs?: Array<{ path: string; oldText: string | null; newText: string }>): Array<{ path: string; rows: DiffLine[]; add: number; del: number }> {
  const t = (v: unknown): string => (typeof v === 'string' ? v : '');
  const file = t(i.file_path) || t(i.notebook_path) || t(i.path);
  const list = diffs?.length
    ? diffs.map((d) => ({ path: d.path, a: d.oldText ?? '', b: d.newText }))
    : name === 'Write' ? [{ path: file, a: '', b: t(i.content) }]
    : name === 'Edit' ? [{ path: file, a: t(i.old_string), b: t(i.new_string) }]
    : name === 'MultiEdit' && Array.isArray(i.edits) ? (i.edits as Body[]).map((e) => ({ path: file, a: t(e.old_string), b: t(e.new_string) }))
    : name === 'NotebookEdit' ? [{ path: file, a: '', b: t(i.new_source) }]
    : [];
  return list.map((d) => ({ path: d.path, ...lineDiff(d.a, d.b, 200) }));
}

/** A step that only looked at something, by what any agent calls it. */
const lookOf = (it: Extract<Item, { kind: 'tool' }>): 'read' | 'search' | 'web' | undefined =>
  /^(Read|NotebookRead)$/.test(it.name) || it.toolKind === 'read' ? 'read' : /^(Grep|Glob|LS)$/.test(it.name) || it.toolKind === 'search' ? 'search' : /^(WebFetch|WebSearch)$/.test(it.name) || it.toolKind === 'fetch' ? 'web' : undefined;

/** An item as the terminal draws it: no more of it than fits there. */
export function slim(t: ThreadMeta, it: Item): unknown {
  switch (it.kind) {
    case 'user':
      return { kind: 'user', id: it.id, text: it.text, machine: it.machine, files: it.attachments?.map((a) => a.name), routed: it.routed?.label, back: !!(it.checkpoint || it.tree) };
    case 'text':
      return { kind: 'text', id: it.id, text: it.text, sub: !!it.parentToolId };
    case 'thinking':
      return { kind: 'thinking', id: it.id, text: it.text.slice(-4000) };
    case 'tool': {
      const cmd = /^(Bash|PowerShell)$/.test(it.name) || it.toolKind === 'execute' ? readable(it.input?.command, overview.folderOf(t)) : '';
      return {
        kind: 'tool', id: it.id, name: it.name, status: it.status, sub: !!it.parentToolId, parent: it.parentToolId ?? undefined, look: lookOf(it), line: overview.toolLine(it), cmd,
        result: ends(it.result ?? ''), edits: editOf(it.name, it.input ?? {}, it.diffs),
        todos: it.name === 'TodoWrite' && Array.isArray(it.input?.todos) ? (it.input.todos as Body[]).map((x) => ({ text: str(x.content), status: str(x.status) })) : undefined,
      };
    }
    case 'approval': {
      const ask = overview.askOf(t, it, (s) => s);
      const cmd = readable(it.input?.command, overview.folderOf(t));
      return { ...it, input: undefined, title: ask?.title ?? it.title ?? it.toolName, detail: ask && 'detail' in ask ? ask.detail : undefined, cmd, edits: editOf(it.toolName, it.input ?? {}) };
    }
    default:
      return it;
  }
}

const working = (tid: string): boolean => runner.isRunning(tid);

/** The model a thread is on, as people know it. */
function modelName(provider: string, model: string): string {
  const p = store.provider(provider);
  if (!p) return model;
  if (p.kind === 'claude') return MODELS.find((m) => m.id === model)?.label ?? model;
  if (p.kind === 'acp') return agentmodels.known(p.id).find((m) => m.value === model)?.name ?? model;
  return model;
}

function metaOf(t: ThreadMeta): Record<string, unknown> {
  const acp = store.provider(t.provider ?? 'claude')?.kind === 'acp';
  const own = acp ? t.agent?.modes ?? [] : MODES.map((m) => ({ id: m.id as string, name: m.label, description: m.note }));
  const opt = t.agent?.options.find((o) => o.category === 'thought_level' || /effort|reason|think/i.test(o.id));
  const wt = t.worktree;
  return {
    id: t.id, title: t.title, isKip: t.projectId === KIP, provider: t.provider ?? 'claude', model: t.model, auto: !!t.auto,
    ai: store.provider(t.provider ?? 'claude')?.name ?? 'Claude', modelName: modelName(t.provider ?? 'claude', t.model || str(t.agent?.options.find((o) => o.category === 'model')?.value)),
    mode: (acp && t.agent?.mode) || t.mode, modes: own.map((m) => ({ id: m.id, name: m.name, note: m.description, rank: acp ? modeRank(m) : kip.RANK.indexOf(m.id as PermissionMode) })),
    effort: acp ? opt?.value : t.effort, efforts: acp ? opt?.choices.map((c) => ({ id: c.value, name: c.name })) ?? [] : EFFORTS.map((e) => ({ id: e, name: e })), effortId: opt?.id,
    context: t.context ? { used: t.context.used, max: t.context.max, parts: t.context.parts } : undefined, costUsd: t.costUsd,
    commands: t.commands?.map((c) => ({ name: c.name, note: c.description, hint: c.hint })) ?? [],
    cwd: wt?.path ?? store.project(t.projectId)?.path ?? '', branch: wt?.branch, wait: t.wait ? { until: t.wait.until, why: t.wait.why, free: t.wait.free, moved: t.wait.moved } : undefined,
    goal: t.goal ? { text: t.goal.text, check: t.goal.check, attempts: t.goal.attempts, tries: t.goal.tries, status: t.goal.status, note: t.goal.note } : undefined,
    tasks: t.tasks, checking: t.check, compare: t.compare?.id, as: t.template?.name,
    queue: (t.queue ?? []).map((q) => ({ id: q.id, text: q.text })), queuePaused: !!t.queuePaused,
  };
}

/** Threads other than this one that work, or wait for the person. */
function others(tid: string): { working: number; needs: number } {
  const n = { working: 0, needs: 0 };
  for (const t of store.threads()) {
    if (t.id === tid || t.side || t.scan || !working(t.id)) continue;
    n[overview.stateOf(t.id, true).status === 'needs' ? 'needs' : 'working']++;
  }
  return n;
}

export function mine(b: Body): ThreadMeta {
  const id = str(b.thread);
  const t = id ? store.thread(id) ?? (id.length >= 6 ? store.threads().find((x) => x.id.startsWith(id)) : undefined) : undefined;
  if (!t) throw usage('That thread is gone.');
  return t;
}
const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

/**
 * The thread from item `from` on, or its last `tail` items (from a message of the person's on, when there is one among
 * them); `only` one kind. Answers once something differs from `tag` (what the terminal has), or after ten seconds.
 */
async function view(b: Body): Promise<unknown> {
  let from = Math.max(0, Number(b.from) || 0);
  const tail = Number(b.tail) || 0;
  const only = str(b.only);
  if (only) {
    const t = mine(b);
    const items = store.items(t.id);
    return { total: items.length, items: items.filter((it) => it.kind === only).map((it) => slim(t, it)) };
  }
  let before: number | undefined;
  if (tail && !from) {
    const items = store.items(mine(b).id);
    if (items.length > tail) {
      const own = items.findIndex((it, i) => i >= items.length - tail && it.kind === 'user' && !it.machine);
      from = own > 0 ? own : items.length - tail;
      before = items.slice(0, from).filter((it) => it.kind === 'user' && !it.machine).length;
    }
  }
  for (const until = Date.now() + 10_000; ; ) {
    const t = mine(b);
    const items = store.items(t.id);
    const out = { meta: metaOf(t), running: working(t.id), total: items.length, items: items.slice(from).map((it) => slim(t, it)), others: others(t.id) };
    const tag = crypto.createHash('sha1').update(JSON.stringify(out)).digest('base64');
    if (tag !== b.tag || Date.now() > until) return { ...out, tag, before };
    await sleep(out.running ? 60 : 200);
  }
}

/** Every AI that can start a thread, with its models by name. */
function menu(): unknown {
  const s = store.settings();
  return store
    .providers()
    .filter((p) => p.enabled && typeof kip.pickAgent(p.id) !== 'string' && !(p.kind === 'claude' && s.claudeOut))
    .map((p) => ({
      id: p.id, name: p.name, default: p.id === s.defaultProvider,
      models: p.kind === 'claude' ? MODELS.map((m) => ({ id: m.id, name: m.label, note: m.note })) : p.kind === 'acp' ? agentmodels.known(p.id).map((m) => ({ id: m.value, name: m.name, note: m.free ? 'free' : '' })) : (p.models ?? []).map((m) => ({ id: m, name: m, note: '' })),
    }));
}

function folder(cwd: string): { name: string; project: boolean } {
  const p = placeOf(store.projects(), cwd);
  return { name: p && !p.scratch ? p.name : path.basename(cwd) || cwd, project: !!p && !p.scratch };
}

function threadsOf(cwd: string): ThreadMeta[] {
  const p = cwd ? placeOf(store.projects(), cwd) : undefined;
  if (cwd && !p) return [];
  return store
    .threads()
    .filter((t) => t.projectId !== KIP && !t.side && !t.scan && !t.crew && !t.reviewOf && !t.reping && (!p || t.projectId === p.id) && t.title !== 'New thread')
    .sort((x, y) => y.updatedAt - x.updatedAt);
}
const row = (t: ThreadMeta): unknown => ({ id: t.id, title: t.title, ai: overview.agentName(t), at: t.updatedAt, folder: store.project(t.projectId)?.name ?? '', state: working(t.id) ? overview.stateOf(t.id, true).status : '' });

export async function handle(cmd: string, b: Body, version: string): Promise<unknown> {
  switch (cmd) {
    case 'sit': {
      const cwd = str(b.cwd);
      const s = store.settings();
      const who = kip.pickAgent(str(b.agent) || undefined, str(b.model) || undefined);
      if (typeof who === 'string' && (str(b.agent) || str(b.model))) throw usage(who);
      const mode = str(b.mode) || s.defaultMode;
      if (!MODES.some((m) => m.id === mode)) throw usage('mode is ask, edit, auto, plan or full.');
      const pick = typeof who === 'string' ? null : { ...who, ai: store.provider(who.provider)?.name ?? '', modelName: modelName(who.provider, who.model) };
      return { version, folder: folder(cwd), pick, why: typeof who === 'string' ? who : undefined, mode, effort: s.defaultEffort, efforts: EFFORTS, modes: MODES.map((m) => ({ id: m.id, name: m.label, note: m.note, rank: kip.RANK.indexOf(m.id) })), last: threadsOf(cwd).slice(0, 1).map(row)[0] ?? null, accent: s.look ? accentOf(s.look) : ['#6366F1', '#A855F7', '#EC4899'], auto: !!s.routing?.enabled };
    }
    case 'menu':
      return { ais: menu() };
    case 'skills': {
      const list = await runner.listSkills().catch(() => []);
      return { skills: list.map((x) => ({ name: x.name, note: x.description })) };
    }
    case 'list':
      return { threads: threadsOf(b.all ? '' : str(b.cwd)).slice(0, 200).map(row) };
    case 'view':
      return view(b);
    case 'begin': {
      const p = placeFor(str(b.cwd));
      const pick = b.pick as { provider?: string; model?: string; named?: boolean; picked?: boolean };
      if (!store.provider(str(pick?.provider))?.enabled) throw usage('That AI is off. Pick another with /model.');
      const mode = MODES.find((m) => m.id === b.mode)?.id ?? store.settings().defaultMode;
      const t = await deps.start(p.id, { provider: str(pick.provider), model: str(pick.model), mode, worktree: !!b.worktree, picked: !!pick.picked, named: !!pick.named });
      const e = EFFORTS.find((x) => x === b.effort);
      if (e && e !== t.effort) runner.setEffort(t.id, e);
      return { id: t.id };
    }
    case 'kip':
      return { id: deps.kip().id };
    case 'say': {
      const t = mine(b);
      const atts = (Array.isArray(b.files) ? b.files : []).filter((f): f is string => typeof f === 'string' && path.isAbsolute(f)).map((f) => ({ name: path.basename(f), path: f, mime: attachments.mimeOf(f) }));
      // Not waited for: with an agent still to open, that is seconds, and the thread itself says how it goes.
      const sent = deps.send(t.id, String(b.text ?? ''), atts, b.how === 'steer' || b.how === 'queue' ? b.how : undefined);
      await Promise.race([sent, sleep(400)]);
      return { ok: true };
    }
    case 'answer':
      deps.decide(mine(b).id, str(b.item), b.d as Decision);
      return { ok: true };
    case 'halt':
      await deps.halt(mine(b).id);
      return { ok: true };
    case 'set': {
      const t = mine(b);
      if (typeof b.mode === 'string') await runner.setMode(t.id, b.mode);
      if (typeof b.effort === 'string') {
        if (typeof b.effortId === 'string') await runner.setOption(t.id, b.effortId, b.effort);
        else if (EFFORTS.includes(b.effort as Effort)) runner.setEffort(t.id, b.effort as Effort);
      }
      if (b.auto === true) runner.setAuto(t.id, true);
      if (typeof b.provider === 'string') {
        const same = (t.provider ?? 'claude') === b.provider;
        if (t.auto) runner.setAuto(t.id, false);
        if (same && store.provider(b.provider)?.kind !== 'acp') await runner.setModel(t.id, str(b.model));
        else runner.setProvider(t.id, b.provider, str(b.model));
      }
      if (str(b.title)) deps.rename(t.id, str(b.title).slice(0, 120));
      return { ok: true };
    }
    case 'queue': {
      const t = mine(b);
      if (b.do === 'drop') deps.unqueue(t.id, str(b.id));
      else if (b.do === 'now') await deps.steerNow(t.id, str(b.id));
      else deps.resumeQueue(t.id);
      return { ok: true };
    }
    case 'back':
      return { message: await runner.rewind(mine(b).id, str(b.item), b.what === 'chat' || b.what === 'files' ? b.what : 'both') };
    case 'fork': {
      const t = await runner.fork(mine(b).id);
      // Ultracode is switched on in the window only: a copy made from here starts without it.
      if (t.ultra) store.updateThread(t.id, { ultra: undefined, ultraOut: undefined });
      return { id: t.id };
    }
    case 'keep': {
      const cwd = str(b.cwd);
      const p = placeOf(store.projects(), cwd);
      if (p && !p.scratch) return { name: p.name, had: true };
      const made = p ? store.keepScratch(p.id, path.basename(cwd) || cwd)! : store.addProject(path.resolve(cwd));
      deps.project(made);
      return { name: made.name };
    }
    case 'changes':
      return deps.changes(mine(b).id);
    case 'diff':
      return { text: await deps.diff(mine(b).id, String(b.file ?? ''), String(b.status ?? '')) };
    case 'limits':
      return { limits: await deps.limits() };
    case 'picture': {
      const png = await deps.picture().catch(() => null);
      if (!png) return { path: null };
      const dir = path.join(store.homeDir(), 'Pasted');
      fs.mkdirSync(dir, { recursive: true });
      const f = path.join(dir, `pasted-${Date.now()}.png`);
      fs.writeFileSync(f, png);
      return { path: f };
    }
    case 'copy':
      deps.copy(String(b.text ?? ''));
      return { ok: true };
    default: {
      const x = extra.find((v) => Object.prototype.hasOwnProperty.call(v, cmd));
      if (!x) throw usage(`Unknown command ${cmd}.`);
      return x[cmd](b);
    }
  }
}

/** The project a folder is in, or a scratch place for it: nobody has to make a folder a project to ask something in it. */
export function placeFor(cwd: string): Project {
  if (!path.isAbsolute(cwd) || !fs.statSync(cwd, { throwIfNoEntry: false })?.isDirectory()) throw usage(`There is no folder at ${cwd}.`);
  const had = placeOf(store.projects(), cwd);
  if (had) return had;
  const p = store.addLoose(path.resolve(cwd));
  deps.project(p);
  return p;
}
