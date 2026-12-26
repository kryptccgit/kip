import { stepsIn, tell } from '@shared/hands';
import type { ReactNode } from 'react';
import {
  Bot,
  FileEdit,
  FilePlus,
  FileText,
  Globe,
  ListTodo, MonitorUp,
  Search,
  SquareTerminal,
  Wrench,
  FolderSearch,
  NotebookPen,
  Trash2,
  MoveRight,
  Brain,
  ToggleLeft,
} from 'lucide-react';
import { fileRef } from '@shared/filelink';
import { readable } from '@shared/shell';
import { workflowName } from '@shared/ultra';
import { FileName } from '../lib/fileLinks';
import { plainFields, useSimple, words } from '../lib/simple';

// How each Claude Code tool reads in the transcript: an icon, a verb, the one
// detail that matters (a path, a command, a pattern) and a body when there is
// more to show (an edit as a diff, a todo list).

const str = (v: unknown): string => (typeof v === 'string' ? v : v == null ? '' : JSON.stringify(v));

export function shortPath(p: string): string {
  const parts = p.replace(/\\/g, '/').split('/');
  return parts.length > 3 ? `…/${parts.slice(-3).join('/')}` : p;
}

export interface ToolLook {
  icon: ReactNode;
  verb: string;
  detail: string;
  mono?: boolean;
  /** The file the call is about, as the tool was given it (the whole path; `detail` is its short form). */
  file?: string;
}

const I = 'h-3.5 w-3.5';

/** A call about one file: the short path to read, the whole one to open. */
function fileLook(icon: ReactNode, verb: string, path: unknown): ToolLook {
  const file = str(path);
  return { icon, verb, detail: shortPath(file), mono: true, ...(file ? { file } : {}) };
}

/**
 * A look's detail as the transcript shows it: for a call about a file, a name that opens in the
 * person's editor once main has said it is a file in the thread's folder (lib/fileLinks.tsx).
 * `recheck` is the call's status: a file that was not there when the call began is asked about
 * again when it is done.
 */
export function LookDetail({ look, recheck }: { look: ToolLook; recheck?: unknown }) {
  if (!look.file) return <>{look.detail}</>;
  return (
    <FileName file={look.file} recheck={recheck}>
      {look.detail}
    </FileName>
  );
}

export function toolLook(name: string, input: Record<string, unknown>): ToolLook {
  switch (name) {
    case 'Bash':
    case 'PowerShell':
      return { icon: <SquareTerminal className={I} />, verb: 'Run', detail: readable(input.command), mono: true };
    case 'Read':
      return fileLook(<FileText className={I} />, 'Read', input.file_path);
    case 'Write':
      return fileLook(<FilePlus className={I} />, 'Write', input.file_path);
    case 'Edit':
    case 'MultiEdit':
      return fileLook(<FileEdit className={I} />, 'Edit', input.file_path);
    case 'NotebookEdit':
      return fileLook(<NotebookPen className={I} />, 'Edit notebook', input.notebook_path);
    case 'Glob':
      return { icon: <FolderSearch className={I} />, verb: 'Find files', detail: str(input.pattern), mono: true };
    case 'Grep':
      return { icon: <Search className={I} />, verb: 'Search', detail: str(input.pattern), mono: true };
    case 'WebFetch':
      return { icon: <Globe className={I} />, verb: 'Fetch', detail: str(input.url), mono: true };
    case 'WebSearch':
      return { icon: <Globe className={I} />, verb: 'Web search', detail: str(input.query) };
    case 'TodoWrite':
      return { icon: <ListTodo className={I} />, verb: 'Update todos', detail: '' };
    case 'Task':
    case 'Agent':
      return { icon: <Bot className={I} />, verb: 'Subagent', detail: str(input.description || input.subagent_type) };
    case 'Workflow':
      return { icon: <Bot className={I} />, verb: 'Workflow', detail: workflowName(input) };
    default:
      if (name.startsWith('mcp__')) {
        const [, server, tool] = name.split('__');
        // Kip's own tools are the app: no server name to know.
        if (server === 'krypt' && tool) return { icon: <Wrench className={I} />, verb: words(tool), detail: '' };
        return { icon: <Wrench className={I} />, verb: `${server} · ${tool}`, detail: '' };
      }
      return { icon: <Wrench className={I} />, verb: name, detail: '' };
  }
}

const KNOWN = new Set(['Bash', 'PowerShell', 'Read', 'Write', 'Edit', 'MultiEdit', 'NotebookEdit', 'Glob', 'Grep', 'WebFetch', 'WebSearch', 'TodoWrite', 'Task', 'Agent']);

/** ACP agents name a call with a kind and a title ("Read src/app.ts", "Run npm test"). */
const KIND_LOOK: Record<string, { icon: ReactNode; verb: string }> = {
  read: { icon: <FileText className={I} />, verb: 'Read' },
  edit: { icon: <FileEdit className={I} />, verb: 'Edit' },
  delete: { icon: <Trash2 className={I} />, verb: 'Delete' },
  move: { icon: <MoveRight className={I} />, verb: 'Move' },
  search: { icon: <Search className={I} />, verb: 'Search' },
  execute: { icon: <SquareTerminal className={I} />, verb: 'Run' },
  think: { icon: <Brain className={I} />, verb: 'Think' },
  fetch: { icon: <Globe className={I} />, verb: 'Fetch' },
  switch_mode: { icon: <ToggleLeft className={I} />, verb: 'Mode' },
};

