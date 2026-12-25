import { headOf } from '@shared/headroom';
import type { KipJob, LimitInfo, MoveChoice, ProviderView, ThreadMeta } from '@shared/types';
import { dayTime, freeWhy, whenText } from '@shared/when';

export { dayTime, whenText };

// What the window says about limits: a thread that waits, the AIs it could go to instead, an AI that is out.

type Wait = NonNullable<ThreadMeta['wait']>;

/** A reading's time comes in seconds or milliseconds, by who gave it. */
const ms = (t: number): number => (t < 1e12 ? t * 1000 : t);

/** The bar above the message box. `ai`: what it waits for. `on`: the model the thread is on now. */
export function waitLine(w: Wait, ai: string, on: string, now = Date.now()): string {
  if (w.moved) return `Now on ${on}. Carry on with the task?`;
  const when = w.until > now ? whenText(w.until, now) : 'in a moment';
  return w.free ? `${freeWhy(w.why) ?? 'Every free model is resting'}. This thread tries again ${when}.` : `Waiting for ${ai}, carries on ${when}.`;
}

/** The end of a thread's wait, while one runs: none once the person picked another model. */
export const waitsUntil = (w: Wait | undefined): number | undefined => (w && !w.moved ? w.until : undefined);

export const choiceText = (c: MoveChoice): string => `Carry on with ${c.name}${c.kind === 'paid' ? ' (costs per use)' : ''}`;

export interface Out {
  until: number;
  guess?: true;
}
/** Whether a model menu's entry (provider::model) is out, by the rows the app sends: its own limit, or its whole account's. */
export function outOf(value: string, rows: LimitInfo[], now = Date.now()): Out | null {
  const pid = value.split('::')[0];
  let out: Out | null = null;
  for (const r of rows) {
    if (!r.resetsAt || (r.type !== `out:${value}` && r.type !== `out:${pid}`)) continue;
    const until = ms(r.resetsAt);
    if (until > now && until > (out?.until ?? 0)) out = { until, ...(r.guess ? { guess: true as const } : {}) };
  }
  return out;
}
/** What the sidebar says in words under the rings: what is out, a free service resting, the spending ceiling. Not a rest of a minute or two between requests. */
export const notesOf = (rows: LimitInfo[]): LimitInfo[] => rows.filter((l) => !l.brief && /^(out|cap|free):/.test(l.type ?? ''));
/** An out: row there. With a backup that works, or the setting off, nothing waits for it. */
export const outTitle = (l: LimitInfo): string => `${l.name}: ${l.why || 'out'}.${l.held ? ' Unattended work waits; your own messages still go.' : ''}`;
export const outText = (o: Out, now = Date.now()): string => `out until ${o.guess ? 'about ' : ''}${dayTime(o.until, now)}`;

/** What each AI that is on says it has used, by name, free models last. One that says nothing is not listed. */
export function headRows(providers: ProviderView[], rows: LimitInfo[], now = Date.now()): Array<{ id: string; name: string; said: string }> {
  return providers
    .filter((p) => p.enabled)
    .sort((a, b) => Number(a.id === 'free') - Number(b.id === 'free') || a.name.localeCompare(b.name))
    .flatMap((p) => {
      const h = headOf(p.id, rows, now);
      const used = h.out ? `used up${h.resetsAt ? `, resets ${whenText(h.resetsAt, now)}` : ''}` : h.use != null ? `${Math.round(h.use * 100)}% used` : '';
      const said = [used, h.value].filter(Boolean).join(', ');
      return said ? [{ id: p.id, name: p.name, said }] : [];
    });
}

/** "2 of 3 done, 1 failed", or the one word when that says it all. */
export function jobSays(j: Pick<KipJob, 'status' | 'tasks'>): string {
  const n = (s: KipJob['tasks'][number]['status']): number => j.tasks.filter((t) => t.status === s).length;
  if (j.status === 'stopped' || n('done') === j.tasks.length) return j.status;
  return `${n('done')} of ${j.tasks.length} done${n('failed') ? `, ${n('failed')} failed` : ''}`;
}
/** Under a task of a job: when it carries on, or why it failed. `until`: the end of its thread's wait. */
export function taskNote(t: KipJob['tasks'][number], until: number | undefined, now = Date.now()): string {
  if (t.status === 'failed') return t.why ?? '';
  return t.status === 'working' && until && until > now ? `Waits until ${dayTime(until, now)}` : '';
}
