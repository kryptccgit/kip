import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { app } from 'electron';
import type { ProviderConfig } from '../shared/types';
import * as agentpaths from './agentpaths';
import * as store from './store';
import * as trim from './trim';

// Agents that run their own harness (ACP) run their own commands, so Trim can't shorten what those print. What each
// documents instead is a limit of its own on how much tool output reaches its model. While Trim is on, the app sets
// that limit for the run it starts, sized from Trim's own settings, and never in the person's own files:
//
// - Codex (codex-acp): `CODEX_CONFIG`, "JSON object merged into the Codex session config" (codex-acp README, version
//   2.16.0). `tool_output_token_limit` and `model_auto_compact_token_limit` (Codex config reference; both known to
//   the bundled codex 0.177.4). A key the person set in that variable or in their config.toml is left to them.
// - Gemini CLI: `GEMINI_CLI_SYSTEM_DEFAULTS_PATH` names the system defaults file, the lowest settings layer, so the
//   person's own and their project's settings still win. `tools.truncateToolOutputThreshold`: "Maximum characters
//   to show when truncating large tool outputs" (geminicli.com/docs/reference/configuration).
// - Qwen Code: `QWEN_CODE_SYSTEM_DEFAULTS_PATH`, the same layer. `tools.truncateToolOutputThreshold` and
//   `tools.truncateToolOutputLines` (QwenLM/qwen-code docs/users/configuration/settings.md).
//
// - Krypt Code (a fork of OpenCode, krypt-cli 1.2.0): `KRYPT_CONFIG_CONTENT`, an inline config document its `acp`
//   process loads itself (seen: a mode defined there showed in a new ACP session), with `tool_output` ("Tool output
//   truncation thresholds": `max_lines`, `max_bytes`, applied to shell output). Read from the program itself, because
//   it has no published reference; a `tool_output` in the person's global or project krypt.json(c) is left to them.
//
// Read on 2026-12-15. OpenCode, Copilot, Antigravity and Grok document no such limit a host can set for one run.
// A defaults file that is already there (the variable, or the system's own) is kept: its keys win over these.

type Kind = 'codex' | 'gemini' | 'qwen' | 'krypt';

