import type { OutgoingAttachment, QueuedMessage, ThreadMeta } from '../shared/types';
import * as attachments from './attachments';
import * as bus from './bus';
import * as store from './store';

// Messages the person sends while the agent works. Queued ones wait for the
// turn to end and go one by one; they can be edited, removed or turned into
// a steer (sent into the running turn now). Stopping a turn, or a turn that
// fails, pauses the queue until the person picks it up again. Kept in the
// thread's meta, so it survives a restart.

export interface Deps {
  send(tid: string, text: string, atts: OutgoingAttachment[], machine?: boolean): Promise<void>;
  steer(tid: string, text: string, atts: OutgoingAttachment[], machine?: boolean): Promise<void>;
  isRunning(tid: string): boolean;
  /** A settled thread comes back when it gets a message. */
  unsettle(tid: string): Promise<void>;
  /** The spending ceiling's note once it is reached, else null. */
  capped?(): string | null;
  /** The queue was paused because the turn did not end well: nothing more comes in this thread by itself. */
  paused?(tid: string): void;
}

/**
 * `app`: what the app passes on between threads (a teammate's answer, a job's, Kip's word kept during a wait): the person's
 * next message lets it in (release).
 * `held`: work that started by itself (PR Watch, Kip, the kip command, a goal, a hook): the ceiling is checked again when it goes.
 * `hold`: the queue stops at this one until the person writes or presses Send next.
 */
type Queued = QueuedMessage & { held?: boolean; hold?: boolean };

let deps: Deps;
export function init(d: Deps): void {
  deps = d;
}

function save(tid: string, queue: QueuedMessage[], paused?: boolean): void {
  const m = store.updateThread(tid, { queue: queue.length ? queue : undefined, queuePaused: queue.length ? paused : undefined });
  if (m) bus.meta(m);
}

/** Copy pasted files into the app's folder now, so a queued message keeps only paths. One at a time: a file that is gone is left out and named. */
function keep(tid: string, atts: OutgoingAttachment[]): { kept: OutgoingAttachment[]; lost: string[] } {
  const kept: OutgoingAttachment[] = [];
  const lost: string[] = [];
  for (const a of atts) {
    try {
      const [f] = attachments.prepare(tid, [a]);
      if (f) kept.push({ name: f.name, mime: f.mime ?? '', path: f.path });
      else lost.push(a.name);
    } catch (e) {
      bus.log('warn', `attachment: ${(e as Error).message}`);
      lost.push(a.name);
    }
  }
  return { kept, lost };
}

/**
 * What the composer sends: now if the agent is idle; else queued, or steered in. `app` (see Queued): a teammate's answer is
 * the only machine message the ceiling does not hold.
 */
export async function submit(tid: string, text: string, atts: OutgoingAttachment[], how: 'queue' | 'steer', machine?: boolean, held?: boolean, app = !!machine && !held): Promise<void> {
  const meta = store.thread(tid);
  if (!meta) return;
  if (meta.settledAt) await deps.unsettle(tid);
  const idle = !deps.isRunning(tid);
  // Idle, it would go at once; work that started by itself waits instead when the spending ceiling is reached
  // (a cut-off turn carried on after a restart, when every thread is idle): queued, paused, and Resume sends it.
  if (idle && !(held && deps.capped?.())) return deps.send(tid, text, atts, machine);
  if (!idle && how === 'steer') return deps.steer(tid, text, atts, machine);
  const body = text.trim();
  if (!body && !atts.length) return;
  const { kept, lost } = keep(tid, atts);
  const rest = !!body || !!kept.length;
  // The words still go. A warning, not an error: endedWell would read an error as a failed turn.
  if (lost.length) bus.notice(tid, 'warn', `Not attached: ${lost.join(', ')}. It may have been moved or deleted, or the disk is full. ${rest ? 'The rest of your message is queued.' : 'Nothing was queued.'}`);
  if (!rest) return;
  const item: Queued = { id: store.id(), text: body, attachments: kept, at: Date.now(), ...(machine ? { machine: true } : {}), ...(app ? { app: true } : {}), ...(held ? { held: true } : {}) };
  const was = store.thread(tid)?.queue ?? [];
  save(tid, [...was, item], store.thread(tid)?.queuePaused);
  // Nothing ahead of it: next() finds it held, pauses the queue and says why.
  if (idle && !was.length) await next(tid);
}

/**
 * A message the app wrote that must not start a turn by itself: it waits in the queue, paused. `stop`: what is ahead of
 * it still goes, and the queue stops at this one. `held`: the spending ceiling is checked when it goes in.
 */
export function hold(tid: string, text: string, { stop, held }: { stop?: boolean; held?: boolean } = {}): void {
  const meta = store.thread(tid);
  if (!meta) return;
  const item: Queued = { id: store.id(), text, attachments: [], at: Date.now(), machine: true, app: true, ...(held ? { held: true } : {}), ...(stop ? { hold: true } : {}) };
  const ahead = stop && !meta.queuePaused && (deps.isRunning(tid) || !!meta.queue?.length);
  save(tid, [...(meta.queue ?? []), item], ahead ? meta.queuePaused : true);
}

/** What still goes by itself once the turn ends well: everything ahead of a message that is held. */
export function going(meta: ThreadMeta): QueuedMessage[] {
  const q: Queued[] = meta.queue ?? [];
  const at = q.findIndex((x) => x.hold);
  return at < 0 ? q : q.slice(0, at);
}

