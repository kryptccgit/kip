// Browser profiles: named places for the preview browser to keep its sign-ins.
//
// Without one, the preview (the person's panel and an agent's hidden copy) uses one in-memory session that
// forgets everything when the app closes. A profile is a session kept on disk: sign in once in the Preview
// panel and a thread set to that profile stays signed in, its agent's own copy included.
//
// Cookies are sign-ins, so:
// - profiles are made, picked for a thread, filled and cleared only from the window, never by an agent, Kip or an automation;
// - a copy of a thread (fork, side chat, compare, teammate) does not keep the profile;
// - imported cookies come from a file the person picks, are held in main until they tick the sites they want,
//   and no cookie value ever goes to the window: it sees site names and counts.
// The app does not read another browser's own cookie store: the person exports a file from that browser.
import { randomBytes, randomUUID } from 'node:crypto';
import fs from 'node:fs';
import { session, type Session } from 'electron';
import { KIP, type BrowserProfile, type ThreadMeta } from '../shared/types';
import * as store from './store';

export const BASE = 'preview';
const MAX_PROFILES = 12;
const MAX_FILE = 5 * 1024 * 1024;
const MAX_COOKIES = 5000;
const HOLD_MS = 10 * 60_000;

let harden: (ses: Session) => void = () => {};
const hardened = new Set<string>();

export const list = (): BrowserProfile[] => store.settings().browserProfiles ?? [];
const partitionOfId = (id: string): string => `persist:krypt-profile-${id}`;
const known = (id: string | undefined): BrowserProfile | undefined => (id ? list().find((p) => p.id === id) : undefined);

/** Sessions must be locked down before a page loads in them. */
function ready(partition: string): Session {
  const ses = session.fromPartition(partition);
  if (!hardened.has(partition)) {
    hardened.add(partition);
    harden(ses);
  }
  return ses;
}

export function init(d: { harden(ses: Session): void }): void {
  harden = d.harden;
  ready(BASE);
  for (const p of list()) ready(partitionOfId(p.id));
}

/** The session a thread's preview uses: its profile when it has one that still exists, else the shared one that forgets. */
export function partitionFor(meta: ThreadMeta | undefined): string {
  const p = meta && meta.projectId !== KIP ? known(meta.browserProfile) : undefined;
  const partition = p ? partitionOfId(p.id) : BASE;
  ready(partition);
  return partition;
}

/** What a <webview> may ask for. */
export const allowed = (partition: string | undefined): boolean => partition === BASE || list().some((p) => partitionOfId(p.id) === partition);
export const partitions = (): string[] => [BASE, ...list().map((p) => partitionOfId(p.id))];

const cleanName = (v: unknown): string => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, 40);

/** Make one, or rename one. Returns why not, or the list. */
export function save(raw: { id?: string; name?: string }): { error?: string; profiles: BrowserProfile[] } {
  const name = cleanName(raw?.name);
  const all = list();
  if (!name) return { error: 'Give the profile a name.', profiles: all };
  if (all.some((p) => p.name.toLowerCase() === name.toLowerCase() && p.id !== raw.id)) return { error: 'Another profile has that name.', profiles: all };
  let next: BrowserProfile[];
  if (raw.id) {
    if (!all.some((p) => p.id === raw.id)) return { error: 'That profile is gone.', profiles: all };
    next = all.map((p) => (p.id === raw.id ? { ...p, name } : p));
  } else {
    if (all.length >= MAX_PROFILES) return { error: `${MAX_PROFILES} profiles at most.`, profiles: all };
    const p: BrowserProfile = { id: randomUUID().slice(0, 8), name, createdAt: Date.now() };
    next = [...all, p];
  }
  store.saveSettings({ browserProfiles: next });
  for (const p of next) ready(partitionOfId(p.id));
  return { profiles: next };
}

/** Removing a profile signs it out everywhere first. */
export async function remove(id: string): Promise<BrowserProfile[]> {
  const p = known(id);
  if (!p) return list();
  await ready(partitionOfId(p.id)).clearStorageData().catch(() => undefined);
  const next = list().filter((x) => x.id !== id);
  store.saveSettings({ browserProfiles: next });
  return next;
}

const bare = (domain: string): string => domain.replace(/^\./, '').toLowerCase();