/** The look for any tool item: a Claude Code tool by name, else what an ACP agent said about it. */
const DESK: Record<string, string> = { parts: 'read a window', look: 'look at a window', open: 'open an app', windows: 'list the open windows', screenshot: 'take a picture of the screen', elements: 'list the buttons in front', zoom: 'look closer', wait: 'wait', click: 'click', move: 'move the mouse', drag: 'drag', scroll: 'scroll', type: 'type', key: 'press a key', focus: 'bring a window forward', text: 'read the words on the screen' };
export function lookFor(name: string, input: Record<string, unknown>, title?: string, toolKind?: string): ToolLook {
  const at = stepsIn(input);
  if (at) return { icon: <MonitorUp className={I} />, verb: 'On your computer', detail: at.map(tell).join('; ') };
  const desk = /^(?:mcp__desktop__|desktop(?:: |\/|\.|_))([a-z]+)$/.exec(name.startsWith('mcp__') ? name : title ?? '');
  if (desk?.[1] === 'handover') return { icon: <MonitorUp className={I} />, verb: 'Use your computer', detail: '' };
  if (desk) {
    const a = (input.arguments ?? input) as Record<string, unknown>;
    const about = [a.window, a.app, a.text, a.keys].find((x) => typeof x === 'string' && x && !/^\d+$/.test(x));
    return { icon: <MonitorUp className={I} />, verb: 'On your computer', detail: `${DESK[desk[1]] ?? desk[1]}${about ? `: ${String(about).slice(0, 80)}` : ''}` };
  }
  if (name === 'TodoWrite' && title === 'Plan') return { icon: <ListTodo className={I} />, verb: 'Plan', detail: '' };
  // Kip's tools on another agent (Codex: "krypt: start_thread") read as they do on Claude. Never a call that carries a command.
  const own = input.command === undefined ? /^krypt(?:: |\/|\.)([a-z_]+)$/.exec(title ?? '') : null;
  if (own) return toolLook(`mcp__krypt__${own[1]}`, input);
  if (KNOWN.has(name) || name.startsWith('mcp__') || (!title && !toolKind)) return toolLook(name, input);
  const k = KIND_LOOK[toolKind ?? ''] ?? { icon: <Wrench className={I} />, verb: 'Tool' };
  const t = title ?? name;
  // Titles often start with the verb already ("Read file.ts"): don't say it twice.
  const detail = t.toLowerCase().startsWith(k.verb.toLowerCase() + ' ') ? t.slice(k.verb.length + 1) : t;
  // An agent that reads or edits one file usually names it in the title ("Read src/app.ts"): that name opens the file.
  // Its raw input is its own business and differs by agent, so nothing is read out of it.
  const file = (toolKind === 'read' || toolKind === 'edit') && fileRef(detail) ? detail.trim() : undefined;
  return { icon: k.icon, verb: k.verb, detail, mono: toolKind === 'execute' || toolKind === 'read' || toolKind === 'edit', ...(file ? { file } : {}) };
}

/** An ACP diff: the whole file before and after. Show only what changed, with a line of context. */
export function FileDiff({ path, oldText, newText }: { path: string; oldText: string | null; newText: string }) {
  // A file's final newline is not a line of its own.
  const lines = (t: string): string[] => (t === '' ? [] : t.replace(/\r?\n$/, '').split(/\r?\n/));
  const a = oldText == null ? [] : lines(oldText);
  const b = lines(newText);
  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) start++;
  let endA = a.length;
  let endB = b.length;
  while (endA > start && endB > start && a[endA - 1] === b[endB - 1]) {
    endA--;
    endB--;
  }
  const ctx = Math.max(0, start - 1);
  return (
    <div>
      {/* The whole path: an agent's approval sends the person here to see which folder the file is in. */}
      <div className="mb-1 break-all font-mono text-[11px] text-white/50">
        <FileName file={path}>{path}</FileName>
        {oldText == null && <span className="ml-2 text-emerald-300/70">new file</span>}
      </div>
      <pre className="max-h-[360px] overflow-auto rounded-lg border border-white/10 bg-black/40 py-2 font-mono text-[11.5px] leading-relaxed">
        {ctx > 0 && <div className="px-3 text-white/25">… {ctx} unchanged line{ctx === 1 ? '' : 's'}</div>}
        {start > 0 && <div className="px-3 text-white/45">{'  '}{a[start - 1]}</div>}
        {a.slice(start, endA).map((l, i) => (
          <div key={`a${i}`} className="bg-rose-500/10 px-3 text-rose-200/90">
            <span className="select-none text-rose-400/60">- </span>
            {l}
          </div>
        ))}
        {b.slice(start, endB).map((l, i) => (
          <div key={`b${i}`} className="bg-emerald-500/10 px-3 text-emerald-200/90">
            <span className="select-none text-emerald-400/60">+ </span>
            {l}
          </div>
        ))}
        {b.length - endB > 0 && <div className="px-3 text-white/25">… {b.length - endB} unchanged line{b.length - endB === 1 ? '' : 's'}</div>}
      </pre>
    </div>
  );
}

