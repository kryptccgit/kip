// A unified diff, line by line, with each line's number in the old and the new file.
// The Changes panel draws from this, and a comment on a line is filed under those numbers.

export interface DiffRow {
  /** meta: file headers and git's own notes. hunk: an @@ line. add, del, ctx: a line of the file. */
  kind: 'meta' | 'hunk' | 'add' | 'del' | 'ctx';
  /** The line without its +, - or space. meta and hunk rows keep the whole line. */
  text: string;
  /** Its number before the change (del, ctx) and after it (add, ctx). */
  old?: number;
  now?: number;
}

const HUNK = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/;

export function parseDiff(text: string): DiffRow[] {
  const lines = text.replace(/\r\n/g, '\n').split('\n');
  if (lines[lines.length - 1] === '') lines.pop();
  const rows: DiffRow[] = [];
  let old = 0;
  let now = 0;
  // How many old and new lines the hunk still owes. Counting them (rather than trusting the first
  // character alone) keeps a removed line that reads "-- x" from passing for a "--- file" header.
  let oldLeft = 0;
  let nowLeft = 0;
  for (const l of lines) {
    if (oldLeft > 0 || nowLeft > 0) {
      const c = l[0];
      if (c === '+') {
        rows.push({ kind: 'add', text: l.slice(1), now: now++ });
        nowLeft--;
        continue;
      }
      if (c === '-') {
        rows.push({ kind: 'del', text: l.slice(1), old: old++ });
        oldLeft--;
        continue;
      }
      // git may write an empty context line with no leading space.
      if (c === ' ' || l === '') {
        rows.push({ kind: 'ctx', text: l.slice(1), old: old++, now: now++ });
        oldLeft--;
        nowLeft--;
        continue;
      }
      if (c === '\\') {
        rows.push({ kind: 'meta', text: l });
        continue;
      }
      // Anything else: the hunk stopped short (a diff that was cut off).
      oldLeft = 0;
      nowLeft = 0;
    }
    const h = HUNK.exec(l);
    if (h) {
      old = Number(h[1]);
      oldLeft = h[2] === undefined ? 1 : Number(h[2]);
      now = Number(h[3]);
      nowLeft = h[4] === undefined ? 1 : Number(h[4]);
      rows.push({ kind: 'hunk', text: l });
    } else rows.push({ kind: 'meta', text: l });
  }
  return rows;
}

/** Where a comment on this row is filed: the new file's line, or for a removed line the old file's. */
export function anchorOf(r: DiffRow): { side: 'new' | 'old'; line: number } | null {
  if (r.kind === 'add' || r.kind === 'ctx') return r.now === undefined ? null : { side: 'new', line: r.now };
  if (r.kind === 'del') return r.old === undefined ? null : { side: 'old', line: r.old };
  return null;
}

/** How many places a line takes in a monospaced font, about: a tab up to 4 (Tailwind's tab-size), Chinese and the like 2. */
export function cells(text: string): number {
  let n = 0;
  for (const c of text) n += c === '\t' ? 4 - (n % 4) : c > '\u10ff' ? 2 : 1;
  return n;
}
