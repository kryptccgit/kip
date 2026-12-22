// Small decisions of runner.ts with no state and no window, so tests can run them.
import { words } from '../shared/plain';
import type { Item, PermissionMode } from '../shared/types';

/** Claude Code's name for a failed request, in words a person can act on. The name itself goes to the log. */
export function apiError(code: string): string {
  const said: Record<string, string> = {
    overloaded: 'The AI service is having trouble right now. Nothing is wrong on your computer.',
    server_error: 'The AI service is having trouble. Send it again in a minute, or pick another model below.',
    billing_error: 'This account is out of credit with the service.',
    rate_limit: "This model's limit is used up for now.",
    authentication_failed: 'The sign-in or key was refused. Sign in again, or check the key.',
    model_not_found: 'The service does not have this model. Pick another one below.',
    invalid_request: 'The service refused this request. Its reason is in the thread.',
    max_output_tokens: 'The answer was cut off: it reached the longest this model can write in one go.',
    account_on_hold: 'The service has put this account on hold. Its website says why.',
    verification_required: 'The service wants this account verified first. Its website says how.',
    oauth_org_not_allowed: "This sign-in's organization does not allow it here. Sign in with another account, or ask its admin.",
  };
  return said[code] ?? `The AI service returned an error (${code}).`;
}

/** What the service itself said, out of Claude Code's line around it ("Failed to authenticate. API Error: 401 …"). Empty when the line is Claude Code's alone. */
export function serviceSaid(raw: string): string {
  const said = /API Error:\s*(?:\d{3}\b)?\s*([\s\S]*)$/i.exec(raw)?.[1].trim() ?? '';
  try {
    const j = JSON.parse(said) as { error?: { message?: string } | string; message?: string };
    return String((typeof j.error === 'string' ? j.error : j.error?.message) ?? j.message ?? '').trim();
  } catch {
    return said;
  }
}

/** A model server refused the key (401) or what the key may do (403): which one, where its key is, and its own reason. */
export function refusedBy(name: string, status: number, hasKey: boolean, said = ''): string {
  const way = 'in Settings, Models, or pick another model below.';
  if (!hasKey) return `${name} wants a key (${status}), and none is saved. Paste it ${way}`;
  // The app's own router puts the server's name in front already.
  const why = (said.startsWith(name) ? said.slice(name.length).replace(/^ refused [^.:]*(?:: [^.]*)?\.\s*/, '') : said).replace(/\s+/g, ' ').trim().slice(0, 200);
  const it = why ? ` It said: ${why}` : '';
  return status === 403 ? `${name} refused this request (403). The key may not be allowed to use this model. Check the key ${way}${it}` : `${name} refused the key (401). Check the key ${way}${it}`;
}

/** Nothing listens at a model server's address. */
export const nothingAt = (name: string, host: string): string => `Could not reach ${name} at ${host}: nothing answers at that address. Check the server address in Settings, Models, and that the server is running.`;

/** Claude Code is trying a failed request again by itself: said once in a turn, so the wait is explained. */
export function retryLine(name: string, r: { status: number | null; max: number; silentMs?: number; endpoint: boolean }): string {
  const what = r.silentMs
    ? `${name} has sent nothing for ${Math.max(1, Math.round(r.silentMs / 60_000))} min`
    : r.status === 429
      ? `${name} is taking no more requests just now (429)`
      : r.status
        ? `${name} is having trouble (error ${r.status})`
        : `${name} cannot be reached`;
  const look = r.status || r.silentMs ? '' : ` If it goes on, check your internet connection${r.endpoint ? ' and the server address in Settings, Models' : ''}.`;
  return `${what}. Trying again by itself, up to ${r.max} time${r.max === 1 ? '' : 's'}. Press Stop to end it.${look}`;
}

/** As the SDK's PermissionUpdate: only what is read here. */
interface Update {
  type: string;
  mode?: string;
  destination?: string;
  rules?: Array<{ toolName: string; ruleContent?: string }>;
  directories?: string[];
}
/** Kip's own tools that ask, after "Kip can": their names in code tell nobody what a lasting yes gives away. */
const KIP_CAN: Record<string, string> = {
  create_automation: 'set up automations',
  update_automation: 'change your automations',
  set_automation: 'turn your automations on and off',
  remove_automation: 'delete your automations',
  run_automation: 'run your automations',
  open_project: 'add folders for agents to work in',
};
const MCP = /^mcp__(.+?)__(.+)$/;
/** A tool as a rule names it, in words: "Post message (slack)". One of the agent's own (Bash, WebFetch) keeps its name. */
function toolWords(name: string): string {
  const m = MCP.exec(name);
  if (m) return m[2] === '*' ? `everything from ${m[1]}` : `${words(m[2])} (${m[1]})`;
  return name.startsWith('mcp__') ? `everything from ${name.slice(5)}` : name;
}
/**
 * What pressing "always" on an approval would do. Claude Code's suggestion may switch the whole thread to another mode:
 * that is kept only up to `cap` (null: this thread's mode never changes), so the thread's own record can follow it.
 */
