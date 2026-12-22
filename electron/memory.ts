import { app } from 'electron';
import path from 'node:path';
import type { MemoryFact, Task } from '../shared/types';
import * as bus from './bus';
import * as safefile from './safefile';
import * as store from './store';

// What Kip remembers about the user ("uses pnpm", "deploys go through
// Vercel"), shared with every thread, and Kip's task list. Both are small
// JSON files beside the index. Ported from Kippy's memory tools.

const MAX_FACTS = 200;
/** Proposals waiting for the person, in all and from one thread. */
const MAX_PENDING = 20;
const MAX_PENDING_THREAD = 5;
const KEEP_DONE_MS = 7 * 24 * 3600_000;

const dir = (): string => path.join(app.getPath('userData'), 'data');

// Through safefile like the index: a file that won't read is set aside and its .bak used, never taken for empty and written over.
const read = <T>(name: string, fallback: T): T => safefile.readJson(path.join(dir(), name), fallback, (m) => bus.log('warn', m));
const write = (name: string, data: unknown): void => safefile.writeJson(path.join(dir(), name), data);

let onChange: () => void = () => undefined;
export function init(changed: () => void): void {
  onChange = changed;
}

// ── Facts ─────────────────────────────────────────────────────────────────
let facts: MemoryFact[] | null = null;
export const list = (): MemoryFact[] => (facts ??= read<{ facts?: MemoryFact[] }>('memory.json', {}).facts ?? []);
function saveFacts(next: MemoryFact[]): void {
  facts = next;
  write('memory.json', { facts: next });
  onChange();
}

