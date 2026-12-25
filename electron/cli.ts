import { app } from 'electron';
import { execFile } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { askLine } from '../shared/plain';
import { waits } from '../shared/turnend';
import { KIP, MODELS, MODES, type CliState, type OutgoingAttachment, type PermissionMode, type Project, type ThreadMeta } from '../shared/types';
import * as acp from './acp';
import { redact } from './activity';
import * as agentmodels from './agentmodels';
import * as agentpaths from './agentpaths';
import * as agentprogram from './agentprogram';
import * as attachments from './attachments';
import { bashLauncher, pathScript, shLauncher, windowsLauncher } from './clifiles';
import { placeOf } from './cliplace';
import * as bus from './bus';
import * as seat from './cliseat';
import * as kip from './kip';
import * as memory from './memory';
import * as overview from './overview';
import * as providers from './providers';
import * as spread from './spread';
import * as store from './store';
import * as usageLog from './usage';

// The kip command line tool: talk to any AI in Kip from a terminal, and start, follow and read threads from scripts.
// A server on 127.0.0.1 (a new port and token every start, written to
// userData/cli.json, which only this user can read) and the command itself in
// userData/bin. A script can't answer approvals, the threads it starts get no
// more freedom than the person's default mode, and it can't message a thread
// freer than that. The person typing in a terminal can do what they can in the
// window: electron/cliseat.ts, which checks that it is them.

