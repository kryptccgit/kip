/**
 * The app tool an agent's call means, as Claude Code writes it (mcp__crew__brain), or null. Codex sends the server and
 * the tool in the input ("crew: brain" as its title), others join them (crew_brain, mcp__crew__brain, crew__brain).
 * Never a call that carries a command or edits files: its title is then the agent's own words.
 */
export function appToolOf(t: { name: string; title?: string; input: Record<string, unknown>; diffs?: unknown[] }, known: string[]): string | null {
  const i = t.input;
  if (t.diffs?.length || ['command', 'cmd', 'script', 'file_path', 'path', 'abs_path'].some((k) => i[k] !== undefined)) return null;
  const server = i.server ?? i.serverName;
  const tool = i.tool ?? i.toolName;
  if (typeof server === 'string' && typeof tool === 'string') return known.find((k) => k === `mcp__${server}__${tool}`) ?? null;
  // A server that is named, and is not one of ours, is not asked about by its title.
  if (server !== undefined) return null;
  const plain = (s: string): string => s.trim().replace(/^mcp__/, '').replace(/: |__|\/|\./, '_');
  const said = [t.name, t.title ?? ''].map(plain);
  return known.find((k) => said.includes(plain(k))) ?? null;
}

/**
 * The app's own tools that are meant to be called again with the same input: scrolling on, pressing Tab, waiting for a
 * slow program, another look at the screen. The loop guard gives them more room.
 */
export const REPEATED = [
  ...['scroll', 'press_key', 'back', 'screenshot'].map((t) => `mcp__chrome__${t}`),
  ...['scroll', 'key', 'wait', 'screenshot', 'parts', 'look'].map((t) => `mcp__desktop__${t}`),
  ...['key', 'swipe', 'screenshot'].map((t) => `mcp__android__${t}`),
  'mcp__iphone__screenshot',
  'mcp__preview__screenshot',
];

/**
 * What the loop guard compares for an ACP agent's call, or null when there is nothing to tell it from another. Asked once
 * a call is over: agents fill a call in as it goes. OpenCode opens every command as "bash" with no input and the project
 * folder as its place, and five different commands looked like one made five times (real OpenCode, 2026-12-21); Codex
 * sends an edit with only its diff (2026-12-19).
 */
export function callSign(c: { title?: string; kind?: string; input?: Record<string, unknown>; diffs?: Array<{ path: string; oldText?: string | null; newText: string }>; where?: string[] }): Record<string, unknown> | null {
  if (c.input && Object.keys(c.input).length) return c.input;
  if (c.diffs?.length) return { diffs: c.diffs.map((d) => [d.path, d.oldText?.length ?? -1, d.newText.length, d.newText.slice(0, 200)]) };
  // A title that names the work ("Run npm test") tells calls apart; the one put on every edit, move or delete does not.
  const says = !!c.title && !['edit', 'delete', 'move'].includes(c.kind ?? '') && /\s|[./\\]/.test(c.title.trim());
  return says ? { title: c.title, where: c.where ?? [] } : null;
}

/**
 * What an ACP agent asks to do to files, with their names in it. Codex titles every edit "Edit files" and puts the names
 * in the diff alone, so its card, the island and the phone asked about no file in particular. A title that names them
 * all already, and a call about no file, stay as they are. Inside `cwd` a name is relative to it; one outside it is whole.
 */
export function fileTitle(title: string | undefined, kind: string | undefined, paths: string[], cwd = ''): string | undefined {
  const verb = kind === 'edit' ? 'Edit' : kind === 'delete' ? 'Delete' : kind === 'move' ? 'Move' : '';
  const slashed = (p: string): string => p.replace(/\\/g, '/');
  // Windows alone writes a drive letter, and there the case of a name says nothing.
  const flat = (p: string): string => (/^[a-z]:/i.test(p) ? slashed(p).toLowerCase() : slashed(p));
  const all = [...new Set(paths.filter(Boolean))];
  if (!verb || !all.length || all.every((p) => title?.includes(slashed(p).split('/').pop()!))) return title;
  const root = cwd ? `${flat(cwd).replace(/\/+$/, '')}/` : '';
  const short = [...new Set(all.map((p) => (root && flat(p).startsWith(root) ? slashed(p).slice(root.length) : p)))];
  const names = `${short.slice(0, 3).join(', ')}${short.length > 3 ? ` and ${short.length - 3} more` : ''}`;
  // A title of its own words keeps them; one that only says what kind of call it is does not.
  return !title || /^(edit|write|create|update|change|apply|delete|remove|move|rename)?(ing)?\s*(the\s+)?(files?|patch|changes?|edits?)?$/i.test(title.trim()) ? `${verb} ${names}` : `${title}: ${names}`;
}

/**
 * An agent's failure in its own words. Many answer "Internal error" and put the reason in `data` (Qwen Code: "401 Your
 * authentication token is invalid", 2026-12-21): the person needs the reason, and so does failover to see a limit.
 */
export function agentError(e: unknown): string {
  const x = e as { message?: unknown; data?: unknown } | null;
  const said = typeof x?.message === 'string' && x.message ? x.message : String(e);
  const d = x?.data as Record<string, unknown> | string | undefined;
  const pick = (v: unknown): string => (typeof v === 'string' ? v : v && typeof v === 'object' ? pick((v as Record<string, unknown>).message) : '');
  const why = (typeof d === 'string' ? d : d && typeof d === 'object' ? pick(d.details) || pick(d.message) || pick(d.error) : '').replace(/\s+/g, ' ').trim().slice(0, 500);
  if (!why || said.includes(why)) return said;
  return /^(internal error|server error|unknown error|error)\.?$/i.test(said.trim()) ? why : `${said.replace(/[.:]?\s*$/, '')}: ${why}`;
}
