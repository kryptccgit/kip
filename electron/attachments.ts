import { app, net, protocol } from 'electron';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import type { Attachment, OutgoingAttachment } from '../shared/types';
import * as backdrops from './backdrops';
import { SCHEME as WIDGETS } from './widgets';

// Files sent with a message. Images are copied into the app's data folder so the
// transcript can still show them later; other files stay where they are and the
// agent reads them from their path. The window sees the copies through the
// krypt-att: scheme, which serves nothing outside that folder and, under the host
// `backdrops`, the pictures and videos backdrops.ts keeps.

const SCHEME = 'krypt-att';
/** The Messages API takes these image types, up to 5 MB each, counted on the base64 text (about 3.75 MB of file). */
const API_IMAGES = new Set(['image/png', 'image/jpeg', 'image/gif', 'image/webp']);
const API_IMAGE_MAX = 5 * 1024 * 1024;

const MIME: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.bmp': 'image/bmp',
  '.svg': 'image/svg+xml',
  '.pdf': 'application/pdf',
  '.txt': 'text/plain',
  '.md': 'text/markdown',
  '.json': 'application/json',
};

export const mimeOf = (name: string): string => MIME[path.extname(name).toLowerCase()] ?? 'application/octet-stream';

const root = (): string => path.join(app.getPath('userData'), 'data', 'attachments');
const dirOf = (tid: string): string => path.join(root(), tid.replace(/[^\w-]/g, ''));

/** Call before the app is ready. */
export function registerScheme(): void {
  // `stream`: a <video> plays while it loads, and asks for the parts it needs.
  protocol.registerSchemesAsPrivileged([{ scheme: SCHEME, privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true } }, { scheme: WIDGETS, privileges: { standard: true, secure: true } }]);
}

export function handleScheme(): void {
  protocol.handle(SCHEME, (req) => {
    const u = new URL(req.url);
    if (u.host === 'backdrops') return backdrops.serve(req);
    const file = path.resolve(root(), decodeURIComponent(u.pathname).replace(/^\/+/, ''));
    if (!file.startsWith(root() + path.sep) || !fs.existsSync(file)) return new Response('Not found', { status: 404 });
    return net.fetch(pathToFileURL(file).href);
  });
}

/** Where the window can show a stored attachment, or null when it lives outside the app's folder. */
export function urlOf(a: Attachment): string | null {
  const rel = path.relative(root(), a.path);
  if (rel.startsWith('..') || path.isAbsolute(rel)) return null;
  return `${SCHEME}://files/${rel.split(path.sep).map(encodeURIComponent).join('/')}`;
}

const safeName = (n: string): string => n.replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').slice(-80) || 'file';

/** Store what the composer sent: pasted bytes and images get a copy; other files keep their path. */
export function prepare(tid: string, list: OutgoingAttachment[]): Attachment[] {
  const out: Attachment[] = [];
  for (const a of list) {
    const mime = a.mime || mimeOf(a.name);
    const image = mime.startsWith('image/');
    if (a.data != null || (image && a.path)) {
      fs.mkdirSync(dirOf(tid), { recursive: true });
      const dest = path.join(dirOf(tid), `${crypto.randomUUID().slice(0, 8)}-${safeName(a.name)}`);
      if (a.data != null) fs.writeFileSync(dest, Buffer.from(a.data, 'base64'));
      else fs.copyFileSync(a.path!, dest);
      const att: Attachment = { kind: image ? 'image' : 'file', name: a.name, path: dest, mime };
      out.push({ ...att, url: urlOf(att) ?? undefined });
    } else if (a.path && fs.existsSync(a.path)) {
      out.push({ kind: 'file', name: a.name, path: a.path, mime });
    }
  }
  return out;
}

/** An image the model can take inline, as base64; null when it can't (type or size), so it goes as a path. */
export function inlineImage(a: Attachment): { mime: string; data: string } | null {
  if (a.kind !== 'image' || !a.mime || !API_IMAGES.has(a.mime)) return null;
  try {
    if (Math.ceil(fs.statSync(a.path).size / 3) * 4 > API_IMAGE_MAX) return null;
    const buf = fs.readFileSync(a.path);
    return Math.ceil(buf.length / 3) * 4 <= API_IMAGE_MAX ? { mime: a.mime, data: buf.toString('base64') } : null;
  } catch {
    return null;
  }
}

/** The lines a message carries for files the agent should open itself. */
export function pathLines(list: Attachment[]): string {
  if (!list.length) return '';
  return `\n\nAttached files (read them as needed):\n${list.map((a) => `- ${a.path}`).join('\n')}`;
}

export function removeThread(tid: string): void {
  try { fs.rmSync(dirOf(tid), { recursive: true, force: true }); } catch { /* gone */ }
}

export function copyThread(from: string, to: string): void {
  try { if (fs.existsSync(dirOf(from))) fs.cpSync(dirOf(from), dirOf(to), { recursive: true }); } catch { /* best effort */ }
}

/** The same attachment list, pointed at the copy made for a forked thread. */
export function rebase(list: Attachment[] | undefined, from: string, to: string): Attachment[] | undefined {
  return list?.map((a) => {
    if (!a.path.startsWith(dirOf(from) + path.sep)) return a;
    const moved = { ...a, path: path.join(dirOf(to), path.relative(dirOf(from), a.path)) };
    return { ...moved, url: urlOf(moved) ?? undefined };
  });
}

const EXT: Record<string, string> = { 'image/png': '.png', 'image/jpeg': '.jpg', 'image/gif': '.gif', 'image/webp': '.webp' };
/** At most this many pictures from tools are kept per thread; later ones are only counted. */
const TOOL_PICTURES_MAX = 300;

/**
 * A picture a tool handed the model (a screenshot, a page capture), kept so the thread's media strip can show it.
 * Named by its hash, so the same picture is stored once. Only the image types the API takes, 5 MB at most.
 */
export function keepToolPicture(tid: string, mime: string, data: string): Attachment | null {
  const ext = EXT[mime];
  if (!ext || typeof data !== 'string' || !data) return null;
  try {
    const buf = Buffer.from(data, 'base64');
    if (!buf.length || buf.length > API_IMAGE_MAX) return null;
    const dir = path.join(dirOf(tid), 'tools');
    const dest = path.join(dir, crypto.createHash('sha256').update(buf).digest('hex').slice(0, 24) + ext);
    if (!fs.existsSync(dest)) {
      fs.mkdirSync(dir, { recursive: true });
      if (fs.readdirSync(dir).length >= TOOL_PICTURES_MAX) return null;
      fs.writeFileSync(dest, buf);
    }
    const att: Attachment = { kind: 'image', name: path.basename(dest), path: dest, mime };
    return { ...att, url: urlOf(att) ?? undefined };
  } catch {
    return null;
  }
}
