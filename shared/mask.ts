// Streamer mode: what in a text could tell strangers who the person is, and dots of the same length in its place, so
// columns in the terminal stay where they are. Pure; the window applies it to everything it draws (src/lib/mask.ts).

/** Names that say nothing about anybody, or are the app's own: hiding them would only make the screen unreadable. */
const COMMON = new Set(['user', 'users', 'admin', 'administrator', 'home', 'root', 'owner', 'guest', 'test', 'desktop', 'laptop', 'public', 'default', 'shared', 'localhost', 'kip', 'krypt', 'agent', 'kip agent']);
export const namesOf = (list: Array<string | null | undefined>): string[] =>
  [...new Set(list.map((s) => String(s ?? '').trim()).filter((s) => s.length >= 3 && s.length <= 80 && !COMMON.has(s.toLowerCase())))].sort((a, b) => b.length - a.length);
/** The person's own list, as typed: commas or lines. */
export const listed = (s: string | undefined): string[] => String(s ?? '').split(/[,\n]/).map((x) => x.trim()).filter((x) => x.length >= 2);

const literal = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const IP = '(?:25[0-5]|2[0-4]\\d|1?\\d?\\d)';
const ALWAYS: Array<{ re: RegExp; group?: number; keep?: RegExp }> = [
  { re: /[\p{L}\p{N}._%+-]+@[\p{L}\p{N}-]+(?:\.[\p{L}\p{N}-]+)+/giu, keep: /^(?:git@|noreply@)/i },
  // The folder of any person on Windows, a Mac or Linux.
  { re: /(?:[\\/]+users[\\/]+|(?<![\p{L}\p{N}._~-])\/home\/)([^\\/\s"'`<>|:*?()[\]]+)/giu, group: 1, keep: /^(?:public|shared|default)$/i },
  { re: new RegExp(`(?<![\\d.])${IP}(?:\\.${IP}){3}(?![\\d.])`, 'g'), keep: /^(?:127\.|0\.0\.0\.0|255\.)/ },
  { re: /(?<![0-9a-f:])(?:[0-9a-f]{2}[:-]){5}[0-9a-f]{2}(?![0-9a-f:-])/gi },
  { re: /(?<![0-9a-f:])(?:[0-9a-f]{1,4}:){4,7}[0-9a-f]{1,4}(?![0-9a-f:])|\bfe80:[0-9a-f:]+/gi },
  { re: /(?<![\p{L}\p{N}+])\+\d{1,3}[ .-]?\(?\d{2,4}\)?(?:[ .-]?\d{2,4}){2,3}(?!\d)/gu },
  // Keys and tokens.
  { re: /\b(?:sk|pk|rk|gsk|xai|nvapi|hf|kpsk|kbsk|kpwhsec|whsec|glpat|github_pat|gh[opsur]|xox[abprs]|tskey|csk|fw)[-_][A-Za-z0-9_-]{12,}/g },
  { re: /\bAKIA[0-9A-Z]{16}\b|\bAIza[0-9A-Za-z_-]{20,}|\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{5,}/g },
];

export type Find = (text: string) => Array<[number, number]>;
/** Where a text names the person, given their names. */
export function finder(names: string[], own: string[] = []): Find {
  const words = [...new Set([...names, ...own])].sort((a, b) => b.length - a.length);
  const re = words.length ? new RegExp(`(?<![\\p{L}\\p{N}])(?:${words.map((w) => literal(w).replace(/\s+/g, '\\s+')).join('|')})(?![\\p{L}\\p{N}])`, 'giu') : null;
  return (text) => {
    const out: Array<[number, number]> = [];
    if (text.length < 2) return out;
    if (re) for (const m of text.matchAll(re)) out.push([m.index, m.index + m[0].length]);
    for (const a of ALWAYS)
      for (const m of text.matchAll(a.re)) {
        const s = a.group ? m[a.group] : m[0];
        if (!s || a.keep?.test(s) || /^•+$/.test(s)) continue;
        const at = m.index + (a.group ? m[0].length - s.length : 0);
        out.push([at, at + s.length]);
      }
    return out;
  };
}
/** The text with those places as dots. Line breaks and spaces stay. */
export function dots(text: string, at: Array<[number, number]>): string {
  if (!at.length) return text;
  const c = text.split('');
  for (const [a, b] of at) for (let i = Math.max(0, a); i < Math.min(c.length, b); i++) if (!/\s/.test(c[i])) c[i] = '•';
  return c.join('');
}
/**
 * Texts that stand side by side (a terminal row in several colours, the rows of a wrapped path), each with what is to be
 * hidden in it: looked at alone, joined within a row, and joined over all rows, so no way of cutting a name up shows it.
 */
export function maskParts(rows: string[][], find: Find): string[][] {
  const flat = rows.flat();
  const starts: number[] = [];
  let n = 0;
  for (const t of flat) (starts.push(n), (n += t.length));
  const hits: Array<[number, number]> = find(flat.join(''));
  let k = 0;
  for (const r of rows) {
    if (r.length > 1) for (const [a, b] of find(r.join(''))) hits.push([a + starts[k], b + starts[k]]);
    for (const t of r) {
      for (const [a, b] of find(t)) hits.push([a + starts[k], b + starts[k]]);
      k++;
    }
  }
  if (!hits.length) return rows;
  k = 0;
  return rows.map((r) => r.map((t) => dots(t, hits.map(([a, b]): [number, number] => [a - starts[k], b - starts[k]])) + (k++, '')));
}
