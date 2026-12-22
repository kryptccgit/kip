import { execFile } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import * as secrets from './secrets';
import * as parakeet from './parakeet';
import * as speechmodel from './speechmodel';
import { settings } from './store';
import { testEnv } from './testenv';

// Voice input through ElevenLabs speech to text (Scribe), on the user's own key.
// The window records and sends 16 kHz mono 16-bit PCM; the key stays here.
// POST /v1/speech-to-text, multipart: model_id, file, file_format, language_code.

const KEY = 'voice:elevenlabs';
// KRYPT_ELEVENLABS_URL points at a mock server for tests (dev runs only).
const BASE = (): string => (testEnv('KRYPT_ELEVENLABS_URL') || 'https://api.elevenlabs.io').replace(/\/+$/, '');

export const hasKey = (): boolean => secrets.has(KEY);
export const setKey = (key: string | null): void => secrets.set(KEY, key?.trim() || null);

export type Transcript = { ok: true; text: string } | { ok: false; message: string };

function reason(status: number, body: unknown): string {
  const d = (body as { detail?: unknown } | null)?.detail;
  const detail = typeof d === 'string' ? d : Array.isArray(d) ? d.map((x: { msg?: string }) => x?.msg).filter(Boolean).join('; ') : (d as { message?: string } | undefined)?.message;
  if (status === 401) return 'ElevenLabs turned the key down. Check it in Settings, General.';
  if (status === 429) return `ElevenLabs is limiting this key${detail ? `: ${detail}` : '. Wait a moment, or check your plan.'}`;
  return `ElevenLabs said ${status}${detail ? `: ${detail}` : '.'}`;
}

// ── Offline, on this computer (settings.dictationLocal). Nothing leaves it. Two engines: ────────────────
// Parakeet (parakeet.ts): the app's own runtime and a speech model the person fetched with one button.
// whisper.cpp: the person's own program and model, for the languages Parakeet does not cover.
// The program is `whisper-cli` (flags read from its own usage text on 2026-12-15: -m model, -f file, -nt, -np, -l).
// The program and the model file are picked by the person in a file dialog (`dictation:pick`), never through a
// settings save, because one of them is a program the app runs. KRYPT_WHISPER_TEST (development builds) stands in.
export const local = (): boolean => !!settings().dictationLocal;
/** The offline engine. An install that picked a whisper model before Parakeet existed stays on whisper.cpp. */
export const engine = (): 'parakeet' | 'whisper' => settings().dictationEngine ?? (settings().dictationModel ? 'whisper' : 'parakeet');
/** The microphone can be used now: on this computer when that is on and has what it needs, else with an ElevenLabs key. */
export const ready = (): boolean => (local() ? engine() !== 'parakeet' || !!speechmodel.files() : hasKey());
/** For Settings and the microphone's own setup. `runtime`: Parakeet can run on this computer. */
export const state = (): { ready: boolean; key: boolean; local: boolean; engine: 'parakeet' | 'whisper'; runtime: boolean } => ({ ready: ready(), key: hasKey(), local: local(), engine: engine(), runtime: parakeet.runtime() });

