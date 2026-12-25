// What a plugin needs on this computer, fetched on the person's own press (Plugins, Set up), so nobody hunts for a
// download page or types a command. Programs come through the system's own package manager (winget on Windows, Homebrew
// on a Mac when it is there), by the exact package names below and no others; Piper and its voice come from their own
// pages and are kept only when their SHA-256 is the one written here; the search model is pulled by the person's Ollama.
//
// The rule: nothing here starts by itself, and only the window can ask (never Kip, an agent, an automation, the phone or
// the CLI). The page names what it gets, from whom and how big before the press. Linux needs a password for installs, so
// there the guide shows the command instead. KRYPT_PACKS_TEST (development builds) names a script that stands in for
// winget and Homebrew; KRYPT_PIPER_URL a stand-in for the two download pages.
import { app, net, shell } from 'electron';
import { execFile, spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { PACKS, type PackId, type PackState } from '../shared/pluginsetup';
import { forgetPath, onPath } from './agentpaths';
import * as codesearch from './codesearch';
import * as store from './store';
import { testEnv } from './testenv';

type Live = Pick<PackState, 'status' | 'percent' | 'error'>;
const live = new Map<PackId, Live>();
let push: (s: PackState[]) => void = () => undefined;
let changed: () => void = () => undefined;
let log: (level: 'info' | 'warn', text: string) => void = () => undefined;
export function init(o: { push: typeof push; changed: typeof changed; log: typeof log }): void {
  push = o.push;
  changed = o.changed;
  log = o.log;
}

const win = process.platform === 'win32';
const mac = process.platform === 'darwin';
const brief = (t: unknown): string => String((t as Error)?.message ?? t).replace(/[\x00-\x1f\x7f]+/g, ' ').trim().slice(0, 220);
const isPack = (id: string): id is PackId => Object.keys(PACKS).includes(id);

/** winget or Homebrew, by full path: the app's own PATH may hold neither. */
function manager(): string | null {
  const at = win ? [path.join(process.env.LOCALAPPDATA ?? path.join(os.homedir(), 'AppData', 'Local'), 'Microsoft', 'WindowsApps', 'winget.exe')] : mac ? ['/opt/homebrew/bin/brew', '/usr/local/bin/brew'] : [];
  // winget.exe there is a link Windows resolves itself: existsSync says no to it, lstat finds it.
  return at.find((f) => { try { return !!fs.lstatSync(f); } catch { return false; } }) ?? null;
}

/** A program's own shortcut in the Start menu, or its app on a Mac. */
function shortcut(name: string): string | null {
  if (mac) return [path.join('/Applications', `${name}.app`), path.join(os.homedir(), 'Applications', `${name}.app`)].find((f) => fs.existsSync(f)) ?? null;
  if (!win) return null;
  const want = `${name}.lnk`.toLowerCase();
  const menus = [process.env.APPDATA, process.env.ProgramData].filter((d): d is string => !!d).map((d) => path.join(d, 'Microsoft', 'Windows', 'Start Menu', 'Programs'));
  for (const m of menus) {
    try {
      for (const e of fs.readdirSync(m, { withFileTypes: true })) {
        if (e.isFile() && e.name.toLowerCase() === want) return path.join(m, e.name);
        if (!e.isDirectory()) continue;
        const deep = fs.readdirSync(path.join(m, e.name)).find((f) => f.toLowerCase() === want);
        if (deep) return path.join(m, e.name, deep);
      }
    } catch {
      // no such folder
    }
  }
  return null;
}

const voiceDir = (): string => path.join(app.getPath('userData'), 'plugin-programs', 'piper');
const VOICE = 'en_US-lessac-medium.onnx';
const file = (f?: string): boolean => { try { return !!f && fs.statSync(f).isFile(); } catch { return false; } };

function have(id: PackId): boolean {
  const p = PACKS[id];
  const fake = testEnv('KRYPT_PACKS_TEST');
  if (fake && (p.winget || p.brew)) return fs.existsSync(`${fake}.${id}`);
  if (id === 'piper') return file(store.settings().piperProgram) && file(store.settings().piperModel);
  if (id === 'searchmodel') return false;
  return !!(p.exe && onPath(p.exe)) || !!(p.app && shortcut(p.app));
}

function can(id: PackId): boolean {
  const p = PACKS[id];
  if (id === 'piper') return win && process.arch === 'x64';
  if (id === 'searchmodel') return true;
  if (testEnv('KRYPT_PACKS_TEST')) return !!(win ? p.winget : p.brew);
  return !!(win ? p.winget : mac ? p.brew : null) && !!manager();
}

export const state = (): PackState[] =>
  (Object.keys(PACKS) as PackId[]).map((id) => ({ id, have: have(id), can: can(id), opens: !!PACKS[id].app && !!shortcut(PACKS[id].app!), ...(live.get(id) ?? { status: 'idle' as const }) }));

function set(id: PackId, v: Live): void {
  live.set(id, v);
  push(state());
}

/**
 * Windows gives a running program the PATH it started with, so something installed since would stay unseen until Kip is
 * opened again. Folders added to the person's or the computer's PATH are added to the app's own.
 */
export async function freshPath(): Promise<void> {
  if (!win) return;
  const reg = path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'reg.exe');
  const read = (key: string): Promise<string> => new Promise((done) => execFile(reg, ['query', key, '/v', 'Path'], { windowsHide: true, timeout: 5_000 }, (e, out) => done(e ? '' : /\sREG_(?:EXPAND_)?SZ\s+(.*)/.exec(String(out))?.[1]?.trim() ?? '')));
  const both = await Promise.all([read('HKLM\\SYSTEM\\CurrentControlSet\\Control\\Session Manager\\Environment'), read('HKCU\\Environment')]);
  const now = (process.env.PATH ?? '').split(';').filter(Boolean);
  const norm = (d: string): string => d.replace(/[\\/]+$/, '').toLowerCase();
  const seen = new Set(now.map(norm));
  const more = both.join(';').split(';').map((d) => d.trim().replace(/%([^%]+)%/g, (all, n: string) => process.env[n] ?? all)).filter((d) => d && !d.includes('%') && !seen.has(norm(d)) && !!seen.add(norm(d)));
  if (more.length) process.env.PATH = [...now, ...more].join(';');
  forgetPath();
}

