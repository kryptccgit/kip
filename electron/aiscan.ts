// The first-run scan: what this
// computer already has that can answer. It only looks: a program on PATH, a folder an agent keeps in the home folder,
// the app's own copy of a program, a model server answering on this computer. It starts no agent, sends nothing
// anywhere and reads no file's contents: a folder's existence, and for some agents whether their sign-in file exists,
// never what is in it.
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { AiFound } from '../shared/types';
import * as store from './store';
import * as providers from './providers';
import * as runner from './runner';
import * as agentpaths from './agentpaths';
import * as agentprogram from './agentprogram';

/**
 * What marks each agent as used on this computer: its program's name, the folders it keeps, and the file its sign-in
 * leaves (inside the first folder; only whether it exists is checked). A folder alone is a weak sign: an agent started
 * once through npx leaves one, as Copilot did here from the app's own connection test (2026-12-20), with no program
 * installed and nobody signed in. Copilot keeps its sign-in in the system keychain, so it has no file to look for.
 */
const SIGNS: Record<string, { cmds: string[]; dirs: string[]; signIn?: string }> = {
  codex: { cmds: ['codex'], dirs: ['.codex'], signIn: 'auth.json' },
  kryptcode: { cmds: ['krypt'], dirs: [] },
  antigravity: { cmds: ['agy'], dirs: [path.join('.gemini', 'antigravity-cli'), '.antigravity'] },
  gemini: { cmds: ['gemini'], dirs: ['.gemini'], signIn: 'oauth_creds.json' },
  copilot: { cmds: ['copilot'], dirs: ['.copilot'] },
  opencode: { cmds: ['opencode'], dirs: [path.join('.local', 'share', 'opencode'), path.join('.config', 'opencode')] },
  kilo: { cmds: ['kilo'], dirs: [path.join('.local', 'share', 'kilo'), path.join('.config', 'kilo')] },
  qwen: { cmds: ['qwen'], dirs: ['.qwen'], signIn: 'oauth_creds.json' },
  // Grok Build's docs name an auth.json and keep everything else in ~/.grok; that it lives there is inferred.
  grok: { cmds: ['grok'], dirs: ['.grok'], signIn: 'auth.json' },
};

/** Products that come as a desktop app and a command-line tool: their app's name, for the row's two lines. */
const DESKTOP: Record<string, string> = { codex: 'Codex desktop app', antigravity: 'Antigravity app', opencode: 'OpenCode desktop app', kryptcode: 'Krypt Code app' };

/** Where to get a command-line program the app cannot fetch itself. */
const GET_CLI: Record<string, string> = { antigravity: 'Install agy from antigravity.google/docs/cli, then Look again.' };

/** A model server's own program, to tell "installed, not running" from "not here". */
const SERVER_CMDS: Record<string, string[]> = { ollama: ['ollama'], lmstudio: ['lms'], llamacpp: ['llama-server'] };

function onPath(cmd: string): Promise<boolean> {
  return new Promise((resolve) => {
    execFile(process.platform === 'win32' ? 'where' : 'which', [cmd], { windowsHide: true, timeout: 4000 }, (err) => resolve(!err));
  });
}

