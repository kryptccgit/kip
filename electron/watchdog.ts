// What a frozen or swollen app could not say itself. A user's log (2026-12-26) went quiet for twelve minutes, free memory
// fell from 16 GB to 1 GB, and the next line was a new start: nothing said what happened. A thread of its own hears a beat
// from main and writes to the same log when it stops. No prompt, reply, path or name: only times and sizes.
import { app } from 'electron';
import { Worker } from 'node:worker_threads';
import os from 'node:os';

const BEAT_MS = 2_000;
/** Beats missed before it is said. The worker counts its own ticks, so a computer that slept is no freeze. */
const MISSED = 5;
const HEAVY_MB = 4_096;
const LOOK_MS = 60_000;

const CODE = `
const { workerData: d } = require('node:worker_threads'); const fs = require('node:fs'); const path = require('node:path'); const os = require('node:os');
const beat = new Int32Array(d.beat); let last = -1, missed = 0, said = 0;
const mb = (n) => Math.round(n / 1048576);
const line = (t) => { const at = new Date().toISOString(); try { fs.appendFileSync(path.join(d.dir, 'krypt-agent-' + at.slice(0, 10) + '.log'), at + ' ERROR [freeze] ' + t + '\\n'); } catch {} };
setInterval(() => {
  if (Atomics.load(beat, 1)) { missed = 0; said = 0; return; }
  const now = Atomics.load(beat, 0);
  if (now !== last) { if (said) line('The app answers again after about ' + Math.round(missed * d.every / 1000) + ' s.'); last = now; missed = 0; said = 0; return; }
  missed++;
  if (missed === d.missed || (said && missed >= said * 4)) { said = missed; line('The app has not answered for ' + Math.round(missed * d.every / 1000) + ' s. It uses ' + mb(process.memoryUsage().rss) + ' MB, ' + mb(os.freemem()) + ' MB free on the computer.'); }
}, d.every);`;

let worker: Worker | null = null;
let timers: NodeJS.Timeout[] = [];
let flags: Int32Array | null = null;

/** A box that holds the app until the person answers it (showErrorBox) is no freeze. */
export function during(show: () => void): void {
  if (flags) Atomics.store(flags, 1, 1);
  try {
    show();
  } finally {
    if (flags) Atomics.store(flags, 1, 0);
  }
}

export function start(dir: string, log: (level: 'info' | 'warn', msg: string) => void, every = BEAT_MS): void {
  if (worker) return;
  const shared = new SharedArrayBuffer(8);
  const beat = (flags = new Int32Array(shared));
  try {
    worker = new Worker(CODE, { eval: true, workerData: { beat: shared, dir, every, missed: MISSED } });
    worker.on('error', () => undefined);
    worker.unref();
  } catch {
    return;
  }
  timers.push(setInterval(() => void Atomics.add(beat, 0, 1), every));
  // Which part of the app is heavy: said when it first passes 4 GB, and again each time it doubled.
  let next = HEAVY_MB;
  timers.push(
    setInterval(() => {
      const all = app.getAppMetrics().map((p) => ({ is: p.name || p.type, mb: Math.round((p.memory?.workingSetSize ?? 0) / 1024) }));
      const sum = all.reduce((n, p) => n + p.mb, 0);
      if (sum < next) return;
      next = sum * 2;
      const top = all.sort((a, b) => b.mb - a.mb).slice(0, 3).map((p) => `${p.is} ${p.mb} MB`).join(', ');
      log('warn', `The app uses ${sum} MB (${top}). ${Math.round(os.freemem() / 1048576)} MB free on the computer.`);
    }, LOOK_MS),
  );
  for (const t of timers) t.unref();
}

export function stop(): void {
  for (const t of timers) clearInterval(t);
  timers = [];
  void worker?.terminate();
  worker = null;
}
