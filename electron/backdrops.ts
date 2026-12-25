import { app } from 'electron';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { BACKDROP_FILE } from '../shared/look';

// Pictures and videos for backdrops and picture widgets. Each is copied into the app's data folder under the hash of
// its contents, so settings hold a name and never a path, and the same file is kept once. What a file is gets read from
// its first bytes: a name or a type somebody sent is never trusted, and an SVG (which can hold script) is never taken.
// The window sees them at krypt-att://backdrops/<name> (handleScheme in attachments.ts).

export type Kind = 'image' | 'video' | 'any';
type Ext = 'png' | 'jpg' | 'webp' | 'gif' | 'avif' | 'mp4' | 'webm';
export interface Kept {
  file?: string;
  video?: boolean;
  error?: string;
}

const MB = 1024 * 1024;
export const PICTURE_MAX = 25 * MB;
export const VIDEO_MAX = 200 * MB;
/** How much of a file is read to tell what it is. */
const HEAD = 4096;
const DAY = 24 * 3600_000;

const MIME: Record<string, string> = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif', avif: 'image/avif', mp4: 'video/mp4', webm: 'video/webm' };

/** What the file dialog offers. */
const PICTURES = ['png', 'jpg', 'jpeg', 'webp', 'gif', 'avif'];
const VIDEOS = ['mp4', 'webm'];
export const FILTERS: Record<Kind, { name: string; extensions: string[] }> = {
  image: { name: 'Pictures', extensions: PICTURES },
  video: { name: 'Videos', extensions: VIDEOS },
  any: { name: 'Pictures and videos', extensions: [...PICTURES, ...VIDEOS] },
};

const data = (): string => path.join(app.getPath('userData'), 'data');
const root = (): string => path.join(data(), 'backdrops');
export const isVideo = (name: string): boolean => /\.(mp4|webm)$/.test(name);
/** Where a kept file is on disk, or null for a name that is not one of ours. */
const pathOf = (name: string): string | null => (BACKDROP_FILE.test(name) ? path.join(root(), name) : null);

const MP4 = /^(isom|iso[2-9a-c]|mp4[12]|avc[1-4]|hvc1|hev1|av01|dash|msdh|MSNV|M4V |M4VH|M4VP|F4V |mmp4)$/;

/** What a file is, from its first bytes. Null: nothing the window can show. */
export function sniff(b: Buffer): Ext | null {
  const at = (from: number, to: number): string => b.toString('latin1', from, to);
  if (b.length < 12) return null;
  if (b.readUInt32BE(0) === 0x89504e47 && b.readUInt32BE(4) === 0x0d0a1a0a) return 'png';
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'jpg';
  if (at(0, 6) === 'GIF87a' || at(0, 6) === 'GIF89a') return 'gif';
  if (at(0, 4) === 'RIFF' && at(8, 12) === 'WEBP') return 'webp';
  // Matroska starts the same way: only WebM plays.
  if (b.readUInt32BE(0) === 0x1a45dfa3) return b.subarray(0, 256).includes('webm') ? 'webm' : null;
  if (at(4, 8) !== 'ftyp') return null;
  const major = at(8, 12);
  const end = Math.min(b.length, b.readUInt32BE(0));
  const also: string[] = [];
  for (let i = 16; i + 4 <= end; i += 4) also.push(at(i, i + 4));
  // An iPhone's HEIC names itself and lists general brands beside it. The first brand decides, AVIF aside.
  if ([major, ...also].some((x) => x === 'avif' || x === 'avis')) return 'avif';
  return MP4.test(major) ? 'mp4' : null;
}

/** Why a file of this type and size is not taken, or null when it is. */
function refuse(ext: Ext | null, size: number, kind: Kind): string | null {
  if (!ext) return kind === 'image' ? 'Kip can\'t show that file. Use a PNG, JPG, WebP, GIF or AVIF.' : kind === 'video' ? 'Kip can\'t play that file. Use an MP4 or WebM.' : 'Kip can\'t show that file. Use a PNG, JPG, WebP, GIF, AVIF, MP4 or WebM.';
  const video = isVideo(`.${ext}`);
  if (video && kind === 'image') return 'That is a video. Pick a picture.';
  if (!video && kind === 'video') return 'That is a picture. Pick a video.';
  const max = video ? VIDEO_MAX : PICTURE_MAX;
  return size > max ? `That ${video ? 'video' : 'picture'} is too big. The most is ${max / MB} MB.` : null;
}

