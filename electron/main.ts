import './datadir';
import os from 'node:os';
import { openExternal, openPage } from './open';
import * as awake from './awake';
import { app, BrowserWindow, clipboard, ClipboardItem, dialog, ipcMain, Menu, nativeImage, nativeTheme, net, Notification, powerMonitor, screen, session, shell, systemPreferences, Tray } from 'electron';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import fs from 'node:fs';
import { execFile, execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { claudeLabel, firstModel, KIP, MODELS, MODES, type CutOff, type WorkKind, type ThreadMeta as JMeta, type DbConnection, type DockState, type CenterState, type PlateUsed, type PlateWhere, type RepingStart, type InstrReport, type Settings as AppSettings, type ApprovalRule, type Automation, type Connector, type OpenAgent, type Decision, type PhoneState, type DiffScope, type Effort, type BrowserState, type CompareResult, type IslandState, type LeftOff, type LimitInfo, type MemoryFact, type OutgoingAttachment, type ThreadOrganise, type PermissionMode, type Project, type ProviderConfig, type ScanTarget, type ScopeState, type Settings, type Task, type ThreadEvent, type ThreadMeta, type ThreadView } from '../shared/types';
import { modeRank, savedMode } from '../shared/agentmodes';
import { TOKEN_PRESETS } from '../shared/tokenPresets';
import { agentLabel } from '../shared/modelNames';
import { cardName, farSay } from '../shared/linked';
import { PLUGINS } from '../shared/plugins';
import { APP, appFolder, OLD_APPS } from './datadir';
import * as secretguard from './secretguard';
import * as envvars from './envvars';
import * as compareset from './compareset';
import * as promptcheck from './promptcheck';
import * as applog from './applog';
import * as activity from './activity';
import * as attachments from './attachments';
import * as backdrops from './backdrops';
import * as myprofiles from './myprofiles';
import * as automations from './automations';
import * as journal from './journal';
import type { AddonShare } from '../shared/addons';
import * as addons from './addons';
import * as githubacct from './githubacct';
import * as brain from './brain';
import * as learn from './learn';
import * as routes from './routes';
import * as findings from './findings';
import * as chief from './chief';
import * as cli from './cli';
import * as cliextra from './cliextra';
import * as cliwork from './cliextra/work';
import * as cliseat from './cliseat';
import * as crew from './crew';
import * as clash from './clash';
import * as guard from './guard';
import * as memory from './memory';
import * as phone from './phone';
import * as discordbot from './discordbot';
import * as free from './free';
import { freeKeyId, type FreeSourceSetting } from '../shared/free';
import * as freefind from './freefind';
import * as sessions from './sessions';
import * as queue from './queue';
import * as prwatch from './prwatch';
import * as servers from './servers';
import * as settle from './settle';
import * as projectfile from './projectfile';
import * as projecttrust from './projecttrust';
import * as triggers from './triggers';
import * as flowsteps from './flowsteps';
import { flowOf } from '../shared/flow';
import { outWords } from '../shared/out';
import { endOf, waits, whenAt } from '../shared/turnend';
import { overWords } from '../shared/when';
import { withScheme } from '../shared/serveraddr';
import { serviceOf } from '../shared/accounts';
import { insteadOf, startModel } from '../shared/startson';
import * as updates from './updates';
import * as prompts from './prompts';
import * as usage from './usage';
import * as island from './island';
import * as dock from './dock';
import * as float from './float';
import { overlaysWork, type OverlayDeps } from './overlays';
import { floatSize } from '../shared/float';
import * as center from './center';
import * as live from './live';
import * as livefiles from './livefiles';
import * as look from './look';
import * as speechmodel from './speechmodel';
import * as plates from './plates';
import * as reping from './reping';
import * as parakeet from './parakeet';
import * as instrfiles from './instrfiles';
import * as cachefit from './cachefit';
import { centerKey } from '../shared/center';
import { cleanLook } from '../shared/look';
import { filesUsed, keepLive, profileOp, profilesOf, type ProfileOp } from '../shared/profile';
import * as route from './route';
import * as search from './search';
import * as scan from './scan';
import { startsOnAuto } from '../shared/agentTiers';
import * as newmodels from './newmodels';
import { testEnv } from './testenv';
import * as breaker from './breaker';
import * as browser from './browser';
import * as kip from './kip';
import * as kiplook from './kiplook';
import * as kipset from './kipset';
import * as widgets from './widgets';
import * as overview from './overview';
import * as oauth from './oauth';
import * as files from './files';
import * as editor from './editor';
import { fileRef } from '../shared/filelink';
import * as exporter from './exporter';
import * as terminal from './terminal';
import * as tidy from './tidy';
import * as store from './store';
import * as templates from './templates';
import * as profiles from './profiles';
import * as desktop from './desktop';
import * as vphone from './vphone';
import * as android from './android';
import * as plugins from './plugins';
import * as packs from './packs';
import * as ocr from './ocr';
import * as imagegen from './imagegen';
import * as share from './share';
import * as spread from './spread';
import * as recording from './recording';
import * as docker from './docker';
import * as secretask from './secretask';
import * as agentlimits from './agentlimits';
import * as databases from './databases';
import * as codesearch from './codesearch';
import * as piper from './piper';
import * as kryptpay from './kryptpay';
import * as kryptbio from './kryptbio';
import * as forge from './forge';
import * as issues from './issues';
import * as agentmodels from './agentmodels';
import * as agentprogram from './agentprogram';
import * as localwindow from './localwindow';
import * as aiscan from './aiscan';
import * as kipwork from './kipwork';
import { HUBS } from './hubs';
import * as hubproxy from './hubproxy';
import * as trim from './trim';
import * as link from './link';
import * as sharing from './sharing';
import * as ruleideas from './ruleideas';
import * as hooks from './hooks';
import * as verify from './verify';
import { guessOf, kindOf, scoresOf, wasteOf } from '../shared/work';
import * as skillfiles from './skillfiles';
import * as agentkit from './agentkit';
import * as mcpfiles from './mcpfiles';
import * as mcpwait from './mcpwait';
import * as bus from './bus';
import * as runner from './runner';
import * as accounts from './accounts';
import * as acp from './acp';
import * as git from './git';
import * as goal from './goal';
import * as pane from './pane';
import * as review from './review';
import * as providers from './providers';
import * as connectors from './connectors';
import * as secrets from './secrets';
import * as voice from './voice';
import * as watchdog from './watchdog';
import { zip } from './zip';
import { setPresence, startDiscordPresence, stopDiscordPresence } from './discord';

// Only a dev run loads from the vite server: an installed app never takes its window from the environment.
const DEV_URL = app.isPackaged ? undefined : process.env.VITE_DEV_SERVER_URL;
let win: BrowserWindow | null = null;
let tray: Tray | null = null;

/**
 * macOS and Linux: an app opened from the Dock, Finder or a desktop menu gets the system's short PATH, so programs
 * from Homebrew, nvm or ~/.local (npx, node, code, gh, ffmpeg) are not found by anything the app starts. Ask the
 * person's login shell for its PATH once, and put what it adds in front. Never blocks start-up for more than 5 s.
 */
function loginPath(): void {
  if (process.platform === 'win32') return;
  const have = (process.env.PATH ?? '').split(':').filter(Boolean);
  let more: string[] = [];
  try {
    const out = execFileSync(process.env.SHELL || (process.platform === 'darwin' ? '/bin/zsh' : '/bin/sh'), ['-ilc', 'printf "__KP__%s__KP__" "$PATH"'], {
      encoding: 'utf8',
      timeout: 5000,
      // An interactive shell ignores the default SIGTERM, and Node would then wait for as long as it runs.
      killSignal: 'SIGKILL',
      stdio: ['ignore', 'pipe', 'ignore'],
      env: { ...process.env, DISABLE_AUTO_UPDATE: 'true' },
    });
    const m = /__KP__(.*?)__KP__/s.exec(out);
    if (m) more = m[1].split(':').filter(Boolean);
  } catch {
    // No login shell answer: fall back to the usual places that exist.
  }
  if (!more.length) more = ['/opt/homebrew/bin', '/usr/local/bin', path.join(os.homedir(), '.local/bin')].filter((d) => fs.existsSync(d));
  const add = more.filter((d) => !have.includes(d));
  if (add.length) process.env.PATH = [...add, ...have].join(':');
}
let quitting = false;
/** Started with the computer: stay in the tray until opened. macOS gives a login item no arguments: there it is asked once ready. */
let startHidden = process.argv.includes('--hidden');

const log = (level: 'info' | 'warn' | 'error', msg: string): void => {
  applog.write(level, 'main', msg);
  applog.echo(level, msg);
};

/** A scratch chat's folder goes to the bin. The agent that worked in it may hold it for a moment longer: asked again for half a minute, or it stayed for good (a user's log, 2026-12-26). */
async function binned(dir: string): Promise<void> {
  for (let n = 0; ; n++) {
    try {
      return await shell.trashItem(dir);
    } catch (e) {
      if (!fs.existsSync(dir)) return;
      if (n >= 5) return log('warn', `scratch folder kept: ${(e as Error).message}`);
      await new Promise((r) => setTimeout(r, 2_000 + n * 2_000));
    }
  }
}

if (!app.requestSingleInstanceLock()) app.quit();
attachments.registerScheme();
// A start in the background (sign-in, the kip command) that finds Kip running already brings nothing to the front.
app.on('second-instance', (_e, argv) => void (argv.includes('--hidden') || showWindow()));

/** Start-up has reached its window. Asked for before that (a second launch, the Dock), it opens shown when start-up gets there: a window made earlier would answer nothing. */
let started = false;
let asked = false;
/**
 * A start in the background (with the computer, or by the kip command) loads no window, and holds back what only a person
 * looking at the app needs: the overlays, reading plans, looking for models. The kip command, the phone, Discord and
 * automations work. The first time any part of Kip is opened, all of it runs.
 */
let quiet = false;
const held: Array<() => void> = [];
const whenOpened = (run: () => unknown): void => {
  if (quiet) held.push(() => void run());
  else void run();
};
function opened(): void {
  if (!quiet) return;
  quiet = false;
  log('info', 'opened: the rest of the app starts');
  for (const run of held.splice(0)) {
    try {
      run();
    } catch (e) {
      log('warn', `after opening: ${(e as Error).message}`);
    }
  }
  syncTray();
}

function showWindow(): void {
  if (!started) {
    asked = true;
    return;
  }
  // After the window: it comes first.
  if (quiet) setTimeout(opened, 0);
  if (!win) return createWindow(true);
  if (win.isMinimized()) win.restore();
  win.show();
  win.focus();
  if (win.webContents.isCrashed()) win.webContents.reload();
}

/** The window in the app's own look, for when the person's own left nothing to press in it (ownLook in src/main.tsx). A new place in the same page: nothing loads again. */
function showOwnLook(): void {
  showWindow();
  if (!win) return;
  if (DEV_URL) void win.loadURL(`${DEV_URL}#?safe`);
  else void win.loadFile(path.join(__dirname, '../dist/index.html'), { hash: '?safe' });
}

/** The window's page process died (out of memory): load it again once by itself, then ask. Threads and what waits on the person live here, so nothing of them is lost. */
let revivedAt = 0;
function revive(w: BrowserWindow): void {
  if (quitting || w.isDestroyed()) return;
  if (Date.now() - revivedAt > 120_000) {
    revivedAt = Date.now();
    setTimeout(() => !w.isDestroyed() && w.webContents.isCrashed() && w.webContents.reload(), 500);
    return;
  }
  // In the tray: showWindow loads it when the person opens it.
  if (!w.isVisible()) return;
  void dialog
    .showMessageBox(w, { type: 'error', title: 'Kip Agent', message: 'This window stopped working again.', detail: 'Your threads are safe, and agents that are working carry on.', buttons: ['Load it again', 'Quit'], defaultId: 0, cancelId: 0, noLink: true })
    .then(({ response }) => {
      if (response === 1) {
        quitting = true;
        app.quit();
      } else if (!w.isDestroyed() && w.webContents.isCrashed()) w.webContents.reload();
    });
}

/** Nothing brings the window back from the tray, so closing it quits: with an agent at work, ask first. */
let askingClose = false;
function askClose(w: BrowserWindow): void {
  if (askingClose) return;
  askingClose = true;
  // Closed from the taskbar: the question would sit behind a minimized window.
  if (w.isMinimized()) w.restore();
  void dialog
    .showMessageBox(w, { type: 'warning', title: 'Kip Agent', message: 'An agent is still working.', detail: 'Closing the window quits Kip and stops it.', buttons: ['Keep working', 'Close anyway'], defaultId: 0, cancelId: 0, noLink: true })
    .then(({ response }) => {
      if (response !== 1) return;
      quitting = true;
      app.quit();
    })
    .finally(() => {
      askingClose = false;
    });
}

/** Write a file the person picked a place for. Refused (open elsewhere, no rights, disk full): say so, and answer null like a cancelled save. */
function writePicked(file: string, data: string | Buffer): string | null {
  try {
    fs.writeFileSync(file, data);
    return file;
  } catch (e) {
    watchdog.during(() => dialog.showErrorBox('Could not save the file', `${(e as Error).message}\n\nIf it is open in another program, close it there or pick another name.`));
    return null;
  }
}

/** In the tray for as long as Kip runs: closing the window leaves the kip command, automations and the phone working. */
function syncTray(): void {
  const s = store.settings();
  const drawn = overlaysWork();
  // Tucked away counts as hidden: "Show" is what brings it back.
  const on = { island: s.island && !s.islandTucked && !quiet, float: !!s.float && !quiet, dock: !!s.dock && !s.dockTucked && !quiet };
  if (!s.keepInTray) {
    if (tray) {
      tray.destroy();
      tray = null;
      // The window was hidden to the tray: with no tray to come back from, it shows again rather than run unseen.
      if (!quitting && (win ? !win.isDestroyed() && !win.isVisible() : rested) && !testEnv('KRYPT_STAY_HIDDEN')) showWindow();
    }
    return;
  }
  if (!tray) {
    const icon = nativeImage.createFromPath(path.join(__dirname, '../resources/krypt.png')).resize({ width: 16, height: 16 });
    tray = new Tray(icon);
    tray.on('click', showWindow);
  }
  tray.setToolTip('Kip Agent');
  tray.setContextMenu(
    Menu.buildFromTemplate([
      { label: 'Open Kip', click: showWindow },
      { label: 'Open Kip in its own look', click: showOwnLook },
      ...(drawn
        ? [
            { label: on.island ? "Hide Kip's bar" : "Show Kip's bar", click: () => setIsland(!on.island, true) },
            { label: on.float ? 'Hide floating Kip' : 'Show floating Kip', click: () => setFloat(!on.float) },
            { label: on.dock ? 'Hide the thread dock' : 'Show the thread dock', click: () => setDock(!on.dock) },
          ]
        : []),
      ...(s.center !== false ? [{ label: 'Open the command center', click: () => center.open() }] : []),
      { type: 'separator' },
      {
        label: 'Quit',
        click: () => {
          quitting = true;
          app.quit();
        },
      },
    ]),
  );
}

/** The main window's zoom from the person's look. Only this window: the island's hit test counts in its own pixels. */
function setZoom(): void {
  const f = cleanLook(store.settings().look).scale;
  if (win && !win.isDestroyed() && win.webContents.getZoomFactor() !== f) win.webContents.setZoomFactor(f);
}

/** The window's own buttons and what is behind the page while it loads, light or dark. */
const isLight = (): boolean => {
  const { mode } = cleanLook(store.settings().look);
  return mode === 'light' || (mode === 'system' && !nativeTheme.shouldUseDarkColors);
};
const buttons = (): { color: string; symbolColor: string; height: number } => ({ color: '#00000000', symbolColor: isLight() ? '#16161dcc' : '#ffffffcc', height: 40 });
function setTone(): void {
  if (!win || win.isDestroyed()) return;
  if (process.platform !== 'darwin') win.setTitleBarOverlay(buttons());
  win.setBackgroundColor(isLight() ? '#EEEEF2' : '#050409');
}

/** Another look is in use: the zoom, and the overlay windows. The main window takes it from its settings. */
function lookChanged(s: Settings): void {
  setZoom();
  setTone();
  live.restyle();
  for (const w of [island, dock, float, center, live]) w.window()?.webContents.send('look:changed', s.look);
}

/** Do something with the list of profiles and tell every window. The window's own way in, and an imported file's. */
/** What a profile put on: saved, and on every window. */
function wearLook(patch: Partial<Settings>): Settings {
  const settings = store.saveSettings(patch);
  // Renaming or moving one changes nothing on screen.
  if ('look' in patch) lookChanged(settings);
  win?.webContents.send('settings:changed', settings);
  return settings;
}
function doProfile(op: ProfileOp): { settings: Settings; error?: string } {
  const patch = profileOp(store.settings(), op);
  if (typeof patch === 'string') return { settings: store.settings(), error: patch };
  return { settings: wearLook(patch) };
}

/** Kip's bar on or off from outside Settings (its own Hide button, the tray, Ctrl+Alt+K). Hidden that way, Ctrl+Alt+K brings it back. */
function setIsland(on: boolean, wakeable = false): void {
  // Turned on from the tray or the shortcut: it shows in full, not tucked.
  const s = store.saveSettings(on ? { island: on, islandTucked: false } : { island: on });
  if (on) opened();
  if (on) island.push();
  if (on) island.show();
  else island.hide(wakeable ? () => setIsland(true) : undefined);
  if (s.float) float.syncKey();
  syncTray();
  win?.webContents.send('settings:changed', s);
}

/** Floating Kip on or off from outside Settings (his own menu, the tray). */
function setFloat(on: boolean): void {
  const s = store.saveSettings({ float: on });
  if (on) opened();
  syncFloat();
  syncTray();
  win?.webContents.send('settings:changed', s);
}
function syncFloat(): void {
  if (store.settings().float) float.show();
  else float.hide();
  float.syncKey();
}

/** Whether the person switched our start entry off in their system's own settings (Task Manager, Login Items, the desktop's list). */
function loginRefused(file: string): boolean {
  if (!store.settings().loginSet) return false;
  if (process.platform === 'linux') return !fs.existsSync(file) || /^(Hidden=true|X-GNOME-Autostart-enabled=false)\s*$/m.test(fs.readFileSync(file, 'utf8'));
  const now = app.getLoginItemSettings({ args: ['--hidden'] });
  if (process.platform === 'darwin') return !now.openAtLogin;
  return now.launchItems.some((i) => i.path.toLowerCase() === process.execPath.toLowerCase() && !i.enabled);
}

/** `start`: at the app's own start, where a switch turned off outside the app counts as a no. A change in Settings is what the person wants now. */
function syncLogin(start = false): void {
  // A copy on a data folder of its own (the smoke test) once pointed the entry of the installed app at itself.
  if (!cli.installed()) return;
  const entry = path.join(process.env.XDG_CONFIG_HOME || path.join(os.homedir(), '.config'), 'autostart', 'krypt-agent.desktop');
  try {
    if (start && store.settings().openAtLogin && loginRefused(entry)) {
      store.saveSettings({ openAtLogin: false });
      log('info', "start with the computer: switched off in the system's settings");
      // Left as it is: writing the entry again would switch it back on.
      return;
    }
  } catch (e) {
    log('warn', `start with the computer: ${(e as Error).message}`);
  }
  if (store.settings().openAtLogin !== !!store.settings().loginSet) store.saveSettings({ loginSet: store.settings().openAtLogin });
  // Electron registers login items on Windows and macOS only. On Linux it is a desktop entry in the autostart folder.
  if (process.platform === 'linux') {
    const file = entry;
    try {
      if (!store.settings().openAtLogin) {
        if (fs.existsSync(file)) fs.rmSync(file);
        return;
      }
      // A quoted Exec argument: the string escapes apply first, then the quoting ones, so each escape is doubled.
      const exe = (process.env.APPIMAGE || process.execPath).replace(/\\/g, '\\\\\\\\').replace(/(["`$])/g, '\\\\$1').replace(/%/g, '%%');
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, `[Desktop Entry]\nType=Application\nName=Kip Agent\nExec="${exe}" --hidden\nNoDisplay=true\nX-GNOME-Autostart-enabled=true\n`);
    } catch (e) {
      log('warn', `start with the computer: ${(e as Error).message}`);
    }
    return;
  }
  app.setLoginItemSettings({ openAtLogin: store.settings().openAtLogin, args: ['--hidden'] });
}

function createWindow(visible = true): void {
  win = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 980,
    minHeight: 620,
    show: false,
    // Started hidden, the page must know it. Otherwise it counts as on screen, and after a few seconds of a streaming answer
    // Chromium never returns from scrolling it: the window then opens dead. (`ready-to-show` does not fire; only a shown start uses it.)
    paintWhenInitiallyHidden: visible,
    backgroundColor: isLight() ? '#EEEEF2' : '#050409',
    title: 'Kip Agent',
    icon: path.join(__dirname, '../resources/krypt.png'),
    titleBarStyle: 'hidden',
    titleBarOverlay: process.platform === 'darwin' ? undefined : buttons(),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      // The preview panel shows the app a thread is building in a <webview> (locked down in will-attach-webview).
      webviewTag: true,
    },
  });
  const wide = rested?.wide;
  if (rested && screen.getAllDisplays().some((d) => overlaps(d.workArea, rested!.bounds))) {
    const b = rested.bounds;
    win.setBounds(b);
    // Electron makes a window with its own title bar a little larger than asked: taken off again, or it grows each time.
    const n = win.getNormalBounds();
    win.setBounds({ ...b, width: 2 * b.width - n.width, height: 2 * b.height - n.height });
  }
  rested = null;
  win.once('ready-to-show', () => {
    if (!visible) return;
    if (wide) win?.maximize();
    win?.show();
  });
  // The person's text size (Settings, Appearance): the main window's zoom. Isolated, because by default Chromium shares a zoom
  // across windows of one origin, and the island loads the same page: its hit test counts in its own pixels.
  win.webContents.setZoomMode('isolated');
  win.webContents.on('did-finish-load', setZoom);
  applog.watch(win.webContents, 'window');
  const w = win;
  w.webContents.on('render-process-gone', (_e, d) => d.reason !== 'clean-exit' && revive(w));
  // A queued message whose editor was open there no longer waits for it.
  w.webContents.on('render-process-gone', () => queue.editorsGone());
  w.webContents.on('did-start-navigation', (d) => {
    if (!d.isMainFrame || d.isSameDocument) return;
    pageUp = false;
    queue.editorsGone();
  });
  // Back in front: the plan may have been used elsewhere meanwhile (the limit readout, refreshPlan).
  win.on('focus', () => (void refreshPlan(false, true), void refreshAgents()));
  win.on('show', () => (void refreshPlan(false, true), void refreshAgents()));
  // Closing the window hides it: Kip stays in the tray (syncTray).
  win.on('close', (e) => {
    if (quitting) return;
    if (tray) {
      e.preventDefault();
      win?.hide();
      stillHere();
      restLater();
      return;
    }
    if (testEnv('KRYPT_STAY_HIDDEN') || !store.threads().some((t) => runner.isRunning(t.id))) return;
    e.preventDefault();
    askClose(w);
  });
  widgets.guard(win.webContents);
  // Links open in the real browser, never inside the app.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//.test(url)) void openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (e, url) => {
    // The app's own page may load again (a reload, the error screen's retry); nothing else may replace it.
    if (DEV_URL && url.startsWith(DEV_URL)) return;
    if (!DEV_URL && url.split('#')[0] === win?.webContents.getURL().split('#')[0]) return;
    e.preventDefault();
    if (/^https?:\/\//.test(url)) void openExternal(url);
  });
  if (DEV_URL) void win.loadURL(DEV_URL);
  else void win.loadFile(path.join(__dirname, '../dist/index.html'));
  win.on('closed', () => {
    win = null;
    pageUp = false;
    untold = [];
    queue.editorsGone();
    // Unloaded in the tray: agents go on, with their preview pages.
    if (rested) return;
    // The agents' hidden preview pages are windows too: without this they would keep the app running unseen.
    pane.shutdown();
    // No tray to come back from: the island alone would keep the app running unseen.
    if (!tray && !quitting) app.quit();
  });
}

/**
 * Closed to the tray for a while, the window is unloaded: its page is most of what the app holds in memory. The page has
 * the last word (leave in src/lib/rest.ts): it says no while anything in it would be lost, and is asked again later. The
 * next opening makes a new window that goes on where this one was. Everything else runs in main and doesn't notice.
 */
const REST_MS = Number(testEnv('KRYPT_REST_MS')) || 10 * 60_000;
let restTimer: ReturnType<typeof setTimeout> | undefined;
/** The unloaded window's place on the screen, until there is a new one. */
let rested: { bounds: Electron.Rectangle; wide: boolean } | null = null;
let left: LeftOff | undefined;
/** The threads that were on screen. One that cannot be read now is left out. */
function leftViews(): ThreadView[] {
  if (!left) return [];
  const { activeThreadId: at, besideTid, showSide } = left.state;
  return [at, besideTid, showSide && at ? store.thread(at)?.sideId : null].flatMap((tid) => {
    try {
      return (tid && threadView(tid)) || [];
    } catch (e) {
      log('warn', `the window opens without a thread: ${(e as Error).message}`);
      return [];
    }
  });
}
const away = (): boolean => !!win && !win.isDestroyed() && !win.isVisible() && !!tray && !quitting;
function restLater(): void {
  clearTimeout(restTimer);
  restTimer = setTimeout(() => {
    if (!away()) return;
    win!.webContents.send('app:rest');
    restLater();
  }, REST_MS);
  restTimer.unref();
}
function rest(to: LeftOff | null): void {
  // A file dialog or a question of this window's is still open.
  if (!to || !away() || !pageUp || !win!.isEnabled()) return;
  clearTimeout(restTimer);
  left = to;
  rested = { bounds: win!.getNormalBounds(), wide: win!.isMaximized() };
  log('info', 'the window was closed for a while: unloaded until it is opened');
  win!.destroy();
}
const overlaps = (a: Electron.Rectangle, b: Electron.Rectangle): boolean => Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x) > 100 && Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y) > 100;

/** The first close: where Kip went, and how to stop it. */
function stillHere(): void {
  const s = store.settings();
  if (s.trayTold || testEnv('KRYPT_STAY_HIDDEN') || !Notification.isSupported()) return;
  store.saveSettings({ trayTold: true });
  new Notification({
    title: 'Kip is still running',
    body: `It waits in the ${process.platform === 'darwin' ? 'menu bar' : 'tray'}, so kip works in any terminal. Right-click its icon to quit. Settings, General changes this.`,
  }).show();
}

function emit(ev: ThreadEvent): void {
  // A run of the usage scan is nobody's thread: nothing of it reaches the window, the island, the dock or the phone.
  if (scan.owns(ev.threadId)) return;
  win?.webContents.send('thread:event', ev);
  live.event(ev);
  island.push();
  float.push();
  center.push();
  dock.push();
  if (ev.type !== 'delta' && ev.type !== 'speed' && ev.type !== 'doing') phonePush();
}

/** The phone page and Telegram look at what waits on the person: not on every streamed word. */
let phoneTimer: ReturnType<typeof setTimeout> | null = null;
function phonePush(): void {
  if (phoneTimer) return;
  phoneTimer = setTimeout(() => {
    phoneTimer = null;
    const asks = scrub(overview.cleaned(activity.redact, () => overview.allAsks((tid) => runner.isRunning(tid), activity.redact)));
    phone.onAsks(asks);
    discordbot.onAsks(asks);
    // The window marks threads that wait on the person (an approval, a question, a plan) in its sidebar.
    const needs = needsOf(asks);
    if (needs.join(',') !== needsSent) {
      needsSent = needs.join(',');
      win?.webContents.send('thread:needs', needs);
    }
  }, 600);
}
let needsSent = '';
const needsOf = (asks: Array<{ tid: string }>): string[] => [...new Set(asks.map((a) => a.tid))].sort();

/** A proposed fact kept or dismissed, from its card or from Settings, Kip: logged like any other answer. */
function decideMemory(factId: string, save: boolean, text: string | undefined, by: string): MemoryFact | null {
  // A note for the Brain answers the same way, from anywhere.
  const note = brain.asked(factId);
  if (note) {
    brain.decide(factId, save, text);
    activity.remembered(note.tid, `${note.title} (Brain, ${note.folder})`, save, by);
    return null;
  }
  const f = memory.list().find((x) => x.id === factId && x.proposed);
  const out = memory.decide(factId, save, text);
  if (f) activity.remembered(f.tid, save ? (out?.text ?? f.text) : f.text, save, by);
  return out;
}

/** Every answer to an approval or a checkpoint goes through here, with who gave it. */
function decideAny(tid: string, itemId: string, d: Decision, by: string): void {
  if (d.kind !== 'memory') compareAnswered(tid);
  if (d.kind === 'checkpoint') {
    const it = store.findItem(tid, itemId);
    if (guard.decideCheckpoint(tid, itemId, d.go) && it?.kind === 'checkpoint') activity.checkpoint(tid, it.text, d.go, by);
    return;
  }
  if (d.kind === 'handover') return void browser.decideHandover(tid, itemId, d.done);
  if (d.kind === 'memory') {
    const it = store.findItem(tid, itemId);
    if (it?.kind === 'memory') decideMemory(it.factId, d.save, d.text, by);
    return;
  }
  activity.decidedBy(tid, itemId, by);
  // A rewritten plan is typed in the window. The phone, Telegram and the island only say yes or no.
  if (d.kind === 'plan' && d.plan !== undefined && by !== 'app') d = { kind: 'plan', approve: d.approve, feedback: d.feedback };
  // Words with a no go in as the person's own next message. The agent protocol has no room for them, and Claude does not
  // take orders from a tool's result, where the engine puts them.
  const no = d.kind === 'approval' && !d.allow && store.findItem(tid, itemId)?.kind === 'approval' ? d.message?.trim() : '';
  if (!no || d.kind !== 'approval') return runner.decide(tid, itemId, d);
  const say = (): Promise<void> => queue.submit(tid, no, [], 'steer').catch((e: Error) => log('warn', `the words with a no were not sent: ${e.message}`));
  const refuse = (): void => runner.decide(tid, itemId, { ...d, message: 'The user said no to this. Their next message says what they want instead.' });
  // To Claude the words go first, so they are there when it reads the no: it asked what to do instead otherwise. An agent
  // is stopped by a new message, with its question still open: there the no goes first.
  if (store.provider(store.thread(tid)?.provider ?? 'claude')?.kind === 'acp') {
    refuse();
    void say();
  } else void say().then(refuse);
}

/** Kip's last words in a thread's newest turn. */
function lastReply(tid: string): string | undefined {
  const items = store.items(tid);
  for (let i = items.length - 1; i >= 0; i--) {
    const it = items[i];
    if (it.kind === 'user') return undefined;
    if (it.kind === 'text' && !it.parentToolId && it.text.trim()) return it.text;
  }
  return undefined;
}

/**
 * The extension's folder: in the project while developing, beside the app once installed. An AppImage runs from a
 * mount that is gone when the app quits (and moves on the next start), so there the extension is copied to a folder that
 * stays, once per version, and Chrome is pointed at that one. The id comes from the manifest's key, so it is the same.
 * The same on a Mac: the shipped folder is inside the .app, which a Mac's folder window does not open.
 */
let stableExtension: string | null = null;
function extensionFolder(): string {
  if (!app.isPackaged) return path.join(app.getAppPath(), 'extension');
  const shipped = path.join(process.resourcesPath, 'extension');
  if (!process.env.APPIMAGE && process.platform !== 'darwin') return shipped;
  if (stableExtension) return stableExtension;
  const dest = path.join(app.getPath('userData'), 'chrome-extension');
  try {
    const version = (f: string): string => {
      try {
        return String(JSON.parse(fs.readFileSync(path.join(f, 'manifest.json'), 'utf8')).version ?? '');
      } catch {
        return '';
      }
    };
    if (version(dest) !== version(shipped) || !version(dest)) {
      fs.rmSync(dest, { recursive: true, force: true });
      fs.cpSync(shipped, dest, { recursive: true });
    }
    stableExtension = dest;
    return dest;
  } catch (e) {
    log('warn', `could not copy the Chrome extension out of the app: ${(e as Error).message}`);
    return shipped;
  }
}
const browserState = (): BrowserState => ({ ...browser.status(), folder: extensionFolder() });

/** Tell the window's page something once it can hear it: a page that still starts would show its own first screen over it. */
let pageUp = false;
let untold: Array<() => void> = [];
function tellPage(channel: string, ...args: unknown[]): void {
  const send = (): void => void win?.webContents.send(channel, ...args);
  if (pageUp) send();
  else untold.push(send);
}

/** Show the app on a thread. */
function openThread(tid: string): void {
  showWindow();
  tellPage('app:select', tid);
}

/** A thread just finished: the island opens for a moment to say so. */
let flash: IslandState['flash'];
function dockState(): DockState {
  const s = store.settings();
  return { ...overview.dock((tid) => runner.isRunning(tid)), autoHide: !!s.dockAutoHide, tucked: !!s.dockTucked, side: s.dockSide === 'left' ? 'left' : 'right' };
}

/** The dock on or off from outside Settings (its own Hide button, the tray). */
function setDock(on: boolean): void {
  const s = store.saveSettings(on ? { dock: on, dockTucked: false } : { dock: on });
  if (on) opened();
  if (on) dock.push();
  if (on) dock.show();
  else dock.hide();
  syncTray();
  win?.webContents.send('settings:changed', s);
}

function islandState(): IslandState {
  return { ...overview.island((tid) => runner.isRunning(tid), flash, voice.ready(), memory.taskList()), desk: desktop.reach() === 'act', autoHide: store.settings().islandAutoHide, tucked: !!store.settings().islandTucked };
}

/** The instruction files a thread's agent loads by itself in its folder. Claude Code threads (any model server): CLAUDE.md and its kin; an ACP agent: AGENTS.md and its own file. */
function instrOf(meta: ThreadMeta): { report: InstrReport; claude: boolean; key: string } | null {
  const cwd = cwdOfThread(meta.id);
  if (!cwd) return null;
  const prov = store.provider(meta.provider ?? 'claude');
  const acp = prov?.kind === 'acp';
  const home = envvars.over({ ...process.env }).CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude');
  const report = instrfiles.scan(cwd, { claudeHome: acp ? null : home, names: [...agentkit.readsOf(meta), ...[agentkit.rulesFor(meta, cwd)?.file ?? []].flat()] });
  return { report, claude: !acp, key: `${meta.projectId}:${acp ? prov!.id : 'claude'}` };
}

const instrSeen = new Map<string, number>();

/** Say once per project that its instruction files are large; again only when they grew by a quarter. Threads the person writes in only. */
function instrTell(tid: string): void {
  const s = store.settings();
  const meta = store.thread(tid);
  if (s.instrCheck === false || !meta || meta.projectId === KIP || meta.side || meta.scan || automations.inRun(tid)) return;
  // The files are read from disk: at most once in ten minutes for a project and agent.
  const seen = `${meta.projectId}:${meta.provider ?? 'claude'}`;
  if (Date.now() - (instrSeen.get(seen) ?? 0) < 600_000) return;
  instrSeen.set(seen, Date.now());
  try {
    const r = instrOf(meta);
    if (!r?.report.warn || r.report.total < (s.instrTold?.[r.key] ?? 0) * 1.25) return;
    store.saveSettings({ instrTold: { ...(s.instrTold ?? {}), [r.key]: r.report.total } });
    bus.notice(tid, 'info', instrfiles.line(r.report, r.claude));
  } catch (e) {
    log('warn', `instruction check: ${(e as Error).message}`);
  }
}

