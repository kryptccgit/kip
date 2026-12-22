import { execFile, spawn } from 'node:child_process';
import type { ServerInfo } from '../shared/types';

// What's listening on this machine that a thread started: a dev server its
// agent ran, or one from its terminal. Ports map to processes, processes to
// their parents, up to an agent or terminal process the app knows. Only
// those are listed (and can be stopped): nothing else on the machine.

export interface Deps {
  /** pid -> thread, for agent processes and terminals. */
  roots(): Map<number, string>;
  title(tid: string): string | undefined;
}

let deps: Deps;
export function init(d: Deps): void {
  deps = d;
}

interface Proc {
  pid: number;
  ppid: number;
  name: string;
  /** Creation time (Windows only), to tell a real parent from a reused pid. */
  t?: number;
}
interface Listen {
  port: number;
  address: string;
  pid: number;
}

function run(file: string, args: string[], timeout = 15_000): Promise<string> {
  return new Promise((resolve) => {
    execFile(file, args, { windowsHide: true, timeout, maxBuffer: 16 * 1024 * 1024 }, (_err, out) => resolve(out?.toString() ?? ''));
  });
}

const PS = `$ErrorActionPreference='SilentlyContinue'
$c = @(Get-NetTCPConnection -State Listen | Select-Object LocalAddress,LocalPort,OwningProcess)
$p = @(Get-CimInstance Win32_Process | Select-Object ProcessId,ParentProcessId,Name,@{n='T';e={$_.CreationDate.ToFileTimeUtc()}})
@{ c = $c; p = $p } | ConvertTo-Json -Depth 3 -Compress`;

async function snapshotWin(): Promise<{ listens: Listen[]; procs: Proc[] }> {
  const out = await run('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', PS], 30_000);
  try {
    const j = JSON.parse(out) as { c: Array<{ LocalAddress: string; LocalPort: number; OwningProcess: number }>; p: Array<{ ProcessId: number; ParentProcessId: number; Name: string; T?: number }> };
    return {
      listens: (j.c ?? []).map((c) => ({ port: c.LocalPort, address: c.LocalAddress, pid: c.OwningProcess })),
      procs: (j.p ?? []).map((p) => ({ pid: p.ProcessId, ppid: p.ParentProcessId, name: p.Name, t: Number(p.T) || 0 })),
    };
  } catch {
    return { listens: [], procs: [] };
  }
}

async function snapshotPosix(): Promise<{ listens: Listen[]; procs: Proc[] }> {
  const [lsof, ps] = await Promise.all([run('lsof', ['-nP', '-iTCP', '-sTCP:LISTEN', '-F', 'pn']), run('ps', ['-A', '-o', 'pid=,ppid=,comm='])]);
  const listens: Listen[] = [];
  let pid = 0;
  for (const line of lsof.split('\n')) {
    if (line.startsWith('p')) pid = Number(line.slice(1));
    else if (line.startsWith('n')) {
      const m = /^(.*):(\d+)$/.exec(line.slice(1));
      if (m) listens.push({ port: Number(m[2]), address: m[1], pid });
    }
  }
  const procs = ps
    .split('\n')
    .map((l) => /^\s*(\d+)\s+(\d+)\s+(.*)$/.exec(l))
    .filter((m): m is RegExpExecArray => !!m)
    .map((m) => ({ pid: Number(m[1]), ppid: Number(m[2]), name: m[3].split('/').pop() ?? m[3] }));
  return { listens, procs };
}

/** Every process with its parent and resident memory in megabytes. */
async function memSnapshot(): Promise<Array<{ pid: number; ppid: number; mb: number; t?: number }>> {
  if (process.platform === 'win32') {
    const out = await run('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', "$ErrorActionPreference='SilentlyContinue'; @(Get-CimInstance Win32_Process | Select-Object ProcessId,ParentProcessId,WorkingSetSize,@{n='T';e={$_.CreationDate.ToFileTimeUtc()}}) | ConvertTo-Json -Compress"], 30_000);
    try {
      const j = JSON.parse(out) as Array<{ ProcessId: number; ParentProcessId: number; WorkingSetSize: number; T?: number }>;
      return j.map((p) => ({ pid: p.ProcessId, ppid: p.ParentProcessId, mb: (Number(p.WorkingSetSize) || 0) / 1048576, t: Number(p.T) || 0 }));
    } catch {
      return [];
    }
  }
  const ps = await run('ps', ['-A', '-o', 'pid=,ppid=,rss=']);
  return ps
    .split('\n')
    .map((l) => /^\s*(\d+)\s+(\d+)\s+(\d+)/.exec(l))
    .filter((m): m is RegExpExecArray => !!m)
    .map((m) => ({ pid: Number(m[1]), ppid: Number(m[2]), mb: Number(m[3]) / 1024 }));
}

