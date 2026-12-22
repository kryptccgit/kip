// One big file, fetched and checked: its size and SHA-256 are known before the first byte. A connection that drops
// halfway goes on from where it stopped, because the file can be hundreds of megabytes.
import crypto from 'node:crypto';
import fs from 'node:fs';

export interface WantedFile {
  url: string;
  sha256: string;
  size: number;
}
type Get = (url: string, init: { cache: 'no-store'; signal: AbortSignal; headers?: Record<string, string> }) => Promise<Response>;

/** Trying again would not help. */
class Final extends Error {}

const TRIES = 5;
const mb = (n: number): string => `${Math.round(n / 1_000_000).toLocaleString('en-US')} MB`;

/** Writes the file to `to`, or throws. What was written of a failed one is the caller's to remove. */
export async function fetchFile(get: Get, w: WantedFile, to: string, o: { signal: AbortSignal; onBytes?: (got: number) => void; pause?: number }): Promise<void> {
  let hash = crypto.createHash('sha256');
  let got = 0;

  const attempt = async (): Promise<void> => {
    // The connection's own switch: Cancel pulls it, and so does an attempt that stops early for any reason (net.fetch
    // keeps reading after reader.cancel()).
    const conn = new AbortController();
    const cut = (): void => conn.abort();
    o.signal.addEventListener('abort', cut, { once: true });
    if (o.signal.aborted) cut();
    try {
      const res = await get(w.url, { cache: 'no-store', signal: conn.signal, ...(got ? { headers: { Range: `bytes=${got}-` } } : {}) });
      if (!res.ok || !res.body) {
        const text = `the download page answered ${res.status}`;
        throw res.status >= 500 || res.status === 408 || res.status === 429 ? new Error(text) : new Final(text);
      }
      // Asked for the rest and got the whole file: from the start again.
      if (got && !(res.status === 206 && (res.headers.get('content-range') ?? '').startsWith(`bytes ${got}-`))) {
        got = 0;
        hash = crypto.createHash('sha256');
      }
      const out = fs.createWriteStream(to, { flags: got ? 'a' : 'w' });
      // A write that fails (a full disk, a locked file) destroys the stream, which then never drains: read the error off
      // the stream, and let its close or Cancel end the wait.
      out.on('error', () => undefined);
      const broken = (): Error | null => (out.errored ? new Final(out.errored.message) : out.destroyed ? new Final('could not write the file') : null);
      const drained = (): Promise<void> =>
        new Promise<void>((r, j) => {
          const done = (): void => {
            out.off('drain', done);
            out.off('close', done);
            o.signal.removeEventListener('abort', done);
            const why = broken() ?? (o.signal.aborted ? new Final('cancelled') : null);
            if (why) j(why);
            else r();
          };
          out.once('drain', done);
          out.once('close', done);
          o.signal.addEventListener('abort', done);
        });
      const reader = res.body.getReader();
      try {
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          // More than the file this app knows: stop before the disk fills.
          if (got + value.byteLength > w.size) throw new Final('the file is larger than the one this version of Kip Agent knows. Nothing was kept.');
          const why = broken();
          if (why) throw why;
          got += value.byteLength;
          hash.update(value);
          if (!out.write(Buffer.from(value))) await drained();
          o.onBytes?.(got);
        }
      } finally {
        cut();
        await reader.cancel().catch(() => undefined);
        await new Promise<void>((r) => out.end(() => r()));
      }
      if (out.errored) throw new Final(out.errored.message);
      if (got < w.size) throw new Error(`the download stopped early (${mb(got)} of ${mb(w.size)})`);
    } finally {
      o.signal.removeEventListener('abort', cut);
    }
  };

  for (let n = 1; got < w.size; n++) {
    try {
      await attempt();
    } catch (e) {
      if (o.signal.aborted || e instanceof Final || n >= TRIES) throw e;
      await new Promise((r) => setTimeout(r, (o.pause ?? 1500) * n));
      if (o.signal.aborted) throw e;
    }
  }
  if (hash.digest('hex') !== w.sha256) throw new Error('the file is not the one this version of Kip Agent knows (its SHA-256 differs). Nothing was kept. A newer Kip Agent may know the new file.');
}