const words = (s: string): string[] => [...new Set((s.toLowerCase().match(/[\p{L}\p{N}][\p{L}\p{N}'_-]*/gu) ?? []).filter((w) => w.length > 1))];
const norm = (s: string): string => s.trim().replace(/\s+/g, ' ').toLowerCase();

export function remember(text: string): { fact: MemoryFact; existed: boolean; dropped: number } {
  const t = text.trim().replace(/\s+/g, ' ');
  if (!t) throw new Error('The fact is empty.');
  if (t.length > 1000) throw new Error('Too long for one fact: keep it under 1000 characters.');
  const all = list().slice();
  const same = all.find((f) => norm(f.text) === norm(t));
  if (same) {
    same.at = Date.now();
    // Said by the person (or with confirming off): a proposal becomes a fact.
    if (same.proposed) {
      delete same.proposed;
      settleCard(same, 'saved');
    }
    saveFacts(all);
    return { fact: same, existed: true, dropped: 0 };
  }
  const fact: MemoryFact = { id: `m${Date.now().toString(36)}${Math.floor(Math.random() * 1296).toString(36).padStart(2, '0')}`, text: t, at: Date.now() };
  all.push(fact);
  all.sort((a, b) => a.at - b.at);
  const dropped = all.length > MAX_FACTS ? all.splice(0, all.length - MAX_FACTS).length : 0;
  saveFacts(all);
  return { fact, existed: false, dropped };
}

export function update(id: string, text: string): MemoryFact | null {
  const all = list().slice();
  const f = all.find((x) => x.id === id);
  if (!f || !text.trim()) return null;
  f.text = text.trim().replace(/\s+/g, ' ');
  f.at = Date.now();
  saveFacts(all);
  return f;
}

// ── Proposals: what an agent wants remembered, until the person says yes ──
const sameText = (a: string, b: string): boolean => norm(a) === norm(b);

/** An agent would like this remembered. With confirmMemories on, it waits for the person (a card in the thread). */
export function propose(text: string, tid?: string): { fact: MemoryFact; existed: boolean; pending: boolean } {
  if (!store.settings().confirmMemories) {
    const r = remember(text);
    return { fact: r.fact, existed: r.existed, pending: false };
  }
  const t = text.trim().replace(/\s+/g, ' ');
  if (!t) throw new Error('The fact is empty.');
  if (t.length > 1000) throw new Error('Too long for one fact: keep it under 1000 characters.');
  const same = list().find((f) => sameText(f.text, t));
  if (same) return { fact: same, existed: true, pending: !!same.proposed };
  // An agent can't bury the person in cards.
  const waiting = list().filter((f) => f.proposed);
  if (waiting.length >= MAX_PENDING) throw new Error(`${MAX_PENDING} facts are already waiting for the person to confirm. Wait until they answer those.`);
  if (tid && waiting.filter((f) => f.tid === tid).length >= MAX_PENDING_THREAD) throw new Error(`This thread already has ${MAX_PENDING_THREAD} facts waiting for the person to confirm. Wait until they answer those.`);
  const fact: MemoryFact = { id: `m${Date.now().toString(36)}${Math.floor(Math.random() * 1296).toString(36).padStart(2, '0')}`, text: t, at: Date.now(), proposed: true, tid };
  saveFacts([...list(), fact]);
  if (tid && store.thread(tid)) bus.item(tid, { kind: 'memory', id: `mem:${fact.id}`, factId: fact.id, text: t, status: 'pending' });
  return { fact, existed: false, pending: true };
}

function settleCard(f: MemoryFact, status: 'saved' | 'dismissed', text?: string): void {
  if (!f.tid || !store.thread(f.tid)) return;
  const it = store.findItem(f.tid, `mem:${f.id}`);
  if (it?.kind === 'memory' && it.status === 'pending') bus.item(f.tid, { ...it, status, ...(text ? { text } : {}) });
}

/** The person's answer to a proposal: save it (maybe reworded), or drop it. */
export function decide(id: string, save: boolean, text?: string): MemoryFact | null {
  const all = list().slice();
  const f = all.find((x) => x.id === id);
  if (!f?.proposed) return null;
  if (!save) {
    saveFacts(all.filter((x) => x !== f));
    settleCard(f, 'dismissed');
    return null;
  }
  const t = text?.trim().replace(/\s+/g, ' ') || f.text;
  const next: MemoryFact = { id: f.id, text: t, at: Date.now() };
  const rest = all.filter((x) => x !== f && !sameText(x.text, t));
  rest.push(next);
  const dropped = rest.filter((x) => !x.proposed);
  if (dropped.length > MAX_FACTS) {
    const old = new Set(dropped.slice(0, dropped.length - MAX_FACTS).map((x) => x.id));
    saveFacts(rest.filter((x) => !old.has(x.id)));
  } else saveFacts(rest);
  settleCard(f, 'saved', t);
  return next;
}

export const full = (): boolean => list().length >= MAX_FACTS;
/** Facts the person agreed to: what threads are told. */
export const confirmed = (): MemoryFact[] => list().filter((f) => !f.proposed);

/** Facts matching the query's words, best first; no query: all, newest first. */
export function recall(query?: string): MemoryFact[] {
  const all = [...confirmed()].sort((a, b) => b.at - a.at);
  const q = words(query ?? '');
  if (!q.length) return all;
  return all
    .map((f) => {
      const fw = words(f.text);
      const low = f.text.toLowerCase();
      let score = 0;
      for (const w of q) score += fw.includes(w) ? 2 : low.includes(w) ? 1 : 0;
      return { f, score };
    })
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score || b.f.at - a.f.at)
    .map((x) => x.f);
}

/**
 * Kip's forget: only proposals nobody confirmed yet, by id or by words. A kept fact is the person's to
 * remove. kept: how many confirmed facts matched and stayed.
 */
export function withdraw(id?: string, match?: string): { gone: MemoryFact[]; kept: number } {
  const i = id?.trim() ?? '';
  const m = match?.trim().toLowerCase() ?? '';
  if (!i && !m) return { gone: [], kept: 0 };
  const hit = list().filter((f) => (i && f.id === i) || (m && f.text.toLowerCase().includes(m)));
  const gone = hit.filter((f) => f.proposed);
  if (gone.length) {
    saveFacts(list().filter((f) => !gone.includes(f)));
    for (const f of gone) settleCard(f, 'dismissed');
  }
  return { gone, kept: hit.length - gone.length };
}

/** The person's forget (Settings): by id, or every fact containing the words. Returns what went. */
export function forget(id?: string, match?: string): MemoryFact[] {
  const m = match?.trim().toLowerCase() ?? '';
  if (!id && !m) return [];
  const gone = list().filter((f) => (id && f.id === id) || (m && f.text.toLowerCase().includes(m)));
  if (gone.length) {
    saveFacts(list().filter((f) => !gone.includes(f)));
    for (const f of gone) if (f.proposed) settleCard(f, 'dismissed');
  }
  return gone;
}

/** For a thread's system prompt (or an ACP agent's first message). Empty when off or nothing is saved. */
export function promptBlock(): string {
  return blockOf(promptFacts());
}

/** The facts threads are told now: the newest 80 the person confirmed, or none when sharing is off. */
export function promptFacts(): string[] {
  if (!store.settings().shareMemory) return [];
  return confirmed()
    .slice(-80)
    .map((f) => f.text);
}

/** The system-prompt text for a set of facts. A thread keeps the set its conversation started with (runner.ts). */
export function blockOf(facts: string[]): string {
  if (!facts.length) return '';
  return `What the user has asked Kip Agent to remember (true across all their projects; follow it unless this project says otherwise, and don't recite it):\n${facts.map((f) => `- ${f}`).join('\n')}`;
}

// ── Tasks ─────────────────────────────────────────────────────────────────
let tasks: Task[] | null = null;
export function taskList(): Task[] {
  if (!tasks) {
    const now = Date.now();
    tasks = read<{ tasks?: Task[] }>('tasks.json', {}).tasks?.filter((t) => t.status !== 'done' || now - (t.doneAt ?? t.at) < KEEP_DONE_MS) ?? [];
  }
  return tasks;
}
function saveTasks(next: Task[]): void {
  tasks = next;
  write('tasks.json', { tasks: next });
  onChange();
}

export function addTask(t: { title: string; status?: Task['status']; note?: string; tid?: string }): Task {
  const title = t.title.trim().replace(/\s+/g, ' ').slice(0, 200);
  if (!title) throw new Error('A task needs a title.');
  const status = t.status ?? 'needs';
  const task: Task = { id: `t${Date.now().toString(36)}${Math.floor(Math.random() * 1296).toString(36).padStart(2, '0')}`, title, status, note: t.note?.trim() || undefined, tid: t.tid, at: Date.now(), ...(status === 'done' ? { doneAt: Date.now() } : {}) };
  saveTasks([task, ...taskList()]);
  return task;
}

export function findTask(q: string): Task | undefined {
  const want = q.trim().toLowerCase();
  if (!want) return undefined;
  return taskList().find((t) => t.id === q.trim()) ?? taskList().find((t) => t.title.toLowerCase() === want) ?? taskList().find((t) => t.title.toLowerCase().includes(want));
}

export function updateTask(id: string, patch: Partial<Pick<Task, 'title' | 'status' | 'note' | 'tid'>>): Task | null {
  const all = taskList().slice();
  const i = all.findIndex((t) => t.id === id);
  if (i < 0) return null;
  const next: Task = { ...all[i], ...patch, at: Date.now() };
  if (patch.status === 'done' && all[i].status !== 'done') next.doneAt = Date.now();
  if (patch.status && patch.status !== 'done') next.doneAt = undefined;
  all[i] = next;
  saveTasks(all);
  return next;
}

export function removeTask(id: string): void {
  saveTasks(taskList().filter((t) => t.id !== id));
}

/** Done tasks of a thread that was deleted stay; open ones lose the link. */
export function onThreadRemoved(tid: string): void {
  if (taskList().some((t) => t.tid === tid)) saveTasks(taskList().map((t) => (t.tid === tid ? { ...t, tid: undefined } : t)));
}