/** Run the package manager for one package. Its own words come back only when it fails. */
function install(id: PackId): Promise<void> {
  const p = PACKS[id];
  const fake = testEnv('KRYPT_PACKS_TEST');
  const args = win
    ? ['install', '--id', p.winget!, '--exact', '--source', 'winget', '--silent', '--accept-source-agreements', '--accept-package-agreements', '--disable-interactivity']
    : ['install', ...(p.cask ? ['--cask'] : []), p.brew!];
  const cmd = fake ? process.execPath : manager();
  if (!cmd) return Promise.reject(new Error('no installer on this computer'));
  return new Promise((done, fail) => {
    const child = spawn(cmd, fake ? [fake, id, ...args] : args, { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'], env: fake ? { ...process.env, ELECTRON_RUN_AS_NODE: '1' } : { ...process.env, HOMEBREW_NO_ANALYTICS: '1' } });
    let tail = '';
    const read = (b: Buffer): void => {
      tail = (tail + b.toString('utf8')).slice(-3000);
    };
    child.stdout.on('data', read);
    child.stderr.on('data', read);
    child.on('error', (e) => fail(e));
    child.on('close', (code) => {
      // winget's own "already installed, nothing newer" is not a failure.
      if (code === 0 || (code ?? 0) >>> 0 === 0x8a15002b) return done();
      const last = tail.split(/[\r\n]+/).map((l) => l.trim()).filter((l) => /[a-z]{3}/i.test(l)).pop();
      fail(new Error(`${last ? `${last} ` : ''}(code ${code})`));
    });
  });
}

const PIPER = [
  { host: 'https://github.com/rhasspy/piper/releases/download/2023.11.14-2/', name: 'piper_windows_amd64.zip', size: 22_477_236, sha: 'f3c58906402b24f3a96d92145f58acba6d86c9b5db896d207f78dc80811efcea' },
  { host: 'https://huggingface.co/rhasspy/piper-voices/resolve/main/en/en_US/lessac/medium/', name: VOICE, size: 63_201_294, sha: '5efe09e69902187827af646e1a6e9d269dee769f9877d17b16b1b46eeaaf019f' },
  { host: 'https://huggingface.co/rhasspy/piper-voices/resolve/main/en/en_US/lessac/medium/', name: `${VOICE}.json`, size: 4_885, sha: 'efe19c417bed055f2d69908248c6ba650fa135bc868b0e6abb3da181dab690a0' },
];

async function getPiper(): Promise<void> {
  const dir = voiceDir();
  const tmp = `${dir}.part`;
  fs.rmSync(tmp, { recursive: true, force: true });
  fs.mkdirSync(tmp, { recursive: true });
  const all = PIPER.reduce((n, f) => n + f.size, 0);
  let got = 0;
  let shown = -1;
  try {
    for (const f of PIPER) {
      const stand = testEnv('KRYPT_PIPER_URL');
      const res = await net.fetch(`${stand ? `${stand}/` : f.host}${f.name}`, { cache: 'no-store', signal: AbortSignal.timeout(30 * 60_000) });
      if (!res.ok || !res.body) throw new Error(`${new URL(f.host).host} answered ${res.status}`);
      const hash = crypto.createHash('sha256');
      const count = new Transform({
        transform(b: Buffer, _enc, cb) {
          hash.update(b);
          got += b.length;
          const pct = Math.min(99, Math.floor((got / all) * 100));
          if (pct !== shown) set('piper', { status: 'working', percent: (shown = pct) });
          cb(null, b);
        },
      });
      await pipeline(Readable.fromWeb(res.body as Parameters<typeof Readable.fromWeb>[0]), count, fs.createWriteStream(path.join(tmp, f.name)));
      if (hash.digest('hex') !== f.sha) throw new Error(`${f.name} is not the file this version of Kip knows. Nothing was kept.`);
    }
    const zip = path.join(tmp, PIPER[0].name);
    await new Promise<void>((ok, no) => execFile(path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'tar.exe'), ['-xf', zip, '-C', tmp], { windowsHide: true, timeout: 120_000 }, (e, _o, err) => (e ? no(new Error(`could not unpack it: ${brief(err || e)}`)) : ok())));
    if (!file(path.join(tmp, 'piper', 'piper.exe'))) throw new Error('the archive has no piper.exe in it');
    fs.rmSync(zip, { force: true });
    fs.rmSync(dir, { recursive: true, force: true });
    fs.renameSync(tmp, dir);
  } catch (e) {
    fs.rmSync(tmp, { recursive: true, force: true });
    throw e;
  }
  store.saveSettings({ piperProgram: path.join(dir, 'piper', 'piper.exe'), piperModel: path.join(dir, VOICE) });
  changed();
}

/** Get one of the packs. Answers when it is there, or with why not in its state. */
export async function get(id: string): Promise<PackState[]> {
  if (!isPack(id) || live.get(id)?.status === 'working' || !can(id)) return state();
  set(id, { status: 'working' });
  try {
    if (id === 'piper') await getPiper();
    else if (id === 'searchmodel') await codesearch.pull((percent) => set(id, { status: 'working', percent }));
    else await install(id);
    await freshPath();
    log('info', `Plugins: ${PACKS[id].name} installed`);
    set(id, { status: 'idle' });
    // A program that has to run for its plugin to work: opened once, as its own installer would.
    if (PACKS[id].app && !testEnv('KRYPT_PACKS_TEST')) await open(id);
  } catch (e) {
    log('warn', `Plugins: ${PACKS[id].name} not installed: ${brief(e)}`);
    set(id, { status: 'error', error: brief(e) });
  }
  return state();
}

/** Open a program the person already has. */
export async function open(id: string): Promise<string | null> {
  const at = isPack(id) && PACKS[id].app ? shortcut(PACKS[id].app!) : null;
  if (!at) return 'It was not found. Open it yourself from the Start menu or Applications.';
  return (await shell.openPath(at)) || null;
}
