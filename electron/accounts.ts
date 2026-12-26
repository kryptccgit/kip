// A second, third… ChatGPT account for Codex: a provider of its own that runs the same program with CODEX_HOME at a
// folder the app made. Codex keeps its sign-in (auth.json), its conversations and its config.toml there, so the accounts
// never see each other. The person's own ~/.codex is never written. Added, renamed and removed from the window only
// (main.ts, accounts:*), and switched by hand only: shared/accounts.ts holds that rule.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { app } from 'electron';
import { tidyLabel } from '../shared/accounts';
import type { ProviderConfig } from '../shared/types';
import * as secrets from './secrets';
import * as store from './store';

/** The services that can have more than one account here. Claude is not one of them. */
const SERVICES = ['codex'];
const ID = /^codex-[0-9a-f]{8}$/;

const base = (): string => path.join(app.getPath('userData'), 'accounts');

/**
 * An account's own folder. Worked out from its id each time and never read from settings, so no saved path can point it
 * anywhere else. Null: not an account.
 */
export function homeOf(p: Pick<ProviderConfig, 'id' | 'accountOf'>): string | null {
  return p.accountOf && SERVICES.includes(p.accountOf) && ID.test(p.id) ? path.join(base(), p.id) : null;
}

/**
 * Whether work can move to this one by itself: an added account nobody signed in to only shows a sign-in card. The main one
 * may keep its sign-in in the system's keyring, so it is taken as signed in. A sign-in that expired is not seen here.
 */
export function signedIn(p: ProviderConfig): boolean {
  const home = homeOf(p);
  return !home || secrets.has(`key:${p.id}`) || fs.existsSync(path.join(home, 'auth.json'));
}

/** Variables that would put an account's Codex on another one's sign-in, state or key. */
const THEIRS = ['CODEX_HOME', 'CODEX_SQLITE_HOME'];

/** Puts an account's folder over whatever its program would get otherwise, the person's own variables included. */
export function pin(p: ProviderConfig, env: Record<string, string>, ownKey = false): Record<string, string> {
  const home = homeOf(p);
  if (!home) return env;
  // Codex takes CODEX_API_KEY before the key saved for this account.
  const drop = ownKey ? [...THEIRS, 'CODEX_API_KEY'] : THEIRS;
  // Windows reads a name in any case: a second spelling would leave it to chance which one the program gets.
  const same = (k: string): string => (process.platform === 'win32' ? k.toUpperCase() : k);
  for (const k of Object.keys(env)) if (drop.includes(same(k))) delete env[k];
  env.CODEX_HOME = home;
  return env;
}

// Codex may keep its sign-in in the system's keyring, which is not documented as separate per folder: in the folder it
// is. The key and its values: learn.chatgpt.com/docs/auth, read 2026-12-26.
const CONFIG = '# Made by Kip Agent: this account signs in on its own, in this folder.\ncli_auth_credentials_store = "file"\n';

const taken = (name: string, but?: string): boolean => store.providers().some((p) => p.id !== but && p.name.toLowerCase() === name.toLowerCase());
const nameOf = (service: ProviderConfig, raw: unknown, but?: string): { name: string } | { error: string } => {
  const label = tidyLabel(raw);
  if (!label) return { error: 'Give the account a name first.' };
  const name = `${service.name} (${label})`;
  return taken(name, but) ? { error: `There is already an account called ${name}.` } : { name };
};

export function add(service: unknown, label: unknown): { id: string } | { error: string } {
  const p = SERVICES.includes(String(service)) ? store.provider(String(service)) : undefined;
  if (!p) return { error: 'This one takes a single account.' };
  const n = nameOf(p, label);
  if ('error' in n) return n;
  const id = `${p.id}-${crypto.randomBytes(4).toString('hex')}`;
  const made: ProviderConfig = {
    id,
    kind: 'acp',
    name: n.name,
    enabled: true,
    accountOf: p.id,
    blurb: `Another ${p.name} account, with its own sign-in.`,
    docs: p.docs,
    command: p.command,
    args: p.args,
    keyEnv: p.keyEnv,
  };
  const home = homeOf(made)!;
  // For Kip 1.0.0 only, should the person go back to it: it knows no accounts, and ran this one on their main sign-in.
  // Here pin() always puts the folder worked out from the id over it.
  made.env = { CODEX_HOME: home };
  try {
    fs.mkdirSync(home, { recursive: true, mode: 0o700 });
    fs.writeFileSync(path.join(home, 'config.toml'), CONFIG, { mode: 0o600 });
  } catch (e) {
    return { error: `Could not make its folder: ${(e as Error).message}` };
  }
  store.saveProvider(made);
  return { id };
}

export function rename(id: unknown, label: unknown): string | null {
  const p = store.provider(String(id));
  const service = p?.accountOf ? store.provider(p.accountOf) : undefined;
  if (!p || !service) return 'That is not an added account.';
  const n = nameOf(service, label, p.id);
  if ('error' in n) return n.error;
  store.saveProvider({ ...p, name: n.name });
  return null;
}

/** The folder to delete with an account, or why not: only a real folder the app made, straight inside its own data. */
export function removable(p: Pick<ProviderConfig, 'id' | 'accountOf'>): { dir: string } | { gone: true } | { error: string } {
  const dir = homeOf(p);
  if (!dir) return { error: 'That is not an added account.' };
  try {
    const st = fs.lstatSync(dir);
    // A link there leads somewhere the app did not make.
    if (st.isSymbolicLink() || !st.isDirectory()) return { error: `${dir} is not the folder Kip made, so it was left alone.` };
    if (fs.realpathSync(dir) !== path.join(fs.realpathSync(app.getPath('userData')), 'accounts', p.id)) return { error: `${dir} leads outside Kip's data, so it was left alone.` };
    return { dir };
  } catch (e) {
    return (e as NodeJS.ErrnoException).code === 'ENOENT' ? { gone: true } : { error: (e as Error).message };
  }
}

/** Deletes an account's folder once its programs have let go of it. Null: gone, else what to tell the person. */
export async function clear(p: Pick<ProviderConfig, 'id' | 'accountOf'>): Promise<string | null> {
  const r = removable(p);
  if ('gone' in r) return null;
  if ('error' in r) return r.error;
  for (let i = 0; ; i++) {
    try {
      fs.rmSync(r.dir, { recursive: true, force: true });
      return null;
    } catch (e) {
      // Windows keeps a file while the program that has it open is still closing.
      if (i >= 15) return `The account is gone from Kip, but its folder is still in use (${(e as NodeJS.ErrnoException).code ?? (e as Error).message}). It holds a sign-in: delete it yourself. ${r.dir}`;
      await new Promise((done) => setTimeout(done, 500));
    }
  }
}
