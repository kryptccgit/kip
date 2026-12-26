// An approval in plain words: what a tool was asked to do and everything it was given, without JSON. Pure, used by the
// window and by main (the island, the phone page, the bots).

import { settingFields } from './kipset';
import { stepsIn, tell } from './hands';
import { readable } from './shell';
import type { Automation, Schedule } from './types';

/** A name from code as a person would write it: "start_thread" is "Start thread". */
export function words(name: string): string {
  const s = name.replace(/([a-z\d])([A-Z])/g, '$1 $2').replace(/[_-]+/g, ' ').trim();
  return s.charAt(0).toUpperCase() + s.slice(1);
}

const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
/** What a tool was given, one line for each field, in place of JSON. Every field is there: a yes covers all of them. */
export function plainFields(input: Record<string, unknown>): Array<[label: string, value: string]> {
  const say = (k: string, v: unknown): string => {
    if (typeof v === 'string') return v;
    if (typeof v === 'boolean') return v ? 'Yes' : 'No';
    if (Array.isArray(v) && v.every((x) => typeof x === 'string' || typeof x === 'number')) return v.map((x) => (k === 'days' && DAYS[Number(x)]) || String(x)).join(', ');
    return typeof v === 'object' && v ? JSON.stringify(v, null, 2) : String(v);
  };
  return Object.entries(input).map(([k, v]) => [words(k), say(k, v)]);
}

type Clean = (s: string) => string;
/**
 * Secrets out of a tool's input while it still has its field names: `clean` knows a password by the JSON around it,
 * which is gone once the fields are lines of words.
 */
function cleanFields(v: unknown, clean: Clean, key = ''): unknown {
  if (typeof v === 'string') {
    const probe = `"${key}": "value"`;
    return key && clean(probe) !== probe ? '[hidden]' : clean(v);
  }
  if (Array.isArray(v)) return v.map((x) => cleanFields(x, clean, key));
  if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, cleanFields(x, clean, k)]));
  return v;
}

/** By id, its first characters (at least 6), or its name. An empty name matches nothing. */
export function byName<T extends { id: string; name: string }>(list: T[], q: string): T | undefined {
  const id = q.trim();
  const want = id.toLowerCase();
  if (!id) return undefined;
  return list.find((x) => x.id === id) ?? (id.length >= 6 ? list.find((x) => x.id.startsWith(id)) : undefined) ?? list.find((x) => x.name.toLowerCase() === want) ?? list.find((x) => x.name.toLowerCase().includes(want));
}

/** When an automation starts, in words: its times, and what else starts it. */
export function startsWhen(a: Pick<Automation, 'schedule' | 'event' | 'hook'>): string {
  const also = [...(a.event ? ['when something it watches happens'] : []), ...(a.hook ? ['when its own web address is called'] : [])].join(' or ');
  if (!also) return times(a.schedule);
  return a.schedule.kind === 'manual' ? `By hand, or ${also}` : `${times(a.schedule)}, and ${also}`;
}
function times(s: Schedule): string {
  if (s.kind === 'manual') return 'Only by hand';
  if (s.kind === 'once') return `Once, ${new Date(s.at).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })}`;
  if (s.kind === 'cron') return `Cron ${s.expr}`;
  if (s.kind === 'interval') return `Every ${s.minutes} minutes`;
  return `${s.days.length === 7 ? 'Every day' : plainFields({ days: s.days })[0][1]} at ${s.time}`;
}

/** An automation held to one of these stops at its first edit or command when nobody is there. */
export const waitsFirst = (...modes: Array<string | undefined>): boolean => modes.some((m) => m === 'default' || m === 'plan');

/** The same for an automation Kip makes with no mode named: the person's default holds, unless they gave Kip's threads Full access. */
export const kipWaits = (s: { defaultMode: string; kipMaxMode?: string }): boolean => s.kipMaxMode !== 'bypassPermissions' && waitsFirst(s.defaultMode, s.kipMaxMode);
export const WAITS_NOTE = 'It will stop and wait for you before it changes a file or runs a command. You can change that later in Automations.';

