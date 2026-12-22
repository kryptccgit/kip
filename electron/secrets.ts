import { app, safeStorage } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import { readJson, writeJson } from './safefile';

// API keys and connector tokens, encrypted with the OS keychain (DPAPI on
// Windows, Keychain on macOS, libsecret on Linux) where Electron offers it.
// Never sent to the renderer except connector settings the user edits there.

const file = (): string => path.join(app.getPath('userData'), 'data', 'secrets.json');
let cache: Record<string, string> | null = null;

function all(): Record<string, string> {
  if (cache) return cache;
  cache = readJson<Record<string, string>>(file(), {}, (m) => console.warn(m));
  return cache;
}

function persist(): void {
  writeJson(file(), all(), { mode: 0o600 });
}

/** Names whose stored value this computer's keychain could not open (moved profile, new OS account), said once each. */
const unreadable = new Set<string>();

export function get(name: string): string | undefined {
  const raw = all()[name];
  if (!raw) return undefined;
  try {
    if (raw.startsWith('enc:')) return safeStorage.decryptString(Buffer.from(raw.slice(4), 'base64'));
    if (raw.startsWith('plain:')) return Buffer.from(raw.slice(6), 'base64').toString('utf8');
  } catch {
    if (!unreadable.has(name)) console.warn(`secrets: the saved ${name.split(':')[0]} could not be decrypted on this computer; it reads as not saved`);
    unreadable.add(name);
    return undefined;
  }
  return undefined;
}

/**
 * A value about to be replaced or removed that this computer could not decrypt goes to a side file first
 * (secrets.unreadable.json), never lost: the keychain that wrote it may come back (the old OS account, the old disk).
 */
function keepAside(name: string): void {
  const raw = all()[name];
  if (!raw?.startsWith('enc:') || get(name) !== undefined) return;
  const side = path.join(path.dirname(file()), 'secrets.unreadable.json');
  const kept = readJson<Record<string, string>>(side, {}, () => undefined);
  kept[`${name}@${Date.now()}`] = raw;
  writeJson(side, kept, { mode: 0o600 });
}

/** Linux with no keyring (libsecret, KWallet): what is saved can be read by anything that reads the file. The window says so. After ready. */
export function plain(): boolean {
  return process.platform === 'linux' && (!safeStorage.isEncryptionAvailable() || safeStorage.getSelectedStorageBackend() === 'basic_text');
}

/** At start, once there is a keyring: values saved without one are encrypted. One that does not read back the same is left as it was. */
export function seal(): void {
  const s = all();
  const open = Object.keys(s).filter((k) => s[k].startsWith('plain:'));
  if (!open.length || !safeStorage.isEncryptionAvailable() || plain()) return;
  let n = 0;
  for (const k of open) {
    try {
      const value = Buffer.from(s[k].slice(6), 'base64').toString('utf8');
      const enc = safeStorage.encryptString(value);
      if (safeStorage.decryptString(enc) !== value) continue;
      s[k] = `enc:${enc.toString('base64')}`;
      n++;
    } catch {
      // Stays readable as it is.
    }
  }
  if (n) persist();
}

export function set(name: string, value: string | null): void {
  keepAside(name);
  const s = all();
  if (!value) delete s[name];
  else if (safeStorage.isEncryptionAvailable()) s[name] = `enc:${safeStorage.encryptString(value).toString('base64')}`;
  else s[name] = `plain:${Buffer.from(value, 'utf8').toString('base64')}`;
  persist();
}

/** Saved and readable here: a value the keychain can't open counts as not saved, so the window asks for it again. */
export const has = (name: string): boolean => !!all()[name] && get(name) !== undefined;
/** Something is saved under this name, readable here or not (envvars.ts refuses to write over one it can't read yet). */
export const stored = (name: string): boolean => !!all()[name];
