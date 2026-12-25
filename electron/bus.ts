import type { Did, Item, LimitInfo, ThreadEvent, ThreadMeta } from '../shared/types';
import * as activityLog from './activity';
import * as journal from './journal';
import * as store from './store';

// What both runtimes (Claude Code and ACP agents) use to save transcript
// changes and push them to the window.

export interface Deps {
  emit(ev: ThreadEvent): void;
  log(level: 'info' | 'warn' | 'error', msg: string): void;
  onActivity(): void;
  /** A thread finished, or waits on the person: a desktop notification when the window is in the background. */
  onAttention?(tid: string, why: 'done' | 'needs' | 'failed', stopped?: boolean): void;
  onLimits?(info: LimitInfo): void;
  onRunning?(tid: string, running: boolean): void;
}

let deps: Deps = { emit: () => undefined, log: () => undefined, onActivity: () => undefined };
export function init(d: Deps): void {
  deps = d;
}

/** A tool call ended well (any runtime). Main sets this for the person's hooks on agents that have no hook of their own. */
let toolDone: ((tid: string, tool: string, input: Record<string, unknown>, files?: string[]) => void) | undefined;
export function onToolDone(fn: typeof toolDone): void {
  toolDone = fn;
}

let onEach: ((tid: string, it: Extract<Item, { kind: 'tool' }>, was?: string) => void) | undefined;
/** Every step of every tool call, with how it stood before. */
export function onTool(fn: typeof onEach): void {
  onEach = fn;
}

export const log = (level: 'info' | 'warn' | 'error', msg: string): void => deps.log(level, msg);
export const activity = (): void => deps.onActivity();

/** The input field that names the file a Claude Code edit tool wrote. */
const EDIT_PATH: Record<string, string> = { Write: 'file_path', Edit: 'file_path', MultiEdit: 'file_path', NotebookEdit: 'notebook_path' };
/** The files a finished tool call edited, when it says: a Claude Code edit tool's path, an agent's diffs. */
function edited(it: Extract<Item, { kind: 'tool' }>): string[] | undefined {
  const files = new Set<string>();
  const key = EDIT_PATH[it.name];
  const p = key ? it.input?.[key] : undefined;
  if (typeof p === 'string' && p) files.add(p);
  for (const d of it.diffs ?? []) if (d.path) files.add(d.path);
  return files.size ? [...files] : undefined;
}

const firstLine = (t: string): string => t.trim().split(/\r?\n/)[0].slice(0, 300);
const modelOf = (tid: string): string => {
  const t = store.thread(tid);
  return [t?.provider ?? 'claude', t?.model].filter(Boolean).join(' ');
};

export function item(tid: string, it: Item): void {
  const prev = store.findItem(tid, it.id);
  store.upsertItem(tid, it);
  deps.emit({ type: 'upsert', threadId: tid, item: it });
  activityLog.onItem(tid, it, prev);
  if (it.kind === 'tool') onEach?.(tid, it, prev?.kind === 'tool' ? prev.status : undefined);
  if (it.kind === 'tool' && it.status === 'done' && prev?.kind === 'tool' && prev.status === 'running') toolDone?.(tid, it.name, it.input ?? {}, edited(it));
  if (it.kind === 'tool' && (it.status === 'done' || it.status === 'error') && prev?.kind === 'tool' && prev.status === 'running') journal.tool(tid, it.name, it.status === 'done', edited(it));
  // What a thread showed as an error is in the log too, so a bug report has it. The first line only: never a reply.
  if (!prev && it.kind === 'result' && !it.ok && it.error) deps.log('warn', `turn failed on ${modelOf(tid)}: ${firstLine(it.error)}`);
  if (!prev && it.kind === 'notice' && it.level === 'error' && !it.refusal) deps.log('warn', `shown in a thread on ${modelOf(tid)}: ${firstLine(it.text)}`);
  if (it.kind === 'result' && !prev) journal.ended(tid, it.ok ? 'done' : 'failed');
  if ((it.kind === 'approval' || it.kind === 'question' || it.kind === 'plan' || it.kind === 'signin' || it.kind === 'checkpoint' || it.kind === 'handover' || it.kind === 'secret') && it.status === 'pending') deps.onAttention?.(tid, 'needs');
  if (it.kind === 'result') deps.onAttention?.(tid, it.ok ? 'done' : 'failed');
}

