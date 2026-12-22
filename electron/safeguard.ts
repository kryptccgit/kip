import * as activity from './activity';
import * as bus from './bus';
import * as store from './store';
import type { Refusal } from '../shared/types';

// A model's provider stopped a reply on its own safety check (Anthropic's `stop_reason: "refusal"`, another agent's
// `refusal` stop, a service's `content_filter`). The person sees it where it happened: a card in the thread saying who
// declined, on what grounds when the provider said, and what happened next, plus a line in the activity log. Nothing
// about it leaves this computer. Notes: .claude/rules/safeguards.md.

const LABELS: Record<string, string> = {
  cyber: 'cybersecurity',
  bio: 'biology',
  frontier_llm: 'AI development',
  reasoning_extraction: 'asking for its hidden reasoning',
  general_harms: 'possible harm',
  content_filter: "the service's content filter",
};

/** A name off the wire (a model id, a category), made safe to put in app-written text. */
const word = (s: unknown, max: number): string => (typeof s === 'string' ? s.replace(/[^\w.:/ -]/g, '').trim().slice(0, max) : '');

/** The category in plain words; one the app has not met is shown as the provider wrote it. */
export const categoryLabel = (c: string | undefined): string => (c ? LABELS[c] ?? c.replace(/_/g, ' ') : '');

/** What is known about one declined reply. `by` is the provider's name as the app shows it. */
export interface Declined {
  by: string;
  model?: string | null;
  category?: string | null;
  explanation?: string | null;
  fallback?: string | null;
  local?: boolean;
  after?: Refusal['after'];
}

function clean(tid: string, r: Declined): Refusal {
  const model = word(r.model, 80) || word(store.thread(tid)?.model, 80) || r.by;
  const category = word(r.category, 40);
  const fallback = word(r.fallback, 80);
  const explanation = typeof r.explanation === 'string' ? r.explanation.replace(/\s+/g, ' ').trim().slice(0, 500) : '';
  return { by: r.by, model, ...(category ? { category } : {}), ...(explanation ? { explanation } : {}), ...(fallback ? { fallback } : {}), ...(r.local ? { local: true } : {}), ...(r.after ? { after: r.after } : {}) };
}

const why = (r: Refusal): string => (r.category ? ` (${categoryLabel(r.category)})` : '');
const next = (r: Refusal): string =>
  r.fallback ? (r.local ? ` That one answer was tried again on ${r.fallback}.` : ` The turn was tried again on ${r.fallback}.`) : r.after === 'continued' ? ' The rest of that reply was withheld and the model carried on.' : r.after === 'stopped' ? ' The turn ended there.' : '';

/**
 * The card in the thread, made or brought up to date (same `id`): first when the reply is cut, again when it is known
 * what happened next. The provider's own explanation is kept for the card only: it is outside text, so it stays out of
 * the line other parts of the app read (Kip's digest, the phone, an export).
 */
export function show(tid: string, id: string, r: Declined): void {
  const refusal = clean(tid, r);
  const text = `${refusal.model} declined${why(refusal)}: its provider's safety check stopped the reply.${next(refusal)} This is the provider's check, not a Kip Agent rule.`;
  bus.item(tid, { kind: 'notice', id, level: 'warn', text, refusal });
}

/** One line in the activity log (Activity, Model declined), once it is known what happened next. */
export function log(tid: string, r: Declined): void {
  const refusal = clean(tid, r);
  const then = refusal.fallback ? `, tried again on ${refusal.fallback}` : refusal.after === 'continued' ? ', carried on' : '';
  activity.safeguard(tid, `${refusal.model} declined${why(refusal)}${then}`, r.by);
  console.log(`[safeguard] ${r.by}: ${refusal.model} declined${why(refusal)}${then}`);
}
