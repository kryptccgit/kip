import * as applog from './applog';
import { BrowserWindow, screen } from 'electron';
import { openExternal } from './open';
import { onEveryDesktop, overlaysWork } from './overlays';
import type { DockState } from '../shared/types';

// The thread dock: a third window, transparent and always on top, along the right (or left) edge of the screen.
// A slim strip with a tile per thread: the ones the person pinned, and any that work, wait on them or just finished.
// It slides out on hover to show what each is doing and to answer approvals; a click opens the thread in the app.
//
// Built like Kip's island (island.ts): Windows sends no mouse moves to a click-through window, so main watches the
// cursor and lets the dock take the mouse only while it is over the box the page reports.

const SIZE = { w: 400, h: 760 };

export interface DockDeps {
  preload: string;
  load(win: BrowserWindow, hash: string): void;
  state(): DockState;
  side(): 'right' | 'left';
}

let deps: DockDeps;
let win: BrowserWindow | null = null;
let rect = { x: 0, y: 0, w: 0, h: 0 };
let over = false;
let pushTimer: ReturnType<typeof setTimeout> | null = null;
let watcher: ReturnType<typeof setInterval> | null = null;

export function init(d: DockDeps): void {
  deps = d;
  screen.on('display-metrics-changed', place);
  screen.on('display-removed', place);
  screen.on('display-added', place);
}

/** Flush with the chosen edge of the primary screen's work area (so it never covers the taskbar), centred top to bottom. */
export function place(): void {
  if (!win) return;
  const area = screen.getPrimaryDisplay().workArea;
  const h = Math.min(SIZE.h, area.height);
  const x = deps.side() === 'left' ? area.x : area.x + area.width - SIZE.w;
  win.setBounds({ x, y: Math.round(area.y + (area.height - h) / 2), width: SIZE.w, height: h });
}

export function show(): void {
  if (!overlaysWork()) return;
  if (win) {
    place();
    win.showInactive();
    return;
  }
  lastSent = ''; // a new window has seen nothing yet
  win = new BrowserWindow({
    // Its own name: a recorder lists windows by title, and picked this see-through one for the app's.
    title: 'Kip dock',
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
    focusable: false,
    show: false,
    backgroundColor: '#00000000',
    webPreferences: { preload: deps.preload, contextIsolation: true, nodeIntegration: false, sandbox: false, backgroundThrottling: false },
  });
  win.on('page-title-updated', (e) => e.preventDefault());
  // Never the main window's zoom (Settings, Appearance, Size): the hit test reads the box the page reports in its own pixels.
  win.webContents.setZoomMode('isolated');
  applog.watch(win.webContents, 'dock');
  win.setAlwaysOnTop(true, 'screen-saver');
  onEveryDesktop(win);
  win.setIgnoreMouseEvents(true, { forward: true });
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//.test(url)) void openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (e) => e.preventDefault());
  win.on('closed', () => {
    win = null;
    over = false;
  });
  deps.load(win, 'dock');
  win.once('ready-to-show', () => {
    place();
    win?.showInactive();
    push();
  });
  watcher ??= setInterval(watch, 40);
}

export function hide(): void {
  if (watcher) clearInterval(watcher);
  watcher = null;
  win?.destroy();
  win = null;
  over = false;
}

export const window = (): BrowserWindow | null => win;

export function setRect(r: { x: number; y: number; w: number; h: number }): void {
  rect = { x: Number(r?.x) || 0, y: Number(r?.y) || 0, w: Number(r?.w) || 0, h: Number(r?.h) || 0 };
}

/** On the strip, not the see-through rest of the window. */
function hit(c: { x: number; y: number }): boolean {
  if (!win || !rect.w) return false;
  const b = win.getBounds();
  const left = deps.side() === 'left';
  // A little extra at the screen's edge: the mouse thrown against it counts.
  const x0 = b.x + rect.x - (left ? 3 : 2);
  const x1 = b.x + rect.x + rect.w + (left ? 2 : 3);
  return c.x >= x0 && c.x <= x1 && c.y >= b.y + rect.y - 2 && c.y <= b.y + rect.y + rect.h + 2;
}

/** Whether a press here would land on the dock (desktop tools ask: it has Allow buttons). */
export const covers = (p: { x: number; y: number }): boolean => !!win && win.isVisible() && hit(p);

function watch(): void {
  if (!win || !win.isVisible() || !rect.w) return;
  const now = hit(screen.getCursorScreenPoint());
  if (now === over) return;
  over = now;
  win.setIgnoreMouseEvents(!over, { forward: true });
  win.webContents.send('dock:hover', over);
}

/** Something changed (a thread, a pin, an approval): tell the dock, a moment later so a burst is one update. */
/** What was sent last, so an update that changes nothing is not sent (streaming pushes many). */
let lastSent = '';
export function push(): void {
  if (!win || pushTimer) return;
  pushTimer = setTimeout(() => {
    pushTimer = null;
    const state = deps.state();
    const key = JSON.stringify(state);
    if (key === lastSent) return;
    lastSent = key;
    win?.webContents.send('dock:state', state);
  }, 150);
}
