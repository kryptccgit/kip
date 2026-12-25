import { BrowserWindow, screen, type WebContents } from 'electron';
import * as livefiles from './livefiles';
import { partial, sceneOf, type LiveDraft, type LiveFiles, type LiveFrame, type LiveOut, type LiveState } from '../shared/live';
import type { ThreadEvent } from '../shared/types';

// Live: the window that shows what the AIs are doing, and what is sent to whoever looks. A call while it is written and
// pictures of what an agent works in are made only for a thread somebody watches, in this window or in the panel beside
// a chat (src/live). Nothing of it is kept.

export interface LiveDeps {
  preload: string;
  icon: string;
  load(win: BrowserWindow, hash: string): void;
  dress(win: BrowserWindow): void;
  overlay(): Electron.TitleBarOverlay | undefined;
  background(): string;
  threads(): LiveState['threads'];
  /** The folder a thread works in. */
  cwd(tid: string): string | null;
  pinned(): boolean;
  savePinned(on: boolean): void;
  bounds(): Electron.Rectangle | undefined;
  saveBounds(b: Electron.Rectangle): void;
  /** Tests: never on the person's screen. */
  quiet(): boolean;
}
let deps: LiveDeps;
let win: BrowserWindow | null = null;
/** The threads each page looks at. */
const looks = new Map<WebContents, Set<string>>();

export function init(d: LiveDeps): void {
  deps = d;
}
export const wants = (tid: string): boolean => [...looks.values()].some((s) => s.has(tid));
export function watch(who: WebContents, tids: unknown): void {
  const set = new Set((Array.isArray(tids) ? tids : []).filter((t): t is string => typeof t === 'string').slice(0, 20));
  if (!looks.has(who)) {
    who.once('destroyed', () => looks.delete(who));
    who.on('did-start-navigation', (e) => e.isMainFrame && !e.isSameDocument && looks.has(who) && looks.set(who, new Set()));
  }
  looks.set(who, set);
}
function tell(tid: string, channel: string, what: unknown): void {
  for (const [who, tids] of looks) if (tids.has(tid) && !who.isDestroyed()) who.send(channel, what);
}

// ── A call being written ──

const DRAFT_MS = 100;
/** The most of one field that is sent: the end of a long file is where the writing is. */
const DRAFT_MAX = 60_000;
interface Writing { id: string; name: string; raw: string; timer?: ReturnType<typeof setTimeout> }
const writing = new Map<string, Writing>();
export function begin(tid: string, id: string, name: string): void {
  end(tid);
  writing.set(tid, { id, name, raw: '' });
}
export function add(tid: string, more: string): void {
  const w = writing.get(tid);
  if (!w || w.raw.length > 2_000_000) return;
  // Read from its start also for someone who looks in halfway.
  w.raw += more;
  if (!wants(tid)) return;
  w.timer ??= setTimeout(() => {
    w.timer = undefined;
    if (writing.get(tid) !== w) return;
    const { input, open } = partial(w.raw);
    let skipped = 0;
    for (const k of Object.keys(input)) {
      if (input[k].length <= DRAFT_MAX) continue;
      const cut = input[k].indexOf('\n', input[k].length - DRAFT_MAX) + 1 || input[k].length - DRAFT_MAX;
      if (k === 'content') skipped = input[k].slice(0, cut).split('\n').length - 1;
      input[k] = input[k].slice(cut);
    }
    tell(tid, 'live:draft', { tid, id: w.id, name: w.name, input, open, ...(skipped ? { skipped } : {}) } satisfies LiveDraft);
  }, DRAFT_MS);
}
/** `id`: only that call. The next one may have begun already. */
export function end(tid: string, id?: string): void {
  if (id && writing.get(tid)?.id !== id) return;
  clearTimeout(writing.get(tid)?.timer);
  writing.delete(tid);
}

// ── Pictures ──

export function frame(f: LiveFrame): void {
  tell(f.tid, 'live:frame', f);
}
export type Mark = NonNullable<LiveFrame['mark']>;
const taking = new Set<string>();
/** A picture of what a step was done in, when somebody watches. Never waited for: one that fails is not there. */
export function picture(tid: string, label: string, take: () => Promise<{ jpeg: Buffer; mark?: Mark } | null>): void {
  if (!wants(tid) || taking.has(tid)) return;
  taking.add(tid);
  void take()
    .then((r) => r && frame({ tid, label: label.slice(0, 160), img: `data:image/jpeg;base64,${r.jpeg.toString('base64')}`, ...(r.mark ? { mark: r.mark } : {}) }))
    .catch(() => undefined)
    .finally(() => taking.delete(tid));
}

// ── A command while it runs ──

const OUT_MS = 1000;
const polls = new Map<string, { tid: string; timer: ReturnType<typeof setInterval> }>();
/** Claude Code gives a command's output only at its end. `read` asks for what there is; it runs only while somebody watches. */
export function follow(tid: string, id: string, read: () => Promise<string | null>): void {
  unfollow(id);
  let last = '';
  let busy = false;
  const look = async (): Promise<void> => {
    if (busy || !wants(tid)) return;
    busy = true;
    const out = await read().catch(() => null);
    busy = false;
    if (!out || out === last || !polls.has(id)) return;
    last = out;
    tell(tid, 'live:out', { tid, id, out } satisfies LiveOut);
  };
  polls.set(id, { tid, timer: setInterval(() => void look(), OUT_MS) });
  void look();
}
export function unfollow(id: string): void {
  clearInterval(polls.get(id)?.timer);
  polls.delete(id);
}

