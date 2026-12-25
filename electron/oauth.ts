import { openExternal } from './open';
import crypto from 'node:crypto';
import http from 'node:http';
import { shell } from 'electron';
import type { OAuthClientProvider, OAuthDiscoveryState } from '@modelcontextprotocol/sdk/client/auth.js';
import type { OAuthClientInformationMixed, OAuthTokens } from '@modelcontextprotocol/sdk/shared/auth.js';
import type { Connector } from '../shared/types';
import * as secrets from './secrets';
import * as store from './store';
import { testEnv } from './testenv';

// "Sign in" for remote MCP servers (Linear, Notion, Sentry...): OAuth 2.1 with
// PKCE and dynamic client registration, through the MCP SDK's own client
// helpers. The browser comes back to a loopback address on this machine.
// Tokens stay in the encrypted store and reach the agents only as an
// Authorization header; the window learns only whether a connector is signed in.

/** Fixed, so a registered client's redirect address stays valid between sign-ins. */
const PORTS = [47931, 47932, 47933];
const SIGN_IN_TIMEOUT_MS = 5 * 60_000;
/** Refresh a token this long before it runs out. */
const REFRESH_EARLY_MS = 5 * 60_000;

interface Saved {
  client?: OAuthClientInformationMixed;
  /** The redirect address the client was registered with. */
  redirect?: string;
  tokens?: OAuthTokens;
  /** When the tokens arrived, to work out when they run out. */
  at?: number;
  verifier?: string;
  discovery?: OAuthDiscoveryState;
  /** The server address the sign-in was for: its tokens never go to another one. */
  url?: string;
}

/** Loaded on first use: it brings all the message shapes of the MCP SDK with it, and most starts sign in to nothing. */
const auth = async (...a: Parameters<Auth>): ReturnType<Auth> => (await import('@modelcontextprotocol/sdk/client/auth.js')).auth(...a);
type Auth = typeof import('@modelcontextprotocol/sdk/client/auth.js').auth;

const key = (cid: string): string => `oauth:${cid}`;
function read(cid: string): Saved {
  try {
    return JSON.parse(secrets.get(key(cid)) ?? '{}') as Saved;
  } catch {
    return {};
  }
}
const write = (cid: string, s: Saved): void => secrets.set(key(cid), JSON.stringify(s));

/** The connector's address changed since it signed in: its tokens belong to the old server. */
const moved = (s: Saved, c: Connector): boolean => !!s.url && s.url !== c.url;

export function signedIn(cid: string): boolean {
  const s = read(cid);
  const c = store.connectors().find((x) => x.id === cid);
  return !!s.tokens?.access_token && !(c && moved(s, c));
}
export function forget(cid: string): void {
  secrets.set(key(cid), null);
}

/** Bearer header for a signed-in connector, or nothing. */
export function header(c: Connector): Record<string, string> {
  if (c.auth !== 'oauth') return {};
  const s = read(c.id);
  if (moved(s, c)) return {};
  const t = s.tokens;
  return t?.access_token ? { Authorization: `Bearer ${t.access_token}` } : {};
}