/**
 * A turn ended without a result row: the person (or a guard) stopped it, the
 * agent crashed, or it never started. Whoever waits on the turn (automation
 * runs, team leads) hears it as failed; "Stopped." in the transcript says why.
 * What the person is shown says stopped, not failed.
 */
export function ended(tid: string, why: 'failed' | 'stopped'): void {
  deps.log('info', `turn ended without a result (${why}): ${tid}`);
  journal.ended(tid, why);
  deps.onAttention?.(tid, 'failed', why === 'stopped');
}

/** Threads moving to a backup model: their turn ended, the next one is on its way. */
const failingOver = new Set<string>();
export function failover(tid: string, on: boolean): void {
  if (on) failingOver.add(tid);
  else failingOver.delete(tid);
}
export const isFailingOver = (tid: string): boolean => failingOver.has(tid);

/** The transcript was replaced (a rewind). */
export function reset(tid: string): void {
  deps.emit({ type: 'reset', threadId: tid, items: store.items(tid) as Item[] }); // the window's own copy
}

export const limits = (info: LimitInfo): void => deps.onLimits?.(info);

export function delta(tid: string, itemId: string, text: string): void {
  deps.emit({ type: 'delta', threadId: tid, itemId, text });
}

const saidDoing = new Map<string, number>();
/** What the model is at while nothing shows, at most once a second for a thread. */
export function doing(tid: string, what: 'thinking' | 'writing', chars: number, model?: string): void {
  if (Date.now() - (saidDoing.get(tid) ?? 0) < 1000) return;
  saidDoing.set(tid, Date.now());
  deps.emit({ type: 'doing', threadId: tid, what, chars, model });
}

export function speed(tid: string, tps: number): void {
  deps.emit({ type: 'speed', threadId: tid, tps });
}

export function meta(m: ThreadMeta): void {
  deps.emit({ type: 'meta', threadId: m.id, meta: { ...m } });
}

const live = new Set<string>();
/** How many threads are working now. */
export const runningCount = (): number => live.size;

export function running(tid: string, on: boolean): void {
  if (on) live.add(tid);
  else live.delete(tid);
  journal.running(tid, on);
  store.turn(tid, on);
  deps.emit({ type: 'running', threadId: tid, running: on });
  deps.onActivity();
  deps.onRunning?.(tid, on);
}

export function notice(tid: string, level: 'info' | 'warn' | 'error', text: string): void {
  item(tid, { kind: 'notice', id: store.id(), level, text });
}

/** Something the app did for the person: one quiet line in the thread. Off with settings.showDid. */
export function did(tid: string, what: Did, text: string): void {
  if (store.settings().showDid !== false) item(tid, { kind: 'notice', id: store.id(), level: 'info', text, did: what });
}

/** Add to a finished turn's result line. Not through item(): that would announce the turn a second time. */
export function amend(tid: string, id: string, patch: Partial<Extract<Item, { kind: 'result' }>>): void {
  const it = store.findItem(tid, id);
  if (it?.kind !== 'result') return;
  const next = { ...it, ...patch };
  store.upsertItem(tid, next);
  deps.emit({ type: 'upsert', threadId: tid, item: next });
}

/** Append streamed text to a text or thinking item. */
export function appendText(tid: string, itemId: string, text: string): void {
  if (store.addText(tid, itemId, text)) delta(tid, itemId, text);
}

export function titleFrom(text: string): string {
  const line = text.replace(/\s+/g, ' ').trim();
  return line.length > 48 ? `${line.slice(0, 47)}…` : line || 'New thread';
}

const RESULT_CAP = 20_000;
export const cap = (t: string): string => (t.length > RESULT_CAP ? `${t.slice(0, RESULT_CAP)}\n… ${(t.length - RESULT_CAP).toLocaleString()} more characters` : t);
