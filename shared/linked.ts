// What this computer knows about the linked ones (electron/link.ts asks them, ComputersModal.tsx shows it), and what a
// change there is worth telling the person here. Pure, so tests/linked.test.ts can run it.

import type { BrainShare } from './types';

/**
 * What this version's link can do. Raised when the link learns something new, never to change what an older one already
 * does: linked computers update on different days, so what level 1 asks and answers stays as it is.
 * 1: hello, threads, start, send, stop. 2: says its level, shares the Brain.
 */
export const LINK_LEVEL = 2;

export type FarStatus = 'needs' | 'working' | 'done' | 'failed' | 'idle';
export interface FarThread {
  id: string;
  title: string;
  project: string;
  agent: string;
  status: FarStatus;
  line: string;
  updatedAt: number;
  /** Started from this computer. */
  yours: boolean;
  /** How many turns have ended there: a second "done" is told from the first by it. Older versions do not say. */
  ends?: number;
}
export interface Far {
  id: string;
  name: string;
  /** This computer may ask it. One that may only ask here is listed, with nothing known about it. */
  out: boolean;
  online: boolean;
  /** When it last answered; 0: not since the link was made. */
  seenAt: number;
  error?: string;
  /** It answered that it does not know this computer: the link was ended there. */
  unlinked?: boolean;
  version?: string;
  /** What its link can do (`LINK_LEVEL`). Missing: 1, from before it said so. */
  level?: number;
  /** It shares its Brain with this computer, from its side. */
  sharesBrain?: boolean;
  brain?: BrainShare;
  /** Its graphics card and memory, in its own words. */
  machine?: string;
  /** Threads working there, whoever started them. */
  busy?: number;
  projects: string[];
  threads: FarThread[];
}
export interface FarView {
  on: boolean;
  me: { name: string; machine: string; busy: number; version?: string };
  list: Far[];
}
export type FarMark = { s: FarStatus; n?: number };
export type FarMarks = Record<string, FarMark>;
export interface FarNews {
  id: string;
  title: string;
  what: 'needs' | 'done' | 'failed' | 'stopped';
  line: string;
}

const hostOf = (address: string): string => address.slice(0, address.lastIndexOf(':'));
/**
 * The links there already are to the computer at an address. By host: after its port changed it is still that computer.
 * `exact`: several test copies on one host. One that may only ask here has no address, and is never matched by it.
 */
export const sameComputer = <P extends { address: string }>(peers: P[], address: string, exact = false): P[] =>
  peers.filter((p) => p.address && address && (exact ? p.address === address : hostOf(p.address) === hostOf(address)));

/** The linked computer a name means (or its id or address), else why there is none. Two of one name are told apart by address. */
export function named<P extends { id: string; name: string; address: string }>(list: P[], name: string): P | string {
  const q = name.trim().toLowerCase();
  const exact = list.filter((p) => p.name.toLowerCase() === q || p.id === q || p.address === q);
  const hit = exact.length ? exact : q ? list.filter((p) => p.name.toLowerCase().includes(q)) : [];
  if (hit.length === 1) return hit[0];
  const twice = (p: P): boolean => list.some((x) => x !== p && x.name.toLowerCase() === p.name.toLowerCase());
  return `${hit.length ? 'More than one' : 'No'} linked computer matches "${name}". They are: ${list.map((p) => (twice(p) ? `${p.name} (${p.address})` : p.name)).join(', ')}.${exact.length > 1 ? ' Name it by its address.' : ''}`;
}

const STATES: FarStatus[] = ['needs', 'working', 'done', 'failed', 'idle'];
const said = (v: unknown, max: number): string => (typeof v === 'string' ? v.replace(/[\x00-\x1f\x7f]+/g, ' ').trim().slice(0, max) : '');

/** Threads as another computer sent them: outside data, so every field is checked and cut. */
export function farThreads(v: unknown): FarThread[] {
  return (Array.isArray(v) ? v : []).slice(0, 40).flatMap((x): FarThread[] => {
    const t = (x ?? {}) as Record<string, unknown>;
    const id = said(t.id, 64);
    if (!/^[\w-]{6,64}$/.test(id)) return [];
    const ends = Number(t.ends);
    return [{ id, title: said(t.title, 120) || 'A thread', project: said(t.project, 80), agent: said(t.agent, 80), status: STATES.find((s) => s === t.status) ?? 'idle', line: said(t.line, 300), updatedAt: Number(t.updatedAt) || 0, yours: t.yours === true, ...(Number.isInteger(ends) && ends >= 0 ? { ends } : {}) }];
  });
}

export const marksOf = (list: FarThread[]): FarMarks => Object.fromEntries(list.filter((t) => t.yours).map((t) => [t.id, { s: t.status, ...(t.ends !== undefined ? { n: t.ends } : {}) }]));

/**
 * What happened to the threads started from here since last time. `before` undefined: the first look at that computer, which
 * is not news. A thread not seen before was started since, so an end it already reached is news: a short job can start and
 * finish between two looks, or while this computer was off.
 */
export function farNews(before: FarMarks | undefined, now: FarThread[]): FarNews[] {
  if (!before) return [];
  return now.flatMap((t): FarNews[] => {
    if (!t.yours) return [];
    const was = before[t.id];
    const tell = (what: FarNews['what']): FarNews[] => [{ id: t.id, title: t.title, what, line: t.line }];
    if (t.status === 'needs') return was?.s === 'needs' ? [] : tell('needs');
    if (t.status === 'done' || t.status === 'failed') return was?.s === t.status && (t.ends === undefined || was.n === undefined || t.ends <= was.n) ? [] : tell(t.status);
    if (t.status === 'idle') return was?.s === 'working' || was?.s === 'needs' ? tell('stopped') : [];
    return [];
  });
}

/** One line for a notification. */
export function farSay(computer: string, n: FarNews): { title: string; body: string } {
  const title = n.what === 'needs' ? `${computer} needs you` : n.what === 'done' ? `${computer} finished` : n.what === 'failed' ? `${computer} stopped with an error` : `${computer} was stopped`;
  return { title, body: n.line && n.what !== 'stopped' ? `${n.title}: ${n.line}` : n.title };
}

/** "ANGLE (NVIDIA, NVIDIA GeForce RTX 3080 (0x00002206) Direct3D11 vs_5_0 ps_5_0, D3D11)" → "NVIDIA GeForce RTX 3080". */
export function cardName(renderer: string): string {
  const inside = /^ANGLE \([^,]*,\s*(.+)\)$/.exec(renderer.trim())?.[1] ?? renderer;
  const name = inside.replace(/^ANGLE Metal Renderer:\s*/i, '').split(/\s*\(0x|\s+Direct3D|\s*,\s*|\/PCIe|\s+OpenGL/i)[0].trim();
  return /swiftshader|basic render|llvmpipe|software/i.test(name) ? '' : name.slice(0, 60);
}
