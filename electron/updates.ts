import { app, net, shell } from 'electron';
import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { UpdateState } from '../shared/types';
import { compare, pickGithub, pickRelease, releaseFileName, RELEASE_REPO, repoOk, trustedDownload, type Release } from '../shared/release';
import * as store from './store';
import { testEnv } from './testenv';

// App updates: a little after start and every six hours, the app asks GitHub for the public repository's
// latest release (RELEASE_REPO in shared/release.ts, when it is set) and reads its own download page on krypt.cc,
// the way Krypt Marketo reads its own. The higher version wins; at the same version GitHub's file does, because
// it comes with a hash to check. When an installer has a higher version than this install, it is
// downloaded to the app's own folder (by itself with Update automatically on, else when the person presses
// Download), and Install runs it and closes the app so the installer can replace it. Not to Downloads: Install
// runs the file, and anything can put a file of the installer's name there.
// The page and the repository are fixed in the code, never a setting and never the environment in an installed
// app, because an update is code that runs. Only that repository's own release files and installers on krypt.cc's
// own hosts are fetched, a file GitHub gave a hash for must match it, and the requests carry nothing about the
// person or the install. A development build checks nothing unless KRYPT_UPDATE_URL points it at a test page
// (or KRYPT_UPDATE_API and KRYPT_UPDATE_REPO at a stand-in for GitHub), and then it never runs what it downloaded.

export const RELEASE_PAGE = 'https://krypt.cc/kip';
const FIRST_CHECK_MS = 45_000;
const EVERY_MS = 6 * 3600_000;

let state: UpdateState = { status: 'idle', current: app.getVersion(), feed: false };
let push: (s: UpdateState) => void = () => undefined;
let log: (level: 'info' | 'warn', text: string) => void = () => undefined;
let beforeInstall: () => void = () => undefined;
/** The installer for this computer at the newer version, once found, and its hash when GitHub gave one. */
let file: string | null = null;
let sha256: string | null = null;
let saved: string | null = null;
let busy = false;

const set = (patch: Partial<UpdateState>): void => {
  state = { ...state, ...patch };
  push(state);
};

const testPage = (): string | undefined => testEnv('KRYPT_UPDATE_URL');
const testApi = (): string | undefined => testEnv('KRYPT_UPDATE_API');
/** A test feed of either kind: its files are never run, and they go to the export folder. */
const testing = (): boolean => !!(testPage() || testApi());
const extras = (): string[] => [testPage(), testApi()].filter((x): x is string => !!x);
const page = (): string | null => testPage() ?? (app.isPackaged ? RELEASE_PAGE : null);
/** The repository asked, or null: the constant in an installed app, a stand-in's own in a development build. */
const repo = (): string | null => {
  const r = testApi() ? (testEnv('KRYPT_UPDATE_REPO') ?? '') : app.isPackaged ? RELEASE_REPO : '';
  return r && repoOk(r) ? r : null;
};
const api = (): string => (testApi() ?? 'https://api.github.com').replace(/\/$/, '');
/** Where the installer goes: a folder only the app writes to, or a test feed's own folder. */
const dir = (): string => (testing() ? (testEnv('KRYPT_EXPORT_DIR') ?? app.getPath('temp')) : path.join(app.getPath('userData'), 'updates'));
/** Installers of other versions, and downloads that never finished, go. */
function tidy(keep: string | null): void {
  if (testing()) return;
  try {
    for (const f of fs.readdirSync(dir())) if (!keep || path.join(dir(), f) !== keep) fs.rmSync(path.join(dir(), f), { force: true });
  } catch {
    // No folder yet.
  }
}
const brief = (e: unknown): string => ((e as Error)?.message || String(e)).split('\n')[0].slice(0, 200);

const hashOf = (f: string): Promise<string> =>
  new Promise((resolve, reject) => {
    const h = crypto.createHash('sha256');
    fs.createReadStream(f)
      .on('data', (d) => h.update(d))
      .on('error', reject)
      .on('end', () => resolve(h.digest('hex')));
  });

/** The repository's latest release on GitHub. Throws when GitHub will not say (no release yet, busy, the hourly limit for this address). */
async function fromGithub(r: string): Promise<Release | null> {
  const res = await net.fetch(`${api()}/repos/${r}/releases/latest`, { headers: { accept: 'application/vnd.github+json' }, signal: AbortSignal.timeout(15_000), cache: 'no-store' });
  if (!res.ok) throw new Error(`GitHub answered ${res.status}`);
  return pickGithub(JSON.parse((await res.text()).slice(0, 2_000_000)), r, process.platform, process.arch, extras());
}
/** The download page on krypt.cc. */
async function fromPage(url: string): Promise<Release | null> {
  const res = await net.fetch(url, { signal: AbortSignal.timeout(15_000), cache: 'no-store' });
  if (!res.ok) throw new Error(`krypt.cc answered ${res.status}`);
  return pickRelease(await res.text(), process.platform, process.arch, extras());
}
/**
 * Both places, and the better answer: the higher version; at the same version the one with a file for this
 * computer, GitHub's first. One of them failing is not an error while the other answers.
 */