const letGo = (q: Queued[]): Queued[] => q.map((x) => (x.hold ? { ...x, hold: undefined } : x));

/**
 * The person wrote here: held messages go after that turn. A paused queue goes on only when all in it is the app's own
 * (`app`): the person's words in it, and what the spending ceiling keeps back, wait for Send next as before.
 */
export function release(tid: string): void {
  const meta = store.thread(tid);
  const q: Queued[] = meta?.queue ?? [];
  if (!meta || !q.length || !(meta.queuePaused || q.some((x) => x.hold))) return;
  const free = !q.some((x) => !x.app || (x.held && deps.capped?.()));
  save(tid, letGo(q), free ? false : meta.queuePaused);
  // The person's turn can be over by now. One that still runs sends them at its end.
  onIdle(tid);
}

/** False: the message is no longer waiting (it was sent while the person rewrote it). */
export function update(tid: string, id: string, text: string): boolean {
  const meta = store.thread(tid);
  if (!meta?.queue?.some((q) => q.id === id)) return false;
  save(tid, meta.queue.map((q) => (q.id === id ? { ...q, text } : q)), meta.queuePaused);
  return true;
}

/**
 * The message whose editor is open in the window, by thread: it waits there, so the agent never acts on wording the
 * person is changing. `due`: its turn came meanwhile, so it goes once the editor closes. In memory only.
 */
const editors = new Map<string, { id: string; due?: boolean }>();
/** The window opened a queued message's editor (null: closed it, saved or not). */
export function editing(tid: string, id: string | null): void {
  if (id) return void editors.set(tid, { id });
  const was = editors.get(tid);
  editors.delete(tid);
  if (was?.due) onIdle(tid);
}
/** The window is gone or loads anew, and its editors with it. */
export function editorsGone(): void {
  for (const tid of [...editors.keys()]) editing(tid, null);
}

export function remove(tid: string, id: string): void {
  const meta = store.thread(tid);
  if (!meta?.queue) return;
  save(tid, meta.queue.filter((q) => q.id !== id), meta.queuePaused);
}

/** Send one queued message into the running turn now (or just send it, when nothing runs). */
export async function steerNow(tid: string, id: string): Promise<void> {
  const meta = store.thread(tid);
  const q = meta?.queue?.find((x) => x.id === id);
  if (!meta || !q) return;
  save(tid, meta.queue!.filter((x) => x.id !== id), meta.queuePaused);
  // A settled thread comes back first, as for any message.
  if (meta.settledAt) await deps.unsettle(tid);
  await (deps.isRunning(tid) ? deps.steer : deps.send)(tid, q.text, q.attachments ?? [], q.machine);
}

/** Pick a paused queue back up. */
export function resume(tid: string): void {
  const meta = store.thread(tid);
  if (!meta?.queue?.length) return;
  save(tid, letGo(meta.queue), false);
  // The person's press: it goes even past the spending ceiling. A settled thread comes back first.
  if (!deps.isRunning(tid)) void (meta.settledAt ? deps.unsettle(tid) : Promise.resolve()).then(() => next(tid, true));
}

/** Did the turn that just ended finish well? A stop, a failure or a crash pauses the queue. */
export function endedWell(tid: string): boolean {
  const items = store.items(tid);
  for (let i = items.length - 1; i >= 0; i--) {
    const it = items[i];
    if (it.kind === 'result') return it.ok;
    if (it.kind === 'notice' && (it.level === 'error' || it.text === 'Stopped.')) return false;
    if (it.kind === 'user') return false;
  }
  return false;
}

async function next(tid: string, pressed?: boolean): Promise<void> {
  const meta = store.thread(tid);
  const q: Queued | undefined = meta?.queue?.[0];
  if (!meta || !q || deps.isRunning(tid)) return;
  const open = pressed ? undefined : editors.get(tid);
  if (open?.id === q.id) {
    open.due = true;
    return;
  }
  if (q.hold && !pressed) return save(tid, meta.queue!, true);
  // Past the spending ceiling nothing starts by itself: the queue pauses, and Resume sends it.
  const cap = q.held && !pressed ? deps.capped?.() : null;
  if (cap) {
    save(tid, meta.queue!, true);
    bus.notice(tid, 'warn', `The next queued message did not come from this window, so the queue is paused. Press Send next to send it. ${cap}`);
    return;
  }
  save(tid, meta.queue!.slice(1), false);
  await deps.send(tid, q.text, q.attachments ?? [], q.machine);
}

/** A turn ended: send the next queued message, or pause the queue if the turn didn't end well. */
export function onIdle(tid: string): void {
  const meta = store.thread(tid);
  // A failover's next turn is on its way: that turn's end decides.
  if (!meta?.queue?.length || meta.queuePaused || bus.isFailingOver(tid)) return;
  // The result lands a moment before the session counts as idle; let anything else that reacts to it go first.
  setTimeout(() => {
    const m = store.thread(tid);
    if (!m?.queue?.length || m.queuePaused || deps.isRunning(tid) || bus.isFailingOver(tid)) return;
    if (!endedWell(tid)) {
      save(tid, m.queue, true);
      return deps.paused?.(tid);
    }
    void next(tid);
  }, 250);
}
