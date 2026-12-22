import { inflateRawSync } from 'node:zlib';

// Reads a zip somebody else made (a GitHub download, a shared plugin). Its list is read first and a file is unpacked only
// when it is asked for, to a set size at most, so a zip made to blow up can't. Links, encrypted files and paths that lead
// out of it are not listed.

const MAX_ENTRIES = 30_000;

export interface Unzipped {
  names: string[];
  size(name: string): number;
  read(name: string): Buffer;
  /** GitHub writes the commit here. */
  comment: string;
}

export function unzip(b: Buffer, maxFile = 5_000_000): Unzipped {
  let end = -1;
  for (let i = b.length - 22; i >= Math.max(0, b.length - 65_600); i--)
    if (b.readUInt32LE(i) === 0x06054b50) {
      end = i;
      break;
    }
  if (end < 0) throw new Error('That is not a zip file.');
  const count = b.readUInt16LE(end + 10);
  let at = b.readUInt32LE(end + 16);
  if (count > MAX_ENTRIES || count === 0xffff || at === 0xffffffff) throw new Error('That zip has too many files in it.');
  const files = new Map<string, { at: number; packed: number; size: number; how: number }>();
  for (let i = 0; i < count; i++) {
    if (at + 46 > b.length || b.readUInt32LE(at) !== 0x02014b50) throw new Error('That zip is damaged.');
    const flags = b.readUInt16LE(at + 8);
    const how = b.readUInt16LE(at + 10);
    const packed = b.readUInt32LE(at + 20);
    const size = b.readUInt32LE(at + 24);
    const n = b.readUInt16LE(at + 28);
    const mode = b.readUInt32LE(at + 38) >>> 16;
    const from = b.readUInt32LE(at + 42);
    const name = b.toString('utf8', at + 46, at + 46 + n);
    at += 46 + n + b.readUInt16LE(at + 30) + b.readUInt16LE(at + 32);
    const parts = name.split('/');
    if (name.endsWith('/') || flags & 1 || (how !== 0 && how !== 8) || (mode & 0xf000) === 0xa000) continue;
    if (parts.some((p) => !p || p === '.' || p === '..' || /[\\:*?"<>|\x00-\x1f]|[. ]$/.test(p))) continue;
    files.set(name, { at: from, packed, size, how });
  }
  const read = (name: string): Buffer => {
    const f = files.get(name);
    if (!f) throw new Error(`${name} is not in it.`);
    if (f.size > maxFile) throw new Error(`${name} is too large.`);
    if (f.at + 30 > b.length || b.readUInt32LE(f.at) !== 0x04034b50) throw new Error('That zip is damaged.');
    const start = f.at + 30 + b.readUInt16LE(f.at + 26) + b.readUInt16LE(f.at + 28);
    const raw = b.subarray(start, start + f.packed);
    return f.how ? inflateRawSync(raw, { maxOutputLength: maxFile }) : Buffer.from(raw.subarray(0, maxFile));
  };
  return { names: [...files.keys()], size: (n) => files.get(n)?.size ?? 0, read, comment: b.toString('utf8', end + 22, end + 22 + b.readUInt16LE(end + 20)) };
}
