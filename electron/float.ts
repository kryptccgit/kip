import { globalShortcut, Menu, screen, type BrowserWindow } from 'electron';
import { openOverlay, overlaysWork, watchCursor, type OverlayDeps } from './overlays';
import { SHORTCUT } from './island';
import { anchorOf, clampHead, FLOAT_PAD, FLOAT_SIZE, type FloatSize, type Pt } from '../shared/float';
import type { FloatState } from '../shared/types';

// Floating Kip: his head on the desktop, always on top, wherever the person drags it. A click opens a small chat with
// him beside it. An overlay of its own, with or without the island.
//
// Built like the island (island.ts): Windows sends no mouse moves to a click-through window, so main watches the cursor
// and lets the window take the mouse only over the boxes the page reports. The window keeps one size: the head sits in
// the corner of it that is nearest the screen's edge, so the chat always opens toward the middle of the screen.

const SIZE = { w: 356 + FLOAT_PAD * 2, h: 580 };

export interface FloatDeps extends OverlayDeps {
  state(): Omit<FloatState, 'at'>;
  size(): FloatSize;
  /** The middle of the head, as saved. */
  spot(): Pt | undefined;
  saveSpot(p: Pt): void;
  /** Ctrl+Alt+K is the island's while the island is on. */
  islandOn(): boolean;
  openApp(): void;
  turnOff(): void;
  /** Tests: never on the person's screen. */
  quiet(): boolean;
  log(level: 'info' | 'warn' | 'error', msg: string): void;
}

interface Box { x: number; y: number; w: number; h: number }

let deps: FloatDeps;
let win: BrowserWindow | null = null;
/** Turned on: its window is there, or on its way (openOverlay). */
let on = false;
let boxes: Box[] = [];
let over = false;
let head: Pt = { x: 0, y: 0 };
let at: FloatState['at'] = { right: true, bottom: true, room: SIZE.h };
let drag: { dx: number; dy: number; from: Pt; moved: boolean } | null = null;
let keyed = false;
let pushTimer: ReturnType<typeof setTimeout> | null = null;
/** Only while he is dragged: he follows the mouse closer than the shared look at it. */
let dragging: ReturnType<typeof setInterval> | null = null;

export function init(d: FloatDeps): void {
  deps = d;
  screen.on('display-metrics-changed', () => place());
  screen.on('display-removed', () => place());
  screen.on('display-added', () => place());
}

/** Put the window so that the head's middle is at `head`, in the corner `at` says. */
function setBounds(): void {
  if (!win) return;
  const half = FLOAT_SIZE[deps.size()] / 2 + FLOAT_PAD;
  win.setBounds({
    x: Math.round(at.right ? head.x + half - SIZE.w : head.x - half),
    y: Math.round(at.bottom ? head.y + half - SIZE.h : head.y - half),
    width: SIZE.w,
    height: SIZE.h,
  });
}

/** At the saved spot, or near the lower right corner. Always whole on a screen that is there. */
export function place(): void {
  if (!win || drag) return;
  const size = FLOAT_SIZE[deps.size()];
  const main = screen.getPrimaryDisplay().workArea;
  const want = deps.spot() ?? { x: main.x + main.width - size, y: main.y + main.height - size };
  const area = screen.getDisplayNearestPoint({ x: Math.round(want.x), y: Math.round(want.y) }).workArea;
  head = clampHead(want, area, size);
  at = anchorOf(head, area, size, SIZE.h);
  setBounds();
  push();
}

export function show(): void {
  if (!overlaysWork()) return;
  if (win) return place();
  on = true;
  openOverlay(deps, 'float', { title: 'Floating Kip', width: SIZE.w, height: SIZE.h }, () => on && !win, made);
  watchCursor('float', watch);
}

function made(w: BrowserWindow): void {
  // A new window has seen nothing yet.
  win = w;
  lastSent = '';
  over = false;
  boxes = [];
  w.setIgnoreMouseEvents(true, { forward: true });
  // The mouse let go somewhere the page did not see it.
  w.on('blur', () => drop());
  w.on('closed', () => void (win === w && (win = null)));
  w.once('ready-to-show', () => {
    if (win !== w) return;
    place();
    if (!deps.quiet()) w.showInactive();
    push();
  });
}