class Provider implements OAuthClientProvider {
  private stateValue = crypto.randomBytes(16).toString('hex');
  private cid: string;
  /** The person's own OAuth app, for services without dynamic registration. */
  private own?: OAuthClientInformationMixed;
  /** The refresh token stored when this sign-in or refresh began. */
  private had?: string;
  constructor(
    c: Connector,
    private redirect: string,
    /** False while refreshing in the background: never open a browser then. */
    private interactive: boolean,
  ) {
    this.cid = c.id;
    if (c.oauthClient?.id) this.own = { client_id: c.oauthClient.id, ...(c.oauthClient.secret ? { client_secret: c.oauthClient.secret } : {}) };
    const s = read(c.id);
    this.had = s.tokens?.refresh_token;
    // A client registered for another redirect address can't use this one: register again.
    if (s.client && s.redirect !== redirect) write(c.id, { ...s, client: undefined, redirect: undefined });
  }
  get redirectUrl(): string {
    return this.redirect;
  }
  get clientMetadata() {
    return {
      client_name: 'Kip Agent',
      client_uri: 'https://krypt.cc',
      redirect_uris: [this.redirect],
      grant_types: ['authorization_code', 'refresh_token'],
      response_types: ['code'],
      token_endpoint_auth_method: this.own && 'client_secret' in this.own ? 'client_secret_post' : 'none',
    };
  }
  state(): string {
    return this.stateValue;
  }
  clientInformation(): OAuthClientInformationMixed | undefined {
    return this.own ?? read(this.cid).client;
  }
  saveClientInformation(info: OAuthClientInformationMixed): void {
    write(this.cid, { ...read(this.cid), client: info, redirect: this.redirect });
  }
  tokens(): OAuthTokens | undefined {
    return read(this.cid).tokens;
  }
  saveTokens(tokens: OAuthTokens): void {
    const s = read(this.cid);
    // A refresh may leave the refresh token out: keep the one we had.
    write(this.cid, { ...s, tokens: { ...tokens, refresh_token: tokens.refresh_token ?? s.tokens?.refresh_token }, at: Date.now() });
  }
  redirectToAuthorization(url: URL): void {
    if (!this.interactive) throw new Error('needs sign-in');
    // The address comes from the connector's server: a sign-in page is https, or http on this computer.
    if (url.protocol !== 'https:' && !(url.protocol === 'http:' && ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname))) throw new Error('The sign-in address is not a web address.');
    // Tests: follow the sign-in page's redirects without a browser (a mock server that approves at once).
    if (testEnv('KRYPT_OAUTH_TEST')) void fetch(url).catch(() => undefined);
    else void openExternal(url.toString());
  }
  saveCodeVerifier(v: string): void {
    write(this.cid, { ...read(this.cid), verifier: v });
  }
  codeVerifier(): string {
    const v = read(this.cid).verifier;
    if (!v) throw new Error('No sign-in in progress.');
    return v;
  }
  saveDiscoveryState(d: OAuthDiscoveryState): void {
    write(this.cid, { ...read(this.cid), discovery: d });
  }
  discoveryState(): OAuthDiscoveryState | undefined {
    return read(this.cid).discovery;
  }
  invalidateCredentials(scope: 'all' | 'client' | 'tokens' | 'verifier' | 'discovery'): void {
    const s = read(this.cid);
    if (scope === 'all') return forget(this.cid);
    if (scope === 'client') write(this.cid, { ...s, client: undefined, redirect: undefined });
    // A refused refresh token is wiped only if it is still the stored one: another refresh or a sign-in may have just saved new tokens.
    if (scope === 'tokens' && s.tokens?.refresh_token === this.had) write(this.cid, { ...s, tokens: undefined, at: undefined });
    if (scope === 'verifier') write(this.cid, { ...s, verifier: undefined });
    if (scope === 'discovery') write(this.cid, { ...s, discovery: undefined });
  }
}

const esc = (s: string): string => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] ?? c);

/** The page the browser lands on. Both values are plain text: the connector's name and the server's error come from outside. */
const PAGE = (title: string, body: string): string => `<!doctype html><meta charset="utf-8"><title>${esc(title)}</title>
<body style="margin:0;height:100vh;display:grid;place-items:center;background:#050409;color:#f4f2ff;font:15px system-ui,sans-serif">
<div style="text-align:center;max-width:420px"><div style="font-weight:700;font-size:20px;margin-bottom:8px">${esc(title)}</div><div style="color:#a59fc0">${esc(body)}</div></div>`;

/** Listen on the first free loopback port for one OAuth redirect. */
async function listen(ports: number[]): Promise<{ server: http.Server; port: number }> {
  for (const port of ports) {
    const server = http.createServer();
    const ok = await new Promise<boolean>((resolve) => {
      server.once('error', () => resolve(false));
      server.listen(port, '127.0.0.1', () => resolve(true));
    });
    if (ok) return { server, port };
  }
  throw new Error(`Port${ports.length > 1 ? 's' : ''} ${ports.join(', ')} on this computer ${ports.length > 1 ? 'are all' : 'is'} busy, so the sign-in can't come back. Close what's using them and try again.`);
}

