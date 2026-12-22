// Offline dictation's speech model, fetched and kept by the app: NVIDIA Parakeet TDT 0.6b v3 (CC BY 4.0), in the
// ONNX form of the sherpa-onnx project, from its author's page on Hugging Face. It is data, not a program: the program
// that reads it (sherpa-onnx-node) ships inside the app.
//
// The files are fetched one by one, not as the project's .tar.bz2 (488 MB): the tar of Windows 10 and of a Linux
// without the bzip2 package can't open that.
//
// The rule this keeps: nothing is fetched by itself. The download starts from one button in the window (its own
// channel: never Kip, an agent, an automation, the phone or the CLI), and the page shows the size and where it comes
// from first. The address, the sizes and the SHA-256s are constants in this file, compared on 2026-12-22 with the files
// in the release archive the app knew before; a file that is not exactly that one is thrown away. If one changes, the
// download fails with a plain message until a newer Kip Agent knows it: it never falls back to trusting what the server
// says. The request carries nothing about the person. KRYPT_SPEECH_MODEL_TEST ("address of a folder|name:sha256:bytes|…",
// the names as in FILES, development builds) points it at a stand-in.
import { app, net } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import type { SpeechModelState } from '../shared/types';
import { fetchFile } from './fetchfile';
import { testEnv } from './testenv';

const ID = 'parakeet-tdt-0.6b-v3-int8';
const NAME = 'Parakeet TDT 0.6b v3';
const SOURCE = 'huggingface.co/csukuangfj';
/** The commit is part of the address, so the files under it don't change. */
const BASE = 'https://huggingface.co/csukuangfj/sherpa-onnx-nemo-parakeet-tdt-0.6b-v3-int8/resolve/47ae16ffe8296c615b38407145d645adf5f9e8c0/';
const PARTS = { encoder: 'encoder.int8.onnx', decoder: 'decoder.int8.onnx', joiner: 'joiner.int8.onnx', tokens: 'tokens.txt' } as const;
type Part = keyof typeof PARTS;
/** A short recording that comes with the model, kept for the page's Try it button. */
const SAMPLE = 'sample.wav';
const SAMPLE_AT = 'test_wavs/en.wav';
/** The big one last: a wrong small file is found out before it. */
const FILES: Array<{ name: string; sha256: string; size: number }> = [
  { name: PARTS.tokens, size: 93_939, sha256: 'd58544679ea4bc6ac563d1f545eb7d474bd6cfa467f0a6e2c1dc1c7d37e3c35d' },
  { name: SAMPLE_AT, size: 184_608, sha256: '148b936b43ce7c546a866e64da059f0458aee2d65e617f16e9d94f06e8d99ed6' },
  { name: PARTS.joiner, size: 6_355_277, sha256: 'cbd02f3696e9944970111fb439d9c3fd365a80374565f13f2b9c7007d253fc98' },
  { name: PARTS.decoder, size: 11_845_274, sha256: '0222a86147299d4dee90edf95b6d13827edb42ad8b7c9cf0b2582f030937c0b5' },
  { name: PARTS.encoder, size: 653_312_901, sha256: '269c3819b33395c9a85b68afa6378d76cb52ccb2f38cb9e657285c23e0a1ebe8' },
];

export interface ModelFiles {
  encoder: string;
  decoder: string;
  joiner: string;
  tokens: string;
}
interface Kept {
  at: number;
  sizes: Record<Part, number>;
}
interface Live {
  status: SpeechModelState['status'];
  percent?: number;
  error?: string;
  stop?: AbortController;
}

const brief = (e: unknown): string => ((e as Error)?.message || String(e)).split('\n')[0].slice(0, 200);
const root = (): string => path.join(app.getPath('userData'), 'speech-models');
const dir = (): string => path.join(root(), ID);

let live: Live = { status: 'idle' };
let kept: Kept | null | undefined;
let push: (s: SpeechModelState) => void = () => undefined;
let log: (level: 'info' | 'warn', text: string) => void = () => undefined;

export function init(o: { push: typeof push; log: typeof log }): void {
  push = o.push;
  log = o.log;
}

function want(): { base: string; files: typeof FILES; size: number } {
  const [at, ...list] = (testEnv('KRYPT_SPEECH_MODEL_TEST') ?? '').split('|');
  const stand = list.flatMap((l) => {
    const m = /^([^:]+):([0-9a-f]{64}):(\d+)$/.exec(l);
    return m ? [{ name: m[1], sha256: m[2], size: Number(m[3]) }] : [];
  });
  const test = /^https?:\/\//.test(at) && stand.length > 0;
  const files = test ? stand : FILES;
  return { base: test ? `${at.replace(/\/$/, '')}/` : BASE, files, size: files.reduce((n, f) => n + f.size, 0) };
}

function readKept(): Kept | null {
  if (kept !== undefined) return kept;
  kept = null;
  try {
    const j = JSON.parse(fs.readFileSync(path.join(dir(), 'kept.json'), 'utf8')) as Kept;
    if (j && typeof j.at === 'number' && j.sizes && (Object.keys(PARTS) as Part[]).every((p) => Number.isFinite(j.sizes[p]))) kept = j;
  } catch {
    // Nothing kept.
  }
  return kept;
}

/** The model's files, when all four are there and are the size they were when they came. */
export function files(): ModelFiles | null {
  const have = readKept();
  if (!have) return null;
  const out = {} as ModelFiles;
  for (const p of Object.keys(PARTS) as Part[]) {
    const f = path.join(dir(), PARTS[p]);
    try {
      if (fs.statSync(f).size !== have.sizes[p]) return null;
    } catch {
      return null;
    }
    out[p] = f;
  }
  return out;
}

