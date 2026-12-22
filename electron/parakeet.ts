// Offline dictation with Parakeet: the speech model the person fetched (speechmodel.ts), read by sherpa-onnx-node in
// a process of its own (resources/speech-worker.cjs). No sound and no text leaves the computer.
//
// The worker starts on the first recording and holds the model in memory. It is stopped after five quiet minutes, when
// the model is removed and when the app quits, which is how the memory comes back. One recording at a time.
import { utilityProcess, type UtilityProcess } from 'electron';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import * as speechmodel from './speechmodel';

export type Heard = { ok: true; text: string; ms: number; loadMs: number; seconds: number } | { ok: false; message: string };

const SCRIPT = (): string => path.join(__dirname, '../resources/speech-worker.cjs');
const IDLE_MS = 5 * 60_000;
const ANSWER_MS = 240_000;
/** Native files cannot be read from inside the app's archive: they are unpacked beside it (asarUnpack in package.json). */
const unpacked = (p: string): string => p.replace(/app\.asar([\\/])/, 'app.asar.unpacked$1');

let child: UtilityProcess | null = null;
let seq = 0;
let idle: NodeJS.Timeout | null = null;
let lastErr = '';
const waiting = new Map<number, (r: Heard) => void>();
let log: (level: 'info' | 'warn', text: string) => void = () => undefined;

export function init(o: { log: typeof log }): void {
  log = o.log;
}

/** The runtime's own folder for this computer (its native file and the libraries beside it). */
function runtimeDir(): string {
  const plat = process.platform === 'win32' ? 'win' : process.platform;
  return unpacked(path.join(__dirname, '../node_modules', `sherpa-onnx-${plat}-${process.arch}`));
}
/** Is the runtime for this computer inside the app? It ships with it; a build for another system would lack it. */
export const runtime = (): boolean => fs.existsSync(path.join(runtimeDir(), 'sherpa-onnx.node'));

function fail(message: string): void {
  for (const done of waiting.values()) done({ ok: false, message });
  waiting.clear();
}

export function stop(): void {
  if (idle) clearTimeout(idle);
  idle = null;
  const c = child;
  child = null;
  if (c) {
    try {
      c.kill();
    } catch {
      // Already gone.
    }
  }
  fail('Dictation was stopped.');
}

function start(): UtilityProcess {
  if (child) return child;
  // Its libraries sit beside the native file. Windows finds them there; the other two need the folder named
  // (the runtime's own install notes, read 2026-12-19).
  const dir = runtimeDir();
  const env: NodeJS.ProcessEnv = { ...process.env };
  if (process.platform === 'darwin') env.DYLD_LIBRARY_PATH = [dir, process.env.DYLD_LIBRARY_PATH].filter(Boolean).join(':');
  if (process.platform === 'linux') env.LD_LIBRARY_PATH = [dir, process.env.LD_LIBRARY_PATH].filter(Boolean).join(':');
  lastErr = '';
  const c = utilityProcess.fork(SCRIPT(), [], { serviceName: 'Kip Agent speech', stdio: ['ignore', 'ignore', 'pipe'], env });
  c.stderr?.on('data', (d: Buffer) => {
    if (child !== c) return;
    lastErr = (lastErr + d.toString('utf8')).slice(-600);
  });
  c.on('message', (m: Heard & { id: number }) => {
    const { id, ...r } = m;
    const done = waiting.get(id);
    if (!done) return;
    waiting.delete(id);
    done(r as Heard);
  });
  c.on('exit', (code) => {
    // A worker stop() killed has had its asks failed already; what waits now belongs to the next one.
    if (child !== c) return;
    child = null;
    if (!waiting.size) return;
    const why = lastErr.replace(/[\x00-\x1f]+/g, ' ').trim().slice(-200);
    log('warn', `the speech worker stopped (${code})${why ? `: ${why}` : ''}`);
    fail(`The speech engine stopped${why ? `: ${why}` : '.'}`);
  });
  child = c;
  return c;
}

function ask(msg: Record<string, unknown>): Promise<Heard> {
  const files = speechmodel.files();
  if (!files) return Promise.resolve({ ok: false, message: 'Offline dictation has no speech model yet. Get it under Plugins, Offline dictation.' });
  if (!runtime()) return Promise.resolve({ ok: false, message: `This build of Kip Agent has no speech runtime for ${process.platform} ${process.arch}. Use whisper.cpp under Plugins, Offline dictation.` });
  if (idle) clearTimeout(idle);
  let c: UtilityProcess;
  try {
    c = start();
  } catch (e) {
    return Promise.resolve({ ok: false, message: `The speech engine did not start: ${(e as Error).message.split('\n')[0]}` });
  }
  const id = ++seq;
  // Half the processor's threads, four at most: the rest stay free for the agents.
  const threads = Math.max(1, Math.min(4, Math.floor(os.cpus().length / 2)));
  return new Promise<Heard>((resolve) => {
    const timer = setTimeout(() => {
      if (!waiting.delete(id)) return;
      resolve({ ok: false, message: 'The speech engine took too long and was stopped.' });
      stop();
    }, ANSWER_MS);
    waiting.set(id, (r) => {
      clearTimeout(timer);
      if (idle) clearTimeout(idle);
      idle = setTimeout(stop, IDLE_MS);
      resolve(r);
    });
    c.postMessage({ id, files, threads, ...msg });
  });
}

/** 16 kHz mono 16-bit samples to text. */
export const transcribe = (pcm: Uint8Array): Promise<Heard> => ask({ op: 'pcm', pcm });

/** The short recording that came with the model, for the page's Try it button: proves the engine runs here, with no microphone. */
export function trySample(): Promise<Heard> {
  const file = speechmodel.sample();
  if (!file) return Promise.resolve({ ok: false, message: 'The model came with no sample recording.' });
  return ask({ op: 'wav', file });
}
