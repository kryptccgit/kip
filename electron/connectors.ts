import type { McpServerConfig } from '@anthropic-ai/claude-agent-sdk';
import type { McpServer } from '@agentclientprotocol/sdk';
import type { Connector } from '../shared/types';
import * as oauth from './oauth';
import * as store from './store';
import * as browser from './browser';
import * as crew from './crew';
import * as pane from './pane';
import * as desktop from './desktop';
import * as vphone from './vphone';
import * as android from './android';
import * as imagegen from './imagegen';
import * as docker from './docker';
import * as secretask from './secretask';
import * as databases from './databases';
import * as codesearch from './codesearch';
import * as trim from './trim';
import * as findings from './findings';
import * as look from './look';
import * as kryptpay from './kryptpay';
import { HUBS } from './hubs';
import * as hubproxy from './hubproxy';
import { APP_SERVERS } from '../shared/servers';

// Connectors are MCP servers. Claude threads get them through the SDK's
// mcpServers option; ACP agents get them in session/new. Claude Code also
// loads the servers in its own config files (~/.claude.json, .mcp.json):
// those show in Settings, read only.

/** The names of the app's own servers ('krypt' is Kip's). Fixed names, so a connector's name never depends on what is switched on. */
const reserved = (): Set<string> =>
  new Set([...APP_SERVERS, desktop.SERVER, browser.SERVER, crew.SERVER, pane.SERVER, vphone.SERVER, android.SERVER, imagegen.SERVER, docker.SERVER, secretask.SERVER, databases.SERVER, codesearch.SERVER, trim.SERVER, look.SERVER, findings.SERVER, kryptpay.SERVER, ...HUBS.map((h) => h.SERVER)]);

/** Server names become tool prefixes (mcp__name__tool): keep them plain, and off the app's own (the Docker directory entry is 'docker'). */
export const serverName = (c: Connector): string => {
  const name = c.name.trim().toLowerCase().replace(/[^a-z0-9_-]+/g, '-').replace(/^-+|-+$/g, '') || c.id.slice(0, 8);
  return reserved().has(name) ? `${name}-mcp` : name;
};

// A connector that signs in through the browser and hasn't yet stays out: it would only fail.
// One limited to some projects stays out of the others (and out of Kip): its tools cost tokens in every request, and work tools don't belong in a personal project.
const active = (projectId?: string): Connector[] =>
  store.connectors().filter((c) => c.enabled && (c.auth !== 'oauth' || oauth.signedIn(c.id)) && (!c.projects?.length || (!!projectId && c.projects.includes(projectId))));
const headersOf = (c: Connector): Record<string, string> => ({ ...(c.headers ?? {}), ...oauth.header(c) });

/** Search connectors in use: Claude Code's own web search needs Anthropic's servers, so other models use these. */
export const searchActive = (projectId?: string): boolean => active(projectId).some((c) => c.search);
/** The tool servers of the search connectors in use here, by the name Claude Code knows them under (for the web helper's tool list). */
export const searchServers = (projectId?: string): string[] => active(projectId).filter((c) => c.search).map((c) => serverName(c));

/** The person's Chrome, through the extension: when it's connected and allowed. */
const chrome = () => (store.settings().browser ? browser : null);

export function forClaude(projectId?: string): Record<string, McpServerConfig> {
  const out: Record<string, McpServerConfig> = {};
  for (const c of active(projectId)) {
    const name = serverName(c);
    if (c.type === 'stdio' && c.command) out[name] = { type: 'stdio', command: c.command, args: c.args ?? [], env: c.env ?? {} };
    else if (c.type === 'http' && c.url) out[name] = { type: 'http', url: c.url, headers: headersOf(c) };
    else if (c.type === 'sse' && c.url) out[name] = { type: 'sse', url: c.url, headers: headersOf(c) };
  }
  return out;
}

