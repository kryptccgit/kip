// A connector's sign-in token refreshed before a message goes out (electron/oauth.ts), against a stand-in server.
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { AddressInfo } from 'node:net';

process.env.KRYPT_TEST_DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'krypt-oauth-'));
const oauth = await import('../electron/oauth');
const secrets = await import('../electron/secrets');

/** Milliseconds each connector's token request takes. Infinity: it never answers until `release`. */
const slow = new Map<string, number>();
const held = new Map<string, () => void>();
const asked: string[] = [];
let serial = 0;
const server = http.createServer((q, r) => {
  let body = '';
  q.on('data', (c) => (body += c));
  q.on('end', () => {
    const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    const json = (o: unknown, code = 200): void => void r.writeHead(code, { 'content-type': 'application/json' }).end(JSON.stringify(o));
    const url = new URL(q.url!, base);
    const as = /as-(\w+)/.exec(url.pathname)?.[1];
    if (url.pathname.startsWith('/.well-known/oauth-protected-resource')) {
      const id = url.pathname.split('/').pop()!;
      return json({ resource: `${base}/${id}`, authorization_servers: [`${base}/as-${id}`] });
    }
    if (url.pathname.startsWith('/.well-known/')) return json({ issuer: `${base}/as-${as}`, authorization_endpoint: `${base}/as-${as}/authorize`, token_endpoint: `${base}/as-${as}/token`, response_types_supported: ['code'], code_challenge_methods_supported: ['S256'], token_endpoint_auth_methods_supported: ['none'] });
    if (as && url.pathname.endsWith('/token')) {
      asked.push(`${as} ${new URLSearchParams(body).get('refresh_token')}`);
      const n = ++serial;
      const say = (): void => json({ access_token: `new-${as}-${n}`, refresh_token: `r${n}`, token_type: 'Bearer', expires_in: 3600 });
      const ms = slow.get(as) ?? 0;
      if (ms === Infinity) held.set(as, say);
      else setTimeout(say, ms);
      return;
    }
    json({}, 404);
  });
});
await new Promise<void>((r) => server.listen(0, '127.0.0.1', () => r()));
const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
after(() => {
  server.closeAllConnections();
  server.close();
  fs.rmSync(process.env.KRYPT_TEST_DATA!, { recursive: true, force: true });
});

/** Connectors signed in with tokens that end in so many seconds. */
function signedIn(ids: string[], endsIn: number): void {
  const list = ids.map((id) => ({ id, name: id, enabled: true, auth: 'oauth', url: `${base}/${id}` }));
  (globalThis as unknown as { __fake: unknown }).__fake = { './store': { connectors: () => list } };
  for (const id of ids) secrets.set(`oauth:${id}`, JSON.stringify({ url: `${base}/${id}`, client: { client_id: 'c' }, redirect: 'http://127.0.0.1:47931/callback', at: Date.now() - 3600_000 + endsIn * 1000, tokens: { access_token: `old-${id}`, refresh_token: `first-${id}`, token_type: 'Bearer', expires_in: 3600 } }));
  asked.length = 0;
}
const bearer = (id: string): string => oauth.header({ id, auth: 'oauth', url: `${base}/${id}` } as never).Authorization;
const timed = async <T>(run: () => Promise<T>): Promise<[T, number]> => {
  const t = Date.now();
  return [await run(), Date.now() - t];
};

test('nothing due: no request', async () => {
  signedIn(['a'], 3000);
  assert.equal(await oauth.refreshDue(), false);
  assert.equal(asked.length, 0);
});

test('several refresh side by side, once each, and everybody who waits hears it', async () => {
  signedIn(['a', 'b', 'c'], 60);
  for (const id of ['a', 'b', 'c']) slow.set(id, 400);
  const [all, ms] = await timed(() => Promise.all([oauth.refreshDue(), oauth.refreshDue()]));
  assert.deepEqual(all, [true, true]);
  assert.ok(ms < 1100, `${ms} ms`);
  assert.deepEqual([...asked].sort(), ['a first-a', 'b first-b', 'c first-c']);
  for (const id of ['a', 'b', 'c']) assert.match(bearer(id), new RegExp(`^Bearer new-${id}-`));
  assert.equal(await oauth.refreshDue(), false);
});

test('a server that never answers holds a message for a moment, not for good, and its late answer still counts', async () => {
  slow.clear();
  slow.set('a', Infinity);
  signedIn(['a', 'b'], 60);
  const [first, ms] = await timed(() => oauth.refreshDue());
  assert.equal(first, false);
  assert.ok(ms > 1500 && ms < 3000, `${ms} ms`);
  // The other one has its token, and the old one of this still works.
  assert.match(bearer('b'), /^Bearer new-b-/);
  assert.equal(bearer('a'), 'Bearer old-a');
  // The next message does not wait again, and does not ask again with the same refresh token.
  const [, again] = await timed(() => oauth.refreshDue());
  assert.ok(again < 200, `${again} ms`);
  assert.equal(asked.filter((x) => x.startsWith('a ')).length, 1);
  held.get('a')!();
  for (let i = 0; i < 100 && bearer('a') === 'Bearer old-a'; i++) await new Promise((r) => setTimeout(r, 20));
  assert.match(bearer('a'), /^Bearer new-a-/);
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(await oauth.refreshDue(), true, 'open sessions carry the old tokens until somebody is told');
  assert.equal(await oauth.refreshDue(), false);
});

test('one that has run out is waited for longer', async () => {
  slow.clear();
  slow.set('a', 2600);
  signedIn(['a'], -10);
  const [changed, ms] = await timed(() => oauth.refreshDue());
  assert.equal(changed, true);
  assert.ok(ms >= 2500, `${ms} ms`);
});
