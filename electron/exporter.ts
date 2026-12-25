// A thread written out as a file the person can paste into an issue, a pull request or a write-up.
// Text passes through activity.redact, so a key or token that showed up in a command stays out.
import type { Item, ThreadMeta } from '../shared/types';
import { redact } from './activity';
import * as overview from './overview';

const TOOL_OUT = 4000;

const fenceFor = (s: string): string => {
  let n = 3;
  for (const m of s.matchAll(/`{3,}/g)) n = Math.max(n, m[0].length + 1);
  return '`'.repeat(n);
};

function block(s: string, lang = ''): string {
  const f = fenceFor(s);
  return `${f}${lang}\n${s.replace(/\s+$/, '')}\n${f}`;
}

const cut = (s: string, n: number): string => (s.length > n ? `${s.slice(0, n)}\n… (${s.length - n} more characters)` : s);

function toolBlock(it: Extract<Item, { kind: 'tool' }>): string {
  const head = `**${overview.toolLine(it)}**${it.status === 'error' ? ' (failed)' : ''}`;
  const i = it.input ?? {};
  const parts: string[] = [head];
  if ((it.name === 'Bash' || it.name === 'PowerShell') && typeof i.command === 'string') parts.push(block(redact(i.command), it.name === 'Bash' ? 'bash' : 'powershell'));
  for (const d of it.diffs ?? []) parts.push(`\`${d.path}\``);
  if (it.result?.trim()) parts.push(`<details><summary>Output</summary>\n\n${block(redact(cut(it.result, TOOL_OUT)))}\n\n</details>`);
  return parts.join('\n\n');
}

export function markdown(t: ThreadMeta, items: readonly Item[], project: string, opts: { tools: boolean }): string {
  const out: string[] = [`# ${t.title || 'Thread'}`, ''];
  const who = [t.provider, t.model].filter(Boolean).join(' · ');
  out.push(`${project}${who ? ` · ${who}` : ''} · exported ${new Date().toLocaleString()} from Kip Agent`, '');
  let cost = 0;
  for (const it of items) {
    if (it.kind === 'user') out.push(`## You${it.at ? ` · ${new Date(it.at).toLocaleString()}` : ''}`, '', redact(it.text), ...(it.attachments?.length ? ['', `_${it.attachments.length} attachment${it.attachments.length === 1 ? '' : 's'}_`] : []), '');
    else if (it.kind === 'text' && !it.parentToolId) out.push('## Agent', '', redact(it.text), '');
    else if (it.kind === 'tool' && !it.parentToolId && opts.tools) out.push(toolBlock(it), '');
    else if (it.kind === 'plan') out.push(`### Plan (${it.status})`, '', redact(it.plan), '');
    else if (it.kind === 'question' && it.answers) out.push('### Questions', '', ...Object.entries(it.answers).map(([q, a]) => `- ${redact(q)}: ${redact(a)}`), '');
    else if (it.kind === 'approval' && it.status !== 'pending' && opts.tools) out.push(`_${it.status === 'allowed' ? 'Allowed' : 'Refused'}: ${redact(it.title ?? it.toolName)}_`, '');
    else if (it.kind === 'notice' && it.level !== 'info') out.push(`> ${redact(it.text)}`, '');
    else if (it.kind === 'result') {
      cost += it.costUsd || 0;
      if (!it.ok) out.push(`> Turn failed: ${redact(it.error ?? '')}`, '');
    }
  }
  if (cost > 0) out.push('---', '', `Cost of this thread: $${cost.toFixed(2)}`, '');
  return out.join('\n');
}

/** Everything the window shows, as data. Tool input and output are redacted the same way. */
export function json(t: ThreadMeta, items: readonly Item[], project: string): string {
  const safe = JSON.parse(JSON.stringify(items), (_k, v) => (typeof v === 'string' ? redact(v) : v)) as Item[];
  return JSON.stringify({ title: t.title, project, provider: t.provider, model: t.model, createdAt: t.createdAt, exportedAt: Date.now(), items: safe }, null, 2);
}