const nameFor = (hash: crypto.Hash, ext: Ext): string => `${hash.digest('hex').slice(0, 32)}.${ext}`;

/** The finished copy takes its name, unless that file is here already: then its date moves, so the cleanup counts it as new. */
async function settle(tmp: string, name: string): Promise<Kept> {
  const dest = path.join(root(), name);
  if (fs.existsSync(dest)) {
    await fs.promises.rm(tmp, { force: true });
    await fs.promises.utimes(dest, new Date(), new Date());
  } else await fs.promises.rename(tmp, dest);
  return { file: name, video: isVideo(name) };
}
const tmpName = async (): Promise<string> => {
  await fs.promises.mkdir(root(), { recursive: true });
  return path.join(root(), `${crypto.randomUUID()}.tmp`);
};
const failed = (e: unknown): Kept => ({ error: `Could not copy that file: ${(e as Error).message}` });

/** Copy a file the person picked. In pieces: a video can be 200 MB. */
export async function keepFile(src: string, kind: Kind): Promise<Kept> {
  let from: fs.promises.FileHandle | undefined;
  let to: fs.promises.FileHandle | undefined;
  let tmp = '';
  try {
    from = await fs.promises.open(src, 'r');
    const st = await from.stat();
    if (!st.isFile()) return { error: 'That is not a file.' };
    const buf = Buffer.alloc(MB);
    let got = (await from.read(buf, 0, HEAD, 0)).bytesRead;
    const ext = sniff(buf.subarray(0, got));
    const no = refuse(ext, st.size, kind);
    if (no || !ext) return { error: no ?? undefined };
    tmp = await tmpName();
    to = await fs.promises.open(tmp, 'wx');
    const hash = crypto.createHash('sha256');
    let size = 0;
    while (got) {
      const piece = buf.subarray(0, got);
      hash.update(piece);
      await to.writeFile(piece);
      size += got;
      // It may still be growing (a recording): the size asked for above is not the last word.
      const late = refuse(ext, size, kind);
      if (late) return { error: late };
      got = (await from.read(buf, 0, buf.length, size)).bytesRead;
    }
    await to.close();
    to = undefined;
    const kept = await settle(tmp, nameFor(hash, ext));
    tmp = '';
    return kept;
  } catch (e) {
    return failed(e);
  } finally {
    await from?.close().catch(() => undefined);
    await to?.close().catch(() => undefined);
    if (tmp) await fs.promises.rm(tmp, { force: true }).catch(() => undefined);
  }
}

/** Keep bytes: a picture dropped into the window, or a file that came inside a profile. */
export async function keepBytes(b: Buffer, kind: Kind): Promise<Kept> {
  const ext = sniff(b);
  const no = refuse(ext, b.length, kind);
  if (no || !ext) return { error: no ?? undefined };
  let tmp = '';
  try {
    tmp = await tmpName();
    await fs.promises.writeFile(tmp, b);
    const kept = await settle(tmp, nameFor(crypto.createHash('sha256').update(b), ext));
    tmp = '';
    return kept;
  } catch (e) {
    return failed(e);
  } finally {
    if (tmp) await fs.promises.rm(tmp, { force: true }).catch(() => undefined);
  }
}

/** A kept file's size, or null when it is not there. */
export function sizeOf(name: string): number | null {
  const file = pathOf(name);
  try {
    return file ? fs.statSync(file).size : null;
  } catch {
    return null;
  }
}
export async function read(name: string): Promise<Buffer | null> {
  const file = pathOf(name);
  return file ? fs.promises.readFile(file).catch(() => null) : null;
}

/**
 * The one range a Range header asks for, last byte included. Null: send the whole file (no header, several ranges, or
 * one that makes no sense, which the standard says to ignore). 'none': it starts past the end.
 */
export function rangeOf(header: string | null, size: number): { start: number; end: number } | 'none' | null {
  const m = /^bytes=(\d*)-(\d*)$/i.exec(header?.trim() ?? '');
  if (!m || (!m[1] && !m[2])) return null;
  if (!m[1]) {
    const last = Number(m[2]);
    return last && size ? { start: Math.max(0, size - last), end: size - 1 } : 'none';
  }
  const start = Number(m[1]);
  if (m[2] && Number(m[2]) < start) return null;
  if (start >= size) return 'none';
  return { start, end: m[2] ? Math.min(Number(m[2]), size - 1) : size - 1 };
}

