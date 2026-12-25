import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { app, type WebContents } from 'electron';
import { REPORT_FILES, type LogLine, type ReportFile } from '../shared/types';
import { redact } from './activity';
import type { ZipFile } from './zip';

// The app's own log: what main and the app's windows reported (warnings, errors, crashes, agents' error output),
// one file a day under userData/logs, kept for two weeks. Never the person's messages or replies: only what the
// code already passes to `log`. Every line goes through `activity.redact` before it is written, and an export also
// swaps the home folder for `~`, so a log can be sent with a bug report. The export is a zip (`bundle`, zip.ts).

const KEEP_DAYS = 14;
const DAY_MAX = 5 * 1024 * 1024; // a day's file stops growing here, with one line saying so
const LINE_MAX = 4000;
const EXPORT_DAYS = 7;

type Level = LogLine['level'];

let dir = '';
let pending: string[] = [];
let timer: NodeJS.Timeout | null = null;
let fullDay = '';
const original = { log: console.log, warn: console.warn, error: console.error };

const day = (d = new Date()): string => d.toISOString().slice(0, 10);
const fileOf = (d: string): string => path.join(dir, `krypt-agent-${d}.log`);

export function folder(): string {
  return dir;
}

function stamp(level: Level, source: string, msg: string): string {
  let text = msg.length > LINE_MAX ? `${msg.slice(0, LINE_MAX)} … (${msg.length - LINE_MAX} more characters)` : msg;
  try {
    text = redact(text);
  } catch {
    text = '[a line that could not be cleaned was left out]';
  }
  return `${new Date().toISOString()} ${level.toUpperCase().padEnd(5)} [${source}] ${text.replace(/\r?\n/g, '\n    ')}\n`;
}

function flush(): void {
  if (timer) clearTimeout(timer);
  timer = null;
  if (!dir || !pending.length) return;
  const text = pending.join('');
  pending = [];
  const d = day();
  if (fullDay === d) return;
  const f = fileOf(d);
  try {
    const size = fs.existsSync(f) ? fs.statSync(f).size : 0;
    if (size + text.length > DAY_MAX) {
      fullDay = d;
      fs.appendFileSync(f, stamp('warn', 'log', `Today's log reached ${DAY_MAX / 1024 / 1024} MB. Nothing more is written until tomorrow.`));
      return;
    }
    fs.appendFileSync(f, text);
  } catch {
    // A log that can't be written must never take the app down with it.
  }
}

/** Add a line. Written within half a second, or at once for errors. */
export function write(level: Level, source: string, msg: string): void {
  pending.push(stamp(level, source, msg));
  if (level === 'error' || pending.length > 200) flush();
  else if (!timer) timer = setTimeout(flush, 500);
}

/** Print to the console without writing the line a second time (the console is also written to the log). */
export function echo(level: Level, msg: string): void {
  (level === 'error' ? original.error : level === 'warn' ? original.warn : original.log)(msg);
}

function describe(e: unknown): string {
  return e instanceof Error ? (e.stack ?? `${e.name}: ${e.message}`) : String(e);
}

/** Start the log: called once, first thing after the app is ready enough to know its data folder. */
export function init(): void {
  dir = path.join(app.getPath('userData'), 'logs');
  try {
    fs.mkdirSync(dir, { recursive: true });
    const cutoff = Date.now() - KEEP_DAYS * 86_400_000;
    for (const f of fs.readdirSync(dir)) {
      const m = /^krypt-agent-(\d{4}-\d{2}-\d{2})\.log$/.exec(f);
      if (m && Date.parse(m[1]) < cutoff) fs.rmSync(path.join(dir, f), { force: true });
    }
  } catch {
    /* the folder may be read-only; write() then fails quietly */
  }
  // Warnings and errors printed by anything in main, the SDKs included.
  console.warn = (...a: unknown[]) => {
    original.warn(...a);
    write('warn', 'console', a.map((x) => (typeof x === 'string' ? x : describe(x))).join(' '));
  };
  console.error = (...a: unknown[]) => {
    original.error(...a);
    // One long line for every Claude turn, about tools the app lets through on purpose: it buries what matters in a report.
    if (typeof a[0] === 'string' && a[0].includes('CLAUDE_SDK_CAN_USE_TOOL_SHADOWED')) return;
    write('error', 'console', a.map((x) => (typeof x === 'string' ? x : describe(x))).join(' '));
  };
  process.on('uncaughtException', (e) => {
    write('error', 'crash', `Uncaught exception in main: ${describe(e)}`);
    flush();
    original.error(e);
  });
  process.on('unhandledRejection', (e) => write('error', 'crash', `Unhandled promise rejection in main: ${describe(e)}`));
  app.on('render-process-gone', (_e, wc, d) => write('error', 'crash', `A window's page stopped (${d.reason}, exit code ${d.exitCode}): ${wc.getType()}`));
  app.on('child-process-gone', (_e, d) => {
    if (d.reason !== 'clean-exit') write('warn', 'crash', `${d.type} process ${d.name ?? ''} stopped (${d.reason}, exit code ${d.exitCode})`);
  });
  app.on('before-quit', () => {
    write('info', 'app', 'Quitting.');
    flush();
  });
  write(
    'info',
    'app',
    `Kip Agent ${app.getVersion()} started${app.isPackaged ? '' : ' (development build)'}. Electron ${process.versions.electron}, Chrome ${process.versions.chrome}, Node ${process.versions.node}, ${process.platform} ${os.release()} ${process.arch}, ${Math.round(os.totalmem() / 1024 ** 3)} GB memory (${Math.round(os.freemem() / 1024 ** 2)} MB free), ${os.cpus().length} CPU threads.`,
  );
}

