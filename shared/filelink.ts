// A file reference as agents write them: `src/App.tsx`, `electron/main.ts:120`,
// `C:\work\app\a.ts:12:5`, `docs/notes.md#L40`. Used by the window to decide
// what is worth asking about, and by main to find the file. Whether the file
// exists (and sits inside the thread's folder) is main's answer alone.

export interface FileRef {
  path: string;
  line?: number;
}

const LINE = /(?::(\d{1,7})(?:[:-]\d{1,7})?|#L(\d{1,7})(?:-L?\d{1,7})?)$/;
// No spaces, no quotes, no shell or markup characters: a name an agent would print bare. Letters of any language.
const NAME = /^[\p{L}\p{M}\p{N}_@.+\-\\/~()[\]$,=]+$/u;
// A full path may hold spaces (C:\Users\First Last\..., a project folder with a space in its name): tool inputs
// are full paths, and so may an apostrophe (C:\Users\O'Neil). A relative name with a space is prose more often than a file, so it stays out.
const FULL = /^[\p{L}\p{M}\p{N}_@.+\-\\/~()[\]$,=' ]+$/u;
const EXT = /\.[A-Za-z][A-Za-z0-9]{0,9}$/;

/** The path and line in `text`, or null when it does not read as a file name. */
export function fileRef(text: string): FileRef | null {
  let t = text.trim();
  if (t.length < 3 || t.length > 400 || /^[a-z][a-z0-9+.-]*:\/\//i.test(t) || t.startsWith('//')) return null;
  let line: number | undefined;
  const m = LINE.exec(t);
  if (m) {
    line = Number(m[1] ?? m[2]) || undefined;
    t = t.slice(0, m.index);
  }
  // A Windows drive letter is the one colon a name may hold.
  const drive = /^[A-Za-z]:[\\/]/.test(t);
  const rest = drive ? t.slice(2) : t;
  const full = drive || t.startsWith('/') || t.startsWith('\\\\');
  if (!rest || !(full ? FULL : NAME).test(rest) || rest.startsWith('-') || /\s$/.test(rest)) return null;
  const base = rest.split(/[\\/]/).pop() ?? '';
  if (!base || base === '.' || base === '..') return null;
  // A folder separator or a file ending: `foo` alone, `1.5` and `v2.0` are not names worth asking about.
  if (!/[\\/]/.test(rest) && !EXT.test(base)) return null;
  if (/^\d+(\.\d+)*$/.test(base) || /^v?\d+\.\d+/.test(base)) return null;
  return { path: t, line };
}