/** The sites a profile holds cookies for, with how many. Names and counts only. */
export async function sites(id: string): Promise<Array<{ site: string; cookies: number }>> {
  const p = known(id);
  if (!p) return [];
  const all = await ready(partitionOfId(p.id)).cookies.get({});
  const n = new Map<string, number>();
  for (const c of all) n.set(bare(c.domain ?? ''), (n.get(bare(c.domain ?? '')) ?? 0) + 1);
  return [...n.entries()].map(([site, cookies]) => ({ site, cookies })).sort((a, b) => a.site.localeCompare(b.site));
}

/** Sign out of one site (its cookies), or of everything the profile holds. */
export async function clear(id: string, site?: string): Promise<void> {
  const p = known(id);
  if (!p) return;
  const ses = ready(partitionOfId(p.id));
  if (!site) return void (await ses.clearStorageData().catch(() => undefined));
  const want = bare(String(site));
  for (const c of await ses.cookies.get({})) {
    if (bare(c.domain ?? '') !== want) continue;
    await ses.cookies.remove(`${c.secure ? 'https' : 'http'}://${bare(c.domain ?? '')}${c.path ?? '/'}`, c.name).catch(() => undefined);
  }
  await ses.cookies.flushStore().catch(() => undefined);
}

// ── Cookie files ─────────────────────────────────────────────────────────────

interface Jar {
  domain: string;
  hostOnly: boolean;
  name: string;
  value: string;
  path: string;
  secure: boolean;
  httpOnly: boolean;
  expires?: number;
  sameSite?: 'no_restriction' | 'lax' | 'strict' | 'unspecified';
}

const DOMAIN = /^\.?[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)*$/i;
const sameSiteOf = (v: unknown): Jar['sameSite'] => {
  const s = String(v ?? '').toLowerCase();
  return s === 'no_restriction' || s === 'none' ? 'no_restriction' : s === 'lax' ? 'lax' : s === 'strict' ? 'strict' : undefined;
};

function keep(out: Jar[], c: Partial<Jar> & { domain?: string; name?: string }): void {
  const domain = String(c.domain ?? '').trim();
  const name = String(c.name ?? '');
  if (!domain || !DOMAIN.test(domain) || !name || /[\s;=]/.test(name)) return;
  const value = String(c.value ?? '');
  if (value.length > 4096 || /[\r\n\0]/.test(value)) return;
  const path = String(c.path ?? '/');
  out.push({
    domain,
    hostOnly: c.hostOnly ?? !domain.startsWith('.'),
    name,
    value,
    path: path.startsWith('/') ? path : '/',
    secure: !!c.secure,
    httpOnly: !!c.httpOnly,
    expires: typeof c.expires === 'number' && Number.isFinite(c.expires) && c.expires > 0 ? c.expires : undefined,
    sameSite: c.sameSite,
  });
}

/**
 * Reads a cookie file: the Netscape cookies.txt layout (seven tab-separated columns), or the JSON list
 * cookie-editor extensions write. Anything that is not a plain cookie row is skipped, not guessed at.
 */
export function parseCookies(text: string): { cookies: Jar[]; skipped: number; error?: string } {
  const out: Jar[] = [];
  let skipped = 0;
  const t = text.replace(/^﻿/, '').trim();
  if (!t) return { cookies: [], skipped: 0, error: 'That file is empty.' };
  if (t.startsWith('[') || t.startsWith('{')) {
    let j: unknown;
    try {
      j = JSON.parse(t);
    } catch {
      return { cookies: [], skipped: 0, error: 'That file is not valid JSON.' };
    }
    const rows = Array.isArray(j) ? j : Array.isArray((j as { cookies?: unknown })?.cookies) ? (j as { cookies: unknown[] }).cookies : null;
    if (!rows) return { cookies: [], skipped: 0, error: 'No cookie list in that file.' };
    for (const r of rows.slice(0, MAX_COOKIES * 2)) {
      const before = out.length;
      if (r && typeof r === 'object') {
        const c = r as Record<string, unknown>;
        const exp = Number(c.expirationDate ?? c.expires ?? c.expiry);
        keep(out, {
          domain: typeof c.domain === 'string' ? c.domain : undefined,
          hostOnly: typeof c.hostOnly === 'boolean' ? c.hostOnly : undefined,
          name: typeof c.name === 'string' ? c.name : undefined,
          value: typeof c.value === 'string' ? c.value : '',
          path: typeof c.path === 'string' ? c.path : '/',
          secure: c.secure === true,
          httpOnly: c.httpOnly === true,
          expires: c.session === true ? undefined : exp,
          sameSite: sameSiteOf(c.sameSite),
        });
      }
      if (out.length === before) skipped++;
    }
  } else {
    for (let line of t.split(/\r?\n/)) {
      let httpOnly = false;
      if (line.startsWith('#HttpOnly_')) {
        httpOnly = true;
        line = line.slice('#HttpOnly_'.length);
      } else if (!line.trim() || line.startsWith('#')) continue;
      const f = line.split('\t');
      const before = out.length;
      if (f.length === 7) keep(out, { domain: f[0], hostOnly: f[1].toUpperCase() !== 'TRUE', path: f[2], secure: f[3].toUpperCase() === 'TRUE', expires: Number(f[4]), name: f[5], value: f[6], httpOnly });
      if (out.length === before) skipped++;
      if (out.length >= MAX_COOKIES * 2) break;
    }
  }
  if (!out.length) return { cookies: [], skipped, error: 'No cookies found in that file. It should be a cookies.txt export or a JSON cookie list.' };
  if (out.length > MAX_COOKIES) return { cookies: [], skipped, error: `That file holds more than ${MAX_COOKIES} cookies. Export only the sites you need.` };
  return { cookies: out, skipped };
}

