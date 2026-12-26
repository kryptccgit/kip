import { globalShortcut, screen, type BrowserWindow } from 'electron';
import { openOverlay, overlaysWork, watchCursor, type OverlayDeps } from './overlays';
import type { IslandState } from '../shared/types';

// Kip's island: a second, transparent, always-on-top window centred along the
// top edge of the screen. A small pill while nothing happens (Kip's face, a
// dot per working thread); it opens on hover, on its shortcut, or by itself
// when a thread waits on the person or just finished. Its see-through parts
// let clicks through to whatever is under it.
//
// From Kippy's top bar (Kippy/electron/hub.ts): Windows sends no mouse moves
// to a click-through window, so main watches the cursor and lets the island
// take the mouse only while it is over the pill or panel.

const SIZE = { w: 600, h: 560 };
export const SHORTCUT = 'CommandOrControl+Alt+K';

export interface IslandDeps extends OverlayDeps {
  state(): IslandState;
  log(level: 'info' | 'warn' | 'error', msg: string): void;
}

let deps: IslandDeps;
let win: BrowserWindow | null = null;
/** Turned on: its window is there, or on its way (openOverlay). */
let on = false;
let rect = { x: 0, y: 0, w: 0, h: 0 };
let over = false;
/** The ask box has the keyboard: the island stays open until it is let go. Never a reason to take the mouse: the window is
 * far taller than what it draws, and a click under the panel belongs to the app there (it also lets go of the keyboard). */
let typing = false;
let pushTimer: ReturnType<typeof setTimeout> | null = null;

export function init(d: IslandDeps): void {
  deps = d;
  screen.on('display-metrics-changed', place);
  screen.on('display-removed', place);
  screen.on('display-added', place);
}

function place(): void {
  if (!win) return;
  const area = screen.getPrimaryDisplay().bounds;
  win.setBounds({ x: Math.round(area.x + (area.width - SIZE.w) / 2), y: area.y, width: SIZE.w, height: SIZE.h });
}

export function show(): void {
  if (!overlaysWork()) return;
  if (win) {
    place();
    win.showInactive();
    return;
  }
  on = true;
  openOverlay(deps, 'island', { title: 'Kip island', width: SIZE.w, height: SIZE.h }, () => on && !win, made);
  watchCursor('island', watch);
  // The shortcut may still be the one that brings a hidden island back: it opens the island from now on.
  globalShortcut.unregister(SHORTCUT);
  take(summon);
}

let retry: ReturnType<typeof setTimeout> | undefined;
/** A copy of this app that is still closing holds the shortcut for a moment: asked three times more. */
function take(run: () => void, again = 0): void {
  clearTimeout(retry);
  if (globalShortcut.register(SHORTCUT, run)) return;
  if (again < 3) retry = setTimeout(() => take(run, again + 1), 10_000);
  if (!again) deps.log('warn', `island: ${SHORTCUT} is taken by another app`);
}

function made(w: BrowserWindow): void {
  win = w;
  // A new window has seen nothing yet.
  lastSent = '';
  over = false;
  typing = false;
  w.setIgnoreMouseEvents(true, { forward: true });
  // Clicking elsewhere takes the keyboard away: the island may close again.
  w.on('blur', () => setTyping(false));
  w.on('closed', () => void (win === w && (win = null)));
  w.once('ready-to-show', () => {
    if (win !== w) return;
    place();
    w.showInactive();
    push();
  });
}

/** Take the island off the screen. With wake (hidden from its own button), the shortcut still brings it back. */
export function hide(wake?: () => void): void {
  clearTimeout(retry);
  globalShortcut.unregister(SHORTCUT);
  on = false;
  watchCursor('island', null);
  win?.destroy();
  win = null;
  if (wake) take(wake);
}

export const window = (): BrowserWindow | null => win;

/** The shortcut: open the island with the ask box ready. */
function summon(): void {
  if (!win) return;
  setTyping(true);
  win.focus();
  win.webContents.send('island:summon');
}

export function setRect(r: { x: number; y: number; w: number; h: number }): void {
  rect = { x: Number(r?.x) || 0, y: Number(r?.y) || 0, w: Number(r?.w) || 0, h: Number(r?.h) || 0 };
}

export function setTyping(on: boolean): void {
  if (typing === on) return;
  typing = on;
  if (!win) return;
  win.webContents.send('island:typing', on);
}

/** The ask box wants the keyboard (a click into it): give the island the focus. */
export function focus(): void {
  if (!win) return;
  setTyping(true);
  win.focus();
}

/** On the pill or panel, not the see-through rest of the window. */
function hit(c: { x: number; y: number }): boolean {
  if (!win || !rect.w) return false;
  const b = win.getBounds();
  // A little extra at the very top: the mouse thrown against the top edge counts.
  return c.x >= b.x + rect.x - 4 && c.x <= b.x + rect.x + rect.w + 4 && c.y >= b.y - 2 && c.y <= b.y + rect.y + rect.h + 2;
}

/** Whether a press here would land on the island (desktop tools ask: it has Allow buttons). */
export const covers = (p: { x: number; y: number }): boolean => !!win && win.isVisible() && hit(p);

function watch(at: { x: number; y: number }): void {
  if (!win || !win.isVisible() || !rect.w) return;
  const now = hit(at);
  if (now === over) return;
  over = now;
  win.setIgnoreMouseEvents(!over, { forward: true });
  win.webContents.send('island:hover', over);
}

/** Something changed (a thread, an automation): tell the island, a moment later so a burst is one update. */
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
    win?.webContents.send('island:state', state);
  }, 120);
}