/** Log a window of the app's own (never a preview or a website): its warnings, errors and uncaught exceptions. */
export function watch(wc: WebContents, name: string): void {
  wc.on('console-message', (d) => {
    if (d.level !== 'warning' && d.level !== 'error') return;
    // Only the page's own files: a line from a site loaded inside it would be a stranger's text.
    const src = d.sourceId ? ` (${d.sourceId.replace(/^.*[\\/]/, '')}:${d.lineNumber})` : '';
    write(d.level === 'error' ? 'error' : 'warn', name, `${d.message}${src}`);
  });
  wc.on('unresponsive', () => write('warn', name, 'The window stopped responding.'));
  wc.on('responsive', () => write('info', name, 'The window responds again.'));
}

/** Swap the home folder and the account name for placeholders, so a shared log doesn't say whose computer it is. */
function anonymise(text: string): string {
  const home = os.homedir();
  const user = os.userInfo().username;
  let out = text;
  for (const h of new Set([home, home.replace(/\\/g, '/'), home.replace(/\\/g, '\\\\')])) if (h) out = out.split(h).join('~');
  if (user && user.length >= 3) out = out.replace(new RegExp(`\\b${user.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'gi'), '<user>');
  return out;
}

const HEAD = /^(\d{4}-\d\d-\d\dT[\d:.]+Z) (INFO|WARN|ERROR) +\[([^\]]*)\] (.*)$/;

/** A day's file as entries: a line that starts with a time, and the indented lines under it. */
export function parse(text: string): LogLine[] {
  const out: LogLine[] = [];
  for (const line of text.split(/\r?\n/)) {
    const m = HEAD.exec(line);
    if (m) out.push({ at: m[1], level: m[2].toLowerCase() as Level, source: m[3], text: m[4] });
    else if (line && out.length) out[out.length - 1].text += `\n${line.replace(/^ {4}/, '')}`;
  }
  return out;
}

/** The files there are, newest day first. */
function files(days: number): Array<{ day: string; text: string }> {
  flush();
  const out: Array<{ day: string; text: string }> = [];
  for (let i = 0; i < days; i++) {
    const d = day(new Date(Date.now() - i * 86_400_000));
    try {
      out.push({ day: d, text: fs.readFileSync(fileOf(d), 'utf8') });
    } catch {
      /* no log that day */
    }
  }
  return out;
}

/** The newest entries, newest first, for the window. */
export function recent(problems: boolean, most = 300): LogLine[] {
  const out: LogLine[] = [];
  for (const f of files(KEEP_DAYS)) {
    out.push(...parse(f.text).filter((l) => !problems || l.level !== 'info').reverse());
    if (out.length >= most) break;
  }
  return out.slice(0, most);
}

/** Settings words that are one of a few fixed choices. Any other text (a path, an address, a name) stays out of an export. */
const CHOICES = ['defaultEffort', 'defaultMode', 'experience', 'previewTools', 'cacheTtl', 'phoneThreads', 'desktopTools', 'kipMaxMode', 'linkReach', 'kryptPayChanges', 'trimTools', 'pageRead', 'dockerScope', 'followUp', 'dictationEngine', 'marketoUse', 'kryptEditorUse'];

/** What of the settings may leave in an export: switches, numbers and the fixed choices above. */
export function safeSettings(s: object): Record<string, boolean | number | string> {
  const out: Record<string, boolean | number | string> = {};
  for (const [k, v] of Object.entries(s)) if (typeof v === 'boolean' || typeof v === 'number' || (typeof v === 'string' && CHOICES.includes(k))) out[k] = v;
  return out;
}

/** The files the person added, as they came over from the window: anything that is not a named file is dropped, and no more than a report may carry. */
export function reportFiles(from: unknown): ReportFile[] {
  const out: ReportFile[] = [];
  let bytes = 0;
  for (const f of Array.isArray(from) ? from : []) {
    const { name, data } = (f ?? {}) as Partial<ReportFile>;
    if (typeof name !== 'string' || !(data instanceof Uint8Array)) continue;
    bytes += data.byteLength;
    if (out.length === REPORT_FILES.most || bytes > REPORT_FILES.bytes) throw new Error(`A report takes up to ${REPORT_FILES.most} files and ${REPORT_FILES.bytes / 1e6} MB.`);
    out.push({ name, data });
  }
  return out;
}

/** A file's words, or null for a picture and anything else that is not text. Windows programs still write UTF-16. */
function wordsOf(data: Uint8Array): string | null {
  const wide = data[0] === 0xff && data[1] === 0xfe ? 'utf-16le' : data[0] === 0xfe && data[1] === 0xff ? 'utf-16be' : null;
  if (!wide && data.includes(0)) return null;
  try {
    return new TextDecoder(wide ?? 'utf-8', { fatal: true }).decode(data);
  } catch {
    return null;
  }
}

export interface ExportParts {
  /** What the person wrote about the problem. */
  note: string;
  /** Files they added: text is cleaned like the logs, the rest goes in as it is. */
  files?: ReportFile[];
  /** Lines about the app and the computer. */
  about: string[];
  settings: object;
  /** The usage scan's results. */
  scans: unknown;
  /** Hides keys once more, with what the person saved as env variables (secretguard.scrubText): the log itself knows only shapes. */
  clean: (text: string) => string;
}

/** The files of an export: the report, the last week of logs, the settings that say nothing about the person, the scans. */
export function bundle(p: ExportParts): ZipFile[] {
  const tidy = (t: string): string => anonymise(p.clean(t));
  const days = files(EXPORT_DAYS);
  const lines = days.flatMap((d) => parse(d.text).reverse());
  const count = (l: Level): number => lines.filter((x) => x.level === l).length;
  const last = lines.filter((l) => l.level === 'error').slice(0, 20);
  const taken = new Set<string>();
  const added = (p.files ?? []).map((f) => {
    // A name of its own in the zip, with nothing in it that is a folder to whoever unpacks it.
    const plain = tidy(f.name).replace(/[<>:"/\\|?*\u0000-\u001f]+/g, '-').replace(/^[.\s]+|[.\s]+$/g, '').slice(-120) || 'file';
    let name = plain;
    for (let i = 2; taken.has(name.toLowerCase()); i++) name = `${i}-${plain}`;
    taken.add(name.toLowerCase());
    const words = wordsOf(f.data);
    return { name: `added/${name}`, data: words === null ? Buffer.from(f.data) : tidy(words) };
  });
  const report = [
    'Kip Agent bug report',
    `Made ${new Date().toISOString()}. Keys and tokens are hidden, the home folder reads as ~ and the account name as <user>. Look through it before you send it.`,
    '',
    'WHAT HAPPENED',
    p.note.trim() || '(nothing written)',
    ...(added.length ? ['', 'FILES ADDED', ...added.map((f) => f.name)] : []),
    '',
    'THE APP',
    ...p.about,
    '',
    `THE LAST ${EXPORT_DAYS} DAYS`,
    days.length ? `Errors: ${count('error')}. Warnings: ${count('warn')}. The full logs are beside this file.` : 'Nothing was logged.',
    ...(last.length ? ['', 'Newest errors first:', ...last.map((l) => `${l.at} [${l.source}] ${l.text}`)] : []),
    '',
  ].join('\n');
  return [
    { name: 'report.txt', data: tidy(report) },
    ...added,
    { name: 'settings.json', data: JSON.stringify(safeSettings(p.settings), null, 2) },
    { name: 'scans.json', data: tidy(JSON.stringify(p.scans, null, 2)) },
    ...days.map((d) => ({ name: `krypt-agent-${d.day}.log`, data: tidy(d.text) })),
  ];
}
