import { app } from 'electron';
import { execFile } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { askLine } from '../shared/plain';
import { KIP, MODES, type CliState, type PermissionMode, type ThreadMeta } from '../shared/types';
import * as acp from './acp';
import { redact } from './activity';
import { shLauncher, windowsLauncher } from './clifiles';
import * as kip from './kip';
import * as overview from './overview';
import * as store from './store';

// The kip command line tool: start, follow and read threads from scripts.
// A server on 127.0.0.1 (a new port and token every start, written to
// userData/cli.json, which only this user can read) and the command itself in
// userData/bin. It can't answer approvals, the threads it starts get no more
// freedom than the person's default mode and never past auto, like Kip's, and
// it can't message a thread freer than that.

export interface Deps {
  newThread(pid: string, o: { provider: string; model: string; mode: PermissionMode; worktree: boolean; picked?: boolean }): Promise<ThreadMeta>;
  submit(tid: string, text: string): Promise<void>;
  interrupt(tid: string): Promise<void>;
  isRunning(tid: string): boolean;
  runAutomation(aid: string): Promise<string | null>;
  log(level: 'info' | 'warn' | 'error', msg: string): void;
}

let deps: Deps;
let server: http.Server | null = null;
let port = 0;
let token = '';
let error: string | undefined;

const dataDir = (): string => app.getPath('userData');
export const folder = (): string => path.join(dataDir(), 'bin');
const connFile = (): string => path.join(dataDir(), 'cli.json');
/** The script, from the app's resources (inside the asar once packaged: fs reads it there). */
const scriptSource = (): string => path.join(__dirname, '../resources/kip-cli.mjs');

/** The command and its launchers: node when it is installed, else this app's own runtime. */
function install(): void {
  const dir = folder();
  fs.mkdirSync(dir, { recursive: true });
  // It was called krypt before 0.9.0 was public. That is Krypt Code's command, and this folder may come first on the PATH.
  for (const old of ['krypt', 'krypt.cmd', 'krypt.mjs']) fs.rmSync(path.join(dir, old), { force: true });
  fs.writeFileSync(path.join(dir, 'kip.mjs'), fs.readFileSync(scriptSource(), 'utf8'));
  const exe = process.execPath;
  if (process.platform === 'win32') {
    fs.writeFileSync(path.join(dir, 'kip.cmd'), windowsLauncher(dir, exe));
  } else {
    const f = path.join(dir, 'kip');
    fs.writeFileSync(f, shLauncher(dir, exe));
    fs.chmodSync(f, 0o755);
  }
}

const findThread = (id: string): ThreadMeta | undefined => (id ? store.threads().find((t) => t.projectId !== KIP && (t.id === id || (id.length >= 6 && t.id.startsWith(id)))) : undefined);

/** Bad arguments: HTTP 400, exit code 4. Anything else thrown in handle() failed at run time: 500, exit code 1. */
const usage = (msg: string): Error => Object.assign(new Error(msg), { status: 400 });
const failed = (msg: string, status = 500): Error => Object.assign(new Error(msg), { status });

/** The thread a command names. A blank name never matches. */
function thread(b: Body): ThreadMeta {
  const id = str(b.thread);
  if (!id) throw usage('Say which thread: its id, or at least its first 6 characters.');
  const t = findThread(id);
  if (!t) throw usage(`No thread ${id}.`);
  return t;
}

/** What a thread is doing, for status and wait. */
function statusOf(t: ThreadMeta) {
  const running = deps.isRunning(t.id);
  const st = overview.stateOf(t.id, running);
  const items = store.items(t.id);
  const pending = overview.allAsks(() => true, redact).filter((a) => a.tid === t.id).map(askLine);
  let reply = '';
  for (let i = items.length - 1; i >= 0; i--) {
    const it = items[i];
    if (it.kind === 'user') break;
    if (it.kind === 'text' && !it.parentToolId && it.text.trim()) {
      reply = it.text.trim();
      break;
    }
  }
  return { id: t.id, title: t.title, project: store.project(t.projectId)?.name ?? '', agent: overview.agentName(t), status: st.status, line: st.line, running, pending, reply, queued: t.queue?.length ?? 0, queuePaused: !!t.queuePaused, costUsd: t.costUsd };
}

type Body = Record<string, unknown>;
const str = (v: unknown): string => (typeof v === 'string' ? v.trim() : '');

