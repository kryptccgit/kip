// Linked computers: the person's other computers that run Kip Agent, reached over Tailscale by address
// (100.x.y.z:port). No domain, no certificate, no port opened to the internet: Tailscale already encrypts between
// its own computers, so this speaks plain http and listens only on this computer's Tailscale address.
// A link is made by typing a six-digit code one computer shows into the other; after that each side holds a long
// random token for the other (secrets `link:out:<id>`; only a hash of the one it accepts, `link:in:<id>`).
// What a linked computer may do here is what the krypt command may: start a thread (never freer than the person's
// default mode, under the unattended limits and the spending ceiling), then read, message and stop the threads it
// started; with settings.linkReach 'all' also the threads the phone page would list. It can never answer an
// approval, change a setting, a rule, a goal or a mode, reach Kip's own thread or run an automation.
// Peers are added and removed only from the window (link:pair, link:remove); settings:save drops `linkPeers`.
// KRYPT_LINK_TEST (development builds) lets it listen on, and accept, 127.0.0.1, so two test copies can link.
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { app } from 'electron';
import { KIP, type LinkPeer, type LinkState, type PermissionMode, type ThreadMeta } from '../shared/types';
import * as brain from './brain';
import * as brainsync from './brainsync';
import { farNews, farThreads, LINK_LEVEL, marksOf, named, sameComputer, type Far, type FarMarks, type FarNews, type FarView } from '../shared/linked';
import * as secrets from './secrets';
import * as store from './store';
import { testEnv } from './testenv';

export const on = (): boolean => !!store.settings().link;
const port = (): number => {
  const n = Math.round(Number(store.settings().linkPort));
  return n >= 1024 && n <= 65535 ? n : 47951;
};
const testing = (): boolean => !!testEnv('KRYPT_LINK_TEST');
export const myName = (): string => (store.settings().linkName || os.hostname() || 'This computer').replace(/[\x00-\x1f\x7f]/g, ' ').trim().slice(0, 40) || 'This computer';
const peers = (): LinkPeer[] => store.settings().linkPeers ?? [];
/** The linked computers' names (streamer mode hides them). */
export const names = (): string[] => peers().map((p) => p.name);
const savePeers = (list: LinkPeer[]): void => void store.saveSettings({ linkPeers: list });