const closeServer = (s: http.Server): Promise<void> =>
  new Promise((resolve) => {
    s.close(() => resolve());
    s.closeAllConnections?.();
  });

/** The open sign-in. cancel() ends it and resolves once its port is free. */
let inFlight: { cid: string; cancel(): Promise<void> } | null = null;

/** Open the browser to sign in to a connector; resolves once tokens are saved. */
export async function signIn(c: Connector): Promise<{ ok: boolean; message: string }> {
  if (!c.url) return { ok: false, message: 'This connector has no address.' };
  // One sign-in at a time: end the open one and wait for its port to come free.
  while (inFlight) await inFlight.cancel();
  // Signed in to another address before: that server's tokens, client and discovery don't fit this one.
  if (moved(read(c.id), c)) forget(c.id);
  let server: http.Server;
  let port: number;
  try {
    ({ server, port } = await listen(c.oauthClient?.id ? [PORTS[0]] : PORTS));
  } catch (e) {
    return { ok: false, message: (e as Error).message };
  }
  const redirect = `http://127.0.0.1:${port}/callback`;
  const provider = new Provider(c, redirect, true);
  let cancel: () => void = () => undefined;
  const code = new Promise<string>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('The sign-in timed out. Try again.')), SIGN_IN_TIMEOUT_MS);
    cancel = () => {
      clearTimeout(timer);
      reject(new Error('Sign-in cancelled.'));
    };
    server.on('request', (req, res) => {
      let u: URL;
      try {
        u = new URL(req.url ?? '/', redirect);
      } catch {
        res.writeHead(400).end();
        return;
      }
      if (u.pathname !== '/callback') {
        res.writeHead(404).end();
        return;
      }
      const page = (status: number, title: string, body: string): void => {
        res.writeHead(status, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' });
        res.end(PAGE(title, body));
      };
      // Anything without this sign-in's state is not its answer (an old tab, another page): turn it away and keep waiting.
      if (u.searchParams.get('state') !== provider.state()) return page(400, 'Sign-in failed', 'This sign-in link did not match. Start again from Kip Agent.');
      const err = u.searchParams.get('error');
      const got = u.searchParams.get('code');
      if (err || !got) {
        const said = `${c.name} said: ${u.searchParams.get('error_description') || err || 'no code came back.'}`;
        page(400, 'Sign-in failed', said);
        clearTimeout(timer);
        reject(new Error(said));
        return;
      }
      page(200, `Signed in to ${c.name}`, 'You can close this tab and go back to Kip Agent.');
      clearTimeout(timer);
      resolve(got);
    });
  });
  code.catch(() => undefined);
  let closing: Promise<void> | null = null;
  const shut = (): Promise<void> => (closing ??= closeServer(server));
  const me = {
    cid: c.id,
    cancel: (): Promise<void> => {
      cancel();
      if (inFlight === me) inFlight = null;
      return shut();
    },
  };
  inFlight = me;
  try {
    const first = await auth(provider, { serverUrl: c.url });
    if (first === 'AUTHORIZED') {
      write(c.id, { ...read(c.id), url: c.url });
      return { ok: true, message: `Signed in to ${c.name}.` };
    }
    const got = await code;
    const r = await auth(provider, { serverUrl: c.url, authorizationCode: got });
    if (r !== 'AUTHORIZED') return { ok: false, message: `${c.name} did not finish the sign-in. Try again.` };
    write(c.id, { ...read(c.id), verifier: undefined, url: c.url });
    return { ok: true, message: `Signed in to ${c.name}.` };
  } catch (e) {
    return { ok: false, message: explain(c, e as Error) };
  } finally {
    if (inFlight === me) inFlight = null;
    await shut();
  }
}

function explain(c: Connector, e: Error): string {
  const m = e.message || String(e);
  if (/dynamic client registration|registration_endpoint|does not support/i.test(m))
    return `${c.name} doesn't let new apps sign in by themselves. It needs your own OAuth app (client ID) or a token from its settings.`;
  if (/fetch failed|ENOTFOUND|ECONNREFUSED|ETIMEDOUT/i.test(m)) return `Could not reach ${c.name}: ${m}`;
  return m;
}

