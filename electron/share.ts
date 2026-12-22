// Share a preview: a temporary public link to a site running on this computer, through Cloudflare's Quick Tunnels
// (`cloudflared tunnel --url http://localhost:<port>`, read from Cloudflare's own page on 2026-12-15). No account.
// Anyone with the link reaches that local site until the tunnel stops, so only the person starts one, from the
// preview panel: no agent, Kip or automation has a way to. The app downloads nothing: `cloudflared` must be on the
// PATH. A tunnel ends on Stop, after the set minutes, with its thread, when the setting goes off and on quit.
// KRYPT_CLOUDFLARED_TEST (development builds) names a script that stands in. No real tunnel has been opened.
import { execFile, spawn, type ChildProcess } from 'node:child_process';
import type { ShareState } from '../shared/types';
import * as store from './store';
import { testEnv } from './testenv';

export const on = (): boolean => !!store.settings().previewShare;
const minutes = (): number => Math.min(480, Math.max(5, Math.round(Number(store.settings().shareMinutes)) || 30));
const MAX = 2;

function program(args: string[]): { cmd: string; args: string[] } {
  const fake = testEnv('KRYPT_CLOUDFLARED_TEST');
  return fake ? { cmd: process.execPath, args: [fake, ...args] } : { cmd: 'cloudflared', args };
}
const env = (): NodeJS.ProcessEnv => (testEnv('KRYPT_CLOUDFLARED_TEST') ? { ...process.env, ELECTRON_RUN_AS_NODE: '1' } : process.env);

/** For the Plugins tab: is the program there. Looks only. */
export function check(): Promise<{ ok: boolean; note: string }> {
  const p = program(['--version']);
  return new Promise((done) =>
    execFile(p.cmd, p.args, { timeout: 10_000, windowsHide: true, env: env() }, (e, out) =>
      done(e ? { ok: false, note: 'The cloudflared program was not found on the PATH.' } : { ok: true, note: String(out).split(/\r?\n/)[0].replace(/[\x00-\x1f]/g, ' ').slice(0, 80) }),
    ),
  );
}

interface Live {
  local: string;
  link: string;
  until: number;
  child: ChildProcess;
  timer: ReturnType<typeof setTimeout>;
  net?: 'waiting' | 'dead';
}
const live = new Map<string, Live>();
const starting = new Set<string>();
let changed: (tid: string) => void = () => undefined;
export function init(d: { changed(tid: string): void }): void {
  changed = d.changed;
}

export const state = (tid: string): ShareState | null => {
  const l = live.get(tid);
  return l ? { link: l.link, local: l.local, until: l.until, ...(l.net ? { net: l.net } : {}) } : null;
};

/**
 * Whether the link's address exists yet, asked of Cloudflare over https. Never by opening the link: a lookup through
 * this computer's own DNS before the address exists is remembered as "no such site" for a minute.
 * Null when it could not be asked.
 */
async function exists(host: string): Promise<boolean | null> {
  try {
    const r = await fetch(`https://cloudflare-dns.com/dns-query?name=${host}&type=A`, { headers: { accept: 'application/dns-json' }, signal: AbortSignal.timeout(5000) });
    const j = (await r.json()) as { Answer?: unknown[] };
    return r.ok ? !!j.Answer?.length : null;
  } catch {
    return null;
  }
}

/** Says when a link that did not exist yet starts to work, or that it still does not after three minutes. */
async function watch(tid: string, link: string): Promise<void> {
  const host = new URL(link).hostname;
  const till = Date.now() + 3 * 60_000;
  for (;;) {
    await new Promise((r) => setTimeout(r, 4000));
    const l = live.get(tid);
    if (l?.link !== link) return;
    const ok = await exists(host);
    if (ok === false && Date.now() < till) continue;
    l.net = ok === false ? 'dead' : undefined;
    return changed(tid);
  }
}

