import * as secrets from './secrets';
import * as opref from './opref';
import { ENV_LIMITS, parseEnv, secretPair, validName, warnName } from '../shared/envfile';
import type { EnvSaveResult, EnvVarView } from '../shared/types';

// Env variables for every project (Settings, Env variables). The person pastes NAME=value lines once; every Claude
// thread, every other agent, the terminal panel and the commands the app runs for a project start with them, whatever
// the project. Notes: .claude/rules/envvars.md.
//
// No name is refused: the page says what a name will change (`warnName`), and the person decides.
//
// They are secrets: kept in secrets.ts (one encrypted entry), saved only from the window through `env:save`, and the
// window gets names back, never values. Nothing else may set one: not Kip, an agent, an automation, the phone or the CLI.

const SLOT = 'env:vars';
/** The names that came through an agent's request card (secretask.ts): secrets whatever they are called. */
const ASKED = 'env:asked';
let cache: Record<string, string> | null = null;

/**
 * The saved entry is there but does not decrypt this session (a keyring not unlocked yet, a lost Windows key). It is
 * not treated as empty: nothing is applied, and nothing writes over it.
 */
const locked = (): boolean => secrets.stored(SLOT) && secrets.get(SLOT) === undefined;
const LOCKED = 'the variables saved before could not be decrypted this session (a locked keyring, or a changed Windows password), and saving now would write over them';

function all(): Record<string, string> {
  if (cache) return cache;
  const out: Record<string, string> = {};
  const raw = secrets.get(SLOT);
  try {
    const parsed: unknown = raw ? JSON.parse(raw) : {};
    if (parsed && typeof parsed === 'object') for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) if (typeof v === 'string') out[k] = v;
  } catch {
    /* an entry that decrypts but does not parse: nothing is applied, and the next save writes a fresh one */
  }
  // One that does not decrypt is not kept as empty: the next read tries again.
  if (raw !== undefined || !secrets.stored(SLOT)) cache = out;
  return out;
}

function persist(): void {
  const vars = all();
  secrets.set(SLOT, Object.keys(vars).length ? JSON.stringify(vars) : null);
}

// 1Password references (opref.ts): what `op` answered for each reference saved as a value. Memory only, gone at quit.
const refs = new Map<string, { value?: string; why?: string }>();
let refsOn: () => boolean = () => false;
export function init(d: { refsOn(): boolean }): void {
  refsOn = d.refsOn;
}
/** What a program is started with for this saved value: what 1Password answered when it is a reference that was read, else the value as saved. */
const live = (value: string): string => (refsOn() && opref.isRef(value) ? (refs.get(value)?.value ?? value) : value);

let reading: Promise<boolean> | null = null;
/** The one pass queued behind the read running now, and whether a caller of it asked to read everything again. */
let next: Promise<boolean> | null = null;
let nextAgain = false;
/** Moves on when the switch goes off: a read still running then stops, and what it gets is not kept. */
let gen = 0;
/**
 * Read every saved reference that has no answer yet (all of them with `again`). One at a time: each may put an
 * approval in front of the person. Resolves to whether any variable's value changed, so sessions can be reopened.
 */