export function hide(): void {
  on = false;
  watchCursor('float', null);
  stopDrag();
  win?.destroy();
  win = null;
}

export const window = (): BrowserWindow | null => win;

/** Ctrl+Alt+K opens this chat while there is no island to open. Run after either overlay changes. */
export function syncKey(): void {
  const want = on && !deps.islandOn();
  if (want) {
    globalShortcut.unregister(SHORTCUT);
    keyed = globalShortcut.register(SHORTCUT, summon);
    if (!keyed) deps.log('warn', `float: ${SHORTCUT} is taken by another app`);
  } else {
    // With the island on, the key is already the island's: leave it be.
    if (keyed && !deps.islandOn()) globalShortcut.unregister(SHORTCUT);
    keyed = false;
  }
}

function summon(): void {
  if (!win) return;
  win.focus();
  win.webContents.send('float:summon');
}

/** The chat opened: it wants the keyboard. */
export function focus(): void {
  if (win && !deps.quiet()) win.focus();
}

export function setBoxes(list: unknown): void {
  boxes = (Array.isArray(list) ? list : []).slice(0, 4).map((r: Partial<Box>) => ({ x: Number(r?.x) || 0, y: Number(r?.y) || 0, w: Number(r?.w) || 0, h: Number(r?.h) || 0 }));
}

/** On his head or the chat, not the see-through rest of the window. */
function hit(c: Pt): boolean {
  if (!win) return false;
  const b = win.getBounds();
  return boxes.some((r) => r.w > 0 && c.x >= b.x + r.x - 2 && c.x <= b.x + r.x + r.w + 2 && c.y >= b.y + r.y - 2 && c.y <= b.y + r.y + r.h + 2);
}

/** Whether a press here would land on floating Kip (desktop tools ask: his chat is this app's own). */
export const covers = (p: Pt): boolean => !!win && win.isVisible() && hit(p);

function watch(c: Pt): void {
  if (!win) return;
  if (drag) {
    if (!drag.moved && Math.hypot(c.x - drag.from.x, c.y - drag.from.y) < 5) return;
    drag.moved = true;
    head = clampHead({ x: c.x - drag.dx, y: c.y - drag.dy }, screen.getDisplayNearestPoint(c).workArea, FLOAT_SIZE[deps.size()]);
    setBounds();
    return;
  }
  const now = hit(c);
  if (now === over) return;
  over = now;
  win.setIgnoreMouseEvents(!over, { forward: true });
  win.webContents.send('float:hover', over);
}

function stopDrag(): void {
  if (dragging) clearInterval(dragging);
  dragging = null;
  drag = null;
}

/** The mouse went down on the head: it follows the cursor until drop(). */
export function grab(): void {
  if (!win || drag) return;
  const c = screen.getCursorScreenPoint();
  drag = { dx: c.x - head.x, dy: c.y - head.y, from: c, moved: false };
  dragging ??= setInterval(() => watch(screen.getCursorScreenPoint()), 12);
}

/** Let go. True when it was moved; false is a click. */
export function drop(): boolean {
  if (!drag) return false;
  watch(screen.getCursorScreenPoint());
  const { moved } = drag;
  stopDrag();
  if (moved) {
    deps.saveSpot({ x: Math.round(head.x), y: Math.round(head.y) });
    place();
  }
  return moved;
}

/** The right click on his head. */
export function menu(): void {
  if (!win) return;
  Menu.buildFromTemplate([
    { label: 'Open Kip', click: () => deps.openApp() },
    { type: 'separator' },
    { label: 'Hide floating Kip', click: () => deps.turnOff() },
  ]).popup({ window: win });
}

/** What was sent last, so an update that changes nothing is not sent (streaming pushes many). */
let lastSent = '';
export function push(): void {
  if (!win || pushTimer) return;
  pushTimer = setTimeout(() => {
    pushTimer = null;
    if (!win) return;
    const state = full();
    const key = JSON.stringify(state);
    if (key === lastSent) return;
    lastSent = key;
    win.webContents.send('float:state', state);
  }, 120);
}

export const full = (): FloatState => ({ ...deps.state(), at });
