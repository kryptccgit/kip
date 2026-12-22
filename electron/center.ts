import * as applog from './applog';
import { BrowserWindow, globalShortcut, screen } from 'electron';
import { openExternal } from './open';
import { onEveryDesktop } from './overlays';
import type { CenterState, CenterStatus } from '../shared/types';

// The command center: a fourth window, see-through and on top, in the middle of the screen the mouse is on. One
// shortcut for the whole computer brings it up and puts it away: what waits on the person, the threads that are
// doing something, and a box that asks Kip or finds a thread.
//
// Unlike the island and the dock it takes the keyboard, so it is an ordinary focused window while it is up: Esc,
// the shortcut again, or a click anywhere else closes it. The window is made on the first press and kept, hidden,
// so the next press is at once.

const SIZE = { w: 720, h: 540 };

export interface CenterDeps {
  preload: string;
  load(win: BrowserWindow, hash: string): void;
  state(): CenterState;
  /** The setting: off means no shortcut is taken and no window is kept. */
  on(): boolean;
  key(): string;
  /** A test copy: everything runs, and the window never comes up on the person's screen. */
  quiet(): boolean;
  log(level: 'info' | 'warn' | 'error', msg: string): void;
}

let deps: CenterDeps;
let win: BrowserWindow | null = null;
let ready = false;
let up = false;
/** The shortcut this app holds now. */
let held: string | null = null;
/** The chosen shortcut belongs to another program. */
let taken = false;
let pushTimer: ReturnType<typeof setTimeout> | null = null;

export function init(d: CenterDeps): void {
  deps = d;
  sync();
}

/** Take or give back the shortcut to match the settings. Called at start and when either setting changes. */
export function sync(): void {
  if (held) globalShortcut.unregister(held);
  held = null;
  taken = false;
  if (!deps.on()) {
    dispose();
    return;
  }
  const key = deps.key();
  if (globalShortcut.register(key, toggle)) held = key;
  else {
    taken = true;
    deps.log('warn', `center: ${key} is taken by another app`);
  }
}

export const status = (): CenterStatus => ({ on: deps.on(), key: deps.key(), taken, up });

/** In the middle of the screen the mouse is on, a little above the middle so the box does not move as the list grows. */
function place(): void {
  if (!win) return;
  const area = screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).workArea;
  const w = Math.min(SIZE.w, area.width);
  const h = Math.min(SIZE.h, area.height);
  win.setBounds({ x: Math.round(area.x + (area.width - w) / 2), y: Math.round(area.y + Math.max(0, (area.height - h) / 2 - area.height * 0.04)), width: w, height: h });
}

function make(): void {
  ready = false;
  win = new BrowserWindow({
    // Its own name: a recorder lists windows by title, and picked this see-through one for the app's.
    title: 'Kip command center',
    width: SIZE.w,
    height: SIZE.h,
    frame: false,
    transparent: true,
    resizable: false,
    movable: false,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    skipTaskbar: true,
    hasShadow: false,
    alwaysOnTop: true,
    show: false,
    backgroundColor: '#00000000',
    webPreferences: { preload: deps.preload, contextIsolation: true, nodeIntegration: false, sandbox: false, backgroundThrottling: false },
  });
  win.on('page-title-updated', (e) => e.preventDefault());
  // Never the main window's zoom (Settings, Appearance, Size).
  win.webContents.setZoomMode('isolated');
  applog.watch(win.webContents, 'center');
  win.setAlwaysOnTop(true, 'screen-saver');
  onEveryDesktop(win);
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//.test(url)) void openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (e) => e.preventDefault());
  // A click anywhere else puts it away.
  win.on('blur', close);
  win.on('closed', () => {
    win = null;
    ready = false;
    up = false;
  });
  win.webContents.once('did-finish-load', () => {
    ready = true;
    if (up) reveal();
  });
  deps.load(win, 'center');
}

function reveal(): void {
  if (!win) return;
  place();
  lastSent = '';
  send();
  win.webContents.send('center:shown');
  if (deps.quiet()) return;
  win.show();
  win.focus();
}

export function open(): void {
  if (!deps.on()) return;
  up = true;
  if (!win) make();
  else if (ready) reveal();
}

export function close(): void {
  if (!up) return;
  up = false;
  if (win && !win.isDestroyed() && win.isVisible()) win.hide();
}

export function toggle(): void {
  if (up) close();
  else open();
}

export const window = (): BrowserWindow | null => win;

/** Whether a press here would land on the center (desktop tools ask: it has Allow buttons). It takes the mouse everywhere in its window. */
export function covers(p: { x: number; y: number }): boolean {
  if (!win || win.isDestroyed() || !win.isVisible()) return false;
  const b = win.getBounds();
  return p.x >= b.x && p.y >= b.y && p.x < b.x + b.width && p.y < b.y + b.height;
}

function dispose(): void {
  up = false;
  win?.destroy();
  win = null;
}

/** Quitting: give the shortcut back and drop the window. */
export function stop(): void {
  if (held) globalShortcut.unregister(held);
  held = null;
  dispose();
}

/** What was sent last, so an update that changes nothing is not sent (streaming pushes many). */
let lastSent = '';
function send(): void {
  if (!win || !ready) return;
  const state = deps.state();
  const key = JSON.stringify(state);
  if (key === lastSent) return;
  lastSent = key;
  win.webContents.send('center:state', state);
}

/** Something changed (a thread, an approval, Kip's answer). Only an open center is told: closed, it reads nothing. */
export function push(): void {
  if (!win || !up || pushTimer) return;
  pushTimer = setTimeout(() => {
    pushTimer = null;
    if (up) send();
  }, 150);
}