const FILES_MS = 1500;
interface Watch { tid: string; look: livefiles.Look; timer: ReturnType<typeof setInterval>; sent: string }
const files = new Map<string, Watch>();
/** Looks at the folder while a command runs. It has to begin with the command: for one that ran already nothing is said. */
function command(tid: string, it: Extract<ThreadEvent, { type: 'upsert' }>['item']): void {
  if (it.kind !== 'tool') return;
  const was = files.get(it.id);
  if (it.status !== 'running') {
    if (it.status === 'done' || it.status === 'error') unfollow(it.id);
    // The system tells of the last ones a moment later.
    if (was) setTimeout(() => void say(it.id).finally(() => drop(it.id)), 250);
    return;
  }
  if (was || !wants(tid) || files.size >= 20 || sceneOf(it).kind !== 'term') return;
  const cwd = deps.cwd(tid);
  const look = cwd ? livefiles.look(cwd) : null;
  if (look) files.set(it.id, { tid, look, sent: '', timer: setInterval(() => void say(it.id), FILES_MS) });
}
async function say(id: string): Promise<void> {
  const w = files.get(id);
  if (!w || !wants(w.tid)) return;
  const got = await w.look.now().catch(() => null);
  const key = JSON.stringify(got);
  if (!got || key === w.sent || !(got.files.length || got.ignored)) return;
  w.sent = key;
  tell(w.tid, 'live:files', { tid: w.tid, id, ...got } satisfies LiveFiles);
}
function drop(id: string): void {
  const w = files.get(id);
  if (!w) return;
  clearInterval(w.timer);
  w.look.stop();
  files.delete(id);
}

// ── The window ──

const state = (): LiveState => ({ threads: deps.threads(), pinned: deps.pinned() });
export const get = state;
let pushTimer: ReturnType<typeof setTimeout> | null = null;
let sent = '';
function push(): void {
  if (!win || pushTimer) return;
  pushTimer = setTimeout(() => {
    pushTimer = null;
    if (!win || win.isDestroyed()) return;
    const s = state();
    const key = JSON.stringify(s);
    if (key === sent) return;
    sent = key;
    win.webContents.send('live:state', s);
  }, 200);
}
/** Something changed in a thread. The app's own window hears it by itself. */
export function event(ev: ThreadEvent): void {
  if (ev.type === 'upsert') command(ev.threadId, ev.item);
  if (ev.type === 'running' && !ev.running) {
    end(ev.threadId);
    for (const [id, p] of polls) if (p.tid === ev.threadId) unfollow(id);
    // A command that outlives its turn is no longer what the AI is doing.
    for (const [id, w] of files) if (w.tid === ev.threadId) setTimeout(() => void say(id).finally(() => drop(id)), 250);
  }
  if (!win || win.isDestroyed()) return;
  if (looks.get(win.webContents)?.has(ev.threadId)) win.webContents.send('thread:event', ev);
  if (ev.type !== 'delta' && ev.type !== 'speed' && ev.type !== 'doing') push();
}

export function open(): void {
  if (win) {
    if (win.isMinimized()) win.restore();
    if (!deps.quiet()) win.show();
    return;
  }
  const was = deps.bounds();
  const seen = was && screen.getAllDisplays().some((d) => was.x < d.workArea.x + d.workArea.width - 80 && was.x + was.width > d.workArea.x + 80 && was.y >= d.workArea.y - 10 && was.y < d.workArea.y + d.workArea.height - 60);
  const w = new BrowserWindow({
    width: 820,
    height: 600,
    ...(seen ? was : {}),
    minWidth: 380,
    minHeight: 280,
    show: false,
    title: 'Kip Live',
    icon: deps.icon,
    backgroundColor: deps.background(),
    titleBarStyle: 'hidden',
    titleBarOverlay: deps.overlay(),
    alwaysOnTop: deps.pinned(),
    webPreferences: { preload: deps.preload, contextIsolation: true, nodeIntegration: false, sandbox: false },
  });
  win = w;
  sent = '';
  deps.dress(w);
  w.once('ready-to-show', () => !deps.quiet() && w.show());
  w.on('close', () => !w.isMinimized() && deps.saveBounds(w.getNormalBounds()));
  w.on('closed', () => {
    if (win === w) win = null;
  });
  deps.load(w, 'live');
}
export function pin(on: boolean): void {
  deps.savePinned(on);
  win?.setAlwaysOnTop(on);
  push();
}
export const window = (): BrowserWindow | null => win;
export function restyle(): void {
  if (!win || win.isDestroyed()) return;
  const o = deps.overlay();
  if (o) win.setTitleBarOverlay(o);
  win.setBackgroundColor(deps.background());
}
