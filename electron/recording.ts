// Recording: a thread's agent records its preview page or the Android emulator as an .mp4 in the thread's folder
// under recordings/, to show a bug or a finished feature. The preview is recorded as frames fed to the `ffmpeg`
// program, which must be on the PATH (the app downloads nothing); the emulator records itself through adb's
// screenrecord, so it needs no ffmpeg. A recording stops when asked, after the set seconds, and with its thread.
// KRYPT_FFMPEG_TEST (development builds) names a script that stands in. No real ffmpeg or device has been tried.
import { execFile, spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import * as store from './store';
import { testEnv } from './testenv';

export const on = (): boolean => !!store.settings().recording;
export const limit = (): number => Math.min(180, Math.max(5, Math.round(Number(store.settings().recordSeconds)) || 30));
export const TOOL = 'Record what happens as a video file in this thread\'s folder under recordings/. Call it with action start, do the things to show, then call it with action stop. It stops by itself after the time the person set.';

function program(args: string[]): { cmd: string; args: string[]; env: NodeJS.ProcessEnv } {
  const fake = testEnv('KRYPT_FFMPEG_TEST');
  return fake ? { cmd: process.execPath, args: [fake, ...args], env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' } } : { cmd: 'ffmpeg', args, env: process.env };
}
/** For the Plugins tab: is ffmpeg there. Looks only. */
export function check(): Promise<{ ok: boolean; note: string }> {
  const p = program(['-version']);
  return new Promise((done) =>
    execFile(p.cmd, p.args, { timeout: 10_000, windowsHide: true, env: p.env }, (e, out) =>
      done(e ? { ok: false, note: 'The ffmpeg program was not found on the PATH. The Android emulator can still be recorded.' } : { ok: true, note: String(out).split(/\r?\n/)[0].replace(/[\x00-\x1f]/g, ' ').slice(0, 70) }),
    ),
  );
}

/** A new file under the thread's recordings/ folder, never one that is there. */
export function outFile(cwd: string, name: string | undefined, fallback: string): string {
  const dir = path.join(cwd, 'recordings');
  fs.mkdirSync(dir, { recursive: true });
  const stem = (name ?? '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || fallback;
  let file = path.join(dir, `${stem}.mp4`);
  for (let n = 2; fs.existsSync(file); n++) file = path.join(dir, `${stem}-${n}.mp4`);
  return file;
}

// ── Frames into ffmpeg (the preview page) ───────────────────────────────────
interface Rec {
  file: string;
  child: ChildProcess;
  tick: ReturnType<typeof setInterval>;
  end: ReturnType<typeof setTimeout>;
  frames: number;
  at: number;
  err: string;
  done: Promise<void>;
  release(): void;
  auto: boolean;
  over: boolean;
}
const recs = new Map<string, Rec>();
/** A recording that stopped by itself, kept to tell the agent when it asks to stop. */
const ended = new Map<string, string>();

export const active = (tid: string): boolean => recs.has(tid);

/** Starts recording frames for a thread. `grab` gives one JPEG, or nothing when the page has none. Returns why not, or nothing. */
export function start(tid: string, file: string, fps: number, grab: () => Promise<Buffer | null>, release: () => void): string | null {
  if (recs.has(tid)) return 'A recording is already running. Stop it first.';
  ended.delete(tid);
  // Even sides, a format every player opens.
  const p = program(['-y', '-loglevel', 'error', '-f', 'image2pipe', '-framerate', String(fps), '-c:v', 'mjpeg', '-i', '-', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-vf', 'pad=ceil(iw/2)*2:ceil(ih/2)*2', '-movflags', '+faststart', file]);
  const child = spawn(p.cmd, p.args, { windowsHide: true, env: p.env, stdio: ['pipe', 'ignore', 'pipe'] });
  const rec: Rec = { file, child, frames: 0, at: Date.now(), err: '', auto: false, over: false, release, done: Promise.resolve(), tick: null as never, end: null as never };
  rec.done = new Promise<void>((ok) => {
    child.on('error', (e) => {
      rec.err = (e as NodeJS.ErrnoException).code === 'ENOENT' ? 'The ffmpeg program was not found. Plugins, Recording shows how to install it.' : e.message;
      ok();
    });
    child.on('exit', (code) => {
      if (code && !rec.err) rec.err = 'ffmpeg could not write the video.';
      ok();
    });
  });
  child.stderr?.on('data', (d) => (rec.err = (rec.err + String(d)).slice(-300)));
  child.stdin?.on('error', () => undefined);
  let busy = false;
  rec.tick = setInterval(() => {
    if (busy || rec.over) return;
    busy = true;
    void grab()
      .then((jpeg) => {
        if (jpeg && !rec.over && child.stdin?.writable) {
          child.stdin.write(jpeg);
          rec.frames++;
        }
      })
      .catch(() => undefined)
      .finally(() => (busy = false));
  }, Math.round(1000 / fps));
  rec.end = setTimeout(() => {
    rec.auto = true;
    void stop(tid).then((r) => ended.set(tid, r));
  }, limit() * 1000);
  recs.set(tid, rec);
  return null;
}

/** Stops a thread's recording and says what was saved. */
export async function stop(tid: string): Promise<string> {
  const rec = recs.get(tid);
  if (!rec) {
    const was = ended.get(tid);
    ended.delete(tid);
    return was ?? 'No recording is running.';
  }
  recs.delete(tid);
  rec.over = true;
  clearInterval(rec.tick);
  clearTimeout(rec.end);
  rec.release();
  rec.child.stdin?.end();
  const slow = setTimeout(() => rec.child.kill(), 30_000);
  await rec.done;
  clearTimeout(slow);
  const secs = Math.round((Date.now() - rec.at) / 1000);
  if (rec.err || !rec.frames || !fs.existsSync(rec.file)) {
    fs.rmSync(rec.file, { force: true });
    return `The recording could not be saved: ${rec.frames ? rec.err.replace(/[\x00-\x1f]/g, ' ').trim().slice(0, 200) || 'ffmpeg wrote no file.' : 'the page drew nothing to record.'}`;
  }
  return `${rec.auto ? `The recording stopped by itself after ${secs} s. ` : ''}Saved recordings/${path.basename(rec.file)} (${secs} s, ${rec.frames} frames).`;
}

/** The thread is gone, or its page is: the recording ends and its file goes. */
export function drop(tid: string): void {
  ended.delete(tid);
  const rec = recs.get(tid);
  if (!rec) return;
  recs.delete(tid);
  rec.over = true;
  clearInterval(rec.tick);
  clearTimeout(rec.end);
  rec.release();
  rec.child.kill();
  setTimeout(() => fs.rmSync(rec.file, { force: true }), 1500).unref?.();
}
export function shutdown(): void {
  for (const tid of [...recs.keys()]) drop(tid);
}
