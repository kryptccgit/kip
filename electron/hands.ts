// Working in windows without the mouse or keyboard: agent-desktop (Vercel Labs, Apache-2.0, an npm dependency whose
// programs ship with the app) reads a window's parts from the system's accessibility tree and presses, fills in and
// picks them there, also in a window that is covered. The person goes on using their computer meanwhile.
// It is only ever run without `--headed`, so it can't move the pointer, send keys or take the front; what needs those
// is refused by it and goes through the mouse and keyboard tools (desktop.ts) with their own checks. It has no network
// code of its own but loopback, and no telemetry (its source and lock file were read on 2026-12-22, version 1.4.1).
import { execFile, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { app } from 'electron';
import type { RawNode, Step } from '../shared/hands';
import { only } from '../shared/hands';

export interface Win {
  /** As agent-desktop names it. On Windows `w-` and the window's handle. */
  id: string;
  pid: number;
  app: string;
  title: string;
  front: boolean;
  min: boolean;
  bounds: { x: number; y: number; width: number; height: number };
}
interface Envelope {
  ok: boolean;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  data?: any;
  error?: { code?: string; message?: string; details?: { kind?: string }; disposition?: { delivery?: string } };
}

const unpacked = (p: string): string => p.replace(/app\.asar([\\/])/, 'app.asar.unpacked$1');
let found: string | null | undefined;
/** The program for this computer, or null where there is none. */
export function program(): string | null {
  if (found !== undefined) return found;
  const file = unpacked(path.join(__dirname, '../node_modules/agent-desktop/bin', `agent-desktop-${process.platform}-${process.arch}${process.platform === 'win32' ? '.exe' : ''}`));
  return (found = fs.existsSync(file) ? file : null);
}

/** Its own folder, kept while the desktop is handed over: it holds the names of the parts it read. */
const home = (): string => path.join(app.getPath('userData'), 'hands');
const running = new Set<ChildProcess>();
let chain: Promise<unknown> = Promise.resolve();
let round = 0;

/** One command. Commands run one after another; `stop()` ends the one running and drops those that wait. */
function run(args: string[], ms: number, input?: string): Promise<Envelope> {
  const mine = round;
  const go = (): Promise<Envelope> =>
    new Promise((done, fail) => {
      const file = program();
      if (!file) return fail(new Error('Working in the background is not available on this computer. Use the mouse and keyboard tools.'));
      if (mine !== round) return fail(new Error('Stopped.'));
      const { AGENT_DESKTOP_SESSION: _a, AGENT_DESKTOP_AGENT_ID: _b, ...env } = process.env;
      const child = execFile(file, args, { windowsHide: true, timeout: ms, maxBuffer: 32 * 1024 * 1024, env: { ...env, AGENT_DESKTOP_HOME: home() } }, (e, out) => {
        running.delete(child);
        if (mine !== round) return fail(new Error('Stopped.'));
        try {
          done(JSON.parse(out) as Envelope);
        } catch {
          fail(new Error(e?.killed ? 'It took too long, so it was given up on. If that was a press, look before trying again: it may have gone through.' : `The background helper did not answer${e ? ` (${e.code ?? e.message.slice(0, 120)})` : ''}. Antivirus software sometimes blocks it.`));
        }
      });
      running.add(child);
      child.stdin?.on('error', () => undefined);
      child.stdin?.end(input ?? '');
    });
  const next = chain.then(go, go);
  chain = next.catch(() => undefined);
  return next;
}

/** End what is running and forget what was read. */
export function stop(): void {
  round++;
  for (const c of running) c.kill();
  running.clear();
  setTimeout(() => fs.rm(home(), { recursive: true, force: true }, () => undefined), 500).unref?.();
}

/** What went wrong, for the agent: what to do about it, and whether it may have happened all the same. */
export function why(e: Envelope['error']): string {
  const maybe = e?.disposition?.delivery && e.disposition.delivery !== 'not_delivered' ? ' It may have gone through all the same: look before trying again.' : '';
  if (/not scrollable/i.test(e?.message ?? '')) return 'That is all there is: it does not scroll that way.';
  switch (e?.code) {
    case 'POLICY_DENIED':
      return "This part can't be used in the background. To do it with the mouse and keyboard instead: bring the window forward with focus, take a screenshot, then click and type.";
    case 'STALE_REF':
    case 'WINDOW_NOT_FOUND':
      return `The window changed and that part is gone or different. Read it again with parts.${maybe}`;
    case 'AMBIGUOUS_TARGET':
      return 'Two parts there look the same, so nothing was pressed. Use another part, or a screenshot and click.';
    case 'PERM_DENIED':
      return process.platform === 'darwin'
        ? 'The Mac does not allow it yet: Kip Agent needs Accessibility (and Screen Recording for pictures) under System Settings, Privacy and Security. Ask the person to allow it.'
        : 'The system does not allow it: that program probably runs as administrator. Ask the person to do this step.';
    case 'TIMEOUT':
      return `The window did not answer in time.${maybe}`;
    default:
      return `${(e?.message ?? 'It did not work.').replace(/\s*--?headed\b/g, '').slice(0, 240)}${maybe}`;
  }
}

export async function windows(): Promise<Win[]> {
  const r = await run(['list-windows'], 15_000);
  if (!r.ok) throw new Error(why(r.error));
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return ((r.data ?? []) as any[]).map((w) => ({ id: String(w.id), pid: Number(w.pid), app: String(w.app_name ?? ''), title: String(w.title ?? '').replace(/[\x00-\x1f\x7f]+/g, ' ').trim(), front: !!w.is_focused, min: !!w.minimized, bounds: w.bounds }));
}
/** Another Kip Agent on this computer (a second copy, a test one): as untouchable as this one, since approvals are answered there. */
export const isKip = (w: Win): boolean => /^(krypt-agent|kip[ -]agent)(\.exe)?$/i.test(w.app);
/** The window an agent or the person means: its id, or its title or program when only one fits. */
export function find(list: Win[], want: string): Win | null {
  const id = want.replace(/^w-/, '');
  return list.find((w) => w.id.replace(/^w-/, '') === id) ?? only(list, (w) => w.title, want) ?? only(list, (w) => w.app.replace(/\.exe$/i, ''), want);
}

export async function tree(win: string, words: boolean): Promise<{ tree: RawNode; whole: boolean }> {
  const args = ['snapshot', '--window-id', win, '--include-bounds', '--max-depth', '40', ...(words ? [] : ['-i'])];
  let r = await run([...args, '--timeout-ms', '8000'], 20_000);
  // Browsers and apps made with web pages build their tree only once somebody asks for it.
  if (r.ok ? Number(r.data?.ref_count ?? 0) < 6 : !['PERM_DENIED', 'WINDOW_NOT_FOUND'].includes(r.error?.code ?? '')) {
    const again = await run([...args, '--timeout-ms', '30000', '--force-electron-a11y'], 40_000);
    if (again.ok) r = again;
  }
  if (!r.ok || !r.data?.tree) throw new Error(why(r.error));
  return { tree: r.data.tree as RawNode, whole: r.data.complete !== false };
}

/** Do one step with a part. A string says why not. */
export async function act(ref: string, s: Step): Promise<string | null> {
  const wait = 30_000;
  const r =
    s.do === 'type' ? await run(['type', ref, '--stdin'], 60_000, s.text)
    : s.do === 'set' ? await run(['set-value', ref, '--stdin'], 60_000, s.text)
    : s.do === 'select' ? await run(['select', ref, '--', s.text ?? ''], wait)
    : s.do === 'scroll' ? await run(['scroll', ref, '--direction', /up|left|right/.exec(s.text ?? '')?.[0] ?? 'down', '--amount', String(Math.min(20, Math.max(1, Number(/\d+/.exec(s.text ?? '')?.[0] ?? 5))))], wait)
    : await run([s.do, ref], wait);
  return r.ok ? null : why(r.error);
}

/** A picture of one window, also when another covers it, as a PNG. */
export async function picture(win: string): Promise<Buffer> {
  const file = path.join(os.tmpdir(), `kip-look-${process.pid}-${Date.now()}.png`);
  try {
    const r = await run(['screenshot', '--window-id', win, file], 20_000);
    if (!r.ok) throw new Error(why(r.error));
    return fs.readFileSync(file);
  } finally {
    fs.rm(file, { force: true }, () => undefined);
  }
}

let apps: { at: number; list: Array<{ name: string; id: string }> } | null = null;
/** Windows: what the Start menu lists. Elsewhere the system finds a program by its name. */
async function startMenu(): Promise<Array<{ name: string; id: string }>> {
  if (apps && Date.now() - apps.at < 5 * 60_000) return apps.list;
  const out = await new Promise<string>((done) =>
    execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', '[Console]::OutputEncoding=[Text.Encoding]::UTF8; ConvertTo-Json -Compress @(Get-StartApps | Select-Object Name,AppID)'], { windowsHide: true, timeout: 20_000, maxBuffer: 8 * 1024 * 1024 }, (_e, o) => done(String(o))),
  );
  let list: Array<{ name: string; id: string }> = [];
  try {
    list = (JSON.parse(out) as Array<{ Name: string; AppID: string }>).filter((a) => a.Name && a.AppID).map((a) => ({ name: a.Name, id: a.AppID }));
  } catch {
    /* said below: no app of that name */
  }
  apps = { at: Date.now(), list };
  return list;
}
/** The installed app a name means, or null when there is none or it could be two. */
export async function appNamed(name: string): Promise<{ name: string; id: string } | null> {
  if (process.platform !== 'win32') return /^[\p{L}\p{N}][\p{L}\p{N} ._+-]{0,60}$/u.test(name) ? { name, id: name } : null;
  // Two entries for one program (Start and a folder in it) are one app.
  const list = (await startMenu()).filter((a, i, all) => all.findIndex((b) => b.name === a.name && b.id === a.id) === i);
  return only(list, (a) => a.name, name);
}
/** Open an app without bringing it in front of what the person does. */
export async function open(a: { name: string; id: string }): Promise<Win | null> {
  // The Start menu also lists web links and documents: only programs.
  if (/^https?:|\.(url|html?|chm|txt|pdf)$/i.test(a.id)) throw new Error(`"${a.name}" is a link or a document, not a program.`);
  if (process.platform === 'win32' && !a.id.includes('!')) {
    // An ordinary program goes through its Start menu entry, which agent-desktop can't start. That one comes to the front.
    const had = new Set((await windows()).map((w) => w.id));
    const mine = round;
    await new Promise<void>((done) => execFile('explorer.exe', [`shell:AppsFolder\\${a.id}`], () => done()));
    for (let i = 0; i < 12 && mine === round; i++) {
      await new Promise((d) => setTimeout(d, 600));
      const now = await windows();
      const w = now.find((x) => !had.has(x.id) && x.title) ?? (i > 4 ? now.find((x) => x.front && only([a], (y) => y.name, x.title)) : undefined);
      if (w) return w;
    }
    return null;
  }
  const r = await run(['launch', '--', a.id], 45_000);
  if (!r.ok) throw new Error(why(r.error));
  const w = r.data?.window;
  return w ? { id: String(w.id), pid: Number(w.pid), app: String(w.app_name ?? ''), title: String(w.title ?? ''), front: !!w.is_focused, min: !!w.minimized, bounds: w.bounds } : null;
}