export function readRefs(again = false): Promise<boolean> {
  if (!refsOn()) {
    gen++;
    const had = [...refs.values()].some((r) => r.value !== undefined);
    refs.clear();
    return Promise.resolve(had);
  }
  // A read already running took its list before this call: one more pass after it reads what was saved since. Every
  // call made meanwhile shares that one pass, so a reference that failed is not asked for once per caller.
  if (reading) {
    nextAgain ||= again;
    next ??= reading.catch(() => false).then((c) => {
      const a = nextAgain;
      next = null;
      nextAgain = false;
      return readRefs(a).then((c2) => c || c2);
    });
    return next;
  }
  const my = gen;
  reading = (async () => {
    const vars = all();
    const want = [...new Set(Object.values(vars).filter(opref.isRef))];
    for (const k of [...refs.keys()]) if (!want.includes(k)) refs.delete(k);
    // `op` starts with the computer's own environment, plus the person's saved OP_ names (OP_ACCOUNT picks the account).
    const env: NodeJS.ProcessEnv = { ...process.env };
    for (const [k, v] of Object.entries(vars)) if (/^OP_/i.test(k) && !opref.isRef(v)) env[k] = v;
    let changed = false;
    let stopped: string | null = null;
    for (const ref of want) {
      const old = refs.get(ref);
      if (old?.value !== undefined && !again) continue;
      const r: opref.Read = stopped ? { why: stopped } : await opref.read(ref, env);
      if (my !== gen) return changed;
      if ('value' in r) {
        if (old?.value !== r.value) changed = true;
        refs.set(ref, { value: r.value });
      } else {
        // A value read earlier stays in use: a failed second read is said, not applied.
        refs.set(ref, { ...(old?.value !== undefined ? { value: old.value } : {}), why: r.why });
        if (r.stop) stopped = r.why;
      }
    }
    return changed;
  })().finally(() => {
    reading = null;
  });
  return reading;
}

const win = process.platform === 'win32';
/** Windows reads names without case: FOO and Foo are one variable there. */
const same = (a: string, b: string): boolean => (win ? a.toUpperCase() === b.toUpperCase() : a === b);

/** The saved names, for the window. Never the values. */
export function list(): EnvVarView[] {
  const vars = all();
  return Object.keys(vars)
    .sort((a, b) => a.localeCompare(b))
    .map((name) => {
      const got = opref.isRef(vars[name]) ? refs.get(vars[name]) : undefined;
      const ref: EnvVarView['ref'] = !opref.isRef(vars[name]) ? undefined : !refsOn() ? 'off' : got?.value !== undefined ? 'read' : got?.why ? 'failed' : 'waiting';
      return {
        name,
        hidden: ref === 'read' || secretPair(name, vars[name]) || askedSecret(name, vars[name]),
        ...(warnName(name) ? { warn: warnName(name)! } : {}),
        ...(ref ? { ref } : {}),
        ...(ref && ref !== 'off' && got?.why ? { refWhy: got.why } : {}),
      };
    });
}

/** Add what the pasted text holds to what is saved. A name that is there already gets the new value. */
export function save(text: string): EnvSaveResult {
  const { vars, bad } = parseEnv(text.slice(0, 400_000));
  if (locked()) return { vars: list(), saved: [], refused: vars.map(({ name }) => ({ name: name.slice(0, 80), why: LOCKED })), bad };
  const now = all();
  const saved: string[] = [];
  const refused: EnvSaveResult['refused'] = [];
  for (const { name, value } of vars) {
    if (!validName(name)) {
      refused.push({ name: name.slice(0, 80), why: 'a name is letters, digits and underscores, and does not start with a digit' });
      continue;
    }
    if (value.length > ENV_LIMITS.value) {
      refused.push({ name, why: `its value is over ${ENV_LIMITS.value.toLocaleString('en-US')} characters` });
      continue;
    }
    const old = Object.keys(now).find((k) => same(k, name));
    const others = Object.entries(now).filter(([k]) => k !== old);
    if (!old && others.length >= ENV_LIMITS.count) {
      refused.push({ name, why: `${ENV_LIMITS.count} variables are saved already` });
      continue;
    }
    const size = others.reduce((n, [k, v]) => n + k.length + v.length + 2, 0) + name.length + value.length + 2;
    if (size > ENV_LIMITS.total) {
      refused.push({ name, why: `everything saved would pass ${ENV_LIMITS.total.toLocaleString('en-US')} characters, and Windows gives a program 32,767 in all` });
      continue;
    }
    if (old) delete now[old];
    now[name] = value;
    saved.push(name);
  }
  if (saved.length) persist();
  return { vars: list(), saved, refused, bad };
}

