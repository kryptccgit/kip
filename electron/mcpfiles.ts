// Connectors the person already set up in their other AI apps, listed so one press brings them here, where every agent
// and model gets them. Read only: no other app's file is changed. The window sees a name, an address and what is
// missing; keys stay in this process and go straight into the app's own encrypted list.
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { Connector, ExternalConnector } from '../shared/types';
import { fill, fromJson, fromToml, looseJson, type Found } from '../shared/mcpconfig';
import * as envvars from './envvars';
import * as store from './store';
import { testEnv } from './testenv';

const home = (): string => testEnv('KRYPT_PAST_HOME') || os.homedir();
const appData = (): string => {
  const h = home();
  if (process.platform === 'win32') return (!testEnv('KRYPT_PAST_HOME') && process.env.APPDATA) || path.join(h, 'AppData', 'Roaming');
  return process.platform === 'darwin' ? path.join(h, 'Library', 'Application Support') : path.join(h, '.config');
};

interface Place {
  app: string;
  file: string;
  scope: ExternalConnector['scope'];
  sse?: boolean;
  /** Claude Code keeps some per project inside its one file. */
  project?: string;
}
function places(project?: string): Place[] {
  const h = home();
  const d = appData();
  const user = (app: string, file: string, sse?: boolean): Place => ({ app, file, scope: 'user', sse });
  const own = (app: string, file: string, sse?: boolean): Place[] => (project ? [{ app, file: path.join(project, file), scope: 'project', sse }] : []);
  return [
    user('Claude Code', path.join(h, '.claude.json')),
    ...(project ? [{ app: 'Claude Code', file: path.join(h, '.claude.json'), scope: 'local' as const, project }] : []),
    ...own('Claude Code', '.mcp.json'),
    user('Claude desktop app', path.join(d, 'Claude', 'claude_desktop_config.json')),
    user('Codex', path.join((!testEnv('KRYPT_PAST_HOME') && process.env.CODEX_HOME) || path.join(h, '.codex'), 'config.toml')),
    ...own('Codex', '.codex/config.toml'),
    user('Cursor', path.join(h, '.cursor', 'mcp.json')),
    ...own('Cursor', '.cursor/mcp.json'),
    user('Gemini CLI', path.join(h, '.gemini', 'settings.json'), true),
    ...own('Gemini CLI', '.gemini/settings.json', true),
    user('Antigravity', path.join(h, '.gemini', 'config', 'mcp_config.json')),
    user('Antigravity', path.join(h, '.gemini', 'antigravity', 'mcp_config.json')),
    user('Qwen Code', path.join(h, '.qwen', 'settings.json'), true),
    ...own('Qwen Code', '.qwen/settings.json', true),
    user('Copilot', path.join(h, '.copilot', 'mcp-config.json')),
    user('OpenCode', path.join(h, '.config', 'opencode', 'opencode.json')),
    user('OpenCode', path.join(h, '.config', 'opencode', 'opencode.jsonc')),
    ...own('OpenCode', 'opencode.json'),
    ...own('OpenCode', 'opencode.jsonc'),
    user('Kilo', path.join(h, '.config', 'kilo', 'kilo.json')),
    user('Kilo', path.join(h, '.config', 'kilo', 'kilo.jsonc')),
    ...own('Kilo', 'kilo.json'),
    ...own('Kilo', 'kilo.jsonc'),
    user('Grok Build', path.join(h, '.grok', 'config.toml')),
    user('VS Code', path.join(d, 'Code', 'User', 'mcp.json')),
    ...own('VS Code', '.vscode/mcp.json'),
    user('Windsurf', path.join(h, '.codeium', 'windsurf', 'mcp_config.json')),
    user('LM Studio', path.join(h, '.lmstudio', 'mcp.json')),
  ];
}

function read(p: Place): Found[] {
  try {
    if (fs.statSync(p.file).size > 20_000_000) return [];
    const text = fs.readFileSync(p.file, 'utf8');
    if (p.file.endsWith('.toml')) return fromToml(text);
    const j = looseJson(text) as Record<string, unknown>;
    if (!p.project) return fromJson(j, p.sse);
    const want = path.resolve(p.project).toLowerCase();
    return Object.entries((j.projects ?? {}) as Record<string, unknown>).flatMap(([k, v]) => (path.resolve(k).toLowerCase() === want ? fromJson(v) : []));
  } catch {
    return [];
  }
}
const idOf = (p: Place, s: Found): string => `${p.app}|${p.scope}|${s.name}`;

function all(project?: string): Array<{ id: string; p: Place; s: Found; missing: string[] }> {
  const env = envvars.over({ ...process.env });
  const seen = new Set<string>();
  return places(project).flatMap((p) =>
    read(p).flatMap((raw) => {
      const id = idOf(p, raw);
      if (seen.has(id)) return [];
      seen.add(id);
      return [{ id, p, ...fill(raw, env) }];
    }),
  );
}

/** The names one app loads by itself, those it has switched off left out. */
export const names = (app: string, project?: string): string[] => places(project).flatMap((p) => (p.app === app ? read(p).flatMap((s) => (s.off ? [] : [s.name])) : []));

export function list(project?: string): ExternalConnector[] {
  const mine = new Set(store.connectors().map((c) => c.name.toLowerCase()));
  // Arguments and addresses can hold a key: only the program and the host are shown.
  const host = (u: string): string => {
    try {
      return new URL(u).host;
    } catch {
      return '';
    }
  };
  return all(project).map(({ id, p, s, missing }) => ({ id, app: p.app, name: s.name, type: s.type, scope: p.scope, detail: s.url ? host(s.url) : path.basename(s.command ?? ''), here: mine.has(s.name.toLowerCase()), ...(s.off ? { off: true } : {}), ...(missing.length ? { missing } : {}) }));
}

/** Copy one here, from the window's button. A project's own server stays with that project. */
export function take(id: string, projectId?: string): Connector {
  const f = all(projectId ? store.project(projectId)?.path : undefined).find((x) => x.id === id);
  if (!f) throw new Error('It is no longer in that app.');
  if (f.missing.length) throw new Error(`It needs ${f.missing.join(', ')}, which has no value here. Add it under Settings, Env variables, or add the connector by hand.`);
  if (store.connectors().some((c) => c.name.toLowerCase() === f.s.name.toLowerCase())) throw new Error(`You already have a connector called ${f.s.name}.`);
  const { name, type, command, args, env, url, headers } = f.s;
  const c: Connector = { id: crypto.randomUUID(), name, enabled: true, type, ...(command ? { command, args: args ?? [], ...(env ? { env } : {}) } : { url, ...(headers ? { headers } : {}) }), ...(f.p.scope !== 'user' && projectId ? { projects: [projectId] } : {}) };
  store.saveConnectors([...store.connectors(), c]);
  return c;
}