async function handle(cmd: string, b: Body): Promise<unknown> {
  switch (cmd) {
    case 'projects':
      return { projects: store.projects().map((p) => ({ id: p.id, name: p.name, path: p.path })) };
    case 'threads': {
      const p = str(b.project) ? kip.findProject(str(b.project)) : undefined;
      if (str(b.project) && !p) throw usage(`No project matches "${str(b.project)}".`);
      const list = store
        .threads()
        .filter((t) => t.projectId !== KIP && !t.side && (!p || t.projectId === p.id))
        .sort((x, y) => y.updatedAt - x.updatedAt)
        .map(statusOf)
        .filter((s) => !b.active || s.status === 'working' || s.status === 'needs')
        .slice(0, 50);
      return { threads: list };
    }
    case 'new': {
      if (!str(b.project)) throw usage('Say which project. kip projects lists them.');
      const p = kip.findProject(str(b.project));
      if (!p) throw usage(`No project matches "${str(b.project)}". kip projects lists them.`);
      if (!str(b.prompt)) throw usage('Say what the thread should do.');
      const who = kip.pickAgent(str(b.agent) || undefined, str(b.model) || undefined);
      if (typeof who === 'string') throw usage(who);
      const mode = (['plan', 'default', 'acceptEdits', 'auto'] as const).find((m) => m === b.mode);
      if (b.mode && !mode) throw usage('mode is plan, default, acceptEdits or auto.');
      let t: ThreadMeta;
      try {
        t = await deps.newThread(p.id, { ...who, picked: !!str(b.model), mode: kip.capMode(mode ?? store.settings().defaultMode), worktree: !!b.worktree });
      } catch (e) {
        throw failed(`Could not start the thread: ${(e as Error).message}`);
      }
      await deps.submit(t.id, str(b.prompt));
      return statusOf(store.thread(t.id) ?? t);
    }
    case 'send': {
      const t = thread(b);
      if (!str(b.message)) throw usage('The message is empty.');
      // Like Kip's message_thread, the phone and linked computers: a thread the person gave more freedom than the cap takes messages from the window only.
      const cap = kip.capMode('bypassPermissions');
      if (kip.RANK.indexOf(t.mode) > kip.RANK.indexOf(cap)) throw failed(`"${t.title}" runs in a freer mode (${MODES.find((m) => m.id === t.mode)?.label ?? t.mode}) than the kip command may use. Send it from the window.`, 409);
      if (acp.freerThan(t, cap)) throw failed(`"${t.title}" has its agent in a freer mode (${t.agent?.modes.find((m) => m.id === t.agent?.mode)?.name ?? t.agent?.mode}) than the kip command may use. Send it from the window.`, 409);
      const queued = deps.isRunning(t.id);
      await deps.submit(t.id, str(b.message));
      return { id: t.id, queued };
    }
    case 'status':
      return statusOf(thread(b));
    case 'read': {
      const t = thread(b);
      const last = Math.min(500, Math.max(1, Number(b.last) || 60));
      return { id: t.id, title: t.title, text: kip.readThread(t, last) };
    }
    case 'stop': {
      const t = thread(b);
      const was = deps.isRunning(t.id);
      if (was) await deps.interrupt(t.id);
      return { id: t.id, stopped: was };
    }
    case 'automations':
      return { automations: store.automations().filter((a) => a.projectId !== KIP).map((a) => ({ id: a.id, name: a.name, enabled: a.enabled, project: store.project(a.projectId)?.name ?? '', nextRun: a.nextRun ?? null })) };
    case 'run': {
      const want = str(b.automation).toLowerCase();
      if (!want) throw usage('Say which automation. kip automations lists them.');
      const list = store.automations().filter((a) => a.projectId !== KIP);
      const a = list.find((x) => x.id === want || (want.length >= 6 && x.id.startsWith(want)) || x.name.toLowerCase() === want) ?? list.find((x) => x.name.toLowerCase().includes(want));
      if (!a) throw usage(`No automation "${str(b.automation)}".`);
      const err = await deps.runAutomation(a.id);
      if (err) throw failed(err, 409);
      return { started: true };
    }
    default:
      throw usage(`Unknown command ${cmd}.`);
  }
}