/** `http://localhost:5173/some/page` → `http://localhost:5173`, or nothing when it is not a site on this computer. */
export function localOrigin(url: string): string | null {
  try {
    const u = new URL(url);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
    if (!['localhost', '127.0.0.1', '[::1]'].includes(u.hostname)) return null;
    if (u.username || u.password) return null;
    return u.origin;
  } catch {
    return null;
  }
}
/** The people a link is limited to: addresses, or *@a-domain. Nothing when a piece is neither. */
export function mailList(s: string): string[] | null {
  const parts = s.split(/[,\s]+/).map((p) => p.trim()).filter(Boolean);
  return parts.every((p) => /^(\*|[a-z0-9._%+-]{1,64})@[a-z0-9-]+(\.[a-z0-9-]+)+$/i.test(p)) && parts.length <= 20 ? parts : null;
}

/** The person shares a thread's local site. From the window only. Resolves to the state, or to a string saying why not. */
export async function start(tid: string, url: string): Promise<ShareState | string> {
  if (!on()) return 'Sharing a preview is off. Turn it on under Plugins.';
  if (!store.thread(tid)) return 'That thread is gone.';
  const origin = localOrigin(url);
  if (!origin) return 'Only a site running on this computer (localhost) can be shared.';
  const had = live.get(tid);
  if (had && had.local === origin) return state(tid)!;
  if (starting.has(tid)) return 'A link is already being made.';
  if (!had && live.size + starting.size >= MAX) return `At most ${MAX} previews are shared at once. Stop one first.`;
  const mail = mailList(String(store.settings().shareMail ?? ''));
  if (mail === null) return 'The list of people who may open the link has something that is not an email address. Fix it under Plugins.';
  stop(tid);
  starting.add(tid);
  try {
    // The site hears its own local name: Vite and other dev servers refuse a host they do not know.
    const p = program(['tunnel', '--no-autoupdate', '--url', origin, '--http-host-header', new URL(origin).host, ...mail.flatMap((m) => ['--allowed-mail', m])]);
    const child = spawn(p.cmd, p.args, { windowsHide: true, env: env(), stdio: ['ignore', 'pipe', 'pipe'] });
    let log = '';
    const link = await new Promise<string | null>((done) => {
      const t = setTimeout(() => done(null), 45_000);
      const see = (d: Buffer): void => {
        log = (log + String(d)).slice(-4000);
        const m = /https:\/\/[a-z0-9-]+\.trycloudflare\.com/i.exec(log);
        if (m) {
          clearTimeout(t);
          done(m[0]);
        }
      };
      child.stdout?.on('data', see);
      child.stderr?.on('data', see);
      child.on('error', () => (clearTimeout(t), done(null)));
      child.on('exit', () => (clearTimeout(t), done(null)));
    });
    if (!link) {
      child.kill();
      const last = log.split(/\r?\n/).map((l) => l.trim()).filter(Boolean).slice(-1)[0];
      return child.pid === undefined ? 'The cloudflared program was not found. Plugins, Share a preview shows how to install it.' : `cloudflared gave no link.${last ? ` It said: ${last.replace(/[\x00-\x1f]/g, ' ').slice(0, 200)}` : ''}`;
    }
    if (!on() || !store.thread(tid)) {
      child.kill();
      return 'Sharing was turned off.';
    }
    const until = Date.now() + minutes() * 60_000;
    const timer = setTimeout(() => stop(tid), minutes() * 60_000);
    timer.unref?.();
    // A stand-in's link (development builds) leads nowhere, so it is not asked about.
    const there = testEnv('KRYPT_CLOUDFLARED_TEST') ? true : await exists(new URL(link).hostname);
    if (child.exitCode !== null || child.killed) return 'cloudflared stopped.';
    live.set(tid, { local: origin, link, until, child, timer, ...(there === false ? { net: 'waiting' as const } : {}) });
    if (there === false) void watch(tid, link);
    child.on('exit', () => live.get(tid)?.child === child && stop(tid));
    changed(tid);
    return state(tid)!;
  } finally {
    starting.delete(tid);
  }
}

export function stop(tid: string): void {
  const l = live.get(tid);
  if (!l) return;
  live.delete(tid);
  clearTimeout(l.timer);
  l.child.kill();
  changed(tid);
}
/** The setting changed. */
export function recheck(): void {
  if (!on()) for (const tid of [...live.keys()]) stop(tid);
}
export function shutdown(): void {
  for (const tid of [...live.keys()]) stop(tid);
}
