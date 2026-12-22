import type { Plate, PlateBrief, PlateFile } from './types';

// Boilerplate: a plate is what a job starts with. Text for the message box of a new thread, and, when it has any,
// files for the project's folder. An agent (shared/templates.ts) is who does the work; the two can be paired.
// A plate is the person's own words: it goes into their message, never into the system prompt or the tool list.

export const PLATE_KIND = 'krypt-agent-boilerplate';
export const PLATE_LIMITS = {
  name: 60,
  about: 200,
  /** Characters of opening message. */
  body: 100_000,
  files: 40,
  /** Characters in one file. */
  fileText: 200_000,
  path: 200,
  /** Characters in one plate, message and files together. */
  total: 1_000_000,
  many: 100,
  /** Characters in every plate together. */
  all: 20_000_000,
  /** A shared plate's file. */
  share: 1_500_000,
  blanks: 24,
  blank: 4000,
};
/** From here a plate's opening message is called large: every step of a thread reads it again. */
export const PLATE_WARN_TOKENS = 8000;
export const tokensOf = (text: string): number => Math.ceil(text.length / 4);

const line = (v: unknown, max: number): string => (typeof v === 'string' ? v.replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max) : '');
const prose = (v: unknown, max: number): string =>
  typeof v === 'string'
    ? v
        .replace(/\r\n?/g, '\n')
        .replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, '')
        .slice(0, max)
    : '';

const RESERVED = /^(con|prn|aux|nul|com\d|lpt\d)(\..*)?$/i;
// Other names that reach `.git`, the way git's own protectNTFS and protectHFS see them: the 8.3 short name
// (`GIT~1`, or `GI` plus a hash when names collide), and on a Mac `.git` with characters the file system ignores.
const IGNORED = /[\u200b-\u200f\u202a-\u202e\u2060-\u206f\ufeff]/g;
const isGit = (s: string): boolean => {
  const n = s.replace(IGNORED, '').toLowerCase();
  return n === '.git' || /^git~\d+$/.test(n) || /^gi[0-9a-f]{4}~\d+$/.test(n);
};

/**
 * Where a plate's file goes, as a path inside the folder: forward slashes, no way out of the folder, nothing a
 * file system would refuse. Null when it is not one. Nothing under `.git` either: a file there can be a program
 * git runs, and a plate may come from someone else.
 */
