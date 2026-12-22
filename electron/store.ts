import { app } from 'electron';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DEFAULT_CLAUDE, firstModel, DEFAULT_ROUTING, DEFAULT_SETTINGS, KIP, type Automation, type Connector, type Item, type Project, type ProviderConfig, type Settings, type ThreadMeta, type Tier } from '../shared/types';
import { startsOnAuto } from '../shared/agentTiers';
import { PRESET_OWNED, PROVIDER_PRESETS } from '../shared/presets';
import { tunedOf } from '../shared/tune';
import { CONTEXT_KNOBS, SAVE_KNOBS, TOKEN_PRESETS, tokenPresetOf } from '../shared/tokenPresets';
import { appFolder } from './datadir';
import * as secrets from './secrets';
import { readJson, writeJson } from './safefile';

// Plain JSON on disk under userData. Writes are atomic (tmp + rename) and the
// transcripts are debounced: a streaming reply changes them many times a second.

const root = (): string => path.join(app.getPath('userData'), 'data');
const threadsDir = (): string => path.join(root(), 'threads');

interface Index {
  projects: Project[];
  threads: ThreadMeta[];
  settings: Settings;
  providers: ProviderConfig[];
  automations: Automation[];
}

let index: Index = { projects: [], threads: [], settings: { ...DEFAULT_SETTINGS }, providers: [], automations: [] };
const transcripts = new Map<string, Item[]>();
const dirty = new Set<string>();
let flushTimer: ReturnType<typeof setTimeout> | null = null;

export function load(): void {
  const raw = readJson<Partial<Index>>(path.join(root(), 'index.json'), {}, (m) => console.warn(m));
  index = {
    projects: raw.projects ?? [],
    threads: raw.threads ?? [],
    settings: { ...DEFAULT_SETTINGS, ...(raw.settings ?? {}) },
    providers: mergePresets(raw.providers ?? []),
    automations: raw.automations ?? [],
  };
  movePresets(raw.settings);
}

/**
 * One-time moves of old defaults, for installs that never changed them.
 * 3 (2026-12-18): Auto model ran its everyday tier (Sonnet) at medium effort. On Anthropic's 370-task coding benchmark
 * Sonnet 5.5 passes 62.7% at medium and 77.8% at high, so an install still on the exact old efforts moves to high.
 * Revision 2 lived for an hour in development builds only (Balanced compacting at 200k, taken back when real sessions
 * showed a compaction re-writing about 115k tokens): a profile it moved is put back.
 * 4 (2026-12-18): the Token use presets gained three knobs (outline first, lean page reads, the web helper).
 * 6 (2026-12-21): Opus 5.6 and Sonnet 5.6 came out at the same prices. An install whose default, Kip or Auto tiers
 * sat exactly on what the app set before (Opus 5.5; Haiku, Sonnet 5.5, Opus 5.5) moves up. Someone who picked Opus 5.5
 * by hand looks the same and moves too; any other pick stays, and threads keep the model they are on.
 * 7 (2026-12-22): Batch reads left the Lean and Saver presets: measured, it made tasks dearer (.claude/rules/savers.md).
 */
function movePresets(saved: Partial<Settings> | undefined): void {
  const s = index.settings;
  const had = s.presetRev ?? 1;
  // A new install starts on the current defaults: mark it, or its next launch would take the person's own choices
  // for old defaults. Every later save writes the mark.
  if (!saved) {
    s.presetRev = 7;
    return;
  }
  if (had >= 7) return;
  if (had < 6) moveModels(s, saved, had);
  // Sat on Lean or Saver as they were: stays on it, without the batch tool. Turned on by hand beside other knobs, it stays.
  if (s.lookTool && ['lean', 'saver'].includes(tokenPresetOf({ ...s, lookTool: false }) ?? '')) s.lookTool = false;
  s.presetRev = 7;
  saveIndex();
}