export function always<T extends Update>(suggestions: readonly T[] | undefined, rank: readonly PermissionMode[], cap: PermissionMode | null): { list: T[]; mode?: PermissionMode; note: string; edits?: true } {
  let mode: PermissionMode | undefined;
  const list = (suggestions ?? []).filter((u) => {
    if (u.type !== 'setMode') return true;
    const at = rank.indexOf(u.mode as PermissionMode);
    if (at < 0 || cap === null || at > rank.indexOf(cap)) return false;
    mode = u.mode as PermissionMode;
    return true;
  });
  // A file outside the project: the folder it is in is opened up as well, and that is said too.
  const dirs = list.filter((u) => u.type === 'addDirectories').flatMap((u) => u.directories ?? []);
  const also = dirs.length ? ` The agent may also work in ${dirs.slice(0, 3).join(', ').slice(0, 300)}${dirs.length > 3 ? ' and more' : ''}.` : '';
  if (mode === 'acceptEdits') return { list, mode, edits: true, note: `Allow, and stop asking about file changes in this thread. Commands still ask.${also}` };
  if (mode) return { list, mode, note: 'Allow, and stop asking in this thread.' };
  const all = list.flatMap((u) => u.rules ?? []);
  const kips = all.map((r) => (r.toolName.startsWith('mcp__krypt__') && !r.ruleContent ? r.toolName.slice(12) : ''));
  if (kips.length && kips.every((k) => k && k !== '*') && !also) {
    const can = kips.map((k) => KIP_CAN[k] ?? `use "${words(k)}"`).join(' and ');
    return { list, note: `Allow, and from now on Kip can ${can} without asking you${list.every((u) => u.destination === 'session') ? ', in this conversation' : ''}.` };
  }
  const rules = all.map((r) => (r.ruleContent ? `${toolWords(r.toolName)}(${r.ruleContent})` : toolWords(r.toolName)));
  const where = list.some((u) => u.destination === 'userSettings') ? ' anywhere' : list.some((u) => u.destination === 'projectSettings' || u.destination === 'localSettings') ? ' in this project' : ' in this thread';
  if (rules.length) return { list, note: `Allow, and do not ask again${where} for: ${rules.slice(0, 5).join(', ').slice(0, 300)}${also && `.${also}`}` };
  return { list, note: also ? `Allow, and do not ask again${where} about this folder.${also}` : 'Allow, and do not ask again for this' };
}

/**
 * Whether something the agent was told or did lies after the last finished turn. A stopped turn leaves no result to cut
 * the session at, so cutting at the turn before would drop what is still on screen. A message that never reached the
 * agent has no checkpoint and does not count.
 */
export function unfinishedAfter(earlier: readonly Item[], prev: Item): boolean {
  return earlier.slice(earlier.lastIndexOf(prev) + 1).some((i) => (i.kind === 'user' && !!i.checkpoint) || ((i.kind === 'text' || i.kind === 'tool') && !i.parentToolId));
}

/** Nothing was said in this thread but the message on its way: a lost session loses nothing. */
export const unused = (items: readonly Item[]): boolean => !items.some((i) => i.kind === 'result' || i.kind === 'text' || i.kind === 'tool') && items.filter((i) => i.kind === 'user').length <= 1;

/**
 * What changed in the remembered facts since a conversation was told. `now`: the ones threads are given (the newest 80),
 * `kept`: every one the person still has. One that only fell out of the newest is not taken back, and stays on the list
 * so removing it later is still said.
 */
export function factChanges(told: readonly string[], now: readonly string[], kept: readonly string[]): { added: string[]; gone: string[]; told: string[] } {
  const all = new Set([...kept, ...now]);
  return { added: now.filter((f) => !told.includes(f)), gone: told.filter((f) => !all.has(f)), told: [...told.filter((f) => all.has(f) && !now.includes(f)), ...now] };
}