/** The short recording kept beside the model, if it came. */
export function sample(): string | null {
  const f = path.join(dir(), SAMPLE);
  return files() && fs.existsSync(f) ? f : null;
}

export function state(): SpeechModelState {
  const have = files() ? readKept() : null;
  return {
    name: NAME,
    source: SOURCE,
    size: want().size,
    status: live.status,
    ...(live.percent !== undefined ? { percent: live.percent } : {}),
    ...(live.error ? { error: live.error } : {}),
    ...(have ? { installed: { at: have.at, bytes: Object.values(have.sizes).reduce((a, b) => a + b, 0) }, sample: !!sample() } : {}),
  };
}

function set(patch: Partial<Live>): SpeechModelState {
  live = { ...live, ...patch };
  const s = state();
  push(s);
  return s;
}

/** Move the finished folder into place. An antivirus may still be reading the big file on Windows: wait for it a little. */
async function moveTo(from: string, to: string): Promise<void> {
  for (let n = 1; ; n++) {
    try {
      return fs.renameSync(from, to);
    } catch (e) {
      if (n >= 8) throw e;
      await new Promise((r) => setTimeout(r, 1000));
    }
  }
}

function freeBytes(at: string): number | null {
  try {
    const s = fs.statfsSync(at);
    return Number(s.bavail) * Number(s.bsize);
  } catch {
    return null;
  }
}

const mb = (n: number): string => `${Math.round(n / 1_000_000).toLocaleString('en-US')} MB`;

/** Fetch the model's files, check each is the one this app knows, and keep them when all are. From the window's button only. */
export async function get(): Promise<SpeechModelState> {
  if (live.status === 'downloading') return state();
  const w = want();
  const base = root();
  const part = path.join(base, `${ID}.part`);
  const tmp = path.join(base, `${ID}.tmp`);
  const stop = new AbortController();
  try {
    fs.mkdirSync(base, { recursive: true });
    // What a try that was cut off (the app closed) left behind, before the free space is counted; `part` is the archive
    // older versions fetched.
    for (const f of [part, tmp]) fs.rmSync(f, { recursive: true, force: true });
  } catch (e) {
    return set({ status: 'error', error: `Could not prepare its folder: ${brief(e)}` });
  }
  const free = freeBytes(base);
  const need = w.size + 50_000_000;
  if (free !== null && free < need) return set({ status: 'error', error: `Not enough free disk space: it needs about ${mb(need)}, and ${mb(free)} is free.` });
  set({ status: 'downloading', percent: 0, error: undefined, stop });
  try {
    fs.mkdirSync(tmp, { recursive: true });
    let before = 0;
    let shown = 0;
    for (const f of w.files) {
      const to = path.join(tmp, f.name === SAMPLE_AT ? SAMPLE : f.name);
      try {
        await fetchFile((url, init) => net.fetch(url, init), { url: w.base + f.name, sha256: f.sha256, size: f.size }, to, {
          signal: stop.signal,
          onBytes: (got) => {
            const pct = Math.min(99, Math.floor(((before + got) / w.size) * 100));
            if (pct !== shown) set({ percent: (shown = pct) });
          },
        });
      } catch (e) {
        // The sample is only for Try it: the model works without it.
        if (f.name !== SAMPLE_AT || stop.signal.aborted) throw e;
        fs.rmSync(to, { force: true });
        log('warn', `${NAME}: no sample recording: ${brief(e)}`);
      }
      before += f.size;
    }
    const sizes = {} as Record<Part, number>;
    for (const p of Object.keys(PARTS) as Part[]) sizes[p] = fs.statSync(path.join(tmp, PARTS[p])).size;
    const now: Kept = { at: Date.now(), sizes };
    fs.writeFileSync(path.join(tmp, 'kept.json'), JSON.stringify(now));
    const dest = dir();
    fs.rmSync(dest, { recursive: true, force: true });
    await moveTo(tmp, dest);
    kept = now;
    log('info', `${NAME} speech model fetched from ${SOURCE} and kept in ${dest}`);
    return set({ status: 'idle', percent: undefined, stop: undefined });
  } catch (e) {
    // A file still locked (the case that failed the write) must not keep the status at downloading.
    for (const f of [part, tmp]) {
      try {
        fs.rmSync(f, { recursive: true, force: true });
      } catch (err) {
        log('warn', `${NAME}: could not remove ${path.basename(f)}: ${brief(err)}`);
      }
    }
    if (stop.signal.aborted) return set({ status: 'idle', percent: undefined, stop: undefined });
    log('warn', `${NAME} download failed: ${brief(e)}`);
    return set({ status: 'error', percent: undefined, stop: undefined, error: `Download failed: ${brief(e)}` });
  }
}

export function cancel(): SpeechModelState {
  live.stop?.abort();
  return state();
}

/** Remove the model. The caller stops the speech worker first, so the files are free. */
export function remove(): SpeechModelState {
  if (live.status === 'downloading') return state();
  try {
    fs.rmSync(dir(), { recursive: true, force: true });
    kept = null;
  } catch (e) {
    log('warn', `${NAME}: ${brief(e)}`);
    return set({ status: 'error', error: `Could not remove it: ${brief(e)}` });
  }
  return set({ status: 'idle', error: undefined });
}