export function cancelSignIn(): void {
  void inFlight?.cancel();
}

const expiresAt = (s: Saved): number | null => (s.tokens?.expires_in && s.at ? s.at + s.tokens.expires_in * 1000 : null);

/**
 * How long a message waits for a refresh: a token that still works is worth little waiting, one that ran out more, since
 * without it the connector is missing from the turn. The refresh itself goes on either way.
 */
const WAIT_MS = 2000;
const WAIT_EXPIRED_MS = 8000;
/** A sign-in server that takes a request and never answers. Long: an answer given up on may hold a refresh token that only comes once. */
const ANSWER_MS = 60_000;

/** The refresh under way: callers that come in meanwhile share it, so one refresh token is never sent twice. */
let refreshing: { done: Promise<boolean>; until: number } | null = null;
/** A refresh that nobody waited for to the end changed a token: the next caller is told. */
let owed = false;

/**
 * Refresh signed-in connectors whose tokens are about to run out. Never opens
 * a browser. Returns true when a token changed (sessions should reopen).
 */
export async function refreshDue(): Promise<boolean> {
  if (!refreshing) {
    const due = dueNow();
    if (due.length) {
      const run = { done: refreshAll(due.map((d) => d.c)), until: Date.now() + (due.some((d) => d.end <= Date.now()) ? WAIT_EXPIRED_MS : WAIT_MS) };
      refreshing = run;
      void run.done.finally(() => {
        if (refreshing === run) refreshing = null;
      });
    }
  }
  const late = owed;
  owed = false;
  if (!refreshing) return late;
  const { done, until } = refreshing;
  let timer: ReturnType<typeof setTimeout> | undefined;
  // One wait for each refresh, however many messages go out meanwhile.
  const waited = new Promise<null>((r) => (timer = setTimeout(() => r(null), Math.max(0, until - Date.now()))));
  const changed = await Promise.race([done, waited]);
  clearTimeout(timer);
  if (changed === null) void done.then((c) => (owed ||= c));
  return changed || late;
}

/** Signed-in connectors whose token has run out or soon will, and when. */
function dueNow(): Array<{ c: Connector; end: number }> {
  const out: Array<{ c: Connector; end: number }> = [];
  for (const c of store.connectors()) {
    if (!c.enabled || c.auth !== 'oauth' || !c.url) continue;
    const s = read(c.id);
    if (moved(s, c)) continue;
    const end = expiresAt(s);
    // Early, but never more than a third of a short-lived token's life.
    const early = Math.min(REFRESH_EARLY_MS, ((s.tokens?.expires_in ?? 0) * 1000) / 3);
    if (!s.tokens?.refresh_token || end === null || end - Date.now() > early) continue;
    out.push({ c, end });
  }
  return out;
}

/** Side by side: each has a sign-in server and an entry in the encrypted store of its own. */
async function refreshAll(list: Connector[]): Promise<boolean> {
  const all = await Promise.all(
    list.map(async (c) => {
      const s = read(c.id);
      const before = s.tokens?.access_token;
      try {
        // The redirect is not used for a refresh; any registered one will do.
        await auth(new Provider(c, s.redirect ?? `http://127.0.0.1:${PORTS[0]}/callback`, false), { serverUrl: c.url!, fetchFn: (url, init) => fetch(url, { ...init, signal: AbortSignal.timeout(ANSWER_MS) }) });
        return read(c.id).tokens?.access_token !== before;
      } catch {
        // Refresh refused: the person signs in again from Settings.
        return false;
      }
    }),
  );
  return all.includes(true);
}

/** Connectors that want a sign-in and have none (or whose sign-in ran out with nothing to refresh it). */
export function needsSignIn(): Connector[] {
  return store.connectors().filter((c) => {
    if (!c.enabled || c.auth !== 'oauth') return false;
    const s = read(c.id);
    if (!s.tokens?.access_token || moved(s, c)) return true;
    const end = expiresAt(s);
    return end !== null && end < Date.now() && !s.tokens.refresh_token;
  });
}