async function newest(): Promise<{ r: Release | null; from: 'github' | 'page' }> {
  const url = page();
  const r = repo();
  const [g, p] = await Promise.allSettled([r ? fromGithub(r) : Promise.resolve(null), url ? fromPage(url) : Promise.resolve(null)]);
  if (g.status === 'rejected' && r) log('info', `Update check, GitHub: ${brief(g.reason)}`);
  if (p.status === 'rejected' && g.status === 'rejected' && r) throw new Error(`${brief(g.reason)}, and ${brief(p.reason)}`);
  if (p.status === 'rejected' && !r) throw p.reason;
  const gh = g.status === 'fulfilled' ? g.value : null;
  const pg = p.status === 'fulfilled' ? p.value : null;
  if (!gh || !pg) return gh ? { r: gh, from: 'github' } : { r: pg, from: 'page' };
  const c = compare(gh.version, pg.version);
  if (c !== 0) return c > 0 ? { r: gh, from: 'github' } : { r: pg, from: 'page' };
  return gh.file || !pg.file ? { r: gh, from: 'github' } : { r: pg, from: 'page' };
}
const releasesPage = (): string => (repo() && !testApi() ? `https://github.com/${repo()}/releases/latest` : RELEASE_PAGE);

export function init(o: { push: (s: UpdateState) => void; log: (level: 'info' | 'warn', text: string) => void; beforeInstall: () => void }): void {
  push = o.push;
  log = o.log;
  beforeInstall = o.beforeInstall;
  state = { ...state, feed: !!(page() || repo()), page: RELEASE_PAGE };
  if (!state.feed) return;
  const tick = (): void => {
    if (store.settings().autoUpdate !== false && !busy && state.status !== 'ready') void check(false);
  };
  setTimeout(tick, FIRST_CHECK_MS).unref?.();
  setInterval(tick, EVERY_MS).unref?.();
}

export const current = (): UpdateState => state;

/** Look for an update. By hand it downloads by itself only when automatic updates are on. */
/** A check the app made by itself that failed is tried once more after this long. */
const RETRY_MS = 2 * 60_000;
/** Whether the failed check has had its one more try: a success sets it back. */
let retried = false;

export async function check(byHand: boolean): Promise<UpdateState> {
  if (!(page() || repo()) || busy || state.status === 'checking' || state.status === 'downloading') return state;
  const was = state;
  set({ status: 'checking', error: undefined });
  try {
    const { r, from } = await newest();
    retried = false;
    if (!r || compare(r.version, app.getVersion()) <= 0) {
      file = null;
      sha256 = null;
      set({ status: 'current', version: undefined, percent: undefined, checkedAt: Date.now() });
      return state;
    }
    file = r.file ?? null;
    sha256 = r.sha256 ?? null;
    const where = from === 'github' ? releasesPage() : RELEASE_PAGE;
    const dest = file ? path.join(dir(), releaseFileName(file)) : null;
    tidy(dest);
    // Downloaded on an earlier start: ready without fetching it again, when it is still the file that was published.
    if (dest && fs.existsSync(dest) && fs.statSync(dest).size > 1_000_000) {
      if (!sha256 || (await hashOf(dest).catch(() => '')) === sha256) {
        saved = dest;
        set({ status: 'ready', version: r.version, percent: 100, canInstall: true, page: where, checkedAt: Date.now() });
        return state;
      }
      fs.rmSync(dest, { force: true });
    }
    if (state.version !== r.version) log('info', `Kip Agent ${r.version} is out (this is ${app.getVersion()}), from ${from === 'github' ? 'GitHub' : 'krypt.cc'}.`);
    set({ status: 'available', version: r.version, canInstall: !!file, page: where, checkedAt: Date.now() });
    if (file && store.settings().autoUpdate !== false) void download();
  } catch (e) {
    // A check that fails keeps an installer already downloaded and checked: Install stays.
    if (was.status === 'ready' && saved && fs.existsSync(saved)) set({ ...was, error: undefined });
    // A check the app made by itself says nothing in the window when it fails (on 2026-12-20 the first one after a
    // fresh install timed out on a slow first connection, and Settings showed an error): it tries once more in two
    // minutes, then at the usual time. Only a check by hand shows the error.
    else if (!byHand) {
      set({ ...was, status: was.status === 'checking' ? 'idle' : was.status });
      if (!retried) {
        retried = true;
        setTimeout(() => void check(false), RETRY_MS).unref?.();
      }
    } else set({ status: 'error', error: brief(e) });
    if (!byHand) log('warn', `Update check: ${brief(e)}`);
  }
  return state;
}