/** The command center: the dock's threads, what waits on the person, and Kip's last answer. Read only while it is up. */
function centerState(): CenterState {
  const d = overview.dock((tid) => runner.isRunning(tid));
  // A shortcut another program holds does nothing here: don't show it.
  return { threads: d.threads, asks: d.asks, kip: islandState().kip, key: center.status().taken ? '' : centerKey(store.settings().centerKey) };
}

/**
 * New threads start on something that can answer. The default is Claude until the person picks, so with nobody signed
 * in to Claude here it becomes the first thing they did set up: an agent, then a model server, then free models.
 */
let settled = '';
function settleDefault(): void {
  const s = store.settings();
  const def = store.provider(s.defaultProvider);
  // Turned off since, whoever is signed in to what: it stayed the default, and new threads went to Claude unsaid. The window says the new one.
  if (!def?.enabled) {
    const lately = store.threads().filter((t) => t.projectId !== KIP && t.sessionId).sort((a, b) => b.updatedAt - a.updatedAt).map((t) => t.provider ?? 'claude');
    const to = insteadOf(store.providers(), s.claudeOut, lately, [def && serviceOf(def), s.defaultLeft]);
    if (!to) return;
    settled = `${to.id}::${startModel(to)}`;
    store.saveSettings({ defaultProvider: to.id, defaultModel: startModel(to) });
    win?.webContents.send('settings:changed', store.settings());
    return;
  }
  // The app's own earlier pick stands, unless the server has said since that this model cannot call tools.
  const mute = !!def && settled === `${s.defaultProvider}::${s.defaultModel}` && !!def.noTools?.includes(s.defaultModel) && firstModel(def) !== s.defaultModel;
  // Nor one whose key was refused since: it answers nothing until the person pastes another.
  const locked = !!def?.keyRefused && settled === `${s.defaultProvider}::${s.defaultModel}`;
  if (!s.claudeOut || (def?.enabled && def.kind !== 'claude' && !mute && !locked)) return;
  const on = store.providers().filter((p) => p.enabled && p.kind !== 'claude' && !p.keyRefused && serviceOf(p) !== s.defaultLeft && (p.kind === 'acp' || (p.models ?? []).some((m) => m !== 'auto')));
  const p = mute && !locked ? def : on.find((x) => x.kind === 'acp') ?? on.find((x) => x.id !== 'free') ?? on[0];
  if (!p) return;
  settled = `${p.id}::${p.kind === 'acp' ? '' : p.id === 'free' ? 'auto' : firstModel(p)}`;
  // Auto's switch stays as it is: startsOnAuto keeps new threads off it where it has nothing to choose between.
  store.saveSettings({ defaultProvider: p.id, defaultModel: p.kind === 'acp' ? '' : p.id === 'free' ? 'auto' : firstModel(p) });
  win?.webContents.send('settings:changed', store.settings());
}

/** Kip's two standing jobs: a morning brief and check-ins through the day, as automations in his project. */
function setUpChief(kind: 'brief' | 'checkin'): Automation {
  const existing = store.automations().find((a) => a.projectId === KIP && a.name === (kind === 'brief' ? 'Morning brief' : 'Check-ins'));
  if (existing) {
    automations.save({ ...existing, enabled: true });
    pushAutomations();
    return existing;
  }
  // Nobody signed in to Claude and no model of their own: the agent they use runs him, as it does in his own chat.
  // What he runs on in his chat, when that is an agent, whoever else is signed in.
  const own = store.provider(store.settings().kipProvider ?? store.settings().defaultProvider);
  const agent = runner.writerAgent();
  const m = (own?.kind === 'acp' && own.enabled ? { provider: own.id, model: store.settings().kipProvider ? (store.settings().kipModel ?? '') : '' } : null) ?? runner.houseModel() ?? (agent ? { provider: agent.id, model: '' } : null);
  if (!m) throw new Error('Kip\'s scheduled runs need an agent, free models, a model server or Claude. Turn one on in Settings.');
  const a: Automation = {
    id: store.id(),
    name: kind === 'brief' ? 'Morning brief' : 'Check-ins',
    enabled: true,
    projectId: KIP,
    prompt: kind === 'brief' ? chief.BRIEF_PROMPT : chief.CHECKIN_PROMPT,
    provider: m.provider,
    model: m.model,
    mode: 'default',
    schedule: kind === 'brief' ? { kind: 'daily', time: '08:30', days: [1, 2, 3, 4, 5] } : { kind: 'interval', minutes: 180 },
    threadPer: kind === 'brief' ? 'run' : 'automation',
    catchUp: kind === 'brief',
    quietSkip: kind === 'checkin',
    ...(kind === 'checkin' ? { fresh: true } : {}),
    createdAt: Date.now(),
    failures: 0,
    runs: [],
  };
  automations.save(a);
  pushAutomations();
  return a;
}

/** Put a new thread on an agent, model and permission mode, and tell the window. */
function setUpThread(t: ThreadMeta, provider: string, model: string, mode: PermissionMode, title?: string): ThreadMeta {
  const prov = store.provider(provider);
  const meta = store.updateThread(t.id, { provider, model: prov?.kind === 'acp' ? agentmodels.pick(provider, model) : model, mode, ...(title ? { title } : {}) })!;
  emit({ type: 'meta', threadId: meta.id, meta: { ...meta } });
  return meta;
}

interface NewThread {
  provider: string;
  model: string;
  mode: PermissionMode;
  worktree: boolean;
  picked?: boolean;
  named?: boolean;
  share?: ThreadMeta['worktree'];
}
/**
 * A thread Kip, a teammate's lead or the command line starts: in a project, maybe in a worktree, on an agent.
 * `picked`: the caller named the model, so Auto model leaves the thread on it, like a person's own pick. `named`: it named a
 * free, local or key-based service (kip.pickAgent), which Auto would leave for another one. `share`: it works in this
 * worktree, its lead's, instead of the project's own folder.
 */
async function startThread(pid: string, o: NewThread): Promise<ThreadMeta> {
  let t: ThreadMeta;
  if (o.worktree) {
    const r = await worktreeThread(pid);
    if (!r.meta) throw new Error(r.error ?? 'Could not make a worktree.');
    t = r.meta;
  } else t = store.createThread(pid);
  // Its port too: the folder's dev server and environment are one.
  if (!o.worktree && o.share) t = store.updateThread(t.id, { worktree: { ...o.share }, port: store.threads().find((x) => x.id !== t.id && x.worktree?.path === o.share!.path)?.port }) ?? t;
  // An agent that has not listed the model named starts on its own pick: nothing was chosen, so Auto stays.
  // Off even where Auto is not on for new threads: a teammate is sorted as background work unless its thread says no.
  if ((o.picked || o.named) && (store.provider(o.provider)?.kind !== 'acp' || agentmodels.pick(o.provider, o.model))) t = store.updateThread(t.id, { auto: false, route: undefined }) ?? t;
  return setUpThread(t, o.provider, o.model, o.mode);
}

// ── Threads nobody typed into ─────────────────────────────────────────────
// One that Kip, a teammate or the CLI started, or a turn PR Watch woke, works
// under the same limits as an automation run (Settings, Rules): it pauses
// with a "Keep going?" card. The person writing in it themselves lifts them.
const unattended = new Set<string>();
/** The same threads, whether or not the limits are on: the sandbox's "unattended" setting asks this. */
const unwatched = new Set<string>();
function watchUnattended(tid: string, budget: boolean): void {
  unwatched.add(tid);
  // Kept on the thread, so the limits come back after a restart.
  if (!store.thread(tid)?.unattended) store.updateThread(tid, { unattended: true });
  // The sandbox for unwatched work: a warm session opened while the person was there reopens with it.
  runner.sandboxNow(tid);
  const s = store.settings();
  if (s.unattendedLimits === false || automations.inRun(tid)) return;
  unattended.add(tid);
  guard.watch(tid, s.runLimits);
  if (budget && s.runLimits.usd > 0) runner.setBudget(tid, s.runLimits.usd);
}
function handsOn(tid: string): void {
  unwatched.delete(tid);
  if (store.thread(tid)?.unattended) store.updateThread(tid, { unattended: undefined });
  if (!unattended.delete(tid)) return;
  guard.unwatch(tid);
  runner.setBudget(tid, undefined);
}
/** What leaves this computer for the phone page or Telegram: every piece of text with keys and tokens hidden. Ids stay as they are. */
function scrub<T>(v: T): T {
  if (typeof v === 'string') return activity.redact(v) as T;
  if (Array.isArray(v)) return v.map((x) => scrub(x)) as T;
  if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, k === 'tid' || k === 'itemId' || k === 'id' ? x : scrub(x)])) as T;
  return v;
}

/** The threads the phone page can list (this week's, or at work): only these can be read, messaged or stopped from it. */
function phoneSees(tid: string): boolean {
  const t = store.thread(tid);
  if (!t || t.side) return false;
  if (t.projectId === KIP) return true;
  // The same span as the page's list, but a thread that was just stopped (no result yet, so "idle") is still the one the person has open.
  return !t.settledAt && (runner.isRunning(tid) || t.updatedAt > Date.now() - 7 * 86_400_000);
}

/** The phone page is the person: a thread in any mode takes their messages. Kip has a box of his own there. */
const phoneLock = (t: ThreadMeta): string | null => (t.projectId === KIP ? 'Write to Kip in the box on the first page.' : null);

/** A linked computer's message may come from an agent there: a thread freer than the person's default is left alone. */
function linkLock(t: ThreadMeta): string | null {
  if (t.projectId === KIP) return 'Kip answers at his own computer.';
  const cap = kip.capMode('bypassPermissions');
  if (kip.RANK.indexOf(t.mode) > kip.RANK.indexOf(cap)) return `This thread runs in a freer mode (${MODES.find((m) => m.id === t.mode)?.label ?? t.mode}) than your default: message it from the computer.`;
  if (acp.freerThan(t, cap)) return `This thread's agent runs in a freer mode (${t.agent?.modes.find((m) => m.id === t.agent?.mode)?.name ?? t.agent?.mode}) than your default: message it from the computer.`;
  return null;
}

const usd = (n: number): string => `$${n.toFixed(2)}`;
/**
 * The person's spending ceiling. Past it nothing starts by itself (automations, Kip, teammates, the kip command, a goal's next try, PR Watch,
 * a wait for a limit to reset) until the day or the month turns. Their own messages always go. The words hold no running figure, so a notice said once stays said once.
 */
function overCap(): { why: string; until: number } | null {
  const c = store.settings().spendCap;
  if (!c || (!(c.day > 0) && !(c.month > 0))) return null;
  const s = usage.spent(c.claude !== false);
  const d = new Date();
  if (c.day > 0 && s.day >= c.day)
    return { why: `Your daily spending ceiling (${usd(c.day)}) is reached. Work that starts by itself waits until tomorrow; your own messages still go.`, until: new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1).getTime() };
  if (c.month > 0 && s.month >= c.month)
    return { why: `Your monthly spending ceiling (${usd(c.month)}) is reached. Work that starts by itself waits until next month; your own messages still go.`, until: new Date(d.getFullYear(), d.getMonth() + 1, 1).getTime() };
  return null;
}
const capWhy = (): string | null => overCap()?.why ?? null;

// ── Turns the last close cut off (the execution journal) ─────────────────
/** Threads the app's own machinery picks up after a restart by itself (or marks failed): not offered here. */
const ownRestart = (t: JMeta): boolean =>
  t.projectId === KIP || !!t.side || !!t.crew || !!t.reping || !!t.compare || !!t.reviewOf || store.automations().some((a) => a.runs.some((r) => r.threadId === t.id));
function cutOff(): CutOff[] {
  const out: CutOff[] = [];
  for (const j of journal.interrupted()) {
    const t = store.thread(j.tid);
    if (!t || ownRestart(t) || runner.isRunning(t.id)) continue;
    out.push({ tid: t.id, title: t.title, project: store.project(t.projectId)?.name, at: j.started, model: j.model });
  }
  return out;
}
function pushCutOff(): void {
  win?.webContents.send('journal:cutOff', cutOff());
}
const CARRY_ON = 'The app closed while you were working on this (it quit, crashed or the computer restarted), so your last turn was cut off. Check what was already done, then carry on with the task from where it stopped.';
/** Carry a cut-off thread on: the person's press, or the setting at start. Past the ceiling it waits in the queue. */
async function carryOn(tid: string, byPerson: boolean): Promise<void> {
  const ids = journal.interruptedOf(tid);
  if (!ids.length) return;
  journal.seen(ids);
  if (byPerson) crew.cleared(tid);
  const why = capWhy();
  if (why && !byPerson) {
    // Held: the queue keeps it, paused, and Resume sends it.
    await queue.submit(tid, CARRY_ON, [], 'queue', true, true);
  } else {
    await runner.send(tid, CARRY_ON, [], { machine: true });
  }
  pushCutOff();
}
/** Set where the window's handlers are registered, for the usage scan. */
let saveFromApp: ((patch: Partial<Settings>) => void) | null = null;
let removeFromApp: ((tid: string) => Promise<string | undefined>) | null = null;
/** The sidebar's ceiling rows turn over with the day, also when no turn ends then. */
let capTimer: ReturnType<typeof setTimeout> | null = null;
function armCapTimer(): void {
  if (capTimer) clearTimeout(capTimer);
  const d = new Date();
  capTimer = setTimeout(() => {
    if (store.settings().spendCap) pushLimits();
    armCapTimer();
  }, new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1).getTime() - d.getTime() + 2000);
  capTimer.unref?.();
}
/** The ceiling as sidebar rows, once half of it is used. */
function capRows(now: number): LimitInfo[] {
  const c = store.settings().spendCap;
  if (!c || (!(c.day > 0) && !(c.month > 0))) return [];
  const s = usage.spent(c.claude !== false);
  const d = new Date(now);
  const row = (type: string, name: string, used: number, cap: number, resetsAt: number): LimitInfo[] =>
    cap > 0 && used >= cap / 2 ? [{ status: used >= cap ? 'rejected' : used >= cap * 0.8 ? 'allowed_warning' : 'allowed', type, name, why: `${usd(used)} of ${usd(cap)}`, utilization: Math.min(1, used / cap), resetsAt, at: now }] : [];
  return [
    ...row('cap:day', 'Daily ceiling', s.day, c.day, new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1).getTime()),
    ...row('cap:month', 'Monthly ceiling', s.month, c.month, new Date(d.getFullYear(), d.getMonth() + 1, 1).getTime()),
  ];
}

/** The AIs that could start work now, by name, the free one last. */
function readyNow(): string[] {
  return store
    .providers()
    .filter((p) => {
      if (!p.enabled || (p.kind === 'claude' && store.settings().claudeOut) || breaker.accountHeld(p.id)) return false;
      const who = kip.pickAgent(p.id);
      return typeof who !== 'string' && !breaker.outOf(who.provider, who.model);
    })
    .sort((a, b) => Number(a.id === 'free') - Number(b.id === 'free') || a.name.localeCompare(b.name))
    .map((p) => p.name);
}
/** Work nobody watches is not started on a model that is out, with no backup: it would only fail. Nor past the spending ceiling. `agents`: another agent counts as a backup. */
function refuseIfOut(o: { provider: string; model: string }, agents = true): void {
  const cap = capWhy();
  if (cap) throw new Error(cap);
  const b = breaker.blocked(o.provider, o.model, { agents });
  if (!b) return;
  const ready = readyNow();
  throw new Error(`${runner.modelLabel(`${o.provider}::${o.model}`)} is out (${outWords(b)}) until about ${whenAt(b.until)}. ${ready.length ? `Ready now: ${ready.join(', ')}. Use one of them, or try again then.` : 'No other AI that is on is ready. Try again then.'}`);
}
/** A thread started for the person, not by them. `byHand`: they picked the AI themselves (Reassign in the team bar). */
async function startUnattended(pid: string, o: NewThread, lead?: string, byHand = false): Promise<ThreadMeta> {
  // A run's threads never move to another agent (runner.ts, nextBackup).
  refuseIfOut(o, !lead || !automations.inRun(lead));
  // Kip or a lead asking for the other account while one is out: that switch is the person's (shared/accounts.ts).
  const no = byHand || (lead && store.thread(lead)?.provider === o.provider) ? null : breaker.handOnly(o.provider);
  if (no) throw new Error(`Not started: ${no}`);
  const t = await startThread(pid, o);
  // A teammate of an automation run gets that run's limits instead (automations.adopt).
  if (!lead || !automations.inRun(lead)) watchUnattended(t.id, true);
  return t;
}

/** A teammate that is freer than its lead is now: down to the lead's mode, or for another agent to its own mode nearest below it, as when its session begins. */
async function lowerMode(tid: string, mode: PermissionMode): Promise<void> {
  const t = store.thread(tid);
  if (!t) return;
  const cap = kip.RANK.indexOf(mode);
  // Only ever stricter: an agent can be in a freer mode of its own on a thread whose cap is stricter already.
  const over = kip.RANK.indexOf(t.mode) > cap;
  if (store.provider(t.provider ?? 'claude')?.kind !== 'acp') return over ? runner.setMode(tid, mode) : undefined;
  // The cap for its next session, and for what it asks.
  const m = over ? store.updateThread(tid, { mode }) : undefined;
  if (m) emit({ type: 'meta', threadId: tid, meta: { ...m } });
  const own = [...(t.agent?.modes ?? [])].sort((a, b) => modeRank(b) - modeRank(a));
  const cur = own.find((x) => x.id === savedMode(t.agent));
  const to = own.find((x) => modeRank(x) <= cap) ?? own[own.length - 1];
  // Not runner.setMode: it says a refusal in the thread, and the task would start in the freer mode all the same.
  if (to && (!cur || modeRank(cur) > cap) && to.id !== cur?.id) await acp.setMode(tid, to.id);
}

/** Kip's current conversation, or a new one. */
function kipThread(fresh = false): ThreadMeta {
  const cur = store.threads().find((t) => t.projectId === KIP);
  if (cur && !fresh) return cur;
  const t = store.createThread(KIP);
  emit({ type: 'meta', threadId: t.id, meta: { ...t } });
  return t;
}

/** The newest plan usage reading per window (five hour, weekly...). */
const limits = new Map<string, LimitInfo>();
const ms = (t: number): number => (t < 1e12 ? t * 1000 : t);
const limitsFile = (): string => path.join(app.getPath('userData'), 'data', 'limits.json');
/** The plan windows that haven't reset yet, then every service that is out, for the sidebar. */
function limitList(): LimitInfo[] {
  const now = Date.now();
  // A window that has reset says nothing about the new one.
  let reset = false;
  for (const [k, l] of limits)
    if (l.resetsAt && ms(l.resetsAt) <= now) {
      limits.delete(k);
      if (PLAN_ROW.test(k)) reset = true;
    }
  // A plan window that just reset has a new reading to fetch, not nothing to show.
  if (reset) setTimeout(() => void refreshPlan(true), 0);
  const out: LimitInfo[] = breaker.list().map((b) => ({
    status: 'rejected' as const,
    type: `out:${b.key}`,
    name: runner.modelLabel(b.key.includes('::') ? b.key : `${b.key}::`).trim() || b.key,
    why: outWords(b),
    resetsAt: b.until,
    ...(b.guess ? { guess: true as const } : {}),
    ...(b.held ? { held: true as const } : {}),
    ...(b.why === 'rate' || b.why === 'overloaded' ? { brief: true as const } : {}),
    at: now,
  }));
  // Free services that are resting for a while (a day's allowance used up). The free router carries on with the next one.
  const resting: LimitInfo[] = free.restingRows(now).map((f) => ({
    status: f.resting >= f.total ? ('rejected' as const) : ('allowed_warning' as const),
    type: `free:${f.source}`,
    name: `${f.name} (free)`,
    why: `${f.resting >= f.total ? 'Every model here is resting' : `${f.resting} of ${f.total} models here are resting`}${f.note ? `. ${f.note}` : ''}`,
    resetsAt: f.until,
    at: now,
  }));
  // The plan's windows in one order, however they were written: the short one, the week, then each model's own.
  const rank = (l: LimitInfo): number => ['five_hour', 'seven_day', 'seven_day_opus', 'seven_day_sonnet'].indexOf(l.type ?? '') + 1 || 9;
  const plan = [...limits.values()].sort((a, b) => rank(a) - rank(b) || (a.type ?? '').localeCompare(b.type ?? ''));
  // What went through Kip, for every AI that is on: many publish no limit at all, and this is known of each.
  const used: LimitInfo[] = [];
  const read = agentlimits.rows(now);
  const own = new Set(read.flatMap((r) => /^agent:([^:]+):own$/.exec(r.type ?? '')?.[1] ?? []));
  for (const [pid, n] of usage.byProvider(now)) {
    const p = store.provider(pid);
    // Its program's own count holds these too.
    if (own.has(pid)) continue;
    if (p?.enabled && n.month > 0) used.push({ status: 'allowed', type: `used:${pid}`, name: p.name, used: n, at: now });
  }
  // An agent, or the free services, turned on but not used here yet: shown at nothing, not left out.
  const services = free.standing(now);
  for (const p of store.providers())
    if (p.enabled && (p.kind === 'acp' || (p.id === 'free' && services.length)) && !own.has(p.id) && !used.some((r) => r.type === `used:${p.id}`)) used.push({ status: 'allowed', type: `used:${p.id}`, name: p.name, used: { month: 0, week: 0, hours: 0 }, at: now });
  // None of them says how much is left: how each stands is what there is to show.
  const standing: LimitInfo[] = store.provider('free')?.enabled ? services.map((s) => ({ status: 'allowed', type: `agent:free:${s.source}`, name: s.name, value: s.resting ? (s.resting >= s.total ? 'Resting' : `${s.total - s.resting} of ${s.total} ready`) : 'Ready', resetsAt: s.until, at: now })) : [];
  return [...plan, ...read, ...standing, ...used, ...out, ...resting, ...capRows(now)];
}
let limitsTimer: ReturnType<typeof setTimeout> | null = null;
/** To the window now, and to disk in a moment: a restart keeps the last reading and what is out. */
function pushLimits(save = true): void {
  win?.webContents.send('app:limits', limitList());
  if (!save || limitsTimer) return;
  limitsTimer = setTimeout(() => {
    limitsTimer = null;
    try {
      fs.writeFileSync(limitsFile(), JSON.stringify({ limits: [...limits.values()], out: breaker.list() }));
    } catch (e) {
      log('warn', `limits: ${(e as Error).message}`);
    }
  }, 2000);
}
function loadLimits(): void {
  try {
    const j = JSON.parse(fs.readFileSync(limitsFile(), 'utf8')) as { limits?: LimitInfo[]; out?: Parameters<typeof breaker.restore>[0] };
    const now = Date.now();
    for (const l of j.limits ?? []) if (l && typeof l.at === 'number' && (!l.resetsAt || ms(l.resetsAt) > now) && now - l.at < 8 * 86_400_000) limits.set(l.type ?? 'default', l);
    breaker.restore(j.out ?? []);
  } catch {
    /* no file yet, or one that won't read: start with no reading */
  }
}
function onLimits(info: LimitInfo): void {
  // A turn's event often names a window without saying how much of it is used: the last reading of that same window stays.
  const was = limits.get(info.type ?? 'default');
  const same = !!was && (!info.resetsAt || !was.resetsAt || Math.abs(ms(info.resetsAt) - ms(was.resetsAt)) < 60_000);
  limits.set(info.type ?? 'default', info.utilization == null && same && was ? { ...was, ...info, name: info.name ?? was.name, utilization: was.utilization } : info);
  pushLimits();
  void refreshPlan();
}

/** Plan windows Claude Code's /usage reports (the rest of `limits` are rows a turn's rate-limit event wrote). */
const PLAN_ROW = /^(five_hour|seven_day|seven_day_opus|seven_day_sonnet|seven_day_model:.*)$/;
let planReadAt = 0;
let planReading: Promise<void> | null = null;
/** When the last read came back with no plan reading (an API key, another server, not signed in): the app's own timers leave it alone for an hour. */
let planNoneAt = 0;
/**
 * Read the plan's windows again. A turn's event names a window but not which models it covers; this reading does (a
 * weekly window for all models and one per model, such as Fable), so it replaces what the events wrote.
 *
 * When: after a Claude turn and after a rate-limit event (at most every 90 seconds), once at start, when a window
 * resets, when the person presses the readout, and by itself (`own`) when the window comes to the front or every ten
 * minutes while it is showing, at most every three minutes. The plan is used from other places too (Claude Code in a
 * terminal, claude.ai), so a reading taken only after this app's turns goes stale: on 2026-12-19 the readout said 42%
 * and 54% from 3.4 hours earlier while the plan said 46% and 62%. A read sends no prompt and spends nothing.
 */
function refreshPlan(force = false, own = false): Promise<void> {
  if (planReading) return planReading;
  const now = Date.now();
  if (!force && now - planReadAt < (own ? 180_000 : 90_000)) return Promise.resolve();
  if (own && now - planNoneAt < 3600_000) return Promise.resolve();
  if (store.provider('claude')?.enabled === false || store.settings().claudeOut) return Promise.resolve();
  planReadAt = now;
  planReading = runner
    .planUsage()
    .then((rows) => {
      if (!rows) {
        planNoneAt = Date.now();
        return;
      }
      planNoneAt = 0;
      const at = Date.now();
      // A window the plan no longer reports does not apply (a different plan, a new week): drop it.
      for (const k of [...limits.keys()]) if (PLAN_ROW.test(k) && !rows.some((r) => r.type === k)) limits.delete(k);
      for (const r of rows) {
        // A reset already past by this clock (a clock ahead, or the old window still reported): not stored, since limitList would drop it and force another read at once.
        if (r.resetsAt && ms(r.resetsAt) <= at) {
          limits.delete(r.type);
          continue;
        }
        const status = r.utilization >= 100 ? 'rejected' : r.utilization >= 75 ? 'allowed_warning' : 'allowed';
        limits.set(r.type, { status, type: r.type, name: r.name, utilization: Math.min(r.utilization, 100) / 100, resetsAt: r.resetsAt, at });
      }
      pushLimits();
    })
    .catch(() => undefined)
    .finally(() => {
      planReading = null;
    });
  return planReading;
}
/** Other agents' and services' own readings (agentlimits.ts): files and answers that cost nothing to read again. */
function refreshAgents(pressed = false): Promise<void> {
  return agentlimits
    .refresh(pressed)
    .then((changed) => {
      if (changed) pushLimits(false);
    })
    .catch(() => undefined);
}

/** While the window is showing: the readout's ages and rests move on every minute, and the plan is read every ten. */
function watchLimits(): void {
  setInterval(() => {
    if (!win || win.isDestroyed() || !win.isVisible() || win.isMinimized()) return;
    pushLimits(false);
    void refreshAgents();
    if (Date.now() - planReadAt >= 600_000) void refreshPlan(false, true);
  }, 60_000).unref();
}

/**
 * The sidebar's side of a turn that ended or waits on the person. Main hears every one, window open or
 * not, so it marks the thread unread here; the window, which knows what is on screen, clears the mark
 * when the thread is opened (thread:organise). A snoozed thread comes back at once when it needs the
 * person or failed, and a compare thread's strip learns how the turn went.
 */
function markAttention(tid: string, why: 'done' | 'needs' | 'failed', waits: boolean): void {
  const t = store.thread(tid);
  if (!t || t.side) return;
  const patch: Partial<ThreadMeta> = {};
  if (!t.unread) patch.unread = true;
  if (t.snoozeUntil && why !== 'done' && !waits) patch.snoozeUntil = undefined;
  // One that waits for a limit is still at work: it neither failed nor needs the person.
  const state = waits ? undefined : why;
  if (t.compare && t.compare.state !== state) patch.compare = { ...t.compare, state };
  if (!Object.keys(patch).length) return;
  const m = store.updateThread(tid, patch);
  if (m) emit({ type: 'meta', threadId: tid, meta: { ...m } });
}

/** An ask in a compare thread was answered: its strip stops saying it needs the person. */
function compareAnswered(tid: string): void {
  const t = store.thread(tid);
  if (t?.compare?.state !== 'needs') return;
  const m = store.updateThread(tid, { compare: { ...t.compare, state: undefined } });
  if (m) emit({ type: 'meta', threadId: tid, meta: { ...m } });
}

/** How many models one prompt can go to at once. */
const COMPARE_MAX = 4;

/**
 * The same prompt to several models: one thread per pick in the sending thread's project, each in its
 * own worktree when the project is a git repository (in a plain folder they share it). Each is on that
 * model with Auto off, in the sending thread's permission mode, in a folder named after the prompt.
 */
async function compareThreads(tid: string, text: string, picks: string[], atts: OutgoingAttachment[]): Promise<CompareResult> {
  const fail = (message: string): CompareResult => ({ metas: [], errors: [message] });
  const from = store.thread(tid);
  if (!from || from.side || from.projectId === KIP) return fail('Compare starts from a thread in a project.');
  const proj = store.project(from.projectId);
  if (!proj) return fail('Project not found.');
  const body = String(text ?? '').trim();
  if (!body && !atts.length) return fail('Write the prompt first.');
  const want = [...new Set((Array.isArray(picks) ? picks : []).map(String))];
  if (want.length < 2 || want.length > COMPARE_MAX) return fail(`Pick 2 to ${COMPARE_MAX} models.`);
  // Every pick is checked before anything is made.
  const chosen: Array<{ provider: string; model: string; label: string }> = [];
  for (const k of want) {
    const i = k.indexOf('::');
    const pid = i < 0 ? 'claude' : k.slice(0, i);
    const model = i < 0 ? k : k.slice(i + 2);
    const prov = store.provider(pid);
    if (!prov || !prov.enabled) return fail(`${prov?.name ?? pid} is turned off or gone. Pick another.`);
    if (prov.kind !== 'acp' && !model) return fail(`Pick a model for ${prov.name}.`);
    chosen.push({ provider: prov.id, model, label: prov.kind === 'acp' ? agentLabel(prov.name, model, agentmodels.known(prov.id)) : prov.kind === 'claude' ? claudeLabel(model) : model });
  }
  // No commit yet: git has nothing to make a worktree from, so they share the folder, as the dialog says.
  const st = await git.status(proj.path);
  const isRepo = st.isRepo && !st.unborn;
  const set = store.id();
  const folder = bus.titleFrom(body || atts[0]?.name || 'Compare');
  const metas: ThreadMeta[] = [];
  const errors: string[] = [];
  // krypt.json's setup question is asked once, with the first worktree.
  let ask = true;
  for (const c of chosen) {
    let t: ThreadMeta;
    if (isRepo) {
      const r = await worktreeThread(proj.id, ask);
      ask = false;
      if (!r.meta) {
        errors.push(`${c.label}: ${r.error ?? 'Could not make a worktree.'}`);
        continue;
      }
      t = r.meta;
    } else t = store.createThread(proj.id);
    setUpThread(t, c.provider, c.model, from.mode, `${c.label}: ${folder}`.slice(0, 120));
    // Auto off: these models are the person's picks, so routing leaves each thread where it is.
    const m = store.updateThread(t.id, { auto: false, route: undefined, effort: from.effort, folder, compare: { id: set, n: metas.length + 1 } });
    if (!m) continue;
    emit({ type: 'meta', threadId: m.id, meta: { ...m } });
    metas.push({ ...m });
  }
  // One question for the whole set, before any starts.
  await askBefore(metas);
  prompts.sent();
  // All in place before any starts, so each thread's strip shows the whole set from its first moment.
  for (const m of metas) void queue.submit(m.id, body, atts, 'queue').catch((e: Error) => log('warn', `compare ${m.id}: ${e.message}`));
  return { metas, errors };
}

/** The turn's own line says what the app saved on it: Auto, a cheaper service, Trim. The usage rows land a moment after the result. */
function savedLine(tid: string, tries = 3): void {
  const rid = store.items(tid).filter((i) => i.kind === 'result').pop()?.id;
  if (!rid) return;
  const look = (left: number): void =>
    void setTimeout(() => {
      if (!store.thread(tid)) return;
      const r = usage.receipt(tid, rid);
      if (!r) return void (left > 0 && look(left - 1));
      // Auto can cost more than the model it is measured against on a turn: that counts against the rest.
      const usd = r.saved.routing + r.saved.models + r.saved.trim;
      if (r.cost === null || r.noPrice || usd < 0.0005) return;
      const by = [r.saved.routing > 0 && 'Auto', r.saved.models > 0 && 'a cheaper model', r.saved.trim > 0 && 'Trim'].filter((x): x is string => !!x);
      bus.amend(tid, rid, { saved: { usd, pct: Math.round((usd / (r.cost + usd)) * 100), by } });
    }, 500).unref?.();
  look(tries);
}

/** Computer jobs asked for from Kip's window (desktop:task), until their first turn ends. */
const deskTasks = new Set<string>();

/** Threads whose running turn the person stopped, until the next turn begins. */
const stops = new Set<string>();
/** The person stops a thread, wherever they press it: its goal, its reping run and its team's answers wait for them. */
function personStops(tid: string, goalNote: string, seatNote: string): void {
  if (runner.isRunning(tid)) stops.add(tid);
  goal.pause(tid, goalNote);
  reping.onStop(tid, seatNote);
  crew.halted(tid);
  // It waited for their Carry on, and that is off now. The runner says nothing of a second end (cancelWait), but a lead
  // was told that the answer still comes, and a review was told nothing.
  if (!store.thread(tid)?.wait?.moved || runner.isRunning(tid)) return;
  movedOn.delete(tid);
  runner.cancelWait(tid, true);
  crew.onTurn(tid, 'failed', 'the person stopped it');
  reviewOver(tid);
}
/**
 * Threads whose wait became the person's question, since they picked another model for it. Its goal and its Kip job heard
 * that it stopped; once it goes on after all, by Carry on or the next message, they go on with it (takenUp). A lead
 * keeps its teammate's task meanwhile (crew.ts).
 */
const movedOn = new Map<string, { goal: boolean; job: boolean }>();
function reviewOver(tid: string): void {
  review.onTurn(tid, 'failed');
  review.proofTurn(tid, 'failed');
}
function takenUp(tid: string): void {
  const was = movedOn.get(tid);
  if (!was) return;
  movedOn.delete(tid);
  if (was.goal) goal.takeUp(tid);
  if (was.job) kipwork.reopen(tid);
}
/** The person's press on what waits in a queue: a thread they had stopped is woken by its team's answers again. */
function resumeQueue(tid: string): void {
  crew.cleared(tid);
  queue.resume(tid);
}
function steerNow(tid: string, id: string): Promise<void> {
  crew.cleared(tid);
  return queue.steerNow(tid, id);
}
/** Why a thread's turn ended early, for whoever waits on it (a lead, a Kip job). Undefined: the thread's own error says it (kipwork.whyEnded). */
const whyEnded = (tid: string, stopped = false): string | undefined => (stops.has(tid) ? 'the person stopped it' : stopped ? 'it was stopped' : store.thread(tid)?.wait?.why);