/** A small line diff for Edit: removed lines in rose, added in emerald. */
function EditDiff({ before, after }: { before: string; after: string }) {
  const a = before.split('\n');
  const b = after.split('\n');
  return (
    <pre className="max-h-[360px] overflow-auto rounded-lg border border-white/10 bg-black/40 py-2 font-mono text-[11.5px] leading-relaxed">
      {a.map((l, i) => (
        <div key={`a${i}`} className="bg-rose-500/10 px-3 text-rose-200/90">
          <span className="select-none text-rose-400/60">- </span>
          {l}
        </div>
      ))}
      {b.map((l, i) => (
        <div key={`b${i}`} className="bg-emerald-500/10 px-3 text-emerald-200/90">
          <span className="select-none text-emerald-400/60">+ </span>
          {l}
        </div>
      ))}
    </pre>
  );
}

/** The input worth showing under the header, if any. */
/** A plugin's or the app's own tool: in Simple its fields in words, else the JSON as sent. */
function Fields({ input }: { input: Record<string, unknown> }) {
  if (!useSimple()) return <pre className="max-h-[240px] overflow-auto rounded-lg border border-white/10 bg-black/40 p-3 font-mono text-[11.5px] text-white/70">{JSON.stringify(input, null, 2)}</pre>;
  return (
    <dl className="max-h-[280px] space-y-1.5 overflow-auto rounded-lg border border-white/10 bg-black/40 p-3 text-xs leading-relaxed">
      {plainFields(input).map(([k, v]) => (
        <div key={k} className="flex gap-3">
          <dt className="w-24 shrink-0 text-white/45">{k}</dt>
          <dd className="min-w-0 flex-1 whitespace-pre-wrap break-words text-white/85">{v}</dd>
        </div>
      ))}
    </dl>
  );
}

export function ToolInputBody({ name, input }: { name: string; input: Record<string, unknown> }) {
  if (name === 'Edit') return <EditDiff before={str(input.old_string)} after={str(input.new_string)} />;
  if (name === 'MultiEdit' && Array.isArray(input.edits)) {
    return (
      <div className="space-y-2">
        {(input.edits as Array<Record<string, unknown>>).map((e, i) => (
          <EditDiff key={i} before={str(e.old_string)} after={str(e.new_string)} />
        ))}
      </div>
    );
  }
  if (name === 'Write') {
    return <pre className="max-h-[320px] overflow-auto rounded-lg border border-white/10 bg-black/40 p-3 font-mono text-[11.5px] leading-relaxed text-emerald-100/80">{str(input.content)}</pre>;
  }
  if (name === 'TodoWrite' && Array.isArray(input.todos)) {
    return (
      <ul className="space-y-1 text-[13px]">
        {(input.todos as Array<{ content?: string; status?: string; activeForm?: string }>).map((t, i) => (
          <li key={i} className="flex items-start gap-2">
            <span
              className={
                t.status === 'completed'
                  ? 'mt-[3px] h-3.5 w-3.5 shrink-0 rounded border border-emerald-400/60 bg-emerald-500/30'
                  : t.status === 'in_progress'
                    ? 'mt-[3px] h-3.5 w-3.5 shrink-0 animate-pulse rounded border border-krypt-purple bg-krypt-purple/30'
                    : 'mt-[3px] h-3.5 w-3.5 shrink-0 rounded border border-white/25'
              }
            />
            <span className={t.status === 'completed' ? 'text-white/40 line-through' : 'text-white/85'}>{t.content}</span>
          </li>
        ))}
      </ul>
    );
  }
  const at = stepsIn(input);
  if (at) {
    return (
      <ol className="list-decimal space-y-0.5 pl-5 text-[13px] text-white/80">
        {at.map((s, i) => (
          <li key={i}>
            {tell(s)}
            {s.text && s.do !== 'select' && <span className="text-white/50">: {str(s.text).slice(0, 300)}</span>}
          </li>
        ))}
      </ol>
    );
  }
  if (name === 'Task' || name === 'Agent') {
    return <div className="whitespace-pre-wrap text-[13px] text-white/70">{str(input.prompt)}</div>;
  }
  if ((name === 'Bash' || name === 'PowerShell') && input.description) return <div className="text-xs text-krypt-muted">{str(input.description)}</div>;
  const known = ['Bash', 'PowerShell', 'Read', 'Glob', 'Grep', 'WebFetch', 'WebSearch'];
  if (known.includes(name)) return null;
  const keys = Object.keys(input);
  if (!keys.length) return null;
  if (name.startsWith('mcp__')) return <Fields input={input} />;
  return <pre className="max-h-[240px] overflow-auto rounded-lg border border-white/10 bg-black/40 p-3 font-mono text-[11.5px] text-white/70">{JSON.stringify(input, null, 2)}</pre>;
}
