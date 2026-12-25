import fs from 'node:fs';
import { BACKDROP_FILE, cleanBackdrop, type Backdrop } from '../shared/look';
import { cleanProfile, filesUsed, type Profile, type ProfileOp, type Widget } from '../shared/profile';
import * as backdrops from './backdrops';

// Profiles as files, and the check on what the window asks of the list (the operations themselves: shared/profile.ts).
// A profile file is JSON: {kipProfile: 1, app, profile, files: {name: base64}}. It may come from anybody, so on the way
// in every file is looked at again and gets a name from its own contents, and custom CSS arrives switched off. On the
// way out, what the person wrote for themselves stays home.

const MB = 1024 * 1024;
/** Pictures and videos inside one profile file, before base64 makes them a third bigger. */
export const INSIDE_MAX = 40 * MB;
export const PROFILE_FILE_MAX = 80 * MB;

const text = (v: unknown): v is string => typeof v === 'string';

/** An operation as the window may send it, or null. */
export function cleanOp(raw: unknown): ProfileOp | null {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const { id, name } = r;
  switch (r.op) {
    case 'use':
    case 'remove':
      return text(id) ? { op: r.op, id } : null;
    case 'add':
      return text(name) ? { op: 'add', name, ...(r.from && typeof r.from === 'object' ? { from: r.from } : {}) } : null;
    case 'copy':
      return text(id) ? { op: 'copy', id, ...(text(name) ? { name } : {}) } : null;
    case 'name': {
      const b = r.badge;
      return text(id) && text(name) ? { op: 'name', id, name, ...(Array.isArray(b) && b.length === 2 && b.every(text) ? { badge: [b[0], b[1]] as [string, string] } : {}) } : null;
    }
    case 'move':
      return text(id) && typeof r.to === 'number' && Number.isFinite(r.to) ? { op: 'move', id, to: r.to } : null;
    case 'reset':
      return { op: 'reset' };
    default:
      return null;
  }
}

/** Every widget and backdrop of a profile through a change of its own. The profile passed in stays as it is. */
function mapped(p: Profile, bg: (b: Backdrop) => Backdrop, widget: (w: Widget) => Widget): Profile {
  return {
    ...p,
    look: { ...p.look, ...Object.fromEntries((['bg', 'threadBg', 'barBg'] as const).flatMap((k) => (p.look[k] ? [[k, bg(p.look[k]!)]] : []))) },
    homes: { ...p.homes, list: p.homes.list.map((h) => ({ ...h, ...(h.bg ? { bg: bg(h.bg) } : {}), widgets: h.widgets.map(widget) })) },
  };
}

/** What a person fills in for themselves, by widget, and what it is in a copy for others. */
const OWN: Partial<Record<Widget['type'], (o: Widget['opts']) => Widget['opts']>> = {
  note: (o) => (o.text ? { ...o, text: '' } : o),
  todo: (o) => ((o.items as string[]).length ? { ...o, items: [] } : o),
  // Written code goes along, what the person put in it does not, and nobody is online by another person's yes.
  made: (o) => (o.data || o.online ? { ...o, data: '', online: false } : o),
  links: (o) => ((o.items as string[]).length ? { ...o, items: [] } : o),
  // A project's id means nothing on another computer, and a list set to it would stay empty.
  threads: (o) => (o.project ? { ...o, project: '', which: 'recent' } : o),
};

/** The copy of a profile that goes into a file. `left`: something of the person's own was taken out. */
export function forFile(p: Profile): { profile: Profile; left: boolean } {
  let left = false;
  const profile = mapped(
    p,
    (b) => {
      // A backdrop keeps its last picture after a switch to a colour. Nobody would know it goes along.
      if (b.kind === 'image' || b.kind === 'video') return b;
      const { file: _file, ...rest } = b;
      return rest;
    },
    (w) => {
      const opts = OWN[w.type]?.(w.opts) ?? w.opts;
      if (opts !== w.opts) left = true;
      return { ...w, opts };
    },
  );
  return { profile, left };
}

/** Which files go in: pictures before videos, the smaller first, while they fit. */
export function packing(files: Array<{ name: string; size: number }>, max = INSIDE_MAX): { take: string[]; out: string[] } {
  const video = (n: string): number => (backdrops.isVideo(n) ? 1 : 0);
  const take: string[] = [];
  const out: string[] = [];
  let sum = 0;
  for (const f of [...files].sort((a, b) => video(a.name) - video(b.name) || a.size - b.size)) {
    if (sum + f.size > max) out.push(f.name);
    else {
      take.push(f.name);
      sum += f.size;
    }
  }
  return { take, out };
}