/** Tailscale hands out 100.64.0.0/10 (and fd7a:115c:a1e0::/48, which this does not use). */
export function tailnet(ip: string): boolean {
  const m = /^(?:::ffff:)?(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(ip);
  if (!m) return false;
  const [a, b] = [Number(m[1]), Number(m[2])];
  return a === 100 && b >= 64 && b <= 127;
}
const loopback = (ip: string): boolean => /^(?:::ffff:)?127\.\d+\.\d+\.\d+$/.test(ip) || ip === '::1';
const allowedIp = (ip: string): boolean => tailnet(ip) || (testing() && loopback(ip));
/**
 * This computer's own Tailscale addresses. Some internet providers hand out the same 100.64.0.0/10 range to their
 * customers, so the range alone is not enough: the interface must be Tailscale's by name (Tailscale on Windows,
 * tailscale0 on Linux, a utun on a Mac) or hold the single-address mask Tailscale gives.
 */
export function addresses(): string[] {
  const out: string[] = [];
  for (const [name, list] of Object.entries(os.networkInterfaces()))
    for (const a of list ?? []) if (a.family === 'IPv4' && !a.internal && tailnet(a.address) && (/tailscale|^utun\d/i.test(name) || a.netmask === '255.255.255.255')) out.push(a.address);
  return testing() && !out.length ? ['127.0.0.1'] : out;
}
/** "100.101.102.103:47951" → its parts, or nothing when it is not an address a link may use. */
export function parseAddress(s: string): { host: string; port: number } | null {
  const m = /^\s*(?:http:\/\/)?(\d{1,3}(?:\.\d{1,3}){3})(?::(\d{2,5}))?\/?\s*$/.exec(s);
  if (!m || !net.isIPv4(m[1]) || !allowedIp(m[1])) return null;
  const p = m[2] ? Number(m[2]) : 47951;
  return p >= 1024 && p <= 65535 ? { host: m[1], port: p } : null;
}

export interface Deps {
  /** A thread for the person, not by them: capped mode, unattended limits, the spending ceiling. Throws with the reason. */
  newThread(project: string, o: { agent?: string; model?: string; mode?: PermissionMode; worktree: boolean }, peer: LinkPeer): Promise<ThreadMeta>;
  /** A message into a thread, through the queue. Throws with the reason (the ceiling). */
  submit(tid: string, text: string): Promise<void>;
  /** Why a thread takes no message from another computer, or nothing. */
  locked(t: ThreadMeta): string | null;
  /** The threads the phone page would list. */
  listed(tid: string): boolean;
  status(t: ThreadMeta): Record<string, unknown>;
  read(t: ThreadMeta, last: number): string;
  stop(tid: string): Promise<boolean>;
  running(tid: string): boolean;
  projects(): string[];
  /** Keys and tokens taken out of everything that leaves. */
  scrub<T>(v: T): T;
  /** This computer's graphics card and memory, and how many threads work here. */
  machine(): Promise<string>;
  busy(): number;
  /** Something the person should hear about a thread they started on another computer. */
  news(peer: LinkPeer, n: FarNews): void;
  /** A fresh look at the linked computers. */
  looked(v: FarView): void;
  changed(): void;
  log(level: 'info' | 'warn' | 'error', msg: string): void;
}
let deps: Deps;
export function init(d: Deps): void {
  deps = d;
  brainsync.init((t) => d.scrub(t));
}

// ── Listening ────────────────────────────────────────────────────────────────
const servers = new Map<string, http.Server>();
let error = '';
let timer: ReturnType<typeof setInterval> | null = null;

/** Listens on each Tailscale address this computer has, and on none it lost. Tailscale may start after the app. */
export function sync(): void {
  const want = on() ? addresses().map((a) => `${a}:${port()}`) : [];
  for (const [key, srv] of servers)
    if (!want.includes(key)) {
      srv.close();
      servers.delete(key);
    }
  for (const key of want) {
    if (servers.has(key)) continue;
    const srv = http.createServer((req, res) => void handle(req, res).catch(() => res.destroy()));
    srv.requestTimeout = 30_000;
    servers.set(key, srv);
    srv.on('error', (e) => {
      error = `Could not listen on ${key}: ${(e as Error).message}`;
      if (servers.get(key) === srv) servers.delete(key);
      deps.changed();
    });
    const [host, p] = [key.slice(0, key.lastIndexOf(':')), Number(key.slice(key.lastIndexOf(':') + 1))];
    srv.listen(p, host, () => {
      error = '';
      deps.changed();
    });
  }
  if (on() && !timer) {
    timer = setInterval(sync, 60_000);
    timer.unref?.();
  } else if (!on() && timer) {
    clearInterval(timer);
    timer = null;
    pairing = null;
  }
  watch();
}
export function shutdown(): void {
  for (const srv of servers.values()) srv.close();
  servers.clear();
  if (looking) clearInterval(looking);
  looking = null;
  if (timer) clearInterval(timer);
  timer = null;
}

// ── Pairing: a six-digit code this computer shows, typed into the other one ─
let pairing: { code: string; until: number; wrong: number } | null = null;
const newCode = (): string => String(crypto.randomInt(0, 1_000_000)).padStart(6, '0');
/** From the window: a code for the next ten minutes. */
export function code(): { address: string; code: string; until: number } | string {
  if (!on()) return 'Turn linked computers on first.';
  const a = addresses()[0];
  if (!a) return 'This computer has no Tailscale address. Install Tailscale, sign in, and try again.';
  pairing = { code: newCode(), until: Date.now() + 10 * 60_000, wrong: 0 };
  return { address: `${a}:${port()}`, code: pairing.code, until: pairing.until };
}

const hash = (t: string): string => crypto.createHash('sha256').update(t).digest('hex');
const same = (a: string, b: string): boolean => {
  const [x, y] = [Buffer.from(a), Buffer.from(b)];
  return x.length === y.length && crypto.timingSafeEqual(x, y);
};
const cleanName = (v: unknown): string => String(v ?? '').replace(/[\x00-\x1f\x7f<>]/g, ' ').trim().slice(0, 40) || 'A computer';

const strikes = new Map<string, { n: number; at: number }>();

async function body(req: http.IncomingMessage): Promise<Record<string, unknown>> {
  let raw = '';
  req.setEncoding('utf8');
  for await (const c of req) {
    raw += c;
    if (raw.length > 64 * 1024) throw new Error('Too big.');
  }
  return raw ? (JSON.parse(raw) as Record<string, unknown>) : {};
}
const str = (v: unknown): string => (typeof v === 'string' ? v.trim() : '');

async function handle(req: http.IncomingMessage, res: http.ServerResponse): Promise<void> {
  const json = (codeN: number, v: unknown): void => {
    res.writeHead(codeN, { 'content-type': 'application/json', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' });
    res.end(JSON.stringify(v));
  };
  const ip = req.socket.remoteAddress ?? '';
  // Only another computer on the person's Tailscale network, asking by address, and never a web page.
  if (!on() || !allowedIp(ip) || req.headers.origin || !/^\d{1,3}(\.\d{1,3}){3}:\d+$/.test(req.headers.host ?? '')) return json(403, { error: 'Not allowed.' });
  const url = new URL(req.url ?? '/', 'http://x');
  const st = strikes.get(ip);
  // Wrong tokens from one address are slowed down. A right token always gets through, and a link code has its own five tries,
  // so a computer that was unlinked and kept asking can still be linked again.
  const locked = !!st && st.n >= 20 && Date.now() - st.at < 10 * 60_000;
  const strike = (): void => void strikes.set(ip, { n: (st && Date.now() - st.at < 10 * 60_000 ? st.n : 0) + 1, at: Date.now() });

  if (req.method === 'POST' && url.pathname === '/link/pair') {
    let b: Record<string, unknown>;
    try {
      b = await body(req);
    } catch {
      return json(400, { error: 'Bad request.' });
    }
    const p = pairing;
    if (!p || Date.now() > p.until) return json(403, { error: 'No link code is showing on that computer. Press "Show a link code" there and try again.' });
    if (!same(str(b.code), p.code)) {
      // Five wrong codes and the code is gone: the person shows a new one.
      if (++p.wrong >= 5) pairing = null;
      return json(403, { error: 'That code is wrong.' });
    }
    pairing = null;
    if (peers().length >= 12) return json(409, { error: 'That computer already has twelve linked computers.' });
    const id = crypto.randomBytes(6).toString('hex');
    const token = crypto.randomBytes(32).toString('hex');
    // The other side may hand over a token of its own, so this computer can ask it too. Its address is the one it called from.
    const back = b.back as { port?: unknown; token?: unknown } | undefined;
    const backPort = Math.round(Number(back?.port));
    const backToken = str(back?.token);
    const mutual = /^[0-9a-f]{64}$/.test(backToken) && backPort >= 1024 && backPort <= 65535;
    secrets.set(`link:in:${id}`, hash(token));
    if (mutual) secrets.set(`link:out:${id}`, backToken);
    // The same computer linking again replaces its old entry: known by its address, or by the token it had for the last
    // link (one that may only ask here has no address).
    const where = mutual ? `${ip.replace(/^::ffff:/, '')}:${backPort}` : '';
    const had = (Array.isArray(b.had) ? b.had : []).slice(0, 12).map((t) => hash(str(t)));
    const old = [...new Set([...sameComputer(peers(), where, testing()), ...peers().filter((p) => p.in && had.some((h) => same(secrets.get(`link:in:${p.id}`) ?? '', h)))])];
    for (const o of old) replace(o.id, id);
    savePeers([...peers().filter((p) => !old.includes(p)), { id, name: cleanName(b.name), address: where, out: mutual, in: true, addedAt: Date.now() }]);
    deps.log('info', `link: paired with ${cleanName(b.name)}`);
    deps.changed();
    return json(200, { token, name: myName(), mutual });
  }

  const given = /^Bearer ([0-9a-f]{64})$/.exec(req.headers.authorization ?? '')?.[1] ?? '';
  const h = given ? hash(given) : '';
  const peer = given ? peers().find((p) => p.in && same(secrets.get(`link:in:${p.id}`) ?? '', h)) : undefined;
  if (!peer) {
    // A computer whose link was ended here keeps asking with the token it had: it is told so, however often. That gives a
    // guesser nothing, since a right token always gets through.
    if (locked && !given) return json(429, { error: 'Too many wrong tries. Wait ten minutes.' });
    if (!locked) strike();
    return json(401, { error: 'This computer does not know that one. Link them again.' });
  }
  strikes.delete(ip);
  const all = store.settings().linkReach === 'all';
  /** A thread this computer may be asked about: one that peer started, or with 'all' one the phone page would list. Never Kip's. */
  const mine = (id: string): ThreadMeta | null => {
    if (id.length < 6) return null;
    return store.threads().find((x) => (x.id === id || x.id.startsWith(id)) && !x.side && x.projectId !== KIP && (x.linkFrom === peer.id || (all && deps.listed(x.id)))) ?? null;
  };
  try {
    if (req.method === 'GET' && url.pathname === '/link/hello') return json(200, deps.scrub({ name: myName(), version: app.getVersion(), level: LINK_LEVEL, brain: !!peer.brain && brain.on(), reach: all ? 'all' : 'own', projects: deps.projects(), machine: await myMachine(), busy: deps.busy() }));
    if (req.method === 'GET' && url.pathname === '/link/threads') {
      const list = store
        .threads()
        .filter((t) => !t.side && t.projectId !== KIP && (t.linkFrom === peer.id || (all && deps.listed(t.id))))
        .sort((x, y) => y.updatedAt - x.updatedAt)
        .slice(0, 40)
        .map((t) => ({ ...deps.status(t), yours: t.linkFrom === peer.id }));
      return json(200, deps.scrub({ threads: list }));
    }
    if (req.method === 'GET' && url.pathname === '/link/thread') {
      const t = mine(str(url.searchParams.get('id')));
      if (!t) return json(404, { error: 'No such thread, or not one this computer may see.' });
      const last = Math.min(200, Math.max(1, Number(url.searchParams.get('last')) || 40));
      return json(200, deps.scrub({ ...deps.status(t), text: deps.read(t, last) }));
    }
    const sharing = !!peer.brain && brain.on();
    if (url.pathname.startsWith('/link/brain') && !sharing) return json(403, { error: `${myName()} does not share its Brain with this computer.` });
    if (req.method === 'GET' && url.pathname === '/link/brain') return json(200, brainsync.index(peer));
    if (req.method !== 'POST') return json(404, { error: 'Not found.' });
    const b = await body(req);
    if (url.pathname === '/link/brain/notes') return json(200, { notes: brainsync.notes(b.ids) });
    if (url.pathname === '/link/bye') {
      // The other side removed the link: forget it here too.
      forget(peer.id);
      return json(200, { ok: true });
    }
    if (url.pathname === '/link/start') {
      if (!str(b.project) || !str(b.prompt)) return json(400, { error: 'A project and a prompt are needed.' });
      const mode = (['plan', 'default', 'acceptEdits', 'auto'] as const).find((m) => m === b.mode);
      const t = await deps.newThread(str(b.project), { agent: str(b.agent) || undefined, model: str(b.model) || undefined, mode, worktree: !!b.worktree }, peer);
      await deps.submit(t.id, str(b.prompt).slice(0, 20_000));
      return json(200, deps.scrub(deps.status(store.thread(t.id) ?? t)));
    }
    if (url.pathname === '/link/send' || url.pathname === '/link/stop') {
      const t = mine(str(b.id));
      if (!t) return json(404, { error: 'No such thread, or not one this computer may reach.' });
      if (url.pathname === '/link/stop') return json(200, { stopped: await deps.stop(t.id) });
      const no = deps.locked(t);
      if (no) return json(409, { error: no });
      if (!str(b.text)) return json(400, { error: 'The message is empty.' });
      const queued = deps.running(t.id);
      await deps.submit(t.id, str(b.text).slice(0, 20_000));
      return json(200, { ok: true, queued });
    }
    return json(404, { error: 'Not found.' });
  } catch (e) {
    return json(409, { error: String((e as Error).message ?? 'It did not work.').slice(0, 400) });
  }
}

/** A computer linked again has a new id. The threads it started here stay its own, and what was last seen there still counts. */
function replace(old: string, id: string): void {
  for (const t of store.threads().filter((x) => x.linkFrom === old)) store.updateThread(t.id, { linkFrom: id });
  secrets.set(`link:in:${old}`, null);
  secrets.set(`link:out:${old}`, null);
  known.delete(old);
  const seen = allMarks()[old];
  if (seen) keepMarks(id, seen);
  keepMarks(old, null);
  brainsync.forget(old);
}

function forget(id: string): void {
  secrets.set(`link:in:${id}`, null);
  secrets.set(`link:out:${id}`, null);
  savePeers(peers().filter((p) => p.id !== id));
  known.delete(id);
  brainsync.forget(id);
  keepMarks(id, null);
  deps.changed();
  deps.looked(farNow());
}

// ── Asking another computer ─────────────────────────────────────────────────
async function ask(address: string, method: 'GET' | 'POST', path: string, token: string | null, data?: unknown, ms = 20_000): Promise<Record<string, unknown>> {
  if (!parseAddress(address)) throw new Error('That computer has no usable address. Link it again.');
  let res: Response;
  try {
    res = await fetch(`http://${address}${path}`, {
      method,
      headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), ...(data !== undefined ? { 'content-type': 'application/json' } : {}) },
      body: data !== undefined ? JSON.stringify(data) : undefined,
      redirect: 'error',
      signal: AbortSignal.timeout(ms),
    });
  } catch {
    throw new Error('That computer did not answer. It has to be on, with Tailscale connected and Kip Agent running with linked computers turned on.');
  }
  const j = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  // A newer question to an older version.
  if (res.status === 404 && j.error === 'Not found.') throw new Error('Kip Agent on that computer is older and can\'t do this yet. Update it there.');
  if (!res.ok) throw Object.assign(new Error(str(j.error).slice(0, 400) || `That computer answered ${res.status}.`), { status: res.status });
  return j;
}

/** The linked computer a name means, among those this one may ask. */
export function find(name: string): LinkPeer | string {
  const list = peers().filter((p) => p.out);
  if (!list.length) return 'No linked computer can be asked from here. The person links one under Plugins, Linked computers.';
  return named(list, name);
}
/** One call to a linked computer, as that computer's own answer. */
export function call(peer: LinkPeer, method: 'GET' | 'POST', path: string, data?: unknown, ms?: number): Promise<Record<string, unknown>> {
  const token = secrets.get(`link:out:${peer.id}`);
  if (!peer.out || !token) return Promise.reject(new Error(`${peer.name} was linked one way: it may ask this computer, not the other way round.`));
  return ask(peer.address, method, path, token, data, ms);
}
export const askable = (): LinkPeer[] => peers().filter((p) => p.out);

/** From the window: link to a computer that is showing a code. */
export async function pair(address: string, codeText: string, mutual: boolean, brainToo = false): Promise<string | null> {
  if (!on()) return 'Turn linked computers on first.';
  const a = parseAddress(address);
  if (!a) return 'That is not a Tailscale address. It looks like 100.101.102.103:47951, as the other computer shows it.';
  if (!/^\d{6}$/.test(codeText.trim())) return 'The code is six digits.';
  const where = `${a.host}:${a.port}`;
  if (addresses().some((mine) => `${mine}:${port()}` === where)) return 'That is this computer.';
  if (peers().length >= 12) return 'Twelve linked computers is the most.';
  const backToken = crypto.randomBytes(32).toString('hex');
  // Linking the same computer again replaces the old link. Its token tells that computer which one it was.
  const before = sameComputer(peers(), where, testing()).map((p) => ({ ...p, token: secrets.get(`link:out:${p.id}`) ?? '' }));
  const had = before.map((p) => p.token).filter(Boolean);
  let r: Record<string, unknown>;
  try {
    r = await ask(where, 'POST', '/link/pair', null, { code: codeText.trim(), name: myName(), ...(had.length ? { had } : {}), ...(mutual ? { back: { port: port(), token: backToken } } : {}) });
  } catch (e) {
    return (e as Error).message;
  }
  const token = str(r.token);
  if (!/^[0-9a-f]{64}$/.test(token)) return 'That computer gave an answer this one does not understand. Update Kip Agent on both.';
  const id = crypto.randomBytes(6).toString('hex');
  const both = mutual && r.mutual === true;
  secrets.set(`link:out:${id}`, token);
  if (both) secrets.set(`link:in:${id}`, hash(backToken));
  for (const old of before) {
    // A one-way link leaves an entry there that only this computer's old token names. An older version there does not read
    // `had`, so it is told to forget that one; asked at the new address, since the port may have changed.
    if (old.token && !both) await ask(where, 'POST', '/link/bye', old.token, {}, 6000).catch(() => undefined);
    replace(old.id, id);
  }
  savePeers([...peers().filter((p) => !before.some((o) => o.id === p.id)), { id, name: cleanName(r.name), address: where, out: true, in: both, addedAt: Date.now(), ...(both && brainToo ? { brain: true } : {}) }]);
  deps.changed();
  void look();
  return null;
}

/** From the window: end a link, here and (when it answers) there. */
export async function remove(id: string): Promise<void> {
  const p = peers().find((x) => x.id === id);
  if (!p) return;
  if (p.out) await call(p, 'POST', '/link/bye', {}, 6000).catch(() => undefined);
  forget(id);
}

/** From the window: does a linked computer answer, and what does it say about itself. */
export async function ping(id: string): Promise<string> {
  const p = peers().find((x) => x.id === id);
  if (!p) return 'That link is gone.';
  if (!p.out) return 'It may ask this computer. This computer was not given a way to ask it.';
  try {
    const r = await call(p, 'GET', '/link/hello', undefined, 8000);
    const list = Array.isArray(r.projects) ? r.projects.length : 0;
    return `Answering. ${list} ${list === 1 ? 'project' : 'projects'} there.`;
  } catch (e) {
    return (e as Error).message;
  }
}

export function state(): LinkState {
  const mine = addresses();
  return { on: on(), name: myName(), address: mine[0] ? `${mine[0]}:${port()}` : null, listening: servers.size > 0, error: error || null, reach: store.settings().linkReach === 'all' ? 'all' : 'own', peers: peers() };
}

// ── Watching the linked computers ───────────────────────────────────────────
// Each computer this one may ask is looked at every few seconds, with the two questions Kip already asks (/link/hello and
// /link/threads), so an older version there answers too. The one that started a thread is the one that looks: nothing is
// pushed, no computer needs to be on when a job ends, and what was last seen is kept on disk so an end reached while this
// computer was off is still told, once.
const LOOK_MS = 12_000;
const known = new Map<string, Far>();
let looking: ReturnType<typeof setInterval> | null = null;
let now: Promise<void> | null = null;
let lookedAt = 0;
let machine = '';
/** Looked up once: it does not change while the app runs, and every look from another computer asks. */
let asked: Promise<string> | null = null;
const myMachine = (): Promise<string> => (asked ??= deps.machine().catch(() => ''));

const marksFile = (): string => path.join(app.getPath('userData'), 'data', 'linked.json');
let marks: Record<string, FarMarks> | null = null;
function allMarks(): Record<string, FarMarks> {
  if (marks) return marks;
  try {
    marks = JSON.parse(fs.readFileSync(marksFile(), 'utf8')) as Record<string, FarMarks>;
  } catch {
    marks = {};
  }
  return marks;
}
function keepMarks(id: string, m: FarMarks | null): void {
  const all = allMarks();
  if (JSON.stringify(all[id] ?? null) === JSON.stringify(m)) return;
  if (m) all[id] = m;
  else delete all[id];
  try {
    fs.writeFileSync(marksFile(), JSON.stringify(all));
  } catch (e) {
    deps.log('warn', `link: ${(e as Error).message}`);
  }
}

function watch(): void {
  const want = on() && askable().length > 0;
  if (want && !looking) {
    looking = setInterval(() => void look(), LOOK_MS);
    looking.unref?.();
    void look();
  } else if (!want && looking) {
    clearInterval(looking);
    looking = null;
  }
}

const blank = (p: LinkPeer): Far => ({ id: p.id, name: p.name, out: p.out, online: false, seenAt: 0, projects: [], threads: [] });

async function lookAt(p: LinkPeer): Promise<void> {
  const was = known.get(p.id) ?? blank(p);
  try {
    const [hello, list] = await Promise.all([call(p, 'GET', '/link/hello', undefined, 8000), call(p, 'GET', '/link/threads', undefined, 8000)]);
    // Unlinked while it was being asked.
    if (!peers().some((x) => x.id === p.id)) return;
    // Renamed there: it goes by that name here too.
    const name = str(hello.name) ? cleanName(hello.name) : p.name;
    if (name !== p.name) {
      savePeers(peers().map((x) => (x.id === p.id ? { ...x, name } : x)));
      deps.changed();
    }
    const threads = farThreads(list.threads);
    const busy = Number(hello.busy);
    known.set(p.id, {
      ...blank(p),
      name,
      online: true,
      seenAt: Date.now(),
      version: str(hello.version).slice(0, 20) || undefined,
      level: Number.isInteger(hello.level) ? Number(hello.level) : 1,
      sharesBrain: hello.brain === true,
      machine: str(hello.machine).replace(/[\x00-\x1f]/g, ' ').slice(0, 90) || undefined,
      ...(Number.isInteger(busy) && busy >= 0 ? { busy } : {}),
      projects: (Array.isArray(hello.projects) ? hello.projects : []).map((x) => str(x).slice(0, 80)).filter(Boolean).slice(0, 100),
      threads,
    });
    const news = farNews(allMarks()[p.id], threads);
    keepMarks(p.id, marksOf(threads));
    for (const n of news) deps.news({ ...p, name }, n);
    if (hello.brain === true && Date.now() - (pulled.get(p.id) ?? 0) > BRAIN_MS) void pullBrain(p.id);
  } catch (e) {
    if (peers().some((x) => x.id === p.id)) known.set(p.id, { ...was, name: p.name, online: false, error: (e as Error).message, unlinked: was.unlinked || (e as { status?: number }).status === 401 });
  }
}

// The Brain, when both sides share it: looked at once a minute, and at once when the person turns it on.
const BRAIN_MS = 60_000;
const pulled = new Map<string, number>();
async function pullBrain(id: string): Promise<void> {
  const p = peers().find((x) => x.id === id);
  if (!p?.brain || !p.out || !on()) return;
  pulled.set(id, Date.now());
  const done = brainsync.pull(p, (method, where, data, ms) => {
    // Unlinked or turned off half way: nothing more is asked.
    if (!peers().some((x) => x.id === id && x.brain)) return Promise.reject(new Error('Turned off.'));
    return call(p, method, where, data, ms);
  });
  await done;
  if (!peers().some((x) => x.id === id)) brainsync.forget(id);
  deps.looked(farNow());
}
/** From the window: share the Brain with a linked computer, or stop. What came here stays. */
export async function shareBrain(id: string, want: boolean): Promise<void> {
  const p = peers().find((x) => x.id === id);
  if (!p) return;
  savePeers(peers().map((x) => (x.id === id ? { ...x, brain: want || undefined } : x)));
  deps.log('info', `link: Brain ${want ? 'shared' : 'no longer shared'} with ${p.name}`);
  pulled.delete(id);
  deps.changed();
  if (want) await look();
  deps.looked(farNow());
}
export const syncBrain = async (id: string): Promise<void> => {
  await look();
  if (known.get(id)?.sharesBrain) await pullBrain(id);
};

/** One look at every computer, side by side; a second ask while one runs waits for that one. */
function look(): Promise<void> {
  if (now) return now;
  if (!on()) return Promise.resolve();
  now = (async () => {
    machine ||= await myMachine();
    await Promise.all(askable().map(lookAt));
    lookedAt = Date.now();
    deps.looked(farNow());
  })().finally(() => {
    now = null;
  });
  return now;
}

function farNow(): FarView {
  return { on: on(), me: { name: myName(), machine, busy: deps.busy(), version: app.getVersion() }, list: peers().map((p) => ({ ...(known.get(p.id) ?? blank(p)), name: p.name, out: p.out, ...(p.out && p.in ? { brain: brainsync.share(p) } : {}) })) };
}
/** From the window: what is known, looked at again when that is more than three seconds old. */
export async function far(): Promise<FarView> {
  watch();
  if (Date.now() - lookedAt > 3000) await look();
  return farNow();
}

const byId = (id: string): LinkPeer => {
  const p = peers().find((x) => x.id === id);
  if (!p) throw new Error('That link is gone.');
  return p;
};
/** From the window, by the person: the same four things Kip may ask of a linked computer, with the same limits there. */
export async function farRead(id: string, tid: string): Promise<string> {
  const r = await call(byId(id), 'GET', `/link/thread?id=${encodeURIComponent(tid)}&last=30`);
  return str(r.text).slice(-12_000);
}
export async function farStart(id: string, project: string, prompt: string): Promise<void> {
  await call(byId(id), 'POST', '/link/start', { project, prompt }, 60_000);
  // Known from now, so its end is news even when it comes before the next look.
  if (!allMarks()[id]) keepMarks(id, {});
  await look();
}
export async function farSend(id: string, tid: string, text: string): Promise<void> {
  await call(byId(id), 'POST', '/link/send', { id: tid, text }, 60_000);
  await look();
}
export async function farStop(id: string, tid: string): Promise<void> {
  await call(byId(id), 'POST', '/link/stop', { id: tid });
  await look();
}
