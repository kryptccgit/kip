// Web addresses in a line of terminal output (TerminalPanel.tsx). Terminal output is outside text: nothing here
// opens anything, it only says where an address starts and ends and whether it is on this computer.

export interface TermLink {
  /** Index of the first character, and of the one after the last. */
  start: number;
  end: number;
  url: string;
}

const ADDR = /https?:\/\/[^\s"'<>`\u2500-\u257f]+/g;

/** Every http(s) address in the text, without the punctuation a sentence or a bracket leaves after it. */
export function linksIn(text: string): TermLink[] {
  const out: TermLink[] = [];
  for (const m of text.matchAll(ADDR)) {
    let url = m[0];
    for (;;) {
      const last = url[url.length - 1];
      if (/[.,;:!?]/.test(last)) url = url.slice(0, -1);
      // A closing bracket is the address's own only when it opened one: "(see http://x/a)" against "/wiki/A_(b)".
      else if (last === ')' && (url.match(/\(/g)?.length ?? 0) < (url.match(/\)/g)?.length ?? 0)) url = url.slice(0, -1);
      else if (last === ']' && !url.slice(0, -1).includes('[')) url = url.slice(0, -1);
      else if (last === '}' && !url.includes('{')) url = url.slice(0, -1);
      else break;
    }
    if (!/^https?:\/\/[^/?#]/.test(url)) continue;
    out.push({ start: m.index, end: m.index + url.length, url });
  }
  return out;
}

/**
 * The address as the preview takes it when it names this computer, else null. A dev server printed as 0.0.0.0 or
 * [::] listens everywhere and is reached at localhost.
 */
export function localUrl(url: string): string | null {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return null;
  }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
  if (u.username || u.password) return null;
  const h = u.hostname.toLowerCase();
  if (h === '0.0.0.0' || h === '[::]') u.hostname = 'localhost';
  else if (!(h === 'localhost' || h.endsWith('.localhost') || /^127(\.\d{1,3}){3}$/.test(h) || h === '[::1]')) return null;
  return u.toString();
}