function serve(req: http.IncomingMessage, res: http.ServerResponse): void {
  const send = (code: number, v: unknown): void => {
    res.writeHead(code, { 'content-type': 'application/json' });
    res.end(JSON.stringify(v));
  };
  // Nothing a web page could send: no Origin, the literal loopback Host, and the token.
  const auth = Buffer.from(String(req.headers.authorization ?? ''));
  const want = Buffer.from(`Bearer ${token}`);
  if (req.headers.origin || req.headers.host !== `127.0.0.1:${port}` || auth.length !== want.length || !crypto.timingSafeEqual(auth, want)) return send(403, { error: 'Not allowed.' });
  const m = /^\/v1\/([a-z]+)$/.exec((req.url ?? '').split('?')[0]);
  if (!m || req.method !== 'POST') return send(404, { error: 'Not found.' });
  let body = '';
  req.setEncoding('utf8');
  req.on('data', (c: string) => {
    body += c;
    if (body.length > 256 * 1024) req.destroy();
  });
  req.on('end', () => {
    let b: Body = {};
    try {
      b = body ? (JSON.parse(body) as Body) : {};
    } catch {
      return send(400, { error: 'Bad JSON.' });
    }
    handle(m[1], b).then(
      (v) => send(200, v),
      (e: Error & { status?: number }) => send(e.status ?? 500, { error: e.message || 'Something went wrong.' }),
    );
  });
}

function stopServer(): void {
  server?.close();
  server = null;
  port = 0;
  try {
    fs.rmSync(connFile(), { force: true });
  } catch {
    /* gone already */
  }
}

/** Start or stop it to match the setting. */
export function sync(): void {
  if (!store.settings().cli) return stopServer();
  if (server) return;
  try {
    install();
    error = undefined;
  } catch (e) {
    error = `Could not write the command: ${(e as Error).message}`;
    deps.log('warn', `cli: ${error}`);
  }
  token = crypto.randomBytes(24).toString('base64url');
  const s = http.createServer(serve);
  server = s;
  s.on('error', (e) => {
    error = (e as Error).message;
    deps.log('warn', `cli: ${error}`);
  });
  s.listen(0, '127.0.0.1', () => {
    const a = s.address();
    port = a && typeof a === 'object' ? a.port : 0;
    try {
      fs.writeFileSync(connFile(), JSON.stringify({ port, token }), { mode: 0o600 });
    } catch (e) {
      error = `Could not write cli.json: ${(e as Error).message}`;
    }
  });
}

export function init(d: Deps): void {
  deps = d;
  sync();
}

export const shutdown = stopServer;

/** The person's own PATH (Windows: the user variable, as new terminals will see it). */
function userPath(): Promise<string> {
  if (process.platform !== 'win32') return Promise.resolve(process.env.PATH ?? '');
  return new Promise((resolve) => {
    execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', "[Environment]::GetEnvironmentVariable('Path','User')"], { windowsHide: true, timeout: 15_000 }, (err, out) => resolve(err ? '' : String(out).trim()));
  });
}

const same = (a: string, b: string): boolean => path.resolve(a).replace(/[\\/]+$/, '').toLowerCase() === path.resolve(b).replace(/[\\/]+$/, '').toLowerCase();

export async function state(): Promise<CliState> {
  const p = await userPath();
  const onPath = p.split(path.delimiter).some((x) => x.trim() && same(x.trim(), folder()));
  return { on: store.settings().cli, listening: !!server && port > 0, folder: folder(), onPath, ...(error ? { error } : {}) };
}

/** Windows: add the command's folder to the person's own PATH (new terminals pick it up). Elsewhere the window shows the line to run. */
export async function addToPath(): Promise<CliState> {
  if (process.platform !== 'win32') return state();
  const dir = folder().replace(/'/g, "''");
  const ps = `$p=[Environment]::GetEnvironmentVariable('Path','User'); if ($null -eq $p) { $p='' }; $parts=$p -split ';' | Where-Object { $_ -ne '' }; if (-not ($parts -contains '${dir}')) { [Environment]::SetEnvironmentVariable('Path', (($parts + '${dir}') -join ';'), 'User') }`;
  await new Promise<void>((resolve) => execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', ps], { windowsHide: true, timeout: 20_000 }, (err) => {
    if (err) error = `Could not change PATH: ${err.message}`;
    resolve();
  }));
  return state();
}
