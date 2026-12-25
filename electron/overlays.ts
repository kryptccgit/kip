import { app, BrowserWindow, screen, type BrowserWindowConstructorOptions, type Point } from 'electron';
import * as applog from './applog';
import { openExternal } from './open';
import { overlaysWorkOn } from '../shared/overlays';

// What the island, floating Kip, the dock and the command center share: how their windows are made, and the one timer
// that looks where the mouse is.

/** The island, floating Kip and the dock. The command center is an ordinary focused window and does not ask. */
export const overlaysWork = (): boolean => overlaysWorkOn(process.platform, process.env, app.commandLine.getSwitchValue('ozone-platform'));

export interface OverlayDeps {
  preload: string;
  load(win: BrowserWindow, hash: string): void;
}

/** The overlays that are up, oldest first. */
const live: BrowserWindow[] = [];
let queue: Promise<void> = Promise.resolve();

/**
 * A see-through window on top of everything, with the app's page on `#hash`. The first one is an ordinary window; the
 * next ones are opened from its page, because a window opened by a page of the same site runs in that page's process,
 * and a process of its own cost some 30 MB for each overlay. Closing the first leaves the others. That takes a moment:
 * `wanted` is asked right before it is made (it may have been turned off since), and `made` gets it before it loads.
 */
export function openOverlay(d: OverlayDeps, hash: string, options: BrowserWindowConstructorOptions, wanted: () => boolean, made: (win: BrowserWindow) => void): void {
  const all: BrowserWindowConstructorOptions = {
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
    ...options,
    webPreferences: { preload: d.preload, contextIsolation: true, nodeIntegration: false, sandbox: false, backgroundThrottling: false },
  };
  const start = (win: BrowserWindow): void => {
    dress(win, hash, () => d.load(win, hash));
    made(win);
  };
  queue = queue
    .then(async () => {
      const host = live.find((w) => !w.webContents.isCrashed());
      // Closed while it loads: the next one stands alone.
      if (host?.webContents.isLoadingMainFrame())
        await new Promise<void>((done) => {
          host.webContents.once('did-stop-loading', () => done());
          host.once('closed', () => done());
        });
      if (!wanted() || (host && !host.isDestroyed() && (await beside(host, hash, all, start)))) return;
      const win = new BrowserWindow(all);
      start(win);
      d.load(win, hash);
    })
    .catch((e: Error) => applog.write('error', hash, `the window could not be made: ${e.message}`));
}

/** Opened from the page of an overlay that is up. False when it could not. */
async function beside(host: BrowserWindow, hash: string, options: BrowserWindowConstructorOptions, start: (win: BrowserWindow) => void): Promise<boolean> {
  const wc = host.webContents;
  let opened = false;
  const got = (win: BrowserWindow): void => {
    opened = true;
    start(win);
  };
  wc.once('did-create-window', got);
  // For this one call: anything else the page opens is still refused (deny, below).
  wc.setWindowOpenHandler(() => ({ action: 'allow', outlivesOpener: true, overrideBrowserWindowOptions: options }));
  // Closed while its page loads, Electron never answers, and every later overlay would wait behind this one.
  let gone = (): void => undefined;
  const closed = new Promise<void>((done) => host.once('closed', (gone = done)));
  try {
    await Promise.race([closed, wc.executeJavaScript(`void window.open(location.href.split('#')[0] + '#${hash}', '_blank')`, true)]);
  } catch {
    /* gone meanwhile: a window of its own */
  }
  host.off('closed', gone);
  if (!host.isDestroyed()) {
    wc.off('did-create-window', got);
    deny(host);
  }
  return opened;
}

/** Links open in the real browser, never inside the app. */
function deny(win: BrowserWindow): void {
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//.test(url)) void openExternal(url);
    return { action: 'deny' };
  });
}

function dress(win: BrowserWindow, name: string, load: () => void): void {
  live.push(win);
  win.on('closed', () => live.splice(live.indexOf(win), 1));
  // Its own name: a recorder lists windows by title, and picked this see-through one for the app's.
  win.on('page-title-updated', (e) => e.preventDefault());
  // Never the main window's zoom (Settings, Appearance, Size): the hit test reads the box the page reports in its own pixels.
  win.webContents.setZoomMode('isolated');
  applog.watch(win.webContents, name);
  win.setAlwaysOnTop(true, 'screen-saver');
  onEveryDesktop(win);
  deny(win);
  // The first one is its own page, for a window opened from another's.
  win.webContents.on('will-navigate', (e) => void (win.webContents.getURL() && e.preventDefault()));
  // They share a process, so one that dies takes them all: each loads again, once in two minutes.
  let revived = 0;
  win.webContents.on('render-process-gone', (_e, r) => {
    if (r.reason === 'clean-exit' || Date.now() - revived < 120_000) return;
    revived = Date.now();
    setTimeout(() => {
      if (win.isDestroyed() || !win.webContents.isCrashed()) return;
      // Gone before its first page was there: nothing to load again.
      if (win.webContents.getURL()) win.webContents.reload();
      else load();
    }, 500);
  });
}

/**
 * On every desktop, over full-screen apps where the system allows it. Without skipTransformProcessType, macOS turns the
 * whole app into one with no Dock icon, no Cmd+Tab entry and no menu bar as soon as one overlay is made.
 */
const onEveryDesktop = (win: BrowserWindow): void => win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true, skipTransformProcessType: true });

const eyes = new Map<string, (at: Point) => void>();
let timer: ReturnType<typeof setInterval> | null = null;

/** Tell `see` where the mouse is, 25 times a second, until it is called again with null. One timer and one look for every overlay. */
export function watchCursor(name: string, see: ((at: Point) => void) | null): void {
  if (see) eyes.set(name, see);
  else eyes.delete(name);
  if (eyes.size) {
    timer ??= setInterval(() => {
      const at = screen.getCursorScreenPoint();
      for (const f of eyes.values()) f(at);
    }, 40);
  } else if (timer) {
    clearInterval(timer);
    timer = null;
  }
}