/** The most of a command an approval carries to the island, the phone and the bots. */
export const ASK_MAX = 4000;
export interface AskWords {
  title: string;
  detail?: string;
  /** The detail was cut: whoever answers is told so. */
  more?: boolean;
}
/** An ask in one line of a list: "Run this command" alone would not say which. */
export function askLine(a: { title: string; detail?: string }): string {
  const d = (a.detail ?? '').replace(/\s+/g, ' ').trim();
  return d && d !== a.title ? `${a.title}: ${d.length > 120 ? `${d.slice(0, 119)}…` : d}` : a.title;
}
const file = (p: unknown): string => (typeof p === 'string' && p.split(/[\\/]/).pop()) || 'a file';
const quoted = (s: string): string => `"${s.length > 80 ? `${s.slice(0, 79)}…` : s}"`;

/**
 * An approval away from its thread. `line` is what the tool is called when nothing better is known, `automations` the
 * list an automation is named from. The title reads after "Wants to:".
 */
export function askWords(a: { tool: string; kind?: string; title?: string; input: Record<string, unknown>; /** The thread's folder. */ cwd?: string }, line: string, automations: Array<Pick<Automation, 'id' | 'name' | 'schedule' | 'event' | 'hook'>> = [], clean: Clean = (s) => s, threads: Titled[] = []): AskWords {
  const i = a.input;
  const mcp = a.tool.startsWith('mcp__');
  const fields = (of: Record<string, unknown> = i): string => plainFields(cleanFields(of, clean) as Record<string, unknown>).map(([k, v]) => `${k}: ${v}`).join('\n');
  const done = (title: string, body: string): AskWords => {
    const t = clean(title).replace(/\s+/g, ' ').trim();
    // A title too long for one line is an agent's whole command or question: all of it goes under it.
    const d = (t.length > 140 && !body.includes(title) ? `${clean(title)}${body ? `\n${body}` : ''}` : body).trim();
    return { title: t.length > 140 ? `${t.slice(0, 139)}…` : t, ...(d ? { detail: d.slice(0, ASK_MAX) } : {}), ...(d.length > ASK_MAX ? { more: true } : {}) };
  };
  if (!mcp && (a.kind === 'execute' || /^(Bash|PowerShell)$/.test(a.tool))) {
    return done('Run this command', clean(readable(i.command ?? i.cmd, a.cwd) || a.title || a.tool));
  }
  const steps = stepsIn(i);
  if (steps) return done('Do this on your computer', steps.map((s, n) => `${n + 1}. ${tell(s)}${s.text && s.do !== 'select' ? `: ${s.text}` : ''}`).join('\n'));
  if (a.tool === 'mcp__desktop__handover') return done('Let this thread use your computer', 'It can see your screen and work in your apps until it is done with them. It still asks before it presses Send, Delete, Pay or the like.');
  if (mcp) {
    const it = typeof i.automation === 'string' ? byName(automations, i.automation) : undefined;
    if (a.tool === 'mcp__krypt__create_automation') return done('Set up an automation', fields());
    if (a.tool === 'mcp__krypt__change_settings') return done('Change settings', fields(settingFields(i)));
    if (a.tool === 'mcp__krypt__change_look') return done('Change how the app looks', fields(lookFields(i)));
    if (a.tool === 'mcp__krypt__organize_threads') return done('Tidy threads', clean(tidyLines(i, threads).join('\n')));
    if (it) {
      // By its name in place of a piece of its id, and with its times: two can share a name.
      const { automation: _id, ...rest } = i;
      if (a.tool === 'mcp__krypt__set_automation') return done(`Turn ${i.on ? 'on' : 'off'} ${quoted(it.name)}`, `Starts: ${startsWhen(it)}`);
      if (a.tool === 'mcp__krypt__run_automation') return done(`Run the automation ${quoted(it.name)} now`, '');
      if (a.tool === 'mcp__krypt__update_automation') return done(`Change the automation ${quoted(it.name)}`, `Until now: ${startsWhen(it)}\n${fields(rest)}`);
      if (a.tool === 'mcp__krypt__remove_automation') return done(`Delete the automation ${quoted(it.name)}`, `Starts: ${startsWhen(it)}`);
    }
    // Kip's own tools are Kip's: "(krypt)" behind the name says nothing.
    const said = line.replace(/ \(krypt\)$/, '');
    return done(said.charAt(0).toUpperCase() + said.slice(1), fields());
  }
  const at = i.file_path ?? i.notebook_path ?? i.url;
  const body = typeof at === 'string' && at ? clean(at) : fields();
  if (a.tool === 'Write') return done(`Save ${file(at)}`, body);
  if (/^(Edit|MultiEdit|NotebookEdit)$/.test(a.tool)) return done(`Change ${file(at)}`, body);
  if (a.tool === 'Read') return done(`Read ${file(at)}`, body);
  if (/^(Glob|Grep)$/.test(a.tool)) return done('Search in files', body);
  if (a.tool === 'WebSearch') return done('Search the web', body);
  if (a.tool === 'WebFetch') return done('Read a web page', body);
  return done(a.title || line, body);
}