/** A desktop notification when a thread finishes or waits on the person while the window is in the background. */
const lastNote = new Map<string, number>();
function onAttention(tid: string, why: 'done' | 'needs' | 'failed', stopped = false): void {
  // The usage scan answers its own runs: no notification, no goal, no review, no hooks.
  if (scan.owns(tid)) {
    scan.onThread(tid, why);
    if (why !== 'needs' && store.settings().spendCap) pushLimits();
    return;
  }
  // Out of quota, and it carries on by itself at the reset: whoever waits on this thread goes on waiting.
  const wait = store.thread(tid)?.wait;
  const end = endOf(why === 'done', wait, stopped);
  markAttention(tid, why, why !== 'needs' && end === 'waiting');
  // A Claude turn moved the plan's windows.
  if (why !== 'needs' && (store.thread(tid)?.provider ?? 'claude') === 'claude') void refreshPlan();
  else if (why !== 'needs') setTimeout(() => void refreshAgents(), 1500);
  // Teams announce once, when the whole team is done (crew.announce); an ask always comes at once.
  let team: ReturnType<typeof crew.announce> = { as: 'own' };
  const fromAutomation = automations.ownsThread(tid);
  // An empty answer in a run is asked once more (below) inside the run, with its limits and holds: the run hears of
  // the turn only when that is not done.
  const inRun = automations.inRun(tid);
  const again = why === 'done' && inRun && guard.willRetry(tid);
  if (!again) automations.onThread(tid, why);
  if (why === 'done') runner.turnOk(tid);
  if (why !== 'needs') {
    const reason = end === 'done' ? undefined : whyEnded(tid, stopped);
    // A turn was paid for: the ceiling's rows in the sidebar move.
    if (store.settings().spendCap) pushLimits();
    void goal.onTurn(tid, end);
    void hooks.onTurn(tid, why === 'done');
    // Before a Kip job hears of the turn: what is queued here keeps its task open.
    if (why === 'done') clash.flush(tid);
    void verify.onTurn(tid, why === 'done');
    routes.onTurn(tid, why === 'done');
    learn.onTurn(tid);
    if (why === 'done') savedLine(tid);
    review.onTurn(tid, end);
    review.proofTurn(tid, end);
    crew.onTurn(tid, end, reason);
    kipwork.onTurn(tid, end, reason);
    const t = store.thread(tid);
    // A lead that waits for a limit has not ended its team's round: that is announced when it has.
    if (end !== 'waiting' || t?.crew) team = crew.announce(tid, why === 'done');
    // A reping's seats end quietly while the run goes on; the turn that ends it, pauses it or asks the person is announced.
    void reping.onTurn(tid, end);
    if (reping.quiet(tid)) team = { as: 'quiet' };
    // Said once: not again each time a wait ends at the same limit, or an automation's next run meets it.
    if ((end === 'waiting' && wait!.n > 1) || (why === 'failed' && fromAutomation && automations.outAgain(tid))) team = { as: 'quiet' };
    // The result arrives a moment before the session counts as idle.
    // A run that was told is over by now, and a retry would run outside it.
    if (why === 'done' && (again || !inRun))
      setTimeout(() => {
        // Its run was stopped or deleted in this moment: asking again would go on outside it.
        if (again && !automations.inRun(tid)) return;
        if (!guard.afterTurn(tid) && again && !runner.isRunning(tid)) automations.onThread(tid, 'done');
      }, 50);
    if (t) {
      const title = activity.redact(t.title);
      const reply = activity.redact(lastReply(tid) ?? '') || undefined;
      // Asked for from Kip's window: that is where the person looks for the answer.
      if (end === 'waiting') {
        if (deskTasks.has(tid) && wait!.n === 1) bus.item(kipThread().id, { kind: 'text', id: `q:${store.id()}`, text: `That one ran out (${wait!.why}). It carries on by itself at about ${whenAt(wait!.until)}, in the thread "${title}".` });
      } else if (deskTasks.delete(tid)) bus.item(kipThread().id, { kind: 'text', id: `q:${store.id()}`, text: why === 'done' ? (reply ?? 'Done.') : `That one stopped before it was done. It is in the thread "${title}".` });
      if (team.as !== 'quiet' && end === 'waiting') {
        const line = `Waits until about ${whenAt(wait!.until)}, then carries on by itself: ${title}`;
        if (store.settings().telegramDone) void phone.tell(line).catch(() => undefined);
        if (store.settings().discordDone) void discordbot.tell(line).catch(() => undefined);
      } else if (team.as !== 'quiet') {
        const head = team.as === 'team' ? `Team (${team.teammates} teammate${team.teammates === 1 ? '' : 's'}): ${title}` : title;
        phone.onTurn(tid, why === 'done', head, reply, t.projectId === KIP, fromAutomation);
        discordbot.onTurn(tid, why === 'done', head, reply, t.projectId === KIP, fromAutomation);
      }
    }
    if (t) {
      if (end !== 'waiting') flash = { tid, title: t.title, ok: why === 'done', stopped, kip: t.projectId === KIP, at: Date.now() };
      island.push();
      float.push();
      center.push();
      dock.push();
      // And once more when the moment is over, so it closes.
      setTimeout(() => island.push(), 8200);
    }
  }
  if (team.as === 'quiet' || (win && win.isFocused() && win.isVisible()) || !store.settings().notifications || !Notification.isSupported()) return;
  const t = store.thread(tid);
  if (!t) return;
  // One per thread every few seconds: an agent can ask several things at once.
  const now = Date.now();
  if (now - (lastNote.get(tid) ?? 0) < 4000) return;
  lastNote.set(tid, now);
  const kips = t.projectId === KIP;
  const n = new Notification({
    title: why === 'needs' ? 'Kip needs you' : end === 'waiting' ? 'Kip waits for a limit' : team.as === 'team' ? (stopped ? 'Your team stopped' : why === 'failed' ? 'Your team stopped with an error' : 'Your team finished') : stopped ? 'Kip stopped' : why === 'failed' ? 'Kip stopped with an error' : kips ? 'Kip answered' : 'Kip finished',
    // Streamer mode: a toast is drawn over whatever is being shown, so it names no thread. Kip's own conversation is
    // named by its first message, which says nothing about this answer.
    body: end === 'waiting' && why !== 'needs' ? `${store.settings().screenShare ? '' : `${t.title} · `}until about ${whenAt(wait!.until)}` : store.settings().screenShare || kips ? '' : team.as === 'team' ? `${t.title} · ${team.teammates} teammate${team.teammates === 1 ? '' : 's'}` : t.title,
    silent: why === 'done',
  });
  n.on('click', () => openThread(tid));
  n.show();
}

/** Streamer mode, told to every window when anything about it changed. */
let sharedAs = '';
function tellSharing(): void {
  const s = sharing.now();
  const is = JSON.stringify(s);
  if (is === sharedAs) return;
  sharedAs = is;
  for (const w of [win, island.window(), dock.window(), float.window(), center.window()]) if (w && !w.isDestroyed()) w.webContents.send('sharing:changed', s);
}

function notify(title: string, body: string, tid?: string): void {
  if (!Notification.isSupported()) return;
  const n = new Notification(store.settings().screenShare ? { title: 'Kip', body: 'Something needs a look.' } : { title, body });
  n.on('click', () => (tid ? openThread(tid) : showWindow()));
  n.show();
}

const pushAutomations = (): void => {
  win?.webContents.send('automations:changed', { list: store.automations(), hookBase: automations.hookBase() });
  island.push();
  float.push();
  center.push();
  syncTray();
  triggers.sync();
};

/** Whether sessions carry the chrome tools right now (browser.mounted), so they restart only when that changes. */
let chromeMounted = false;

/** Memory or tasks changed: the window, the island, and (for facts) the sessions that carry them. */
function onMemory(): void {
  win?.webContents.send('memory:changed', { facts: memory.list(), tasks: memory.taskList() });
  island.push();
  float.push();
  center.push();
  phonePush();
  // Confirmed facts reach open conversations with their next message (runner.memoryNote): no restart,
  // which would change every thread's system prompt and throw its cached conversation away.
}

let freeTimer: NodeJS.Timeout | null = null;
const pushFree = (): void => {
  if (freeTimer) return;
  freeTimer = setTimeout(() => {
    freeTimer = null;
    win?.webContents.send('free:changed', free.state());
    // A free service going to rest, or coming back, is a row in the sidebar's readout.
    pushLimits(false);
  }, 300);
};
const phoneState = async (): Promise<PhoneState> => ({ ...(await phone.state()), discord: discordbot.state() });
const pushPhone = (): void => void phoneState().then((st) => win?.webContents.send('phone:changed', st));

/** Has the person allowed this project's krypt.json setup command? Asks once per command, only when they're there to answer. */
async function trustSetup(proj: Project, command: string, interactive: boolean): Promise<boolean> {
  if (store.settings().trustedSetup[proj.id] === command) return true;
  if (!interactive) return false;
  const r = await dialog.showMessageBox(win ?? undefined!, {
    type: 'question',
    title: 'Kip Agent',
    message: `Run ${proj.name}'s setup in new worktrees?`,
    detail: `Its krypt.json asks to run this in each new worktree, before the agent starts:\n\n${command}\n\nAllow it only if you trust this project. You're asked again if the command changes.`,
    buttons: ['Run it', 'Not now'],
    defaultId: 1,
    cancelId: 1,
    noLink: true,
  });
  if (r.response !== 0) return false;
  store.saveSettings({ trustedSetup: { ...store.settings().trustedSetup, [proj.id]: command } });
  return true;
}

/** Has the person allowed this exact command from this project's krypt.json (a teardown or an action)? Asks only when they're there to answer. */
async function trustCommand(proj: Project, command: string, what: string, interactive: boolean): Promise<boolean> {
  const s = store.settings();
  if (s.trustedSetup[proj.id] === command || s.trustedCommands?.[proj.id]?.includes(command)) return true;
  if (!interactive) return false;
  const r = await dialog.showMessageBox(win ?? undefined!, {
    type: 'question',
    title: 'Kip Agent',
    message: `Allow this command from ${proj.name}?`,
    detail: `Its krypt.json asks to run this ${what}:\n\n${command}\n\nAllow it only if you trust this project. You're asked again if the command changes.`,
    buttons: ['Allow', 'Not now'],
    defaultId: 1,
    cancelId: 1,
    noLink: true,
  });
  if (r.response !== 0) return false;
  const had = store.settings().trustedCommands ?? {};
  store.saveSettings({ trustedCommands: { ...had, [proj.id]: [...(had[proj.id] ?? []).filter((c) => c !== command), command].slice(-20) } });
  return true;
}

/** Projects whose question is on screen now, so two messages sent close together ask once. */
const askingRuns = new Map<string, Promise<void>>();
/** "Not now", until the app closes: the parts that were listed, per project. New ones ask again. */
const declinedRuns = new Map<string, Set<string>>();
/**
 * A project whose own settings would run something as soon as an agent opens there (projecttrust.ts): ask once, with the
 * list. Only from the window. `seats`: the threads about to work, all in one project (seatOf stands in for one that is
 * not made yet). `again`: the thread whose notice's button the person pressed, so an earlier "Not now" doesn't count.
 */
function askProjectRuns(seats: Array<ThreadMeta | undefined>, again?: string): Promise<void> {
  const proj = seats[0] && store.project(seats[0].projectId);
  if (!proj) return Promise.resolve();
  const open = askingRuns.get(proj.id);
  if (open) return open;
  const asking = seats.flatMap((m) => (m ? [{ prov: store.provider(m.provider ?? 'claude'), parts: projecttrust.pending(m, !runner.noOwnServers(m)) }] : [])).filter((x) => x.parts.length);
  const parts = [...new Map(asking.flatMap((x) => x.parts).map((p) => [p.id, p])).values()];
  if (!parts.length) {
    // Allowed since (another thread asked) or gone from the files: only the open sessions have to catch up.
    if (again) {
      runner.projectAnswered(proj.id);
      bus.notice(again, 'info', "Nothing left to allow: this project's own settings are used from your next message.");
    }
    return Promise.resolve();
  }
  const no = declinedRuns.get(proj.id);
  if (!again && parts.every((p) => no?.has(p.id))) return Promise.resolve();
  const ask = (async () => {
    const shown = parts.slice(0, 12).map((p) => `- ${p.text}`);
    if (parts.length > shown.length) shown.push(`- and ${parts.length - shown.length} more that do not fit here: look in the project's settings files before you allow it`);
    // An agent with no way to leave them out does not start there (acp.ts).
    const stuck = asking.filter((x) => mustAllow(x.prov));
    const names = [...new Set(stuck.map((x) => x.prov!.name))].join(' and ');
    const ifNo = !stuck.length ? 'they are left out' : `${names} can't work in this project${stuck.length < asking.length ? ', and the others work without them' : ''}`;
    const r = await dialog.showMessageBox(win ?? undefined!, {
      type: 'warning',
      title: 'Kip Agent',
      message: `Let ${proj.name} run its own commands?`,
      detail: `This project's settings start these by themselves when an AI works in it:\n\n${shown.join('\n')}\n\nThey run on your computer with your rights. Allow it only if you trust where this project came from. If you say no, ${ifNo}. You're asked again if they change.`,
      buttons: ['Allow', 'Not now'],
      defaultId: 1,
      cancelId: 1,
      noLink: true,
    });
    if (r.response !== 0) return void declinedRuns.set(proj.id, new Set([...(no ?? []), ...parts.map((p) => p.id)]));
    projecttrust.allow(proj.id, parts);
    runner.projectAnswered(proj.id);
    if (again) bus.notice(again, 'info', "Allowed. This project's own settings are used from your next message.");
  })().finally(() => askingRuns.delete(proj.id));
  askingRuns.set(proj.id, ask);
  return ask;
}
/** Asked before the window starts something; a failure here must not lose what it starts. */
async function askBefore(seats: Array<ThreadMeta | undefined>): Promise<void> {
  try {
    await askProjectRuns(seats);
  } catch (e) {
    log('warn', `project settings: ${(e as Error).message}`);
  }
}
/** Threads the window just sent a message to while they were idle. Asked with the message on screen: before it, the message looked lost behind the question. */
const askWhenIn = new Set<string>();
runner.onInThread(async (tid) => {
  if (askWhenIn.delete(tid)) await askBefore([store.thread(tid)]);
});
/** An agent with no way to leave a project's own settings out: it does not start until they are allowed (acp.ts). */
const mustAllow = (p: ProviderConfig | undefined): boolean => p?.kind === 'acp' && !projecttrust.safeEnv(p, {}, []);
/** A thread that is not made yet, as far as the question above looks at one. */
const seatOf = (pid: string, provider: string, more: Partial<ThreadMeta> = {}): ThreadMeta => ({ id: '', projectId: pid, provider, ...more }) as ThreadMeta;
/** The provider in a model list's `provider::model`; a bare model is Claude's. */
const pickedProvider = (k: string): string => (k.includes('::') ? k.slice(0, k.indexOf('::')) : 'claude');
/** Who works in an automation's run: its own agent (or its kept thread's), and its workflow steps' agents. */
function automationSeats(a: Automation): ThreadMeta[] {
  const kept = a.threadPer === 'automation' && a.threadId ? store.thread(a.threadId) : undefined;
  const on = [kept ? (kept.provider ?? 'claude') : a.provider, ...(flowOf(a)?.nodes ?? []).flatMap((n) => (n.provider ? [n.provider] : []))];
  // strictMcp set: a run's own rule about the project's tool servers counts (runner.noOwnServers).
  return [...new Set(on)].map((p) => seatOf(a.projectId, p, { worktree: kept?.worktree, strictMcp: true }));
}
/** Why a run nobody started by hand would only fail: an agent of it waits for the person's answer. Looked at again within the hour. */
function automationBarred(a: Automation): { why: string; until: number } | null {
  for (const m of automationSeats(a)) {
    const p = store.provider(m.provider ?? '');
    if (p && mustAllow(p) && projecttrust.pending(m).length)
      return { why: `This project's own settings would start commands, tool servers or plugins by themselves, and ${p.name} has no way to leave them out. Press Run now to look at them and allow them.`, until: Date.now() + 3600_000 };
  }
  return null;
}

/** Run the project's teardown in a worktree that is about to go, when the person has allowed that command. */
async function teardownWorktree(t: ThreadMeta): Promise<void> {
  const proj = store.project(t.projectId);
  const cmd = proj && projectfile.read(proj.path)?.worktree?.teardown?.trim();
  if (!proj || !cmd || !t.worktree) return;
  if (await trustCommand(proj, cmd, '', false)) await projectfile.runTeardown(t, cmd);
}

/** A new worktree's krypt.json: its own port, files git doesn't carry, the preview address, and the setup command. */
async function prepareWorktree(t: ThreadMeta, interactive: boolean): Promise<ThreadMeta> {
  const proj = store.project(t.projectId);
  if (!proj || !t.worktree) return t;
  // A settled worktree coming back keeps its port, so its system prompt line stays the same.
  const port = await projectfile.freePort(t.port);
  const pf = projectfile.read(proj.path);
  // A repo's krypt.json picks only a local dev server for the preview, never a web page or a file.
  const want = pf?.preview && port ? pf.preview.replace(/\{port\}/g, String(port)) : undefined;
  const preview = want && /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?(\/|$)/i.test(want) ? want : undefined;
  let meta = store.updateThread(t.id, { port: port || undefined, ...(preview ? { preview } : {}) }) ?? t;
  const list = projectfile.copyList(proj.path, pf);
  const copied = list.length ? projectfile.copyFiles(proj.path, t.worktree.path, list) : [];
  if (copied.length) bus.notice(t.id, 'info', `Copied into the worktree: ${copied.join(', ')}`);
  const cmd = pf?.worktree?.setup?.trim();
  if (cmd) {
    if (await trustSetup(proj, cmd, interactive)) projectfile.runSetup(meta, cmd);
    else bus.notice(t.id, 'warn', `Didn't run this project's worktree setup (${cmd}): it isn't allowed yet. Start a worktree thread yourself to allow it.`);
    meta = store.thread(t.id) ?? meta;
  }
  // Asked now, while the person is here: a worktree is usually removed with nobody to ask.
  const down = pf?.worktree?.teardown?.trim();
  if (down && interactive) await trustCommand(proj, down, 'in a worktree just before the app removes it', true);
  return meta;
}

/** A thread in its own git worktree, on a new krypt/ branch. */
/** `into`: an empty thread that moves here, instead of a new one. */
async function worktreeThread(pid: string, interactive = false, into?: string): Promise<{ meta: ThreadMeta | null; error: string | null }> {
  const proj = store.project(pid);
  if (!proj) return { meta: null, error: 'Project not found.' };
  const st = await git.status(proj.path);
  if (!st.isRepo) {
    const why = !st.error
      ? 'This folder is not a git repository, so it cannot have worktrees. Press Start a git repository in Changes, and commit once.'
      : !fs.existsSync(proj.path)
        ? 'The project folder is gone.'
        : st.error === git.NO_GIT
          ? st.error
          : `Git could not read this folder: ${st.error}`;
    return { meta: null, error: why };
  }
  if (st.unborn) return { meta: null, error: 'This project has no commits yet, and a worktree starts from one. Commit once in Changes, then try again.' };
  const slug = `${new Date().toISOString().slice(5, 10).replace('-', '')}-${store.id().slice(0, 6)}`;
  const dest = path.join(app.getPath('userData'), 'worktrees', `${proj.name.replace(/[^\w.-]/g, '_')}-${slug}`);
  const branch = `krypt/${slug}`;
  const r = await git.addWorktree(proj.path, dest, branch);
  if (!r.ok) return { meta: null, error: r.message };
  const t = (into && store.updateThread(into, { projectId: pid })) || store.createThread(pid);
  const made = store.updateThread(t.id, { worktree: { path: dest, branch, base: st.branch } });
  const meta = made ? await prepareWorktree(made, interactive) : null;
  return { meta, error: null };
}

/** Git snapshots at the start and end of each turn, for the Changes panel's "Last turn". */
const snapping = new Map<string, Promise<unknown>>();
// An agent with its own tools says it runs once it has the message, and can write a file before a copy is taken then:
// its copy is taken before the message goes, which waits 3 seconds for it at most. turnSnap below uses it.
const ahead = new Map<string, Promise<string | null>>();
runner.onBeforeTurn(async (tid) => {
  const t = store.thread(tid);
  const cwd = t && runner.cwdOf(t);
  if (!t || !cwd || t.projectId === KIP || acp.isRunning(tid)) return;
  const job = git.snapshot(cwd).catch(() => null);
  ahead.set(tid, job);
  await Promise.race([job, new Promise((r) => setTimeout(r, 3000))]);
});
function turnSnap(tid: string, on: boolean): void {
  const t = store.thread(tid);
  const cwd = t && runner.cwdOf(t);
  if (!t || !cwd || t.projectId === KIP) return;
  const jturn = journal.turnOf(tid);
  if (on) {
    // Where this turn begins in the thread, read now: a short turn is over before its snapshot is.
    const early = ahead.get(tid);
    ahead.delete(tid);
    const from = store.items(tid).map((i) => i.kind).lastIndexOf('result') + 1;
    // After a new worktree's setup: what setup writes isn't the agent's turn.
    const job = projectfile.setupDone(tid).then(() => early ?? git.snapshot(cwd)).then((before) => {
      if (!before) return;
      journal.snap(tid, jturn, 'before', before);
      // Another agent keeps no copies of files itself: its message remembers this one, to go back to (runner.rewind).
      if (store.provider(t.provider ?? 'claude')?.kind === 'acp') {
        const it = store.items(tid).slice(from).find((i) => i.kind === 'user' && !i.tree);
        if (it?.kind === 'user') bus.item(tid, { ...it, tree: before });
      }
      const m = store.updateThread(tid, { turnSnap: { before, at: Date.now() } });
      if (m) emit({ type: 'meta', threadId: tid, meta: { ...m } });
    });
    snapping.set(tid, job);
    return;
  }
  const prev = snapping.get(tid) ?? Promise.resolve();
  void prev
    .then(() => git.snapshot(cwd))
    .then((after) => {
      const cur = store.thread(tid)?.turnSnap;
      if (!after || !cur) return;
      journal.snap(tid, jturn, 'after', after);
      const m = store.updateThread(tid, { turnSnap: { ...cur, after } });
      if (m) emit({ type: 'meta', threadId: tid, meta: { ...m } });
    })
    .catch(() => undefined);
}

/**
 * Turns the last close cut off (a crash or a quit) have no copy of the folder from their end. Taken at the next start, so what the person
 * edits from here on is not counted as the turn's, and going back to that message leaves it alone. Marked late: what was edited while the
 * app was closed is in it too, so of such a turn only the files its tools named go back (restoreTree in runner.ts).
 */
async function snapCut(): Promise<void> {
  for (const c of journal.openEnds) {
    const t = store.thread(c.tid);
    const cwd = t && runner.cwdOf(t);
    if (!t || !cwd || t.projectId === KIP || !fs.existsSync(cwd)) continue;
    const after = await git.snapshot(cwd).catch(() => null);
    // A new turn began meanwhile: its own start says where the old one ended (restoreTree in runner.ts).
    if (!after || runner.isRunning(c.tid)) continue;
    journal.snap(c.tid, c.id, 'after', after, true);
    const cur = store.thread(c.tid)?.turnSnap;
    if (!cur || cur.before !== c.before || cur.after) continue;
    const m = store.updateThread(c.tid, { turnSnap: { ...cur, after } });
    if (m) emit({ type: 'meta', threadId: c.tid, meta: { ...m } });
  }
}

/** The compare points of the scope last listed, per thread, for its file diffs. */
const scopes = new Map<string, { from?: string; to?: string }>();
/** The files one view of a thread's changes holds (the Changes panel and Review changes). */
async function scopeOf(tid: string, which: DiffScope): Promise<ScopeState> {
  const t = store.thread(tid);
  const cwd = cwdOfThread(tid);
  if (!t || !cwd) return { files: [], against: '', note: 'The folder is gone.' };
  if (which === 'uncommitted') {
    const st = await git.status(cwd);
    return { files: st.files, against: 'the last commit', note: st.isRepo ? undefined : st.error || 'Not a git repository.' };
  }
  const { from, to, ...view } = await git.scope(cwd, which, { snap: t.turnSnap, base: t.worktree?.base });
  scopes.set(`${tid}:${which}`, { from, to });
  return view;
}
async function scopeDiffOf(tid: string, which: DiffScope, file: string, status: string): Promise<string> {
  const cwd = cwdOfThread(tid);
  if (!cwd) return '';
  if (which === 'uncommitted') return git.diff(cwd, file, status);
  const c = scopes.get(`${tid}:${which}`);
  return c?.from ? git.scopeDiff(cwd, c.from, c.to, file, status) : '';
}

/** Put one file back: to the last commit, or to the start of the last turn. */
async function putBack(tid: string, which: DiffScope, file: string): Promise<git.GitResult> {
  if (runner.isRunning(tid)) return { ok: false, message: 'Stop the agent before putting a file back.' };
  const cwd = cwdOfThread(tid);
  if (!cwd) return { ok: false, message: 'The folder is gone.' };
  if (which !== 'uncommitted' && which !== 'turn') return { ok: false, message: 'Only uncommitted work and the last turn can be put back from here.' };
  const snap = store.thread(tid)?.turnSnap;
  if (which === 'turn' && !snap?.before) return { ok: false, message: 'No turn to go back to.' };
  const r = await git.discard(cwd, String(file ?? ''), { from: which === 'turn' ? snap?.before : undefined, trash: (abs) => shell.trashItem(abs) });
  // The Last turn view compares two kept snapshots: take the end one again, or the file would still be listed.
  if (r.ok && which === 'turn' && snap?.after) {
    const after = await git.snapshot(cwd).catch(() => null);
    const cur = store.thread(tid)?.turnSnap;
    if (after && cur && cur.before === snap.before) {
      const m = store.updateThread(tid, { turnSnap: { ...cur, after } });
      if (m) emit({ type: 'meta', threadId: tid, meta: { ...m } });
    }
  }
  return r;
}
/** The pull request for a pushed branch, filled in: made at the host, or its page opened where that can't be done from here. */
async function openPull(tid: string, cwd: string, draft: boolean): Promise<{ ok: boolean; message: string; made?: true }> {
  const written = await Promise.race([runner.prText(tid).catch(() => null), new Promise<null>((r) => setTimeout(() => r(null), 30_000))]);
  // A thread started from an issue names it in the pull request, which links the two on the host.
  const text = await issues.withMention(tid, cwd, written);
  try {
    const r = await prwatch.create(tid, text, draft);
    void openExternal(r.pr.url);
    return { ok: true, made: true, message: `${r.made ? `opened ${draft ? 'draft ' : ''}${prwatch.label(r.pr)}` : `${prwatch.label(r.pr)} was already open`}.` };
  } catch (e) {
    // No token, a host PR Watch does not know, or the host said no: the filled-in page still gets the person there.
    const page = await git.pullRequestUrl(cwd, text ?? undefined);
    if (page.ok && page.url) void openExternal(page.url);
    return { ok: page.ok, message: `${(e as Error).message}${page.ok ? ' Opened the pull request page instead: press Create there.' : ''}` };
  }
}

/** The thread an automation run happens in, with the automation's agent, model and mode. */
async function automationThread(a: Automation): Promise<ThreadMeta> {
  const prov = store.provider(a.provider);
  if (!prov || !prov.enabled) throw new Error(`${prov?.name ?? 'Its agent'} is turned off or gone. Pick another agent for this automation.`);
  let t: ThreadMeta | null;
  if (a.worktree) {
    const r = await worktreeThread(a.projectId);
    if (!r.meta) throw new Error(r.error ?? 'Could not make a worktree.');
    t = r.meta;
  } else t = store.createThread(a.projectId);
  const stamp = new Date().toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
  const meta = setUpThread(t, prov.id, a.model, a.mode, a.threadPer === 'run' ? `${a.name} · ${stamp}` : a.name);
  // Run as one of the person's agents: its instructions and skills go with the thread from its first message. The
  // automation's own model and mode stay (they are what the person chose for running with nobody there).
  const agent = a.templateId && a.projectId !== KIP ? templates.find(a.templateId) : undefined;
  if (agent) store.updateThread(meta.id, { template: { id: agent.id, name: agent.name, instructions: agent.instructions, ...(agent.skills ? { skills: agent.skills } : {}) } });
  else if (a.templateId) log('warn', `automation ${a.name}: its agent is gone, so it runs without one`);
  // On Auto only when the automation says so; Kip's own (check-ins, briefs) follow background routing.
  const auto = a.auto ? true : a.projectId === KIP ? undefined : false;
  if (meta.auto !== auto) store.updateThread(meta.id, { auto });
  return store.thread(meta.id) ?? meta;
}

function pushProviders(): void {
  win?.webContents.send('providers:changed', providers.views());
  learnPrices();
}
/** What the hosted servers' models cost, so Auto can sort them (route.learnServices). */
function learnPrices(): void {
  const tell = (): void => void win?.webContents.send('settings:changed', store.settings());
  if (route.learnServices(tell)) tell();
}
/** Read every agent's and server's models again (newmodels.ts); the window hears when the menus or the notes changed. */
function checkModels(force = false): Promise<void> {
  return newmodels
    .check(force)
    .then((changed) => {
      if (!changed) return;
      pushProviders();
      win?.webContents.send('settings:changed', store.settings());
    })
    .catch(() => undefined);
}

function presence(): void {
  if (!store.settings().discordPresence) return;
  const n = runner.anyRunning();
  if (n === 0) setPresence('idle', '');
  else setPresence('working', n === 1 ? 'Agent working on code' : `${n} agents working on code`);
}

/** The folder a thread works in. */
const cwdOfThread = (tid: string): string | undefined => {
  const t = store.thread(tid);
  return t ? runner.cwdOf(t) : undefined;
};

/** A file name from a transcript as a real file inside `cwd` (links followed), with its line. Null for anything else: the text is an agent's, so it never names a file outside the folder. */
function fileIn(cwd: string, ref: unknown): { abs: string; line?: number } | null {
  const r = typeof ref === 'string' ? fileRef(ref) : null;
  if (!r) return null;
  try {
    const root = fs.realpathSync(cwd);
    const abs = fs.realpathSync(path.resolve(root, r.path));
    const rel = path.relative(root, abs);
    if (!rel || rel.startsWith('..') || path.isAbsolute(rel) || !fs.statSync(abs).isFile()) return null;
    return { abs, line: r.line };
  } catch {
    return null;
  }
}

function threadView(tid: string): ThreadView | null {
  const meta = store.thread(tid);
  if (!meta) return null;
  return { meta: { ...meta }, items: store.items(tid) as ThreadView['items'], running: runner.isRunning(tid) }; // the window's own copy
}

/** Stop a thread as the person who pressed it (set in registerIpc). */
let haltByPerson: (tid: string) => Promise<void> = async () => undefined;
/** Send a message as the person who typed it (set in registerIpc). */
let typed: (tid: string, text: string, atts?: OutgoingAttachment[], how?: 'queue' | 'steer') => Promise<void> = async () => undefined;