async function agent(id: string, name: string, command: string | undefined, enabled: boolean, npx: boolean): Promise<AiFound> {
  const s = SIGNS[id] ?? { cmds: [], dirs: [] };
  const home = os.homedir();
  const own = agentprogram.program(id, command) ? 'the copy Kip Agent fetched' : null;
  let cmd: string | null = null;
  for (const c of s.cmds) if (await onPath(c)) cmd = c;
  const dir = s.dirs.find((d) => fs.existsSync(path.join(home, d)));
  // The product's desktop app, when it has one: listed beside the command line, since Kip Agent runs the latter.
  const gui = agentpaths.desktopApp(id);
  const inst = agentpaths.installed(id);
  const exe = inst ? (gui && inst.startsWith(gui.where) ? `the command-line program that comes with the ${gui.name}` : 'its install folder') : null;
  const cli = !!(own || exe || cmd);
  const found = !!(cli || dir || gui);
  const signed = !!(s.signIn && s.dirs[0] && fs.existsSync(path.join(home, s.dirs[0], s.signIn)));
  const trace = found && !cli && !signed && !gui;
  const folder = dir ? `~/${dir.replace(/\\/g, '/')}` : '';
  const via = own ?? exe ?? (cmd ? `"${cmd}" on this computer` : signed ? (gui ? `the ${gui.name}'s sign-in (${folder}), which Kip Agent uses too` : `signed in before (${folder})`) : dir ? `its folder ${folder}` : null);
  // An agent run through npx needs Node; one that is its own program needs that program. Grok Build runs its own
  // `grok` when that is installed (acp.ts launchOf), with no Node at all.
  const runs = command === 'npx' ? npx || (id === 'grok' && !!cmd) : !!(own || exe || cmd);
  // Used here, but its program is not: the app can fetch it from the agent's own release (OpenCode). OpenCode also when
  // it was never here: setup offers it for its free models (the Free models card). Kilo's are the same as Kilo Gateway's.
  const get = (found || id === 'opencode') && !runs ? agentprogram.source(agentprogram.needs(id, command), command) : null;
  // The desktop app alone, with no command line to run: say that the app is not what Kip Agent talks to.
  const appOnly = gui && !cli && command !== 'npx' && !runs;
  return {
    id,
    name,
    kind: 'agent',
    found,
    ready: found && runs,
    ...(get ? { get } : {}),
    on: enabled,
    trace,
    // An agent started through npx is reached by its adapter, not by its own command line.
    ...(gui || id in DESKTOP ? { parts: [command === 'npx' && !cli ? { name: 'Adapter, through npx', found: runs } : { name: 'Command line', found: cli }, { name: DESKTOP[id] ?? gui!.name, found: !!gui }] } : {}),
    note: !found
      ? 'Not found on this computer.'
      : appOnly
        ? `The ${gui.name} is here, but Kip Agent talks to ${name} through its command-line program, which is not.${get ? ` Tick it to download that from ${get}.` : GET_CLI[id] ? ` ${GET_CLI[id]}` : ''}`
      : !runs
        ? command === 'npx'
          ? `Found (${via}). It needs Node.js, which is not on this computer${get ? `: tick it, and Kip Agent downloads its own copy from ${get}` : ''}.`
          : get
            ? `Used here before (${folder}), but its program is not on this computer. Tick it to download it from ${get}.`
            : `Found (${via}), but its program is not on PATH.`
        : trace
          ? `Only its folder ${folder}: it ran here once, which this app's own connection test also leaves. Tick it if you use it.`
          : `Found: ${via}.${command === 'npx' && !(id === 'grok' && cmd) ? ' Its first start downloads its adapter with npx.' : ''}`,
  };
}