export interface Deps {
  newThread(pid: string, o: { provider: string; model: string; mode: PermissionMode; worktree: boolean; picked?: boolean }): Promise<ThreadMeta>;
  submit(tid: string, text: string, atts?: OutgoingAttachment[]): Promise<void>;
  /** Stop the thread's run once it has cost this much. Only Claude's own program can. */
  budget(tid: string, usd: number): void;
  interrupt(tid: string): Promise<void>;
  isRunning(tid: string): boolean;
  runAutomation(aid: string): Promise<string | null>;
  /** Show the app, on a thread when one is named. */
  open(tid?: string): void;
  /** A folder became a project: the window lists it. */
  project(p: Project): void;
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
const scriptSource = (f: string): string => path.join(__dirname, '../resources', f);

/** How the command starts the app when it is not running, and whether the person switched the command off. */
function launchFile(): void {
  const exe = process.env.APPIMAGE || process.execPath;
  const args = installed() ? [] : app.isPackaged ? [`--user-data-dir=${dataDir()}`] : [app.getAppPath(), `--user-data-dir=${dataDir()}`];
  fs.mkdirSync(folder(), { recursive: true });
  fs.writeFileSync(path.join(folder(), 'app.json'), JSON.stringify({ version: app.getVersion(), exe, args, off: !store.settings().cli }));
}

/** The command and its launchers: node when it is installed, else this app's own runtime. */
function install(): void {
  const dir = folder();
  fs.mkdirSync(dir, { recursive: true });
  // It was called krypt before 0.9.0 was public. That is Krypt Code's command, and this folder may come first on the PATH.
  for (const old of ['krypt', 'krypt.cmd', 'krypt.mjs']) fs.rmSync(path.join(dir, old), { force: true });
  fs.writeFileSync(path.join(dir, 'kip.mjs'), fs.readFileSync(scriptSource('kip-cli.mjs'), 'utf8'));
  // The chat, and the files that add to it (kip-x-*.mjs). One from an older version goes.
  const parts = fs.readdirSync(scriptSource('')).filter((f) => /^kip-(tui|x-[\w-]+)\.mjs$/.test(f));
  for (const f of fs.readdirSync(dir)) if (/^kip-x-[\w-]+\.mjs$/.test(f) && !parts.includes(f)) fs.rmSync(path.join(dir, f), { force: true });
  for (const f of parts) fs.writeFileSync(path.join(dir, f), fs.readFileSync(scriptSource(f), 'utf8'));
  const exe = process.execPath;
  if (process.platform === 'win32') {
    fs.writeFileSync(path.join(dir, 'kip.cmd'), windowsLauncher(dir, exe));
    // Git Bash does not try .cmd by itself.
    fs.writeFileSync(path.join(dir, 'kip'), bashLauncher(dir, exe));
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

/** What a thread is doing, for status and wait. `wait`: it hit a limit and carries on by itself then, which can be days off. */
function statusOf(t: ThreadMeta) {
  const running = deps.isRunning(t.id);
  const st = overview.stateOf(t.id, running);
  const items = store.items(t.id);
  const pending = overview.asksOf(t, redact).map(askLine);
  let reply = '';
  for (let i = items.length - 1; i >= 0; i--) {
    const it = items[i];
    if (it.kind === 'user') break;
    if (it.kind === 'text' && !it.parentToolId && it.text.trim()) {
      reply = it.text.trim();
      break;
    }
  }
  return { id: t.id, title: t.title, project: store.project(t.projectId)?.name ?? '', agent: overview.agentName(t), status: st.status, line: st.line, running, pending, reply, queued: t.queue?.length ?? 0, queuePaused: !!t.queuePaused, costUsd: t.costUsd, mode: t.mode, folder: t.worktree?.path ?? store.project(t.projectId)?.path ?? '', ...(t.worktree ? { branch: t.worktree.branch } : {}), ...(!running && waits(t) ? { wait: { until: t.wait!.until, why: t.wait!.why } } : {}) };
}

/** What happened in a thread since `at` (an item's place) and `have` (how much of that item's text was already sent). */
function follow(t: ThreadMeta, at: number, have: number) {
  const items = store.items(t.id);
  const out: Array<{ kind: 'user' | 'text' | 'tool' | 'note' | 'error'; text: string; more?: boolean }> = [];
  let i = Math.min(Math.max(0, at), items.length);
  let had = i === at ? Math.max(0, have) : 0;
  for (; i < items.length; i++) {
    const it = items[i];
    if (it.kind === 'user') {
      out.push({ kind: 'user', text: it.text });
      if (it.routed) out.push({ kind: 'note', text: `Auto picked ${it.routed.label}` });
    } else if (it.kind === 'text' && !it.parentToolId) {
      if (it.text.length > had) out.push({ kind: 'text', text: it.text.slice(had), ...(had ? { more: true } : {}) });
      // The last one may still be growing.
      if (i === items.length - 1) {
        had = it.text.length;
        break;
      }
    } else if (it.kind === 'tool' && !it.parentToolId) out.push({ kind: 'tool', text: redact(overview.toolLine(it)) });
    else if (it.kind === 'notice') out.push({ kind: it.level === 'error' ? 'error' : 'note', text: it.text });
    else if (it.kind === 'result' && !it.ok) out.push({ kind: 'error', text: it.error || 'The turn stopped with an error.' });
    had = 0;
  }
  return { ...statusOf(t), items: out, at: i, have: had };
}

/** Working, or about to: something waits to go in. Not while it waits for a limit: a script would hang until the reset. */
const busy = (s: { status: string; queued: number; queuePaused: boolean; wait?: unknown }): boolean => !s.wait && (s.status === 'working' || (s.queued > 0 && !s.queuePaused));
const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));
/** How long an answer is held back until there is something new. No `wait`: not at all. */
const holdUntil = (b: Body): number => Date.now() + Math.min(20_000, Math.max(0, Number(b.wait) || 0));

/** The same, held until it has something to say, so a script hears it at once and does not ask four times a second. */
async function followWhen(find: () => ThreadMeta, at: number, have: number, b: Body) {
  for (const until = holdUntil(b); ; await sleep(80)) {
    const r = follow(find(), at, have);
    const sig = JSON.stringify([r.status, r.pending, r.queued, r.queuePaused]);
    // Asked without `wait` (an older command), or it no longer works: at once.
    if (r.items.length || b.sig !== sig || Date.now() >= until || (!busy(r) && r.status !== 'needs')) return { ...r, sig };
  }
}

/** Files that go with a message, by full path. The command checked that it can read them. */
function filesOf(b: Body): OutgoingAttachment[] {
  const list = (Array.isArray(b.files) ? b.files : []).filter((f): f is string => typeof f === 'string');
  return list.map((f) => {
    if (!path.isAbsolute(f) || !fs.statSync(f, { throwIfNoEntry: false })?.isFile()) throw usage(`There is no file at ${f}.`);
    return { name: path.basename(f), path: f, mime: attachments.mimeOf(f) };
  });
}

/** Why a new thread can't start on this AI, in words for the person. Empty: it can. */
function whyNot(p: ReturnType<typeof providers.views>[number]): string {
  if (!p.enabled) return 'off';
  if (p.kind === 'claude') return p.signedOut ? 'not signed in' : '';
  const who = kip.pickAgent(p.id);
  // What pickAgent says is meant for an agent: said shorter here.
  if (typeof who === 'string') return p.id === 'free' ? 'no free service is on' : 'no model picked';
  if (p.kind !== 'acp' || !p.command) return '';
  if (p.command === 'npx') return agentpaths.onPath('npx') || agentprogram.ownNode() ? '' : 'needs Node.js, which is not on this computer';
  const there = agentprogram.program(p.id, p.command) ?? agentpaths.installed(p.id) ?? agentpaths.onPath(p.command) ?? (path.isAbsolute(p.command) && fs.existsSync(p.command) ? p.command : null);
  return there ? '' : `its program (${path.basename(p.command)}) is not on this computer`;
}

/** Threads at work or waiting for the person, Kip's own too. */
const atWork = () =>
  store
    .threads()
    .filter((t) => !t.side && !t.scan && overview.mayWork(t, deps.isRunning(t.id)))
    .map((t) => ({ t, st: overview.stateOf(t.id, deps.isRunning(t.id)) }))
    .filter((x) => x.st.status === 'working' || x.st.status === 'needs')
    .map(({ t, st }) => ({ id: t.id, title: t.projectId === KIP ? 'Kip' : t.title, project: t.projectId === KIP ? '' : store.project(t.projectId)?.name ?? '', agent: overview.agentName(t), status: st.status }));

const facts = (q: string) => memory.recall(q).map((f) => ({ id: f.id, text: f.text, at: f.at }));

/** What the command may do for the person and not for an agent. They come through the seat (cliseat.ts). */
const PERSON: seat.Verbs = {
  /** Said by the person, so it is a fact at once. */
  keepfact: (b) => {
    const r = memory.remember(str(b.text));
    return { saved: true, existed: r.existed, dropped: r.dropped };
  },
  known: (b) => ({ facts: facts(str(b.query)) }),
  /** A message to Kip himself, and from where to follow the answer. */
  tellkip: async (b) => {
    if (!str(b.text)) throw usage('The message is empty.');
    const { id } = (await seat.handle('kip', {}, app.getVersion())) as { id: string };
    const at = store.items(id).length;
    await seat.handle('say', { thread: id, text: str(b.text), files: filesOf(b).map((f) => f.path) }, app.getVersion());
    return { id, at };
  },
  /** `follow`, for any thread of the person's, Kip's too. */
  tail: (b) => followWhen(() => seat.mine(b), Number(b.at) || 0, Number(b.have) || 0, b),
  quitapp: () => {
    deps.log('info', 'cli: kip down');
    // After this answer is out.
    setTimeout(() => app.quit(), 150);
    return { quitting: true };
  },
};

/** The project a command means: named, or the one the terminal's folder is in. */
function projectOf(b: Body): Project {
  if (str(b.project)) {
    const p = kip.findProject(str(b.project));
    if (!p) throw usage(`No project matches "${str(b.project)}". kip projects lists them.`);
    return p;
  }
  if (!str(b.cwd)) throw usage('Say which project. kip projects lists them.');
  return seat.placeFor(str(b.cwd));
}

/** Messages from here go where Kip's, the phone's and a linked computer's may: not into a thread the person gave more freedom than the cap. */
function mayWrite(t: ThreadMeta): void {
  const cap = kip.capMode('bypassPermissions');
  if (kip.RANK.indexOf(t.mode) > kip.RANK.indexOf(cap)) throw failed(`"${t.title}" runs in a freer mode (${MODES.find((m) => m.id === t.mode)?.label ?? t.mode}) than the kip command may use. Send it from the window.`, 409);
  if (acp.freerThan(t, cap)) throw failed(`"${t.title}" has its agent in a freer mode (${t.agent?.modes.find((m) => m.id === t.agent?.mode)?.name ?? t.agent?.mode}) than the kip command may use. Send it from the window.`, 409);
}

type Body = Record<string, unknown>;
const str = (v: unknown): string => (typeof v === 'string' ? v.trim() : '');

async function handle(cmd: string, b: Body): Promise<unknown> {
  switch (cmd) {
    case 'projects':
      return { projects: store.projects().filter((p) => !p.scratch && !p.scan).map((p) => ({ id: p.id, name: p.name, path: p.path })) };
    case 'where': {
      const p = placeOf(store.projects(), str(b.cwd));
      const last = p && store.threads().filter((t) => t.projectId === p.id && !t.side && !t.crew && !t.reviewOf && !t.reping).sort((x, y) => y.updatedAt - x.updatedAt)[0];
      const who = kip.pickAgent(str(b.agent) || undefined, str(b.model) || undefined);
      if (typeof who === 'string' && (str(b.agent) || str(b.model))) throw usage(who);
      const prov = typeof who === 'string' ? undefined : store.provider(who.provider);
      const ai = typeof who === 'string' || !prov ? '' : [prov.name, who.model].filter(Boolean).join(' · ');
      return { version: app.getVersion(), project: p && !p.scratch ? { id: p.id, name: p.name, path: p.path } : null, ai, last: last ? statusOf(last) : null };
    }
    case 'add': {
      // The same folders Kip's open_project refuses.
      const raw = str(b.path);
      const dir = path.resolve(raw);
      if (!path.isAbsolute(raw) || !fs.statSync(dir, { throwIfNoEntry: false })?.isDirectory()) throw usage(`There is no folder at ${raw}.`);
      const home = path.resolve(os.homedir());
      if (dir === path.parse(dir).root || dir === home || home.startsWith(dir + path.sep)) throw usage('That is a whole drive or your home folder. Go to the one folder the work is in, then run it again.');
      const loose = placeOf(store.projects(), dir);
      const p = loose?.scratch ? store.keepScratch(loose.id, path.basename(dir))! : store.addProject(dir);
      deps.project(p);
      return { id: p.id, name: p.name, path: p.path };
    }
    case 'agents': {
      const def = store.settings().defaultProvider;
      return {
        agents: store
          .providers()
          // One a thread can start on: a server with no model picked, or a sign-in that is out, is not.
          .filter((p) => p.enabled && typeof kip.pickAgent(p.id) !== 'string' && !(p.kind === 'claude' && store.settings().claudeOut))
          .map((p) => ({ name: p.name, default: p.id === def, models: p.kind === 'claude' ? MODELS.map((m) => m.id) : p.kind === 'acp' ? agentmodels.known(p.id).map((m) => m.value) : p.models ?? [] })),
      };
    }
    case 'open': {
      const t = str(b.thread) ? thread(b) : undefined;
      deps.open(t?.id);
      return { opened: true };
    }
    case 'follow': {
      const t = thread(b);
      if (Number.isInteger(b.at)) return followWhen(() => thread(b), b.at as number, Number(b.have) || 0, b);
      // From now on: the reply being written goes on from here, and a tool that is running is said.
      const items = store.items(t.id);
      const last = items[items.length - 1];
      return follow(t, Math.max(0, items.length - 1), last?.kind === 'text' ? last.text.length : 0);
    }
    case 'threads': {
      // Named, or by the terminal's folder.
      const p = str(b.project) ? kip.findProject(str(b.project)) : str(b.cwd) ? placeOf(store.projects(), str(b.cwd)) : undefined;
      if (str(b.project) && !p) throw usage(`No project matches "${str(b.project)}".`);
      const list = store
        .threads()
        .filter((t) => t.projectId !== KIP && !t.side && (!p || t.projectId === p.id))
        .sort((x, y) => y.updatedAt - x.updatedAt)
        .filter((t) => !b.active || (overview.mayWork(t, deps.isRunning(t.id)) && ['working', 'needs'].includes(overview.stateOf(t.id, deps.isRunning(t.id)).status)))
        // Cut before the rest: what each one says is read from its file.
        .slice(0, 50)
        .map(statusOf);
      return { threads: list };
    }
    case 'new': {
      const p = projectOf(b);
      if (!str(b.prompt)) throw usage('Say what the thread should do.');
      const sharedOut = b.agent || b.model || Number(b.maxCost) ? null : spread.pick();
      const who = sharedOut ?? kip.pickAgent(str(b.agent) || undefined, str(b.model) || undefined);
      if (typeof who === 'string') throw usage(who);
      const mode = MODES.find((m) => m.id === b.mode)?.id;
      if (b.mode && !mode) throw usage('mode is ask, edit, auto, plan or full.');
      const files = filesOf(b);
      const cap = Number(b.maxCost) || 0;
      if (cap && store.provider(who.provider)?.kind !== 'claude') throw usage(`${store.provider(who.provider)?.name ?? 'That AI'} can't be stopped at an amount: only Claude's own program can. Leave --max-cost out, or add --agent claude.`);
      const extra = str(b.append);
      if (extra.length > 20_000) throw usage('That is too much text for --append. Keep it under 20000 characters.');
      let t: ThreadMeta;
      try {
        t = await deps.newThread(p.id, { ...who, picked: !!str(b.model), mode: kip.capMode(mode ?? store.settings().defaultMode), worktree: !!b.worktree });
      } catch (e) {
        throw failed(`Could not start the thread: ${(e as Error).message}`);
      }
      if (sharedOut) bus.notice(t.id, 'info', sharedOut.why);
      // Where a saved agent's standing instructions go: every AI gets them with its first message.
      if (extra) store.updateThread(t.id, { template: { id: 'kip-command', name: 'Script', instructions: extra } });
      if (cap) {
        // Auto could move it to an AI that can't be stopped at an amount.
        if (store.thread(t.id)?.auto) store.updateThread(t.id, { auto: false });
        deps.budget(t.id, cap);
      }
      await deps.submit(t.id, str(b.prompt), files);
      return statusOf(store.thread(t.id) ?? t);
    }
    case 'send': {
      const t = thread(b);
      if (!str(b.message)) throw usage('The message is empty.');
      mayWrite(t);
      const queued = deps.isRunning(t.id);
      const at = store.items(t.id).length;
      await deps.submit(t.id, str(b.message), filesOf(b));
      return { id: t.id, queued, at };
    }
    case 'status':
      for (const until = holdUntil(b); ; await sleep(150)) {
        const s = statusOf(thread(b));
        if (!busy(s) || Date.now() >= until) return s;
      }
    case 'state': {
      const next = store.automations().filter((a) => a.enabled && a.nextRun && a.projectId !== KIP).sort((x, y) => x.nextRun! - y.nextRun!)[0];
      return { version: app.getVersion(), startedAt: Math.round(Date.now() - process.uptime() * 1000), threads: atWork(), next: next ? { name: next.name, at: next.nextRun } : null, today: usageLog.spent().day };
    }
    case 'ais':
      return { ais: providers.views().map((p) => ({ name: p.name, default: p.id === store.settings().defaultProvider, on: p.enabled, why: whyNot(p), ...(p.kind === 'endpoint' && !p.models?.length ? { unset: true } : {}) })) };
    case 'words':
      // Names for Tab: nothing here opens a thread's file.
      return {
        projects: store.projects().filter((p) => !p.scratch && !p.scan).map((p) => p.name),
        automations: store.automations().filter((a) => a.projectId !== KIP).map((a) => a.name),
        threads: store.threads().filter((t) => t.projectId !== KIP && !t.side && !t.scan).sort((x, y) => y.updatedAt - x.updatedAt).slice(0, 40).map((t) => ({ id: t.id.slice(0, 8), title: t.title })),
        agents: ((await handle('agents', {})) as { agents: unknown }).agents,
      };
    case 'usage': {
      const days = Math.min(365, Math.max(1, Math.round(Number(b.days) || 30)));
      const r = usageLog.report(days, (pid) => store.project(pid)?.name ?? '', (tid) => store.thread(tid)?.title ?? '');
      const spent = usageLog.spent();
      return { days, today: spent.day, month: spent.month, total: r.total, byAgent: r.byAgent, byModel: r.byModel, byProject: r.byProject, limits: ((await seat.handle('limits', {}, app.getVersion())) as { limits: unknown }).limits };
    }
    case 'memory':
      // Threads are told these facts anyway, unless the person switched that off: then only the person reads them here.
      if (!store.settings().shareMemory) return { person: true };
      return { facts: facts(str(b.query)) };
    case 'remember': {
      // From an agent it waits for the person, as when an agent asks inside Kip.
      const r = memory.propose(str(b.text));
      return { saved: !r.pending, existed: r.existed };
    }
    case 'read': {
      const t = thread(b);
      const last = Math.min(500, Math.max(1, Number(b.last) || 60));
      return { id: t.id, title: t.title, text: kip.readThread(t, last) };
    }
    case 'stop': {
      const t = thread(b);
      const running = deps.isRunning(t.id);
      // One that waits for a limit is not running, and would carry on at the reset: interrupt ends the wait.
      const waited = !running && waits(t);
      if (running || waited) await deps.interrupt(t.id);
      return { id: t.id, stopped: running || waited, ...(waited ? { waited } : {}) };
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
  const m = /^\/v1\/(at\/)?([a-z]+)$/.exec((req.url ?? '').split('?')[0]);
  if (!m || req.method !== 'POST') return send(404, { error: 'Not found.' });
  let body = '';
  req.setEncoding('utf8');
  req.on('data', (c: string) => {
    body += c;
    if (body.length > 1024 * 1024) req.destroy();
  });
  req.on('end', () => {
    let b: Body = {};
    try {
      b = body ? (JSON.parse(body) as Body) : {};
    } catch {
      return send(400, { error: 'Bad JSON.' });
    }
    const key = req.headers['x-kip-seat'];
    if (m[1] && m[2] !== 'attach' && !seat.seated(key, m[2])) return send(403, { error: 'Not allowed.' });
    const job = !m[1] ? handle(m[2], b) : m[2] === 'attach' ? seat.attach(req.socket.remotePort ?? 0, port) : seat.handle(m[2], b, app.getVersion());
    job.then(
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
  try {
    launchFile();
  } catch (e) {
    deps.log('warn', `cli: ${(e as Error).message}`);
  }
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

/** An installed copy on its own data: a test copy never touches the person's PATH. */
export const installed = (): boolean => app.isPackaged && !app.commandLine.hasSwitch('user-data-dir');

export function init(d: Deps): void {
  deps = d;
  seat.add(PERSON);
  sync();
  // Once, on an installed copy: kip works in a terminal with nothing to press. Taken off by hand later, it stays off.
  if (installed() && store.settings().cli && !store.settings().cliPathSet) void onPath(true).then((ok) => ok && store.saveSettings({ cliPathSet: true }));
}

export const shutdown = stopServer;

/** Settings switched the command on or off: its place on the PATH goes with it. */
export function switched(): void {
  sync();
  if (installed()) void onPath(store.settings().cli);
}

const powershell = (cmd: string): Promise<{ err: Error | null; out: string }> =>
  new Promise((resolve) => {
    execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', cmd], { windowsHide: true, timeout: 20_000 }, (err, out) => resolve({ err, out: String(out).trim() }));
  });

const same = (a: string, b: string): boolean => path.resolve(a).replace(/[\\/]+$/, '').toLowerCase() === path.resolve(b).replace(/[\\/]+$/, '').toLowerCase();
const mine = (f: string): boolean => {
  try {
    return fs.lstatSync(f).isSymbolicLink() && path.resolve(path.dirname(f), fs.readlinkSync(f)) === path.join(folder(), 'kip');
  } catch {
    return false;
  }
};
const pathDirs = (): string[] => (process.env.PATH ?? '').split(path.delimiter).filter(Boolean);

async function isOnPath(): Promise<boolean> {
  // macOS and Linux: main.ts put the login shell's PATH in ours.
  if (process.platform !== 'win32') return pathDirs().some((d) => d === folder() || mine(path.join(d, 'kip')));
  // Windows: the user variable, as new terminals will see it.
  const { out } = await powershell("[Environment]::GetEnvironmentVariable('Path','User')");
  return out.split(';').some((x) => x.trim() && same(x.trim(), folder()));
}

/** Put the command where terminals look, or take it away. False when it could not. */
async function onPath(on: boolean): Promise<boolean> {
  if (process.platform === 'win32') {
    const { err } = await powershell(pathScript(folder(), on));
    if (err) {
      error = 'Could not change PATH.';
      deps.log('warn', `cli: PATH: ${err.message}`);
    }
    return !err;
  }
  const dirs = pathDirs();
  if (!on) {
    for (const d of dirs) if (mine(path.join(d, 'kip'))) fs.rmSync(path.join(d, 'kip'), { force: true });
    return true;
  }
  if (await isOnPath()) return true;
  // A link in a folder the person's shell already looks in and this user may write to. Never over another program's kip.
  if (dirs.some((d) => fs.existsSync(path.join(d, 'kip')))) return false;
  for (const d of [path.join(os.homedir(), '.local/bin'), path.join(os.homedir(), 'bin'), '/opt/homebrew/bin', '/usr/local/bin']) {
    if (!dirs.includes(d)) continue;
    try {
      fs.symlinkSync(path.join(folder(), 'kip'), path.join(d, 'kip'));
      return true;
    } catch {
      /* not ours to write: the next one */
    }
  }
  return false;
}

export async function state(): Promise<CliState> {
  return { on: store.settings().cli, listening: !!server && port > 0, folder: folder(), onPath: await isOnPath(), ...(error ? { error } : {}) };
}

/** The Add button: for a copy that could not do it by itself, or after the person took it off. */
export async function addToPath(): Promise<CliState> {
  error = undefined;
  await onPath(true);
  return state();
}