/** The memory of each agent process and everything under it (its MCP servers, shells, dev servers). */
export async function agentMemory(roots: number[]): Promise<Map<number, { mb: number; procs: number }>> {
  const out = new Map<number, { mb: number; procs: number }>();
  if (!roots.length) return out;
  const all = await memSnapshot();
  const kids = new Map<number, number[]>();
  const mb = new Map<number, number>();
  const born = new Map<number, number>();
  for (const p of all) {
    mb.set(p.pid, p.mb);
    if (p.t) born.set(p.pid, p.t);
  }
  for (const p of all) {
    // Windows keeps a dead parent's pid on its children and hands the number out again: a "parent" started later is someone else.
    const parent = born.get(p.ppid);
    if (p.t && parent && parent > p.t) continue;
    kids.set(p.ppid, [...(kids.get(p.ppid) ?? []), p.pid]);
  }
  for (const root of roots) {
    if (!mb.has(root)) continue;
    let sum = 0;
    let n = 0;
    const seen = new Set<number>();
    const todo = [root];
    // A pid can be reused as its own ancestor's on Windows: the seen set ends a loop.
    while (todo.length && seen.size < 2000) {
      const pid = todo.pop()!;
      if (seen.has(pid)) continue;
      seen.add(pid);
      sum += mb.get(pid) ?? 0;
      n++;
      todo.push(...(kids.get(pid) ?? []));
    }
    out.set(root, { mb: Math.round(sum), procs: n });
  }
  return out;
}

/** pids found last time, so Stop only reaches a process this list showed. */
let shown = new Set<number>();

export async function list(): Promise<ServerInfo[]> {
  const { listens, procs } = process.platform === 'win32' ? await snapshotWin() : await snapshotPosix();
  const byPid = new Map(procs.map((p) => [p.pid, p]));
  const roots = deps.roots();
  const owner = (pid: number): string | undefined => {
    let cur: number | undefined = pid;
    for (let i = 0; cur && i < 64; i++) {
      if (roots.has(cur)) return roots.get(cur);
      const p = byPid.get(cur);
      if (!p || p.ppid === cur) return undefined;
      // Windows keeps a dead parent's pid on its children and hands the number out again: a "parent" started later is someone else.
      const par = byPid.get(p.ppid);
      if (p.t && par?.t && par.t > p.t) return undefined;
      cur = p.ppid;
    }
    return undefined;
  };
  const out: ServerInfo[] = [];
  const seen = new Set<string>();
  for (const l of listens) {
    // An agent's own ports (Claude Code's, an ACP agent's) aren't servers it started.
    if (roots.has(l.pid)) continue;
    const tid = owner(l.pid);
    if (!tid) continue;
    // One row per port and process (IPv4 and IPv6 listeners of the same server).
    const key = `${l.port}:${l.pid}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ port: l.port, address: l.address, pid: l.pid, name: byPid.get(l.pid)?.name ?? 'process', tid, thread: deps.title(tid) });
  }
  out.sort((a, b) => a.port - b.port);
  shown = new Set(out.map((s) => s.pid));
  return out;
}

/** Stop a listed server and everything it started. Looks again first: the pid may have gone and been reused since the list was shown. */
export async function stop(pid: number): Promise<boolean> {
  if (!shown.has(pid)) return false;
  if (!(await list()).some((x) => x.pid === pid)) return false;
  if (process.platform === 'win32') spawn('taskkill', ['/pid', String(pid), '/t', '/f'], { windowsHide: true, stdio: 'ignore' });
  else {
    try {
      process.kill(pid, 'SIGTERM');
    } catch {
      return false;
    }
  }
  shown.delete(pid);
  return true;
}
