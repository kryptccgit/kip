import { useCallback, useEffect, useRef, useState } from 'react';
import { hold } from './hold';
import { silenceWatch } from '../../shared/silence';

// Dictation: record the microphone, turn it into 16 kHz mono 16-bit PCM
// (the one format ElevenLabs Scribe names exactly), and let main send it. It ends by itself once the person stops
// talking (shared/silence.ts), unless they chose to press the button for that.

export type VoiceState = 'idle' | 'recording' | 'working';
const MAX_MS = 5 * 60_000;
const NOTHING = 'Heard nothing. Try again a little closer to the mic.';

/** Tells how loud the microphone is every 50 ms, 0 to 1. Null where the sound can't be measured: the button still ends it. */
function listen(stream: MediaStream, onLevel: (level: number, dt: number) => void): (() => void) | null {
  try {
    const ctx = new AudioContext();
    void ctx.resume();
    const an = ctx.createAnalyser();
    an.fftSize = 2048;
    ctx.createMediaStreamSource(stream).connect(an);
    const buf = new Float32Array(an.fftSize);
    let last = performance.now();
    const t = window.setInterval(() => {
      const now = performance.now();
      const dt = now - last;
      last = now;
      if (ctx.state !== 'running') return;
      an.getFloatTimeDomainData(buf);
      onLevel(Math.sqrt(buf.reduce((n, v) => n + v * v, 0) / buf.length), Math.min(dt, 1000));
    }, 50);
    return () => {
      window.clearInterval(t);
      void ctx.close();
    };
  } catch {
    return null;
  }
}

async function toPcm16k(blob: Blob): Promise<Uint8Array> {
  const ctx = new OfflineAudioContext(1, 1, 16000);
  const decoded = await ctx.decodeAudioData(await blob.arrayBuffer());
  // Resample and mix down to mono at 16 kHz.
  const off = new OfflineAudioContext(1, Math.max(1, Math.ceil(decoded.duration * 16000)), 16000);
  const src = off.createBufferSource();
  src.buffer = decoded;
  src.connect(off.destination);
  src.start();
  const out = (await off.startRendering()).getChannelData(0);
  const pcm = new DataView(new ArrayBuffer(out.length * 2));
  for (let i = 0; i < out.length; i++) {
    const v = Math.max(-1, Math.min(1, out[i]));
    pcm.setInt16(i * 2, v < 0 ? v * 0x8000 : v * 0x7fff, true);
  }
  return new Uint8Array(pcm.buffer);
}

/** `keep`: when the box goes away while it listens, what was said is still turned into text. Without it the recording is thrown away. */
export function useDictation(onText: (text: string) => void, onError: (message: string) => void, press = false, keep = false) {
  const [state, setState] = useState<VoiceState>('idle');
  useEffect(() => (state === 'idle' ? undefined : hold(() => true)), [state]);
  const [ms, setMs] = useState(0);
  const rec = useRef<{ mr: MediaRecorder; stream: MediaStream; chunks: Blob[]; started: number; timer: number; cancelled: boolean; deaf?: (() => void) | null } | null>(null);
  const cb = useRef({ onText, onError, press });
  cb.current = { onText, onError, press };
  // Set before the first await, so a second click while the mic is opening does nothing.
  const starting = useRef(false);
  // Bumped by a cancel or an unmount: a start still waiting on the mic sees it and lets go.
  const gen = useRef(0);
  const alive = useRef(true);
  // The recording being turned into text.
  const heard = useRef<{ cancelled: boolean } | null>(null);

  const finish = useCallback(async (cancel: boolean) => {
    if (cancel) gen.current++;
    const r = rec.current;
    if (!r) return;
    r.cancelled = cancel;
    window.clearInterval(r.timer);
    r.deaf?.();
    r.deaf = null;
    if (r.mr.state !== 'inactive') r.mr.stop();
  }, []);

  const start = useCallback(async () => {
    if (rec.current || starting.current) return;
    starting.current = true;
    const my = ++gen.current;
    let stream: MediaStream;
    try {
      if (!(await window.krypt.micAccess())) return cb.current.onError('Kip Agent has no microphone access. Allow it in your system settings.');
      try {
        stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true } });
      } catch (e) {
        return cb.current.onError(`No microphone: ${(e as Error).message}`);
      }
    } finally {
      starting.current = false;
    }
    // Cancelled, unmounted or started again while the mic was opening: let go of it.
    if (!alive.current || my !== gen.current || rec.current) {
      stream.getTracks().forEach((t) => t.stop());
      return;
    }
    const mr = new MediaRecorder(stream, MediaRecorder.isTypeSupported('audio/webm;codecs=opus') ? { mimeType: 'audio/webm;codecs=opus' } : undefined);
    const r = { mr, stream, chunks: [] as Blob[], started: Date.now(), timer: 0, cancelled: false, deaf: null as (() => void) | null };
    mr.ondataavailable = (e) => e.data.size && r.chunks.push(e.data);
    mr.onstop = async () => {
      // Ended without the button (the microphone was unplugged): the clock and the listening go too.
      window.clearInterval(r.timer);
      r.deaf?.();
      r.deaf = null;
      stream.getTracks().forEach((t) => t.stop());
      rec.current = null;
      setMs(0);
      if (r.cancelled || !r.chunks.length) return setState('idle');
      setState('working');
      heard.current = r;
      try {
        const pcm = await toPcm16k(new Blob(r.chunks, { type: mr.mimeType }));
        const res = await window.krypt.transcribe(pcm);
        if (r.cancelled) return;
        if (!res.ok) cb.current.onError(res.message);
        else if (!res.text) cb.current.onError(NOTHING);
        else cb.current.onText(res.text);
      } catch (e) {
        if (!r.cancelled) cb.current.onError(`Could not read the recording: ${(e as Error).message}`);
      } finally {
        heard.current = null;
        setState('idle');
      }
    };
    r.timer = window.setInterval(() => {
      const t = Date.now() - r.started;
      setMs(t);
      if (t >= MAX_MS) void finish(false);
    }, 200);
    rec.current = r;
    if (!cb.current.press) {
      const step = silenceWatch();
      r.deaf = listen(stream, (level, dt) => {
        const h = step(level, dt);
        if (h === 'done') void finish(false);
        else if (h === 'nothing') {
          void finish(true);
          cb.current.onError(NOTHING);
        }
      });
    }
    mr.start(250);
    setState('recording');
  }, [finish]);

  // Stop the mic if the composer goes away mid-recording.
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      void finish(!keep);
    };
  }, [finish, keep]);

  /** Throws the recording away; with `all`, also one that has ended and is being turned into text. */
  const cancel = (all = false): Promise<void> => {
    if (all && heard.current) heard.current.cancelled = true;
    return finish(true);
  };
  return { state, ms, start, stop: () => finish(false), cancel };
}