/** Fetch the installer into the app's folder. Progress goes out as `percent`. */
export async function download(): Promise<UpdateState> {
  if (!file || busy || state.status !== 'available') return state;
  if (!trustedDownload(file, extras(), repo() ?? '')) {
    set({ status: 'error', error: 'That download is not on krypt.cc or in Kip Agent’s own releases, so it will not be fetched.' });
    return state;
  }
  busy = true;
  const dest = path.join(dir(), releaseFileName(file));
  const part = `${dest}.part`;
  set({ status: 'downloading', percent: 0 });
  // A connection that sends nothing for a minute is given up, so a stalled download cannot hold the updater until a restart.
  const ac = new AbortController();
  let idle: ReturnType<typeof setTimeout> | undefined;
  const poke = (): void => {
    clearTimeout(idle);
    idle = setTimeout(() => ac.abort(new Error('nothing arrived for a minute')), 60_000);
  };
  // The waits race this as well, so the timer ends them whether or not the request itself gives up on abort.
  const stalled = new Promise<never>((_, no) => ac.signal.addEventListener('abort', () => no(ac.signal.reason), { once: true }));
  stalled.catch(() => undefined);
  try {
    fs.mkdirSync(dir(), { recursive: true });
    poke();
    const res = await Promise.race([net.fetch(file, { cache: 'no-store', signal: ac.signal }), stalled]);
    if (!res.ok || !res.body) throw new Error(`the server answered ${res.status}`);
    const total = Number(res.headers.get('content-length')) || 0;
    const out = fs.createWriteStream(part);
    // A failed write (a full disk, a locked file) destroys the stream: read `errored` rather than wait for a 'drain' that never comes.
    out.on('error', () => undefined);
    const reader = res.body.getReader();
    let got = 0;
    let shown = 0;
    try {
      for (;;) {
        const { done, value } = await Promise.race([reader.read(), stalled]);
        if (done) break;
        poke();
        got += value.byteLength;
        if (out.destroyed) throw out.errored ?? new Error('the installer could not be written');
        if (!out.write(Buffer.from(value)))
          await new Promise<void>((r) => {
            const go = (): void => {
              out.off('drain', go);
              out.off('close', go);
              r();
            };
            out.once('drain', go);
            out.once('close', go);
          });
        const pct = total ? Math.floor((got / total) * 100) : 0;
        if (pct !== shown) set({ percent: (shown = pct) });
      }
    } finally {
      clearTimeout(idle);
      // Closed, not only ended: the file is renamed next, and a destroyed stream never finishes.
      await new Promise<void>((r) => {
        if (out.closed) return r();
        out.once('close', () => r());
        if (!out.destroyed) out.end();
      });
    }
    if (out.errored) throw out.errored;
    if (total && got !== total) throw new Error(`the download stopped early (${got} of ${total} bytes)`);
    if (got < 1_000_000) throw new Error('the file is too small to be the installer');
    // GitHub publishes each release file's hash: a file that is not that one is never offered to Install.
    if (sha256 && (await hashOf(part)) !== sha256) throw new Error('the file does not match the hash GitHub published for it');
    fs.rmSync(dest, { force: true });
    fs.renameSync(part, dest);
    saved = dest;
    set({ status: 'ready', percent: 100 });
    log('info', `Update ${state.version} downloaded: ${dest}`);
  } catch (e) {
    fs.rmSync(part, { force: true });
    const why = brief(ac.signal.aborted ? ac.signal.reason : e);
    set({ status: 'error', error: `Download failed: ${why}` });
    log('warn', `Update download failed: ${why}`);
  } finally {
    clearTimeout(idle);
    ac.abort();
    busy = false;
  }
  return state;
}

/** Run the downloaded installer (on a Mac, open the disk image) and close the app: neither system replaces one that is running. */
export async function install(): Promise<void> {
  if (state.status !== 'ready' || !saved || !fs.existsSync(saved)) return;
  if (testing()) {
    // A test feed's file is never run.
    log('info', `Update: would run ${saved} (test feed)`);
    return;
  }
  if (process.platform === 'win32') {
    beforeInstall();
    spawn(saved, [], { detached: true, stdio: 'ignore' }).unref();
    log('info', `Running the installer ${saved} and closing`);
    setTimeout(() => app.quit(), 800);
    return;
  }
  const err = await shell.openPath(saved);
  if (err) return set({ status: 'error', error: `Could not open the installer: ${err}` });
  // Finder will not replace an app that is running. Only once the disk image is open, so a failure leaves the app here to say so.
  if (process.platform === 'darwin') {
    beforeInstall();
    log('info', `Opened the disk image ${saved} and closing`);
    setTimeout(() => app.quit(), 800);
  }
}