/** One file waiting for the person to pick its sites. A new file replaces it. */
let held: { token: string; cookies: Jar[]; at: number } | null = null;

export interface CookieFile {
  token?: string;
  sites: Array<{ site: string; cookies: number; expired: number }>;
  skipped: number;
  error?: string;
}

export function readFile(file: string): CookieFile {
  held = null;
  let text: string;
  try {
    if (fs.statSync(file).size > MAX_FILE) return { sites: [], skipped: 0, error: 'That file is larger than 5 MB.' };
    text = fs.readFileSync(file, 'utf8');
  } catch {
    return { sites: [], skipped: 0, error: 'That file could not be read.' };
  }
  const r = parseCookies(text);
  if (r.error) return { sites: [], skipped: r.skipped, error: r.error };
  const now = Date.now() / 1000;
  const by = new Map<string, { cookies: number; expired: number }>();
  for (const c of r.cookies) {
    const s = by.get(bare(c.domain)) ?? { cookies: 0, expired: 0 };
    s.cookies++;
    if (c.expires && c.expires < now) s.expired++;
    by.set(bare(c.domain), s);
  }
  held = { token: randomBytes(12).toString('base64url'), cookies: r.cookies, at: Date.now() };
  return { token: held.token, skipped: r.skipped, sites: [...by.entries()].map(([site, n]) => ({ site, ...n })).sort((a, b) => a.site.localeCompare(b.site)) };
}

/** Puts the picked sites' cookies into a profile. Cookies past their date are left out. */
export async function importPicked(id: string, token: string, picked: string[]): Promise<{ added: number; failed: number; error?: string }> {
  const p = known(id);
  const h = held;
  if (!p) return { added: 0, failed: 0, error: 'That profile is gone.' };
  if (!h || h.token !== token || Date.now() - h.at > HOLD_MS) {
    held = null;
    return { added: 0, failed: 0, error: 'That file is no longer held. Pick it again.' };
  }
  held = null;
  const want = new Set((Array.isArray(picked) ? picked : []).map((s) => bare(String(s))));
  const ses = ready(partitionOfId(p.id));
  const now = Date.now() / 1000;
  let added = 0;
  let failed = 0;
  for (const c of h.cookies) {
    if (!want.has(bare(c.domain)) || (c.expires && c.expires < now)) continue;
    // A cookie that may cross sites has to be a secure one, or the browser refuses it.
    const sameSite = c.sameSite === 'no_restriction' && !c.secure ? 'lax' : c.sameSite;
    try {
      await ses.cookies.set({
        url: `${c.secure ? 'https' : 'http'}://${bare(c.domain)}${c.path}`,
        name: c.name,
        value: c.value,
        ...(c.hostOnly || c.name.startsWith('__Host-') ? {} : { domain: c.domain }),
        path: c.path,
        secure: c.secure,
        httpOnly: c.httpOnly,
        ...(c.expires ? { expirationDate: c.expires } : {}),
        ...(sameSite ? { sameSite } : {}),
      });
      added++;
    } catch {
      failed++;
    }
  }
  await ses.cookies.flushStore().catch(() => undefined);
  return { added, failed };
}

export const dropHeld = (): void => void (held = null);
