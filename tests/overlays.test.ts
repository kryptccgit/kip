// Where the overlays can work, how their shortcuts read on a Mac, and the speech model's download (against a small
// server here): a dropped connection, a wrong file, one too large, a refusal and Cancel.
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { fetchFile } from '../electron/fetchfile';
import { centerKeyText } from '../shared/center';
import { overlaysWorkOn } from '../shared/overlays';
import { islandKey, showCombo } from '../src/lib/keys';

test('the overlays need a screen the app can place windows on', () => {
  assert.equal(overlaysWorkOn('win32', { WAYLAND_DISPLAY: 'wayland-0' }), true);
  assert.equal(overlaysWorkOn('darwin', {}), true);
  assert.equal(overlaysWorkOn('linux', { XDG_SESSION_TYPE: 'x11' }), true);
  assert.equal(overlaysWorkOn('linux', {}), true);
  assert.equal(overlaysWorkOn('linux', { XDG_SESSION_TYPE: 'wayland' }), false);
  assert.equal(overlaysWorkOn('linux', { WAYLAND_DISPLAY: 'wayland-0' }), false);
  assert.equal(overlaysWorkOn('linux', { XDG_SESSION_TYPE: 'wayland' }, 'x11'), true);
});

test('shortcuts on a Mac name keys that work', () => {
  assert.equal(islandKey(true), 'Cmd+Option+K');
  assert.equal(islandKey(), 'Ctrl+Alt+K');
  assert.equal(centerKeyText('CommandOrControl+Alt+Space', true), 'Cmd+Option+Space');
  assert.equal(centerKeyText('CommandOrControl+Alt+Space'), 'Ctrl+Alt+Space');
  assert.equal(showCombo('Ctrl+K', true), 'Cmd+K');
  // Cmd+Tab switches apps there.
  assert.equal(showCombo('Ctrl+Tab', true), 'Ctrl+Tab');
  assert.equal(showCombo('Ctrl+Shift+Tab', true), 'Ctrl+Shift+Tab');
  assert.equal(showCombo('Ctrl+Tab'), 'Ctrl+Tab');
});

const body = crypto.randomBytes(3_000_000);
const sha256 = crypto.createHash('sha256').update(body).digest('hex');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'krypt-fetch-'));
const to = path.join(dir, 'model.bin');
const asked: string[] = [];
let base = '';
const server = http.createServer((req, res) => {
  asked.push(`${req.url} ${req.headers.range ?? ''}`.trim());
  const from = Number(/bytes=(\d+)-/.exec(req.headers.range ?? '')?.[1] ?? 0);
  if (req.url === '/gone') return void res.writeHead(404).end();
  if (req.url === '/busy' && asked.length === 1) return void res.writeHead(503).end();
  if (req.url === '/drops' && from < 2_000_000) {
    // A million bytes, then the line goes dead.
    res.writeHead(from ? 206 : 200, { 'content-length': body.length - from, ...(from ? { 'content-range': `bytes ${from}-${body.length - 1}/${body.length}` } : {}) });
    return void res.write(body.subarray(from, from + 1_000_000), () => setTimeout(() => res.destroy(), 30));
  }
  if (req.url === '/no-range' && asked.length === 1) {
    res.writeHead(200, { 'content-length': body.length });
    return void res.write(body.subarray(0, 1_000_000), () => setTimeout(() => res.destroy(), 30));
  }
  if (req.url === '/hangs') {
    res.writeHead(200, { 'content-length': body.length });
    return void res.write(body.subarray(0, 1_000_000));
  }
  if (from && req.url !== '/no-range') res.writeHead(206, { 'content-range': `bytes ${from}-${body.length - 1}/${body.length}` }).end(body.subarray(from));
  else res.writeHead(200).end(body);
});
before(async () => {
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
});
after(() => {
  server.closeAllConnections();
  server.close();
  fs.rmSync(dir, { recursive: true, force: true });
});
const run = (at: string, o: { size?: number; sha256?: string; signal?: AbortSignal; onBytes?: (n: number) => void } = {}): Promise<void> => {
  asked.length = 0;
  return fetchFile((u, i) => fetch(u, i), { url: base + at, sha256: o.sha256 ?? sha256, size: o.size ?? body.length }, to, { signal: o.signal ?? new AbortController().signal, onBytes: o.onBytes, pause: 5 });
};

test('a download arrives whole, also over a line that drops', async () => {
  for (const at of ['/ok', '/busy', '/drops', '/no-range']) {
    await run(at);
    assert.ok(fs.readFileSync(to).equals(body), at);
  }
  await run('/drops');
  assert.ok(asked.length >= 2 && asked.slice(1).every((a) => /bytes=[1-9]/.test(a)), asked.join(', '));
});

test('a wrong file, one too large and a missing one fail without trying again', async () => {
  await assert.rejects(run('/ok', { sha256: '0'.repeat(64) }), /SHA-256 differs/);
  await assert.rejects(run('/ok', { size: 1000 }), /larger/);
  assert.equal(asked.length, 1);
  await assert.rejects(run('/gone'), /answered 404/);
  assert.equal(asked.length, 1);
});

test('a write error ends it', async () => {
  asked.length = 0;
  await assert.rejects(fetchFile((u, i) => fetch(u, i), { url: `${base}/ok`, sha256, size: body.length }, path.join(dir, 'no', 'folder'), { signal: new AbortController().signal, pause: 5 }), /ENOENT/);
  assert.equal(asked.length, 1);
});

test('Cancel ends it at once', async () => {
  const stop = new AbortController();
  await assert.rejects(run('/hangs', { signal: stop.signal, onBytes: () => stop.abort() }));
  assert.equal(asked.length, 1);
});