/** Revisions up to 6 of movePresets. */
function moveModels(s: Settings, saved: Partial<Settings>, had: number): void {
  const old = 'claude-opus-5-5';
  if (s.defaultProvider === 'claude' && s.defaultModel === old) s.defaultModel = DEFAULT_CLAUDE;
  if (s.kipProvider === 'claude' && s.kipModel === old) s.kipModel = DEFAULT_CLAUDE;
  const were: Array<[Tier, string]> = [['small', 'claude::claude-haiku-5-5'], ['normal', 'claude::claude-sonnet-5-5'], ['hard', `claude::${old}`]];
  const tiers = saved.routing?.tiers;
  if (tiers && were.every(([t, k]) => tiers[t]?.length === 1 && tiers[t][0] === k)) s.routing = { ...s.routing, tiers: structuredClone(DEFAULT_ROUTING.tiers) };
  if (had < 5) moveKnobs(s, saved, had);
}

/** Revisions 3 to 5 of movePresets. */
function moveKnobs(s: Settings, saved: Partial<Settings>, had: number): void {
  if (had < 3) {
    const e = saved.routing?.effort;
    if (e && e.small === 'low' && e.normal === 'medium' && e.hard === 'high') s.routing = { ...s.routing, effort: { ...e, normal: 'high' } };
    if (saved.presetRev === 2 && saved.compactAt === 200_000 && tokenPresetOf({ ...s, compactAt: 0 }) === 'balanced') s.compactAt = 0;
  }
  // 4: an install that sat exactly on a preset before these three knobs existed gets that preset's values for them,
  // so Saver stays Saver instead of turning into Custom. One that had tuned its knobs by hand keeps the defaults.
  // 5 (2026-12-19): the same for the four Spend less plugins' knobs. Both sets are tried together, so an install that
  // skipped a revision still lands on its preset.
  const knobs: Array<(typeof CONTEXT_KNOBS)[number] | (typeof SAVE_KNOBS)[number]> = [
    ...(had < 4 && !CONTEXT_KNOBS.some((k) => k in saved) ? CONTEXT_KNOBS : []),
    ...(!SAVE_KNOBS.some((k) => k in saved) ? SAVE_KNOBS : []),
  ];
  if (knobs.length) {
    for (const p of TOKEN_PRESETS) {
      const mine = Object.fromEntries(knobs.map((k) => [k, p.settings[k]])) as Partial<Settings>;
      if (tokenPresetOf({ ...s, ...mine }) !== p.id) continue;
      Object.assign(s, mine);
      break;
    }
  }
}

/** The user's providers with every built-in preset present and its preset-owned fields current. */
function mergePresets(saved: ProviderConfig[]): ProviderConfig[] {
  const out: ProviderConfig[] = [];
  for (const preset of PROVIDER_PRESETS) {
    const mine = saved.find((p) => p.id === preset.id);
    if (!mine) {
      out.push(structuredClone(preset));
      continue;
    }
    const merged: ProviderConfig = { ...mine, preset: true };
    for (const k of PRESET_OWNED) (merged as unknown as Record<string, unknown>)[k] = preset[k];
    // A preset agent's command line is the preset's: a different command is a custom agent.
    if (preset.kind === 'acp') {
      merged.command = preset.command;
      merged.args = preset.args;
    }
    out.push(merged);
  }
  for (const p of saved) if (!p.preset && !out.some((x) => x.id === p.id)) out.push(p);
  return out;
}

const saveIndex = (): void => writeJson(path.join(root(), 'index.json'), index);

export const id = (): string => crypto.randomUUID();

// ── Settings ──────────────────────────────────────────────────────────────
export const settings = (): Settings => index.settings;
export function saveSettings(patch: Partial<Settings>): Settings {
  index.settings = { ...index.settings, ...patch };
  saveIndex();
  return index.settings;
}

// ── Providers ─────────────────────────────────────────────────────────────
export const providers = (): ProviderConfig[] => index.providers;
export const provider = (pid: string): ProviderConfig | undefined => index.providers.find((p) => p.id === pid);

export function saveProvider(p: ProviderConfig): ProviderConfig {
  const i = index.providers.findIndex((x) => x.id === p.id);
  if (i >= 0) index.providers[i] = p;
  else index.providers.push(p);
  saveIndex();
  return p;
}

