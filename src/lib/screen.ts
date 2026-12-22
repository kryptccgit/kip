// Streamer mode (settings.screenShare): what the window draws while the person shows their screen to others.
// The switch is read here by plain functions, because dollar figures are written by small helpers all over the
// window; main.tsx sets it and draws the whole page again when it changes, so nothing drawn before stays.

let on = false;
let money = true;
let home = '';

/** Is streamer mode on? */
export const sharing = (): boolean => on;

/** Set from main.tsx only: the switch, whether money is hidden, and the person's home folder as the system names it. */
export function setSharing(v: boolean, homeDir?: string, hideMoney = true): void {
  on = v;
  money = hideMoney;
  if (homeDir !== undefined) home = homeDir;
  document.documentElement.toggleAttribute('data-sharing', v);
}

/** A dollar figure as the window writes it, or dots while sharing. Every money helper returns through this. */
export const cash = (s: string): string => (on && money ? '$•••' : s);

const SPECIAL = new Set(['.', '*', '+', '?', '^', '$', '{', '}', '(', ')', '|', '[', ']', '\\']);
const literal = (s: string): string => [...s].map((c) => (SPECIAL.has(c) ? `\\${c}` : c)).join('');

/**
 * Text with the person's home folder written as ~ while sharing: its last part is usually their name.
 * Either kind of slash, doubled or not (a JSON string doubles them), in any case.
 */
export function tidy(text: string): string {
  if (!on || home.length < 4 || !text) return text;
  const parts = home.split(/[\\/]+/).filter(Boolean);
  if (parts.length < 2) return text;
  const slash = '[\\\\/]+';
  const lead = /^[\\/]/.test(home) ? slash : '';
  return text.replace(new RegExp(lead + parts.map(literal).join(slash), 'gi'), '~');
}