/** "2 pictures", "1 video", "1 picture and 1 video". */
function count(names: string[]): string {
  const v = names.filter(backdrops.isVideo).length;
  const say = (n: number, what: string): string => (n ? `${n} ${what}${n === 1 ? '' : 's'}` : '');
  return [say(names.length - v, 'picture'), say(v, 'video')].filter(Boolean).join(' and ');
}

export const fileName = (p: Profile): string => `${p.name.replace(/[<>:"/\\|?*\x00-\x1f]/g, ' ').replace(/\s+/g, ' ').replace(/[. ]+$/, '').trim() || 'Profile'}.kip-profile`;

/** A profile as the text of a file, and what to tell the person about it. */
export async function write(p: Profile, version: string): Promise<{ body: string; note?: string }> {
  const { profile, left } = forFile(p);
  const have = [...filesUsed([profile])].map((name) => ({ name, size: backdrops.sizeOf(name) })).filter((f): f is { name: string; size: number } => f.size !== null);
  const { take, out } = packing(have);
  const files: Record<string, string> = {};
  for (const name of take) {
    const b = await backdrops.read(name);
    if (b) files[name] = b.toString('base64');
  }
  const note = [
    left ? 'Your notes, to-dos, links and picked projects are not in the file.' : '',
    out.length ? `${count(out)} did not fit and ${out.length === 1 ? 'is' : 'are'} not in the file. It holds ${INSIDE_MAX / MB} MB.` : '',
  ].filter(Boolean).join(' ');
  return { body: JSON.stringify({ kipProfile: 1, app: version, profile, files }), ...(note ? { note } : {}) };
}

/** A profile file's text, or a sentence saying why it is not one. */
export function parse(body: string): { profile: Profile; files: Record<string, unknown> } | string {
  let raw: unknown;
  try {
    raw = JSON.parse(body.replace(/^\uFEFF/, ''));
  } catch {
    return 'That is not a profile file, or it is damaged.';
  }
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  if (typeof r.kipProfile === 'number' && r.kipProfile > 1) return 'That profile was made by a newer Kip Agent. Update Kip first.';
  if (r.kipProfile !== 1 || !r.profile || typeof r.profile !== 'object') return 'That is not a Kip Agent profile.';
  const profile = cleanProfile(r.profile);
  // Nor is a widget online because its maker allowed it.
  const offline = mapped(profile, (b) => b, (w) => (w.type === 'made' ? { ...w, opts: { ...w.opts, online: false } } : w));
  return { profile: { ...offline, css: { ...profile.css, on: false } }, files: (r.files && typeof r.files === 'object' ? r.files : {}) as Record<string, unknown> };
}

/** The names a file came with, turned into the names its contents got here. What did not come along is taken out. */
export function renamed(p: Profile, names: Map<string, string>): Profile {
  return mapped(
    p,
    (b) => {
      const { file: was, ...rest } = b;
      const file = was && names.get(was);
      const kind = b.kind !== 'image' && b.kind !== 'video' ? b.kind : !file ? 'plain' : backdrops.isVideo(file) ? 'video' : 'image';
      return cleanBackdrop({ ...rest, kind, ...(file ? { file } : {}) });
    },
    (w) => {
      if (w.type !== 'image' || !w.opts.file) return w;
      const file = names.get(String(w.opts.file));
      return { ...w, opts: { ...w.opts, file: file && !backdrops.isVideo(file) ? file : '' } };
    },
  );
}

/** Read a profile file: its pictures and videos are kept here, and the profile points at them. Not added to the list yet. */
export async function read(file: string): Promise<{ profile: Profile; note?: string } | string> {
  let body: string;
  try {
    if ((await fs.promises.stat(file)).size > PROFILE_FILE_MAX) return `That file is too big for a profile. The most is ${PROFILE_FILE_MAX / MB} MB.`;
    body = await fs.promises.readFile(file, 'utf8');
  } catch (e) {
    return `Could not read that file: ${(e as Error).message}`;
  }
  const got = parse(body);
  if (typeof got === 'string') return got;
  const names = new Map<string, string>();
  const lost: string[] = [];
  for (const name of filesUsed([got.profile])) {
    const b64 = BACKDROP_FILE.test(name) && Object.prototype.hasOwnProperty.call(got.files, name) ? got.files[name] : null;
    const kept = text(b64) ? await backdrops.keepBytes(Buffer.from(b64, 'base64'), 'any') : {};
    if (kept.file) names.set(name, kept.file);
    else lost.push(name);
  }
  const note = lost.length ? `${count(lost)} did not come with this profile.` : '';
  return { profile: renamed(got.profile, names), ...(note ? { note } : {}) };
}