export function removeProvider(pid: string): void {
  const p = provider(pid);
  if (!p || p.preset) return;
  index.providers = index.providers.filter((x) => x.id !== pid);
  secrets.set(`key:${pid}`, null);
  // The model goes with it: Claude would be asked for a model only that server had.
  if (index.settings.defaultProvider === pid) index.settings = { ...index.settings, defaultProvider: 'claude', defaultModel: DEFAULT_CLAUDE };
  if (index.settings.kipProvider === pid) index.settings = { ...index.settings, kipProvider: undefined, kipModel: undefined };
  saveIndex();
}

// ── Connectors: kept whole in the encrypted store, since they carry tokens ──
export function connectors(): Connector[] {
  try {
    return JSON.parse(secrets.get('connectors') ?? '[]') as Connector[];
  } catch {
    return [];
  }
}
export function saveConnectors(list: Connector[]): Connector[] {
  secrets.set('connectors', JSON.stringify(list));
  return list;
}

// ── Automations ───────────────────────────────────────────────────────────
export const automations = (): Automation[] => index.automations;
export function saveAutomations(list: Automation[]): void {
  index.automations = list;
  saveIndex();
}

// ── Projects ──────────────────────────────────────────────────────────────
export const projects = (): Project[] => (index.projects.some((p) => p.scan) ? index.projects.filter((p) => !p.scan) : index.projects);
export const project = (pid: string): Project | undefined => (pid === KIP ? kipProject() : index.projects.find((p) => p.id === pid));

// The Kip Agent folder: `Threads` holds a folder for each thread without a
// project, `Kip` is his. In the home folder, where the person can find what was made; it was the app's hidden data
// folder before, and what is there stays there. A copy with a data folder of its own (a test) keeps this inside it.
export function homeDir(): string {
  const data = app.getPath('userData');
  return index.settings.homeDir || (path.dirname(data) === app.getPath('appData') ? appFolder(os.homedir()) : path.join(data, 'home'));
}
const make = (dir: string): string | null => {
  try {
    fs.mkdirSync(dir, { recursive: true });
    return dir;
  } catch {
    return null; // a drive that is not there
  }
};

const kipBegun = (): boolean => index.threads.some((t) => t.projectId === KIP && t.sessionId);
let kipHome: Project | null = null;
function kipProject(): Project {
  if (kipHome) return kipHome;
  const old = path.join(app.getPath('userData'), 'kip');
  const want = index.settings.kipDir || (kipBegun() ? old : path.join(homeDir(), 'Kip'));
  const dir = make(want) ?? make(old) ?? old;
  if (dir === want && index.settings.kipDir !== dir) {
    index.settings.kipDir = dir;
    saveIndex();
  }
  return (kipHome = { id: KIP, name: 'Kip', path: dir, createdAt: 0 });
}

/** Another Kip Agent folder, for what starts from now on. Kip moves with it only while no conversation of his has begun. */
export function setHomeDir(dir: string): void {
  const old = homeDir();
  index.settings.homeDir = dir;
  if (!kipBegun()) {
    delete index.settings.kipDir;
    kipHome = null;
  }
  saveIndex();
  readyHome();
  // What the app made at the old place and never used. rmdir takes empty folders only.
  if (path.resolve(old) !== path.resolve(dir))
    for (const d of [path.join(old, 'Threads'), path.join(old, 'Kip'), old]) {
      try {
        fs.rmdirSync(d);
      } catch {
        /* in use, or not there */
      }
    }
}

/** The folder is there from the first start, before anything needs it. */
export function readyHome(): void {
  make(path.join(homeDir(), 'Threads'));
  kipProject();
}

export function addProject(dir: string): Project {
  const existing = index.projects.find((p) => path.resolve(p.path) === path.resolve(dir));
  if (existing) return existing;
  const p: Project = { id: id(), name: path.basename(dir) || dir, path: dir, createdAt: Date.now() };
  index.projects.push(p);
  saveIndex();
  return p;
}

