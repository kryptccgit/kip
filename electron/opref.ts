// 1Password references (Settings, Env variables, "Read 1Password references"). An env variable saved as one
// `op://vault/item/field` reference is read with the person's own 1Password command-line program, `op`, found on the
// PATH: the app installs and downloads nothing. Only the reference is on disk; what `op` answers is kept in memory
// (envvars.ts) until the app quits. Read off 1Password's own pages on 2026-12-19: `op read <reference>`, the flag
// `-n, --no-newline`, the secret on stdout, and the reference's shape. Its exit codes and error text are not stated
// there, so any failure is shown as `op` wrote it. KRYPT_OP_TEST (development builds) names a script that stands in.
// No real 1Password has been tried. Notes: .claude/rules/envvars.md.
import { execFile } from 'node:child_process';
import { testEnv } from './testenv';

/** One whole reference and nothing else: vault, item and field at least, on one line. */
export const isRef = (v: string): boolean => v.length <= 500 && /^op:\/\/[^/\p{Cc}]+\/[^/\p{Cc}]+\/[^\p{Cc}]+$/u.test(v) && v === v.trim();

const plain = (s: string): string =>
  s
    .replace(/\x1b\[[0-9;]*[a-zA-Z]/g, '')
    .replace(/[\p{Cc}\p{Zl}\p{Zp}]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();

export type Read = { value: string } | { why: string; stop?: boolean };
const WAIT_MS = 90_000;
const NOT_FOUND = 'The op program was not found. Install the 1Password command-line tool, and in the 1Password app turn on "Integrate with 1Password CLI" (Settings, Developer)';

/** Ask `op` for one reference. `stop` means the next one would fail the same way (no program, nobody approved). */
export function read(ref: string, env: NodeJS.ProcessEnv): Promise<Read> {
  if (!isRef(ref)) return Promise.resolve({ why: 'This is not a 1Password reference' });
  const fake = testEnv('KRYPT_OP_TEST');
  const args = ['read', '--no-newline', ref];
  return new Promise((done) =>
    execFile(fake ? process.execPath : 'op', fake ? [fake, ...args] : args, { windowsHide: true, timeout: WAIT_MS, maxBuffer: 1024 * 1024, env: fake ? { ...env, ELECTRON_RUN_AS_NODE: '1' } : env }, (e, out, err) => {
      if (!e) {
        const value = String(out ?? '').replace(/\r?\n$/, '');
        return done(value ? { value } : { why: 'op answered with nothing' });
      }
      const x = e as NodeJS.ErrnoException & { killed?: boolean };
      if (x.code === 'ENOENT') return done({ why: NOT_FOUND, stop: true });
      if (x.killed) return done({ why: `op did not answer in ${WAIT_MS / 1000} seconds. Approve the request in 1Password, then press Read again`, stop: true });
      done({ why: plain(String(err ?? '')).slice(0, 240) || 'op could not read it' });
    }),
  );
}
