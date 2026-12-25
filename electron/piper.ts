// Local voices: replies read aloud by Piper (a free neural text-to-speech program) on this computer, in place of the
// system's voices. Piper and a voice are fetched on a press in Plugins (packs.ts), or the person picks both files in a dialog (`piper:pick`),
// never through settings:save, because one of them is a program the app runs. Nothing is sent anywhere.
//
// The command line is the standalone binary's, read from Piper's own docs (OHF-Voice/piper1-gpl docs/CLI.md, "Binary
// Releases") on 2026-12-15: the text on stdin, `-m <voice.onnx>`, `-f <out.wav>`. No speed or speaker flag is passed
// (those could not be confirmed there); the window sets the speed when it plays the sound.
// KRYPT_PIPER_TEST (development builds) names a script run in Piper's place; KRYPT_PIPER_PICK stands in for the dialog.

import { execFile } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import * as store from './store';
import { testEnv } from './testenv';

const on = (): boolean => !!store.settings().piper;
const isFile = (p?: string): p is string => {
  try {
    return !!p && fs.statSync(p).isFile();
  } catch {
    return false;
  }
};
const program = (): string | undefined => testEnv('KRYPT_PIPER_TEST') ?? store.settings().piperProgram;
const model = (): string | undefined => store.settings().piperModel;

/** On, with a program and a voice (and its .onnx.json) that are there. */
export const ready = (): boolean => on() && isFile(program()) && isFile(model()) && isFile(`${model()}.json`);

let chain: Promise<unknown> = Promise.resolve();

/** One piece of text as a WAV file's bytes. One at a time. */
export function say(text: string): Promise<Uint8Array> {
  const run = async (): Promise<Uint8Array> => {
    if (!ready()) throw new Error('Local voices are not set up: pick Piper and a voice in Plugins, Local voices.');
    const t = String(text ?? '').replace(/[\x00-\x08\x0b-\x1f]/g, ' ').trim().slice(0, 2000);
    if (!t) return new Uint8Array();
    const out = path.join(os.tmpdir(), `krypt-piper-${crypto.randomBytes(6).toString('hex')}.wav`);
    const fake = testEnv('KRYPT_PIPER_TEST');
    const cmd = fake ? process.execPath : program()!;
    const args = [...(fake ? [fake] : []), '-m', model()!, '-f', out];
    try {
      await new Promise<void>((done, fail) => {
        const p = execFile(cmd, args, { windowsHide: true, timeout: 60_000, env: fake ? { ...process.env, ELECTRON_RUN_AS_NODE: '1' } : process.env }, (e, _o, err) =>
          e ? fail(new Error(`Piper failed: ${String(err || e.message).trim().slice(0, 300)}`)) : done(),
        );
        // A program that ends at once breaks this pipe: the callback above says why.
        p.stdin?.on('error', () => undefined);
        p.stdin?.end(`${t}\n`);
      });
      return new Uint8Array(fs.readFileSync(out));
    } finally {
      fs.rmSync(out, { force: true });
    }
  };
  const next = chain.then(run, run);
  chain = next.catch(() => undefined);
  return next;
}

/** For the Plugins page. Looks at files only. */
export function check(): Array<{ label: string; ok: boolean; note?: string }> {
  const prog = program();
  const m = model();
  return [
    { label: 'Piper', ok: isFile(prog), note: testEnv('KRYPT_PIPER_TEST') ? 'A stand-in (development build).' : prog ? (isFile(prog) ? path.basename(prog) : 'The picked program is gone. Pick it again.') : 'Not picked yet.' },
    { label: 'Voice', ok: isFile(m) && isFile(`${m}.json`), note: !m ? 'Not picked yet.' : !isFile(m) ? 'The picked voice is gone. Pick it again.' : !isFile(`${m}.json`) ? `Its ${path.basename(m)}.json is missing: keep both files in one folder.` : path.basename(m, '.onnx') },
  ];
}