export function kindOf(p: ProviderConfig): Kind | null {
  if (p.kind !== 'acp') return null;
  const line = [p.command ?? '', ...(p.args ?? [])].join(' ');
  if (p.id === 'codex' || /codex-acp/.test(line)) return 'codex';
  if (p.id === 'gemini' || /@google\/gemini-cli\b/.test(line)) return 'gemini';
  if (p.id === 'qwen' || /@qwen-code\/qwen-code\b/.test(line)) return 'qwen';
  if (p.id === 'kryptcode' || /\bkrypt(-cli)?(\.exe)?"? acp\b/.test(line)) return 'krypt';
  return null;
}

/** Whether the app sets this agent's own output limit (Trim on, and an agent that documents one). */
export const covers = (p: ProviderConfig): boolean => trim.mounted() && kindOf(p) !== null;

const SYSTEM_DEFAULTS: Record<'gemini' | 'qwen', { env: string; file: () => string }> = {
  gemini: {
    env: 'GEMINI_CLI_SYSTEM_DEFAULTS_PATH',
    file: () =>
      process.platform === 'win32' ? 'C:\\ProgramData\\gemini-cli\\system-defaults.json' : process.platform === 'darwin' ? '/Library/Application Support/GeminiCli/system-defaults.json' : '/etc/gemini-cli/system-defaults.json',
  },
  qwen: {
    env: 'QWEN_CODE_SYSTEM_DEFAULTS_PATH',
    file: () =>
      process.platform === 'win32' ? 'C:\\ProgramData\\qwen-code\\system-defaults.json' : process.platform === 'darwin' ? '/Library/Application Support/QwenCode/system-defaults.json' : '/etc/qwen-code/system-defaults.json',
  },
};

type Json = Record<string, unknown>;
const isObj = (v: unknown): v is Json => !!v && typeof v === 'object' && !Array.isArray(v);
/** Ours under theirs: every key already there stays as it is. */
function under(ours: Json, theirs: Json): Json {
  const out: Json = { ...ours };
  for (const [k, v] of Object.entries(theirs)) out[k] = isObj(v) && isObj(out[k]) ? under(out[k] as Json, v) : v;
  return out;
}
function readJson(file: string): Json | null {
  try {
    const v = JSON.parse(fs.readFileSync(file, 'utf8')) as unknown;
    return isObj(v) ? v : null;
  } catch {
    return null;
  }
}

/** A key set in the person's own Codex config.toml (CODEX_HOME, else ~/.codex). Only looked for, never changed. */
function inCodexToml(base: Record<string, string>, key: string): boolean {
  const dir = base.CODEX_HOME || path.join(os.homedir(), '.codex');
  try {
    return new RegExp(`^\\s*${key}\\s*=`, 'm').test(fs.readFileSync(path.join(dir, 'config.toml'), 'utf8'));
  } catch {
    return false;
  }
}

/** A `tool_output` in Krypt Code's own config: global (KRYPT_CONFIG_DIR, else ~/.config/krypt) or the project's. */
function kryptSetsOutput(base: Record<string, string>, cwd: string): boolean {
  const dirs = [base.KRYPT_CONFIG_DIR || path.join(os.homedir(), '.config', 'krypt'), cwd, path.join(cwd, '.krypt')];
  for (const d of dirs)
    for (const f of ['krypt.json', 'krypt.jsonc']) {
      try {
        if (/"tool_output"\s*:/.test(fs.readFileSync(path.join(d, f), 'utf8'))) return true;
      } catch {
        /* not there */
      }
    }
  return false;
}

/**
 * For Kip on an agent whose own default runs commands and edits without asking (OpenCode, and Krypt Code, a fork of it):
 * their inline config document, with `permission` set to ask. Ours wins here. Codex and Gemini have a mode that asks.
 */
export function asks(p: ProviderConfig, base: Record<string, string>): Record<string, string> {
  const key = kindOf(p) === 'krypt' ? 'KRYPT_CONFIG_CONTENT' : p.id === 'opencode' ? 'OPENCODE_CONFIG_CONTENT' : agentpaths.isKilo(p) ? 'KILO_CONFIG_CONTENT' : null;
  if (!key) return {};
  let theirs: Json = {};
  try {
    const t = JSON.parse(base[key] || '{}') as unknown;
    if (isObj(t)) theirs = t;
  } catch {
    /* unreadable: the asking matters more */
  }
  return { [key]: JSON.stringify({ ...theirs, permission: { ...(isObj(theirs.permission) ? theirs.permission : {}), edit: 'ask', bash: 'ask' } }) };
}

/** The environment to add for this agent's run, on top of `base` (what it would get anyway). Empty when nothing applies. */
export function env(p: ProviderConfig, base: Record<string, string>, cwd = process.cwd()): Record<string, string> {
  const kind = kindOf(p);
  if (!kind || !trim.mounted()) return {};
  const { over } = trim.limits();
  if (kind === 'codex') {
    let theirs: Json = {};
    if (base.CODEX_CONFIG) {
      const t = (() => {
        try {
          return JSON.parse(base.CODEX_CONFIG) as unknown;
        } catch {
          return null;
        }
      })();
      // A variable we can't read is theirs to keep as it is.
      if (!isObj(t)) return {};
      theirs = t;
    }
    const compactAt = store.settings().compactAt;
    const ours: Json = {};
    if (!inCodexToml(base, 'tool_output_token_limit')) ours.tool_output_token_limit = Math.max(500, Math.round(over / 4));
    if (compactAt > 0 && !inCodexToml(base, 'model_auto_compact_token_limit')) ours.model_auto_compact_token_limit = compactAt;
    if (!Object.keys(ours).length) return {};
    return { CODEX_CONFIG: JSON.stringify(under(ours, theirs)) };
  }
  if (kind === 'krypt') {
    if (kryptSetsOutput(base, cwd)) return {};
    let theirs: Json = {};
    if (base.KRYPT_CONFIG_CONTENT) {
      try {
        const t = JSON.parse(base.KRYPT_CONFIG_CONTENT) as unknown;
        if (!isObj(t)) return {};
        theirs = t;
      } catch {
        // Theirs may be JSONC or something else we can't merge into: leave it as it is.
        return {};
      }
    }
    return { KRYPT_CONFIG_CONTENT: JSON.stringify(under({ tool_output: { max_bytes: over, max_lines: Math.max(40, Math.round(over / 30)) } }, theirs)) };
  }
  const sys = SYSTEM_DEFAULTS[kind];
  const tools: Json = { truncateToolOutputThreshold: over };
  if (kind === 'qwen') tools.truncateToolOutputLines = Math.max(40, Math.round(over / 30));
  const existing = (base[sys.env] && readJson(base[sys.env])) || readJson(sys.file()) || {};
  const file = path.join(app.getPath('userData'), 'agentlean', `${kind}-system-defaults.json`);
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify(under({ tools }, existing), null, 2));
  } catch {
    return {};
  }
  return { [sys.env]: file };
}