function whisper(): { cmd: string; pre: string[]; env: NodeJS.ProcessEnv } {
  const fake = testEnv('KRYPT_WHISPER_TEST');
  if (fake) return { cmd: process.execPath, pre: [fake], env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' } };
  return { cmd: settings().dictationProgram || 'whisper-cli', pre: [], env: process.env };
}
/** For the Plugins tab. Looks only: the program is asked for its help text, never run on sound. */
export async function checkLocal(): Promise<Array<{ label: string; ok: boolean; note: string }>> {
  if (engine() === 'parakeet') {
    const has = !!speechmodel.files();
    return [
      { label: 'Speech runtime', ok: parakeet.runtime(), note: parakeet.runtime() ? 'Inside Kip Agent.' : `This build has none for ${process.platform} ${process.arch}: use whisper.cpp.` },
      { label: 'Parakeet speech model', ok: has, note: has ? 'On this computer.' : 'Press Download the model below.' },
    ];
  }
  const w = whisper();
  const model = settings().dictationModel ?? '';
  const found = await new Promise<boolean>((done) => execFile(w.cmd, [...w.pre, '-h'], { timeout: 10_000, windowsHide: true, env: w.env }, (e, out, err) => done(!(e as NodeJS.ErrnoException | null)?.code || /usage/i.test(String(out) + String(err)))));
  return [
    { label: 'whisper-cli', ok: found, note: found ? (settings().dictationProgram ? path.basename(settings().dictationProgram!) : 'Found on the PATH.') : settings().dictationProgram ? 'The picked program did not start.' : 'Not on the PATH: pick the program below.' },
    { label: 'A speech model', ok: !!model && fs.existsSync(model), note: model ? (fs.existsSync(model) ? path.basename(model) : 'The picked file is gone.') : 'Pick a ggml model file below.' },
  ];
}

/** 16 kHz mono 16-bit samples with the 44 bytes that make them a .wav file. */
export function wav(pcm: Uint8Array): Buffer {
  const h = Buffer.alloc(44);
  h.write('RIFF', 0);
  h.writeUInt32LE(36 + pcm.byteLength, 4);
  h.write('WAVEfmt ', 8);
  h.writeUInt32LE(16, 16);
  h.writeUInt16LE(1, 20);
  h.writeUInt16LE(1, 22);
  h.writeUInt32LE(16000, 24);
  h.writeUInt32LE(32000, 28);
  h.writeUInt16LE(2, 32);
  h.writeUInt16LE(16, 34);
  h.write('data', 36);
  h.writeUInt32LE(pcm.byteLength, 40);
  return Buffer.concat([h, Buffer.from(pcm.buffer, pcm.byteOffset, pcm.byteLength)]);
}

async function transcribeLocal(pcm: Uint8Array): Promise<Transcript> {
  if (engine() === 'parakeet') {
    if (pcm.byteLength < 3200) return { ok: true, text: '' };
    if (pcm.byteLength > 16000 * 2 * 600) return { ok: false, message: 'That recording is longer than ten minutes.' };
    const r = await parakeet.transcribe(pcm);
    return r.ok ? { ok: true, text: r.text.replace(/\s+/g, ' ').trim() } : r;
  }
  const s = settings();
  const model = s.dictationModel ?? '';
  if (!model || !fs.existsSync(model)) return { ok: false, message: 'Offline dictation has no speech model yet. Pick one under Plugins.' };
  if (pcm.byteLength < 3200) return { ok: true, text: '' };
  // Ten minutes at most: 16000 samples a second, two bytes each.
  if (pcm.byteLength > 16000 * 2 * 600) return { ok: false, message: 'That recording is longer than ten minutes.' };
  const file = path.join(os.tmpdir(), `krypt-speech-${randomBytes(8).toString('hex')}.wav`);
  fs.writeFileSync(file, wav(pcm), { mode: 0o600 });
  const w = whisper();
  const lang = /^[a-z]{2}$/.test(s.voiceLanguage ?? '') ? s.voiceLanguage! : 'auto';
  try {
    return await new Promise<Transcript>((done) =>
      execFile(w.cmd, [...w.pre, '-m', model, '-f', file, '-nt', '-np', '-l', lang], { timeout: 180_000, windowsHide: true, maxBuffer: 4 * 1024 * 1024, env: w.env }, (e, out, err) => {
        if (e) return done({ ok: false, message: (e as NodeJS.ErrnoException).code === 'ENOENT' ? 'The whisper-cli program was not found. Pick it under Plugins.' : `whisper-cli failed: ${String(err || e.message).replace(/[\x00-\x1f]/g, ' ').trim().slice(-200)}` });
        // Bracketed notes such as [BLANK_AUDIO] or (music) are not speech.
        done({ ok: true, text: String(out).replace(/\[[A-Z_ ]+\]|\((?:music|silence|applause|laughter)\)/gi, ' ').replace(/\s+/g, ' ').trim() });
      }),
    );
  } finally {
    fs.rmSync(file, { force: true });
  }
}

export async function transcribe(pcm: Uint8Array): Promise<Transcript> {
  if (local()) return transcribeLocal(pcm);
  const key = secrets.get(KEY);
  if (!key) return { ok: false, message: 'Voice is not set up yet. Press the microphone in a thread to get it.' };
  // Scribe wants at least 100 ms: 16000 samples/s * 2 bytes * 0.1 s.
  if (pcm.byteLength < 3200) return { ok: true, text: '' };
  const model = settings().voiceModel || 'scribe_v3';
  const r = await post(key, pcm, model);
  // An account that can't use the newest Scribe yet gets the one before it.
  if (!r.ok && r.status && [400, 403, 422].includes(r.status) && /model/i.test(r.message) && model !== 'scribe_v2') return post(key, pcm, 'scribe_v2');
  return r;
}

async function post(key: string, pcm: Uint8Array, model: string): Promise<Transcript & { status?: number }> {
  const s = settings();
  const form = new FormData();
  form.append('model_id', model);
  form.append('file_format', 'pcm_s16le_16');
  form.append('file', new Blob([pcm], { type: 'application/octet-stream' }), 'speech.pcm');
  form.append('tag_audio_events', 'false');
  if (s.voiceLanguage) form.append('language_code', s.voiceLanguage);
  let res: Response;
  try {
    res = await fetch(`${BASE()}/v1/speech-to-text`, { method: 'POST', headers: { 'xi-api-key': key }, body: form, signal: AbortSignal.timeout(90_000) });
  } catch (e) {
    return { ok: false, message: `Could not reach ElevenLabs: ${(e as Error).message}` };
  }
  const body = (await res.json().catch(() => null)) as { text?: string } | null;
  if (!res.ok) return { ok: false, status: res.status, message: reason(res.status, body) };
  return { ok: true, text: (body?.text ?? '').trim() };
}
