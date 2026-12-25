// The person's yes to what a project's own settings start by themselves (projectruns.ts lists it), kept per project as
// hashes of the parts. Until then an agent opens without them: the built-in engine reads no project settings, Codex
// takes the folder as untrusted, OpenCode and Krypt Code skip the project's config. An agent with no such way is not
// started there. Only the window's own dialog grants it (main.ts), never a settings save, Kip, a bot or a schedule.
import path from 'node:path';
import { KIP, type ProviderConfig, type ThreadMeta } from '../shared/types';
import * as agentlean from './agentlean';
import * as agentpaths from './agentpaths';
import * as projectruns from './projectruns';
import * as store from './store';

/** Which files the thread's agent reads. */
export function readerOf(p: ProviderConfig | undefined): projectruns.Reader | null {
  if (!p || p.kind !== 'acp') return 'engine';
  const k = agentlean.kindOf(p);
  if (k) return k;
  if (agentpaths.isKilo(p)) return 'kilo';
  if (p.id === 'opencode' || p.id === 'copilot' || p.id === 'grok') return p.id;
  // The same program added by hand under another name.
  const line = [p.command ?? '', ...(p.args ?? [])].join(' ');
  return /\bopencode\b/i.test(line) ? 'opencode' : /@github\/copilot\b|\bcopilot\b/i.test(line) ? 'copilot' : /xai-official\/grok|\bgrok\b/i.test(line) ? 'grok' : null;
}

/** What would run in this thread's folder that nobody has allowed. `mcp` false: the engine opens without `.mcp.json`'s servers. */
export function pending(meta: ThreadMeta, mcp = true): projectruns.Part[] {
  const proj = store.project(meta.projectId);
  const reader = readerOf(store.provider(meta.provider ?? 'claude'));
  if (!proj || !reader || meta.projectId === KIP) return [];
  const parts = projectruns.scan(reader, [meta.worktree?.path, proj.path].filter((d): d is string => !!d), mcp);
  return parts.length ? projectruns.fresh(parts, store.settings().trustedRuns?.[proj.id]) : [];
}

export function allow(pid: string, parts: projectruns.Part[]): void {
  const had = store.settings().trustedRuns ?? {};
  store.saveSettings({ trustedRuns: { ...had, [pid]: [...new Set([...(had[pid] ?? []), ...parts.map((p) => p.id)])].slice(-1000) } });
}

/** An agent's own switch for leaving the project's settings out, as variables for its process. Null: it has none the app knows. */
export function safeEnv(p: ProviderConfig, base: Record<string, string>, dirs: string[]): Record<string, string> | null {
  const reader = readerOf(p);
  if (reader === 'opencode') return { OPENCODE_DISABLE_PROJECT_CONFIG: '1', OPENCODE_CONFIG_PROJECT_DISABLE: '1' };
  if (reader === 'kilo') return { KILO_DISABLE_PROJECT_CONFIG: '1' };
  if (reader === 'krypt') return { KRYPT_DISABLE_PROJECT_CONFIG: '1', KRYPT_CONFIG_PROJECT_DISABLE: '1' };
  if (reader !== 'codex') return null;
  let theirs: Record<string, unknown> = {};
  try {
    const t = JSON.parse(base.CODEX_CONFIG || '{}') as unknown;
    if (t && typeof t === 'object' && !Array.isArray(t)) theirs = t as Record<string, unknown>;
  } catch {
    /* unreadable: leaving the project's settings out matters more */
  }
  // The adapter trusts every folder nobody decided on, so each one it may look at is decided here.
  const projects: Record<string, unknown> = { ...((theirs.projects as Record<string, unknown> | undefined) ?? {}) };
  for (const d of new Set(dirs.flatMap((x) => projectruns.above(x))))
    if (path.dirname(d) !== d) for (const k of process.platform === 'win32' ? [d, d.toLowerCase()] : [d]) projects[k] = { trust_level: 'untrusted' };
  return { CODEX_CONFIG: JSON.stringify({ ...theirs, projects }) };
}

/** Agents whose switch leaves the project's instruction files out too, so the app hands those over (agentkit.ts). */
export const skipsRules = (meta: ThreadMeta): boolean => ['opencode', 'kilo', 'krypt'].includes(readerOf(store.provider(meta.provider ?? '')) ?? '');

/** Said in the thread when it opens without them. */
export const leftOut = (n: number): string =>
  `This project's own settings would start ${n === 1 ? 'something' : `${n} things`} by themselves (hooks, tool servers or commands), and you have not allowed that. They are left out here, and so is the rest of the project's agent settings. Its instructions still count.`;
export const cannot = (agent: string): string =>
  `Not started: this project's own settings would start commands, tool servers or plugins by themselves, and ${agent} has no way to leave them out. Look at them and allow them, or pick another AI for this thread.`;