/** Forget one. True when it was there. */
export function remove(name: string): boolean {
  const now = all();
  const old = Object.keys(now).find((k) => same(k, name));
  if (!old) return false;
  delete now[old];
  persist();
  if (asked().some((k) => same(k, name))) secrets.set(ASKED, JSON.stringify(asked().filter((k) => !same(k, name))));
  return true;
}

function asked(): string[] {
  try {
    const list: unknown = JSON.parse(secrets.get(ASKED) || '[]');
    return Array.isArray(list) ? list.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}
/** A value the person typed into a request card is a secret whatever its name says. Short ones are left readable: blanking three letters everywhere would eat the model's reading. */
const askedSecret = (name: string, value: string): boolean => value.length >= 8 && asked().some((k) => same(k, name));

/**
 * Save one variable the person typed into an agent's request card (secretask.ts), under the same limits as a paste.
 * Resolves to why it was not saved, or null.
 */
export function put(name: string, value: string): string | null {
  if (!validName(name)) return 'A name is letters, digits and underscores, and does not start with a digit.';
  if (!value) return 'Type the value first.';
  if (value.length > ENV_LIMITS.value) return `The value is over ${ENV_LIMITS.value.toLocaleString('en-US')} characters.`;
  if (locked()) return `Not saved: ${LOCKED}.`;
  const now = all();
  const old = Object.keys(now).find((k) => same(k, name));
  const others = Object.entries(now).filter(([k]) => k !== old);
  if (!old && others.length >= ENV_LIMITS.count) return `${ENV_LIMITS.count} variables are saved already. Remove one in Settings, Env variables.`;
  const size = others.reduce((n, [k, v]) => n + k.length + v.length + 2, 0) + name.length + value.length + 2;
  if (size > ENV_LIMITS.total) return `Everything saved would pass ${ENV_LIMITS.total.toLocaleString('en-US')} characters. Remove one in Settings, Env variables.`;
  if (old) delete now[old];
  now[name] = value;
  persist();
  secrets.set(ASKED, JSON.stringify([...asked().filter((k) => !same(k, name)), name].slice(-ENV_LIMITS.count)));
  return null;
}

/** True when a variable of this name is saved (without case on Windows). */
export const has = (name: string): boolean => Object.keys(all()).some((k) => same(k, name));

/**
 * Put the saved variables over an environment that is about to start a program, and hand it back. Every saved name
 * goes in: the caller puts what the app itself sets for the thread on top afterwards, so those still win. On Windows a
 * name the environment already has in other letters' case is replaced, not doubled.
 */
export function over<T extends Record<string, string | undefined>>(env: T): T {
  const vars = all();
  const names = Object.keys(vars);
  if (!names.length) return env;
  const have = win ? new Map(Object.keys(env).map((k) => [k.toUpperCase(), k])) : null;
  for (const name of names) {
    const old = have?.get(name.toUpperCase());
    if (old && old !== name) delete env[old];
    (env as Record<string, string | undefined>)[name] = live(vars[name]);
  }
  return env;
}

/** On Windows a program in the folder answers to its bare name again: datadir.ts turned that off for the app and what it starts. */
export function bareNames<T extends Record<string, string | undefined>>(env: T): T {
  for (const k of Object.keys(env)) if (env[k] === 'kip' && k.toUpperCase() === 'NODEFAULTCURRENTDIRECTORYINEXEPATH') delete env[k];
  return env;
}

/** `over`, for a command line the person wrote or allowed. */
export const ownCommand = <T extends Record<string, string | undefined>>(env: T): T => over(bareNames(env));

/** The saved values Hide secrets blanks wherever a tool prints them, longest first. */
export function secretValues(): string[] {
  const vars = all();
  // What 1Password answered is a secret whatever the variable is called.
  const fromOp = refsOn() ? [...refs.values()].map((r) => r.value ?? '').filter((v) => v.length >= 8) : [];
  return [
    ...new Set([
      ...Object.keys(vars)
        .filter((k) => secretPair(k, vars[k]) || askedSecret(k, vars[k]))
        .map((k) => vars[k]),
      ...fromOp,
    ]),
  ].sort((a, b) => b.length - a.length);
}