/** For an ACP agent: remote servers only when it says it can take them. Returns what was left out. */
export function forAcp(caps: { http?: boolean; sse?: boolean } | undefined, tid: string): { servers: McpServer[]; skipped: string[] } {
  const servers: McpServer[] = [];
  const skipped: string[] = [];
  const pairs = (r: Record<string, string> | undefined): Array<{ name: string; value: string }> => Object.entries(r ?? {}).map(([name, value]) => ({ name, value }));
  const web = chrome()?.forAcp(tid);
  if (web) {
    if (caps?.http) servers.push(web);
    else skipped.push('Chrome');
  }
  // Its own preview page (pane.ts), when that setting is on.
  const view = pane.forAcp(tid);
  if (view) {
    if (caps?.http) servers.push(view);
    else skipped.push('Preview tools');
  }
  // A virtual iPhone the person runs in vphone-windows (vphone.ts), when that setting is on.
  const phone = vphone.forAcp(tid);
  if (phone) {
    if (caps?.http) servers.push(phone);
    else skipped.push('iPhone tools');
  }
  // An Android emulator (android.ts), when that setting is on.
  const droid = android.forAcp(tid);
  if (droid) {
    if (caps?.http) servers.push(droid);
    else skipped.push('Android tools');
  }
  // The person's screen, mouse and keyboard (desktop.ts), when that setting is on. Every call is refused until the
  // person hands this thread the desktop.
  const desk = desktop.forAcp(tid);
  if (desk) {
    if (caps?.http) servers.push(desk);
    else skipped.push('Desktop control');
  }
  // Pictures from the person's own ComfyUI server (imagegen.ts), when that setting is on.
  const pics = imagegen.forAcp(tid);
  if (pics) {
    if (caps?.http) servers.push(pics);
    else skipped.push('Image generation');
  }
  // The person's Docker containers (docker.ts), when that setting is on.
  const dock = docker.forAcp(tid);
  if (dock) {
    if (caps?.http) servers.push(dock);
    else skipped.push('Docker tools');
  }
  // Asking the person for a secret (secretask.ts), when that setting is on.
  const ask = secretask.forAcp(tid);
  if (ask) {
    if (caps?.http) servers.push(ask);
    else skipped.push('Ask for a secret');
  }
  // Trim's read-back (trim.ts), for what the app's own tools answered this agent in short.
  const tr = trim.forAcp(tid);
  if (tr && caps?.http) servers.push(tr);
  // Batch reads (look.ts): reads only, inside the thread's folder.
  const lk = look.forAcp(tid);
  if (lk) {
    if (caps?.http) servers.push(lk);
    else skipped.push('Batch reads');
  }
  // Shared findings (findings.ts): the project's notes, on their setting.
  const fd = findings.forAcp(tid);
  if (fd) {
    if (caps?.http) servers.push(fd);
    else skipped.push('Shared findings');
  }
  // Codebase search (codesearch.ts): reads only.
  const cs = codesearch.forAcp(tid);
  if (cs) {
    if (caps?.http) servers.push(cs);
    else skipped.push('Codebase search');
  }
  // The person's databases (databases.ts). Such an agent changes data only where the person set a database to follow the mode.
  const dbs = databases.forAcp(tid);
  if (dbs) {
    if (caps?.http) servers.push(dbs);
    else skipped.push('Databases');
  }
  // The person's Krypt Pay shop (kryptpay.ts), when that setting is on. With a live key such an agent only reads.
  const pay = kryptpay.forAcp(tid);
  if (pay) {
    if (caps?.http) servers.push(pay);
    else skipped.push('Krypt Pay');
  }
  // A Krypt app's own server (Marketo, the Editor), through this app, which asks the person where a call needs it (hubproxy.ts).
  for (const { product, server } of hubproxy.forAcp(tid)) {
    if (caps?.http) servers.push(server);
    else skipped.push(product);
  }
  // The thread's team and memory tools (crew.ts).
  const own = crew.forAcp(tid);
  if (own) {
    if (caps?.http) servers.push(own);
    else skipped.push('Team');
  }
  for (const c of active(store.thread(tid)?.projectId)) {
    const name = serverName(c);
    if (c.type === 'stdio' && c.command) servers.push({ name, command: c.command, args: c.args ?? [], env: pairs(c.env) });
    else if (c.type === 'http' && c.url && caps?.http) servers.push({ type: 'http', name, url: c.url, headers: pairs(headersOf(c)) });
    else if (c.type === 'sse' && c.url && caps?.sse) servers.push({ type: 'sse', name, url: c.url, headers: pairs(headersOf(c)) });
    else skipped.push(c.name);
  }
  return { servers, skipped };
}
