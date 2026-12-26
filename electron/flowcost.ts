// What a running workflow has spent so far. Claude Code reports a workflow's cost only when it is over, but it writes each
// agent's answers, with their exact token use, to the session's folder as they come. Read here for the spending ceiling.
// Only the usage figures are taken from those files: nothing an agent wrote is kept, shown or sent.
import fs from 'node:fs';
import path from 'node:path';

export interface Used {
  model: string;
  input: number;
  output: number;
  cacheRead: number;
  /** Written to the cache for five minutes, and for an hour (dearer). */
  write5m: number;
  write1h: number;
}

/** One answer's use from a transcript line, or null for any other line. */
export function lineUse(line: string): { id: string; at: number; use: Used } | null {
  if (!line.includes('"usage"')) return null;
  try {
    const d = JSON.parse(line) as { type?: string; timestamp?: string; message?: { id?: string; model?: string; usage?: Record<string, unknown> } };
    const u = d.message?.usage;
    if (d.type !== 'assistant' || !u || !d.message?.id) return null;
    const n = (v: unknown): number => (typeof v === 'number' && v > 0 ? v : 0);
    const c = (u.cache_creation ?? {}) as Record<string, unknown>;
    const write1h = n(c.ephemeral_1h_input_tokens);
    return {
      id: d.message.id,
      at: Date.parse(d.timestamp ?? '') || 0,
      use: { model: d.message.model ?? '', input: n(u.input_tokens), output: n(u.output_tokens), cacheRead: n(u.cache_read_input_tokens), write5m: Math.max(0, n(u.cache_creation_input_tokens) - write1h), write1h },
    };
  } catch {
    return null;
  }
}

/** The session's folder for its workflows, under whichever project folder Claude Code put it. */
function folderOf(home: string, sid: string): string | null {
  const root = path.join(home, 'projects');
  try {
    for (const d of fs.readdirSync(root)) {
      const at = path.join(root, d, sid, 'subagents', 'workflows');
      if (fs.existsSync(at)) return at;
    }
  } catch {
    /* no such folder yet */
  }
  return null;
}

/** Follows one session's workflow agents. `since`: answers up to then are in a count the app already has. */
export class FlowMeter {
  private dir: string | null = null;
  private files = new Map<string, { at: number; rest: Buffer }>();
  /** By message: one answer is written as several lines, each with the same use. */
  private seen = new Map<string, { at: number; use: Used }>();
  constructor(
    private home: string,
    private sid: string,
  ) {}

  /** What was written since the last look. */
  read(): void {
    this.dir ??= folderOf(this.home, this.sid);
    if (!this.dir) return;
    for (const f of fs.readdirSync(this.dir, { recursive: true, withFileTypes: true })) {
      if (!f.isFile() || !/^agent-.*\.jsonl$/.test(f.name)) continue;
      const file = path.join(f.parentPath, f.name);
      const was = this.files.get(file) ?? { at: 0, rest: Buffer.alloc(0) };
      const size = fs.statSync(file).size;
      if (size <= was.at) continue;
      const buf = Buffer.alloc(size - was.at);
      const fd = fs.openSync(file, 'r');
      let got = 0;
      try {
        got = fs.readSync(fd, buf, 0, buf.length, was.at);
      } finally {
        fs.closeSync(fd);
      }
      // A line still being written waits for its end.
      const all = Buffer.concat([was.rest, buf.subarray(0, got)]);
      const end = all.lastIndexOf(10) + 1;
      this.files.set(file, { at: was.at + got, rest: Buffer.from(all.subarray(end)) });
      for (const line of all.subarray(0, end).toString('utf8').split('\n')) {
        const u = lineUse(line);
        if (u) this.seen.set(u.id, { at: u.at, use: u.use });
      }
    }
  }

  /** The cost of the answers after `since`, by the given prices. A model with no price counts as nothing. */
  cost(since: number, priceOf: (model: string) => { input: number; output: number; cacheRead: number; cacheWrite: number } | null): number {
    let sum = 0;
    for (const { at, use } of this.seen.values()) {
      const p = at > since ? priceOf(use.model) : null;
      if (p) sum += (use.input * p.input + use.output * p.output + use.cacheRead * p.cacheRead + use.write5m * p.cacheWrite + use.write1h * Math.max(p.cacheWrite, p.input * 2)) / 1e6;
    }
    return sum;
  }
}