/** Where a folder made by name goes. */
export const newFolderRoot = (): string => path.join(homeDir(), 'Projects');
/** A new, empty project folder with a name the person typed. Throws in words they can act on. */
export function makeProject(raw: string): Project {
  // What Windows refuses in a folder name, and the dots and spaces it drops from the end.
  const name = String(raw ?? '').replace(/[<>:"/\\|?*\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80).replace(/[. ]+$/, '');
  if (!name || /^\.+$/.test(name) || /^(con|prn|aux|nul|com\d|lpt\d)(\..*)?$/i.test(name)) throw new Error('That name cannot be a folder. Try letters and numbers.');
  const dir = path.join(newFolderRoot(), name);
  if (fs.existsSync(dir)) throw new Error(`There is already a folder called ${name}. Pick another name, or open that one.`);
  fs.mkdirSync(dir, { recursive: true });
  return addProject(dir);
}

const SCRATCH_NAME = /^\d{4}-\d\d-\d\d \d{4}-[\w-]{6}$/;
/** A folder the app made for a scratch chat, now or before the Kip Agent folder: the only kind it may remove. */
export function madeForScratch(dir: string): boolean {
  const d = path.resolve(dir);
  const parent = path.dirname(d);
  return parent === path.resolve(app.getPath('userData'), 'scratch') || (path.basename(parent) === 'Threads' && SCRATCH_NAME.test(path.basename(d)));
}

/** A scratch chat's project: a new empty folder of its own, named by when it began. */
export function addScratch(): Project {
  const d = new Date();
  const two = (n: number): string => String(n).padStart(2, '0');
  const name = `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())} ${two(d.getHours())}${two(d.getMinutes())}-${id().slice(0, 6)}`;
  const dir = make(path.join(homeDir(), 'Threads', name)) ?? path.join(app.getPath('userData'), 'scratch', name);
  fs.mkdirSync(dir, { recursive: true });
  const p: Project = { id: id(), name: 'Scratch', path: dir, createdAt: Date.now(), scratch: true };
  index.projects.push(p);
  saveIndex();
  return p;
}

/** Where the usage scan keeps its folders. */
export const scanRoot = (): string => path.join(app.getPath('userData'), 'scan');

/** The usage scan's project: a folder of its own in the app's data, listed nowhere. */
export function addScanProject(name: string): Project {
  const dir = path.join(scanRoot(), `${Date.now().toString(36)}-${id().slice(0, 6)}`);
  fs.mkdirSync(dir, { recursive: true });
  // The id says what it was, so the usage page can still name its rows once the project is gone.
  const p: Project = { id: `scan-${id()}`, name, path: dir, createdAt: Date.now(), scan: true };
  index.projects.push(p);
  saveIndex();
  return p;
}

/** Everything the usage scan left in the index (it ended, or the app closed under it). The caller removes the folders. */
export function clearScan(): Project[] {
  const gone = index.projects.filter((p) => p.scan);
  const tids = index.threads.filter((t) => t.scan || gone.some((p) => p.id === t.projectId)).map((t) => t.id);
  if (!gone.length && !tids.length) return [];
  for (const tid of tids) removeThread(tid, false);
  index.projects = index.projects.filter((p) => !p.scan);
  saveIndex();
  return gone;
}

/**
 * The settings a thread's session is built from: the person's, except in a run of the usage scan, which carries the
 * knobs of the Token use preset it measures, in a thread the person gave a preset of its own (`meta.preset`), and in one
 * that began on a model a scan was run for (`meta.tuned`, settled in `runner.start`). A preset can only take away: Chrome tools the person turned off stay off.
 */
export function settingsFor(meta: ThreadMeta | undefined): Settings {
  const pin = meta?.scan?.preset ?? meta?.preset ?? meta?.tuned;
  const p = pin ? TOKEN_PRESETS.find((x) => x.id === pin) : undefined;
  if (!p) return index.settings;
  const s = index.settings;
  return { ...s, ...p.settings, browser: p.settings.browser && s.browser, routing: { ...s.routing, subagentTier: p.subagentTier } };
}

/** Keep a scratch chat: it becomes an ordinary project, in the same folder, so its threads resume as they were. */
export function keepScratch(pid: string, name: string): Project | undefined {
  const p = index.projects.find((x) => x.id === pid);
  if (!p?.scratch) return p;
  delete p.scratch;
  p.name = name.trim().slice(0, 80) || p.name;
  saveIndex();
  return p;
}

export function removeProject(pid: string): void {
  for (const t of index.threads.filter((t) => t.projectId === pid)) removeThread(t.id, false);
  index.automations = index.automations.filter((a) => a.projectId !== pid);
  index.projects = index.projects.filter((p) => p.id !== pid);
  saveIndex();
}

// ── Threads ───────────────────────────────────────────────────────────────
/** Every thread a person or an agent may see. The usage scan's own runs are left out: ask for one by id (`thread`). */
export const threads = (): ThreadMeta[] => (index.threads.some((t) => t.scan) ? index.threads.filter((t) => !t.scan) : index.threads);
export const thread = (tid: string): ThreadMeta | undefined => index.threads.find((t) => t.id === tid);

/** A new thread that starts as a copy of another's settings. */
export function cloneThread(src: ThreadMeta, patch: Partial<ThreadMeta>): ThreadMeta {
  const now = Date.now();
  // memTold: the copy may end before a memory note went, so it is told again.
  // A copy is a thread of its own in the sidebar: not snoozed, not unread, not one of a compare set. It stays in the folder.
  const t: ThreadMeta = { ...structuredClone(src), id: id(), createdAt: now, updatedAt: now, costUsd: 0, pinned: false, memTold: undefined, goal: undefined, wait: undefined, snoozeUntil: undefined, unread: undefined, linkFrom: undefined, compare: undefined, browserProfile: undefined, ...patch };
  index.threads.unshift(t);
  transcripts.set(t.id, []);
  saveIndex();
  return t;
}

export function createThread(projectId: string): ThreadMeta {
  const s = index.settings;
  // Kip may have a pick of his own (the first-run guide's "Kip runs on"), else what new threads start on.
  const kipOwn = projectId === KIP && s.kipProvider ? provider(s.kipProvider) : undefined;
  const own = kipOwn?.enabled ? kipOwn : undefined;
  const want = own ?? provider(s.defaultProvider);
  const wantModel = own ? s.kipModel || (own.kind === 'claude' ? DEFAULT_CLAUDE : own.kind === 'acp' ? '' : firstModel(own)) : s.defaultModel;
  const prov = want && want.enabled ? want : provider('claude')!;
  const now = Date.now();
  const t: ThreadMeta = {
    id: id(),
    projectId,
    title: projectId === KIP ? 'Kip' : 'New thread',
    provider: prov.id,
    // An agent: one of its own models when that is the default and the agent has listed it, else its own pick.
    model: prov.kind === 'acp' ? (prov === want && s.agentModels?.[prov.id]?.models.some((m) => m.value === wantModel) ? wantModel : '') : prov === want ? wantModel : DEFAULT_SETTINGS.defaultModel,
    // A lower one where a deep scan found that this model still passed everything at it.
    effort: (projectId !== KIP && prov.kind === 'claude' && prov === want && tunedOf(s, prov.id, wantModel)?.effort) || s.defaultEffort,
    mode: s.defaultMode,
    // Auto model for new threads, when it is on and chosen as the default (the provider above is where it starts), and
    // there are models to sort between: an agent needs tiers, and free models would only be moved to a paid Claude.
    ...(startsOnAuto(s, prov) ? { auto: true } : {}),
    createdAt: now,
    updatedAt: now,
    costUsd: 0,
  };
  index.threads.unshift(t);
  transcripts.set(t.id, []);
  saveIndex();
  return t;
}

export function updateThread(tid: string, patch: Partial<ThreadMeta>): ThreadMeta | undefined {
  const t = thread(tid);
  if (!t) return undefined;
  Object.assign(t, patch);
  saveIndex();
  return t;
}

export function removeThread(tid: string, save = true): void {
  index.threads = index.threads.filter((t) => t.id !== tid);
  transcripts.delete(tid);
  dirty.delete(tid);
  if (/^[\w-]+$/.test(tid)) {
    try { fs.rmSync(path.join(threadsDir(), `${tid}.json`), { force: true }); } catch { /* gone */ }
  }
  if (save) saveIndex();
}

// ── Transcripts ───────────────────────────────────────────────────────────
export function items(tid: string): Item[] {
  let list = transcripts.get(tid);
  if (list) {
    // Most recently used last, for evict().
    transcripts.delete(tid);
    transcripts.set(tid, list);
  } else {
    list = readJson<Item[]>(path.join(threadsDir(), `${tid}.json`), []);
    // A run can't survive a restart: anything left waiting is over.
    for (const it of list) {
      if (it.kind === 'tool' && it.status === 'running') it.status = 'error';
      if ((it.kind === 'approval' || it.kind === 'question' || it.kind === 'plan') && it.status === 'pending') {
        (it as { status: string }).status = it.kind === 'approval' ? 'denied' : it.kind === 'question' ? 'skipped' : 'rejected';
        if (it.kind === 'approval') it.stopped = true; // the app closed on it: nobody said no
      }
      if (it.kind === 'secret' && it.status === 'pending') it.status = 'cancelled';
      // A Chrome handover's hold lives in memory only (browser.ts), so a card left from before can't be answered.
      if (it.kind === 'handover' && it.status === 'pending') it.status = 'declined';
    }
    transcripts.set(tid, list);
  }
  return list;
}

export function upsertItem(tid: string, item: Item): void {
  const list = items(tid);
  const i = list.findIndex((x) => x.id === item.id);
  if (i >= 0) list[i] = item;
  else list.push(item);
  markDirty(tid);
}

/** Replace a thread's whole transcript (a rewind, a fork). */
export function setItems(tid: string, list: Item[]): void {
  transcripts.set(tid, list);
  markDirty(tid);
}

export function findItem(tid: string, itemId: string): Item | undefined {
  return items(tid).find((x) => x.id === itemId);
}

export function markDirty(tid: string): void {
  dirty.add(tid);
  const t = thread(tid);
  if (t) t.updatedAt = Date.now();
  if (!flushTimer) flushTimer = setTimeout(flush, 800);
}

/** How many transcripts stay in memory. A search reads every thread; they don't all need to stay. */
const KEEP_TRANSCRIPTS = 40;

/** Drop the least recently used transcripts that are saved and settled (nothing running or waiting): they reload from disk. */
export function evict(): void {
  if (transcripts.size <= KEEP_TRANSCRIPTS) return;
  for (const [tid, list] of transcripts) {
    if (transcripts.size <= KEEP_TRANSCRIPTS) break;
    // Saved, and quiet for a while: a working thread's items may be held by the runtime while it streams.
    if (dirty.has(tid) || Date.now() - (thread(tid)?.updatedAt ?? 0) < 15 * 60_000) continue;
    const live = list.some((it) => (it.kind === 'tool' && it.status === 'running') || ((it.kind === 'approval' || it.kind === 'question' || it.kind === 'plan' || it.kind === 'handover' || it.kind === 'memory' || it.kind === 'checkpoint' || it.kind === 'secret') && (it as { status?: string }).status === 'pending'));
    if (!live) transcripts.delete(tid);
  }
}

export function flush(): void {
  if (flushTimer) clearTimeout(flushTimer);
  flushTimer = null;
  // One file another program holds must not stop the rest: what could not be written stays dirty for the next flush.
  const left = new Set<string>();
  for (const tid of dirty) {
    const list = transcripts.get(tid);
    try {
      if (list) writeJson(path.join(threadsDir(), `${tid}.json`), list, { backup: false });
    } catch (e) {
      left.add(tid);
      console.warn(`thread ${tid} not saved: ${(e as Error).message}`);
    }
  }
  if (dirty.size) {
    try {
      saveIndex();
    } catch (e) {
      console.warn(`index not saved: ${(e as Error).message}`);
      if (!left.size) left.add('');
    }
  }
  dirty.clear();
  for (const tid of left) dirty.add(tid);
  if (left.size && !flushTimer) flushTimer = setTimeout(flush, 5000);
  evict();
}