export function cleanPath(v: unknown): string | null {
  if (typeof v !== 'string') return null;
  const p = v.trim().replace(/\\/g, '/').replace(/^\.\//, '');
  if (!p || p.length > PLATE_LIMITS.path || p.startsWith('/') || /^[a-zA-Z]:/.test(p) || /[\u0000-\u001f<>:"|?*]/.test(p)) return null;
  const parts = p.split('/');
  for (const s of parts) {
    if (!s || s === '.' || s === '..' || /[. ]$/.test(s) || RESERVED.test(s)) return null;
  }
  if (parts.some(isGit)) return null;
  return parts.join('/');
}

/** A plate as the app keeps it. `imported`: it came from outside, so it gets no id and no agent of this install. */
export function cleanPlate(raw: unknown, opts: { imported?: boolean } = {}): Plate | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>;
  const name = line(r.name, PLATE_LIMITS.name);
  if (!name) return null;
  const id = !opts.imported && typeof r.id === 'string' && /^[a-z0-9-]{4,40}$/.test(r.id) ? r.id : '';
  const about = line(r.about, PLATE_LIMITS.about);
  const body = prose(r.body, PLATE_LIMITS.body).trim();
  const files: PlateFile[] = [];
  const seen = new Set<string>();
  let room = PLATE_LIMITS.total - body.length;
  for (const f of Array.isArray(r.files) ? r.files : []) {
    if (files.length >= PLATE_LIMITS.files) break;
    const p = cleanPath((f as PlateFile | null)?.path);
    const text = prose((f as PlateFile | null)?.text, PLATE_LIMITS.fileText);
    // A plate holds text with blanks in its paths too: a name with a blank is checked again once it is filled.
    const key = p?.toLowerCase();
    if (!p || !key || seen.has(key) || text.length > room) continue;
    seen.add(key);
    room -= text.length;
    files.push({ path: p, text });
  }
  const agent = !opts.imported && typeof r.agent === 'string' && /^[a-z0-9-]{4,40}$/.test(r.agent) ? r.agent : '';
  const from = line(r.from, 120);
  return {
    id,
    name,
    body,
    ...(about ? { about } : {}),
    ...(files.length ? { files } : {}),
    ...(agent ? { agent } : {}),
    ...(from && !opts.imported ? { from } : {}),
  };
}

/** How many characters a plate holds. */
export const sizeOf = (p: Plate): number => p.body.length + (p.files ?? []).reduce((a, f) => a + f.text.length + f.path.length, 0);

export const briefOf = (p: Plate): PlateBrief => ({
  id: p.id,
  name: p.name,
  ...(p.about ? { about: p.about } : {}),
  ...(p.from ? { from: p.from } : {}),
  ...(p.agent ? { agent: p.agent } : {}),
  tokens: tokensOf(p.body),
  files: (p.files ?? []).length,
  blanks: blanksOf(p),
});

// A blank is {{name}}: a letter first, then letters, digits, spaces, dots and dashes. One written as ${{ ... }}
// is left alone (that is a workflow file's own syntax), and a blank the person leaves empty stays as written.
const BLANK = /(\$?)\{\{\s*([A-Za-z][\w .-]{0,39}?)\s*\}\}/g;
const key = (name: string): string => name.trim().toLowerCase();

/** The blanks of a plate, in the order they first appear: the message, then each file's name and text. */
export function blanksOf(p: Plate): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  const scan = (text: string): void => {
    for (const m of text.matchAll(BLANK)) {
      if (m[1] || seen.has(key(m[2])) || out.length >= PLATE_LIMITS.blanks) continue;
      seen.add(key(m[2]));
      out.push(m[2].trim());
    }
  };
  scan(p.body);
  for (const f of p.files ?? []) {
    scan(f.path);
    scan(f.text);
  }
  return out;
}

/** Put what the person typed into the blanks. An empty answer leaves that blank as it was written. */
export function fill(text: string, values: Record<string, string>): string {
  const by = new Map(Object.entries(values).map(([k, v]) => [key(k), String(v ?? '').slice(0, PLATE_LIMITS.blank)]));
  return text.replace(BLANK, (all, dollar: string, name: string) => {
    const v = by.get(key(name));
    return dollar || !v ? all : v;
  });
}

/** The text to hand to someone: no id, no agent of this install, nothing about where it came from. */
export function exportPlate(p: Plate): string {
  return JSON.stringify({ kind: PLATE_KIND, version: 1, name: p.name, ...(p.about ? { about: p.about } : {}), body: p.body, ...(p.files?.length ? { files: p.files } : {}) }, null, 2) + '\n';
}

export interface ParsedPlate {
  plate?: Plate;
  /** What was changed or left out on the way in, for the person to read before adding it. */
  notes: string[];
  error?: string;
}

/** Someone else's plate, from a file or pasted text (a ```json fence around it is fine). */
export function parsePlate(input: string): ParsedPlate {
  const notes: string[] = [];
  if (typeof input !== 'string' || !input.trim()) return { notes, error: 'Nothing to read.' };
  if (input.length > PLATE_LIMITS.share) return { notes, error: 'That is too large to be a plate.' };
  let text = input.trim();
  const fenced = /^```[a-z]*\s*\n([\s\S]*?)\n```$/i.exec(text);
  if (fenced) text = fenced[1].trim();
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return { notes, error: 'That is not a plate: it does not read as JSON.' };
  }
  const r = raw as { kind?: unknown; files?: unknown } | null;
  if (!r || typeof r !== 'object' || r.kind !== PLATE_KIND) return { notes, error: 'That is not a Kip Agent plate.' };
  const plate = cleanPlate(raw, { imported: true });
  if (!plate) return { notes, error: 'That plate has no name.' };
  const asked = Array.isArray(r.files) ? r.files.length : 0;
  const kept = plate.files?.length ?? 0;
  if (asked > kept) notes.push(`${asked - kept} of its ${asked} files were left out: a path that leaves the folder or sits under .git, a repeat, or more than a plate may hold.`);
  return { plate, notes };
}
