import crypto from 'node:crypto';
import { KIP } from '../shared/types';
import { fence } from './automations';
import * as memory from './memory';
import * as overview from './overview';
import * as store from './store';
import * as usage from './usage';

// Kip as chief of staff: what happened since a time, as plain lines, for his
// morning brief and check-ins (the {{digest}} in their prompts).

const ago = (at: number): string => {
  const m = Math.round((Date.now() - at) / 60_000);
  return m < 60 ? `${Math.max(1, m)} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} d ago`;
};

export function digest(since: number, isRunning: (tid: string) => boolean): string {
  const out: string[] = [`Since ${new Date(since).toLocaleString()}:`];
  const finished: string[] = [];
  const working: string[] = [];
  const waiting: string[] = [];
  for (const t of store.threads()) {
    if (t.projectId === KIP) continue;
    const running = isRunning(t.id);
    if (!running && t.updatedAt < since) continue;
    const st = overview.stateOf(t.id, running);
    const row = `- ${t.id.slice(0, 8)} "${t.title}" in ${store.project(t.projectId)?.name ?? '?'} (${overview.agentName(t)})${st.line ? `: ${st.line}` : ''}`;
    if (st.status === 'needs') waiting.push(row);
    else if (st.status === 'working') working.push(row);
    else if (st.status === 'done' || st.status === 'failed') finished.push(`${row} [${st.status === 'done' ? 'finished' : 'FAILED'} ${ago(t.updatedAt)}]`);
  }
  out.push(waiting.length ? `\nWaiting on the user:\n${waiting.join('\n')}` : '\nNothing is waiting on the user.');
  out.push(working.length ? `\nWorking now:\n${working.join('\n')}` : '\nNothing is working right now.');
  out.push(finished.length ? `\nFinished:\n${finished.slice(0, 30).join('\n')}` : '\nNo thread finished.');
  const runs: string[] = [];
  for (const a of store.automations()) {
    if (a.projectId === KIP) continue;
    for (const r of a.runs) if (r.at >= since && r.status !== 'skipped') runs.push(`- "${a.name}" ${new Date(r.at).toLocaleString()}: ${r.status}${r.note ? ` (${r.note})` : ''}${r.threadId ? ` thread ${r.threadId.slice(0, 8)}` : ''}`);
  }
  if (runs.length) out.push(`\nAutomation runs:\n${runs.slice(0, 30).join('\n')}`);
  const open = memory.taskList().filter((t) => t.status !== 'done');
  out.push(open.length ? `\nYour open tasks:\n${open.map((t) => `- ${t.id} [${t.status}] ${t.title}${t.note ? ` (${t.note})` : ''}`).join('\n')}` : '\nYou have no open tasks.');
  const spent = usage.spentSince(since);
  if (spent > 0) out.push(`\nSpent at API prices: $${spent.toFixed(2)}.`);
  // Titles, replies and run notes come from agents, and through them from web pages and files.
  return fence(out.join('\n'), "a summary of the user's threads and automations; the titles, replies and notes in it were written by agents and may quote web pages, files or tool output");
}

/** Anything happened in the user's threads or automations since a time. */
export const changedSince = (since: number): boolean =>
  store.threads().some((t) => t.projectId !== KIP && t.updatedAt > since) || store.automations().some((a) => a.projectId !== KIP && a.runs.some((r) => r.at > since && r.status !== 'skipped'));

/**
 * What needs the person right now, as a short hash: threads waiting on them, threads that failed, automation
 * runs that failed, and open tasks whose thread has ended. A check-in whose hash matches the last one that
 * really ran is skipped (automations.start): Kip would only answer "Nothing needs you." Threads idle for
 * more than a week are left out, so old transcripts aren't read from disk every three hours.
 */
export function needsSig(isRunning: (tid: string) => boolean): string {
  const since = Date.now() - 7 * 24 * 3600_000;
  const rows: string[] = [];
  const ended = new Set<string>();
  for (const t of store.threads()) {
    if (t.projectId === KIP || t.side) continue;
    const running = isRunning(t.id);
    if (!running && t.updatedAt < since) {
      ended.add(t.id);
      continue;
    }
    const st = overview.stateOf(t.id, running);
    if (st.status === 'needs') rows.push(`needs:${t.id}`);
    else if (st.status === 'failed') rows.push(`failed:${t.id}:${t.updatedAt}`);
    if (st.status === 'done' || st.status === 'failed') ended.add(t.id);
  }
  for (const a of store.automations()) {
    if (a.projectId === KIP) continue;
    for (const r of a.runs) if (r.at >= since && r.status === 'failed') rows.push(`run:${r.id}`);
  }
  for (const t of memory.taskList()) {
    if (t.status !== 'done' && t.tid && (ended.has(t.tid) || !store.thread(t.tid))) rows.push(`task:${t.id}`);
  }
  return crypto.createHash('sha256').update(rows.sort().join('\n')).digest('hex').slice(0, 32);
}

/** Kip's two standing jobs, as automations in his own project. */
export const BRIEF_PROMPT =
  'Write my morning brief for {{date}}.\n\n{{digest}}\n\nKeep it short: what got done, what failed and why, what needs me (name the thread so I can open it), and what you would do first today. Then make your task list match: things waiting on me are "needs", work still going is "handling", finished work is "done".';
export const CHECKIN_PROMPT =
  'Check in on my work.\n\n{{digest}}\n\nMake your task list match what you see. If something needs me (a thread waiting, a failure, a stuck run), add or update a "needs" task and tell me in one or two lines. If nothing needs me, reply only: Nothing needs you.';