const ONLY_WINDOW = 'Do this in the app window.';
const BIGGER = 'The user asked for a bigger model for this, and you are it. Read their last request again, look at what was done so far, and do what is still missing or wrong.';
function registerIpc(): void {
  ipcMain.on('app:booted', (e) => {
    if (e.sender !== win?.webContents) return;
    pageUp = true;
    left = undefined;
    for (const send of untold.splice(0)) send();
  });
  ipcMain.on('app:rest', (e, to: LeftOff | null) => void (e.sender === win?.webContents && rest(to)));
  ipcMain.handle('boot', async () => {
    // Awaited first, so what is read below is not old by the time it is sent.
    const phone = await phoneState();
    return {
    home: os.homedir(),
    projects: store.projects(),
    threads: store.threads(),
    settings: store.settings(),
    providers: providers.views(),
    connectors: store.connectors(),
    limits: limitList(),
    version: app.getVersion(),
    claudeFound: !!runner.claudeExecutable(),
    guideNow: app.isPackaged && !store.settings().installGuided,
    voiceKey: voice.ready(),
    signedIn: store.connectors().filter((c) => oauth.signedIn(c.id)).map((c) => c.id),
    automations: store.automations(),
    hookBase: automations.hookBase(),
    browser: browserState(),
    memory: memory.list(),
    tasks: memory.taskList(),
    phone,
    running: store.threads().filter((t) => runner.isRunning(t.id)).map((t) => t.id),
    keysPlain: secrets.plain(),
    left,
    leftViews: leftViews(),
    };
  });

  // Kip Brain (brain.ts): the person's page. An error is an answer here, for the page to show.
  const said = <T>(run: () => T): { ok: true; value: T } | { ok: false; error: string } => {
    try {
      return { ok: true, value: run() };
    } catch (e) {
      return { ok: false, error: (e as NodeJS.ErrnoException).code === 'ENOENT' ? 'That note is gone.' : (e as Error).message };
    }
  };
  const saidLater = async <T>(run: () => Promise<T> | T): Promise<{ ok: true; value: T } | { ok: false; error: string }> => {
    try {
      return { ok: true, value: await run() };
    } catch (e) {
      return { ok: false, error: (e as Error).name === 'TimeoutError' ? 'GitHub took too long to answer.' : (e as Error).message === 'fetch failed' ? 'Could not reach GitHub. Check your connection.' : (e as Error).message };
    }
  };
  // Community plugins (electron/addons.ts): from the window only.
  const pushAddons = (): void => {
    win?.webContents.send('settings:changed', store.settings());
    win?.webContents.send('connectors:changed', store.connectors());
  };
  ipcMain.handle('addons:list', () => addons.list());
  ipcMain.handle('addons:link', (_e, text: string) => saidLater(() => addons.openLink(text)));
  ipcMain.handle('addons:choice', (_e, key: string, i: number) => saidLater(() => addons.openChoice(String(key), Number(i))));
  ipcMain.handle('addons:search', (_e, words: string, where: import('../shared/addons').Shelf, by?: import('../shared/addons').AddonSort) => saidLater(() => addons.search(words, where, by)));
  ipcMain.handle('addons:file', async (_e, kind: 'zip' | 'folder') => {
    if (!win) return null;
    const t = testEnv('KRYPT_ADDON_FILE');
    const r = t ? { canceled: false, filePaths: [t] } : await dialog.showOpenDialog(win, kind === 'folder' ? { title: 'Open a plugin folder', properties: ['openDirectory'] } : { title: 'Open a plugin', properties: ['openFile'], filters: [{ name: 'Zip', extensions: ['zip'] }] });
    if (r.canceled || !r.filePaths[0]) return null;
    return saidLater(() => addons.openPath(r.filePaths[0]));
  });
  ipcMain.handle('addons:install', (_e, key: string, ids: string[]) =>
    saidLater(async () => {
      const r = await addons.install(key, ids);
      pushAddons();
      return r;
    }),
  );
  ipcMain.handle('addons:remove', (_e, id: string) =>
    saidLater(async () => {
      const live = new Set(store.connectors().filter((c) => c.enabled).map((c) => c.id));
      const had = addons.list().find((a) => a.id === id)?.connectors.some((c) => live.has(c.id));
      await addons.remove(String(id));
      if (had) runner.restartAll();
      pushAddons();
    }),
  );
  ipcMain.handle('addons:shareable', () => addons.shareable());
  ipcMain.handle('addons:share', (_e, s: AddonShare) => said(() => addons.share(s ?? ({} as never))));
  ipcMain.handle('addons:publish', (_e, s: AddonShare) => saidLater(() => addons.publish(s ?? ({} as never))));
  // GitHub, linked once (githubacct.ts): from the window only.
  const linkedNow = (v: import('../shared/github').GitHubView): import('../shared/github').GitHubView => {
    win?.webContents.send('connectors:changed', store.connectors());
    runner.restartAll();
    return v;
  };
  ipcMain.handle('github:view', () => githubacct.view());
  ipcMain.handle('github:connect', (_e, via: import('../shared/github').GitHubVia, arg?: string) => saidLater(async () => linkedNow(await githubacct.connect(via, arg))));
  ipcMain.handle('github:signIn', () => saidLater(() => githubacct.signIn((r) => win?.webContents.send('github:signedIn', r))));
  ipcMain.handle('github:cancel', () => githubacct.cancel());
  ipcMain.handle('github:unlink', async () => (githubacct.unlink(), linkedNow(await githubacct.view())));
  ipcMain.handle('github:agents', (_e, on: boolean) => saidLater(async () => linkedNow(await githubacct.agents(on === true))));
  ipcMain.handle('github:repos', () => saidLater(() => githubacct.repos()));
  ipcMain.handle('github:open', (_e, name: string) => saidLater(() => githubacct.open(String(name))));
  ipcMain.handle('addons:reveal', (_e, name: string) => void shell.openPath(path.join(addons.shelf(), path.basename(String(name ?? '')))));
  ipcMain.handle('brain:view', () => brain.view());
  ipcMain.handle('brain:search', (_e, q: string) => brain.search(q));
  ipcMain.handle('brain:open', (_e, id: string) => said(() => brain.open(id)));
  ipcMain.handle('brain:save', (_e, id: string, body: string, at: number) => said(() => brain.save(id, body, at)));
  ipcMain.handle('brain:create', (_e, title: string, where: { project?: string; folder?: string }, body?: string) => said(() => brain.create(title, where ?? {}, body)));
  ipcMain.handle('brain:rename', (_e, id: string, title: string) => said(() => brain.rename(id, title)));
  ipcMain.handle('brain:remove', (_e, id: string) => said(() => brain.remove(id)));
  ipcMain.handle('brain:version', (_e, id: string, at: number) => said(() => brain.version(id, at)));
  ipcMain.handle('brain:restore', (_e, id: string, at: number) => said(() => brain.restore(id, at)));
  ipcMain.handle('learn:view', () => learn.view());
  ipcMain.handle('learn:routes', () => routes.view());
  ipcMain.handle('learn:forgetRoute', (_e, id: string) => routes.forget(String(id)));
  ipcMain.handle('learn:now', (_e, tid: string) => learn.now(String(tid)));
  ipcMain.handle('learn:set', (_e, id: string, to: 'always' | 'off' | null) => learn.set(String(id), to));
  ipcMain.handle('learn:teach', (_e, o: { title?: string; when?: string; body?: string }) => said(() => learn.teach({ title: String(o?.title ?? ''), when: String(o?.when ?? ''), body: String(o?.body ?? '') })));
  ipcMain.handle('learn:skill', (_e, id: string) => said(() => learn.asSkill(String(id))));
  ipcMain.handle('brain:keepAll', () => said(() => brain.keepAll()));
  ipcMain.handle('brain:undo', (_e, tid: string, item: string) => said(() => brain.undo(String(tid), String(item))));
  ipcMain.handle('brain:decide', (_e, id: string, save: boolean, body?: string) => said(() => void decideMemory(id, save, body, 'app')));
  ipcMain.handle('brain:reveal', (_e, id?: string) =>
    said(() => {
      const at = brain.place(id);
      if (id) shell.showItemInFolder(at);
      else void shell.openPath(at);
    }),
  );
  ipcMain.handle('memory:add', (_e, text: string) => {
    const r = memory.remember(text);
    return { ...r.fact, dropped: r.dropped };
  });
  ipcMain.handle('memory:update', (_e, id: string, text: string) => memory.update(id, text));
  ipcMain.handle('memory:remove', (_e, id: string) => void memory.forget(id));
  ipcMain.handle('thread:needs', () => {
    const needs = needsOf(overview.allAsks((tid) => runner.isRunning(tid)));
    needsSent = needs.join(',');
    return needs;
  });
  ipcMain.handle('memory:decide', (_e, id: string, save: boolean, text?: string) => decideMemory(id, save, text, 'app'));

  ipcMain.handle('crew:stop', (_e, tid: string) => crew.stop(tid));
  ipcMain.handle('crew:resume', (_e, tid: string) => crew.resume(tid));
  ipcMain.handle('crew:reassign', async (_e, tid: string, agent: string) => {
    try {
      return { meta: await crew.reassign(tid, agent), error: null };
    } catch (e) {
      return { meta: null, error: (e as Error).message };
    }
  });
  ipcMain.handle('browser:takeWheel', (_e, tid: string) => browser.takeWheel(tid));
  ipcMain.handle('rules:ideas', () => ruleideas.list([browser.SERVER, pane.SERVER, crew.SERVER, 'krypt']));
  ipcMain.handle('rules:test', (_e, rules: ApprovalRule[], call?: { tool: string; text: string }) =>
    call ? { hit: guard.testCall(rules, call.tool, call.text) } : { report: guard.whatIf(rules) },
  );
  ipcMain.handle('usage:plan', () => ({ ...usage.plan(), apiKey: !!providers.views().find((p) => p.id === 'claude')?.hasKey }));
  ipcMain.handle('cli:state', () => cli.state());
  ipcMain.handle('cli:addPath', () => cli.addToPath());
  ipcMain.handle('tasks:add', (_e, title: string) => memory.addTask({ title }));
  ipcMain.handle('tasks:update', (_e, id: string, patch: Partial<Task>) => memory.updateTask(id, { ...(patch.status ? { status: patch.status } : {}), ...(patch.title ? { title: patch.title } : {}), ...(patch.note !== undefined ? { note: patch.note } : {}) }));
  ipcMain.handle('tasks:remove', (_e, id: string) => memory.removeTask(id));
  ipcMain.handle('chief:setup', (_e, kind: 'brief' | 'checkin') => setUpChief(kind));

  // A usage scan's folder is gone when it ends: what it spent stays on the usage page under one name.
  const projectName = (pid: string): string => (pid === KIP ? 'Kip' : pid.startsWith('scan-') ? 'Usage scans' : store.project(pid)?.name ?? '');
  ipcMain.handle('usage:report', (_e, days: number) => usage.report(days, projectName, (tid) => store.thread(tid)?.title ?? ''));
  ipcMain.handle('usage:export', async (_e, days: number) => {
    const r = await dialog.showSaveDialog(win!, { title: 'Save usage', defaultPath: `kip-agent-usage-${new Date().toISOString().slice(0, 10)}.csv`, filters: [{ name: 'CSV', extensions: ['csv'] }] });
    if (r.canceled || !r.filePath) return null;
    return writePicked(r.filePath, usage.csv(days, projectName, (tid) => store.thread(tid)?.title ?? ''));
  });
  ipcMain.handle('activity:list', (_e, o: { tid?: string; q?: string; limit?: number }) => activity.list(o));

  ipcMain.handle('sessions:list', async () => sessions.listAll(await runner.sdk()));
  // `pid`: the project the window is in, for a session that kept no word of its folder.
  ipcMain.handle('sessions:import', async (_e, id: string, pid?: string) => {
    try {
      const meta = await sessions.bring(await runner.sdk(), String(id), pid ? String(pid) : undefined);
      return { meta, project: store.project(meta.projectId) ?? null, error: null };
    } catch (e) {
      return { meta: null, project: null, error: (e as Error).message };
    }
  });

  ipcMain.handle('phone:state', () => phoneState());
  ipcMain.handle('phone:setDiscord', (_e, token: string | null) => discordbot.setToken(typeof token === 'string' ? token : null));
  ipcMain.handle('phone:unlinkDiscord', () => discordbot.unlink());
  ipcMain.handle('phone:setDiscordNames', (_e, names: unknown) => discordbot.setNames(names));
  ipcMain.handle('free:state', () => free.state());
  ipcMain.handle('free:check', async (_e, id: string, lookOnly?: boolean) => {
    const r = await free.check(id, false, lookOnly === true);
    if (r.ok) settleDefault();
    pushProviders();
    return { ...r, state: free.state() };
  });
  ipcMain.handle('free:save', (_e, id: string, s: FreeSourceSetting) => {
    if (!free.sourceOf(id)) return free.state();
    free.savePicks(id, !!s.enabled, (s.models ?? []).map(String).filter(Boolean), s.auto === true);
    settleDefault();
    pushProviders();
    return free.state();
  });
  ipcMain.handle('free:retry', () => {
    free.forgive();
    return free.state();
  });
  ipcMain.handle('free:order', (_e, ids: string[]) => {
    store.saveSettings({ freeOrder: ids.filter((id) => !!free.sourceOf(id)) });
    free.syncMenu();
    pushProviders();
    return free.state();
  });
  ipcMain.handle('free:setKey', async (_e, id: string, key: string | null) => {
    const src = free.sourceOf(id);
    if (!src) return { ok: false, message: 'Unknown service.', state: free.state() };
    secrets.set(`key:${freeKeyId(src)}`, key?.trim() || null);
    free.forgive(id);
    free.syncMenu();
    const r = key ? await free.check(id) : { ok: true, message: '' };
    if (key && r.ok) settleDefault();
    pushProviders();
    return { ...r, state: free.state() };
  });
  ipcMain.handle('free:refresh', async () => {
    await free.refresh();
    pushProviders();
    return free.state();
  });
  // A gateway of the person's own gets every prompt of a free thread: only the window adds one.
  ipcMain.handle('free:addCustom', (_e, input: { name?: string; baseUrl?: string; docs?: string }) => {
    const r = free.addCustom(input ?? {});
    return { ...r, state: free.state() };
  });
  ipcMain.handle('free:removeCustom', (_e, id: string) => {
    free.removeCustom(String(id));
    pushProviders();
    return free.state();
  });
  ipcMain.handle('free:customOpen', (_e, id: string, open: boolean) => {
    free.setOpen(String(id), !!open);
    pushProviders();
    return free.state();
  });
  ipcMain.handle('free:dismissProposal', (_e, id: string) => {
    free.dismissProposal(String(id));
    return free.state();
  });
  ipcMain.handle('free:find', async () => {
    await freefind.find();
    return free.state();
  });
  ipcMain.handle('phone:newLink', () => phone.newLink());
  ipcMain.handle('phone:setBot', (_e, token: string | null) => phone.setBotToken(token));
  ipcMain.handle('phone:beKip', (_e, where: string) => (where === 'discord' ? discordbot.beKip() : phone.beKip()));
  ipcMain.handle('phone:unlink', () => phone.unlinkBot());

  ipcMain.handle('events:keys', () => ({ github: triggers.hasKey('github'), sentry: triggers.hasKey('sentry') }));
  // Workflow secrets: set and removed from the window only; the window gets names, never values.
  ipcMain.handle('flow:secrets', () => flowsteps.names());
  ipcMain.handle('flow:setSecret', (_e, name: string, value: string) => flowsteps.setSecret(String(name), String(value)));
  ipcMain.handle('flow:removeSecret', (_e, name: string) => flowsteps.removeSecret(String(name)));
  ipcMain.handle('events:setKey', (_e, kind: 'github' | 'sentry', v: string | null) => {
    triggers.setKey(kind, v);
    return { github: triggers.hasKey('github'), sentry: triggers.hasKey('sentry') };
  });
  ipcMain.handle('events:check', async (_e, aid: string) => {
    const a = store.automations().find((x) => x.id === aid);
    return a ? triggers.check(a) : 'No such automation.';
  });

  // Desktop tools: the person hands the desktop to a thread, and takes it back, here and nowhere else.
  ipcMain.handle('plugins:status', () => plugins.status());
  // What a plugin needs, fetched or opened on a press in Plugins, Set up: here and nowhere else.
  packs.init({ push: (s) => win?.webContents.send('packs:state', s), changed: () => win?.webContents.send('settings:changed', store.settings()), log });
  ipcMain.handle('packs:state', () => packs.state());
  ipcMain.handle('packs:get', (_e, id: string) => packs.get(String(id)));
  ipcMain.handle('packs:open', (_e, id: string) => packs.open(String(id)));
  // The Krypt Pay key: the window sends it once to be saved and is told only whether one is there.
  ipcMain.handle('kryptpay:state', () => kryptpay.state());
  // Krypt Bio: its key is saved only here, from the window; the window is told only whether one is saved.
  ipcMain.handle('gitlab:state', () => forge.gitlabState());
  ipcMain.handle('gitlab:set', (_e, v: { token?: string | null; host?: string | null; ownToken?: string | null }) => forge.gitlabSet(v && typeof v === 'object' ? v : {}));
  ipcMain.handle('kryptbio:state', () => kryptbio.state());
  ipcMain.handle('kryptbio:setKey', (_e, key: string | null) => kryptbio.setKey(typeof key === 'string' ? key : null));
  ipcMain.handle('kryptbio:send', () => kryptbio.report(true));
  ipcMain.handle('marketo:state', () => HUBS[0].state());
  ipcMain.handle('hub:state', (_e, server: string) => HUBS.find((h) => h.SERVER === server)?.state() ?? null);
  ipcMain.handle('trim:state', () => trim.state());
  // Instruction check: what the agent of this thread loads by itself in its folder, with rough sizes.
  ipcMain.handle('instr:check', (_e, tid: string) => {
    const meta = typeof tid === 'string' ? store.thread(tid) : undefined;
    return meta ? instrOf(meta)?.report ?? null : null;
  });
  // Cache fit: what a thread's pauses pick, for the plugin's panel.
  ipcMain.handle('cachefit:of', (_e, tid: string) => (typeof tid === 'string' && store.thread(tid) ? cachefit.pick(store.items(tid)) : null));
  // Fresh thread offer: a new thread in the same project, on the same agent and model, and a note for its first message.
  // Nothing is sent: the note goes into the message box for the person to read, change and send.
  ipcMain.handle('thread:fresh', async (_e, tid: string) => {
    const from = typeof tid === 'string' ? store.thread(tid) : undefined;
    if (!from || from.projectId === KIP || from.side || from.worktree) return null;
    const { note, byModel } = await runner.freshNote(tid);
    const t = store.createThread(from.projectId);
    const prov = store.provider(from.provider ?? 'claude');
    const m = prov?.enabled ? store.updateThread(t.id, { provider: from.provider, model: from.model, effort: from.effort, mode: from.mode, auto: from.auto }) : undefined;
    runner.warm(t.id);
    return { meta: m ?? store.thread(t.id) ?? t, note, byModel, from: from.title };
  });
  ipcMain.handle('look:get', () => store.settings().look);
  ipcMain.handle('myprofiles:do', (_e, raw: unknown) => {
    const op = myprofiles.cleanOp(raw);
    return op ? doProfile(op) : { settings: store.settings(), error: 'Kip did not understand that change to your profiles.' };
  });
  // The Undo button under what Kip changed.
  ipcMain.handle('kiplook:undo', (_e, id: unknown) => (typeof id === 'number' ? kiplook.undo(id) : { ok: false, message: '' }));
  ipcMain.handle('widgets:serve', (_e, code: unknown, hosts: unknown) => widgets.serve(code, hosts));
  ipcMain.handle('myprofiles:export', async (_e, id: string) => {
    const p = profilesOf(store.settings()).list.find((x) => x.id === id);
    if (!p) return { ok: false, error: 'That profile is gone.' };
    if (!win) return { ok: false };
    const test = testEnv('KRYPT_PROFILE_SAVE_TEST');
    const r = test
      ? { canceled: false, filePath: test }
      : await dialog.showSaveDialog(win, { title: 'Save this profile as a file', defaultPath: myprofiles.fileName(p), filters: [{ name: 'Kip Agent profile', extensions: ['kip-profile'] }] });
    if (r.canceled || !r.filePath) return { ok: false };
    try {
      const { body, note } = await myprofiles.write(p, app.getVersion());
      await fs.promises.writeFile(r.filePath, body);
      return { ok: true, note };
    } catch (e) {
      return { ok: false, error: `Could not save the file: ${(e as Error).message}` };
    }
  });
  ipcMain.handle('myprofiles:import', async () => {
    if (!win) return {};
    const test = testEnv('KRYPT_PROFILE_OPEN_TEST');
    const r = test
      ? { canceled: false, filePaths: [test] }
      : await dialog.showOpenDialog(win, { title: 'Open a profile', properties: ['openFile'], filters: [{ name: 'Kip Agent profile', extensions: ['kip-profile', 'json'] }] });
    if (r.canceled || !r.filePaths[0]) return {};
    const got = await myprofiles.read(r.filePaths[0]);
    if (typeof got === 'string') return { error: got };
    const done = doProfile({ op: 'add', name: got.profile.name, from: got.profile });
    return done.error ? { error: done.error } : { settings: done.settings, css: !!got.profile.css.text.trim(), note: got.note };
  });
  ipcMain.handle('backdrops:pick', async (_e, raw: unknown) => {
    if (!win) return {};
    const kind: backdrops.Kind = raw === 'image' || raw === 'video' ? raw : 'any';
    const test = testEnv('KRYPT_BACKDROP_TEST');
    const r = test
      ? { canceled: false, filePaths: [test] }
      : await dialog.showOpenDialog(win, { title: kind === 'image' ? 'Pick a picture' : kind === 'video' ? 'Pick a video' : 'Pick a picture or video', properties: ['openFile'], filters: [backdrops.FILTERS[kind]] });
    return r.canceled || !r.filePaths[0] ? {} : backdrops.keepFile(r.filePaths[0], kind);
  });
  ipcMain.handle('backdrops:add', (_e, _name: string, bytes: unknown) =>
    bytes instanceof ArrayBuffer || ArrayBuffer.isView(bytes)
      ? backdrops.keepBytes(bytes instanceof ArrayBuffer ? Buffer.from(bytes) : Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength), 'image')
      : { error: 'That is not a picture.' });
  ipcMain.handle('sharing:get', () => sharing.now());
  githubacct.whenFound(() => store.settings().screenShare && tellSharing());
  // A computer linked or an account signed in to while the mode is on: its name is hidden from then on.
  setInterval(() => store.settings().screenShare && tellSharing(), 5000);
  ipcMain.handle('trim:clear', () => trim.clearStored());
  // Databases: added, changed, removed and tried from the window only. The window never gets a connection string back.
  ipcMain.handle('db:save', (_e, c: Partial<DbConnection> & { secret?: string }) => {
    const r = databases.save(c && typeof c === 'object' ? c : {});
    win?.webContents.send('settings:changed', store.settings());
    return r;
  });
  ipcMain.handle('db:remove', (_e, id: string) => {
    const r = databases.remove(String(id));
    win?.webContents.send('settings:changed', store.settings());
    return r;
  });
  ipcMain.handle('db:test', (_e, id: string) => databases.test(String(id)));
  // Codebase search: the indexes on disk, building one for a project now, and deleting one.
  ipcMain.handle('codesearch:state', () => codesearch.state());
  ipcMain.handle('codesearch:build', (_e, pid: string) => {
    const p = store.project(String(pid));
    if (p && p.id !== KIP) codesearch.build(p.path);
  });
  ipcMain.handle('codesearch:drop', (_e, key: string) => codesearch.drop(String(key)));
  ipcMain.handle('kryptpay:setKey', (_e, key: string | null) => kryptpay.setKey(typeof key === 'string' ? key : null));
  // Linked computers: made and ended by the person here and nowhere else.
  ipcMain.handle('link:state', () => link.state());
  ipcMain.handle('link:code', () => link.code());
  ipcMain.handle('link:pair', (_e, address: string, code: string, mutual: boolean, brain: boolean) => link.pair(String(address ?? ''), String(code ?? ''), !!mutual, !!brain));
  ipcMain.handle('link:brain', (_e, id: string, on: boolean) => link.shareBrain(String(id), on === true));
  ipcMain.handle('link:syncBrain', (_e, id: string) => link.syncBrain(String(id)));
  ipcMain.handle('link:remove', (_e, id: string) => link.remove(String(id)));
  ipcMain.handle('link:ping', (_e, id: string) => link.ping(String(id)));
  ipcMain.handle('link:far', () => link.far());
  ipcMain.handle('link:read', (_e, id: string, tid: string) => link.farRead(String(id), String(tid)));
  ipcMain.handle('link:start', (_e, id: string, project: string, prompt: string) => link.farStart(String(id), String(project), String(prompt)));
  ipcMain.handle('link:send', (_e, id: string, tid: string, text: string) => link.farSend(String(id), String(tid), String(text)));
  ipcMain.handle('link:stop', (_e, id: string, tid: string) => link.farStop(String(id), String(tid)));
  // A public link to a local site: started by the person here and nowhere else.
  ipcMain.handle('share:start', (_e, tid: string, url: string) => share.start(String(tid), String(url)));
  ipcMain.handle('share:stop', (_e, tid: string) => share.stop(String(tid)));
  ipcMain.handle('share:state', (_e, tid: string) => share.state(String(tid)));
  ipcMain.handle('images:models', async () => (await imagegen.check()).models);
  ipcMain.handle('iphone:health', () => vphone.health());
  ipcMain.handle('android:state', () => android.state());
  // The person's own Start: it goes ahead on low memory too, which an agent's start does not.
  ipcMain.handle('android:start', async (_e, avd?: string) => {
    try {
      await android.start(typeof avd === 'string' ? avd : undefined);
      return null;
    } catch (e) {
      return (e as Error).message;
    }
  });
  ipcMain.handle('android:stop', () => android.stop());
  ipcMain.handle('desktop:state', () => desktop.state());
  ipcMain.handle('desktop:arm', (_e, tid: string, windowId?: number) => desktop.arm(String(tid), typeof windowId === 'number' && Number.isFinite(windowId) ? windowId : undefined));
  ipcMain.handle('desktop:windows', () => desktop.windows().catch(() => []));
  ipcMain.handle('desktop:release', () => desktop.takeBack());
  ipcMain.handle('desktop:watch', async () => {
    try {
      await desktop.watch();
      return null;
    } catch (e) {
      return (e as Error).message;
    }
  });
  ipcMain.handle('desktop:watched', () => desktop.watched());
  // "Do this on my computer", from floating Kip or the island: a thread of its own on the person's main AI, with the
  // desktop handed to it. Pressing that button is the handover.
  ipcMain.handle('desktop:task', async (_e, said: string) => {
    const body = String(said ?? '').trim();
    if (!body) return '';
    if (desktop.reach() !== 'act') throw new Error('Turn on Desktop control first (Plugins, Desktop control, Look and act).');
    if (store.settings().desktopOneWindow) throw new Error('You chose to pick a window each time. Start a thread in the app and press Desktop there.');
    const p = store.addScratch();
    win?.webContents.send('project:known', p);
    const t = await createThreadIn(p.id);
    emit({ type: 'meta', threadId: t.id, meta: { ...t } });
    const no = desktop.arm(t.id);
    if (no) throw new Error(no);
    const k = kipThread();
    bus.item(k.id, { kind: 'user', id: `q:${store.id()}`, text: body, at: Date.now() });
    bus.item(k.id, { kind: 'text', id: `q:${store.id()}`, text: `On it, in a thread of its own. You can go on working. Ctrl+Alt+End stops it.` });
    deskTasks.add(t.id);
    await sendTyped(t.id, body);
    return t.id;
  });

  // Browser profiles: sign-ins for the preview. All of it from the window only.
  const tellSettings = (): void => void win?.webContents.send('settings:changed', store.settings());
  ipcMain.handle('profiles:save', (_e, raw: { id?: string; name?: string }) => {
    const r = profiles.save({ id: typeof raw?.id === 'string' ? raw.id : undefined, name: typeof raw?.name === 'string' ? raw.name : '' });
    tellSettings();
    return r;
  });
  ipcMain.handle('profiles:remove', async (_e, id: string) => {
    const left = await profiles.remove(String(id));
    // Threads that used it go back to the shared session.
    for (const t of store.threads()) {
      if (t.browserProfile !== id) continue;
      const m = store.updateThread(t.id, { browserProfile: undefined });
      pane.profileChanged(t.id);
      if (m) emit({ type: 'meta', threadId: t.id, meta: { ...m } });
    }
    tellSettings();
    return left;
  });
  ipcMain.handle('profiles:sites', (_e, id: string) => profiles.sites(String(id)));
  ipcMain.handle('profiles:clear', (_e, id: string, site?: string) => profiles.clear(String(id), typeof site === 'string' ? site : undefined));
  ipcMain.handle('profiles:pickCookies', async () => {
    if (!win) return null;
    const test = testEnv('KRYPT_COOKIE_FILE');
    const r = test
      ? { canceled: false, filePaths: [test] }
      : await dialog.showOpenDialog(win, { title: 'Import cookies from a file', properties: ['openFile'], filters: [{ name: 'Cookie export', extensions: ['txt', 'json'] }, { name: 'All files', extensions: ['*'] }] });
    if (r.canceled || !r.filePaths[0]) return null;
    return profiles.readFile(r.filePaths[0]);
  });
  ipcMain.handle('profiles:import', (_e, id: string, token: string, sites: string[]) => profiles.importPicked(String(id), String(token), Array.isArray(sites) ? sites.map(String).slice(0, 5000) : []));
  ipcMain.handle('profiles:dropFile', () => profiles.dropHeld());
  ipcMain.handle('thread:profile', (_e, tid: string, id: string | null) => {
    const t = store.thread(String(tid));
    if (!t || t.projectId === KIP) return;
    const want = id && profiles.list().some((p) => p.id === id) ? String(id) : undefined;
    if (t.browserProfile === want) return;
    const m = store.updateThread(t.id, { browserProfile: want });
    pane.profileChanged(t.id);
    if (m) emit({ type: 'meta', threadId: t.id, meta: { ...m } });
  });

  ipcMain.handle('thread:preview', (_e, tid: string, url: string) => {
    const m = store.updateThread(tid, { preview: url.trim() || undefined });
    if (m) emit({ type: 'meta', threadId: tid, meta: { ...m } });
  });

  ipcMain.handle('browser:reveal', () => shell.openPath(extensionFolder()));
  // The execution journal: reads for Activity's Runs tab and the home screen's cut-off threads.
  ipcMain.handle('journal:turns', (_e, o: { tid?: string; project?: string; before?: number; limit?: number }) => journal.turns(o ?? {}));
  ipcMain.handle('journal:summary', (_e, since: number) => journal.summary(Number(since) || 0));
  ipcMain.handle('journal:cutOff', () => cutOff());
  // The window's own store (unsent text, the stash): Chromium writes it to disk minutes later on its own, too late for a crash.
  ipcMain.handle('window:flush', (e) => e.sender.session.flushStorageData());
  // Shared findings, for the window's list: read, and taken away by the person.
  ipcMain.handle('findings:list', (_e, project?: string) => findings.list(project ? String(project) : undefined));
  ipcMain.handle('findings:remove', (_e, id: number) => findings.remove(Number(id)));
  ipcMain.handle('findings:clear', (_e, project: string) => findings.clear(String(project)));
  ipcMain.handle('journal:carryOn', (_e, tid: string) => carryOn(String(tid), true));
  ipcMain.handle('journal:dismiss', (_e, tid: string) => {
    const cut = journal.interruptedOf(String(tid));
    journal.seen(cut);
    pushCutOff();
    // Nobody carries it on now: a Kip job it belongs to would wait on it for good.
    if (cut.length && !runner.isRunning(String(tid))) kipwork.onTurn(String(tid), 'failed', 'cut off when the app closed');
  });
  // The pairing code, for the person to paste into the extension: shown in the window only, made on first ask.
  ipcMain.handle('browser:pairCode', () => browser.pairCode());
  ipcMain.handle('browser:newPairCode', () => browser.newPairCode());
  ipcMain.handle('island:get', () => islandState());
  ipcMain.handle('dock:get', () => dockState());
  ipcMain.handle('center:get', () => centerState());
  ipcMain.handle('center:status', () => center.status());
  ipcMain.handle('overlays:work', () => overlaysWork());
  ipcMain.handle('center:find', (_e, q: string) => overview.find(q));
  ipcMain.on('live:watch', (e, tids: unknown) => live.watch(e.sender, tids));
  ipcMain.handle('live:get', () => live.get());
  ipcMain.handle('live:show', () => live.open());
  ipcMain.handle('live:pin', (_e, on: unknown) => live.pin(on === true));
  ipcMain.handle('live:thread', (_e, tid: unknown) => (typeof tid === 'string' && store.thread(tid) ? openThread(tid) : showWindow()));
  ipcMain.handle('center:close', () => center.close());
  // From the Overlays page (Open it now) and the tray.
  ipcMain.handle('center:show', () => center.open());
  ipcMain.handle('center:open', (_e, tid?: string) => {
    center.close();
    if (typeof tid === 'string' && store.thread(tid)) openThread(tid);
    else showWindow();
  });
  ipcMain.on('dock:rect', (_e, r: { x: number; y: number; w: number; h: number }) => dock.setRect(r));
  ipcMain.handle('dock:open', (_e, tid?: string) => (typeof tid === 'string' && store.thread(tid) ? openThread(tid) : showWindow()));
  ipcMain.handle('dock:hide', () => setDock(false));
  // The eye buttons tuck away instead of turning off; a click on the small arrow left at the edge turns it back.
  ipcMain.handle('dock:tuck', (_e, on: boolean) => {
    const s = store.saveSettings({ dockTucked: !!on });
    syncTray();
    dock.push();
    win?.webContents.send('settings:changed', s);
  });
  ipcMain.handle('island:tuck', (_e, on: boolean) => {
    const s = store.saveSettings({ islandTucked: !!on });
    syncTray();
    island.push();
    float.push();
    center.push();
    win?.webContents.send('settings:changed', s);
  });
  ipcMain.handle('board:get', (_e, days: number) => overview.board((tid) => runner.isRunning(tid), Number(days) || 3));
  ipcMain.on('island:rect', (_e, r: { x: number; y: number; w: number; h: number }) => island.setRect(r));
  ipcMain.on('island:typing', (_e, on: boolean) => (on ? island.focus() : island.setTyping(false)));
  ipcMain.handle('island:open', (_e, tid?: string) => (tid ? openThread(tid) : showWindow()));
  ipcMain.handle('island:hide', () => setIsland(false, true));
  ipcMain.handle('float:get', () => float.full());
  ipcMain.on('float:boxes', (_e, r: unknown) => float.setBoxes(r));
  ipcMain.on('float:focus', () => float.focus());
  ipcMain.on('float:grab', () => float.grab());
  ipcMain.handle('float:drop', () => float.drop());
  ipcMain.on('float:menu', () => float.menu());
  ipcMain.handle('kip:ask', async (_e, text: string, fresh?: boolean) => {
    // "Open Notepad", "scroll down": done at once, with no AI (Desktop control on). Anything else is for Kip.
    const at = fresh ? null : await desktop.quickly(String(text));
    if (at !== null) {
      const k = kipThread();
      bus.item(k.id, { kind: 'user', id: `q:${store.id()}`, text: String(text).trim(), at: Date.now() });
      bus.item(k.id, { kind: 'text', id: `q:${store.id()}`, text: at });
      return k.id;
    }
    const t = kipThread(!!fresh);
    await queue.submit(t.id, text, [], 'queue');
    // What came of his jobs may wait in his queue, behind a turn that failed.
    crew.heard(t.id);
    prompts.sent();
    return t.id;
  });
  ipcMain.handle('kip:thread', (_e, fresh?: boolean) => kipThread(!!fresh));
  // Kip's desk on his page: reports and jobs (kipwork.ts), and everything waiting on the person across threads.
  ipcMain.handle('kip:work', () => kipwork.state());
  ipcMain.handle('kip:clearReports', () => {
    kipwork.clearReports();
    return kipwork.state();
  });
  ipcMain.handle('kip:stopJob', async (_e, id: string) => {
    const j = kipwork.stopJob(String(id));
    for (const x of j?.tasks ?? []) {
      if (x.status !== 'working' || !x.tid) continue;
      personStops(x.tid, 'You stopped its job.', 'You stopped the job one of its threads works for.');
      await crew.haltTeam(x.tid);
      if (runner.isRunning(x.tid) || waits(store.thread(x.tid))) await runner.interrupt(x.tid);
    }
    return kipwork.state();
  });
  ipcMain.handle('asks:all', () => overview.allAsks((tid) => runner.isRunning(tid)));

  ipcMain.handle('automations:save', (_e, a: Automation) => {
    automations.save(a, true);
    pushAutomations();
  });
  ipcMain.handle('automations:remove', (_e, aid: string) => {
    automations.remove(aid);
    pushAutomations();
  });
  ipcMain.handle('automations:stop', (_e, aid: string) => {
    automations.stopRun(aid);
    pushAutomations();
  });
  const runByHand = async (aid: string, how: 'manual' | 'test'): Promise<string | null> => {
    const a = store.automations().find((x) => x.id === aid);
    if (a) await askBefore(automationSeats(a));
    return (await automations.run(aid, how)).error ?? null;
  };
  ipcMain.handle('automations:run', (_e, aid: string) => runByHand(aid, 'manual'));
  // A test run: reads for real, makes no call that changes anything, and keeps what it wanted to do.
  ipcMain.handle('automations:test', (_e, aid: string) => runByHand(aid, 'test'));

  const signedInIds = (): string[] => store.connectors().filter((c) => oauth.signedIn(c.id)).map((c) => c.id);
  ipcMain.handle('connectors:signIn', async (_e, cid: string) => {
    const c = store.connectors().find((x) => x.id === cid);
    if (!c) return { ok: false, message: 'Save the connector first.', signedIn: signedInIds() };
    const r = await oauth.signIn(c);
    if (r.ok) {
      mcpwait.changed([connectors.serverName(c)]);
      runner.restartAll();
    }
    showWindow();
    return { ...r, signedIn: signedInIds() };
  });
  ipcMain.handle('connectors:cancelSignIn', () => oauth.cancelSignIn());
  ipcMain.handle('connectors:signOut', (_e, cid: string) => {
    oauth.forget(cid);
    runner.restartAll();
    return signedInIds();
  });

  const voiceMoved = (): void => {
    win?.webContents.send('voice:ready', voice.ready());
    island.push();
    float.push();
    center.push();
  };
  ipcMain.handle('voice:state', () => voice.state());
  // The island's microphone, before there is anything to hear with: the setup is in the window.
  ipcMain.handle('voice:setup', () => {
    showWindow();
    tellPage('voice:setup');
  });
  ipcMain.handle('voice:setKey', (_e, key: string | null) => {
    voice.setKey(key);
    voiceMoved();
    return voice.ready();
  });
  ipcMain.handle('voice:transcribe', (_e, pcm: Uint8Array) => voice.transcribe(pcm));
  // Offline dictation's program and speech model: picked by the person in a file dialog, here and nowhere else.
  ipcMain.handle('dictation:pick', async (_e, what: 'program' | 'model' | 'clear-program') => {
    if (!win) return null;
    if (what === 'clear-program') return store.saveSettings({ dictationProgram: '' });
    const stand = testEnv('KRYPT_DICTATION_PICK');
    const r = stand
      ? { canceled: false, filePaths: [stand] }
      : await dialog.showOpenDialog(win, what === 'program' ? { title: 'Pick the whisper-cli program', properties: ['openFile'], filters: process.platform === 'win32' ? [{ name: 'Programs', extensions: ['exe'] }] : [] } : { title: 'Pick a ggml speech model', properties: ['openFile'], filters: [{ name: 'ggml models', extensions: ['bin'] }] });
    const file = r.filePaths[0];
    if (r.canceled || !file || !fs.existsSync(file) || !fs.statSync(file).isFile()) return null;
    if (what === 'program' && !/^whisper-cli(\.exe)?$/i.test(path.basename(file)) && !stand) return 'That is not whisper-cli. Pick the file named whisper-cli.';
    return store.saveSettings(what === 'program' ? { dictationProgram: file } : { dictationModel: file });
  });
  // Local voices: Piper's program and its voice, picked by the person in a file dialog, here and nowhere else.
  ipcMain.handle('piper:pick', async (_e, what: 'program' | 'model') => {
    if (!win) return null;
    const stand = testEnv('KRYPT_PIPER_PICK');
    const r = stand
      ? { canceled: false, filePaths: [stand] }
      : await dialog.showOpenDialog(win, what === 'program' ? { title: 'Pick the piper program', properties: ['openFile'], filters: process.platform === 'win32' ? [{ name: 'Programs', extensions: ['exe'] }] : [] } : { title: 'Pick a Piper voice (.onnx)', properties: ['openFile'], filters: [{ name: 'Piper voices', extensions: ['onnx'] }] });
    const file = r.filePaths[0];
    if (r.canceled || !file || !fs.existsSync(file) || !fs.statSync(file).isFile()) return null;
    if (what === 'program' && !/^piper(\.exe)?$/i.test(path.basename(file)) && !stand) return 'That is not Piper. Pick the file named piper.';
    if (what === 'model' && (!/\.onnx$/i.test(file) || !fs.existsSync(`${file}.json`))) return 'Pick the voice\'s .onnx file, with its .onnx.json in the same folder.';
    const s = store.saveSettings(what === 'program' ? { piperProgram: file } : { piperModel: file });
    win.webContents.send('settings:changed', s);
    return s;
  });
  ipcMain.handle('piper:say', (_e, text: string) => piper.say(String(text ?? '')));
  // macOS asks once for the microphone; elsewhere this is a no-op.
  // Offline dictation's speech model (Parakeet): only the window's own buttons fetch it, try it or remove it.
  ipcMain.handle('speech:state', () => speechmodel.state());
  ipcMain.handle('speech:get', async () => {
    const s = await speechmodel.get();
    // Asked for and here: the microphone uses it from now on, with nothing more to switch on.
    if (s.installed && s.status === 'idle') {
      win?.webContents.send('settings:changed', store.saveSettings({ dictationLocal: true, dictationEngine: 'parakeet' }));
      voiceMoved();
    }
    return s;
  });
  ipcMain.handle('speech:cancel', () => speechmodel.cancel());
  ipcMain.handle('speech:remove', () => {
    // The worker holds the files open: it goes first.
    parakeet.stop();
    const s = speechmodel.remove();
    voiceMoved();
    return s;
  });
  ipcMain.handle('speech:try', () => parakeet.trySample());
  ipcMain.handle('voice:mic', async () => (process.platform === 'darwin' ? systemPreferences.askForMediaAccess('microphone') : true));

  // A new folder by name, in the Kip Agent folder. Only from the window.
  ipcMain.handle('project:make', (_e, name: string) => {
    try {
      return { project: store.makeProject(String(name ?? '')) };
    } catch (e) {
      return { error: (e as Error).message };
    }
  });
  // An empty thread works somewhere else: another project, or null for a scratch folder of its own.
  ipcMain.handle('thread:place', async (_e, tid: string, pid: string | null) => {
    const t = store.thread(String(tid));
    if (!t || t.projectId === KIP || t.side || t.crew || t.reviewOf || t.reping || t.compare) return { error: 'This thread stays where it is.' };
    const began = (): boolean => runner.isRunning(tid) || store.items(tid).some((i) => i.kind === 'user');
    if (began()) return { error: 'This thread has begun, so it stays in its folder. Start a new thread to work somewhere else.' };
    if (t.worktree) return { error: 'This thread has its own copy of the project already. Start a new thread to work somewhere else.' };
    const from = store.project(t.projectId);
    if (pid === null && from?.scratch) return { meta: t };
    const to = pid === null ? store.addScratch() : store.project(String(pid));
    if (!to || to.scan || to.id === KIP) return { error: 'That project is gone.' };
    if (to.id === t.projectId) return { meta: t };
    // A project whose krypt.json asks for worktree threads gives this one its own too, as a new thread there would get.
    if (projectfile.read(to.path)?.newThreads === 'worktree') {
      const r = await worktreeThread(to.id, true, tid);
      if (!r.meta) log('warn', `krypt.json worktree: ${r.error}`);
    }
    const m = store.updateThread(tid, { projectId: to.id });
    // Whatever was opened ahead of the first message was opened in the old folder.
    runner.resetEmpty(tid);
    if (m) emit({ type: 'meta', threadId: tid, meta: { ...m } });
    // The scratch folder it leaves behind goes when nothing else uses it and nothing was put in it.
    if (from?.scratch && !store.threads().some((x) => x.projectId === from.id)) {
      store.removeProject(from.id);
      try {
        if (store.madeForScratch(from.path)) fs.rmdirSync(from.path);
      } catch {
        /* not empty, or in use: it stays */
      }
    }
    return { meta: m, project: to };
  });
  ipcMain.handle('project:add', async () => {
    const stand = testEnv('KRYPT_PROJECT_PICK');
    if (stand) return store.addProject(stand);
    const r = await dialog.showOpenDialog(win!, { title: 'Open a project folder', properties: ['openDirectory', 'createDirectory'] });
    if (r.canceled || !r.filePaths[0]) return null;
    return store.addProject(r.filePaths[0]);
  });
  ipcMain.handle('scratch:new', () => store.addScratch());
  // The Kip Agent folder: where threads without a project and Kip keep their files. Only the window's own picker moves it.
  const homeView = (): { path: string; kip: string } => ({ path: store.homeDir(), kip: store.project(KIP)!.path });
  ipcMain.handle('home:get', () => homeView());
  ipcMain.handle('home:open', () => {
    fs.mkdirSync(store.homeDir(), { recursive: true });
    void shell.openPath(store.homeDir());
  });
  ipcMain.handle('home:pick', async (e) => {
    if (!win || e.sender !== win.webContents) return homeView();
    const r = await dialog.showOpenDialog(win, { title: 'Where should threads and Kip keep their files?', defaultPath: path.dirname(store.homeDir()), properties: ['openDirectory', 'createDirectory'] });
    if (r.canceled || !r.filePaths[0]) return homeView();
    // The folder itself when it is one of ours, else a Kip Agent folder inside what was picked.
    const at = r.filePaths[0];
    const dir = [APP, ...OLD_APPS].includes(path.basename(at)) ? at : appFolder(at);
    try {
      fs.mkdirSync(dir, { recursive: true });
    } catch (err) {
      watchdog.during(() => dialog.showErrorBox('Kip cannot write to that folder', `Pick another one.\n\n${(err as Error).message}`));
      return homeView();
    }
    store.setHomeDir(dir);
    return homeView();
  });
  ipcMain.handle('scratch:keep', (_e, pid: string) => {
    const latest = store.threads().filter((t) => t.projectId === pid && t.title !== 'New thread').sort((a, b) => b.updatedAt - a.updatedAt)[0];
    return store.keepScratch(String(pid), latest?.title ?? 'Scratch') ?? null;
  });
  ipcMain.handle('project:remove', async (_e, pid: string) => {
    const gone = store.threads().filter((t) => t.projectId === pid);
    // Their turns in one go: one thread at a time is a pass over the whole journal for each.
    journal.forgetAll(gone.map((t) => t.id));
    for (const t of gone) await removeThread(t.id);
    store.removeProject(pid);
    findings.forgetProject(pid);
    // Its automations went with it: the URL listener and the window's list follow.
    automations.syncHooks();
    pushAutomations();
  });
  ipcMain.handle('project:reveal', (_e, pid: string) => {
    const p = store.project(pid);
    if (p) void shell.openPath(p.path);
  });

  // Agent templates. Saving, removing and importing happen here only: the window's own calls.
  ipcMain.handle('templates:save', (_e, raw: unknown) => {
    try {
      const list = templates.save(raw);
      win?.webContents.send('settings:changed', store.settings());
      return { list };
    } catch (e) {
      return { error: (e as Error).message, list: templates.list() };
    }
  });
  ipcMain.handle('templates:remove', (_e, id: string) => {
    const list = templates.remove(String(id));
    win?.webContents.send('settings:changed', store.settings());
    return list;
  });
  ipcMain.handle('templates:text', (_e, id: string) => templates.text(String(id)));
  ipcMain.handle('templates:read', (_e, text: string) => templates.read(String(text ?? '')));
  ipcMain.handle('templates:export', async (_e, id: string) => {
    const t = templates.find(String(id));
    if (!t || !win) return null;
    const dir = testEnv('KRYPT_EXPORT_DIR');
    const r = dir ? { canceled: false, filePath: path.join(dir, templates.fileName(t)) } : await dialog.showSaveDialog(win, { title: 'Export template', defaultPath: templates.fileName(t), filters: [{ name: 'Kip Agent template', extensions: ['json'] }] });
    if (r.canceled || !r.filePath) return null;
    const body = templates.text(t.id);
    return body === null ? null : writePicked(r.filePath, body);
  });
  ipcMain.handle('templates:open', async () => {
    if (!win) return null;
    const r = await dialog.showOpenDialog(win, { title: 'Import a template', properties: ['openFile'], filters: [{ name: 'Kip Agent template', extensions: ['json'] }] });
    if (r.canceled || !r.filePaths[0]) return null;
    return templates.readFile(r.filePaths[0]);
  });
  ipcMain.handle('thread:template', (_e, tid: string, id: string | null) => templates.apply(String(tid), id ? String(id) : null));
  // A Token use preset for one thread, from the window, before its first message: the tool list is fixed from then on.
  ipcMain.handle('thread:preset', (_e, tid: string, id: string | null) => {
    const meta = store.thread(String(tid));
    if (!meta) return 'That thread is gone.';
    if (meta.projectId === KIP || meta.side || meta.crew || meta.reviewOf || meta.reping) return 'This thread keeps the usage it started with.';
    if (store.items(meta.id).some((i) => i.kind === 'user') || runner.isRunning(meta.id)) return "Usage is picked before a thread's first message. Start a new thread to change it.";
    const preset = TOKEN_PRESETS.find((p) => p.id === id)?.id;
    if (id && !preset) return 'No such preset.';
    if (meta.preset === preset) return null;
    const m = store.updateThread(meta.id, { preset });
    if (m) emit({ type: 'meta', threadId: m.id, meta: { ...m } });
    // Whatever was opened ahead of the first message began with the other tool list.
    runner.resetEmpty(meta.id);
    return null;
  });

  async function createThreadIn(pid: string, templateId?: string): Promise<ThreadMeta> {
    // A project whose krypt.json asks for worktree threads gets one.
    const proj = pid !== KIP ? store.project(pid) : undefined;
    let made: ThreadMeta | null = null;
    if (proj && projectfile.read(proj.path)?.newThreads === 'worktree') {
      const r = await worktreeThread(pid, true);
      if (!r.meta) log('warn', `krypt.json worktree: ${r.error}`);
      made = r.meta;
    }
    // A worktree thread takes the agent template too, before anything opens with the default tool list.
    let t = made ?? store.createThread(pid);
    const sharedOut = pid === KIP ? null : spread.pick();
    if (sharedOut) {
      // Whether it starts on Auto goes by the AI it is on now.
      store.updateThread(t.id, { auto: startsOnAuto(store.settings(), store.provider(sharedOut.provider)) || undefined });
      t = setUpThread(t, sharedOut.provider, sharedOut.model, t.mode);
      bus.notice(t.id, 'info', sharedOut.why);
    }
    if (templateId && pid !== KIP) {
      const note = await templates.apply(t.id, String(templateId));
      if (note) bus.notice(t.id, 'info', note);
      return store.thread(t.id) ?? t;
    }
    runner.warm(t.id);
    return t;
  
  }
  ipcMain.handle('thread:create', (_e, pid: string, templateId?: string) => createThreadIn(pid, templateId));

  // Repings (reping.ts): a driver model briefs and judges worker models. Started, carried on and removed here only:
  // a run can name a check command and starts work by itself.
  ipcMain.handle('repings:list', () => reping.list());
  ipcMain.handle('repings:start', async (_e, raw: RepingStart) => {
    const workers = (Array.isArray(raw?.workers) ? raw.workers : []).map((k) => seatOf(String(raw.pid), pickedProvider(String(k))));
    if (workers.length) await askBefore([...workers, seatOf(String(raw.pid), pickedProvider(String(raw.driver ?? '')), { reping: { id: '', role: 'driver' } })]);
    return reping.start(raw);
  });
  ipcMain.handle('repings:pause', (_e, id: string) => reping.pause(String(id), 'You paused it.'));
  ipcMain.handle('repings:resume', (_e, id: string) => reping.resume(String(id)));
  ipcMain.handle('repings:remove', (_e, id: string) => reping.remove(String(id)));

  // Boilerplate (plates.ts). Saving, removing, importing and using a plate happen here only: the window's own calls.
  ipcMain.handle('plates:list', () => plates.list());
  ipcMain.handle('plates:get', (_e, id: string) => plates.get(String(id)));
  ipcMain.handle('plates:save', (_e, raw: unknown) => {
    try {
      return plates.save(raw);
    } catch (e) {
      return { error: (e as Error).message, list: plates.list(), id: '' };
    }
  });
  ipcMain.handle('plates:remove', (_e, id: string) => plates.remove(String(id)));
  // Text for a plate from the person's own files: picked in a file dialog, read here, saved only when they save the plate.
  ipcMain.handle('plates:pick', async (_e, what: 'files' | 'folder') => {
    if (!win) return null;
    const stand = testEnv('KRYPT_PLATE_PICK');
    const r = stand
      ? { canceled: false, filePaths: stand.split('|').filter((p) => fs.existsSync(p) && fs.statSync(p).isDirectory() === (what === 'folder')) }
      : await dialog.showOpenDialog(win, what === 'folder' ? { title: 'Take the text files of a folder', properties: ['openDirectory'] } : { title: 'Add text files', properties: ['openFile', 'multiSelections'] });
    if (r.canceled || !r.filePaths.length) return null;
    return what === 'folder' ? plates.readFolder(r.filePaths[0]) : plates.readFiles(r.filePaths);
  });
  ipcMain.handle('plates:text', (_e, id: string) => plates.text(String(id)));
  ipcMain.handle('plates:read', (_e, text: string) => plates.read(String(text ?? '')));
  ipcMain.handle('plates:export', async (_e, id: string) => {
    const p = plates.get(String(id));
    if (!p || !win) return null;
    const dir = testEnv('KRYPT_EXPORT_DIR');
    const r = dir ? { canceled: false, filePath: path.join(dir, plates.fileName(p)) } : await dialog.showSaveDialog(win, { title: 'Export plate', defaultPath: plates.fileName(p), filters: [{ name: 'Kip Agent plate', extensions: ['json'] }] });
    if (r.canceled || !r.filePath) return null;
    const body = plates.text(p.id);
    return body === null ? null : writePicked(r.filePath, body);
  });
  ipcMain.handle('plates:open', async () => {
    if (!win) return null;
    const r = await dialog.showOpenDialog(win, { title: 'Import a plate', properties: ['openFile'], filters: [{ name: 'Kip Agent plate', extensions: ['json'] }] });
    if (r.canceled || !r.filePaths[0]) return null;
    return plates.readShared(r.filePaths[0]);
  });
  /** The folder a plate's files would go to: the open thread's own folder, or the project's. */
  const plateRoot = (where: PlateWhere): string | null => {
    if ('tid' in where) {
      const t = store.thread(String(where.tid));
      return t && t.projectId !== KIP && !t.side && !t.scan ? cwdOfThread(t.id) ?? null : null;
    }
    const proj = store.project(String(where.pid));
    return proj && !proj.scan ? proj.path : null;
  };
  const blanksIn = (v: unknown): Record<string, string> => Object.fromEntries(Object.entries(v && typeof v === 'object' ? (v as Record<string, unknown>) : {}).slice(0, 40).map(([k, x]) => [String(k), String(x ?? '')]));
  ipcMain.handle('plates:preview', (_e, id: string, where: PlateWhere, values: unknown) => {
    const p = plates.get(String(id));
    const root = where && typeof where === 'object' ? plateRoot(where) : null;
    return p && root ? plates.preview(root, p, blanksIn(values)) : [];
  });
  // Use a plate: its message comes back for the message box (nothing is sent), and its files are written when the
  // person left that ticked. A file already there is kept unless its name is in `replace`.
  ipcMain.handle('plates:use', async (_e, id: string, where: PlateWhere, values: unknown, replace: unknown, writeFiles: boolean): Promise<PlateUsed> => {
    const p = plates.get(String(id));
    if (!p || !where || typeof where !== 'object') return { error: 'That plate is gone.' };
    const v = blanksIn(values);
    let root = plateRoot(where);
    if (!root) return { error: 'tid' in where ? 'That thread has no folder to write to.' : 'That project is gone.' };
    let meta: ThreadMeta | undefined;
    try {
      if ('pid' in where && where.thread) {
        meta = await createThreadIn(String(where.pid), p.agent && templates.find(p.agent) ? p.agent : undefined);
        // A project that gives each thread its own worktree: the files go where the thread works.
        root = cwdOfThread(meta.id) ?? root;
      }
      const files = writeFiles && p.files?.length ? plates.writeInto(root, p, v, Array.isArray(replace) ? replace.map(String).slice(0, 200) : []) : undefined;
      return { ...(meta ? { meta } : {}), body: plates.body(p, v), ...(files ? { files } : {}) };
    } catch (e) {
      return { ...(meta ? { meta } : {}), error: (e as Error).message.split('\n')[0] };
    }
  });
  // A thread from an issue (issues.ts): the window sends what the person typed, main reads the issue with their own
  // token. The thread is made only once the issue was read. Nothing is sent to the agent here.
  ipcMain.handle('issue:preview', async (_e, pid: string, input: string) => {
    try {
      if (!store.settings().issueThreads) throw new Error('Turn on Issue threads in Plugins first.');
      return { preview: (await issues.read(String(pid), String(input))).preview, error: null };
    } catch (e) {
      return { preview: null, error: (e as Error).message };
    }
  });
  ipcMain.handle('issue:start', async (_e, pid: string, input: string) => {
    try {
      if (!store.settings().issueThreads) throw new Error('Turn on Issue threads in Plugins first.');
      if (pid === KIP || !store.project(String(pid))) throw new Error('Pick a project for the thread.');
      const got = await issues.read(String(pid), String(input));
      const t = await createThreadIn(String(pid));
      return { meta: issues.attach(t.id, got) ?? t, error: null };
    } catch (e) {
      return { meta: null, error: (e as Error).message };
    }
  });
  ipcMain.handle('issue:open', (_e, tid: string) => {
    const url = store.thread(String(tid))?.issue?.url;
    if (url && /^https:\/\//.test(url)) void openExternal(url);
  });
  // "Close it when this merges?", answered in the Changes panel. null is not answered yet (the window asks).
  ipcMain.handle('issue:closing', (_e, tid: string) => issues.closing(String(tid)));
  ipcMain.handle('issue:setClose', (_e, tid: string, close: boolean | null) => {
    issues.setClose(String(tid), typeof close === 'boolean' ? close : null);
    return issues.closing(String(tid));
  });
  ipcMain.handle('linear:state', () => issues.linearState());
  ipcMain.handle('linear:setKey', (_e, v: string | null) => issues.setLinearKey(typeof v === 'string' ? v : null));
  ipcMain.handle('thread:remove', (_e, tid: string) => removeThread(tid));
  removeFromApp = removeThread;
  // The usage scan (electron/scan.ts): started, stopped, applied and put back only from the window.
  ipcMain.handle('scan:state', () => scan.state());
  // What the window sends is read field by field: only names, checked against what is connected.
  const scanTargets = (v: unknown): ScanTarget[] => (Array.isArray(v) ? v : []).filter((t) => typeof t?.provider === 'string').map((t) => ({ provider: t.provider, model: typeof t.model === 'string' ? t.model : '' }));
  const names = (v: unknown): string[] => (Array.isArray(v) ? v : []).filter((x): x is string => typeof x === 'string');
  ipcMain.handle('scan:estimate', (_e, targets: unknown) => scan.estimate(scanTargets(targets)));
  ipcMain.handle('scan:start', (_e, o: { targets?: unknown; size?: unknown; apply?: unknown }) =>
    scan.start({ targets: scanTargets(o?.targets), size: o?.size === 'full' || o?.size === 'deep' ? o.size : 'quick', apply: o?.apply !== false }),
  );
  ipcMain.handle('scan:stop', async () => {
    await scan.stop();
    return scan.state();
  });
  ipcMain.handle('scan:undo', (_e, key: string) => scan.undo(String(key)));
  ipcMain.handle('scan:apply', (_e, key: string) => scan.applyOne(String(key)));
  ipcMain.handle('scan:clear', (_e, key: string) => scan.clear(String(key)));
  ipcMain.handle('scan:suggest', async () => {
    // A first start asks who is signed in to Claude only after a while: without the answer its models were offered to everyone.
    if (store.settings().claudeOut === undefined) await runner.account().catch(() => undefined);
    return scan.suggest();
  });
  ipcMain.handle('scan:findEstimate', (_e, keys: unknown) => scan.findEstimate(names(keys)));
  ipcMain.handle('scan:findStart', (_e, keys: unknown) => scan.findStart(names(keys)));
  ipcMain.handle('scan:findApply', () => scan.findApply());
  ipcMain.handle('scan:findUndo', () => scan.findUndo());
  async function removeThread(tid: string): Promise<string | undefined> {
    const t = store.thread(tid);
    if (!t) return undefined;
    runner.forgetThread(tid);
    journal.forget(tid);
    kipwork.forget(tid);
    crew.forget(tid);
    stops.delete(tid);
    movedOn.delete(tid);
    unattended.delete(tid);
    unwatched.delete(tid);
    attachments.removeThread(tid);
    if (t.sideId) runner.dropSide(t.sideId);
    const proj = store.project(t.projectId);
    let note: string | undefined;
    // A fork shares its parent's worktree: the folder goes only with the last thread in it.
    const shared = !!t.worktree && store.threads().some((x) => x.id !== tid && x.worktree?.path === t.worktree!.path);
    // Gone before the worktree's teardown and removal are awaited: a held automation run, PR Watch or the queue
    // sending meanwhile finds no thread, instead of opening a session nothing would ever close.
    store.removeThread(tid);
    automations.onThreadRemoved(tid);
    if (t.worktree && proj && !shared && fs.existsSync(t.worktree.path)) {
      terminal.kill(t.worktree.path);
      const { path: at, branch, first } = t.worktree;
      // Only a clean worktree goes; one with uncommitted work, or with the only copy of files git ignores, stays on disk, with its branch.
      let why = (await git.isClean(at)) ? (await settle.leaving(at, proj.path)).why : 'has uncommitted changes';
      if (!why) {
        await teardownWorktree(t);
        // Asked again: the teardown may have written files.
        const last = await settle.leaving(at, proj.path);
        why = last.why || ((await git.binBuilt(at, last.bin, (abs) => shell.trashItem(abs))) ? '' : 'has build output that would not go to the recycle bin');
      }
      if (!why) {
        // Its branch goes with it when it holds nothing of its own: only one the app made, never one the person named.
        const own = first ?? branch;
        const r = await git.removeWorktree(proj.path, at, own.startsWith('krypt/') ? own : undefined);
        if (!r.ok) {
          log('warn', `kept worktree ${at}: ${r.message}`);
          why = `could not be removed (${r.message.split('\n')[0]})`;
        }
      }
      if (why) note = `Kept the worktree, because it ${why}: ${at} (branch ${branch}). Once you are done with it, delete it with git worktree remove --force.`;
    }
    // A scratch chat's last thread takes its project with it, and its folder goes to the bin (only a folder the app made).
    if (proj?.scratch && !store.threads().some((x) => x.projectId === proj.id)) {
      store.removeProject(proj.id);
      if (store.madeForScratch(proj.path) && fs.existsSync(proj.path)) void binned(proj.path);
    }
    review.onThreadRemoved(tid);
    goal.onThreadRemoved(tid);
    learn.onThreadRemoved(tid);
    reping.onThreadRemoved(tid);
    hooks.onThreadRemoved(tid);
    verify.onThreadRemoved(tid);
    desktop.onThreadRemoved(tid);
    pane.drop(tid);
    trim.drop(tid);
    vphone.endRun(tid);
    android.drop(tid);
    imagegen.endRun(tid);
    docker.endRun(tid);
    secretask.cancel(tid);
    secretask.endRun(tid);
    databases.endRun(tid);
    hubproxy.endRun(tid);
    codesearch.endRun(tid);
    trim.endRun(tid);
    look.endRun(tid);
    kryptpay.endRun(tid);
    recording.drop(tid);
    share.stop(tid);
    memory.onThreadRemoved(tid);
    return note;
  }
  ipcMain.handle('thread:createWorktree', async (_e, pid: string) => {
    const r = await worktreeThread(pid, true);
    if (r.meta) runner.warm(r.meta.id);
    return r;
  });
  ipcMain.handle('threads:search', (_e, q: string) => search.search(q));
  ipcMain.on('threads:searchReady', search.ready);
  ipcMain.handle('thread:pin', (_e, tid: string, pinned: boolean) => {
    const m = store.updateThread(tid, { pinned });
    dock.push();
    return m;
  });
  // The window's one way to organise a thread: its sidebar folder, a snooze, read or unread. Only these three
  // fields, each checked here; nothing else in a thread's meta can be set from the window this way.
  ipcMain.handle('thread:organise', (_e, tid: string, raw: ThreadOrganise) => {
    const t = store.thread(String(tid));
    if (!t || !raw || typeof raw !== 'object') return undefined;
    const patch: Partial<ThreadMeta> = {};
    if ('folder' in raw && t.projectId !== KIP && !t.side) {
      patch.folder = (typeof raw.folder === 'string' ? raw.folder.replace(/\s+/g, ' ').trim().slice(0, 60) : '') || undefined;
    }
    if ('snoozeUntil' in raw) {
      // A time ahead, at most a year away. Anything else wakes the thread.
      const until = typeof raw.snoozeUntil === 'number' ? Math.round(raw.snoozeUntil) : NaN;
      patch.snoozeUntil = Number.isFinite(until) && until > Date.now() && until < Date.now() + 366 * 86_400_000 ? until : undefined;
    }
    if ('unread' in raw) patch.unread = raw.unread === true ? true : undefined;
    if (!Object.keys(patch).length) return { ...t };
    const m = store.updateThread(t.id, patch);
    if (m) emit({ type: 'meta', threadId: m.id, meta: { ...m } });
    return m ? { ...m } : undefined;
  });
  // Compare results: checks, files and gathering, from the window only (the command is the person's own).
  ipcMain.handle('prompt:check', (_e, tid: string, text: string) => promptcheck.check(String(tid), String(text ?? '')));
  ipcMain.handle('thread:taskStop', (_e, tid: string, taskId: string) => runner.stopTask(String(tid), String(taskId)));
  ipcMain.handle('thread:taskOutput', async (_e, tid: string, taskId: string) => (await runner.taskOutput(String(tid), String(taskId))) ?? acp.taskOutput(String(tid), String(taskId)));
  ipcMain.handle('prompt:next', (_e, tid: string, resultId: string) => promptcheck.suggestNext(String(tid), String(resultId)));
  ipcMain.handle('compare:files', (_e, setId: string) => compareset.files(String(setId)));
  ipcMain.handle('compare:diff', (_e, setId: string, tid: string, file: string) => compareset.fileDiff(String(setId), String(tid), String(file)));
  ipcMain.handle('compare:check', (_e, setId: string, tid: string, command: string) => compareset.check(String(setId), String(tid), String(command)));
  ipcMain.handle('compare:stop', (_e, setId: string) => compareset.stopChecks(String(setId)));
  ipcMain.handle('compare:gather', (_e, setId: string, into: string, picks: Record<string, string>) => {
    const clean: Record<string, string> = {};
    for (const [k, v] of Object.entries(picks && typeof picks === 'object' ? picks : {})) if (typeof v === 'string') clean[String(k)] = v;
    return compareset.gather(String(setId), String(into), clean);
  });
  ipcMain.handle('compare:undo', (_e, setId: string) => compareset.undo(String(setId)));
  ipcMain.handle('threads:compare', async (_e, tid: string, text: string, picks: string[], atts?: OutgoingAttachment[]): Promise<CompareResult> => {
    try {
      return await compareThreads(String(tid), text, picks, Array.isArray(atts) ? atts : []);
    } catch (e) {
      return { metas: [], errors: [(e as Error).message] };
    }
  });
  ipcMain.handle('thread:rewind', async (_e, tid: string, itemId: string, what: 'both' | 'chat' | 'files') => {
    try {
      const message = await runner.rewind(tid, itemId, what);
      // A cut-off turn is always the thread's last one, so it went with the messages: there is nothing to carry on.
      const cut = what === 'files' ? [] : journal.interruptedOf(tid);
      if (cut.length) {
        journal.seen(cut);
        pushCutOff();
      }
      return { ok: true, message };
    } catch (e) {
      return { ok: false, message: (e as Error).message };
    }
  });
  ipcMain.handle('thread:fork', async (_e, tid: string, resultItemId?: string) => {
    try {
      return { meta: await runner.fork(tid, resultItemId), error: null };
    } catch (e) {
      return { meta: null, error: (e as Error).message };
    }
  });
  ipcMain.handle('thread:files', (_e, tid: string) => {
    const t = store.thread(tid);
    const cwd = t && runner.cwdOf(t);
    return cwd ? files.list(cwd) : [];
  });
  ipcMain.handle('attach:pick', async () => {
    const r = await dialog.showOpenDialog(win!, { title: 'Attach files', properties: ['openFile', 'multiSelections'] });
    if (r.canceled) return [];
    return r.filePaths.map((p) => ({ name: path.basename(p), path: p, mime: attachments.mimeOf(p) }));
  });
  // Kip's name is his own.
  ipcMain.handle('thread:rename', (_e, tid: string, title: string) => store.thread(tid)?.projectId === KIP ? store.thread(tid) : store.updateThread(tid, { title: title.trim().slice(0, 120) || 'Untitled' }));
  ipcMain.handle('thread:load', (_e, tid: string) => threadView(tid));
  ipcMain.handle('project:runs', (_e, tid: string) => askProjectRuns([store.thread(tid)], tid));
  typed = sendTyped;
  async function sendTyped(tid: string, text: string, atts?: OutgoingAttachment[], how?: 'queue' | 'steer'): Promise<void> {
    // Asked once the message is in the thread, before the agent opens (askWhenIn above).
    const first = !runner.isRunning(tid);
    if (first) askWhenIn.add(tid);
    // The person is at it themselves now: the limits for unwatched work come off.
    handsOn(tid);
    hooks.personSpoke(tid);
    verify.personSpoke(tid);
    // Instruction check (Plugins): once per project, after the message is in the thread.
    setTimeout(() => instrTell(tid), 1200);
    try {
      await queue.submit(tid, text, atts ?? [], how === 'steer' || how === 'queue' ? how : store.settings().followUp);
      // After it: what its team had to hold back goes behind the person's own words.
      crew.heard(tid);
      if (text.trim() || atts?.length) prompts.sent();
    } finally {
      // Not one that queued behind this one: its question may still be to come.
      if (first) askWhenIn.delete(tid);
    }
  }
  // The person types in a thread: its agent opens while they write (runner.ahead). Only for what is typed in the main window.
  ipcMain.on('thread:typing', (e, tid: unknown) => {
    if (typeof tid === 'string' && e.sender === win?.webContents) runner.ahead(tid);
  });
  ipcMain.handle('thread:send', (_e, tid: string, text: string, atts?: OutgoingAttachment[], how?: 'queue' | 'steer') => sendTyped(tid, text, atts, how));
  // Stop, for a thread that is not running: without the rest a teammate's next answer would start it again.
  ipcMain.handle('thread:cancelWait', (_e, tid: string) => {
    personStops(tid, 'You stopped it.', 'You stopped one of its threads.');
    runner.cancelWait(tid, true);
  });
  // Which AI a thread carries on with: only the person's press in the main window says so.
  const inWindow = (e: Electron.IpcMainInvokeEvent): boolean => e.sender === win?.webContents;
  ipcMain.handle('share:choices', (e) => (inWindow(e) ? spread.choices() : []));
  ipcMain.handle('thread:moveChoices', (e, tid: string) => (inWindow(e) ? runner.moveChoices(String(tid)) : []));
  ipcMain.handle('thread:moveOn', (e, tid: string, key: string) => {
    if (!inWindow(e)) return ONLY_WINDOW;
    crew.cleared(String(tid));
    return runner.moveOn(String(tid), String(key));
  });
  ipcMain.handle('thread:carryOn', (e, tid: string) => {
    if (!inWindow(e)) return ONLY_WINDOW;
    crew.cleared(String(tid));
    return runner.carryOnNow(String(tid));
  });
  ipcMain.handle('thread:goBack', (e, tid: string) => (inWindow(e) ? runner.goBack(String(tid)) : ONLY_WINDOW));
  ipcMain.handle('thread:bigger', async (e, raw: string) => {
    if (!inWindow(e)) return ONLY_WINDOW;
    const tid = String(raw);
    const no = route.bigger(tid);
    if (no) return no;
    handsOn(tid);
    crew.cleared(tid);
    try {
      if (store.thread(tid)?.settledAt) await settle.unsettle(tid);
      // Idle: at once, past a paused queue. The person pressed for this one, not for what waits there.
      if (runner.isRunning(tid)) await queue.submit(tid, BIGGER, [], 'queue', true);
      else await runner.send(tid, BIGGER, [], { machine: true });
      return null;
    } catch (err) {
      return (err as Error).message;
    }
  });
  ipcMain.handle('queue:update', (_e, tid: string, id: string, text: string) => queue.update(tid, id, text));
  ipcMain.handle('queue:editing', (_e, tid: string, id: string | null) => queue.editing(String(tid), typeof id === 'string' ? id : null));
  ipcMain.handle('queue:remove', (_e, tid: string, id: string) => queue.remove(tid, id));
  ipcMain.handle('queue:steer', (_e, tid: string, id: string) => steerNow(tid, id));
  ipcMain.handle('queue:resume', (_e, tid: string) => resumeQueue(tid));
  ipcMain.handle('thread:side', async (_e, tid: string) => {
    try {
      return { meta: await runner.side(tid), error: null };
    } catch (e) {
      return { meta: null, error: (e as Error).message };
    }
  });
  ipcMain.handle('thread:sideDrop', (_e, sid: string) => runner.dropSide(sid));
  ipcMain.handle('thread:settle', async (_e, tid: string) => {
    try {
      return { ok: true, message: await settle.settle(tid) };
    } catch (e) {
      return { ok: false, message: (e as Error).message };
    }
  });
  ipcMain.handle('thread:unsettle', (_e, tid: string) => settle.unsettle(tid));
  ipcMain.handle('pr:watch', async (_e, tid: string, on: boolean) => {
    try {
      return { pr: await prwatch.setWatch(tid, on), error: null };
    } catch (e) {
      return { pr: store.thread(tid)?.pr ?? null, error: (e as Error).message };
    }
  });
  ipcMain.handle('pr:check', async (_e, tid: string) => {
    try {
      const pr = store.thread(tid)?.pr ? await prwatch.check(tid) : await prwatch.find(tid);
      return { pr, error: pr ? null : 'No pull request for this branch yet.' };
    } catch (e) {
      return { pr: store.thread(tid)?.pr ?? null, error: (e as Error).message };
    }
  });
  // The Pull request view. GitHub is read in main: the window gets what to show, never the token.
  ipcMain.handle('pr:details', async (_e, tid: string) => {
    try {
      return { details: await prwatch.details(tid), error: null };
    } catch (e) {
      return { details: null, error: (e as Error).message };
    }
  });
  // "Ask the agent": the window names reviews and comments by id; prwatch reads their text again and fences it.
  ipcMain.handle('pr:ask', async (_e, tid: string, noteIds: unknown) => {
    try {
      const ids = Array.isArray(noteIds) ? noteIds.filter((x): x is string => typeof x === 'string').slice(0, 300) : [];
      return { ...(await prwatch.ask(tid, ids)), error: null };
    } catch (e) {
      return { asked: 0, left: 0, error: (e as Error).message };
    }
  });
  ipcMain.handle('servers:list', () => servers.list());
  ipcMain.handle('servers:stop', (_e, pid: number) => servers.stop(pid));
  // The agents held open right now, with the memory each one's process tree takes (Settings, Token use).
  ipcMain.handle('agents:open', async (): Promise<OpenAgent[]> => {
    const roots = runner.agentPids();
    const mem = await servers.agentMemory([...roots.keys()]);
    return [...roots]
      .map(([pid, tid]) => ({ tid, thread: store.thread(tid)?.title || 'Untitled', running: runner.isRunning(tid), background: runner.backgroundWork(tid), mb: mem.get(pid)?.mb ?? null, procs: mem.get(pid)?.procs ?? 1 }))
      .sort((a, b) => (b.mb ?? 0) - (a.mb ?? 0));
  });
  ipcMain.handle('agents:closeIdle', () => runner.closeIdle());
  ipcMain.handle('agents:close', (_e, tid: string) => (typeof tid === 'string' ? runner.closeOne(tid) : false));
  ipcMain.handle('agents:lowMem', () => runner.lowMem());
  const halt = (tid: string): Promise<void> => {
    // Stop means stop: the goal waits until the person carries on.
    personStops(tid, 'You stopped it.', 'You stopped one of its threads.');
    verify.stop(tid);
    desktop.release('The person stopped the thread.', tid);
    automations.byPerson(tid);
    return runner.interrupt(tid);
  };
  haltByPerson = halt;
  ipcMain.handle('thread:interrupt', (_e, tid: string) => halt(tid));
  // A thread's goal. Only the person sets one, here or at their terminal: its check is a command.
  const setGoal = async (tid: string, g: { text: string; check?: string; attempts?: number }): Promise<string | null> => {
    if (!runner.isRunning(tid)) await askBefore([store.thread(tid)]);
    handsOn(tid);
    crew.cleared(tid);
    const no = await goal.set(tid, g);
    // The person started it: a queue they had paused would hold the goal's own message forever.
    if (!no) queue.resume(tid);
    return no;
  };
  ipcMain.handle('goal:set', (_e, tid: string, g: { text: string; check?: string; attempts?: number }) => setGoal(tid, g));
  ipcMain.handle('goal:pause', (_e, tid: string) => goal.pause(tid));
  const resumeGoal = async (tid: string): Promise<string | null> => {
    handsOn(tid);
    crew.cleared(tid);
    const no = await goal.resume(tid);
    if (!no) queue.resume(tid);
    return no;
  };
  ipcMain.handle('goal:resume', (_e, tid: string) => resumeGoal(tid));
  // A project's checks. Only the window sets them: each is a command.
  const folderOf = (pid: string): string | undefined => store.project(pid)?.path;
  ipcMain.handle('checks:get', (_e, pid: string) => ({ now: store.settings().checks?.[String(pid)] ?? null, found: folderOf(String(pid)) ? verify.detect(folderOf(String(pid))!) : [] }));
  ipcMain.handle('checks:set', (_e, pid: string, raw: unknown) => {
    const id = String(pid);
    if (!store.project(id)) return store.settings();
    const s = store.saveSettings({ checks: { ...(store.settings().checks ?? {}), [id]: verify.clean(raw) } });
    verify.answered(id);
    win?.webContents.send('settings:changed', s);
    return s;
  });
  ipcMain.handle('checks:stop', (_e, tid: string) => verify.stop(String(tid)));
  // How the models did on the person's own checked work, and what a message like this has cost. The journal only, no model.
  const TASK_DAYS = 90 * 86_400_000;
  ipcMain.handle('work:scores', (_e, o: { project?: string; kind?: WorkKind }) => scoresOf(journal.tasks(Date.now() - TASK_DAYS), { project: o?.project || undefined, kind: o?.kind || undefined }));
  ipcMain.handle('work:guess', (_e, tid: string, text: string) => {
    const t = store.thread(String(tid));
    if (!t || store.settings().costGuess === false) return null;
    return guessOf(journal.tasks(Date.now() - TASK_DAYS), { project: t.projectId, key: route.wants(t) ? undefined : `${t.provider ?? 'claude'}::${t.model}`, kind: kindOf(String(text ?? '')) });
  });
  ipcMain.handle('goal:clear', (_e, tid: string) => goal.clear(tid));
  ipcMain.handle('thread:decide', (e, tid: string, itemId: string, d: Decision) => decideAny(tid, itemId, d, e.sender === island.window()?.webContents ? 'island' : e.sender === dock.window()?.webContents ? 'dock' : e.sender === float.window()?.webContents ? 'float' : e.sender === center.window()?.webContents ? 'center' : 'app'));
  ipcMain.handle('thread:mode', (_e, tid: string, mode: string) => runner.setMode(tid, mode));
  ipcMain.handle('thread:option', (_e, tid: string, configId: string, value: string) => runner.setOption(tid, configId, value));
  ipcMain.handle('thread:provider', (_e, tid: string, pid: string, model: string) => {
    try {
      runner.setProvider(tid, pid, model);
      return null;
    } catch (e) {
      return (e as Error).message;
    }
  });
  ipcMain.handle('thread:mcp', (_e, tid: string) => runner.mcpStatus(tid));
  ipcMain.handle('thread:model', (_e, tid: string, model: string) => runner.setModel(tid, model));
  ipcMain.handle('thread:effort', (_e, tid: string, effort: Effort) => runner.setEffort(tid, effort));
  // The window only: no automation, Kip, phone or CLI route to it.
  ipcMain.handle('thread:ultra', (_e, tid: string, on: boolean) => runner.setUltra(tid, on === true));
  ipcMain.handle('thread:auto', (_e, tid: string, on: boolean) => runner.setAuto(tid, !!on));
  ipcMain.handle('route:preview', (_e, text: string) => route.preview(String(text ?? '').slice(0, 20_000)));
  // Token use: the skills a thread could see, and whether PowerShell can go.
  ipcMain.handle('skills:list', (_e, fresh?: boolean) => runner.listSkills(!!fresh));
  // Skill files: made, changed, imported and removed only from the window. A skill is instructions an agent follows.
  ipcMain.handle('skills:files', () => [...skillfiles.list(), ...agentkit.elsewhere().map((s) => ({ name: s.name, description: s.description, where: `agent:${s.from}`, label: s.from, dir: s.dir, bytes: 0, from: s.from }))]);
  ipcMain.handle('skills:read', (_e, where: string, name: string) => skillfiles.read(String(where ?? ''), String(name ?? '')));
  ipcMain.handle('skills:save', (_e, s: { where: string; name: string; description: string; body: string; fresh?: boolean }) => skillfiles.save(s ?? ({} as never)));
  ipcMain.handle('skills:remove', async (_e, where: string, name: string) => {
    const dir = skillfiles.removable(String(where ?? ''), String(name ?? ''));
    if (!dir) return 'That skill is not one of yours to remove.';
    try {
      // To the bin, so a slip can be undone.
      await shell.trashItem(dir);
      return null;
    } catch (e) {
      return `Could not remove it: ${(e as Error).message}`;
    }
  });
  ipcMain.handle('skills:reveal', (_e, where: string, name: string) => {
    const dir = skillfiles.removable(String(where ?? ''), String(name ?? ''));
    if (dir) void shell.openPath(dir);
  });
  ipcMain.handle('skills:import', async (_e, where: string) => {
    if (!win) return null;
    const dir = testEnv('KRYPT_SKILL_IMPORT');
    const r = dir ? { canceled: false, filePaths: [dir] } : await dialog.showOpenDialog(win, { title: 'Import a skill folder', properties: ['openDirectory'] });
    if (r.canceled || !r.filePaths[0]) return null;
    return skillfiles.importFrom(r.filePaths[0], String(where ?? ''));
  });
  ipcMain.handle('claude:account', () => runner.account());
  // A turn's receipt, or a thread's: read from the usage records, no model called.
  ipcMain.handle('usage:receipt', (_e, tid: string, rid?: string) => {
    const id = typeof rid === 'string' && rid ? rid : undefined;
    const r = usage.receipt(String(tid ?? ''), id);
    if (!r || !id) return r;
    const items = store.items(String(tid));
    const end = items.findIndex((i) => i.id === id);
    let from = end - 1;
    while (from >= 0 && items[from].kind !== 'result') from--;
    return end < 0 ? r : { ...r, waste: wasteOf(items.slice(from + 1, end)) };
  });
  // Sign in to Claude from the window: Claude Code's own `auth login`, in a terminal the window shows. Started
  // by the person only. The app sees none of it: Claude Code keeps the sign-in where it always does.
  // KRYPT_CLAUDE_LOGIN_TEST (development builds) names a script that stands in, run with the `node` on the PATH:
  // Electron's own program is not a console program on Windows, so in a terminal it prints and reads nothing.
  let loginNo = 0;
  ipcMain.handle('claude:signIn', (_e, cols: number, rows: number, how?: 'console') => {
    const fake = testEnv('KRYPT_CLAUDE_LOGIN_TEST');
    const exe = runner.claudeExecutable();
    if (!fake && !exe) return { key: null, message: 'The built-in engine (Claude Code) was not found. Pick a build in Settings, General.' };
    for (const { key } of terminal.pids()) if (key.startsWith('claude:login:')) terminal.kill(key);
    const key = `claude:login:${++loginNo}`;
    const args = ['auth', 'login', ...(how === 'console' ? ['--console'] : [])];
    try {
      terminal.open(key, os.homedir(), Number(cols) || 80, Number(rows) || 20, {}, fake ? { file: process.platform === 'win32' ? 'node.exe' : 'node', args: [fake, ...args] } : { file: exe!, args });
      return { key, message: '' };
    } catch (e) {
      return { key: null, message: `Could not start the sign-in: ${(e as Error).message}` };
    }
  });
  // The Paste button: the clipboard goes from main straight into the sign-in, and only into it.
  ipcMain.on('claude:signInPaste', (_e, key: string) => {
    if (typeof key !== 'string' || !key.startsWith('claude:login:')) return;
    void Promise.resolve(clipboard.readText())
      .then((raw) => {
        const text = String(raw ?? '').replace(/[\r\n]+/g, '').slice(0, 4000);
        if (text) terminal.write(key, text);
      })
      .catch(() => undefined);
  });
  // The sign-in window closed, or its program ended: stop it if it still runs and look at the account again.
  ipcMain.handle('claude:signInEnd', async (_e, key: string, finished?: boolean) => {
    if (typeof key === 'string' && key.startsWith('claude:login:')) terminal.kill(key);
    const a = await runner.account();
    // Sessions opened while signed out start again, so the next message uses the sign-in.
    if (a.signedIn && finished) runner.restartAll();
    return a;
  });
  // An agent's program fetched by the app (OpenCode): only the window's buttons look for one or fetch one.
  ipcMain.handle('agentprogram:state', (_e, pid: string) => agentprogram.state(String(pid)));
  ipcMain.handle('agentprogram:check', (_e, pid: string) => agentprogram.check(String(pid)));
  ipcMain.handle('agentprogram:get', (_e, pid: string) => agentprogram.get(String(pid)));
  ipcMain.handle('agentprogram:cancel', (_e, pid: string) => agentprogram.cancel(String(pid)));
  ipcMain.handle('agentprogram:remove', (_e, pid: string) => {
    // Threads on the app's copy are closed first, so its file can go; their next message starts the command on PATH.
    for (const t of store.threads().filter((t) => t.provider === pid || (pid === 'node' && store.provider(t.provider ?? '')?.command === 'npx'))) acp.close(t.id);
    return agentprogram.remove(String(pid));
  });
  ipcMain.handle('updates:state', () => updates.current());
  ipcMain.handle('updates:check', () => updates.check(true));
  ipcMain.handle('updates:download', () => updates.download());
  ipcMain.handle('updates:install', () => updates.install());
  ipcMain.handle('shell:gitBash', () => runner.gitBash());

  ipcMain.handle('git:status', async (_e, tid: string) => {
    const cwd = cwdOfThread(tid);
    if (!cwd || !fs.existsSync(cwd)) return { isRepo: false, branch: '', files: [], error: 'The folder is gone.' };
    let empty = false;
    try {
      // What git, macOS and Windows put in a folder by themselves is not the person's work.
      empty = fs.readdirSync(cwd).every((f) => ['.git', '.DS_Store', 'desktop.ini'].includes(f));
    } catch {
      /* not readable: say nothing about it */
    }
    return { ...(await git.status(cwd)), ...(empty ? { empty } : {}) };
  });
  ipcMain.handle('git:scope', (_e, tid: string, which: DiffScope) => scopeOf(tid, which));
  ipcMain.handle('git:scopeDiff', (_e, tid: string, which: DiffScope, file: string, status: string) => scopeDiffOf(tid, which, file, status));
  // Review changes: a read-only second look, whose findings come back as comments on the diff.
  const startReview = async (tid: string, which: DiffScope): Promise<Awaited<ReturnType<typeof review.start>>> => {
    // The reviewer may be on another agent than the thread (reviewer below picks the same way).
    const t = store.thread(tid);
    const other = store.settings().review?.model ? pickedProvider(store.settings().review!.model!) : undefined;
    if (t) await askBefore([{ ...t, provider: other && store.provider(other)?.enabled ? other : t.provider }]);
    return review.start(tid, which === 'turn' || which === 'branch' ? which : 'uncommitted');
  };
  ipcMain.handle('review:start', (_e, tid: string, which: DiffScope) => startReview(tid, which));
  cliwork.init({
    setGoal,
    resumeGoal,
    review: startReview,
    compare: (tid, text, picks) => compareThreads(tid, text, picks, []),
    say: (tid, text) => typed(tid, text),
    run: (aid) => runByHand(aid, 'manual'),
    moved: pushAutomations,
    remove: removeThread,
  });
  const noFolder = { ok: false, message: 'The folder is gone.' };
  ipcMain.handle('git:branches', (_e, tid: string) => {
    const cwd = cwdOfThread(tid);
    return cwd ? git.branches(cwd) : { current: '', list: [] };
  });
  ipcMain.handle('git:checkout', (_e, tid: string, branch: string, create: boolean) => {
    if (runner.isRunning(tid)) return { ok: false, message: 'Stop the agent before switching branches.' };
    const cwd = cwdOfThread(tid);
    return cwd ? git.checkout(cwd, branch, create) : noFolder;
  });
  // The files ticked in the Changes panel, when not all of them: names as git listed them.
  const pickedFiles = (files: unknown): string[] | undefined => (Array.isArray(files) ? files.filter((f): f is string => typeof f === 'string' && !!f) : undefined);
  ipcMain.handle('git:commit', (_e, tid: string, message: string, files?: string[]) => {
    const cwd = cwdOfThread(tid);
    return cwd ? git.commit(cwd, String(message ?? ''), pickedFiles(files)) : noFolder;
  });
  // Put one file back, asked by the person here or in their terminal: to the last commit (Uncommitted) or to the start of the last turn.
  ipcMain.handle('git:discard', (_e, tid: string, which: DiffScope, file: string) => putBack(tid, which, file));
  ipcMain.handle('git:init', (_e, tid: string) => {
    const cwd = cwdOfThread(tid);
    return cwd ? git.init(cwd) : noFolder;
  });
  ipcMain.handle('git:push', (_e, tid: string) => {
    const cwd = cwdOfThread(tid);
    return cwd ? git.push(cwd) : noFolder;
  });
  ipcMain.handle('git:pr', async (_e, tid: string) => {
    const cwd = cwdOfThread(tid);
    if (!cwd) return noFolder;
    const stay = await git.needsBranch(cwd);
    if (stay) return { ok: false, message: stay };
    // Filled in by the text model when it answers in time; the plain page otherwise.
    const written = await Promise.race([runner.prText(tid).catch(() => null), new Promise<null>((r) => setTimeout(() => r(null), 30_000))]);
    const text = await issues.withMention(tid, cwd, written);
    const r = await git.pullRequestUrl(cwd, text?.title ? text : undefined);
    if (r.ok && r.url) void openExternal(r.url);
    return r;
  });
  // Commit what is there, push, and open the pull request: one press. Each step reports itself if it is the one that fails.
  ipcMain.handle('git:ship', async (_e, tid: string, message: string, draft: boolean, files?: string[]) => {
    const cwd = cwdOfThread(tid);
    if (!cwd) return noFolder;
    const st = await git.status(cwd);
    if (!st.isRepo) return { ok: false, message: st.error || 'This folder is not a git repository.' };
    // Before anything is committed or pushed: from main itself this would put unreviewed work live, with no pull request to show for it.
    const stay = await git.needsBranch(cwd);
    if (stay) return { ok: false, message: stay };
    const did: string[] = [];
    // With files ticked, only those are committed; with none ticked, nothing is and the branch is pushed as it stands.
    const only = pickedFiles(files);
    if (st.files.length && (!only || only.length)) {
      const msg = message.trim() || (await runner.commitMessage(tid, only).catch(() => ''));
      if (!msg) return { ok: false, message: 'Write a commit message first.' };
      const c = await git.commit(cwd, msg, only);
      if (!c.ok) return { ok: false, message: `Commit failed: ${c.message}` };
      did.push('committed');
    }
    const p = await git.push(cwd);
    if (!p.ok) return { ok: false, message: `${did.length ? 'Committed, but the push failed' : 'Push failed'}: ${p.message}` };
    did.push('pushed');
    const r = await openPull(tid, cwd, !!draft);
    return { ok: r.ok, message: `${did.join(', ')}${r.made ? ', ' : '. '}${r.message}`.replace(/^./, (c) => c.toUpperCase()) };
  });
  ipcMain.handle('git:message', async (_e, tid: string, files?: string[]) => {
    try {
      const only = pickedFiles(files);
      return { ok: true, message: await runner.commitMessage(tid, only?.length ? only : undefined) };
    } catch (e) {
      return { ok: false, message: (e as Error).message };
    }
  });

  ipcMain.handle('editor:list', () => editor.list());
  ipcMain.handle('editor:open', (_e, id: string, tid: string) => {
    const cwd = cwdOfThread(tid);
    const ok = cwd ? editor.open(id, cwd) : false;
    // The editor the person picked last is the one a clicked file name opens in.
    if (ok && store.settings().editorId !== id) store.saveSettings({ editorId: id });
    return ok;
  });
  // File names in a transcript: which of them are files in the thread's folder, and open one at its line.
  ipcMain.handle('file:known', (_e, tid: string, refs: string[]) => {
    const cwd = cwdOfThread(tid);
    if (!Array.isArray(refs)) return [];
    return refs.slice(0, 300).map((r) => !!cwd && !!fileIn(cwd, r));
  });
  // The web pages in a thread's folder a browser can show as they are, newest first; with a name, that one. Not in a
  // project that is built first (a package.json beside the page): its index.html alone is an empty page.
  ipcMain.handle('preview:pages', (_e, tid: string, ref?: string) => {
    const cwd = cwdOfThread(tid);
    if (!cwd) return [];
    const page = (abs: string): { url: string; name: string; at: number } | null =>
      /\.html?$/i.test(abs) && !fs.existsSync(path.join(path.dirname(abs), 'package.json')) ? { url: pathToFileURL(abs).href, name: path.relative(cwd, abs).replace(/\\/g, '/'), at: fs.statSync(abs).mtimeMs } : null;
    if (ref) {
      const f = fileIn(cwd, ref);
      const p = f && page(f.abs);
      return p ? [p] : [];
    }
    const out: Array<{ url: string; name: string; at: number }> = [];
    let left = 3000;
    const walk = (dir: string, deep: number): void => {
      let list: fs.Dirent[] = [];
      try {
        list = fs.readdirSync(dir, { withFileTypes: true });
      } catch {
        return;
      }
      for (const d of list) {
        if (--left < 0) return;
        if (/^[._]|^node_modules$/.test(d.name)) continue;
        const abs = path.join(dir, d.name);
        if (d.isDirectory()) {
          if (deep < 3) walk(abs, deep + 1);
        } else if (d.isFile()) {
          try {
            const p = page(abs);
            if (p) out.push(p);
          } catch {
            /* gone meanwhile */
          }
        }
      }
    };
    walk(cwd, 0);
    return out.sort((a, b) => b.at - a.at).slice(0, 5);
  });
  // The page file in a thread's preview, in the person's own browser. The window names the thread, never a path. Links are
  // followed first, so what opens is a page itself. Resolves to what to tell the person, or null when it opened.
  ipcMain.handle('preview:open', async (_e, tid: string): Promise<string | null> => {
    const url = store.thread(String(tid))?.preview ?? '';
    // Three slashes: a file on this computer, not on another one.
    if (!/^file:\/\/\/(?!\/)/i.test(url)) return 'There is no page file in this preview.';
    let abs: string;
    try {
      abs = fs.realpathSync(fileURLToPath(url));
      if (!fs.statSync(abs).isFile()) return 'That is a folder, not a page.';
    } catch {
      return 'That file is not there any more.';
    }
    if (await openPage(abs)) return null;
    shell.showItemInFolder(abs);
    return 'No browser opened it, so the file is shown in its folder.';
  });
  ipcMain.handle('file:open', async (_e, tid: string, ref: string) => {
    const cwd = cwdOfThread(tid);
    if (!cwd) return noFolder;
    const f = fileIn(cwd, ref);
    if (!f) return { ok: false, message: "That is not a file in this thread's folder." };
    const found = await editor.list();
    const id = found.find((e) => e.id === store.settings().editorId)?.id ?? found[0]?.id;
    if (id && editor.openFile(id, cwd, f.abs, f.line)) return { ok: true, quiet: true, message: `Opened in ${found.find((e) => e.id === id)?.name}.` };
    // No editor on the PATH: show the file in its folder. Never opened with whatever the system runs it with.
    shell.showItemInFolder(f.abs);
    return { ok: true, message: 'No code editor found on the PATH (code, cursor, zed…), so the file is shown in its folder.' };
  });
  ipcMain.handle('thread:export', async (_e, tid: string, format: 'md' | 'md-tools' | 'json') => {
    const t = store.thread(tid);
    if (!t || !win) return null;
    const ext = format === 'json' ? 'json' : 'md';
    const name = (t.title || 'thread').replace(/[^\w .-]+/g, ' ').trim().slice(0, 60) || 'thread';
    // Tests (development builds only) write into a folder instead of asking.
    const dir = testEnv('KRYPT_EXPORT_DIR');
    const r = dir ? { canceled: false, filePath: path.join(dir, `${tid}-${format}.${ext}`) } : await dialog.showSaveDialog(win, { title: 'Export thread', defaultPath: `${name}.${ext}`, filters: [ext === 'json' ? { name: 'JSON', extensions: ['json'] } : { name: 'Markdown', extensions: ['md'] }] });
    if (r.canceled || !r.filePath) return null;
    const project = t.projectId === KIP ? 'Kip' : store.project(t.projectId)?.name ?? '';
    return writePicked(r.filePath, format === 'json' ? exporter.json(t, store.items(tid), project) : exporter.markdown(t, store.items(tid), project, { tools: format === 'md-tools' }));
  });
  // The app's log (applog.ts): read it, open its folder, or save the last week, cleaned, as a zip (logs:export below).
  let lastExport = '';
  ipcMain.handle('logs:open', () => void shell.openPath(applog.folder()));
  ipcMain.handle('logs:recent', (e, problems: unknown) => (e.sender === win?.webContents ? applog.recent(problems !== false) : []));
  ipcMain.handle('logs:show', () => void (lastExport && shell.showItemInFolder(lastExport)));
  ipcMain.handle('secrets:hidden', () => secretguard.count());

  // Env variables for every project (Settings, Env variables). The window is the only way in: these three channels.
  // It gets names back, never values. Sessions start again so the next message of an open thread has them.
  secretguard.also(() => envvars.secretValues());
  envvars.init({ refsOn: () => !!store.settings().opRefs });
  // Saved references are read once at start. A thread opened before 1Password answers has the reference as text.
  void envvars.readRefs().then((changed) => changed && runner.restartAll());
  // The person pressed the limit readout: read the plan now (at most every 15 seconds) and hand back the list.
  ipcMain.handle('limits:refresh', async () => {
    await Promise.all([refreshPlan(Date.now() - planReadAt > 15_000), refreshAgents(true)]);
    return limitList();
  });
  // Which agents' and services' own limits are read (agentlimits.ts). Each reads something of the person's, so only the window turns one on.
  ipcMain.handle('limits:sources', () => agentlimits.list());
  ipcMain.handle('limits:setSource', async (e, id: string, on: boolean) => {
    if (e.sender !== win?.webContents) return agentlimits.list();
    const list = agentlimits.set(String(id), on === true);
    // Reads the one just switched on (set() forgot when it was last read); the others keep their own pace.
    await agentlimits.refresh().catch(() => false);
    pushLimits(false);
    return list;
  });
  ipcMain.handle('env:list', () => envvars.list());
  ipcMain.handle('env:save', async (_e, text: string) => {
    const r = envvars.save(typeof text === 'string' ? text : '');
    if (!r.saved.length) return r;
    // A reference among them is read before threads reopen, so they start with what it points at.
    await envvars.readRefs();
    runner.restartAll();
    return { ...r, vars: envvars.list() };
  });
  // 1Password references on or off, or read again (opref.ts). It runs a program for the person, so only the window sets it.
  ipcMain.handle('env:refs', async (e, v: boolean | 'again') => {
    if (e.sender !== win?.webContents) return { on: !!store.settings().opRefs, vars: envvars.list() };
    if (typeof v === 'boolean') store.saveSettings({ opRefs: v });
    if (await envvars.readRefs(v === 'again')) runner.restartAll();
    return { on: !!store.settings().opRefs, vars: envvars.list() };
  });
  // An agent's request for a secret, answered (secretask.ts). Only the app's own window answers: the value is typed
  // there and goes nowhere but the encrypted store. null is "no".
  ipcMain.handle('secret:answer', (e, itemId: string, value: string | null) => {
    if (e.sender !== win?.webContents) return { error: 'Answer this in the app window.' };
    const r = secretask.answer(String(itemId), typeof value === 'string' ? value : null);
    if (r.error || !r.tid || !r.name) return { error: r.error ?? null };
    activity.secretAsked(r.tid, r.name, !!r.saved, 'app');
    // As a variable saved in Settings does: open threads have it from their next message.
    if (r.saved) void envvars.readRefs().then(() => runner.restartAll());
    return { error: null };
  });
  ipcMain.handle('env:remove', (_e, name: string) => {
    if (envvars.remove(String(name))) runner.restartAll();
    return envvars.list();
  });
  // The savings card (ShareSavings.tsx): a PNG the window drew, copied or saved. Only a PNG data address is taken.
  const pngOf = (url: unknown): Electron.NativeImage | null => {
    if (typeof url !== 'string' || !url.startsWith('data:image/png;base64,') || url.length > 12_000_000) return null;
    const img = nativeImage.createFromDataURL(url);
    return img.isEmpty() ? null : img;
  };
  ipcMain.handle('image:copy', async (_e, url: unknown) => {
    const img = pngOf(url);
    if (!img) return false;
    await clipboard.write([new ClipboardItem({ 'image/png': new Blob([new Uint8Array(img.toPNG())], { type: 'image/png' }) })]);
    return true;
  });
  ipcMain.handle('image:save', async (_e, url: unknown, name: unknown) => {
    const img = pngOf(url);
    if (!img || !win) return null;
    const file = (typeof name === 'string' ? name : 'kip-agent.png').replace(/[^\w.-]+/g, '-').slice(0, 80);
    const dir = testEnv('KRYPT_EXPORT_DIR');
    const r = dir ? { canceled: false, filePath: path.join(dir, file) } : await dialog.showSaveDialog(win, { title: 'Save picture', defaultPath: file, filters: [{ name: 'PNG', extensions: ['png'] }] });
    if (r.canceled || !r.filePath) return null;
    return writePicked(r.filePath, img.toPNG());
  });
  ipcMain.handle('logs:export', async (e, note: unknown, added: unknown) => {
    if (!win || e.sender !== win.webContents) return null;
    const files = applog.reportFiles(added);
    const s = store.settings();
    const on = PLUGINS.filter((p) => { if (p.setting === 'github') return githubacct.on(); const v = (s as unknown as Record<string, unknown>)[p.setting]; return v && v !== 'off'; }).map((p) => p.id);
    const about = [
      `Version ${app.getVersion()}${app.isPackaged ? '' : ' (development build)'}, ${process.platform} ${os.release()} ${process.arch}, Electron ${process.versions.electron}.`,
      `Way of using it: ${s.experience ?? 'advanced'}. Projects: ${store.projects().length}. Threads: ${store.threads().length}.`,
      `Agents and servers turned on: ${store.providers().filter((p) => p.enabled).map((p) => `${p.id} (${p.kind})`).join(', ') || 'none'}.`,
      `Plugins turned on: ${on.join(', ') || 'none'}.`,
    ];
    const name = `kip-agent-logs-${new Date().toISOString().slice(0, 10)}.zip`;
    // Tests (development builds only) write into a folder instead of asking.
    const dir = testEnv('KRYPT_EXPORT_DIR');
    const r = dir ? { canceled: false, filePath: path.join(dir, name) } : await dialog.showSaveDialog(win, { title: 'Export logs', defaultPath: name, filters: [{ name: 'Zip', extensions: ['zip'] }] });
    if (r.canceled || !r.filePath) return null;
    const { results, find } = scan.state();
    const parts = { note: typeof note === 'string' ? note.slice(0, 5000) : '', files, about, settings: s, scans: { tuned: s.tuned ?? {}, results, find }, clean: (t: string) => secretguard.scrubText(t).text };
    fs.writeFileSync(r.filePath, zip(applog.bundle(parts)));
    lastExport = r.filePath;
    return r.filePath;
  });
  ipcMain.handle('thread:reveal', (_e, tid: string) => {
    const cwd = cwdOfThread(tid);
    if (cwd) void shell.openPath(cwd);
  });

  // krypt.json's action buttons. The command goes to the thread's terminal, where the person sees it run.
  ipcMain.handle('project:actions', (_e, tid: string) => {
    const proj = store.project(store.thread(tid)?.projectId ?? '');
    return proj ? projectfile.actions(proj.path) : [];
  });
  ipcMain.handle('project:action', async (_e, tid: string, name: string) => {
    const proj = store.project(store.thread(tid)?.projectId ?? '');
    const a = proj && projectfile.actions(proj.path).find((x) => x.name === name);
    if (!proj || !a) return { ok: false, message: 'That action is no longer in krypt.json.' };
    if (!(await trustCommand(proj, a.command, `in the terminal when you press "${a.name}"`, true))) return { ok: false, message: 'Not allowed.' };
    return { ok: true, message: '', command: a.command };
  });

  // Terminals are keyed by folder: threads in the same folder share one.
  ipcMain.handle('term:open', (_e, tid: string, cols: number, rows: number) => {
    const cwd = cwdOfThread(tid);
    if (!cwd) return null;
    try {
      // A worktree thread's terminal gets its port too ($PORT), like its agent.
      const meta = store.thread(tid);
      return { key: cwd, backlog: terminal.open(cwd, cwd, cols, rows, meta ? projectfile.env(meta) : {}) };
    } catch (e) {
      return { key: cwd, backlog: `\r\nCould not start a shell: ${(e as Error).message}\r\n` };
    }
  });
  ipcMain.on('term:write', (_e, key: string, data: string) => terminal.write(key, data));
  ipcMain.on('term:resize', (_e, key: string, cols: number, rows: number) => terminal.resize(key, cols, rows));
  // The usage scan applies its result through the same save, so everything a settings change sets off happens.
  saveFromApp = (patch) => {
    const s = saveSettings(null, patch);
    win?.webContents.send('settings:changed', s);
  };
  ipcMain.handle('settings:save', (e, raw: Partial<Settings>) => saveSettings(e, raw));
  function saveSettings(_e: unknown, raw: Partial<Settings>): Settings {
    // Trusting a krypt.json setup command happens only in its own dialog (trustSetup), never through a settings save.
    // Templates and browser profiles have their own saves, which check them.
    // The dictation program and model are picked in a file dialog (dictation:pick): one of them is a program the app runs.
    // Linked computers are added and removed by linking (link:pair, link:remove), never by a save.
    // The Claude Code build is a program the app runs: picked in a file dialog (settings:pickClaude). Free gateways and
    // their models go through free:addCustom, free:save and free:order, which check them.
    const { trustedSetup: _t, trustedCommands: _c, trustedRuns: _tr, checks: _ck, templates: _tp, browserProfiles: _bp, dictationProgram: _dp, dictationModel: _dm, piperProgram: _pp, piperModel: _pm, linkPeers: _lp, discordNames: _dn, dbConnections: _db, pricedModels: _pm2, agentGuess: _ag, pricesAt: _pa, claudePath: _cp, editorId: _ei, freeCustom: _fc, freeSources: _fs, freeOrder: _fo, gitlabHost: _gh, opRefs: _or, agentLimitsOff: _al, defaultLeft: _dl, modelsSeen: _ms, newModels: _nm, ...patch } = raw;
    // The person's own GitLab is an address a token goes to: gitlab:set, from the window.
    void _gh;
    // A project's checks are commands: checks:set, from the window.
    void _ck;
    // Reading 1Password references runs the person's `op` program: env:refs, from the window.
    void _or;
    // Reading another program's files, or asking a service about a key: limits:setSource, from the window.
    void _al;
    void _dl;
    // The person picked: nothing left to hold back.
    if (patch.defaultProvider && store.settings().defaultLeft) store.saveSettings({ defaultLeft: undefined });
    void _cp;
    void _fc;
    void _fs;
    void _fo;
    void _pm2;
    void _pa;
    // Seen and new models are the app's own record (newmodels.ts): models:switch and models:dismiss change them.
    void _ms;
    void _nm;
    void _lp;
    void _dn;
    void _tp;
    void _bp;
    void _dp;
    void _dm;
    const before = store.settings().discordPresence;
    const hadPreviewTools = pane.mounted();
    const hadDesktop = desktop.mounted();
    const hadIphone = vphone.mounted();
    const hadAndroid = android.mounted();
    const hadOcr = ocr.on();
    const hadImages = imagegen.mounted();
    const hadRecording = recording.on();
    const hadLink = link.on();
    const hadDocker = docker.mounted();
    const hadAsk = secretask.mounted();
    const hadDb = databases.mounted();
    const hadCode = codesearch.mounted();
    const hadTrim = trim.mounted();
    // Shared findings and thread messages are tools of their own too: turning one on opens its port before the next session asks.
    const helpersOf = (x: AppSettings): string => `${!!x.webHelper}${!!x.checksHelper}${!!x.lookTool}${!!x.findings}${!!x.threadMail}${x.kipReports !== false}`;
    const hadHelper = helpersOf(store.settings());
    const hadPay = kryptpay.mounted();
    const hadBio = kryptbio.on();
    const hadHubs = HUBS.map((h) => h.signature()).join('\n\n');
    if ('hooks' in patch) patch.hooks = hooks.clean(patch.hooks);
    // The look, home screens, layout and own CSS may have been pasted from someone else: each is cleaned, and goes into
    // the profile in use too. The list of profiles changes only through myprofiles:do.
    const s = store.saveSettings(keepLive(store.settings(), patch));
    if ('look' in patch) lookChanged(s);
    if ('screenShare' in patch || 'shareMoney' in patch || 'shareWords' in patch) tellSharing();
    if (before && !s.discordPresence) stopDiscordPresence();
    if (!before && s.discordPresence) startPresence();
    if ('openAtLogin' in patch) syncLogin();
    if ('cli' in patch) cli.switched();
    if ('hookPort' in patch) automations.syncHooks();
    // The sandbox is part of how a session starts: idle sessions reopen (and resume) with the new setting.
    if ('sandbox' in patch) runner.restartAll();
    // The web helper is an agent the Agent tool describes, so it is part of a session's tool list: idle sessions reopen with or without it.
    // The checks helper is the same; batch reads is a tool of its own. All three are tool-list changes.
    if (hadHelper !== helpersOf(s)) {
      if (s.lookTool) look.warm();
      if (s.findings) findings.warm();
      runner.restartAll();
    }
    // Whether unattended work waits for what is out hangs on these two.
    if ('breaker' in patch || 'failover' in patch) pushLimits();
    if ('spendCap' in patch) {
      pushLimits();
      armCapTimer();
    }
    // Which MCP servers a thread starts is part of how its session opens too.
    if ('ownMcpThreads' in patch || 'ownMcpOff' in patch) runner.restartAll();
    // So is the tool list: turning the preview tools on or off reopens sessions (and costs each warm thread its cache once).
    // The iPhone tools come or go: a tool-list change.
    if ('previewShare' in patch) share.recheck();
    if ('link' in patch || 'linkPort' in patch || 'linkReach' in patch || 'linkName' in patch) {
      link.sync();
      // Kip's tools for other computers come or go: a tool-list change, for him alone.
      if (hadLink !== link.on()) runner.restartKip();
      win?.webContents.send('link:changed', link.state());
    }
    // Recording adds a `record` tool to the preview and Android tools that are on: a tool-list change for those.
    if ('recording' in patch && hadRecording !== recording.on() && (pane.mounted() || android.mounted())) runner.restartAll();
    // Docker tools come or go: a tool-list change.
    if ('dockerTools' in patch && hadDocker !== docker.mounted()) {
      docker.warm();
      runner.restartAll();
    }
    // Asking for a secret comes or goes: a tool-list change.
    if ('envAsk' in patch && hadAsk !== secretask.mounted()) {
      secretask.warm();
      runner.restartAll();
    }
    // Codebase search comes or goes: a tool-list change. Its model and port are read on every call.
    if ('codeSearch' in patch && hadCode !== codesearch.mounted()) {
      codesearch.warm();
      runner.restartAll();
    }
    // Database tools come or go: a tool-list change. The connections and their write levels are read on every call.
    if ('dbTools' in patch && hadDb !== databases.mounted()) {
      databases.warm();
      runner.restartAll();
    }
    // Krypt Bio is no tool: nothing reopens. Turned on, a report goes out; turned off, the working light is put out.
    if ('kryptBio' in patch || 'kryptBioWorking' in patch) kryptbio.changed(hadBio);
    // Krypt Pay tools come or go: a tool-list change. Its key and its ask level are read on every call, so they reopen nothing.
    if ('kryptPay' in patch && hadPay !== kryptpay.mounted()) {
      kryptpay.warm();
      runner.restartAll();
    }
    // Trim: its one tool comes or goes with the switch, which is a tool-list change. How much is shortened is read on every call and reopens nothing.
    if ('trim' in patch && hadTrim !== trim.mounted()) {
      trim.warm();
      runner.restartAll();
    }
    // Krypt Marketo's server comes, goes, or gets another command line (the switch, whether it may open the hub): sessions are handed it when they open.
    // Its level is read on every call, on every agent.
    if (HUBS.some((h) => Object.values(h.def.keys).flat().some((k) => k in patch))) {
      for (const h of HUBS) h.warm();
      if (hadHubs !== HUBS.map((h) => h.signature()).join('\n\n')) runner.restartAll();
      hubproxy.warm();
    }
    if ('prices' in patch) learnPrices();
    if ('dictationLocal' in patch || 'dictationEngine' in patch) {
      win?.webContents.send('voice:ready', voice.ready());
      island.push();
      float.push();
      center.push();
    }
    // Image generation comes or goes: a tool-list change.
    if ('imageGen' in patch && hadImages !== imagegen.mounted()) {
      imagegen.warm();
      runner.restartAll();
    }
    // Screen reading adds a `text` tool to the picture tools that are on: a tool-list change for those.
    if ('ocr' in patch && hadOcr !== ocr.on() && (android.mounted() || vphone.mounted() || desktop.mounted())) runner.restartAll();
    // The Android tools come or go: a tool-list change. Turned off, the emulator this app started stops.
    if ('androidTools' in patch && hadAndroid !== android.mounted()) {
      android.warm();
      if (!android.mounted()) void android.stop();
      runner.restartAll();
    }
    if ('iphoneTools' in patch && hadIphone !== vphone.mounted()) {
      vphone.warm();
      runner.restartAll();
    }
    // A Token use preset counts too: Saver leaves these tools out. A thread on a preset of its own goes by desktopSaver alone.
    if ('desktopTools' in patch || 'desktopSaver' in patch || hadDesktop !== desktop.mounted()) {
      desktop.recheck();
      // Between Look and Act the tools are the same: nothing to reopen.
      if (hadDesktop !== desktop.mounted() || 'desktopSaver' in patch) {
        desktop.warm();
        runner.restartAll();
      }
      win?.webContents.send('desktop:changed', desktop.state());
    }
    if ('previewTools' in patch) {
      if (pane.reach() === 'off') pane.shutdown();
      else pane.recheck();
      // Between "This computer" and "Any site" the tools are the same: nothing to reopen.
      if (hadPreviewTools !== pane.mounted()) runner.restartAll();
    }
    if ('keepInTray' in patch || 'island' in patch) syncTray();
    if ('island' in patch) (s.island ? island.show() : island.hide());
    if ('float' in patch || ('island' in patch && s.float)) syncFloat();
    if ('float' in patch) syncTray();
    if ('floatSize' in patch) float.place();
    if ('islandAutoHide' in patch) island.push();
    if ('dock' in patch) {
      if (s.dock) dock.show();
      else dock.hide();
      syncTray();
    }
    if ('dockSide' in patch) dock.place();
    if ('center' in patch || 'centerKey' in patch) {
      center.sync();
      syncTray();
    }
    if ('dockSide' in patch || 'dockAutoHide' in patch) dock.push();
    // Threads pick up (or drop) the Chrome tools, or what Kip remembers, when their session next starts.
    if ('browser' in patch) {
      if (!s.browser) browser.cancelAllHandovers();
      runner.restartAll();
      chromeMounted = browser.mounted();
    }
    if ('phone' in patch || 'phonePort' in patch || 'telegram' in patch || 'discordBot' in patch || 'discordServers' in patch) {
      phone.sync();
      discordbot.sync();
      setTimeout(pushPhone, 300);
    }
    return s;
  }
  ipcMain.handle('providers:save', (_e, p: ProviderConfig) => {
    const was = store.provider(p.id);
    if (p.kind === 'endpoint' && p.baseUrl) p = { ...p, baseUrl: withScheme(p.baseUrl) };
    // Another address: what the last one said about the key no longer holds.
    if (p.keyRefused && was?.baseUrl !== p.baseUrl) p = { ...p, keyRefused: undefined };
    // An account is made, named and tied to its folder by accounts:* alone.
    p = { ...p, accountOf: was?.accountOf, ...(was?.accountOf ? { name: was.name, command: was.command, args: was.args, env: was.env } : {}) };
    store.saveProvider(p);
    learnPrices();
    settleDefault();
    runner.restartAll();
    // An agent just turned on, with no model list yet: ask it what it has, so the model menu can offer its models
    // before the first thread. It is the same look Test takes: no message is sent, and a refusal is not an error.
    if (p.kind === 'acp' && p.enabled && !was?.enabled && p.command && !agentmodels.known(p.id).length) void acp.test(p.id).catch(() => undefined);
    return providers.views();
  });
  // The first-run scan: looks only (aiscan.ts). Adding turns on what the person ticked, as each card's switch would.
  ipcMain.handle('ai:scan', () => aiscan.scan());
  ipcMain.handle('ai:add', async (_e, ids: string[]) => {
    const before = new Set(store.providers().filter((p) => p.enabled).map((p) => p.id));
    await aiscan.add(Array.isArray(ids) ? ids.filter((x) => typeof x === 'string') : []);
    await localwindow.learn();
    settleDefault();
    runner.restartAll();
    for (const p of store.providers()) if (p.kind === 'acp' && p.enabled && !before.has(p.id) && p.command && !agentmodels.known(p.id).length) void acp.test(p.id).catch(() => undefined);
    return providers.views();
  });
  ipcMain.handle('providers:remove', (_e, pid: string) => {
    // Its folder goes too, after its own question: accounts:remove.
    if (store.provider(pid)?.accountOf) return providers.views();
    for (const t of store.threads().filter((t) => t.provider === pid)) runner.drop(t.id);
    store.removeProvider(pid);
    settleDefault();
    win?.webContents.send('settings:changed', store.settings());
    agentmodels.forget(pid);
    return providers.views();
  });
  // More than one account of one service (accounts.ts): from the window only, and switched by hand only.
  ipcMain.handle('accounts:add', (e, service: string, label: string) => {
    const r = inWindow(e) ? accounts.add(service, label) : { error: ONLY_WINDOW };
    return { error: 'error' in r ? r.error : null, id: 'id' in r ? r.id : null, providers: providers.views() };
  });
  ipcMain.handle('accounts:rename', (e, pid: string, label: string) => {
    const error = inWindow(e) ? accounts.rename(pid, label) : ONLY_WINDOW;
    if (!error) void refreshAgents(true);
    return { error, providers: providers.views() };
  });
  ipcMain.handle('accounts:remove', async (e, pid: string) => {
    const p = store.provider(String(pid));
    if (!inWindow(e) || !p?.accountOf) return { error: inWindow(e) ? 'That is not an added account.' : ONLY_WINDOW, providers: providers.views() };
    for (const t of store.threads().filter((x) => x.provider === p.id)) runner.drop(t.id);
    // Gone first, so nothing starts in the folder while it is deleted.
    store.removeProvider(p.id);
    breaker.clear(p.id);
    agentmodels.forget(p.id);
    const s = store.settings();
    store.saveSettings({ failover: s.failover.filter((k) => !k.startsWith(`${p.id}::`)), ...(s.share ? { share: { ...s.share, ais: s.share.ais.filter((x) => x !== p.id) } } : {}), agentLimitsOff: s.agentLimitsOff?.filter((x) => x !== p.id) });
    settleDefault();
    win?.webContents.send('settings:changed', store.settings());
    void refreshAgents(true);
    const error = await accounts.clear(p);
    if (error) log('warn', `account folder: ${error}`);
    return { error, providers: providers.views() };
  });
  ipcMain.handle('providers:setKey', (_e, pid: string, key: string | null) => {
    secrets.set(`key:${pid}`, key?.trim() || null);
    breaker.clear(pid);
    // Another key, or none: not known to be refused.
    const p = store.provider(pid);
    if (p?.keyRefused) store.saveProvider({ ...p, keyRefused: undefined });
    runner.restartAll();
    return providers.views();
  });
  // A model menu or the Models page opened: a server on this computer started since the app did is found now.
  ipcMain.handle('providers:look', async () => {
    if (!(await providers.detectLocal())) return;
    await localwindow.learn();
    settleDefault();
    pushProviders();
  });
  ipcMain.handle('providers:probe', async (_e, pid: string) => {
    const p = store.provider(pid);
    if (!p) return { result: { ok: false, models: [], message: 'Unknown provider.' }, providers: providers.views() };
    const key = providers.keyOf(pid);
    const result = await providers.probe(p);
    // Changed meanwhile (a model added, another key, removed): the answer goes on what is saved now, or nowhere.
    const now = store.provider(pid);
    if (!now || now.baseUrl !== p.baseUrl || providers.keyOf(pid) !== key) return { result, providers: providers.views() };
    if (result.refused) {
      store.saveProvider({ ...now, keyRefused: true });
      settleDefault();
    } else if (result.ok) {
      store.saveProvider(providers.withProbe(now, result.models));
      learnPrices();
      // Which of its models can call tools first, so new threads don't land on one that can't.
      if (store.settings().claudeOut) {
        await localwindow.learn();
        settleDefault();
      }
    }
    return { result, providers: providers.views() };
  });
  ipcMain.handle('providers:test', (_e, pid: string) => acp.test(pid));
  ipcMain.handle('providers:login', (_e, pid: string) => acp.terminalLogin(String(pid)));
  // The window a model on this computer really runs with (localwindow.ts). `load`: start the model if that is the only way to know.
  ipcMain.handle('providers:window', async (_e, pid: string, model: string, load: boolean) => {
    if (await localwindow.look(String(pid), String(model), !!load)) pushProviders();
    return providers.views();
  });
  ipcMain.handle('providers:roomier', async (_e, pid: string, model: string, tokens: number) => {
    const name = await localwindow.roomier(String(pid), String(model), Number(tokens));
    pushProviders();
    return name;
  });
  ipcMain.handle('providers:registry', () => providers.registry());
  ipcMain.handle('connectors:save', (_e, list: Connector[]) => {
    // A removed connector's sign-in goes with it, and so does one whose address, sign-in kind or own client changed:
    // a token is for the server that gave it.
    for (const old of store.connectors()) {
      const n = list.find((c) => c.id === old.id);
      if (!n || n.url !== old.url || n.auth !== old.auth || n.oauthClient?.id !== old.oauthClient?.id) oauth.forget(old.id);
    }
    const was = new Map(store.connectors().map((c) => [c.id, JSON.stringify(c)]));
    const saved = store.saveConnectors(list);
    mcpwait.changed(saved.filter((c) => was.get(c.id) !== JSON.stringify(c)).map(connectors.serverName));
    runner.restartAll();
    return saved;
  });
  ipcMain.handle('connectors:external', (_e, projectId?: string) => mcpfiles.list(projectId ? store.project(projectId)?.path : undefined));
  // One of those, copied here with its keys (which the window never sees), from its button.
  ipcMain.handle('connectors:take', (_e, id: string, projectId?: string) => {
    try {
      mcpfiles.take(String(id), projectId);
      runner.restartAll();
      return { list: store.connectors(), error: null };
    } catch (e) {
      return { list: null, error: (e as Error).message };
    }
  });

  ipcMain.handle('settings:pickClaude', async () => {
    const r = await dialog.showOpenDialog(win!, { title: 'Pick the Claude Code executable', properties: ['openFile'] });
    const file = r.canceled ? null : r.filePaths[0] ?? null;
    // Saved here, from the dialog: a settings save never names a program.
    if (file) win?.webContents.send('settings:changed', store.saveSettings({ claudePath: file }));
    // Another engine offers other models.
    if (file) void checkModels(true);
    return file;
  });
  ipcMain.handle('settings:clearClaude', () => {
    const s = store.saveSettings({ claudePath: '' });
    win?.webContents.send('settings:changed', s);
    void checkModels(true);
    return s;
  });
  // A newer model on an agent or server (newmodels.ts): put it in place of the older ones, close its note, or look now.
  ipcMain.handle('models:switch', (_e, pid: string, id: string) => {
    const s = newmodels.switchTo(String(pid), String(id));
    pushProviders();
    win?.webContents.send('settings:changed', s);
    return s;
  });
  ipcMain.handle('models:dismiss', (_e, pid: string, id: string) => {
    const s = newmodels.dismiss(String(pid), String(id));
    win?.webContents.send('settings:changed', s);
    return s;
  });
  ipcMain.handle('models:check', () => checkModels(true).then(() => store.settings()));

  ipcMain.handle('open:external', (_e, url: string) => {
    // The web, and the person's own dev servers (the preview panel).
    if (/^https:\/\//.test(url) || /^http:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?(\/|$)/.test(url)) void openExternal(url);
  });
}

function startPresence(): void {
  startDiscordPresence(
    {
      tool: 'Kip Agent',
      pitch: 'free desktop coding agent',
      toolButton: { label: 'Kip Agent', url: 'https://krypt.cc/kip' },
      idle: 'Free desktop coding agent',
    },
    log,
  );
}

app.whenReady().then(async () => {
  applog.init();
  watchdog.start(applog.folder(), log);
  // index.json or secrets.json held by another program (a backup tool, an indexer): wait a little, then say so and quit.
  // Never go on with an empty index, which the first save would write over the real one.
  // A missing index gives fresh settings, which name no pictures: that is no reason to delete them (sweep below).
  const hadIndex = fs.existsSync(path.join(app.getPath('userData'), 'data', 'index.json'));
  for (let i = 0; ; i++) {
    try {
      store.load();
      store.readyHome();
      // Reads the file once, which throws while it is held. store.connectors() would hide that.
      secrets.stored('connectors');
      break;
    } catch (e) {
      if (i >= 4) {
        watchdog.stop();
        dialog.showErrorBox('Kip Agent', `${(e as Error).message}\n\nClose the program that holds it and start Kip Agent again.`);
        app.exit(1);
        return;
      }
      await new Promise((r) => setTimeout(r, 1000));
    }
  }
  loginPath();
  // Allow rules an older version of rule ideas made: tightened to today's checks, or off where the command is now on
  // the never list. Before any thread can run.
  {
    const up = ruleideas.upgrade(store.settings().rules ?? []);
    if (up.changed.length) {
      store.saveSettings({ rules: up.rules });
      log('info', `rules from older rule ideas: ${up.changed.join('; ')}`);
    }
    const built = guard.upgradeDefaults(store.settings().rules ?? []);
    if (built.changed.length) {
      store.saveSettings({ rules: built.rules });
      log('info', `built-in rules now catch more spellings: ${built.changed.join('; ')}`);
    }
  }
  secrets.seal();
  if (process.platform === 'darwin' && app.isPackaged && app.getLoginItemSettings().wasOpenedAtLogin) startHidden = true;
  // Only where there is a tray to open it from. Not under a debugging port: a test drives the page, so it needs one.
  quiet = startHidden && !asked && hadIndex && store.settings().keepInTray && !app.commandLine.hasSwitch('remote-debugging-port') && !testEnv('KRYPT_STAY_HIDDEN');
  // Before any thread can run: turns left running by the last close are marked cut off.
  await journal.init({
    thread: (tid) => {
      const t = store.thread(tid);
      // An agent Auto moved keeps its first model on the thread: the one it is on now is in its own options.
      return t ? { project: t.projectId, provider: t.provider ?? 'claude', model: (t.auto && route.modelOption(t.agent)?.value) || t.model, agent: t.template?.name } : undefined;
    },
    byApp: (tid) => automations.inRun(tid) || store.thread(tid)?.projectId === KIP || !!store.thread(tid)?.unattended,
    log,
  });
  void snapCut();
  projectfile.settleSetups();
  findings.init();
  search.init((msg) => log('warn', msg));
  if (store.settings().findings) whenOpened(findings.warm);
  profiles.init({ harden: hardenPreview });
  // Before any thread starts: free-model threads need the router's address.
  await free.init({ later: whenOpened, changed: pushFree, tell: notify, also: () => freefind.maybe(), doing: (tid, what, chars, model) => void (store.thread(tid) && bus.doing(tid, what, chars, model)) });
  free.setDescriber(runner.describePicture);
  nativeTheme.on('updated', setTone);
  attachments.handleScheme();
  widgets.handleScheme();
  if (hadIndex) whenOpened(() => backdrops.sweep(filesUsed(profilesOf(store.settings()).list)).then((n) => n && log('info', `deleted ${n} pictures and videos no profile uses`)));
  terminal.init((channel, ...args) => win?.webContents.send(channel, ...args));
  // Not limitList: asked before every message on Auto, and that one also reads 30 days of usage and may start a plan read.
  const headroom = (): LimitInfo[] => {
    // Tests: a plan reading without a Claude subscription (development builds only).
    const fake = testEnv('KRYPT_PLAN_USE');
    const plan: LimitInfo[] = fake ? [{ status: Number(fake) >= 1 ? 'rejected' : 'allowed', type: 'five_hour', utilization: Math.min(1, Number(fake)), at: Date.now() }] : [...limits.values()];
    return [...plan, ...agentlimits.rows()];
  };
  spread.init({ rows: headroom });
  route.init({
    rows: headroom,
    judge: (tid, system, prompt) => runner.small(tid, system, prompt, true),
    log,
  });
  pane.init({
    cwdOf: (tid) => cwdOfThread(tid) ?? null,
    shown: (tid, url) => {
      // The person's Preview panel follows where the agent went.
      const m = store.updateThread(tid, { preview: url });
      if (m) emit({ type: 'meta', threadId: m.id, meta: { ...m } });
    },
  });
  review.init({
    cwdOf: (tid) => cwdOfThread(tid) ?? null,
    files: (tid, scope) => scopeOf(tid, scope),
    diffOf: (tid, scope, file, status) => scopeDiffOf(tid, scope, file, status),
    reviewer: (parent, pick, title) => {
      // Same folder (the worktree too), a session of its own, Plan mode, off Auto: the pick is the person's.
      const i = pick.indexOf('::');
      const prov = pick ? store.provider(i < 0 ? 'claude' : pick.slice(0, i)) : undefined;
      // Any agent can review: another one runs in its own read-only mode, and what it asks to change is refused (acp.ts).
      const own = store.provider(parent.provider ?? 'claude');
      const use = prov?.enabled ? { id: prov.id, model: i < 0 ? pick : pick.slice(i + 2) } : { id: own?.id ?? 'claude', model: parent.model };
      const t = store.cloneThread(parent, { sessionId: undefined, title, mode: 'plan', reviewOf: parent.id, auto: false, context: undefined, queue: undefined, queuePaused: undefined, pr: undefined, crew: undefined, sideId: undefined, turnSnap: undefined, settledAt: undefined, setup: undefined, sandboxed: undefined, sandboxOff: undefined, memBlock: undefined, smallCode: undefined, agent: undefined, reping: undefined, ultra: undefined, ultraOut: undefined, folder: parent.folder });
      return setUpThread(t, use.id, use.model, 'plan');
    },
    send: (tid, text) => queue.submit(tid, text, [], 'queue'),
    push: (parent, r) => {
      cliwork.reviewed(parent, r);
      // The page keeps what a review found: with none loaded it waits for the next one.
      tellPage('review:done', parent, r);
    },
    proof: (tid, results, note) => tellPage('review:proof', tid, results, note),
    changed: () => tellPage('review:live', store.threads().filter((t) => review.reviewing(t.id)).map((t) => t.id)),
  });
  reping.init({
    capped: capWhy,
    cwdOf: (tid) => cwdOfThread(tid) ?? null,
    send: (tid, text, machine) => queue.submit(tid, text, [], 'queue', machine, true),
    isRunning: (tid) => runner.isRunning(tid),
    lastReply,
    willRetry: (tid) => guard.willRetry(tid),
    pick: (k) => {
      const i = k.indexOf('::');
      const prov = store.provider(i < 0 ? 'claude' : k.slice(0, i));
      const model = i < 0 ? k : k.slice(i + 2);
      if (!prov || !prov.enabled) return `${prov?.name ?? (k || 'no model')} is turned off or gone. Pick another.`;
      if (prov.kind !== 'acp' && !model) return `Pick a model for ${prov.name}.`;
      return { label: prov.kind === 'acp' ? (model ? `${prov.name} ${model}` : prov.name) : prov.kind === 'claude' ? claudeLabel(model) : model, bare: prov.kind !== 'acp' };
    },
    seat: (pid, k, mode, title, folder, tag) => {
      const i = k.indexOf('::');
      const provider = i < 0 ? 'claude' : k.slice(0, i);
      const acp = store.provider(provider)?.kind === 'acp';
      // The project's own folder, also where krypt.json asks for worktree threads: the seats work on one copy.
      // A driver on an agent the app cannot take tools from sits in that agent's read-only mode.
      const t = setUpThread(store.createThread(pid), provider, i < 0 ? k : k.slice(i + 2), tag.role === 'driver' && acp ? 'plan' : mode, title);
      // Auto off: these models are the person's picks.
      const m = store.updateThread(t.id, { auto: false, route: undefined, folder, reping: tag });
      if (!m) throw new Error('Could not make its thread.');
      emit({ type: 'meta', threadId: m.id, meta: { ...m } });
      return { ...m };
    },
    use: (tid) => {
      const u = usage.ofThread(tid);
      return { tokens: u.input + u.output + u.cacheRead + u.cacheWrite, cost: u.cost };
    },
    push: (list) => win?.webContents.send('repings:changed', list),
    log,
  });
  goal.init({ capped: capWhy, busy: (tid) => crew.busy(tid), cwdOf: (tid) => cwdOfThread(tid) ?? null, send: (tid, text, machine) => queue.submit(tid, text, [], 'queue', machine, true), inRun: (tid) => automations.inRun(tid) });
  verify.init({
    capped: capWhy,
    cwdOf: (tid) => cwdOfThread(tid) ?? null,
    send: (tid, text, machine) => queue.submit(tid, text, [], 'queue', machine, true),
    inRun: (tid) => automations.inRun(tid),
    queued: (tid) => !!store.thread(tid)?.queue?.length,
    changed: async (tid, turn) => {
      // An edit a tool named is enough. It also covers a turn so quick that its first snapshot landed after the edit.
      const t = turn ? journal.turn(turn) : null;
      if (t && journal.edits([tid], t.started).get(tid)?.length) return true;
      // Else (a shell command may have written files) the snapshot from the turn's start, once it has landed, against the folder now.
      await snapping.get(tid)?.catch(() => undefined);
      const cwd = cwdOfThread(tid);
      const before = store.thread(tid)?.turnSnap?.before;
      const now = cwd && before ? await git.snapshot(cwd).catch(() => null) : null;
      // No git here: a shell command's changes can't be seen, so "can't tell".
      return now ? now !== before : null;
    },
  });
  hooks.init({ capped: capWhy, cwdOf: (tid) => cwdOfThread(tid) ?? null, send: (tid, text, machine) => queue.submit(tid, text, [], 'queue', machine, true), inRun: (tid) => automations.inRun(tid) });
  // Claude Code threads run these from their own PostToolUse hook, where the output can go back with the call. Other agents: run only.
  // An agent's model list was seen: its models' list prices are looked up (the public list, read daily) so Auto can sort them.
  // An agent's model list changed: the window's settings and its provider list (the model menu reads the list there).
  const modelsTold = (): void => {
    win?.webContents.send('settings:changed', store.settings());
    pushProviders();
  };
  acp.onListed((pid, a) => agentmodels.seen(pid, a, modelsTold));
  whenOpened(() => setTimeout(learnPrices, 8000).unref?.());
  // Agents that were on before the model menu listed agents' models: each is asked once what it has, one at a time,
  // a while after start. It is the look Test takes (an empty session, no message, nothing spent). An agent that
  // does not answer is not asked again by the app; Test and its first thread still bring the list.
  whenOpened(() => setTimeout(() => {
    void (async () => {
      for (const p of store.providers()) {
        const asked = store.settings().agentModelsAsked ?? [];
        if (p.kind !== 'acp' || !p.enabled || !p.command || asked.includes(p.id) || agentmodels.known(p.id).length) continue;
        store.saveSettings({ agentModelsAsked: [...asked, p.id].slice(-60) });
        await acp.test(p.id).catch(() => undefined);
      }
    })();
  }, 30_000).unref?.());
  acp.onOptions((pid, a) => {
    const tell = (): void => void win?.webContents.send('settings:changed', store.settings());
    if (route.learn(pid, a, tell)) tell();
    // Its model list, for the model menu.
    agentmodels.seen(pid, a, modelsTold);
  });
  clash.init({
    on: () => store.settings().fileGuard !== false,
    folder: (tid) => {
      const t = store.thread(tid);
      return !t || t.projectId === KIP || t.side || t.reviewOf || scan.owns(tid) ? null : (runner.cwdOf(t) ?? null);
    },
    title: (tid) => store.thread(tid)?.title,
    notice: bus.notice,
    held: (tid, text) => bus.did(tid, 'clash', text),
    // A teammate's lead and a run's own check hear of it instead.
    tell: (tid, text) => {
      if (store.thread(tid) && !store.thread(tid)!.crew && !automations.inRun(tid)) void queue.submit(tid, text, [], 'queue', true, true);
    },
    look: livefiles.look,
    record: journal.changed,
  });
  acp.onHeld((tid, why) => (store.thread(tid) ? runner.steer(tid, `[${why}]`, [], true) : undefined));
  bus.onTool((tid, it, was) => clash.onTool(tid, it, was, store.provider(store.thread(tid)?.provider ?? 'claude')?.kind === 'acp'));
  bus.onToolDone((tid, tool, input, files) => {
    if (store.provider(store.thread(tid)?.provider ?? 'claude')?.kind === 'acp') void hooks.afterTool(tid, tool, input, undefined, false, files);
  });
  runner.useUnattended((tid) => unwatched.has(tid) || automations.inRun(tid));
  // Threads nobody had typed into when the app closed keep their limits.
  for (const t of store.threads()) if (t.unattended && !t.side && !automations.inRun(t.id)) watchUnattended(t.id, true);
  // Threads the last close cut off: listed on the home screen; with the setting on, carried on by themselves (spaced
  // out, each checking the ceiling), and marked unattended, since nobody asked for this run.
  if (store.settings().pickUpCutOff) {
    const list = cutOff();
    list.forEach((c, i) =>
      setTimeout(() => {
        if (runner.isRunning(c.tid) || !store.thread(c.tid)) return;
        watchUnattended(c.tid, true);
        void carryOn(c.tid, false).catch((e) => log('warn', `carry on after restart: ${(e as Error).message}`));
      }, 6000 + i * 4000),
    );
  }
  runner.useCapped(capWhy);
  runner.useSpending(() => store.settings().spendCap && pushLimits());
  runner.useOwnSeen((names) => {
    const have = store.settings().ownMcpSeen ?? [];
    const fresh = names.filter((n) => !have.includes(n));
    if (!fresh.length) return;
    win?.webContents.send('settings:changed', store.saveSettings({ ownMcpSeen: [...have, ...fresh].slice(-60) }));
  });
  runner.watchMemory((msg) => log('info', msg));
  armCapTimer();
  scan.init({
    send: (tid, text) => runner.send(tid, text),
    stop: (tid) => runner.interrupt(tid),
    remove: async (tid) => void (await removeFromApp?.(tid)),
    decide: (tid, itemId, d) => decideAny(tid, itemId, d, 'scan'),
    save: (patch) => saveFromApp?.(patch),
    capWhy,
    // A Claude sign-in with no key saved, and any other agent's own sign-in, may be a subscription: dollars there are list prices.
    onPlan: (pid) => {
      const p = store.provider(pid);
      return !!p && (p.kind === 'acp' || (p.kind === 'claude' && !secrets.has(`key:${pid}`)));
    },
    changed: () => win?.webContents.send('scan:changed', scan.state()),
    log,
  });
  runner.init({
    emit,
    log,
    onActivity: presence,
    onAttention,
    onLimits,
    onRunning: (tid, on) => {
      kryptbio.poke();
      clash.running(tid, on);
      // Once it has settled: a turn that just ended may still count as running here.
      setImmediate(awake.check);
      if (scan.owns(tid)) return void scan.onRunning(tid, on);
      automations.onRunning(tid, on);
      turnSnap(tid, on);
      if (on) {
        stops.delete(tid);
        takenUp(tid);
      }
      // A new turn is changing the files the checks read.
      if (on) verify.stop(tid);
      if (!on) queue.onIdle(tid);
    },
  });
  queue.init({
    capped: capWhy,
    send: (tid, text, atts, machine) => runner.send(tid, text, atts, { machine }),
    steer: (tid, text, atts, machine) => runner.steer(tid, text, atts, machine),
    isRunning: (tid) => runner.isRunning(tid),
    unsettle: async (tid) => void (await settle.unsettle(tid)),
    // onAttention heard the failure before the queue was paused, and a Kip job waits while more is queued: tell it now.
    paused: (tid) => kipwork.onTurn(tid, endOf(false, store.thread(tid)?.wait, false), whyEnded(tid)),
  });
  settle.init({
    restored: async (tid) => {
      const t = store.thread(tid);
      if (!t) return;
      const m = await prepareWorktree(t, false);
      emit({ type: 'meta', threadId: m.id, meta: { ...m } });
    },
    isRunning: (tid) => runner.isRunning(tid),
    killTerminal: (cwd) => terminal.kill(cwd),
    release: (tid) => runner.release(tid),
    teardown: teardownWorktree,
    trash: (abs) => shell.trashItem(abs),
    log,
    waiting: (tid) => store.mayWait(tid) && store.items(tid).some((i) => (i.kind === 'approval' || i.kind === 'question' || i.kind === 'plan' || i.kind === 'checkpoint' || i.kind === 'handover' || i.kind === 'secret') && i.status === 'pending'),
  });
  prwatch.init({
    capped: capWhy,
    cwdOf: cwdOfThread,
    tell: (tid, text, byPerson) => {
      // "Ask the agent" in the Pull request view is the person's own message.
      if (byPerson) {
        handsOn(tid);
        prompts.sent();
        return queue.submit(tid, text, [], 'queue').then(() => crew.heard(tid));
      }
      if (!runner.isRunning(tid)) watchUnattended(tid, false);
      return queue.submit(tid, text, [], 'queue', true, true);
    },
    settle: (tid) => settle.settle(tid).catch((e: Error) => `Not archived: ${e.message.replace(/^Stop the agent first\.$/, 'the agent is still working. Archive it when it finishes.')}`),
    log,
  });
  servers.init({
    roots: () => {
      const roots = runner.agentPids();
      // A terminal belongs to the threads working in its folder: the newest of them.
      for (const { key, pid } of terminal.pids()) {
        const owner = store
          .threads()
          .filter((t) => !t.side && cwdOfThread(t.id) === key)
          .sort((a, b) => b.updatedAt - a.updatedAt)[0];
        if (owner) roots.set(pid, owner.id);
      }
      return roots;
    },
    title: (tid) => store.thread(tid)?.title,
  });
  registerIpc();
  if (asked) {
    startHidden = false;
    opened();
  }
  // Without this Electron adds its own menu, whose shortcuts work even unseen: Ctrl+R drops every unsent message, Ctrl+W
  // closes the app. A Mac needs one for Cmd+C, Cmd+V and Cmd+Q. Development builds keep it for reload and the tools.
  if (app.isPackaged) Menu.setApplicationMenu(process.platform === 'darwin' ? Menu.buildFromTemplate([{ role: 'appMenu' }, { role: 'editMenu' }, { role: 'windowMenu' }]) : null);
  started = true;
  if (!quiet) createWindow(!startHidden);
  memory.init(onMemory);
  brain.init(() => win?.webContents.send('brain:changed'));
  routes.init(() => win?.webContents.send('brain:changed'));
  learn.init({
    ask: (tid, system, prompt) => runner.small(tid, system, prompt, true),
    barred: (t) => runner.readerBarred(t),
    isRunning: (tid) => runner.isRunning(tid),
    inRun: (tid) => automations.inRun(tid),
    capped: capWhy,
    changed: () => win?.webContents.send('brain:changed'),
  });
  // Say once when a model goes out, so skipped automation runs aren't a surprise.
  let outKeys: string[] = [];
  loadLimits();
  // What was out before the restart was said then: only a model that goes out from here on is new.
  outKeys = breaker.list().map((b) => b.key);
  // The plan's windows as they are now, once the window has settled (a Claude Code process with no prompt: no model call).
  // Not known to be signed in: that is looked at first, and with no Claude here nothing more is read.
  // Left on an AI that is turned off, by a version that did not move it.
  if (!store.provider(store.settings().defaultProvider)?.enabled) settleDefault();
  runner.watchAccount(() => {
    settleDefault();
    win?.webContents.send('settings:changed', store.settings());
    if (!store.settings().claudeOut) void refreshPlan(true);
  });
  whenOpened(() => setTimeout(() => void (store.settings().claudeOut === false ? refreshPlan(true) : runner.account().then(() => refreshPlan(true))), 20_000));
  whenOpened(() => setTimeout(() => void refreshAgents(), 3_000));
  // New models on every agent and server: after the plan's first read, then once a day (newmodels.ts). No model call.
  whenOpened(() => {
    setTimeout(() => void checkModels(), 90_000);
    setInterval(() => void checkModels(), 6 * 3600_000).unref();
  });
  watchLimits();
  // Not for a thread that waits on the person, a limit's reset or a schedule: that could be hours of a laptop awake for nothing.
  tidy.start(() => automations.checkRunning() || store.threads().some((t) => runner.isRunning(t.id)));
  awake.start(() => automations.checkRunning() || store.threads().some((t) => runner.isRunning(t.id) && overview.stateOf(t.id, true).status === 'working'));
  breaker.init(() => {
    pushLimits();
    // Only what unattended work really waits for: a short rest between requests, or a model with a backup, is no news.
    const list = breaker.list().filter((b) => {
      const [pid, ...model] = b.key.split('::');
      return b.until - Date.now() > 10 * 60_000 && !!breaker.blocked(pid, model.join('::'));
    });
    const fresh = list.find((b) => !outKeys.includes(b.key));
    // One said before stays said while it is out at all, however little of it is left.
    outKeys = breaker.list().map((b) => b.key).filter((k) => outKeys.includes(k) || list.some((b) => b.key === k));
    if (fresh) notify('Out of quota', `${runner.modelLabel(fresh.key.includes('::') ? fresh.key : `${fresh.key}::`).trim() || fresh.key} is out (${outWords(fresh)}) until about ${whenAt(fresh.until)}. Unattended work waits; your own messages still go.`);
  });
  speechmodel.init({ push: (s) => win?.webContents.send('speech:state', s), log });
  plates.init({ log });
  parakeet.init({ log });
  agentprogram.init({
    push: (pid, s) => win?.webContents.send('agentprogram:state', pid, s),
    log,
    // Its program just arrived: an agent that is on and has listed no models yet is asked what it has.
    installed: (pid) => {
      for (const p of store.providers().filter((x) => (pid === 'node' ? x.kind === 'acp' && x.command === 'npx' : x.id === pid)))
        if (p.enabled && !agentmodels.known(p.id).length) void acp.test(p.id).catch(() => undefined);
    },
  });
  updates.init({
    push: (s) => win?.webContents.send('updates:state', s),
    log,
    // The window hides to the tray on close: let it really close.
    beforeInstall: () => {
      quitting = true;
    },
  });
  activity.init((e) => win?.webContents.send('activity:new', e));
  guard.init({
    send: (tid, text) => runner.send(tid, text, [], { machine: true }),
    interrupt: (tid) => runner.interrupt(tid),
    isRunning: (tid) => runner.isRunning(tid),
    onCheckpoint: (tid, go, itemId) => {
      automations.onCheckpoint(tid, go, itemId);
      // A teammate stopped at its limit is over: its lead is told, or it would wait on it for good.
      // The same for a thread of a Kip job: the job would never finish.
      if (!go) {
        const why = 'the person stopped it at its limit';
        crew.onTurn(tid, 'failed', why);
        kipwork.onTurn(tid, 'failed', why);
      }
    },
    held: (tid) => (unwatched.has(tid) || automations.inRun(tid)) && !!capWhy(),
  });
  flowsteps.init({
    log,
    githubToken: triggers.githubToken,
    // A workflow's "tell me": a notification here, and the linked Telegram chat and Discord home, cleaned like everything sent there.
    tellMe: async (title, text) => {
      const where = ['this computer'];
      notify(title, text);
      const clean = scrub(`${title}: ${text}`);
      if (await phone.tell(clean).catch(() => false)) where.push('Telegram');
      if (await discordbot.tell(clean).catch(() => false)) where.push('Discord');
      return where;
    },
  });
  automations.init({
    capped: overCap,
    barred: automationBarred,
    // The app's own tools that only look. Starting a thread, messaging one, delegating, clicking in a browser: those change things and need a grant.
    // Not hand_over: its card holds every thread's browser calls until someone answers, and nobody watches a run.
    freeTool: (tool) => kip.READS.includes(tool) || trim.ALLOWED.includes(tool) || codesearch.READ_ONLY.includes(tool) || (browser.READ_ONLY.includes(tool) && !tool.endsWith('__hand_over')) || pane.READ_ONLY.includes(tool),
    newThread: automationThread,
    send: (tid, text, machine) => runner.send(tid, text, [], { machine }),
    isRunning: (tid) => runner.isRunning(tid),
    changed: pushAutomations,
    notify,
    log,
    cwdOf: cwdOfThread,
    setBudget: (tid, usd) => runner.setBudget(tid, usd),
    digest: (since) => chief.digest(since, (tid) => runner.isRunning(tid)),
    changedSince: chief.changedSince,
    needsSig: () => chief.needsSig((tid) => runner.isRunning(tid)),
    freshSession: (tid) => runner.freshSession(tid),
    lastReply,
    stop: (tid) => void runner.interrupt(tid),
    hold: (tid, mode) => acp.hold(tid, mode),
    // A workflow's agent step on its own agent, model or mode. Another agent gets the conversation so far as text.
    retarget: async (tid, to) => {
      const t = store.thread(tid);
      if (!t) return 'the thread is gone';
      if (to.provider) {
        const prov = store.provider(to.provider);
        if (!prov) return `${to.provider} is not set up any more`;
        if (!prov.enabled) return `${prov.name} is turned off`;
        if ((t.provider ?? 'claude') !== to.provider) runner.setProvider(tid, to.provider, to.model ?? '');
        else if (to.model && t.model !== to.model) {
          if (prov.kind === 'acp') runner.setProvider(tid, to.provider, to.model);
          else await runner.setModel(tid, to.model);
        }
      }
      if (store.provider(store.thread(tid)?.provider ?? 'claude')?.kind === 'acp') return automations.holds(tid) ? acp.hold(tid, 'default') : null;
      if (to.mode && store.thread(tid)?.mode !== to.mode) await runner.setMode(tid, to.mode);
      return null;
    },
  });
  triggers.init({
    // Agents' own edits are not events: any thread at work in (or under) the folder.
    busyIn: (folder) => {
      const f = path.resolve(folder).toLowerCase();
      return store.threads().some((t) => {
        if (!runner.isRunning(t.id)) return false;
        const c = cwdOfThread(t.id);
        if (!c) return false;
        const cw = path.resolve(c).toLowerCase();
        return cw === f || cw.startsWith(f + path.sep) || f.startsWith(cw + path.sep);
      });
    },
    log,
  });
  /** A message to Kip from the phone page, Telegram or Discord. "Open Spotify" is done at once with no AI, as in his own box. */
  const fromAfar = async (text: string, before: ((tid: string) => void) | undefined, told: typeof phone.onTurn): Promise<string> => {
    const t = kipThread(false);
    before?.(t.id);
    // While he works, the message waits its turn like any other: its answer would be taken for the end of that turn.
    const at = runner.isRunning(t.id) ? null : await desktop.quickly(text);
    if (at === null) {
      await queue.submit(t.id, text, [], 'queue');
      crew.heard(t.id);
      prompts.sent();
      return t.id;
    }
    bus.item(t.id, { kind: 'user', id: `q:${store.id()}`, text: text.trim(), at: Date.now() });
    bus.item(t.id, { kind: 'text', id: `q:${store.id()}`, text: at });
    if (before) told(t.id, true, 'Kip', activity.redact(at), true, false);
    return t.id;
  };
  phone.init({
    view: () => {
      // With thread reading on, the phone gets the week's threads, not only the last few minutes.
      const all = (store.settings().phoneThreads ?? 'full') !== 'off';
      return scrub(
        overview.cleaned(activity.redact, () => {
          const st = islandState();
          return { asks: overview.allAsks((tid) => runner.isRunning(tid), activity.redact), threads: all ? overview.board((tid) => runner.isRunning(tid), 7).slice(0, 40) : st.threads, tasks: st.tasks, kip: st.kip };
        }),
      );
    },
    thread: (tid) => {
      if (!phoneSees(tid)) return null;
      const t = overview.cleaned(activity.redact, () => overview.phoneThread(tid, runner.isRunning(tid), activity.redact));
      const meta = store.thread(tid);
      if (t && meta) t.locked = phoneLock(meta) ?? undefined;
      return t;
    },
    // Not the person at the keyboard: unattended limits stay on.
    tell: async (tid, text) => {
      const meta = store.thread(tid);
      if (!meta || meta.side || !phoneSees(tid)) return 'That thread is gone.';
      const no = phoneLock(meta);
      if (no) return no;
      await queue.submit(tid, text, [], 'queue');
      crew.heard(tid);
      prompts.sent();
      return null;
    },
    // Stopping is allowed whatever the thread's mode (it only makes things safer), but only for a thread the page lists.
    stop: (tid) => {
      const meta = store.thread(tid);
      if (!meta || meta.side || !phoneSees(tid)) return 'That thread is gone.';
      personStops(tid, 'Stopped from the phone.', 'One of its threads was stopped from the phone.');
      void runner.interrupt(tid);
      return null;
    },
    decide: decideAny,
    askKip: (text, before) => fromAfar(text, before, phone.onTurn),
    changed: pushPhone,
    log,
  });
  // Linked computers ask for what the kip command may ask for, and get no more.
  link.init({
    newThread: async (project, o, peer) => {
      const p = kip.findProject(project);
      if (!p) throw new Error(`No project matches "${project}" on ${link.myName()}. Projects there: ${store.projects().map((x) => x.name).join(', ') || 'none'}.`);
      const who = kip.pickAgent(o.agent, o.model);
      if (typeof who === 'string') throw new Error(who);
      const t = await startUnattended(p.id, { ...who, picked: !!o.model, mode: kip.capMode(o.mode), worktree: o.worktree });
      bus.notice(t.id, 'info', `Started from ${peer.name}, one of your linked computers. It works under your unattended limits until you write in it yourself.`);
      return store.updateThread(t.id, { startedBy: 'link', linkFrom: peer.id }) ?? t;
    },
    submit: (tid, text) => {
      const cap = capWhy();
      if (cap) throw new Error(cap);
      return queue.submit(tid, text, [], 'queue', undefined, true);
    },
    locked: (t) => linkLock(t),
    listed: (tid) => phoneSees(tid),
    status: (t) => {
      const running = runner.isRunning(t.id);
      const st = overview.stateOf(t.id, running);
      const items = store.items(t.id);
      // What it waits for, so the person at the other computer knows whether to get up.
      const ask = items.find((i) => i.kind === 'approval' && i.status === 'pending');
      const line = ask?.kind === 'approval' ? `Asks: ${ask.title || overview.toolLine({ kind: 'tool', id: '', name: ask.toolName, input: ask.input ?? {}, status: 'running' })}` : st.line;
      return { id: t.id, title: t.title, project: store.project(t.projectId)?.name ?? '', agent: overview.agentName(t), status: st.status, line, mode: t.mode, updatedAt: t.updatedAt, ends: items.filter((i) => i.kind === 'result').length };
    },
    read: (t, last) => kip.readThread(t, last),
    stop: async (tid) => {
      // One that waits for a limit is not running, and would carry on at the reset: interrupt ends the wait.
      const was = runner.isRunning(tid) || waits(store.thread(tid));
      if (was) await runner.interrupt(tid);
      return was;
    },
    running: (tid) => runner.isRunning(tid),
    projects: () => store.projects().map((p) => p.name),
    scrub,
    machine: async () => {
      // A laptop with two cards draws its windows on the small one: NVIDIA's own tool names the one models run on.
      const nvidia = await new Promise<string>((done) => execFile('nvidia-smi', ['--query-gpu=name', '--format=csv,noheader'], { timeout: 5000, windowsHide: true }, (e, out) => done(e ? '' : String(out).split('\n')[0].trim().slice(0, 60))));
      const info = nvidia ? null : (await app.getGPUInfo('complete').catch(() => null)) as { auxAttributes?: { glRenderer?: string } } | null;
      const card = nvidia || cardName(info?.auxAttributes?.glRenderer ?? '');
      return [card, `${Math.round(os.totalmem() / 2 ** 30)} GB memory`].filter(Boolean).join(' · ');
    },
    busy: () => store.threads().filter((t) => runner.isRunning(t.id) && overview.stateOf(t.id, true).status === 'working').length,
    news: (peer, n) => {
      const said = farSay(peer.name, n);
      // In Kip's conversation too, when there is one: he is usually who started it, and it is there after a missed notification.
      const kipT = store.threads().find((t) => t.projectId === KIP);
      if (kipT) bus.notice(kipT.id, n.what === 'done' ? 'info' : 'warn', `${said.title}. ${said.body}`);
      if (win && win.isVisible() && win.isFocused()) return win.webContents.send('link:news', { ...said, what: n.what });
      if (!store.settings().notifications || !Notification.isSupported()) return;
      const shown = new Notification(store.settings().screenShare ? { title: 'Kip', body: 'Something needs a look.' } : { ...said, silent: n.what === 'done' });
      shown.on('click', () => {
        showWindow();
        tellPage('link:open');
      });
      shown.show();
    },
    looked: (v) => win?.webContents.send('link:looked', v),
    changed: () => win?.webContents.send('link:changed', link.state()),
    log,
  });
  link.sync();
  docker.init({ cwdOf: (tid) => cwdOfThread(tid) ?? null });
  trim.init();
  docker.warm();
  // A card nobody is there to answer would hold the run for half an hour.
  secretask.init({
    refuse: (tid) =>
      unwatched.has(tid) || automations.inRun(tid) || scan.owns(tid)
        ? 'This thread runs without the person at it (Kip, an automation, a scan or the kip command started it), so nobody can type a secret. Say in your answer which variable you need and stop there.'
        : null,
  });
  secretask.warm();
  databases.warm();
  codesearch.init({ cwdOf: (tid) => cwdOfThread(tid) ?? null });
  look.init({ cwdOf: (tid) => cwdOfThread(tid) ?? null });
  if (store.settings().lookTool) look.warm();
  codesearch.warm();
  trim.warm();
  kryptpay.warm();
  kryptbio.start();
  for (const h of HUBS) {
    h.init({ changed: () => runner.restartAll() });
    h.warm();
  }
  hubproxy.init({ confirm: acp.confirm });
  hubproxy.warm();
  databases.onConfirm(acp.confirm);
  share.init({ changed: (tid) => win?.webContents.send('share:changed', tid, share.state(tid)) });
  imagegen.init({ cwdOf: (tid) => cwdOfThread(tid) ?? null });
  imagegen.warm();
  android.init({ cwdOf: (tid) => cwdOfThread(tid) ?? null, changed: () => void android.state().then((s) => win?.webContents.send('android:changed', s)) });
  android.warm();
  vphone.init({ cwdOf: (tid) => cwdOfThread(tid) ?? null });
  vphone.warm();
  desktop.warm();
  desktop.init({
    refuse: (tid) => {
      const t = store.thread(tid);
      if (!t || t.projectId === KIP) return 'That thread cannot use the desktop.';
      if (t.side || t.crew || t.reviewOf) return 'Only a thread you run yourself can have the desktop: not a side chat, a teammate or a reviewer.';
      return null;
    },
    ownPids: () => [process.pid, ...app.getAppMetrics().map((m) => m.pid)],
    full: (tid) => {
      const t = store.thread(tid);
      if (!t) return false;
      const own = t.agent?.modes?.find((m) => m.id === t.agent?.mode);
      return own ? modeRank(own) === 4 : t.mode === 'bypassPermissions';
    },
    overlayAt: (p) => island.covers(p) || dock.covers(p) || float.covers(p) || center.covers(p),
    stop: (tid) => {
      personStops(tid, 'You stopped it.', 'You stopped one of its threads.');
      void runner.interrupt(tid);
    },
    confirm: (tid, tool, input, reason) => (store.provider(store.thread(tid)?.provider ?? 'claude')?.kind === 'acp' ? acp.confirm : runner.confirm)(tid, tool, input, reason),
    changed: () => win?.webContents.send('desktop:changed', desktop.state()),
    log,
  });
  // A log somebody sends then says why an agent had no computer tools.
  log('info', `Desktop control: ${desktop.reach()}`);
  // The Discord bot answers approvals and talks to Kip, like the Telegram one, for the people named in Settings. It never reads or messages other threads.
  discordbot.init({
    view: () =>
      scrub(
        overview.cleaned(activity.redact, () => {
          const st = islandState();
          return { asks: overview.allAsks((tid) => runner.isRunning(tid), activity.redact), threads: st.threads, tasks: st.tasks };
        }),
      ),
    decide: decideAny,
    askKip: (text, before) => fromAfar(text, before, discordbot.onTurn),
    changed: pushPhone,
    // Who the bot answers is saved only here: from the window's own list, or when a link made with a code becomes a name.
    saveNames: (names) => void win?.webContents.send('settings:changed', store.saveSettings({ discordNames: names })),
    log,
  });
  crew.init({
    newThread: (lead, o, byHand) => startUnattended(lead.projectId, o, lead.id, byHand),
    tell: (tid, text) => queue.submit(tid, text, [], 'queue', true),
    interrupt: (tid) => runner.interrupt(tid),
    isRunning: (tid) => runner.isRunning(tid),
    setMode: lowerMode,
    log,
    capped: capWhy,
    woke: (tid) => watchUnattended(tid, false),
  });
  // A thread's limit reset: a goal that waited for it goes on with its own words, so the turn counts as one of its tries.
  runner.onReset(async (tid) => {
    const g = store.thread(tid)?.goal;
    if (g?.status !== 'on' || !g.out) return false;
    await goal.resume(tid);
    return true;
  });
  // A wait that ends with nothing carrying on: for whoever went on waiting for the thread, its turn failed after all.
  runner.onWaitOver((tid, how, reason) => {
    // Another pick after the first: said once.
    if (how === 'moved' && movedOn.has(tid)) return;
    // Kept before they are told: this is what goes on with the thread (takenUp).
    if (how === 'moved') movedOn.set(tid, { goal: store.thread(tid)?.goal?.status === 'on', job: kipwork.openJobs().some((j) => j.tasks.some((x) => x.tid === tid && x.status === 'working')) });
    else movedOn.delete(tid);
    const why = overWords(how, reason);
    void goal.onTurn(tid, 'failed', how === 'moved' ? 'You picked another model during the wait. Carry on when you are ready.' : how === 'capped' ? reason : `${why[0].toUpperCase()}${why.slice(1).replace(/\.$/, '')}.`);
    // A review that was moved stays open: its findings come once the person presses Carry on, or it ends with Not now.
    if (how !== 'moved') reviewOver(tid);
    crew.onTurn(tid, 'failed', why);
    kipwork.onTurn(tid, 'failed', why);
    void reping.onTurn(tid, 'failed', why);
  });
  // Teammates cut off by the close first: the ones that wait for a limit go on by themselves.
  crew.recover();
  runner.rearmWaits();
  cliextra.load();
  cliseat.init({
    start: (pid, o) => startThread(pid, o),
    send: (tid, text, atts, how) => typed(tid, text, atts, how),
    decide: (tid, itemId, d) => decideAny(tid, itemId, d, 'terminal'),
    halt: (tid) => haltByPerson(tid),
    steerNow,
    unqueue: (tid, id) => queue.remove(tid, id),
    resumeQueue,
    rename: (tid, title) => {
      const m = store.thread(tid)?.projectId === KIP ? undefined : store.updateThread(tid, { title });
      if (m) emit({ type: 'meta', threadId: tid, meta: { ...m } });
    },
    kip: () => kipThread(false),
    limits: async () => {
      // Started in the background, nothing has read them: now that someone asks, they are, for a few seconds at most.
      if (quiet) await Promise.race([Promise.all([refreshPlan(false, true), refreshAgents(true)]), new Promise((r) => setTimeout(r, 6000))]);
      return limitList();
    },
    picture: async () => {
      for (const it of await clipboard.read()) if (it.types.includes('image/png')) return Buffer.from(await ((await it.getType('image/png')) as Blob).arrayBuffer());
      return null;
    },
    copy: (text) => void clipboard.writeText(text),
    project: (p) => win?.webContents.send('project:known', p),
    keep: (id, save, text) => void decideMemory(id, save, text, 'terminal'),
    changes: (tid) => scopeOf(tid, 'uncommitted'),
    diff: (tid, file, status) => scopeDiffOf(tid, 'uncommitted', file, status),
    scope: (tid, which) => scopeOf(tid, which),
    scopeDiff: (tid, which, file, status) => scopeDiffOf(tid, which, file, status),
    putBack: (tid, which, file) => putBack(tid, which, file),
    pull: (tid, cwd, draft) => openPull(tid, cwd, draft),
    search: (q) => search.search(q),
    agents: () => new Set(runner.agentPids().keys()),
    shells: () => new Set(terminal.pids().map((t) => t.pid)),
  });
  cli.init({
    newThread: async (pid, o) => {
      // Like a thread Kip starts: not on a model that is out, and not past the spending ceiling.
      refuseIfOut(o);
      const t = await startThread(pid, o);
      watchUnattended(t.id, true);
      return t;
    },
    submit: (tid, text, atts = []) => {
      // A message from a script is work that starts by itself, like Kip's message_thread.
      const cap = capWhy();
      if (cap) throw new Error(cap);
      return queue.submit(tid, text, atts, 'queue', undefined, true);
    },
    // Never more than the person's own limit for a run nobody watches.
    budget: (tid, usd) => {
      const s = store.settings();
      runner.setBudget(tid, s.unattendedLimits !== false && s.runLimits.usd > 0 ? Math.min(usd, s.runLimits.usd) : usd);
    },
    interrupt: (tid) => runner.interrupt(tid),
    isRunning: (tid) => runner.isRunning(tid),
    runAutomation: async (aid) => (await automations.run(aid, 'manual', undefined, true)).error ?? null,
    open: (tid) => (tid ? openThread(tid) : showWindow()),
    project: (p) => win?.webContents.send('project:known', p),
    log,
  });
  kiplook.init({
    settings: () => store.settings(),
    save: (patch) => void wearLook(patch),
    said: (text, id) => win?.webContents.send('kiplook:said', text, id),
    fence: automations.fence,
    tryOut: widgets.tryOut,
  });
  kipset.init({ settings: () => store.settings(), save: (patch) => saveFromApp?.(patch), pick: kip.pickAgent, other: (a, b) => a !== b && !!breaker.handOnly(b, a) });
  kip.init({
    confirm: (tid, tool, input, reason) => (store.provider(store.thread(tid)?.provider ?? 'claude')?.kind === 'acp' ? acp.confirm : runner.confirm)(tid, tool, input, reason),
    scratch: () => {
      const p = store.addScratch();
      win?.webContents.send('project:known', p);
      return p;
    },
    noComputer: () =>
      desktop.reach() !== 'act'
        ? 'Desktop control is off. Offer to turn it on (change_settings, desktop_control: true): the user gets a card to say yes to.'
        : store.settings().desktopOneWindow
          ? 'The user chose to pick a window each time (Plugins, Desktop control), which only works at the computer. They can untick it there.'
          : null,
    // Marked, so an approved plan can't take a thread Kip started past his cap.
    newThread: async (pid, o) => {
      const t = await startUnattended(pid, o);
      return store.updateThread(t.id, { startedBy: 'kip' }) ?? t;
    },
    noCopies: async (pid) => {
      const p = store.project(pid);
      const st = p && (await git.status(p.path));
      if (!p || !st?.isRepo || st.unborn) return `${p?.name ?? 'the project'} has no git commit to copy from`;
      return st.files.length ? `${p.name} has changes that are not committed, and a copy would not have them` : null;
    },
    send: (tid, text) => runner.send(tid, text),
    interrupt: (tid) => runner.interrupt(tid),
    archive: (tid) => settle.settle(tid),
    unarchive: (tid) => settle.unsettle(tid),
    pin: (tid, on) => {
      const m = store.updateThread(tid, { pinned: on });
      if (m) emit({ type: 'meta', threadId: tid, meta: { ...m } });
      dock.push();
    },
    isRunning: (tid) => runner.isRunning(tid),
    rows: limitList,
    open: openThread,
    project: (p) => win?.webContents.send('project:known', p),
    capped: capWhy,
    runAutomation: async (aid) => (await automations.run(aid, 'manual', undefined, true)).error ?? null,
    saveAutomation: (a) => {
      automations.save(a);
      pushAutomations();
    },
    removeAutomation: (aid) => {
      automations.remove(aid);
      pushAutomations();
    },
    askedFrom: (tid) => {
      const telegram = phone.asking(tid);
      const discord = discordbot.asking(tid);
      return telegram || discord ? { telegram, discord } : undefined;
    },
    log: (msg) => log('info', `kip: ${msg}`),
  });
  kipwork.init({
    capped: capWhy,
    busy: (tid) => guard.willRetry(tid) || crew.busy(tid),
    kipThread: () => kipThread(false),
    changed: () => {
      win?.webContents.send('kip:work', kipwork.state());
      island.push();
      float.push();
    },
    log,
  });
  // A lead whose teammates the close cut off gets no answer to go on with, and a job it works for would wait on it for good.
  for (const lead of crew.cutLeads()) kipwork.onTurn(lead, 'failed', kipwork.CLOSED);
  const page: OverlayDeps = {
    preload: path.join(__dirname, 'preload.js'),
    load: (w, hash) => void (DEV_URL ? w.loadURL(`${DEV_URL}#${hash}`) : w.loadFile(path.join(__dirname, '../dist/index.html'), { hash })),
  };
  island.init({
    ...page,
    state: islandState,
    log,
  });
  if (quiet && store.settings().island) island.hide(opened);
  whenOpened(() => store.settings().island && island.show());
  dock.init({
    ...page,
    state: dockState,
    side: () => (store.settings().dockSide === 'left' ? 'left' : 'right'),
  });
  whenOpened(() => store.settings().dock && dock.show());
  float.init({
    ...page,
    state: () => {
      const { kip, asks, voiceKey, voicePress } = islandState();
      return { tid: kip.tid, running: kip.running, line: kip.line, chat: overview.kipChat(), asks, voiceKey, voicePress, desk: desktop.reach() === 'act', size: floatSize(store.settings().floatSize) };
    },
    size: () => floatSize(store.settings().floatSize),
    spot: () => store.settings().floatAt,
    saveSpot: (p) => void store.saveSettings({ floatAt: p }),
    islandOn: () => store.settings().island,
    openApp: showWindow,
    turnOff: () => setFloat(false),
    quiet: () => !!testEnv('KRYPT_STAY_HIDDEN'),
    log,
  });
  whenOpened(syncFloat);
  live.init({
    ...page,
    icon: path.join(__dirname, '../resources/krypt.png'),
    dress: (w) => {
      applog.watch(w.webContents, 'live');
      widgets.guard(w.webContents);
      w.webContents.setZoomMode('isolated');
      w.webContents.setWindowOpenHandler(({ url }) => {
        if (/^https?:\/\//.test(url)) void openExternal(url);
        return { action: 'deny' };
      });
      w.webContents.on('will-navigate', (e) => void (w.webContents.getURL() && e.preventDefault()));
    },
    overlay: () => (process.platform === 'darwin' ? undefined : buttons()),
    background: () => (isLight() ? '#EEEEF2' : '#050409'),
    threads: () => overview.live((tid) => runner.isRunning(tid)),
    cwd: (tid) => cwdOfThread(tid) ?? null,
    pinned: () => !!store.settings().livePinned,
    savePinned: (on) => void store.saveSettings({ livePinned: on }),
    bounds: () => store.settings().liveBounds,
    saveBounds: (b) => void store.saveSettings({ liveBounds: b }),
    quiet: () => !!testEnv('KRYPT_STAY_HIDDEN'),
  });
  center.init({
    opening: opened,
    ...page,
    state: centerState,
    on: () => store.settings().center !== false,
    key: () => centerKey(store.settings().centerKey),
    quiet: () => !!testEnv('KRYPT_STAY_HIDDEN'),
    log,
  });
  chromeMounted = browser.mounted();
  const syncChrome = (connected: boolean): void => {
    // Remember the extension, at most once a day: threads keep the chrome tools while it was seen lately.
    if (connected && Date.now() - (store.settings().browserSeen ?? 0) > 24 * 3600_000) store.saveSettings({ browserSeen: Date.now() });
    // Sessions restart only when the tools appear or go for good, not each time Chrome opens or closes.
    const now = browser.mounted();
    if (now !== chromeMounted) {
      chromeMounted = now;
      runner.restartAll();
    }
  };
  // Also hourly: a connection that stays up keeps its stamp fresh, and two weeks unseen take the tools away when they end, not at the next event.
  setInterval(() => syncChrome(browser.connected()), 3600_000).unref();
  browser.start({
    onChange: (st) => {
      syncChrome(st.connected);
      win?.webContents.send('browser:status', browserState());
    },
    confirm: async (title, detail) => {
      const r = await dialog.showMessageBox({ type: 'warning', title: 'Kip Agent', message: title, detail, buttons: ['Allow', 'Deny'], defaultId: 1, cancelId: 1, noLink: true });
      return r.response === 0;
    },
    log,
  });
  syncTray();
  syncLogin(true);
  // Started hidden but with nothing to run in the background: show the window after all.
  // KRYPT_STAY_HIDDEN (development builds): a test copy never comes up on the person's screen.
  if (startHidden && !tray && !testEnv('KRYPT_STAY_HIDDEN')) showWindow();
  if (quiet) log('info', 'started in the background: the window and the rest load when Kip is opened');
  if (store.settings().discordPresence) startPresence();
  // Local model servers that are already running show up without a visit to Settings.
  // A moment later: the first request loads node's web client, which held the window back while it was drawing.
  whenOpened(() => setTimeout(() =>
    void providers
      .detectLocal()
      .then(pushProviders)
      .then(() => localwindow.learn())
      .then((changed) => {
        if (!changed) return;
        settleDefault();
        pushProviders();
      }), 1500).unref?.());
}).catch((e: Error) => {
  log('error', `start-up: ${e?.stack ?? String(e)}`);
  // With no window the app would sit there unseen and keep the next start from opening one.
  if (win || quitting) return;
  watchdog.stop();
  dialog.showErrorBox('Kip Agent', `Kip Agent could not start: ${e?.message ?? String(e)}\n\nStart it again. If it keeps happening, restart the computer.`);
  app.exit(1);
});

/** The preview's own session: a page there gets no permissions, and reads files only from where the person works. */
/** Every preview session, the shared one and each browser profile's, gets this before a page loads in it. */
function hardenPreview(ses: Electron.Session): void {
  // No camera, microphone, location, notifications, clipboard, or launching other apps (openExternal is a permission too).
  ses.setPermissionRequestHandler((_wc, _perm, cb) => cb(false));
  ses.setPermissionCheckHandler(() => false);
  const win32 = process.platform === 'win32';
  const norm = (p: string): string => (win32 ? path.resolve(p).toLowerCase() : path.resolve(p));
  const roots = (): string[] => {
    const out = store.projects().map((p) => p.path);
    out.push(path.join(app.getPath('userData'), 'worktrees'));
    // A file the person opened in the preview themselves: its folder.
    for (const t of store.threads()) {
      if (!t.preview?.startsWith('file:')) continue;
      try {
        out.push(path.dirname(fileURLToPath(t.preview)));
      } catch {
        /* not a path */
      }
    }
    return out.map(norm);
  };
  ses.protocol.handle('file', (req) => {
    let p: string;
    try {
      p = norm(fileURLToPath(req.url));
    } catch {
      return new Response('Not a file.', { status: 400 });
    }
    if (!roots().some((r) => p === r || p.startsWith(r + path.sep))) return new Response('The preview reads files only from your projects.', { status: 403 });
    return net.fetch(req.url, { bypassCustomProtocolHandlers: true });
  });
}

// The preview panel's <webview>: a plain page, no preload and no Node, and links leave for the real browser.
app.on('web-contents-created', (_e, contents) => {
  contents.on('will-attach-webview', (e, prefs, params) => {
    delete (prefs as { preload?: string }).preload;
    prefs.nodeIntegration = false;
    prefs.contextIsolation = true;
    prefs.sandbox = true;
    // Only the preview sessions: the shared one, or a browser profile that exists.
    if (!/^(https?|file):/i.test(params.src) || !profiles.allowed(params.partition)) e.preventDefault();
  });
  // Electron has no right-click menu of its own: copy, paste and spelling, in the app's windows and the preview page.
  contents.on('context-menu', (_ev, p) => {
    const owner = BrowserWindow.fromWebContents(contents.hostWebContents ?? contents);
    // The agents' hidden preview pages are windows too: no menu comes up from one.
    if (!owner || owner.isDestroyed() || !owner.isVisible()) return;
    if (!p.isEditable && !p.selectionText.trim()) return;
    const on = (f: () => void) => () => void (!contents.isDestroyed() && f());
    const items: Electron.MenuItemConstructorOptions[] = [];
    if (p.isEditable && p.misspelledWord && p.dictionarySuggestions.length) {
      for (const word of p.dictionarySuggestions) items.push({ label: word.replace(/&/g, '&&'), click: on(() => contents.replaceMisspelling(word)) });
      items.push({ type: 'separator' });
    }
    if (p.isEditable) items.push({ label: 'Cut', enabled: p.editFlags.canCut, click: on(() => contents.cut()) });
    items.push({ label: 'Copy', enabled: p.editFlags.canCopy, click: on(() => contents.copy()) });
    if (p.isEditable) items.push({ label: 'Paste', enabled: p.editFlags.canPaste, click: on(() => contents.paste()) });
    items.push({ label: 'Select all', enabled: p.editFlags.canSelectAll, click: on(() => contents.selectAll()) });
    Menu.buildFromTemplate(items).popup({ window: owner });
  });
  if (contents.getType() === 'webview') {
    contents.setWindowOpenHandler(({ url }) => {
      if (/^https?:\/\//.test(url)) void openExternal(url);
      return { action: 'deny' };
    });
  }
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin' && !tray) app.quit();
});
app.on('activate', () => showWindow());
app.on('before-quit', () => {
  quitting = true;
  awake.stop();
  pane.stop();
  vphone.stop();
  android.shutdown();
  ocr.shutdown();
  imagegen.stop();
  share.shutdown();
  link.shutdown();
  recording.shutdown();
  docker.stop();
  secretask.stop();
  databases.stop();
  hubproxy.stop();
  codesearch.stop();
  trim.stop();
  look.stop();
  findings.stop();
  learn.shutdown();
  brain.stop();
  parakeet.stop();
  kryptpay.stop();
  kip.stop();
  kryptbio.stop();
  goal.shutdown();
  reping.shutdown();
  hooks.shutdown();
  verify.shutdown();
  desktop.shutdown();
  island.hide();
  dock.hide();
  float.hide();
  center.stop();
  triggers.shutdown();
  phone.shutdown();
  discordbot.shutdown();
  prwatch.shutdown();
  settle.shutdown();
  crew.shutdown();
  cli.shutdown();
  free.stop();
  automations.shutdown();
  runner.shutdown();
  terminal.shutdown();
  store.close();
  search.stop();
  journal.close();
});
// Windows ends the session (a shutdown, a sign-out) without a before-quit, and a laptop may not wake up from its sleep.
app.on('browser-window-created', (_e, w) => {
  w.on('query-session-end', () => store.close());
  w.on('session-end', () => store.close());
});
void app.whenReady().then(() => powerMonitor.on('suspend', () => store.flush()));
app.on('will-quit', stopDiscordPresence);