/** What Kip wants to change about the look, in words: his ask is nested settings, which nobody reads. */
export function lookFields(i: Record<string, unknown>): Record<string, unknown> {
  const words = (v: unknown): string =>
    v === null ? 'none' : typeof v === 'boolean' ? (v ? 'on' : 'off') : Array.isArray(v) ? v.map(words).join(', ') : v && typeof v === 'object' ? Object.entries(v).map(([k, x]) => `${k} ${words(x)}`).join(', ') : String(v);
  const obj = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
  const list = (v: unknown): Array<Record<string, unknown>> => (Array.isArray(v) ? v.map(obj) : []);
  const screens = list(i.screens).map((s) => {
    const { add, change, take_off, ...rest } = s;
    return [words(rest), add ? `add ${list(add).map((w) => String(w.type)).join(', ')}` : '', change ? `change ${list(change).length}` : '', Array.isArray(take_off) ? `take off ${take_off.length}` : ''].filter(Boolean).join('; ');
  });
  return {
    ...(i.new_profile ? { new_profile: i.new_profile } : { profile: 'the one in use' }),
    ...(i.from ? { starts_from: i.from } : {}),
    ...Object.fromEntries(Object.entries(obj(i.look)).map(([k, v]) => [({ bg: 'backdrop', threadBg: 'backdrop of threads', barBg: 'backdrop of the sidebar', backdrop: 'tint' } as Record<string, string>)[k] ?? k, words(v)])),
    ...Object.fromEntries(Object.entries(obj(i.layout)).map(([k, v]) => [k, words(v)])),
    ...(i.pins ? { icons: words(i.pins) } : {}),
    ...(screens.length ? { home_screens: screens.join(' | ') } : {}),
    ...(typeof i.css === 'string' ? { css: `${i.css}\n(stays off until you switch it on)` } : {}),
  };
}

type Titled = { id: string; title: string };
/** What Kip wants done to each thread, by its name: eight letters of an id say nothing to the person who answers. */
export function tidyLines(i: Record<string, unknown>, threads: Titled[]): string[] {
  const rows = Array.isArray(i.threads) ? (i.threads as Array<Record<string, unknown> | null>) : [];
  return rows.filter((r) => !!r).map((r) => {
    const ref = String(r!.thread ?? '');
    const t = ref ? threads.find((x) => x.id === ref) ?? threads.find((x) => x.id.startsWith(ref)) : undefined;
    const does = [
      r!.archived === true ? 'Archive' : r!.archived === false ? 'Bring back' : '',
      r!.pinned === true ? 'Pin' : r!.pinned === false ? 'Unpin' : '',
      r!.title ? 'Rename' : '',
    ].filter(Boolean);
    return `${does.join(', ') || 'Leave'} ${quoted(t?.title ?? ref)}${r!.title ? ` to ${quoted(String(r!.title))}` : ''}`;
  });
}

/** A call of Kip's whose input is nested or by inner names, as an approval card shows it. Others: as they are. */
export const askFields = (tool: string, input: Record<string, unknown>, threads: Titled[] = []): Record<string, unknown> => (tool === 'mcp__krypt__organize_threads' ? { threads: tidyLines(input, threads).join('\n') } : tool === 'mcp__krypt__change_look' ? lookFields(input) : tool === 'mcp__krypt__change_settings' ? settingFields(input) : input);