export async function scan(): Promise<AiFound[]> {
  const list = store.providers();
  const npx = (await onPath('npx')) || !!agentprogram.ownNode();
  const out: Promise<AiFound>[] = [];
  out.push(
    runner.account().then((a): AiFound => {
      // Kip Agent runs its own copy of Claude Code, signed in the way Claude Code is (~/.claude): Claude Code on the
      // command line shares that sign-in, the Claude desktop app keeps its own.
      const cli = agentpaths.claudeCli();
      const gui = agentpaths.desktopApp('claude');
      const signed = a.via === 'key' ? 'Signed in with an API key.' : `Signed in${a.plan ? `, ${a.plan} plan` : ''}${cli ? ', shared with Claude Code on the command line' : ''}.`;
      const out = gui && !cli
        ? 'Not signed in. The Claude desktop app is here, but its sign-in is its own: Kip Agent runs Claude Code, so sign in once below with the same account. Your plan and its limits are the same.'
        : `Not signed in${cli ? ' (Claude Code on the command line is not signed in either)' : ''}. Only needed for Claude's own models.`;
      return {
        id: 'claude',
        name: 'Claude',
        kind: 'claude',
        found: a.found,
        ready: a.signedIn,
        on: a.signedIn,
        parts: [{ name: 'Claude Code, command line', found: !!cli }, { name: 'Claude desktop app', found: !!gui }],
        note: !a.found ? 'Not found.' : a.signedIn ? signed : out,
      };
    },
      (e: Error): AiFound => ({ id: 'claude', name: 'Claude', kind: 'claude', found: false, ready: false, on: false, note: `Could not check: ${e.message}` }),
    ),
  );
  for (const p of list) {
    if (p.kind === 'acp' && SIGNS[p.id]) out.push(agent(p.id, p.name, p.command, p.enabled, npx));
    // A model server on this computer: asked for its model list, on this computer only.
    if (p.kind === 'endpoint' && p.local) {
      const installed = Promise.all((SERVER_CMDS[p.id] ?? []).map(onPath)).then((r) => r.some(Boolean));
      out.push(
        Promise.all([providers.probe(p, 1500), installed]).then(
          ([r, has]): AiFound => ({
            id: p.id,
            name: p.name,
            kind: 'local',
            found: r.ok,
            ready: r.ok && r.models.length > 0,
            // On only once what it lists is saved: started after the app was, it answers here and is in no menu yet.
            on: p.enabled && r.ok && r.models.length > 0 && r.models.every((m) => (p.models ?? []).includes(m)),
            models: r.models,
            note: !r.ok ? (has ? 'Installed, but not running. Start it, then Look again.' : 'Not running on this computer.') : r.models.length ? `Running, ${r.models.length} model${r.models.length === 1 ? '' : 's'}.` : r.message,
          }),
          (): AiFound => ({ id: p.id, name: p.name, kind: 'local', found: false, ready: false, on: false, note: 'Not running on this computer.' }),
        ),
      );
    }
  }
  const free = list.find((p) => p.id === 'free');
  const freeOn = !!free && free.enabled && (free.models ?? []).some((m) => m !== 'auto');
  const rows = await Promise.all(out);
  rows.push({ id: 'free', name: 'Free models', kind: 'free', found: true, ready: freeOn, on: freeOn, note: 'No account needed. Pick one or both.' });
  return rows;
}

/** Its program is here: the app's own copy, one in its install folder, or one on PATH. */
async function hasProgram(id: string, command: string | undefined): Promise<boolean> {
  if (agentprogram.program(id, command) || agentpaths.installed(id)) return true;
  for (const c of SIGNS[id]?.cmds ?? []) if (await onPath(c)) return true;
  return false;
}

/** The person ticked an agent whose program is missing: fetch it, checked against the release's own checksum (agentprogram.ts). */
async function fetchProgram(id: string, name: string, command: string | undefined): Promise<void> {
  await agentprogram.check(id);
  const st = await agentprogram.get(id);
  if (!agentprogram.program(id, command)) throw new Error(`Could not download ${name}: ${st.error ?? 'no file came back'}`);
}

/** Turn on what the person ticked: agents and model servers are switched on (with the models a server listed). Free models are turned on by the window, through free.check, so the one outside call is the person's press. */
export async function add(ids: string[]): Promise<void> {
  for (const id of ids) {
    const p = store.provider(id);
    if (!p || p.kind === 'claude' || p.id === 'free') continue;
    if (p.kind === 'endpoint' && p.local) {
      const r = await providers.probe(p, 1500).catch(() => null);
      store.saveProvider(r?.ok ? providers.withProbe({ ...p, enabled: true }, r.models) : { ...p, enabled: true });
    } else {
      if (p.command === 'npx') {
        // Grok Build runs its own program when that is here, with no Node at all.
        if (!(await onPath('npx')) && !agentprogram.ownNode() && !(id === 'grok' && (await onPath('grok')))) await fetchProgram('node', 'Node.js', 'npx');
      } else if (agentprogram.source(id, p.command) && !(await hasProgram(id, p.command))) await fetchProgram(id, p.name, p.command);
      store.saveProvider({ ...p, enabled: true });
    }
  }
}