const PIECE = 256 * 1024;
/** Part of a file, read as it is asked for. A video drops its request at every seek and loop, which must only close the file. */
function piece(h: fs.promises.FileHandle, start: number, end: number): ReadableStream<Uint8Array> {
  let at = start;
  return new ReadableStream<Uint8Array>({
    async pull(c) {
      try {
        const buf = new Uint8Array(Math.min(PIECE, end - at + 1));
        const { bytesRead } = buf.length ? await h.read(buf, 0, buf.length, at) : { bytesRead: 0 };
        at += bytesRead;
        if (bytesRead) c.enqueue(buf.subarray(0, bytesRead));
        if (!bytesRead || at > end) {
          await h.close();
          c.close();
        }
      } catch (e) {
        await h.close().catch(() => undefined);
        // Dropped in the middle of a read: there is nobody left to tell.
        try { c.error(e); } catch { /* closed */ }
      }
    },
    cancel: () => h.close().catch(() => undefined),
  });
}

/** Answer krypt-att://backdrops/<name>. */
export async function serve(req: { url: string; method: string; headers: { get(name: string): string | null } }): Promise<Response> {
  const gone = (): Response => new Response('Not found', { status: 404 });
  let file: string | null = null;
  try {
    file = pathOf(decodeURIComponent(new URL(req.url).pathname).replace(/^\//, ''));
  } catch { /* not an address */ }
  if (!file || (req.method !== 'GET' && req.method !== 'HEAD')) return gone();
  let h: fs.promises.FileHandle;
  try {
    h = await fs.promises.open(file, 'r');
  } catch {
    return gone();
  }
  try {
    const { size } = await h.stat();
    const r = rangeOf(req.headers.get('range'), size);
    const headers: Record<string, string> = {
      'Content-Type': MIME[path.extname(file).slice(1)],
      'Accept-Ranges': 'bytes',
      'X-Content-Type-Options': 'nosniff',
      // The name is the contents' hash: what is behind it never changes.
      'Cache-Control': 'private, max-age=31536000, immutable',
    };
    if (r === 'none') {
      await h.close();
      return new Response(null, { status: 416, headers: { ...headers, 'Content-Range': `bytes */${size}` } });
    }
    const { start, end } = r ?? { start: 0, end: size - 1 };
    headers['Content-Length'] = String(end - start + 1);
    if (r) headers['Content-Range'] = `bytes ${start}-${end}/${size}`;
    if (req.method === 'HEAD') await h.close();
    return new Response(req.method === 'HEAD' ? null : piece(h, start, end), { status: r ? 206 : 200, headers });
  } catch {
    await h.close().catch(() => undefined);
    return gone();
  }
}

/**
 * At start: delete copies no profile uses. Only then, because until the app closes a deleted profile or picture can be
 * put back with undo. Files under a day old stay, and so does everything named in the last backup of the settings. After
 * settings that could not be read nothing is deleted for a month, so whoever mends the broken file still has the pictures.
 */
export async function sweep(used: Set<string>, now = Date.now()): Promise<number> {
  let gone = 0;
  try {
    const names = await fs.promises.readdir(root());
    if (!names.length) return 0;
    const beside = await fs.promises.readdir(data());
    if (beside.some((f) => now - Number(/^index\.json\.corrupt-(\d+)$/.exec(f)?.[1] ?? -Infinity) < 30 * DAY)) return 0;
    const bak = beside.includes('index.json.bak') ? await fs.promises.readFile(path.join(data(), 'index.json.bak'), 'utf8') : '';
    for (const n of names) {
      if (used.has(n) || !(BACKDROP_FILE.test(n) || n.endsWith('.tmp')) || bak.includes(n)) continue;
      const file = path.join(root(), n);
      try {
        if (now - (await fs.promises.stat(file)).mtimeMs < DAY) continue;
        await fs.promises.rm(file, { force: true });
        gone++;
      } catch { /* held by another program: the next start tries again */ }
    }
  } catch {
    // No folder yet, or no reading it: nothing is deleted.
  }
  return gone;
}
